import { z } from "zod";
import type { GroupMembership, OfficialAssignment, UnitMembership } from "@prisma/client";
import type { Grants } from "@/modules/access";
import { authorize, type Actor, type Target } from "./access";
import { auditTx, dateSchema, idSchema, inTransaction, isoDay, parseInput, sameOrAfter, textSchema, type Tx } from "./common";
import { fail } from "./errors";
import { giveOfficeAccess, groupOfficeAllowed, type OfficeAccessState } from "./offices";
import { loadUnit, type UnitContext } from "./structure";

/**
 * Placement: one current unit membership per member, any number of current
 * group memberships inside that unit, appointments anchored on the membership
 * their level requires. Periods are [startDate, endDate): on its end date the
 * member is already out, so a transfer on day D ends the old unit on D and
 * starts the new one on D. Nothing is ever deleted; ending sets endDate.
 */

export type PlacementWarning = { code: "GENDER_MISMATCH"; message: string };

const GENDER_MISMATCH: PlacementWarning = {
  code: "GENDER_MISMATCH",
  message: "تنبيه: جنس العضو لا يطابق الجنس المحدّد لهذه الوحدة. تمّ الحفظ لأنّ هذه القاعدة تنبيه فقط.",
};

export function genderWarnings(member: { gender: string | null }, unit: UnitContext): PlacementWarning[] {
  return member.gender && unit.gender && member.gender !== unit.gender ? [GENDER_MISMATCH] : [];
}

/** The core columns services decide on; the profile sections' columns are read by their own services. */
const CORE_MEMBER = {
  id: true,
  memberCode: true,
  associationNumber: true,
  fullName: true,
  gender: true,
  dateOfBirth: true,
  membershipStatus: true,
  activityStatus: true,
  registryStatus: true,
} as const;

export async function loadMember(db: Tx, memberId: string) {
  const member = await db.member.findUnique({ where: { id: memberId }, select: CORE_MEMBER });
  if (!member) fail("MEMBER_NOT_FOUND");
  return member;
}

/**
 * A member as an authorization target. The access module resolves it from
 * stored data: their current unit and groups (a member without a current unit
 * is visible at troop level only), and former members need troop-level access
 * to former members (04-authorization §3).
 */
export const memberTarget = (memberId: string): Target => ({ kind: "member", memberId });

const currentUnitMembership = (db: Tx, memberId: string) =>
  db.unitMembership.findFirst({ where: { memberId, endDate: null } });

type Ending = { date: Date; reason: string; actor: Actor };

async function endAssignments(tx: Tx, assignments: OfficialAssignment[], { date, reason, actor }: Ending) {
  for (const a of assignments) {
    if (!sameOrAfter(date, a.startDate)) fail("END_BEFORE_START");
    await tx.officialAssignment.update({
      where: { id: a.id },
      data: { endDate: date, endReason: reason, endedById: actor.userId, endedAt: new Date() },
    });
  }
}

/** Ends a group membership and, first, the appointments that hang from it. */
async function closeGroupMembership(tx: Tx, gm: GroupMembership, ending: Ending) {
  if (!sameOrAfter(ending.date, gm.startDate)) fail("END_BEFORE_START");
  const assignments = await tx.officialAssignment.findMany({ where: { groupMembershipId: gm.id, endDate: null } });
  await endAssignments(tx, assignments, ending);
  await tx.groupMembership.update({
    where: { id: gm.id },
    data: { endDate: ending.date, endReason: ending.reason, endedById: ending.actor.userId, endedAt: new Date() },
  });
  return assignments.length;
}

/** Ends a unit membership after everything that hangs from it, in hierarchy order, on the same date. */
async function closeUnitMembership(tx: Tx, um: UnitMembership, ending: Ending) {
  if (!sameOrAfter(ending.date, um.startDate)) fail("END_BEFORE_START");
  let assignments = 0;
  const groups = await tx.groupMembership.findMany({ where: { unitMembershipId: um.id, endDate: null } });
  for (const gm of groups) assignments += await closeGroupMembership(tx, gm, ending);
  const unitLevel = await tx.officialAssignment.findMany({ where: { unitMembershipId: um.id, endDate: null } });
  await endAssignments(tx, unitLevel, ending);
  assignments += unitLevel.length;
  await tx.unitMembership.update({
    where: { id: um.id },
    data: { endDate: ending.date, endReason: ending.reason, endedById: ending.actor.userId, endedAt: new Date() },
  });
  return { groupMemberships: groups.length, assignments };
}

