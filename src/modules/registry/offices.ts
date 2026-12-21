import { z } from "zod";
import type { PositionLevel, Prisma, ScopeType } from "@prisma/client";
import { beirutToday } from "@/lib/beirut-day";
import {
  confersAny,
  evaluate,
  holdsAt,
  isProtected,
  loadOfficeChoices,
  memberScopeWhere,
  neededToGive,
  officeOptionsOf,
  ORGANIZATION,
  roleGrants,
  withNeeded,
  withOfficeOptions,
  type Grants,
  type Permission,
  type Target,
} from "@/modules/access";
import { actorGrants, authorize, type Actor } from "./access";
import { auditTx, idSchema, inTransaction, parseInput, read, type Tx } from "./common";
import { fail } from "./errors";
import { PERMISSION_GROUPS } from "./labels";
import { loadUnit, positionTitle, TITLE_UNIT_SELECT, titleUnit, unitTerm } from "./structure";

/**
 * The troop's offices and their access (increment 12a; docs/platform/
 * 12-offices.md §4, D115).
 *
 * Each position names a role. Appointing a member who has an account gives
 * that role where the appointment is (the troop, its unit, its group; always
 * the stored appointment, never the request). It starts at once when whoever
 * appoints holds all of it there; otherwise it waits for someone who may
 * confirm it. Nothing is stored for a waiting access: it is a current
 * appointment, of a member with an active account, without a live grant. The
 * database ends the grant with the appointment, and when the account is
 * linked to someone else.
 *
 * What an office may do is then set by the leader of its level
 * (offices.manage): anything they hold there themselves, except what never
 * goes through an office (access/office-options.ts, D130). What was turned on
 * in it counts for giving it (neededToGive).
 */

/** A place in the troop, not a member: no database lookup to evaluate. */
type Place = Exclude<Target, { kind: "member" }>;
const ORG: Place = { kind: "organization" };

const ACCESS_SELECT = {
  id: true,
  memberId: true,
  level: true,
  startDate: true,
  member: { select: { id: true, memberCode: true, fullName: true, user: { select: { id: true, username: true, displayName: true, isActive: true } } } },
  position: {
    select: {
      id: true,
      key: true,
      level: true,
      titleAr: true,
      titles: { select: { stageId: true, titleAr: true } },
      role: { select: { id: true, key: true, nameAr: true, retiredAt: true, permissions: { select: { permission: true } } } },
    },
  },
  unitMembership: { select: { unitId: true, unit: { select: { title: true, ...TITLE_UNIT_SELECT } } } },
  groupMembership: {
    select: { unitId: true, groupId: true, group: { select: { name: true, unit: { select: { title: true, ...TITLE_UNIT_SELECT } } } } },
  },
  roleAssignments: { where: { revokedAt: null }, select: { id: true } },
} as const satisfies Prisma.OfficialAssignmentSelect;
type Appointment = Prisma.OfficialAssignmentGetPayload<{ select: typeof ACCESS_SELECT }>;

/**
 * An appointment's access: none (no role, or a retired one), the member has
 * no active account, waiting for a confirmation, starting on the
 * appointment's first day, or in force.
 */
export type OfficeAccessState = "NONE" | "NO_ACCOUNT" | "WAITING" | "LATER" | "LIVE";

function accessState(a: Appointment, today = beirutToday()): OfficeAccessState {
  if (!a.position.role || a.position.role.retiredAt) return "NONE";
  if (a.roleAssignments.length) return a.startDate > today ? "LATER" : "LIVE";
  return a.member.user?.isActive ? "WAITING" : "NO_ACCOUNT";
}

const placeOf = (a: Pick<Appointment, "unitMembership" | "groupMembership">): Place =>
  a.groupMembership
    ? { kind: "group", unitId: a.groupMembership.unitId, groupId: a.groupMembership.groupId }
    : a.unitMembership
      ? { kind: "unit", unitId: a.unitMembership.unitId }
      : ORG;

const unitOf = (a: Appointment) => a.groupMembership?.group.unit ?? a.unitMembership?.unit ?? null;
const appointmentTitle = (a: Appointment) => {
  const unit = unitOf(a);
  return positionTitle(a.position, unit ? titleUnit(unit) : null);
};
const placeLabel = (a: Appointment) =>
  a.groupMembership ? `${a.groupMembership.group.name} (${a.groupMembership.group.unit.title})` : (a.unitMembership?.unit.title ?? "الفوج");

