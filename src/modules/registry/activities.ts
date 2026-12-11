import { z } from "zod";
import type { Prisma, ScoutingActivityLevel } from "@prisma/client";
import { evaluate, holdsAt, ORGANIZATION, roleGrants, type Grants, type Permission, type ResolvedTarget } from "@/modules/access";
import { actorGrants, type Actor } from "./access";
import { auditTx, changedFields, dateSchema, idSchema, inTransaction, isoDay, parseInput, requiredTextSchema, textSchema, type Tx } from "./common";
import { cleanListName } from "./course-lists";
import { fail } from "./errors";

/**
 * Activities and attendance (increment 7a; docs/platform/07-activities-
 * attendance.md, decisions D99–D101).
 *
 * An activity is held once, at troop, unit or group level; a weekly meeting
 * is one activity each week. Attendance is taken day by day: one row per
 * member, activity and day, whose unit and group are the member's on that
 * day, filled by the database from the memberships (never by the client).
 * Guests are kept by name only. Nothing is deleted: activities are
 * cancelled (only while nothing is recorded on them), rows and guests
 * removed with a reason.
 *
 * Who (the user's answer of 2026-12-10): the secretaries. activities.manage
 * is checked against the activity's level (a group activity on its group,
 * its unit or the troop; a unit activity on its unit or the troop; a troop
 * activity at troop level). attendance.record is checked against the
 * member's current unit or group, or the unit or group the row was recorded
 * under (question 12: a unit keeps correcting its own past activities after
 * a member moves). A member with no unit that day is recorded at troop level
 * by whoever manages troop activities (D100).
 *
 * The audit log names the activity, the member, the day and the fields
 * changed, never their values (D40); a guest's name is never in it.
 */

type Place = { level: ScoutingActivityLevel; unitId: string | null; groupId: string | null };
type At = { unitId: string | null; groupId: string | null };

/** Readers of activities: whoever reads members, manages activities or records attendance somewhere. */
export const ACTIVITY_READ_PERMISSIONS: readonly Permission[] = ["members.read", "activities.manage", "attendance.record"];

/** Today in Beirut, as a date at UTC midnight (how @db.Date values are compared). */
export function beirutToday(now = new Date()): Date {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Beirut", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return new Date(`${day}T00:00:00.000Z`);
}

/** The target an activity's management is checked against. */
export function placeTarget(p: Place): ResolvedTarget {
  if (p.level === "GROUP" && p.unitId && p.groupId) return { kind: "group", unitId: p.unitId, groupId: p.groupId };
  if (p.level === "UNIT" && p.unitId) return { kind: "unit", unitId: p.unitId };
  return { kind: "organization" };
}

export const canManageActivity = (grants: Grants, p: Place) => evaluate(grants, "activities.manage", placeTarget(p));

/** May the actor mark, correct or remove a member's row recorded (or to be recorded) under `at`? (07 §5) */
export function mayRecordRow(grants: Grants, member: ResolvedTarget, at: At): boolean {
  if (evaluate(grants, "attendance.record", member)) return true;
  if (at.unitId && at.groupId && evaluate(grants, "attendance.record", { kind: "group", unitId: at.unitId, groupId: at.groupId })) return true;
  if (at.unitId && evaluate(grants, "attendance.record", { kind: "unit", unitId: at.unitId })) return true;
  // A member with no unit that day (a troop-level leader at a troop activity): troop level only (04 §3, D100).
  return at.unitId === null && holdsAt(grants, "activities.manage", ORGANIZATION);
}

/** May the actor see a member's row: they read the member, or the unit or group it was recorded under, or may record it. */
export function mayReadRow(grants: Grants, member: ResolvedTarget, at: At): boolean {
  if (evaluate(grants, "members.read", member)) return true;
  if (at.unitId && at.groupId && evaluate(grants, "members.read", { kind: "group", unitId: at.unitId, groupId: at.groupId })) return true;
  if (at.unitId && evaluate(grants, "members.read", { kind: "unit", unitId: at.unitId })) return true;
  return mayRecordRow(grants, member, at);
}

