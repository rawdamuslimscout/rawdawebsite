import { holdsAt, ORGANIZATION, type Permission } from "@/modules/access";
import { allowed, authorize, type Actor } from "./access";
import { auditTx, idSchema, inTransaction, parseInput, read, type Tx } from "./common";
import { fail } from "./errors";
import { loadHealthProposals } from "./health-edits";
import { memberTarget } from "./placement";
import { healthSeen } from "./profile";
import { siblingsBlock } from "./siblings";
import { loadCustomBlocks } from "./custom-fields";
import { loadMemberConfig } from "./member-config";
import { formView } from "./form-view";

/**
 * Read models of the profile pages (sections 1–5). Each class of data is read
 * only when the reader holds that class's permission on the member, so a
 * column the reader may not see is never selected:
 *   personal (P) and restricted (R) on the profile page,
 *   health (H) on its own page, and every opening of it is audited.
 * Flags tell the page which forms to offer; the services check again.
 */

const HEAD = { id: true, memberCode: true, fullName: true, membershipStatus: true } as const;

/** Inactive options stay listed when the member's data still uses them, so a stored answer isn't lost from the form. */
const listWhere = (inUse: (string | null)[]) => {
  const ids = inUse.filter((x): x is string => !!x);
  return { OR: [{ isActive: true }, ...(ids.length ? [{ id: { in: ids } }] : [])] };
};
const OPTION = { id: true, labelAr: true, isActive: true } as const;
const OPTION_OTHER = { ...OPTION, isOther: true } as const;
const ORDER = [{ order: "asc" as const }, { labelAr: "asc" as const }];

/**
 * The personal sections of one member. `internal` adds what only the registry
 * sees: notes, and entries removed as wrong (with who removed them and why).
 * Without it (the member's own view) those are left out.
 */
