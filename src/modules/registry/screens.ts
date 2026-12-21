import { z } from "zod";
import type { Prisma } from "@prisma/client";
import {
  confersAny,
  evaluate,
  holdsAt,
  memberScopeWhere,
  ORGANIZATION,
  PERMISSIONS,
  roleGrants,
  type Checkable,
  type Grants,
  type Permission,
  type Target,
} from "@/modules/access";
import { actorGrants, allowed, authorize, type Actor } from "./access";
import { ACTIVITY_READ_PERMISSIONS } from "./activities";
import { assertCanManageHolder } from "./accounts";
import { listBadgeGuides, unitBadgeGuide } from "./badges";
import { idSchema, parseInput, read, textSchema, type Tx } from "./common";
import { fail, RegistryError } from "./errors";
import { seesLetters } from "./letter-screens";
import { readsLetters } from "./letters";
import { seesMeetings } from "./meeting-screens";
import { seesFunds } from "./fund-screens";
import { seesEquipment } from "./equipment-screens";
import { readsMeetings } from "./meetings";
import { loadMemberRecord } from "./history";
import { parseMemberCode } from "./member-code";
import { groupOfficeAllowed, managesOffices, officeAccessOf, waitingOfficeAccess, type OfficeAccessState } from "./offices";
import { memberTarget } from "./placement";
import { loadPersonalSections } from "./profile-screens";
import { loadScoutingSections } from "./scouting-screens";
import { loadMemberConfig } from "./member-config";
import { ownCustomFields } from "./custom-fields";
import { formView } from "./form-view";
import { changeableRecords, currentRecordDocuments, loadMemberRecords, recordDocumentStates } from "./record-documents";
import { loadUnit, positionTitle, TITLE_UNIT_SELECT, titleUnit, unitTerm } from "./structure";

/**
 * What the admin screens show, read in one place per screen. Every function
 * authorises like the services it sits next to (target from stored data,
 * deny by default) and also returns what the reader may DO there, so a page
 * only offers actions the services will accept. The services check again on
 * every change: these flags are a convenience, never the protection.
 */

/** A place in the troop (not a member): needs no database lookup to evaluate. */
type Place = Exclude<Target, { kind: "member" }>;
const ORG: Place = { kind: "organization" };
const unitTarget = (unitId: string): Place => ({ kind: "unit", unitId });
const groupTarget = (unitId: string, groupId: string): Place => ({ kind: "group", unitId, groupId });
const canAt = (grants: Grants, permission: Checkable, target: Place) => evaluate(grants, permission, target);

/** Units the reader may see with `permission` (troop scope: all of them). */
async function unitsWhere(db: Tx, grants: Grants, permission: Permission) {
  const units = await db.orgNode.findMany({
    where: { kind: "unit" },
    select: { id: true, title: true },
    orderBy: [{ order: "asc" }, { title: "asc" }],
  });
  return units.filter((u) => canAt(grants, permission, unitTarget(u.id)));
}

// ================================================================ workspace

/** The signed-in user's name and which sections of the admin area to offer. */
export async function getWorkspace(actor: Actor) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const user = await db.user.findUniqueOrThrow({
      where: { id: actor.userId },
      select: { displayName: true, memberId: true },
    });
    const anyUnit = grants.grants.some(
      (g) => g.scope.type !== "GROUP" && evaluate(grants, "members.read", g.scope.type === "UNIT" ? unitTarget(g.scope.unitId) : ORG),
    );
    const visible = memberScopeWhere(grants, "members.read");
    const currentMembers = visible
      ? await db.member.count({ where: { AND: [visible, { membershipStatus: { not: "ENDED" } }] } })
      : null;
    return {
      displayName: user.displayName,
      hasMemberRecord: user.memberId !== null,
      /** Current members the user may see (null: none at all). */
      currentMembers,
      sections: {
        members: memberScopeWhere(grants, "members.read") !== null,
        /** The lists of courses and studies, with the participants the reader may see: the member list's readers. */
        courses: visible !== null,
        /** Activities and attendance (increment 7a): whoever reads members, manages activities or records attendance. */
        activities: grants.grants.some((g) => ACTIVITY_READ_PERMISSIONS.some((p) => roleGrants(g, p))),
        units: anyUnit,
        positions: holdsAt(grants, "members.read", ORGANIZATION),
        users: holdsAt(grants, "users.manage", ORGANIZATION),
        roles: holdsAt(grants, "users.manage", ORGANIZATION) || holdsAt(grants, "roles.manage", ORGANIZATION),
        /** «صلاحيات المهامّ» (increment 12a): the leaders, each for their level. */
        offices: managesOffices(grants),
        site: holdsAt(grants, "site.content", ORGANIZATION),
        profileConfig: holdsAt(grants, "profile-config.edit", ORGANIZATION) || holdsAt(grants, "profile-config.publish", ORGANIZATION),
        /** The badge catalogue (increment 8a): every account reads it (08 §5). */
        badges: true,
        /** Online join applications (increment 9a): their readers, for the whole troop (D109). */
        applications: holdsAt(grants, "applications.read", ORGANIZATION),
        /** «الصادر والوارد» (increment 12b1): the registers of the levels the reader reads. */
        letters: await seesLetters(db, grants),
        /** «محاضر الجلسات» (increment 12b2): the bodies whose minutes the reader reads. */
        meetings: await seesMeetings(db, grants),
        /** «الصناديق» (increment 12c1): the funds of the levels the reader reads. */
        funds: await seesFunds(db, grants),
        /** «التجهيزات» (increment 12d): the stores of the levels the reader reads. */
        equipment: await seesEquipment(db, grants),
        /** «التقارير» (increment 10a): whoever holds reports.view, in any scope; each report checks its own. */
        reports: grants.grants.some((g) => roleGrants(g, "reports.view")),
      },
    };
  });
}