/** A row's note is personal data: whoever may record the row, or reads the member's personal data (question 7). */
export const mayReadNote = (grants: Grants, member: ResolvedTarget, at: At) =>
  mayRecordRow(grants, member, at) || evaluate(grants, "members.personal.read", member);

/** Members resolved as authorization targets (current placement, departures the troop opened), with what a sheet shows. */
export async function resolvedMembers(db: Tx, ids: readonly string[]) {
  const rows = await db.member.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: {
      id: true,
      fullName: true,
      memberCode: true,
      membershipStatus: true,
      activityStatus: true,
      unitMemberships: { where: { OR: [{ endDate: null }, { formerUnitMayView: true }] }, select: { unitId: true, endDate: true } },
      groupMemberships: { where: { endDate: null }, select: { groupId: true } },
    },
  });
  return new Map(
    rows.map((m) => [
      m.id,
      {
        id: m.id,
        fullName: m.fullName,
        memberCode: m.memberCode,
        membershipStatus: m.membershipStatus,
        activityStatus: m.activityStatus,
        target: {
          kind: "member",
          ended: m.membershipStatus === "ENDED",
          unitId: m.unitMemberships.find((um) => um.endDate === null)?.unitId ?? null,
          groupIds: m.groupMemberships.map((g) => g.groupId),
          formerUnitIds: m.unitMemberships.filter((um) => um.endDate !== null).map((um) => um.unitId),
        } as ResolvedTarget,
      },
    ]),
  );
}

/**
 * Each member's unit and group on a day, as the database will record them
 * (rf_attendance_row): the unit membership valid that day (the latest
 * started on a transfer day), and the activity's own group if the member
 * was in it, else their only group that day.
 */
export async function placesOnDay(db: Tx, memberIds: readonly string[], day: Date, activityGroupId: string | null) {
  const out = new Map<string, At>();
  if (!memberIds.length) return out;
  const unitRows = await db.unitMembership.findMany({
    where: { memberId: { in: [...memberIds] }, startDate: { lte: day }, OR: [{ endDate: null }, { endDate: { gte: day } }] },
    orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
    select: { id: true, memberId: true, unitId: true },
  });
  const chosen = new Map<string, { id: string; unitId: string }>();
  for (const r of unitRows) if (!chosen.has(r.memberId)) chosen.set(r.memberId, r);
  const groupRows = chosen.size
    ? await db.groupMembership.findMany({
        where: { unitMembershipId: { in: [...chosen.values()].map((c) => c.id) }, startDate: { lte: day }, OR: [{ endDate: null }, { endDate: { gte: day } }] },
        select: { unitMembershipId: true, groupId: true },
      })
    : [];
  for (const id of memberIds) {
    const um = chosen.get(id);
    if (!um) {
      out.set(id, { unitId: null, groupId: null });
      continue;
    }
    const groups = groupRows.filter((g) => g.unitMembershipId === um.id).map((g) => g.groupId);
    const groupId = activityGroupId && groups.includes(activityGroupId) ? activityGroupId : groups.length === 1 ? groups[0] : null;
    out.set(id, { unitId: um.unitId, groupId });
  }
  return out;
}

// ================================================================== activities

const levelSchema = z.enum(["TROOP", "UNIT", "GROUP"]);
const timeSchema = z.union([z.literal(""), z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/)]).optional();
const optionalEnd = z.union([z.literal(""), dateSchema]).nullable().optional();

const createActivityInput = z.object({
  typeId: idSchema,
  level: levelSchema,
  unitId: idSchema.nullable().optional(),
  groupId: idSchema.nullable().optional(),
  /** The units a troop activity concerns. */
  unitIds: z.array(idSchema).max(100).optional(),
  title: textSchema(200).optional(),
  startDate: dateSchema,
  endDate: optionalEnd,
  startTime: timeSchema,
  endTime: timeSchema,
  location: textSchema(200).optional(),
  description: textSchema(1000).optional(),
});

const updateActivityInput = z.object({
  activityId: idSchema,
  typeId: idSchema.optional(),
  unitIds: z.array(idSchema).max(100).optional(),
  title: textSchema(200).optional(),
  startDate: dateSchema.optional(),
  endDate: optionalEnd,
  startTime: timeSchema,
  endTime: timeSchema,
  location: textSchema(200).optional(),
  description: textSchema(1000).optional(),
});