/**
 * Ends everything a member currently holds (unit, groups, unit/group and troop
 * appointments): used when their membership of the troop ends.
 */
export async function closeAllPlacements(tx: Tx, memberId: string, ending: Ending) {
  const um = await currentUnitMembership(tx, memberId);
  const ended = um ? await closeUnitMembership(tx, um, ending) : { groupMemberships: 0, assignments: 0 };
  const troopLevel = await tx.officialAssignment.findMany({ where: { memberId, endDate: null } });
  await endAssignments(tx, troopLevel, ending);
  return { unitMembership: um?.id ?? null, groupMemberships: ended.groupMemberships, assignments: ended.assignments + troopLevel.length };
}

// ========================================================== unit membership

const placeInput = z.object({
  memberId: idSchema,
  unitId: idSchema,
  startDate: dateSchema,
  notes: textSchema(500).default(""),
});

/**
 * Places a member who has no current unit into a unit. Needs placement rights
 * both on the unit and on the member: a member without a unit is visible at
 * troop level only, so a unit's leadership can't pull in someone it can't see
 * (in practice: the registry officer or secretary places new members).
 */
export async function placeInUnit(actor: Actor, input: z.input<typeof placeInput>) {
  const { memberId, unitId, startDate, notes } = parseInput(placeInput, input);
  return inTransaction(async (tx) => {
    const member = await loadMember(tx, memberId);
    const unit = await loadUnit(tx, unitId);
    await authorize(tx, actor, "placement.manage", memberTarget(member.id));
    await authorize(tx, actor, "placement.manage", { kind: "unit", unitId: unit.id });
    if (member.membershipStatus === "ENDED") fail("MEMBERSHIP_ENDED");
    if (await currentUnitMembership(tx, member.id)) fail("ALREADY_IN_UNIT");
    const unitMembership = await tx.unitMembership.create({
      data: { memberId: member.id, unitId: unit.id, startDate, notes, createdById: actor.userId },
    });
    const warnings = genderWarnings(member, unit);
    await auditTx(tx, actor, "placement.unit.join", { resource: "member", id: member.id }, {
      unitMembershipId: unitMembership.id,
      unitId: unit.id,
      startDate: isoDay(startDate),
      warnings: warnings.map((w) => w.code).join(",") || undefined,
    });
    return { unitMembership, warnings };
  });
}

const transferInput = z.object({
  memberId: idSchema,
  toUnitId: idSchema,
  date: dateSchema,
  reason: textSchema(300).default(""),
});

/**
 * Transfer to another unit, as one transaction: the appointments, group
 * memberships and unit membership in the old unit end on `date` (kept as
 * history), and a new unit membership starts on `date`. Troop-level
 * appointments are unaffected. The new unit's groups are chosen afterwards;
 * nothing is copied automatically.
 */
export async function transferToUnit(actor: Actor, input: z.input<typeof transferInput>) {
  const { memberId, toUnitId, date, reason } = parseInput(transferInput, input);
  return inTransaction(async (tx) => {
    const member = await loadMember(tx, memberId);
    const current = await currentUnitMembership(tx, member.id);
    if (!current) fail("NOT_IN_UNIT");
    const target = await loadUnit(tx, toUnitId);
    if (current.unitId === target.id) fail("SAME_UNIT");
    await authorize(tx, actor, "placement.manage", { kind: "unit", unitId: current.unitId });
    await authorize(tx, actor, "placement.manage", { kind: "unit", unitId: target.id });
    const ended = await closeUnitMembership(tx, current, { date, reason: reason ? `transfer: ${reason}` : "transfer", actor });
    const unitMembership = await tx.unitMembership.create({
      data: { memberId: member.id, unitId: target.id, startDate: date, notes: reason, createdById: actor.userId },
    });
    const warnings = genderWarnings(member, target);
    await auditTx(tx, actor, "placement.transfer", { resource: "member", id: member.id }, {
      fromUnitId: current.unitId,
      toUnitId: target.id,
      date: isoDay(date),
      endedGroupMemberships: ended.groupMemberships,
      endedAssignments: ended.assignments,
      warnings: warnings.map((w) => w.code).join(",") || undefined,
    });
    return { unitMembership, ended, warnings };
  });
}