/** The stored choices of a position at one place. */
async function choicesAt(db: Tx, positionId: string, place: Place) {
  const at = {
    positionId,
    unitId: place.kind === "organization" ? null : place.unitId,
    groupId: place.kind === "group" ? place.groupId : null,
  };
  return (await loadOfficeChoices(db, [at]))(at);
}

/**
 * Why these grants don't allow giving this access there, or null: everything
 * it takes (neededToGive) must be held at that place or above, and health
 * needs roles.grant.health (04 §5).
 */
async function refusal(db: Tx, actor: Actor, grants: Grants, a: Appointment): Promise<"HEALTH_GRANT_REQUIRED" | "PRIVILEGE_ESCALATION" | null> {
  const place = placeOf(a);
  const role = a.position.role!.permissions.map((p) => p.permission);
  const needed = [...neededToGive(a.position, role, await choicesAt(db, a.position.id, place))];
  if (needed.some(isProtected) && !holdsAt(grants, "roles.grant.health", ORGANIZATION)) return "HEALTH_GRANT_REQUIRED";
  return !confersAny(grants) && needed.some((p) => !isProtected(p) && !evaluate(grants, p, place)) ? "PRIVILEGE_ESCALATION" : null;
}

const SCOPE_OF_LEVEL: Record<PositionLevel, ScopeType> = { TROOP: "ORGANIZATION", UNIT: "UNIT", GROUP: "GROUP" };

/** Creates the grant of a waiting access. The database checks it against the appointment once more. */
async function give(tx: Tx, actor: Actor, a: Appointment) {
  const role = a.position.role!;
  const unitId = a.unitMembership?.unitId ?? null;
  const groupId = a.groupMembership?.groupId ?? null;
  const user = a.member.user!;
  const grant = await tx.roleAssignment.create({
    data: {
      userId: user.id,
      roleId: role.id,
      scopeType: SCOPE_OF_LEVEL[a.level],
      unitId,
      groupId,
      grantedById: actor.userId,
      officialAssignmentId: a.id,
    },
  });
  await auditTx(tx, actor, "role.grant", { resource: "user", id: user.id }, {
    assignmentId: grant.id,
    role: role.key,
    scope: SCOPE_OF_LEVEL[a.level],
    unitId,
    groupId,
    protected: role.permissions.some((p) => isProtected(p.permission)),
    appointmentId: a.id,
  });
}

/**
 * Gives the access of current appointments that wait for it, where the actor
 * may: called when a member is appointed, when their account is created,
 * linked or reactivated. The caller has authorised its own change. Returns
 * each appointment's state after it.
 */
export async function giveOfficeAccess(tx: Tx, actor: Actor, grants: Grants, of: { appointmentId: string } | { memberId: string }) {
  const rows = await tx.officialAssignment.findMany({
    where: { endDate: null, ...("appointmentId" in of ? { id: of.appointmentId } : { memberId: of.memberId }) },
    select: ACCESS_SELECT,
  });
  const states: OfficeAccessState[] = [];
  for (const a of rows) {
    let state = accessState(a);
    if (state === "WAITING" && (await refusal(tx, actor, grants, a)) === null) {
      await give(tx, actor, a);
      state = a.startDate > beirutToday() ? "LATER" : "LIVE";
    }
    states.push(state);
  }
  return states;
}

const confirmInput = z.object({ appointmentId: idSchema });

/**
 * Confirms a waiting access («صلاحيات بانتظار التأكيد»): by an account
 * administrator who may give all of it. Read again here, under the same rules.
 */
export async function confirmOfficeAccess(actor: Actor, input: z.input<typeof confirmInput>) {
  const { appointmentId } = parseInput(confirmInput, input);
  return inTransaction(async (tx) => {
    const grants = await authorize(tx, actor, "users.manage", ORG);
    const a = await tx.officialAssignment.findFirst({ where: { id: appointmentId, endDate: null }, select: ACCESS_SELECT });
    if (!a || accessState(a) !== "WAITING") fail("OFFICE_ACCESS_NONE");
    const refused = await refusal(tx, actor, grants, a);
    if (refused) fail(refused);
    await give(tx, actor, a);
  });
}

const WAITING = {
  endDate: null,
  position: { role: { is: { retiredAt: null } } },
  member: { user: { is: { isActive: true } } },
  roleAssignments: { none: { revokedAt: null } },
} as const satisfies Prisma.OfficialAssignmentWhereInput;

/**
 * The accesses waiting for a confirmation, oldest first, for account
 * administrators; of one account, or of all. A member's name appears only to
 * those who may read it.
 */