const ACTIVITY_KEYS = ["typeId", "title", "startDate", "endDate", "startTime", "endTime", "location", "description"] as const;

/** The place of a new activity, from stored data: a group's unit is the group's, whatever the client sent. */
async function placeOf(tx: Tx, level: ScoutingActivityLevel, unitId: string | null | undefined, groupId: string | null | undefined): Promise<Place> {
  if (level === "TROOP") return { level, unitId: null, groupId: null };
  if (level === "UNIT") {
    if (!unitId) fail("ACTIVITY_PLACE_REQUIRED", { fields: ["unitId"] });
    const unit = await tx.orgNode.findUnique({ where: { id: unitId }, select: { kind: true } });
    if (!unit || unit.kind !== "unit") fail("UNIT_NOT_FOUND");
    return { level, unitId, groupId: null };
  }
  if (!groupId) fail("ACTIVITY_PLACE_REQUIRED", { fields: ["groupId"] });
  const group = await tx.scoutGroup.findUnique({ where: { id: groupId }, select: { unitId: true, isActive: true } });
  if (!group) fail("GROUP_NOT_FOUND");
  if (!group.isActive) fail("GROUP_ARCHIVED");
  return { level, unitId: group.unitId, groupId };
}

async function typeFor(tx: Tx, typeId: string, current: string | null) {
  const type = await tx.scoutingActivityType.findUnique({ where: { id: typeId } });
  if (!type) fail("ACTIVITY_TYPE_NOT_FOUND");
  if (!type.isActive && type.id !== current) fail("OPTION_INACTIVE");
  return type;
}

/** Sets the units a troop activity concerns; returns whether they changed. A unit with attendance stays (database). */
async function setActivityUnits(tx: Tx, actor: Actor, activityId: string, unitIds: readonly string[]) {
  const wanted = [...new Set(unitIds)];
  if (wanted.length) {
    const units = await tx.orgNode.findMany({ where: { id: { in: wanted }, kind: "unit" }, select: { id: true } });
    if (units.length !== wanted.length) fail("UNIT_NOT_FOUND");
  }
  const current = (await tx.scoutingActivityUnit.findMany({ where: { activityId }, select: { unitId: true } })).map((u) => u.unitId);
  const add = wanted.filter((id) => !current.includes(id));
  const drop = current.filter((id) => !wanted.includes(id));
  if (add.length) await tx.scoutingActivityUnit.createMany({ data: add.map((unitId) => ({ activityId, unitId, createdById: actor.userId })) });
  if (drop.length) await tx.scoutingActivityUnit.deleteMany({ where: { activityId, unitId: { in: drop } } });
  return add.length + drop.length > 0;
}

export async function createActivity(actor: Actor, input: z.input<typeof createActivityInput>) {
  const data = parseInput(createActivityInput, input);
  return inTransaction(async (tx) => {
    const grants = await actorGrants(tx, actor);
    const place = await placeOf(tx, data.level, data.unitId, data.groupId);
    if (!canManageActivity(grants, place)) fail("FORBIDDEN");
    if (place.level !== "TROOP" && data.unitIds?.length) fail("ACTIVITY_UNITS_TROOP_ONLY");
    if (data.endDate && data.endDate < data.startDate) fail("END_BEFORE_START", { fields: ["endDate"] });
    const type = await typeFor(tx, data.typeId, null);
    let location = data.location ?? "";
    // A unit's weekly meeting takes the unit's published meeting place when none is given (D99, confirmed 2026-12-11).
    if (!location && type.key === "weekly_meeting" && place.unitId) {
      location = (await tx.orgNode.findUnique({ where: { id: place.unitId }, select: { meetingLocation: true } }))?.meetingLocation.trim() ?? "";
    }
    const created = await tx.scoutingActivity.create({
      data: {
        typeId: type.id,
        title: data.title || type.labelAr,
        level: place.level,
        unitId: place.unitId,
        groupId: place.groupId,
        startDate: data.startDate,
        endDate: data.endDate || null,
        startTime: data.startTime ?? "",
        endTime: data.endTime ?? "",
        location,
        description: data.description ?? "",
        createdById: actor.userId,
        updatedById: actor.userId,
      },
    });
    if (place.level === "TROOP" && data.unitIds?.length) await setActivityUnits(tx, actor, created.id, data.unitIds);
    await auditTx(tx, actor, "activity.create", { resource: "activity", id: created.id }, { level: place.level, unitId: place.unitId, groupId: place.groupId });
    return { id: created.id };
  });
}