// ================================================================== my account

/**
 * The signed-in user's own account and, when it belongs to a member, that
 * member's own record: general and personal data (with the personal profile
 * sections: contact details, family, addresses, education, work, emergency
 * contacts), units, groups and appointments with their dates. Read-only;
 * without the internal notes, removed entries, reasons and status history
 * the administration keeps (reading of question 15, 06-decisions D30), and
 * without restricted or health data (D35). Nothing here comes from the
 * request: the member is the one linked to the signed-in account.
 */
export async function getMyAccount(actor: Actor) {
  return read(async (db) => {
    await actorGrants(db, actor);
    const user = await db.user.findUniqueOrThrow({
      where: { id: actor.userId },
      select: {
        username: true,
        displayName: true,
        email: true,
        lastLoginAt: true,
        memberId: true,
        roleAssignments: {
          where: { revokedAt: null },
          orderBy: { grantedAt: "asc" },
          select: {
            id: true,
            scopeType: true,
            grantedAt: true,
            role: { select: { nameAr: true } },
            unit: { select: { title: true } },
            group: { select: { name: true, unit: { select: { title: true } } } },
            officialAssignment: OFFICE_SELECT,
          },
        },
      },
    });
    let record = null;
    if (user.memberId) {
      const full = await loadMemberRecord(db, user.memberId, true);
      // The form as the member is asked it (13c).
      const config = await loadMemberConfig(db, user.memberId);
      record = {
        member: full.member,
        /** The official form's names and order (13a): of what this page shows, never a restricted or health field. */
        form: formView(config, (f) => (f.sensitivity === "GENERAL" || f.sensitivity === "PERSONAL") && f.sectionKey !== "health"),
        /** The troop's own fields the member reads of themselves (13b), read only. */
        extra: await ownCustomFields(db, user.memberId, config),
        profile: await loadPersonalSections(db, user.memberId, false),
        scouting: await loadScoutingSections(db, user.memberId, false),
        current: {
          unit: full.current.unit && { title: full.current.unit.unitTitle, stage: full.current.unit.stage, since: full.current.unit.startDate },
          groups: full.current.groups.map((g) => ({ name: g.groupName, since: g.startDate })),
          appointments: full.current.appointments.map((a) => ({ title: a.title, groupName: a.groupName, since: a.startDate })),
        },
        history: {
          units: full.history.unitPeriods.map((p) => ({ id: p.id, title: p.unitTitle, stage: p.stage, startDate: p.startDate, endDate: p.endDate })),
          groups: full.history.groupPeriods.map((p) => ({ id: p.id, name: p.groupName, startDate: p.startDate, endDate: p.endDate })),
          appointments: full.history.appointments.map((a) => ({
            id: a.id,
            title: a.title,
            groupName: a.groupName,
            startDate: a.startDate,
            endDate: a.endDate,
          })),
        },
      };
    }
    return {
      account: {
        username: user.username,
        displayName: user.displayName,
        email: user.email,
        lastLoginAt: user.lastLoginAt,
      },
      roles: user.roleAssignments.map(scopeLabelled),
      record,
    };
  });
}

/** The appointment a grant came from, for its title. */
const OFFICE_SELECT = {
  select: {
    startDate: true,
    position: { select: { titleAr: true, titles: { select: { stageId: true, titleAr: true } } } },
    unitMembership: { select: { unit: { select: TITLE_UNIT_SELECT } } },
    groupMembership: { select: { group: { select: { unit: { select: TITLE_UNIT_SELECT } } } } },
  },
} as const satisfies Prisma.RoleAssignment$officialAssignmentArgs;
type OfficeRow = Prisma.OfficialAssignmentGetPayload<typeof OFFICE_SELECT>;

/** A role grant as the screens show it: the role's name, where it applies, and the appointment it came from (if any). */
function scopeLabelled(ra: {
  id: string;
  scopeType: string;
  grantedAt: Date;
  role: { nameAr: string };
  unit: { title: string } | null;
  group: { name: string; unit: { title: string } } | null;
  officialAssignment: OfficeRow | null;
}) {
  const scope =
    ra.scopeType === "ORGANIZATION"
      ? "الفوج"
      : ra.scopeType === "UNIT"
        ? (ra.unit?.title ?? "وحدة")
        : ra.group
          ? `${ra.group.name} (${ra.group.unit.title})`
          : "مجموعة صغيرة";
  const a = ra.officialAssignment;
  const unit = a?.groupMembership?.group.unit ?? a?.unitMembership?.unit ?? null;
  return {
    id: ra.id,
    scopeType: ra.scopeType,
    grantedAt: ra.grantedAt,
    roleName: ra.role.nameAr,
    scope,
    office: a && { title: positionTitle(a.position, unit && titleUnit(unit)), startDate: a.startDate },
  };
}