export async function loadPersonalSections(db: Tx, memberId: string, internal: boolean) {
  const removed = internal ? {} : { removedAt: null };
  const rowExtras = { removedAt: true, removedById: true, removeReason: true, notes: true } as const;
  const m = await db.member.findUniqueOrThrow({
    where: { id: memberId },
    select: {
      dateOfBirth: true,
      placeOfBirth: true,
      maritalStatus: true,
      personalPhone: true,
      personalPhoneSource: true,
      email: true,
      isEmployed: true,
      family: { select: { motherMaidenName: true, fatherPhone: true, motherPhone: true } },
      addresses: {
        where: removed,
        orderBy: [{ isCurrent: "desc" }, { startDate: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
        select: {
          id: true,
          addressType: true,
          governorateId: true,
          governorate: { select: { labelAr: true } },
          district: true,
          neighborhood: true,
          street: true,
          building: true,
          floor: true,
          landline: true,
          isCurrent: true,
          startDate: true,
          endDate: true,
          ...rowExtras,
        },
      },
      education: {
        where: removed,
        orderBy: [{ isCurrent: "desc" }, { startDate: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
        select: {
          id: true,
          institutionName: true,
          institutionTypeId: true,
          institutionType: { select: { labelAr: true } },
          currentLevel: true,
          specialization: true,
          qualificationTypeId: true,
          qualificationType: { select: { labelAr: true } },
          graduationStatus: true,
          startDate: true,
          graduationDate: true,
          isCurrent: true,
          ...rowExtras,
        },
      },
      employments: {
        where: removed,
        orderBy: [{ isCurrent: "desc" }, { startDate: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
        select: {
          id: true,
          isCurrent: true,
          employerName: true,
          employerAddress: true,
          employerPhone: true,
          jobTitleId: true,
          jobTitle: { select: { labelAr: true, isOther: true } },
          jobTitleOther: true,
          jobCategory: true,
          employmentType: true,
          startDate: true,
          endDate: true,
          scheduleStart: true,
          scheduleEnd: true,
          scheduleNote: true,
          workdays: true,
          ...rowExtras,
        },
      },
      emergencyContacts: {
        where: removed,
        orderBy: [{ order: "asc" }, { createdAt: "asc" }],
        select: { id: true, fullName: true, relationship: true, phone: true, altPhone: true, order: true, ...rowExtras },
      },
    },
  });

  const removers = [...m.addresses, ...m.education, ...m.employments, ...m.emergencyContacts].flatMap((r) => (r.removedById ? [r.removedById] : []));
  const names = removers.length
    ? new Map(
        (await db.user.findMany({ where: { id: { in: [...new Set(removers)] } }, select: { id: true, displayName: true } })).map((u) => [u.id, u.displayName]),
      )
    : new Map<string, string>();
  const finish = <R extends { removedAt: Date | null; removedById: string | null; removeReason: string | null; notes: string }>(row: R) => {
    const { removedById, removeReason, removedAt, notes, ...rest } = row;
    return internal
      ? { ...rest, notes, removed: removedAt ? { at: removedAt, by: (removedById && names.get(removedById)) ?? null, reason: removeReason ?? "" } : null }
      : { ...rest, notes: "", removed: null };
  };

  return {
    details: {
      dateOfBirth: m.dateOfBirth,
      placeOfBirth: m.placeOfBirth,
      maritalStatus: m.maritalStatus,
      personalPhone: m.personalPhone,
      personalPhoneSource: m.personalPhoneSource,
      email: m.email,
      isEmployed: m.isEmployed,
    },
    family: m.family ?? { motherMaidenName: null, fatherPhone: null, motherPhone: null },
    addresses: m.addresses.map(finish),
    education: m.education.map(finish),
    employments: m.employments.map(finish),
    emergencyContacts: m.emergencyContacts.map(finish),
  };
}

async function loadRestricted(db: Tx, memberId: string) {
  const m = await db.member.findUniqueOrThrow({
    where: { id: memberId },
    select: {
      nationalityId: true,
      nationality: { select: { labelAr: true, isOther: true } },
      nationalityOther: true,
      civilRegistryNumber: true,
      civilRegistryPlace: true,
    },
  });
  return m;
}

/**
 * The profile page of a member: sections 1–4, their siblings in the troop
 * (12c2) and the emergency contacts. Needs members.read; each class of data
 * is added only with its permission. `siblingSearch`: a writer looking for a
 * sibling to link, by name or code.
 */
export async function getMemberProfileScreen(actor: Actor, memberId: string, wanted: { siblingSearch?: string | null } = {}) {
  const id = parseInput(idSchema, memberId);
  return read(async (db) => {
    const head = await db.member.findUnique({ where: { id }, select: HEAD });
    if (!head) fail("MEMBER_NOT_FOUND");
    const target = memberTarget(id);
    const grants = await authorize(db, actor, "members.read", target);
    const may = (p: Permission) => allowed(db, grants, p, target);
    const [readP, writeP, readR, writeR, readH] = await Promise.all([
      may("members.personal.read"),
      may("members.personal.write"),
      may("members.restricted.read"),
      may("members.restricted.write"),
      may("members.health.read"),
    ]);
    const personal = readP ? await loadPersonalSections(db, id, true) : null;
    const restricted = readR ? await loadRestricted(db, id) : null;

    const editP = readP && writeP;
    const editR = readR && writeR;
    const options = {
      nationalities: editR
        ? await db.nationality.findMany({ where: listWhere([restricted!.nationalityId]), select: OPTION_OTHER, orderBy: ORDER })
        : [],
      governorates: editP
        ? await db.governorate.findMany({ where: listWhere(personal!.addresses.map((a) => a.governorateId)), select: OPTION, orderBy: ORDER })
        : [],
      institutionTypes: editP
        ? await db.institutionType.findMany({ where: listWhere(personal!.education.map((e) => e.institutionTypeId)), select: OPTION_OTHER, orderBy: ORDER })
        : [],
      qualificationTypes: editP
        ? await db.qualificationType.findMany({ where: listWhere(personal!.education.map((e) => e.qualificationTypeId)), select: OPTION_OTHER, orderBy: ORDER })
        : [],
      jobTitles: editP
        ? await db.jobTitle.findMany({ where: listWhere(personal!.employments.map((e) => e.jobTitleId)), select: OPTION_OTHER, orderBy: ORDER })
        : [],
    };

    // The troop's own fields of these sections (increment 4d), each by its own access; the form as this member is asked it (13c).
    const config = await loadMemberConfig(db, id);
    const custom = readP || readR ? await loadCustomBlocks(db, grants, id, ["personal", "education", "residence", "employment", "emergency"], { config }) : null;
    const siblings = readP ? await siblingsBlock(db, grants, id, { write: editP, search: wanted.siblingSearch?.slice(0, 80) ?? null }) : null;

    return {
      member: head,
      /** The official form's names, order and what it no longer asks (13a). */
      form: formView(config),
      personal,
      restricted,
      custom,
      options,
      siblings,
      can: {
        editPersonal: editP,
        editRestricted: editR,
        /** Removing a wrong entry: troop-level registry staff only (02 §8). */
        removeEntries: editP && holdsAt(grants, "members.personal.write", ORGANIZATION),
        viewHealth: readH,
      },
    };
  });
}

/**
 * The health page of a member (class H, protected). Needs members.health.read
 * on the member; the reading itself is written to the audit log, in the same
 * transaction, before anything is returned. A reader without the permission
 * gets FORBIDDEN and nothing is logged as read. A waiting change proposed by
 * the unit's secretary (increment 12a2) comes with it, to every such reader.
 */
export async function getMemberHealthScreen(actor: Actor, memberId: string) {
  const id = parseInput(idSchema, memberId);
  return inTransaction(async (tx) => {
    const head = await tx.member.findUnique({ where: { id }, select: HEAD });
    if (!head) fail("MEMBER_NOT_FOUND");
    const target = memberTarget(id);
    const grants = await authorize(tx, actor, "members.health.read", target);
    const [edit, readP, readR] = await Promise.all([
      allowed(tx, grants, "members.health.write", target),
      allowed(tx, grants, "members.personal.read", target),
      allowed(tx, grants, "members.restricted.read", target),
    ]);
    await auditTx(tx, actor, "member.health.read", { resource: "member", id });
    const config = await loadMemberConfig(tx, id);
    const custom = await loadCustomBlocks(tx, grants, id, ["health"], { config });
    const health = await tx.memberHealthProfile.findUnique({
      where: { memberId: id },
      select: {
        bloodType: true,
        tripleVaccine: true,
        polioVaccine: true,
        otherVaccines: true,
        chronicDiseases: true,
        chronicDiseasesDetails: true,
        medicalGlasses: true,
        medicalGlassesDetails: true,
        surgery: true,
        surgeryDetails: true,
        regularMedication: true,
        regularMedicationDetails: true,
        medicationAllergies: true,
        medicationAllergiesDetails: true,
        updatedAt: true,
      },
    });
    const proposals = await loadHealthProposals(tx, actor, grants, id);
    return {
      member: head,
      form: formView(config),
      health,
      /** Sent back with every change: refused when the answers are no longer the ones shown. */
      seen: healthSeen(health),
      custom: custom.health,
      waiting: proposals.waiting,
      past: proposals.past,
      can: { edit, ...proposals.can, viewProfile: readP || readR },
    };
  });
}