async function activityForChange(tx: Tx, grants: Grants, activityId: string) {
  const activity = await tx.scoutingActivity.findUnique({ where: { id: activityId } });
  if (!activity) fail("ACTIVITY_NOT_FOUND");
  if (!canManageActivity(grants, activity)) fail("FORBIDDEN");
  if (activity.cancelledAt) fail("ACTIVITY_CANCELLED");
  return activity;
}

export async function updateActivity(actor: Actor, input: z.input<typeof updateActivityInput>) {
  const { activityId, unitIds, ...fields } = parseInput(updateActivityInput, input);
  return inTransaction(async (tx) => {
    const grants = await actorGrants(tx, actor);
    const before = await activityForChange(tx, grants, activityId);
    if (unitIds !== undefined && before.level !== "TROOP" && unitIds.length) fail("ACTIVITY_UNITS_TROOP_ONLY");
    if (fields.typeId !== undefined) await typeFor(tx, fields.typeId, before.typeId);
    const next: Record<string, unknown> = {};
    for (const k of ACTIVITY_KEYS) {
      const v = fields[k];
      if (v === undefined) continue;
      next[k] = k === "endDate" ? v || null : k === "title" ? v || before.title : v;
    }
    // Before the database's day check, which would otherwise speak first.
    const start = (next.startDate as Date | undefined) ?? before.startDate;
    const end = "endDate" in next ? (next.endDate as Date | null) : before.endDate;
    if (end && end < start) fail("END_BEFORE_START", { fields: ["endDate"] });
    const changed = changedFields(before as unknown as Record<string, unknown>, { ...before, ...next }, [...ACTIVITY_KEYS]);
    if (changed.length) {
      await tx.scoutingActivity.update({ where: { id: activityId }, data: { ...(next as Prisma.ScoutingActivityUncheckedUpdateInput), updatedById: actor.userId } });
    }
    if (before.level === "TROOP" && unitIds !== undefined && (await setActivityUnits(tx, actor, activityId, unitIds))) changed.push("units");
    if (changed.length) await auditTx(tx, actor, "activity.update", { resource: "activity", id: activityId }, { fields: changed.join(",") });
    return { changed };
  });
}

const cancelActivityInput = z.object({ activityId: idSchema, reason: textSchema(500) });

/** Cancels an activity that has nothing recorded on it (database): final, with a reason. */
export async function cancelActivity(actor: Actor, input: z.input<typeof cancelActivityInput>) {
  const data = parseInput(cancelActivityInput, input);
  if (!data.reason) fail("CANCEL_REASON_REQUIRED", { fields: ["reason"] });
  return inTransaction(async (tx) => {
    const grants = await actorGrants(tx, actor);
    await activityForChange(tx, grants, data.activityId);
    await tx.scoutingActivity.update({
      where: { id: data.activityId },
      data: { cancelledAt: new Date(), cancelledById: actor.userId, cancelReason: data.reason, updatedById: actor.userId },
    });
    await auditTx(tx, actor, "activity.cancel", { resource: "activity", id: data.activityId });
    return { cancelled: true };
  });
}

// ================================================================== attendance

const statusSchema = z.enum(["PRESENT", "LATE", "ABSENT", "EXCUSED"]);
const recordAttendanceInput = z.object({
  activityId: idSchema,
  day: dateSchema,
  entries: z
    .array(z.object({ memberId: idSchema, status: statusSchema, note: textSchema(300).optional() }))
    .max(500),
});