// ==================================================================== members

const listScreenInput = z.object({
  unitId: idSchema.optional(),
  groupId: idSchema.optional(),
  status: z.enum(["current", "former", "all"]).default("current"),
  search: textSchema(100).default(""),
  page: z.number().int().min(1).max(10_000).default(1),
});

export const MEMBERS_PAGE_SIZE = 25;

const quickSearchInput = z.object({ search: textSchema(100).default("") });

/**
 * The page search (Ctrl+K, 15b): up to 8 members the reader may open, by
 * name or member code, with general data only (the member list's own columns).
 * The same scope as the member list, so it finds no one the list wouldn't.
 */
export async function searchMembersQuick(actor: Actor, input: z.input<typeof quickSearchInput>) {
  const search = parseInput(quickSearchInput, input).search.trim();
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const visible = memberScopeWhere(grants, "members.read");
    if (!visible || search.length < 2) return [];
    const code = parseMemberCode(search);
    const rows = await db.member.findMany({
      where: { AND: [visible, code ? { memberCode: code } : { fullName: { contains: search, mode: "insensitive" } }] },
      select: {
        id: true,
        memberCode: true,
        fullName: true,
        membershipStatus: true,
        unitMemberships: { where: { endDate: null }, select: { unit: { select: { title: true } } }, take: 1 },
      },
      orderBy: [{ fullName: "asc" }, { id: "asc" }],
      take: 8,
    });
    return rows.map((r) => ({
      id: r.id,
      memberCode: r.memberCode,
      fullName: r.fullName,
      ended: r.membershipStatus === "ENDED",
      unit: r.unitMemberships[0]?.unit.title ?? null,
    }));
  });
}

/** The member list with the filters the reader can use and whether they may register members. */
export async function getMembersScreen(actor: Actor, input: z.input<typeof listScreenInput> = {}) {
  const { unitId, groupId, status, search, page } = parseInput(listScreenInput, input);
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const visible = memberScopeWhere(grants, "members.read");
    if (!visible) fail("FORBIDDEN");
    // «السابقون»: whom the reader sees only because they left: the troop's members whose membership ended, or
    // those who left the reader's unit or group (14b, D133).
    const mine = memberScopeWhere(grants, "members.read", { current: true }) ?? { id: { in: [] } };
    const filters: Prisma.MemberWhereInput[] = [visible];
    if (status === "current") filters.push(mine);
    if (status === "former") filters.push({ NOT: mine });
    const now = status === "current" ? { endDate: null } : {};
    if (unitId) filters.push({ unitMemberships: { some: { unitId, ...now } } });
    if (groupId) filters.push({ groupMemberships: { some: { groupId, ...now } } });
    if (search) {
      const code = parseMemberCode(search);
      filters.push(code ? { memberCode: code } : { fullName: { contains: search, mode: "insensitive" } });
    }
    const where: Prisma.MemberWhereInput = { AND: filters };
    const [total, rows, units] = await Promise.all([
      db.member.count({ where }),
      db.member.findMany({
        where,
        select: {
          id: true,
          memberCode: true,
          fullName: true,
          gender: true,
          membershipStatus: true,
          activityStatus: true,
          unitMemberships: {
            select: { endDate: true, endReason: true, formerUnitMayView: true, unit: { select: { id: true, title: true } } },
            orderBy: [{ startDate: "desc" }, { id: "desc" }],
          },
          groupMemberships: {
            select: { endDate: true, endReason: true, group: { select: { id: true, name: true, unitId: true } } },
            orderBy: [{ startDate: "desc" }, { id: "desc" }],
          },
        },
        orderBy: [{ fullName: "asc" }, { id: "asc" }],
        take: MEMBERS_PAGE_SIZE,
        skip: (page - 1) * MEMBERS_PAGE_SIZE,
      }),
      unitsWhere(db, grants, "members.read"),
    ]);
    // In «الكل», a departure is shown only for those the reader no longer sees as current.
    const stillMine =
      status === "all" && rows.length
        ? new Set((await db.member.findMany({ where: { AND: [mine, { id: { in: rows.map((r) => r.id) } }] }, select: { id: true } })).map((r) => r.id))
        : null;
    const groups = await db.scoutGroup.findMany({
      where: { isActive: true, unitId: { in: units.map((u) => u.id) } },
      select: { id: true, name: true, unitId: true },
      orderBy: { name: "asc" },
    });
    // A group leader sees their groups as filters even without the unit.
    const groupGrants = grants.grants.flatMap((g) => (g.scope.type === "GROUP" ? [g.scope.groupId] : []));
    const ownGroups = groupGrants.length
      ? await db.scoutGroup.findMany({
          where: { id: { in: groupGrants }, isActive: true },
          select: { id: true, name: true, unitId: true },
        })
      : [];
    const allGroups = [...groups, ...ownGroups.filter((g) => !groups.some((x) => x.id === g.id))].filter((g) =>
      canAt(grants, "members.read", groupTarget(g.unitId, g.id)),
    );
    return {
      total,
      page,
      pageSize: MEMBERS_PAGE_SIZE,
      rows: rows.map(({ unitMemberships, groupMemberships, ...m }) => ({
        ...m,
        unit: unitMemberships.find((um) => um.endDate === null)?.unit ?? null,
        groups: groupMemberships.filter((gm) => gm.endDate === null).map((gm) => ({ id: gm.group.id, name: gm.group.name })),
        left: status === "current" || stillMine?.has(m.id) ? null : departureSeen(grants, unitMemberships, groupMemberships),
      })),
      filters: { units, groups: allGroups },
      can: {
        create: holdsAt(grants, "members.create", ORGANIZATION),
        createWithBirthDate: holdsAt(grants, "members.personal.write", ORGANIZATION),
        seeFormer: grants.grants.some((g) => roleGrants(g, "members.former.read") || g.scope.type === "UNIT"),
        /** «قائمة الأعضاء» with chosen columns (10b), under «التقارير»: whoever holds reports.view; the report checks its own scope. */
        listReport: grants.grants.some((g) => roleGrants(g, "reports.view")),
      },
    };
  });
}