const leaveUnitInput = z.object({ memberId: idSchema, date: dateSchema, reason: textSchema(300).default("") });

/** The member leaves their unit but stays in the troop (their groups and unit/group appointments end too). */
export async function leaveUnit(actor: Actor, input: z.input<typeof leaveUnitInput>) {
  const { memberId, date, reason } = parseInput(leaveUnitInput, input);
  return inTransaction(async (tx) => {
    const member = await loadMember(tx, memberId);
    const current = await currentUnitMembership(tx, member.id);
    if (!current) fail("NOT_IN_UNIT");
    await authorize(tx, actor, "placement.manage", { kind: "unit", unitId: current.unitId });
    const ended = await closeUnitMembership(tx, current, { date, reason, actor });
    await auditTx(tx, actor, "placement.unit.leave", { resource: "member", id: member.id }, {
      unitMembershipId: current.id,
      unitId: current.unitId,
      date: isoDay(date),
      endedGroupMemberships: ended.groupMemberships,
      endedAssignments: ended.assignments,
    });
    return ended;
  });
}

const formerViewInput = z.object({ unitMembershipId: idSchema, visible: z.boolean() });

/**
 * After a member left a unit, whether that unit may still see them. A troop
 * decision (troop leader / secretary), per departure; off by default.
 */
export async function setFormerUnitVisibility(actor: Actor, input: z.input<typeof formerViewInput>) {
  const { unitMembershipId, visible } = parseInput(formerViewInput, input);
  return inTransaction(async (tx) => {
    const um = await tx.unitMembership.findUnique({ where: { id: unitMembershipId } });
    if (!um) fail("MEMBERSHIP_NOT_FOUND");
    await authorize(tx, actor, "members.former.manage", { kind: "organization" });
    if (!um.endDate) fail("FORMER_VIEW_NEEDS_END");
    const updated = await tx.unitMembership.update({ where: { id: um.id }, data: { formerUnitMayView: visible } });
    await auditTx(tx, actor, "placement.former-view.set", { resource: "member", id: um.memberId }, {
      unitMembershipId: um.id,
      unitId: um.unitId,
      visible,
    });
    return updated;
  });
}

// ========================================================= group membership

const joinGroupInput = z.object({
  memberId: idSchema,
  groupId: idSchema,
  startDate: dateSchema,
  notes: textSchema(500).default(""),
});

/**
 * Adds a member to a group of their current unit (a member may be in several
 * groups). Needs placement rights on the group and on the member, so a group's
 * leader can't take in a member of another group they can't see.
 */
export async function joinGroup(actor: Actor, input: z.input<typeof joinGroupInput>) {
  const { memberId, groupId, startDate, notes } = parseInput(joinGroupInput, input);
  return inTransaction(async (tx) => {
    const member = await loadMember(tx, memberId);
    const group = await tx.scoutGroup.findUnique({ where: { id: groupId } });
    if (!group) fail("GROUP_NOT_FOUND");
    await authorize(tx, actor, "placement.manage", memberTarget(member.id));
    await authorize(tx, actor, "placement.manage", { kind: "group", unitId: group.unitId, groupId: group.id });
    if (!group.isActive) fail("GROUP_ARCHIVED");
    const um = await currentUnitMembership(tx, member.id);
    if (!um) fail("NOT_IN_UNIT");
    if (um.unitId !== group.unitId) fail("GROUP_OF_ANOTHER_UNIT");
    if (!sameOrAfter(startDate, um.startDate)) fail("STARTS_BEFORE_PARENT");
    const existing = await tx.groupMembership.findFirst({ where: { memberId: member.id, groupId: group.id, endDate: null } });
    if (existing) fail("ALREADY_IN_GROUP");
    const groupMembership = await tx.groupMembership.create({
      data: {
        memberId: member.id,
        unitId: group.unitId,
        groupId: group.id,
        unitMembershipId: um.id,
        startDate,
        notes,
        createdById: actor.userId,
      },
    });
    await auditTx(tx, actor, "placement.group.join", { resource: "member", id: member.id }, {
      groupMembershipId: groupMembership.id,
      groupId: group.id,
      startDate: isoDay(startDate),
    });
    return groupMembership;
  });
}