/**
 * Attendance is written only on an activity the actor sees (07 §5): a
 * secretary marks their members on their own unit's, group's and the
 * troop's activities, not on another unit's they cannot open.
 */
async function mustSee(tx: Tx, grants: Grants, activity: Place) {
  const scopes = await activityScopes(tx, grants);
  if (!scopes || !activityVisible(scopes, activity)) fail("FORBIDDEN");
}

/** Checks a day against the activity before the database does, for a clear message. */
function checkDay(activity: { startDate: Date; endDate: Date | null; cancelledAt: Date | null }, day: Date) {
  if (activity.cancelledAt) fail("ACTIVITY_CANCELLED");
  const last = activity.endDate ?? activity.startDate;
  if (day < activity.startDate || day > last) fail("ATTENDANCE_DAY_OUTSIDE", { fields: ["day"] });
  if (day > beirutToday()) fail("ATTENDANCE_FUTURE", { fields: ["day"] });
}

/**
 * Saves a day's sheet: each entry marks (or corrects) one member's status,
 * and their note when given. A row is created or changed only if the actor
 * may record it (the member's current unit or group, or the row's).
 * Unchanged rows are left alone and not audited.
 */
export async function recordAttendance(actor: Actor, input: z.input<typeof recordAttendanceInput>) {
  const data = parseInput(recordAttendanceInput, input);
  const ids = data.entries.map((e) => e.memberId);
  if (new Set(ids).size !== ids.length) fail("INVALID_INPUT", { fields: ["entries"] });
  return inTransaction(async (tx) => {
    const grants = await actorGrants(tx, actor);
    const activity = await tx.scoutingActivity.findUnique({ where: { id: data.activityId } });
    if (!activity) fail("ACTIVITY_NOT_FOUND");
    await mustSee(tx, grants, activity);
    checkDay(activity, data.day);
    const members = await resolvedMembers(tx, ids);
    if (members.size !== new Set(ids).size) fail("MEMBER_NOT_FOUND");
    const existing = new Map(
      (await tx.attendanceRecord.findMany({ where: { activityId: activity.id, day: data.day, memberId: { in: ids }, removedAt: null } })).map((r) => [r.memberId, r]),
    );
    const places = await placesOnDay(tx, ids.filter((id) => !existing.has(id)), data.day, activity.groupId);
    let created = 0;
    let updated = 0;
    for (const entry of data.entries) {
      const member = members.get(entry.memberId)!;
      const row = existing.get(entry.memberId);
      const at = row ? { unitId: row.unitId, groupId: row.groupId } : places.get(entry.memberId)!;
      if (!mayRecordRow(grants, member.target, at)) fail("FORBIDDEN");
      const meta = { activityId: activity.id, memberId: entry.memberId, day: isoDay(data.day) };
      if (row) {
        const next = { status: entry.status, note: entry.note ?? row.note };
        const fields = changedFields(row, next, ["status", "note"]);
        if (!fields.length) continue;
        await tx.attendanceRecord.update({ where: { id: row.id }, data: { ...next, updatedById: actor.userId } });
        await auditTx(tx, actor, "attendance.update", { resource: "attendance", id: row.id }, { ...meta, fields: fields.join(",") });
        updated++;
      } else {
        if (member.membershipStatus === "ENDED") fail("ATTENDANCE_MEMBER_ENDED");
        const r = await tx.attendanceRecord.create({
          data: {
            activityId: activity.id,
            day: data.day,
            memberId: entry.memberId,
            status: entry.status,
            note: entry.note ?? "",
            createdById: actor.userId,
            updatedById: actor.userId,
          },
        });
        await auditTx(tx, actor, "attendance.create", { resource: "attendance", id: r.id }, meta);
        created++;
      }
    }
    return { created, updated };
  });
}

const removeRowInput = z.object({ id: idSchema, reason: textSchema(500) });