type Left = { endDate: Date | null; endReason: string | null };

/**
 * Why a former member is on the reader's list (D133): the latest departure the
 * reader sees, from a unit, then from a group, with its date and reason (for
 * the troop's readers, the last placement of a membership that ended).
 */
function departureSeen(
  grants: Grants,
  units: readonly (Left & { formerUnitMayView: boolean; unit: { id: string; title: string } })[],
  groups: readonly (Left & { group: { id: string; name: string; unitId: string } })[],
) {
  const reads = (place: Place) => canAt(grants, "members.read", place);
  const latest = <T extends Left>(rows: readonly T[]) =>
    rows.filter((r) => r.endDate !== null).sort((a, b) => b.endDate!.getTime() - a.endDate!.getTime())[0];
  const unit = latest(units.filter((um) => reads(unitTarget(um.unit.id))));
  if (unit) return { place: unit.unit.title, level: "unit" as const, date: unit.endDate!, reason: unit.endReason };
  const group = latest(groups.filter((gm) => reads(groupTarget(gm.group.unitId, gm.group.id))));
  if (group) return { place: group.group.name, level: "group" as const, date: group.endDate!, reason: group.endReason };
  return null;
}

/**
 * One member's page: the record (as getMemberRecord), what the reader may do,
 * and the choices each action offers (units, groups, positions), all limited
 * to what the reader is allowed on.
 */