const leaveGroupInput = z.object({ groupMembershipId: idSchema, date: dateSchema, reason: textSchema(300).default("") });

/** Ends a group membership (and, first, the appointments that hang from it). */
export async function leaveGroup(actor: Actor, input: z.input<typeof leaveGroupInput>) {
  const { groupMembershipId, date, reason } = parseInput(leaveGroupInput, input);
  return inTransaction(async (tx) => {
    const gm = await tx.groupMembership.findUnique({ where: { id: groupMembershipId } });
    if (!gm) fail("MEMBERSHIP_NOT_FOUND");
    await authorize(tx, actor, "placement.manage", { kind: "group", unitId: gm.unitId, groupId: gm.groupId });
    if (gm.endDate) fail("ALREADY_ENDED");
    const endedAssignments = await closeGroupMembership(tx, gm, { date, reason, actor });
    await auditTx(tx, actor, "placement.group.leave", { resource: "member", id: gm.memberId }, {
      groupMembershipId: gm.id,
      groupId: gm.groupId,
      date: isoDay(date),
      endedAssignments,
    });
    return { endedAssignments };
  });
}

// ============================================================ appointments

const appointInput = z.object({
  memberId: idSchema,
  positionId: idSchema,
  /** Required for GROUP positions: the group (the member's current membership in it is the anchor). */
  groupId: idSchema.optional(),
  startDate: dateSchema,
  appointingAuthority: textSchema(200).default(""),
  appointmentRef: textSchema(200).default(""),
  notes: textSchema(500).default(""),
});

/**
 * Appoints a member to a position. The anchor is found from stored data: the
 * member's current membership of the given group (GROUP positions), their
 * current unit membership (UNIT positions), none (TROOP positions). An
 * appointment never creates a membership.
 *
 * A member who has an account gets the position's access with it (12-offices.md
 * §4): at once when the actor may give all of it, else once someone who may
 * confirms it. `access` says which.
 */