/** Removes a wrong attendance row: kept, frozen, with who, when and why. */
export async function removeAttendance(actor: Actor, input: z.input<typeof removeRowInput>) {
  const data = parseInput(removeRowInput, input);
  if (!data.reason) fail("REMOVAL_REASON_REQUIRED", { fields: ["reason"] });
  return inTransaction(async (tx) => {
    const grants = await actorGrants(tx, actor);
    const row = await tx.attendanceRecord.findUnique({ where: { id: data.id }, include: { activity: { select: { level: true, unitId: true, groupId: true } } } });
    if (!row || row.removedAt) fail("ATTENDANCE_NOT_FOUND");
    await mustSee(tx, grants, row.activity);
    const member = (await resolvedMembers(tx, [row.memberId])).get(row.memberId)!;
    if (!mayRecordRow(grants, member.target, row)) fail("FORBIDDEN");
    await tx.attendanceRecord.update({
      where: { id: row.id },
      data: { removedAt: new Date(), removedById: actor.userId, removedReason: data.reason, updatedById: actor.userId },
    });
    await auditTx(tx, actor, "attendance.remove", { resource: "attendance", id: row.id }, { activityId: row.activityId, memberId: row.memberId, day: isoDay(row.day) });
    return { removed: true };
  });
}

// ================================================================== guests

/** Guests are added by whoever manages the activity, or records attendance for its unit, group or one of its units. */
export function mayManageGuests(grants: Grants, activity: Place, unitIds: readonly string[]) {
  if (canManageActivity(grants, activity)) return true;
  if (activity.level === "TROOP") return unitIds.some((unitId) => evaluate(grants, "attendance.record", { kind: "unit", unitId }));
  return evaluate(grants, "attendance.record", placeTarget(activity));
}

const addGuestInput = z.object({ activityId: idSchema, day: dateSchema, fullName: requiredTextSchema(150), note: textSchema(300).optional() });

export async function addGuest(actor: Actor, input: z.input<typeof addGuestInput>) {
  const data = parseInput(addGuestInput, input);
  return inTransaction(async (tx) => {
    const grants = await actorGrants(tx, actor);
    const activity = await tx.scoutingActivity.findUnique({ where: { id: data.activityId }, include: { units: { select: { unitId: true } } } });
    if (!activity) fail("ACTIVITY_NOT_FOUND");
    if (!mayManageGuests(grants, activity, activity.units.map((u) => u.unitId))) fail("FORBIDDEN");
    checkDay(activity, data.day);
    const guest = await tx.activityGuest.create({
      data: { activityId: activity.id, day: data.day, fullName: cleanListName(data.fullName), note: data.note ?? "", createdById: actor.userId, updatedById: actor.userId },
    });
    await auditTx(tx, actor, "activity_guest.create", { resource: "activity_guest", id: guest.id }, { activityId: activity.id, day: isoDay(data.day) });
    return { id: guest.id };
  });
}

export async function removeGuest(actor: Actor, input: z.input<typeof removeRowInput>) {
  const data = parseInput(removeRowInput, input);
  if (!data.reason) fail("REMOVAL_REASON_REQUIRED", { fields: ["reason"] });
  return inTransaction(async (tx) => {
    const grants = await actorGrants(tx, actor);
    const guest = await tx.activityGuest.findUnique({
      where: { id: data.id },
      include: { activity: { include: { units: { select: { unitId: true } } } } },
    });
    if (!guest || guest.removedAt) fail("GUEST_NOT_FOUND");
    if (!mayManageGuests(grants, guest.activity, guest.activity.units.map((u) => u.unitId))) fail("FORBIDDEN");
    await tx.activityGuest.update({
      where: { id: guest.id },
      data: { removedAt: new Date(), removedById: actor.userId, removedReason: data.reason, updatedById: actor.userId },
    });
    await auditTx(tx, actor, "activity_guest.remove", { resource: "activity_guest", id: guest.id }, { activityId: guest.activityId, day: isoDay(guest.day) });
    return { removed: true };
  });
}

// ================================================================== the types of activity

const typeKeeper = (grants: Grants) => {
  if (!holdsAt(grants, "reference-data.manage", ORGANIZATION)) fail("FORBIDDEN");
};

const labelSchema = requiredTextSchema(100).transform(cleanListName);