export async function getMemberScreen(actor: Actor, memberId: string) {
  const id = parseInput(idSchema, memberId);
  return read(async (db) => {
    const exists = await db.member.findUnique({ where: { id }, select: { id: true } });
    if (!exists) fail("MEMBER_NOT_FOUND");
    const target = memberTarget(id);
    const grants = await authorize(db, actor, "members.read", target);
    const may = (p: Checkable) => allowed(db, grants, p, target);
    const personal = await may("members.personal.read");
    const record = await loadMemberRecord(db, id, personal);
    const ended = record.member.membershipStatus === "ENDED";
    const currentUnit = record.current.unit;

    const [write, personalWrite, status, placeMember, formerManage, restricted, health, docUpload, restrictedWrite, healthWrite] = await Promise.all([
      may("members.write"),
      may("members.personal.write"),
      may("members.status"),
      may("placement.manage"),
      Promise.resolve(holdsAt(grants, "members.former.manage", ORGANIZATION)),
      may("members.restricted.read"),
      may("members.health.read"),
      may("documents.upload"),
      may("members.restricted.write"),
      may("members.health.write"),
    ]);

    // Placement choices.
    const placeUnits =
      !ended && !currentUnit && placeMember ? await unitsWhere(db, grants, "placement.manage") : [];
    const canMoveFromCurrent = !!currentUnit && canAt(grants, "placement.manage", unitTarget(currentUnit.unitId));
    const transferUnits = canMoveFromCurrent
      ? (await unitsWhere(db, grants, "placement.manage")).filter((u) => u.id !== currentUnit!.unitId)
      : [];
    const unitGroups = currentUnit
      ? await db.scoutGroup.findMany({
          where: { unitId: currentUnit.unitId, isActive: true },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        })
      : [];
    const inGroup = new Set(record.current.groups.map((g) => g.groupId));
    const joinGroups =
      currentUnit && placeMember
        ? unitGroups.filter((g) => !inGroup.has(g.id) && canAt(grants, "placement.manage", groupTarget(currentUnit.unitId, g.id)))
        : [];

    // Appointment choices: positions whose scope the reader manages, with the anchor groups for group positions.
    const appointOptions: { positionId: string; title: string; level: "GROUP" | "UNIT" | "TROOP"; groups: { id: string; name: string }[] }[] = [];
    if (!ended) {
      const unit = currentUnit ? await loadUnit(db, currentUnit.unitId) : null;
      const positions = await db.position.findMany({
        where: {
          isActive: true,
          OR: [{ unitId: null }, ...(currentUnit ? [{ unitId: currentUnit.unitId }] : [])],
        },
        include: { titles: { select: { stageId: true, titleAr: true } } },
        orderBy: [{ order: "asc" }, { createdAt: "asc" }],
      });
      for (const p of positions) {
        if (!groupOfficeAllowed(p, unit?.stage)) continue;
        const title = positionTitle(p, unit);
        if (p.level === "TROOP") {
          if (canAt(grants, "appointments.manage", ORG)) appointOptions.push({ positionId: p.id, title, level: "TROOP", groups: [] });
        } else if (p.level === "UNIT") {
          if (currentUnit && canAt(grants, "appointments.manage", unitTarget(currentUnit.unitId))) {
            appointOptions.push({ positionId: p.id, title, level: "UNIT", groups: [] });
          }
        } else if (currentUnit) {
          const groups = record.current.groups
            .filter((g) => canAt(grants, "appointments.manage", groupTarget(currentUnit.unitId, g.groupId)))
            .map((g) => ({ id: g.groupId, name: g.groupName }));
          if (groups.length) appointOptions.push({ positionId: p.id, title, level: "GROUP", groups });
        }
      }
    }

    // What the reader may end, per current item.
    const leaveGroupIds = currentUnit
      ? record.current.groups.filter((g) => canAt(grants, "placement.manage", groupTarget(g.unitId, g.groupId))).map((g) => g.id)
      : [];
    const assignmentScopes = await db.officialAssignment.findMany({
      where: { memberId: id, endDate: null },
      select: {
        id: true,
        groupMembership: { select: { unitId: true, groupId: true } },
        unitMembership: { select: { unitId: true } },
      },
    });
    const endAssignmentIds = assignmentScopes
      .filter((a) =>
        canAt(
          grants,
          "appointments.manage",
          a.groupMembership
            ? groupTarget(a.groupMembership.unitId, a.groupMembership.groupId)
            : a.unitMembership
              ? unitTarget(a.unitMembership.unitId)
              : ORG,
        ),
      )
      .map((a) => a.id);

    // The documents of appointments (increment 5c), for readers of their class: their state, and which the reader may add to.
    const reads = { GENERAL: false, PERSONAL: personal, RESTRICTED: restricted, HEALTH: health } as const;
    const viewDocuments = personal || restricted || health;
    const appointmentDocuments = viewDocuments
      ? recordDocumentStates((await currentRecordDocuments(db, id)).filter((d) => d.kind === "APPOINTMENT"), (c) => reads[c])
      : new Map<string, { state: "none" | "pending" | "verified" | "rejected"; count: number }>();
    const uploadAppointmentDocumentIds =
      docUpload && (personalWrite || restrictedWrite || healthWrite)
        ? [...(await changeableRecords(db, grants, await loadMemberRecords(db, id, { kind: "APPOINTMENT" })))].map((ref) => ref.slice("APPOINTMENT:".length))
        : [];

    // Whether each current appointment's access is in force (increment 12a): for whoever appoints there, and account administrators.
    const access = endAssignmentIds.length || holdsAt(grants, "users.manage", ORGANIZATION) ? await officeAccessOf(db, id) : new Map<string, OfficeAccessState>();
    const seesAccess = (appointmentId: string) => holdsAt(grants, "users.manage", ORGANIZATION) || endAssignmentIds.includes(appointmentId);

    // The member's account, for account administrators.
    let account: { id: string; username: string; isActive: boolean } | null = null;
    const manageUsers = holdsAt(grants, "users.manage", ORGANIZATION);
    if (manageUsers) {
      account = await db.user.findUnique({ where: { memberId: id }, select: { id: true, username: true, isActive: true } });
    }

    // The online application they joined by (9b): its reference; a link for readers of applications.
    const application = await db.joinApplication.findUnique({
      where: { memberId: id },
      select: { id: true, statusChangedAt: true, submission: { select: { reference: true } } },
    });
    const joinedVia = application
      ? {
          reference: application.submission.reference,
          acceptedAt: application.statusChangedAt,
          applicationId: holdsAt(grants, "applications.read", ORGANIZATION) ? application.id : null,
        }
      : null;

    return {
      record,
      joinedVia,
      /** By current appointment: the state of its access, where the reader may know. */
      officeAccess: Object.fromEntries([...access].filter(([appointmentId]) => seesAccess(appointmentId))) as Record<string, OfficeAccessState>,
      /** By appointment id: its current documents' state and count; appointments without any are absent. */
      appointmentDocuments: Object.fromEntries([...appointmentDocuments].map(([ref, v]) => [ref.slice("APPOINTMENT:".length), v])),
      can: {
        editGeneral: write,
        editBirthDate: personalWrite,
        changeStatus: status,
        place: placeUnits.length > 0,
        transfer: transferUnits.length > 0,
        leaveUnit: canMoveFromCurrent,
        joinGroup: joinGroups.length > 0,
        leaveGroupIds,
        appoint: appointOptions.length > 0,
        endAssignmentIds,
        setFormerVisibility: formerManage,
        manageAccount: manageUsers,
        createAccount: manageUsers && personal && account === null,
        /** The profile page (sections 1–4, emergency contacts) has something for this reader. */
        viewProfile: personal || restricted,
        /** The health page: opening it is audited. */
        viewHealth: health,
        /** The documents page (appointments' documents are there). */
        viewDocuments,
        /** The appointments the reader may add a document to (the documents page checks again). */
        uploadAppointmentDocumentIds,
      },
      options: { placeUnits, transferUnits, joinGroups, appointOptions },
      account,
    };
  });
}