export async function waitingOfficeAccess(db: Tx, actor: Actor, grants: Grants, userId?: string) {
  const rows = await db.officialAssignment.findMany({
    where: { ...WAITING, ...(userId ? { member: { user: { is: { isActive: true, id: userId } } } } : {}) },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 200,
    select: ACCESS_SELECT,
  });
  if (!rows.length) return [];
  const scope = memberScopeWhere(grants, "members.read");
  const [visible, byHand] = await Promise.all([
    scope ? db.member.findMany({ where: { AND: [{ id: { in: rows.map((r) => r.memberId) } }, scope] }, select: { id: true } }) : [],
    // The same role given by hand at the same place: it stays after the appointment ends, so it is worth seeing.
    db.roleAssignment.findMany({
      where: { userId: { in: rows.map((r) => r.member.user!.id) }, revokedAt: null, officialAssignmentId: null },
      select: { userId: true, roleId: true, unitId: true, groupId: true },
    }),
  ]);
  const names = new Set(visible.map((m) => m.id));
  const out = [];
  for (const a of rows) {
    const user = a.member.user!;
    const refused = await refusal(db, actor, grants, a);
    out.push({
      appointmentId: a.id,
      title: appointmentTitle(a),
      place: placeLabel(a),
      startDate: a.startDate,
      roleName: a.position.role!.nameAr,
      health: a.position.role!.permissions.some((p) => isProtected(p.permission)),
      user: { id: user.id, displayName: user.displayName, username: user.username },
      member: names.has(a.memberId) ? { id: a.member.id, fullName: a.member.fullName, memberCode: a.member.memberCode } : null,
      givenByHand: byHand.some(
        (h) =>
          h.userId === user.id &&
          h.roleId === a.position.role!.id &&
          h.unitId === (a.unitMembership?.unitId ?? null) &&
          h.groupId === (a.groupMembership?.groupId ?? null),
      ),
      /** Null: the reader may confirm it. */
      refused,
    });
  }
  return out;
}

/** How many accesses wait, for the home page; null for anyone who can't confirm any. */
export async function countWaitingOfficeAccess(actor: Actor): Promise<number | null> {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    if (!holdsAt(grants, "users.manage", ORGANIZATION)) return null;
    return db.officialAssignment.count({ where: WAITING });
  });
}

/** The access of a member's current appointments, by appointment (the caller has decided who may see it). */
export async function officeAccessOf(db: Tx, memberId: string) {
  const rows = await db.officialAssignment.findMany({ where: { memberId, endDate: null }, select: ACCESS_SELECT });
  return new Map(rows.map((a) => [a.id, accessState(a)]));
}

// ======================================================== what an office may do

/** Whether a member of this stage's group may hold this position (the cubs' groups have no offices, D115). */
export const groupOfficeAllowed = (position: { level: PositionLevel; office: string | null }, stage: { groupOffices: boolean } | null | undefined) =>
  position.level !== "GROUP" || position.office === null || stage?.groupOffices !== false;

const officesInput = z.object({ unitId: idSchema.optional(), groupId: idSchema.optional() });

/**
 * «صلاحيات المهامّ»: the places whose offices the reader sets (offices.manage),
 * and, for one of them, each position with what it starts with, what is on
 * now, what the reader may turn on, and who holds it.
 */