/** A key for a type added in the application: stable, never shown. */
const newTypeKey = () => `t_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;

export async function createActivityType(actor: Actor, input: { labelAr: string }) {
  const data = parseInput(z.object({ labelAr: labelSchema }), input);
  return inTransaction(async (tx) => {
    typeKeeper(await actorGrants(tx, actor));
    const last = await tx.scoutingActivityType.aggregate({ _max: { order: true } });
    const type = await tx.scoutingActivityType.create({
      data: { key: newTypeKey(), labelAr: data.labelAr, order: (last._max.order ?? 0) + 10, createdById: actor.userId, updatedById: actor.userId },
    });
    await auditTx(tx, actor, "activity_type.create", { resource: "activity_type", id: type.id });
    return { id: type.id };
  });
}

const updateTypeInput = z.object({ typeId: idSchema, labelAr: labelSchema.optional(), isActive: z.boolean().optional(), order: z.number().int().min(0).max(100000).optional() });

export async function updateActivityType(actor: Actor, input: z.input<typeof updateTypeInput>) {
  const { typeId, ...fields } = parseInput(updateTypeInput, input);
  return inTransaction(async (tx) => {
    typeKeeper(await actorGrants(tx, actor));
    const before = await tx.scoutingActivityType.findUnique({ where: { id: typeId } });
    if (!before) fail("ACTIVITY_TYPE_NOT_FOUND");
    const next = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
    const changed = changedFields(before, { ...before, ...next }, ["labelAr", "isActive", "order"]);
    if (!changed.length) return { changed };
    await tx.scoutingActivityType.update({ where: { id: typeId }, data: { ...next, updatedById: actor.userId } });
    await auditTx(tx, actor, "activity_type.update", { resource: "activity_type", id: typeId }, { fields: changed.join(",") });
    return { changed };
  });
}

// ================================================================== who sees activities

/**
 * The places whose activities a user sees (07 §5): everything at troop
 * level; otherwise troop activities, their units' activities, their groups'
 * activities and the unit activities of their groups' units. Null: no
 * reader permission at all.
 */
export async function activityScopes(db: Tx, grants: Grants) {
  const relevant = grants.grants.filter((g) => ACTIVITY_READ_PERMISSIONS.some((p) => roleGrants(g, p)));
  if (!relevant.length) return null;
  if (relevant.some((g) => g.scope.type === "ORGANIZATION")) return { all: true as const, unitIds: [] as string[], groupIds: [] as string[], groupUnitIds: [] as string[] };
  const unitIds = [...new Set(relevant.flatMap((g) => (g.scope.type === "UNIT" ? [g.scope.unitId] : [])))];
  const groupIds = [...new Set(relevant.flatMap((g) => (g.scope.type === "GROUP" ? [g.scope.groupId] : [])))];
  const groupUnitIds = groupIds.length
    ? [...new Set((await db.scoutGroup.findMany({ where: { id: { in: groupIds } }, select: { unitId: true } })).map((g) => g.unitId))]
    : [];
  return { all: false as const, unitIds, groupIds, groupUnitIds };
}

/** The same rule as visibleActivityWhere, for an activity already read. */
export function activityVisible(scopes: NonNullable<Awaited<ReturnType<typeof activityScopes>>>, a: Place): boolean {
  if (scopes.all || a.level === "TROOP") return true;
  if (a.unitId && scopes.unitIds.includes(a.unitId)) return true;
  if (a.groupId && scopes.groupIds.includes(a.groupId)) return true;
  return a.level === "UNIT" && !!a.unitId && scopes.groupUnitIds.includes(a.unitId);
}

export function visibleActivityWhere(scopes: NonNullable<Awaited<ReturnType<typeof activityScopes>>>): Prisma.ScoutingActivityWhereInput {
  if (scopes.all) return {};
  return {
    OR: [
      { level: "TROOP" },
      ...(scopes.unitIds.length ? [{ unitId: { in: scopes.unitIds } }] : []),
      ...(scopes.groupIds.length ? [{ groupId: { in: scopes.groupIds } }] : []),
      ...(scopes.groupUnitIds.length ? [{ level: "UNIT" as const, unitId: { in: scopes.groupUnitIds } }] : []),
    ],
  };
}