// ====================================================================== units

/** The units the reader may see, with their stage, gender and how many current members and groups they have. */
export async function getUnitsScreen(actor: Actor) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const units = await db.orgNode.findMany({
      where: { kind: "unit" },
      orderBy: [{ order: "asc" }, { title: "asc" }],
      select: {
        id: true,
        title: true,
        unitProfile: { select: { gender: true } },
        stage: { select: { registryStage: { select: { labelAr: true } } } },
        _count: {
          select: {
            unitMemberships: { where: { endDate: null } },
            scoutGroups: { where: { isActive: true } },
          },
        },
      },
    });
    const visible = units.filter((u) => canAt(grants, "members.read", unitTarget(u.id)));
    if (!visible.length) fail("FORBIDDEN");
    return visible.map((u) => ({
      id: u.id,
      title: u.title,
      gender: u.unitProfile?.gender ?? null,
      stage: u.stage?.registryStage?.labelAr ?? null,
      members: u._count.unitMemberships,
      groups: u._count.scoutGroups,
    }));
  });
}

/** One unit: its groups, its own positions, who holds what now, and what the reader may change. */
export async function getUnitScreen(actor: Actor, unitId: string) {
  const id = parseInput(idSchema, unitId);
  return read(async (db) => {
    const unit = await loadUnit(db, id);
    const grants = await authorize(db, actor, "members.read", unitTarget(unit.id));
    const [groups, ownPositions, stages, appointments, badgeGuide, badgeGuides] = await Promise.all([
      db.scoutGroup.findMany({
        where: { unitId: unit.id },
        orderBy: [{ isActive: "desc" }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          description: true,
          isActive: true,
          archivedAt: true,
          _count: { select: { memberships: { where: { endDate: null } } } },
        },
      }),
      db.position.findMany({
        where: { unitId: unit.id },
        include: { titles: { select: { stageId: true, titleAr: true } }, _count: { select: { assignments: true } } },
        orderBy: [{ isActive: "desc" }, { order: "asc" }, { createdAt: "asc" }],
      }),
      db.stageDefinition.findMany({ orderBy: { order: "asc" }, select: { id: true, labelAr: true } }),
      db.officialAssignment.findMany({
        where: {
          endDate: null,
          OR: [{ unitMembership: { unitId: unit.id } }, { groupMembership: { unitId: unit.id } }],
        },
        orderBy: [{ startDate: "asc" }],
        select: {
          id: true,
          startDate: true,
          member: { select: { id: true, fullName: true } },
          position: { include: { titles: { select: { stageId: true, titleAr: true } } } },
          groupMembership: { select: { group: { select: { name: true } } } },
        },
      }),
      unitBadgeGuide(db, unit.id),
      canAt(grants, "reference-data.manage", unitTarget(unit.id)) ? listBadgeGuides(db) : [],
    ]);
    return {
      unit: { id: unit.id, title: unit.title, gender: unit.gender, stage: unit.stage?.labelAr ?? null, term: unitTerm(unit), groupTerm: unit.stage?.groupTermAr ?? null },
      /** The badge guide the unit uses (D106): its own, or its stage's. */
      badgeGuide,
      badgeGuides,
      groups: groups.map(({ _count, ...g }) => ({ ...g, members: _count.memberships })),
      positions: ownPositions.map(({ _count, ...p }) => ({ ...p, displayTitle: positionTitle(p, unit), used: _count.assignments > 0 })),
      appointments: appointments.map((a) => ({
        id: a.id,
        startDate: a.startDate,
        member: a.member,
        title: positionTitle(a.position, unit),
        groupName: a.groupMembership?.group.name ?? null,
      })),
      stages,
      can: {
        manageGroups: canAt(grants, "groups.manage", unitTarget(unit.id)),
        managePositions: canAt(grants, "positions.manage", unitTarget(unit.id)),
        setGender: canAt(grants, "reference-data.manage", unitTarget(unit.id)),
        setBadgeGuide: canAt(grants, "reference-data.manage", unitTarget(unit.id)),
        setOffices: canAt(grants, "offices.manage", unitTarget(unit.id)),
        readLetters: readsLetters(grants, { level: "UNIT", unitId: unit.id, groupId: null }),
        readMeetings: readsMeetings(grants, { level: "UNIT", unitId: unit.id, groupId: null }),
      },
    };
  });
}

// ================================================================= positions

/** Troop-wide positions (archived included) and the stages, for the positions screen. */
export async function getPositionsScreen(actor: Actor) {
  return read(async (db) => {
    const grants = await authorize(db, actor, "members.read", ORG);
    const [positions, stages] = await Promise.all([
      db.position.findMany({
        where: { unitId: null },
        include: { titles: { select: { stageId: true, titleAr: true } }, role: { select: { nameAr: true } }, _count: { select: { assignments: true } } },
        orderBy: [{ isActive: "desc" }, { order: "asc" }, { createdAt: "asc" }],
      }),
      db.stageDefinition.findMany({ orderBy: { order: "asc" } }),
    ]);
    return {
      positions: positions.map(({ _count, ...p }) => ({ ...p, used: _count.assignments > 0 })),
      stages,
      can: {
        managePositions: holdsAt(grants, "positions.manage", ORGANIZATION),
        editStages: holdsAt(grants, "reference-data.manage", ORGANIZATION),
      },
    };
  });
}