export async function getOfficesScreen(actor: Actor, input: z.input<typeof officesInput> = {}) {
  const wanted = parseInput(officesInput, input);
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const may = (place: Place) => evaluate(grants, "offices.manage", place);
    const units = await db.orgNode.findMany({
      where: { kind: "unit" },
      orderBy: [{ order: "asc" }, { title: "asc" }],
      select: { id: true, title: true, scoutGroups: { where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } } },
    });
    const places = {
      troop: may(ORG),
      units: units.flatMap((u) => {
        const whole = may({ kind: "unit", unitId: u.id });
        const groups = u.scoutGroups.filter((g) => whole || may({ kind: "group", unitId: u.id, groupId: g.id }));
        return whole || groups.length ? [{ id: u.id, title: u.title, whole, groups }] : [];
      }),
    };
    if (!places.troop && !places.units.length) fail("FORBIDDEN");

    let place: Place;
    if (wanted.groupId) {
      const unit = places.units.find((u) => u.groups.some((g) => g.id === wanted.groupId));
      if (!unit) fail("FORBIDDEN");
      place = { kind: "group", unitId: unit.id, groupId: wanted.groupId };
    } else if (wanted.unitId) {
      const unit = places.units.find((u) => u.id === wanted.unitId);
      if (!unit?.whole) fail("FORBIDDEN");
      place = { kind: "unit", unitId: unit.id };
    } else if (places.troop) {
      place = ORG;
    } else {
      const first = places.units[0];
      place = first.whole ? { kind: "unit", unitId: first.id } : { kind: "group", unitId: first.id, groupId: first.groups[0].id };
    }

    const level: PositionLevel = place.kind === "organization" ? "TROOP" : place.kind === "unit" ? "UNIT" : "GROUP";
    const unit = place.kind === "organization" ? null : await loadUnit(db, place.unitId);
    const [positions, choices, holders] = await Promise.all([
      db.position.findMany({
        where: { level, isActive: true, OR: [{ unitId: null }, ...(unit ? [{ unitId: unit.id }] : [])] },
        orderBy: [{ order: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          key: true,
          level: true,
          category: true,
          order: true,
          office: true,
          titleAr: true,
          titles: { select: { stageId: true, titleAr: true } },
          role: { select: { description: true, permissions: { select: { permission: true } } } },
        },
      }),
      db.officeOption.findMany({
        where: {
          unitId: place.kind === "organization" ? null : place.unitId,
          groupId: place.kind === "group" ? place.groupId : null,
        },
        select: { positionId: true, permission: true, allowed: true },
      }),
      db.officialAssignment.findMany({
        where: {
          endDate: null,
          level,
          ...(place.kind === "group"
            ? { groupMembership: { groupId: place.groupId } }
            : place.kind === "unit"
              ? { unitMembership: { unitId: place.unitId } }
              : {}),
        },
        orderBy: { startDate: "asc" },
        select: ACCESS_SELECT,
      }),
    ]);
    const scope = memberScopeWhere(grants, "members.read");
    const visible = new Set(
      scope && holders.length
        ? (await db.member.findMany({ where: { AND: [{ id: { in: holders.map((h) => h.memberId) } }, scope] }, select: { id: true } })).map((m) => m.id)
        : [],
    );
    const group = place.kind === "group" ? places.units.flatMap((u) => u.groups).find((g) => g.id === (place as { groupId: string }).groupId)! : null;

    return {
      places,
      place: {
        level,
        unitId: unit?.id ?? null,
        groupId: group?.id ?? null,
        title: group ? `${unit?.stage?.groupTermAr ?? "مجموعة"} ${group.name} (${unit!.title})` : (unit?.title ?? "الفوج"),
        unitTerm: unit ? unitTerm(unit) : null,
      },
      positions: positions
        .filter((p) => groupOfficeAllowed(p, unit?.stage))
        // The leaders from the top down, then the others in their order.
        .sort((a, b) => Number(b.category === "LEADERSHIP") - Number(a.category === "LEADERSHIP") || (a.category === "LEADERSHIP" ? b.order - a.order : 0))
        .map((p) => {
          const role = p.role?.permissions.map((x) => x.permission) ?? [];
          const now = withOfficeOptions(p, role, choices.filter((c) => c.positionId === p.id));
          const held = holders.filter((h) => h.position.id === p.id);
          return {
            id: p.id,
            title: positionTitle(p, unit),
            /** What a fixed office may do, in words. */
            roleDescription: p.role?.description || null,
            // What is on now, and what the reader may turn on: the rest of the catalogue isn't theirs to give.
            options: officeOptionsOf(p).flatMap((o) => {
              const on = now.has(o.permission);
              const may = mayTurnOn(grants, place, o.permission, role);
              return on || may
                ? [
                    {
                      permission: o.permission,
                      label: OPTION_LABEL.get(o.permission)?.label ?? o.permission,
                      group: OPTION_LABEL.get(o.permission)?.group ?? "",
                      on,
                      byDefault: role.includes(o.permission),
                      mayTurnOn: may,
                      mayTurnOff: mayChange(grants, place, o.permission),
                    },
                  ]
                : [];
            }),
            holders: held.map((h) => ({
              appointmentId: h.id,
              member: visible.has(h.memberId) ? { id: h.member.id, fullName: h.member.fullName } : null,
              access: accessState(h),
            })),
          };
        }),
    };
  });
}

/**
 * A leader changes in an office only what they hold there themselves; the
 * troop leader, anything (D126, D130). So a unit's leader neither hands out
 * nor takes away its treasurer's book.
 */
const mayChange = (grants: Grants, place: Place, permission: Permission) => evaluate(grants, permission, place) || confersAny(grants);

/** Turning on: what the reader may change, or what the office's own role gives back. */
const mayTurnOn = (grants: Grants, place: Place, permission: Permission, role: Iterable<string>) =>
  [...role].includes(permission) || mayChange(grants, place, permission);