export async function appoint(actor: Actor, input: z.input<typeof appointInput>) {
  const data = parseInput(appointInput, input);
  return inTransaction(async (tx) => {
    const member = await loadMember(tx, data.memberId);
    const position = await tx.position.findUnique({ where: { id: data.positionId } });
    if (!position) fail("POSITION_NOT_FOUND");

    // Scope first (from stored data), authorization next, details after: an
    // unauthorised caller learns nothing about the member's placement.
    let scope: Target;
    let grants: Grants;
    let anchor: { groupMembershipId?: string; unitMembershipId?: string } = {};
    let anchorStart: Date | null = null;
    if (position.level === "GROUP") {
      if (!data.groupId) fail("INVALID_INPUT", { fields: ["groupId"] });
      const group = await tx.scoutGroup.findUnique({ where: { id: data.groupId }, select: { id: true, unitId: true } });
      if (!group) fail("GROUP_NOT_FOUND");
      scope = { kind: "group", unitId: group.unitId, groupId: group.id };
      grants = await authorize(tx, actor, "appointments.manage", scope);
      if (!groupOfficeAllowed(position, (await loadUnit(tx, group.unitId)).stage)) fail("GROUP_OFFICES_NOT_USED");
      const gm = await tx.groupMembership.findFirst({ where: { memberId: member.id, groupId: group.id, endDate: null } });
      if (!gm) fail("NEEDS_GROUP_MEMBERSHIP");
      if (position.unitId && position.unitId !== gm.unitId) fail("POSITION_OF_ANOTHER_UNIT");
      anchor = { groupMembershipId: gm.id };
      anchorStart = gm.startDate;
    } else if (position.level === "UNIT") {
      if (data.groupId) fail("POSITION_LEVEL_ANCHOR");
      const um = await currentUnitMembership(tx, member.id);
      scope = um ? { kind: "unit", unitId: um.unitId } : { kind: "organization" };
      grants = await authorize(tx, actor, "appointments.manage", scope);
      if (!um) fail("NEEDS_UNIT_MEMBERSHIP");
      if (position.unitId && position.unitId !== um.unitId) fail("POSITION_OF_ANOTHER_UNIT");
      anchor = { unitMembershipId: um.id };
      anchorStart = um.startDate;
    } else {
      if (data.groupId) fail("POSITION_LEVEL_ANCHOR");
      scope = { kind: "organization" };
      grants = await authorize(tx, actor, "appointments.manage", scope);
    }
    if (member.membershipStatus === "ENDED") fail("MEMBERSHIP_ENDED");
    if (!position.isActive) fail("POSITION_ARCHIVED");
    if (anchorStart && !sameOrAfter(data.startDate, anchorStart)) fail("STARTS_BEFORE_PARENT");

    const duplicate = await tx.officialAssignment.findFirst({
      where: {
        memberId: member.id,
        positionId: position.id,
        endDate: null,
        groupMembershipId: anchor.groupMembershipId ?? null,
        unitMembershipId: anchor.unitMembershipId ?? null,
      },
      select: { id: true },
    });
    if (duplicate) fail("DUPLICATE_ASSIGNMENT");
    if (position.maxHolders !== null) {
      const holders = await tx.officialAssignment.count({
        where: {
          positionId: position.id,
          endDate: null,
          ...(scope.kind === "group"
            ? { groupMembership: { groupId: scope.groupId } }
            : scope.kind === "unit"
              ? { unitMembership: { unitId: scope.unitId } }
              : {}),
        },
      });
      // Checked again, race-free, by the database (rf_assignment_guard).
      if (holders >= position.maxHolders) fail("MAX_HOLDERS");
    }

    const assignment = await tx.officialAssignment.create({
      data: {
        memberId: member.id,
        positionId: position.id,
        level: position.level,
        ...anchor,
        startDate: data.startDate,
        appointingAuthority: data.appointingAuthority,
        appointmentRef: data.appointmentRef,
        notes: data.notes,
        createdById: actor.userId,
      },
    });
    await auditTx(tx, actor, "appointment.create", { resource: "member", id: member.id }, {
      assignmentId: assignment.id,
      positionId: position.id,
      level: position.level,
      groupId: scope.kind === "group" ? scope.groupId : undefined,
      unitId: scope.kind !== "organization" ? scope.unitId : undefined,
      startDate: isoDay(data.startDate),
    });
    const [access = "NONE"] = await giveOfficeAccess(tx, actor, grants, { appointmentId: assignment.id });
    return { ...assignment, access: access as OfficeAccessState };
  });
}

const endAssignmentInput = z.object({ assignmentId: idSchema, date: dateSchema, reason: textSchema(300).default("") });

/** Ends an appointment; the record stays in the member's history. The access it gave ends with it (database). */
export async function endAssignment(actor: Actor, input: z.input<typeof endAssignmentInput>) {
  const { assignmentId, date, reason } = parseInput(endAssignmentInput, input);
  return inTransaction(async (tx) => {
    const a = await tx.officialAssignment.findUnique({
      where: { id: assignmentId },
      include: { groupMembership: { select: { unitId: true, groupId: true } }, unitMembership: { select: { unitId: true } } },
    });
    if (!a) fail("ASSIGNMENT_NOT_FOUND");
    const scope: Target = a.groupMembership
      ? { kind: "group", unitId: a.groupMembership.unitId, groupId: a.groupMembership.groupId }
      : a.unitMembership
        ? { kind: "unit", unitId: a.unitMembership.unitId }
        : { kind: "organization" };
    await authorize(tx, actor, "appointments.manage", scope);
    if (a.endDate) fail("ALREADY_ENDED");
    await endAssignments(tx, [a], { date, reason, actor });
    await auditTx(tx, actor, "appointment.end", { resource: "member", id: a.memberId }, {
      assignmentId: a.id,
      positionId: a.positionId,
      date: isoDay(date),
    });
    return tx.officialAssignment.findUniqueOrThrow({ where: { id: a.id } });
  });
}