// ===================================================================== users

const usersInput = z.object({
  search: textSchema(100).default(""),
  status: z.enum(["active", "inactive", "all"]).default("active"),
  page: z.number().int().min(1).max(10_000).default(1),
});

export const USERS_PAGE_SIZE = 25;

/** Members (code and name) linked to these accounts, only those the reader may see. */
async function visibleMembers(db: Tx, grants: Grants, memberIds: string[]) {
  const scope = memberScopeWhere(grants, "members.read");
  if (!scope || !memberIds.length) return new Map<string, { id: string; memberCode: string; fullName: string }>();
  const members = await db.member.findMany({
    where: { AND: [{ id: { in: memberIds } }, scope] },
    select: { id: true, memberCode: true, fullName: true },
  });
  return new Map(members.map((m) => [m.id, m]));
}

const raSelect = {
  id: true,
  scopeType: true,
  grantedAt: true,
  role: { select: { nameAr: true } },
  unit: { select: { title: true } },
  group: { select: { name: true, unit: { select: { title: true } } } },
  officialAssignment: OFFICE_SELECT,
} as const satisfies Prisma.RoleAssignmentSelect;

/** The accounts, for account administrators (users.manage for the troop). Never a password hash. */
export async function getUsersScreen(actor: Actor, input: z.input<typeof usersInput> = {}) {
  const { search, status, page } = parseInput(usersInput, input);
  return read(async (db) => {
    const grants = await authorize(db, actor, "users.manage", ORG);
    const filters: Prisma.UserWhereInput[] = [];
    if (status === "active") filters.push({ isActive: true });
    if (status === "inactive") filters.push({ isActive: false });
    if (search) {
      const code = parseMemberCode(search);
      filters.push(
        code
          ? { member: { memberCode: code } }
          : {
              OR: [
                { username: { contains: search, mode: "insensitive" } },
                { displayName: { contains: search, mode: "insensitive" } },
              ],
            },
      );
    }
    const where: Prisma.UserWhereInput = { AND: filters };
    const [total, users] = await Promise.all([
      db.user.count({ where }),
      db.user.findMany({
        where,
        orderBy: [{ isActive: "desc" }, { displayName: "asc" }, { id: "asc" }],
        take: USERS_PAGE_SIZE,
        skip: (page - 1) * USERS_PAGE_SIZE,
        select: {
          id: true,
          username: true,
          displayName: true,
          isActive: true,
          lastLoginAt: true,
          passwordHash: true,
          memberId: true,
          roleAssignments: { where: { revokedAt: null }, select: raSelect, orderBy: { grantedAt: "asc" } },
        },
      }),
    ]);
    const [members, waiting] = await Promise.all([
      visibleMembers(db, grants, users.flatMap((u) => (u.memberId ? [u.memberId] : []))),
      waitingOfficeAccess(db, actor, grants),
    ]);
    return {
      /** «صلاحيات بانتظار التأكيد» (12-offices.md §4), whatever the search. */
      waiting,
      total,
      page,
      pageSize: USERS_PAGE_SIZE,
      rows: users.map(({ passwordHash, memberId, roleAssignments, ...u }) => ({
        ...u,
        hasPassword: passwordHash !== null,
        linkedToMember: memberId !== null,
        member: memberId ? (members.get(memberId) ?? null) : null,
        roles: roleAssignments.map(scopeLabelled),
      })),
    };
  });
}

/**
 * One account: details, every role grant (revoked ones too, as history), the
 * live link if any (never its token), the choices for granting a role, and
 * whether the reader may manage this account at all (no escalation).
 */