/** Each permission's name and group, as the roles screen shows them. */
const OPTION_LABEL = new Map(PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => [p.key, { label: p.label, group: g.label }] as const)));

const setOptionsInput = z.object({
  positionId: idSchema,
  /** For a unit's offices. */
  unitId: idSchema.optional(),
  /** For a group's offices. */
  groupId: idSchema.optional(),
  /** The options that are on; the others are off. */
  on: z.array(z.string().trim().max(60)).max(80),
});

/**
 * Sets what one office may do at one level, for that level only: whoever
 * holds offices.manage there. Turning on follows mayTurnOn, turning off
 * mayChange. Everyone holding the office there gets the change on
 * their next request.
 */
export async function setOfficeOptions(actor: Actor, input: z.input<typeof setOptionsInput>) {
  const data = parseInput(setOptionsInput, input);
  return inTransaction(async (tx) => {
    const position = await tx.position.findUnique({
      where: { id: data.positionId },
      select: {
        id: true,
        key: true,
        level: true,
        unitId: true,
        office: true,
        isActive: true,
        role: { select: { permissions: { select: { permission: true } } } },
      },
    });
    if (!position) fail("POSITION_NOT_FOUND");

    let place: Place = ORG;
    if (position.level === "UNIT") {
      if (!data.unitId || data.groupId) fail("INVALID_INPUT", { fields: ["unitId"] });
      place = { kind: "unit", unitId: (await loadUnit(tx, data.unitId)).id };
    } else if (position.level === "GROUP") {
      if (!data.groupId) fail("INVALID_INPUT", { fields: ["groupId"] });
      const group = await tx.scoutGroup.findUnique({ where: { id: data.groupId }, select: { id: true, unitId: true } });
      if (!group) fail("GROUP_NOT_FOUND");
      place = { kind: "group", unitId: group.unitId, groupId: group.id };
    } else if (data.unitId || data.groupId) {
      fail("INVALID_INPUT", { fields: ["unitId"] });
    }
    const grants = await authorize(tx, actor, "offices.manage", place);
    if (!position.isActive) fail("POSITION_ARCHIVED");
    if (position.unitId && (place.kind === "organization" || place.unitId !== position.unitId)) fail("POSITION_OF_ANOTHER_UNIT");
    if (place.kind === "group" && !groupOfficeAllowed(position, (await loadUnit(tx, place.unitId)).stage)) fail("GROUP_OFFICES_NOT_USED");

    const options = officeOptionsOf(position);
    if (!options.length) fail("OFFICE_OPTIONS_FIXED");
    const unknown = data.on.filter((p) => !options.some((o) => o.permission === p));
    if (unknown.length) fail("UNKNOWN_PERMISSION", { fields: unknown.map((p) => `on.${p}`) });
    const wanted = withNeeded(position, data.on as Permission[]);

    const at = { unitId: place.kind === "organization" ? null : place.unitId, groupId: place.kind === "group" ? place.groupId : null };
    const role = new Set(position.role?.permissions.map((p) => p.permission) ?? []);
    const before = withOfficeOptions(position, role, await choicesAt(tx, position.id, place));
    const added = options.filter((o) => wanted.has(o.permission) && !before.has(o.permission));
    const removed = options.filter((o) => !wanted.has(o.permission) && before.has(o.permission));
    if (!added.length && !removed.length) return { changed: false };
    if (added.some((o) => !mayTurnOn(grants, place, o.permission, role))) fail("OFFICE_OPTION_NOT_YOURS");
    if (removed.some((o) => !mayChange(grants, place, o.permission))) fail("OFFICE_OPTION_NOT_YOURS");

    // Only the differences from the role are kept: an option back to its default has no row.
    await tx.officeOption.deleteMany({ where: { positionId: position.id, ...at } });
    const rows = options.filter((o) => wanted.has(o.permission) !== role.has(o.permission));
    if (rows.length) {
      await tx.officeOption.createMany({
        data: rows.map((o) => ({
          positionId: position.id,
          level: position.level,
          ...at,
          permission: o.permission,
          allowed: wanted.has(o.permission),
          updatedById: actor.userId,
        })),
      });
    }
    await auditTx(tx, actor, "office.options", { resource: "position", id: position.id }, {
      level: position.level,
      ...at,
      added: added.map((o) => o.permission).join(",") || undefined,
      removed: removed.map((o) => o.permission).join(",") || undefined,
    });
    return { changed: true };
  });
}

/** Whether the reader sets the offices of some level (the menu's link). */
export const managesOffices = (grants: Grants) => grants.grants.some((g) => roleGrants(g, "offices.manage"));