export async function getUserScreen(actor: Actor, userId: string) {
  const id = parseInput(idSchema, userId);
  return read(async (db) => {
    const grants = await authorize(db, actor, "users.manage", ORG);
    const user = await db.user.findUnique({
      where: { id },
      select: {
        id: true,
        username: true,
        displayName: true,
        email: true,
        isActive: true,
        passwordHash: true,
        memberId: true,
        lastLoginAt: true,
        deactivatedAt: true,
        createdAt: true,
        roleAssignments: {
          orderBy: [{ revokedAt: { sort: "asc", nulls: "first" } }, { grantedAt: "desc" }],
          select: { ...raSelect, note: true, grantedById: true, revokedAt: true, revokedById: true, revokeReason: true, role: { select: { nameAr: true, grantsAll: true, permissions: { select: { permission: true } } } } },
        },
        accountLinks: {
          where: { usedAt: null, revokedAt: null },
          select: { purpose: true, expiresAt: true, createdAt: true },
        },
      },
    });
    if (!user) fail("USER_NOT_FOUND");

    let manageable = true;
    try {
      await assertCanManageHolder(db, grants, user.id);
    } catch (err) {
      if (!(err instanceof RegistryError)) throw err;
      manageable = false;
    }
    const memberPersonal = user.memberId ? await allowed(db, grants, "members.personal.read", memberTarget(user.memberId)) : true;
    const members = await visibleMembers(db, grants, user.memberId ? [user.memberId] : []);

    const people = [...new Set(user.roleAssignments.flatMap((r) => [r.grantedById, r.revokedById]).filter((x): x is string => !!x))];
    const names = new Map(
      (await db.user.findMany({ where: { id: { in: people } }, select: { id: true, displayName: true } })).map((u) => [u.id, u.displayName]),
    );

    const [roles, units, groups, waiting] = await Promise.all([
      db.role.findMany({
        where: { retiredAt: null },
        orderBy: [{ isSystem: "desc" }, { createdAt: "asc" }],
        select: { id: true, nameAr: true, scopeTypes: true, grantsAll: true, permissions: { select: { permission: true } } },
      }),
      db.orgNode.findMany({ where: { kind: "unit" }, orderBy: [{ order: "asc" }, { title: "asc" }], select: { id: true, title: true } }),
      db.scoutGroup.findMany({
        where: { isActive: true },
        orderBy: [{ unitId: "asc" }, { name: "asc" }],
        select: { id: true, name: true, unit: { select: { title: true } } },
      }),
      waitingOfficeAccess(db, actor, grants, user.id),
    ]);
    const live = user.accountLinks[0] ?? null;
    const confers = (role: { grantsAll: boolean; permissions: { permission: string }[] }) => canConfer(grants, role);

    return {
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        email: user.email,
        isActive: user.isActive,
        hasPassword: user.passwordHash !== null,
        lastLoginAt: user.lastLoginAt,
        deactivatedAt: user.deactivatedAt,
        createdAt: user.createdAt,
        linkedToMember: user.memberId !== null,
        member: user.memberId ? (members.get(user.memberId) ?? null) : null,
        self: user.id === actor.userId,
      },
      grants: user.roleAssignments.map((ra) => ({
        ...scopeLabelled({ ...ra, role: { nameAr: ra.role.nameAr } }),
        note: ra.note,
        revokedAt: ra.revokedAt,
        revokeReason: ra.revokeReason,
        grantedBy: ra.grantedById ? (names.get(ra.grantedById) ?? null) : null,
        revokedBy: ra.revokedById ? (names.get(ra.revokedById) ?? null) : null,
        revocable: ra.revokedAt === null && confers(ra.role),
      })),
      liveLink: live,
      waiting,
      options: {
        roles: roles.filter(confers).map((r) => ({ id: r.id, nameAr: r.nameAr, scopeTypes: r.scopeTypes })),
        units,
        groups: groups.map((g) => ({ id: g.id, label: `${g.name} (${g.unit.title})` })),
      },
      can: {
        manage: manageable,
        setPassword: manageable && memberPersonal && user.isActive,
        deactivate: manageable && user.isActive && user.id !== actor.userId,
        reactivate: manageable && !user.isActive,
        grant: user.isActive,
        unlinkMember: user.memberId !== null,
      },
    };
  });
}

/** Whether the reader could grant this role (the same rule as the services' no-escalation check). */
function canConfer(grants: Grants, role: { grantsAll: boolean; permissions: { permission: string }[] }): boolean {
  if (role.grantsAll && !grants.grants.some((g) => g.grantsAll && g.scope.type === "ORGANIZATION")) return false;
  const any = confersAny(grants);
  for (const { permission } of role.permissions) {
    if (!PERMISSIONS.includes(permission as Permission)) continue;
    if (!any && !holdsAt(grants, permission as Permission, ORGANIZATION)) return false;
  }
  return true;
}

// ===================================================================== roles

/** Roles with their permissions, and what the reader may change. */
export async function getRolesScreen(actor: Actor) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const manageUsers = holdsAt(grants, "users.manage", ORGANIZATION);
    const manageRoles = holdsAt(grants, "roles.manage", ORGANIZATION);
    if (!manageUsers && !manageRoles) fail("FORBIDDEN");
    const roles = await db.role.findMany({
      orderBy: [{ isSystem: "desc" }, { createdAt: "asc" }],
      include: {
        permissions: { select: { permission: true }, orderBy: { permission: "asc" } },
        positions: { where: { isActive: true }, select: { titleAr: true, unitId: true }, orderBy: { order: "asc" } },
        _count: { select: { assignments: { where: { revokedAt: null } } } },
      },
    });
    const held = new Set(PERMISSIONS.filter((p) => holdsAt(grants, p, ORGANIZATION)));
    return {
      roles: roles.map(({ permissions, positions, _count, ...r }) => ({
        ...r,
        permissions: permissions.map((p) => p.permission),
        activeGrants: _count.assignments,
        /** The troop's positions whose holders get it. */
        givenWith: positions.filter((p) => p.unitId === null).map((p) => p.titleAr),
      })),
      can: {
        manageRoles,
        // Which permissions the reader may add or remove (04 §5): the ones they hold for the troop, or any for whoever
        // manages the roles for the troop (D126).
        confer: PERMISSIONS.filter((p) => held.has(p) || confersAny(grants)),
      },
    };
  });
}
