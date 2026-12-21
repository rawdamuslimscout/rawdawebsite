import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  addEmergencyContact,
  addGuest,
  cancelActivity,
  changeMembershipStatus,
  createActivity,
  createActivityType,
  createGroup,
  createMember,
  endMembership,
  getActivitiesScreen,
  getActivityScreen,
  getActivityTypesScreen,
  getMemberAttendanceScreen,
  getMemberHealthScreen,
  getMemberProfileScreen,
  getMemberScreen,
  getWorkspace,
  grantRole,
  joinGroup,
  placeInUnit,
  recordAttendance,
  removeAttendance,
  removeGuest,
  transferToUnit,
  updateActivity,
  updateActivityType,
  updateHealthProfile,
  updateMemberBasics,
  type Actor,
} from "@/modules/registry";
import { beirutToday } from "@/modules/registry/activities";
import { RegistryError, toRegistryError } from "@/modules/registry/errors";
import { createOrg, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// Increment 7a: activities at troop, unit or group level, created by the
// secretaries; attendance taken day by day by the unit and group secretaries,
// each row keeping the unit and group of the member on that day (filled by
// the database); guests by name; nothing deleted (07, D99–D101).

const DAY = 86_400_000;
const today = beirutToday();
/** A day relative to today in Beirut, as YYYY-MM-DD. */
const d = (offset: number) => new Date(today.getTime() + offset * DAY).toISOString().slice(0, 10);

let org: Org;
let admin: Actor;
let gA1: { id: string };
let gA2: { id: string };
let a1: string; // scouts A, group A1; moves to scouts B ten days ago
let a2: string; // scouts A, no group
let s1: string; // scouts A, suspended
let e1: string; // scouts A, left the troop a month ago
let b1: string; // scouts B
let n1: string; // no unit (a troop-level leader)
let troopSecretary: Actor; // creates activities anywhere; records the members with no unit
let unitSecA: Actor;
let unitSecB: Actor;
let groupSecA1: Actor;
let troopLeader: Actor; // reads everything, manages nothing here
let unitLeaderA: Actor; // reads scouts A with their personal data
let groupLeaderA1: Actor; // reads group A1, no personal data
let editor: Actor; // site content only
let weekly: string; // the type "weekly_meeting"
let outing: string; // the type "outing"

async function member(name: string, unitId: string | null, groupId?: string) {
  const m = await createMember(admin, { fullName: name, gender: "MALE" });
  if (unitId) await placeInUnit(admin, { memberId: m.id, unitId, startDate: d(-60) });
  if (groupId) await joinGroup(admin, { memberId: m.id, groupId, startDate: d(-60) });
  return m.id;
}

const typeId = async (key: string) => (await prisma.scoutingActivityType.findUniqueOrThrow({ where: { key } })).id;
const audits = (action: string, targetId: string) => prisma.auditLog.findMany({ where: { action, targetId }, orderBy: { createdAt: "asc" } });
const row = (activityId: string, memberId: string, day: string) =>
  prisma.attendanceRecord.findFirstOrThrow({ where: { activityId, memberId, day: new Date(`${day}T00:00:00.000Z`), removedAt: null } });

before(async () => {
  org = await createOrg("p7a");
  admin = org.actor;
  gA1 = await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة النسور 7a" });
  gA2 = await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة الصقور 7a" });
  a1 = await member("أحمد 7a", org.scoutsA.id, gA1.id);
  a2 = await member("أسامة 7a", org.scoutsA.id);
  s1 = await member("سامر 7a", org.scoutsA.id);
  e1 = await member("عماد 7a", org.scoutsA.id);
  b1 = await member("بلال 7a", org.scoutsB.id);
  n1 = await member("نادر 7a", null);
  await changeMembershipStatus(admin, { memberId: s1, toStatus: "SUSPENDED", effectiveOn: d(-40) });
  await endMembership(admin, { memberId: e1, effectiveOn: d(-30), endReason: "WITHDREW" });
  troopSecretary = (await userWith("ts7a", { role: "troop_secretary", org: true })).actor;
  unitSecA = (await userWith("usa7a", { role: "unit_secretary", unitId: org.scoutsA.id })).actor;
  unitSecB = (await userWith("usb7a", { role: "unit_secretary", unitId: org.scoutsB.id })).actor;
  groupSecA1 = (await userWith("gsa7a", { role: "group_secretary", groupId: gA1.id })).actor;
  troopLeader = (await userWith("tl7a", { role: "troop_leader", org: true })).actor;
  unitLeaderA = (await userWith("ula7a", { role: "unit_leader", unitId: org.scoutsA.id })).actor;
  groupLeaderA1 = (await userWith("gla7a", { role: "group_leader", groupId: gA1.id })).actor;
  editor = (await userWith("ed7a", { role: "site_editor", org: true })).actor;
  weekly = await typeId("weekly_meeting");
  outing = await typeId("outing");
});
after(async () => {
  await prisma.$disconnect();
});

test("the shipped types, and the list kept by whoever keeps reference data", async () => {
  const keys = (await prisma.scoutingActivityType.findMany({ where: { id: { startsWith: "acttype_" } }, select: { key: true } })).map((t) => t.key).sort();
  assert.deepEqual(keys, ["camp", "ceremony", "competition", "hike", "internal_training", "leaders_meeting", "other", "outing", "public_service", "weekly_meeting"]);

  for (const actor of [unitSecA, groupSecA1, unitLeaderA]) {
    await rejectsWith(createActivityType(actor, { labelAr: "نوع لا يُضاف 7a" }), "FORBIDDEN");
    await rejectsWith(getActivityTypesScreen(actor), "FORBIDDEN");
  }
  const type = await createActivityType(troopSecretary, { labelAr: "  زيارة   ميدانية 7a " });
  const created = await prisma.scoutingActivityType.findUniqueOrThrow({ where: { id: type.id } });
  assert.equal(created.labelAr, "زيارة ميدانية 7a");
  assert.match(created.key, /^t_[0-9a-f]{16}$/);
  await rejectsWith(createActivityType(troopSecretary, { labelAr: "زيارة ميدانية 7A" }), "LIST_NAME_TAKEN");
  await rejectsWith(createActivityType(troopSecretary, { labelAr: "مخيّم" }), "LIST_NAME_TAKEN");

  const changed = await updateActivityType(troopSecretary, { typeId: type.id, labelAr: "زيارة 7a", order: 5, isActive: false });
  assert.deepEqual(changed.changed.sort(), ["isActive", "labelAr", "order"]);
  const [audit] = await audits("activity_type.update", type.id);
  assert.ok(!(audit.meta ?? "").includes("زيارة"), "the audit log names fields, never values");
  // A hidden type is refused for new activities.
  await rejectsWith(createActivity(troopSecretary, { typeId: type.id, level: "TROOP", startDate: d(-1) }), "OPTION_INACTIVE");
  const screen = await getActivityTypesScreen(troopSecretary);
  assert.ok(screen.types.some((t) => t.id === type.id && !t.isActive));
  // Two keepers adding the same label at once: the index decides, with the same message.
  const raced = await prisma.scoutingActivityType.create({ data: { key: "raced_7a", labelAr: " زيارة  7A" } }).catch((e: unknown) => e);
  assert.equal((toRegistryError(raced) as RegistryError).code, "LIST_NAME_TAKEN");

  // The database keeps the list: never deleted, the key fixed, one label spaces and case ignored.
  await sqlRejects(`DELETE FROM "ScoutingActivityType" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, type.id);
  await sqlRejects(`UPDATE "ScoutingActivityType" SET "key" = 'other_key' WHERE "id" = $1`, /RF_REFERENCE_KEY_IMMUTABLE/, type.id);
  await sqlRejects(`INSERT INTO "ScoutingActivityType" ("id", "key", "labelAr", "updatedAt") VALUES ($1, 'Bad Key', 'نوع', now())`, /ScoutingActivityType_key_format/, randomUUID());
});

test("activities are created by the secretaries, at the level their role covers; the place is read from the database", async () => {
  // Unit secretary: their unit and its groups.
  const unitMeeting = await createActivity(unitSecA, { typeId: outing, level: "UNIT", unitId: org.scoutsA.id, startDate: d(-3) });
  await createActivity(unitSecA, { typeId: outing, level: "GROUP", groupId: gA2.id, startDate: d(-3) });
  await rejectsWith(createActivity(unitSecA, { typeId: outing, level: "UNIT", unitId: org.scoutsB.id, startDate: d(-3) }), "FORBIDDEN");
  await rejectsWith(createActivity(unitSecA, { typeId: outing, level: "TROOP", startDate: d(-3) }), "FORBIDDEN");
  // Group secretary: their group only.
  await createActivity(groupSecA1, { typeId: outing, level: "GROUP", groupId: gA1.id, startDate: d(-3) });
  await rejectsWith(createActivity(groupSecA1, { typeId: outing, level: "GROUP", groupId: gA2.id, startDate: d(-3) }), "FORBIDDEN");
  await rejectsWith(createActivity(groupSecA1, { typeId: outing, level: "UNIT", unitId: org.scoutsA.id, startDate: d(-3) }), "FORBIDDEN");
  // The leaders do not create activities (the user's answer of 2026-12-10).
  for (const actor of [troopLeader, unitLeaderA, groupLeaderA1, editor]) {
    await rejectsWith(createActivity(actor, { typeId: outing, level: "GROUP", groupId: gA1.id, startDate: d(-3) }), "FORBIDDEN");
  }
  // A group's unit is the group's, whatever the client sends.
  await rejectsWith(createActivity(unitSecB, { typeId: outing, level: "GROUP", groupId: gA1.id, unitId: org.scoutsB.id, startDate: d(-3) }), "FORBIDDEN");
  const groupActivity = await createActivity(admin, { typeId: outing, level: "GROUP", groupId: gA1.id, unitId: org.scoutsB.id, startDate: d(-3) });
  assert.equal((await prisma.scoutingActivity.findUniqueOrThrow({ where: { id: groupActivity.id } })).unitId, org.scoutsA.id);

  // The troop secretary: anywhere, and the units of a troop activity.
  const troopActivity = await createActivity(troopSecretary, { typeId: outing, level: "TROOP", unitIds: [org.scoutsA.id, org.scoutsB.id], startDate: d(-3), title: "رحلة الفوج 7a" });
  assert.equal(await prisma.scoutingActivityUnit.count({ where: { activityId: troopActivity.id } }), 2);
  await rejectsWith(createActivity(troopSecretary, { typeId: outing, level: "UNIT", unitId: org.scoutsA.id, unitIds: [org.scoutsA.id], startDate: d(-3) }), "ACTIVITY_UNITS_TROOP_ONLY");
  await rejectsWith(createActivity(troopSecretary, { typeId: outing, level: "UNIT", startDate: d(-3) }), "ACTIVITY_PLACE_REQUIRED");

  // Dates and times.
  await rejectsWith(createActivity(unitSecA, { typeId: outing, level: "UNIT", unitId: org.scoutsA.id, startDate: d(-3), endDate: d(-4) }), "END_BEFORE_START");
  await rejectsWith(createActivity(unitSecA, { typeId: outing, level: "UNIT", unitId: org.scoutsA.id, startDate: d(-3), startTime: "25:00" }), "INVALID_INPUT");

  // The title defaults to the type; a weekly meeting takes the unit's meeting place when none is given.
  await prisma.orgNode.update({ where: { id: org.scoutsA.id }, data: { meetingLocation: "قاعة المركز 7a" } });
  const meeting = await createActivity(unitSecA, { typeId: weekly, level: "UNIT", unitId: org.scoutsA.id, startDate: d(-2), startTime: "16:00", endTime: "18:00" });
  const stored = await prisma.scoutingActivity.findUniqueOrThrow({ where: { id: meeting.id } });
  assert.equal(stored.title, "اجتماع أسبوعي");
  assert.equal(stored.location, "قاعة المركز 7a");
  assert.equal(stored.startTime, "16:00");
  const [audit] = await audits("activity.create", unitMeeting.id);
  assert.match(audit.meta ?? "", /UNIT/);

  // The database: level and place fixed, never deleted, the place consistent with the level.
  await sqlRejects(`UPDATE "ScoutingActivity" SET "level" = 'TROOP', "unitId" = NULL WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, unitMeeting.id);
  await sqlRejects(`DELETE FROM "ScoutingActivity" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, unitMeeting.id);
  await sqlRejects(
    `INSERT INTO "ScoutingActivity" ("id", "typeId", "title", "level", "unitId", "startDate", "updatedAt") VALUES ($1, $2, 'x', 'TROOP', $3, CURRENT_DATE, now())`,
    /ScoutingActivity_level/,
    randomUUID(),
    outing,
    org.scoutsA.id,
  );
  await sqlRejects(
    `INSERT INTO "ScoutingActivity" ("id", "typeId", "title", "level", "unitId", "groupId", "startDate", "updatedAt") VALUES ($1, $2, 'x', 'GROUP', $3, $4, CURRENT_DATE, now())`,
    /ScoutingActivity_groupId_unitId_fkey/,
    randomUUID(),
    outing,
    org.scoutsB.id,
    gA1.id,
  );
  await sqlRejects(`INSERT INTO "ScoutingActivityUnit" ("activityId", "unitId") VALUES ($1, $2)`, /RF_ACTIVITY_UNITS_TROOP_ONLY/, unitMeeting.id, org.scoutsB.id);
});

test("the sheet: the secretaries mark the members their role covers; the database fills each row's unit and group", async () => {
  const act = await createActivity(unitSecA, { typeId: weekly, level: "UNIT", unitId: org.scoutsA.id, startDate: d(-20) });
  const day = d(-20);

  // The unit secretary's sheet: the unit's members that day; the suspended one apart; the one who left not listed.
  const sheet = await getActivityScreen(unitSecA, act.id);
  assert.equal(sheet.day, day);
  assert.deepEqual(sheet.lines.map((l) => l.memberId).sort(), [a1, a2, s1].sort());
  assert.ok(sheet.lines.every((l) => l.canRecord && l.expected && !l.row));
  assert.deepEqual(sheet.lines.filter((l) => l.apart).map((l) => l.memberId), [s1]);
  assert.equal(sheet.counts.unmarked, 2);
  assert.ok(sheet.can.record);
  assert.ok(!sheet.candidates.some((c) => c.id === b1 || c.id === n1), "only members the secretary may record");

  const first = await recordAttendance(unitSecA, {
    activityId: act.id,
    day,
    entries: [
      { memberId: a1, status: "PRESENT" },
      { memberId: a2, status: "LATE", note: "وصل بعد التحية" },
    ],
  });
  assert.deepEqual(first, { created: 2, updated: 0 });
  const rowA1 = await row(act.id, a1, day);
  assert.equal(rowA1.unitId, org.scoutsA.id);
  assert.equal(rowA1.groupId, gA1.id);
  const rowA2 = await row(act.id, a2, day);
  assert.equal(rowA2.groupId, null);
  // Saving the same sheet again changes nothing and logs nothing.
  assert.deepEqual(await recordAttendance(unitSecA, { activityId: act.id, day, entries: [{ memberId: a1, status: "PRESENT" }] }), { created: 0, updated: 0 });
  assert.equal((await audits("attendance.update", rowA1.id)).length, 0);
  // A correction: the audit names the fields, never the note.
  await recordAttendance(unitSecA, { activityId: act.id, day, entries: [{ memberId: a2, status: "EXCUSED", note: "مريض" }] });
  const [update] = await audits("attendance.update", rowA2.id);
  assert.match(update.meta ?? "", /status,note|note,status/);
  assert.ok(!(update.meta ?? "").includes("مريض"));
  const [create] = await audits("attendance.create", rowA1.id);
  assert.match(create.meta ?? "", new RegExp(day));

  // Who may mark whom.
  await rejectsWith(recordAttendance(unitSecB, { activityId: act.id, day, entries: [{ memberId: a2, status: "PRESENT" }] }), "FORBIDDEN");
  await rejectsWith(recordAttendance(groupSecA1, { activityId: act.id, day, entries: [{ memberId: a2, status: "PRESENT" }] }), "FORBIDDEN");
  await recordAttendance(groupSecA1, { activityId: act.id, day, entries: [{ memberId: a1, status: "LATE" }] });
  for (const actor of [troopLeader, unitLeaderA]) {
    await rejectsWith(recordAttendance(actor, { activityId: act.id, day, entries: [{ memberId: a1, status: "PRESENT" }] }), "FORBIDDEN");
  }
  // The troop secretary may take anyone's attendance, when needed (D131).
  await recordAttendance(troopSecretary, { activityId: act.id, day, entries: [{ memberId: a1, status: "LATE" }] });
  await recordAttendance(unitSecA, { activityId: act.id, day, entries: [{ memberId: s1, status: "ABSENT" }] });

  // Days: within the activity, and not after today.
  await rejectsWith(recordAttendance(unitSecA, { activityId: act.id, day: d(-19), entries: [{ memberId: a1, status: "PRESENT" }] }), "ATTENDANCE_DAY_OUTSIDE");
  const camp = await createActivity(unitSecA, { typeId: await typeId("camp"), level: "UNIT", unitId: org.scoutsA.id, startDate: d(-1), endDate: d(1) });
  await recordAttendance(unitSecA, { activityId: camp.id, day: d(-1), entries: [{ memberId: a2, status: "PRESENT" }] });
  await recordAttendance(unitSecA, { activityId: camp.id, day: d(0), entries: [{ memberId: a2, status: "ABSENT" }] });
  await rejectsWith(recordAttendance(unitSecA, { activityId: camp.id, day: d(1), entries: [{ memberId: a2, status: "PRESENT" }] }), "ATTENDANCE_FUTURE");
  const campSheet = await getActivityScreen(unitSecA, camp.id, d(-1));
  assert.deepEqual(campSheet.days, [d(-1), d(0)]);
  assert.equal(campSheet.day, d(-1));
  assert.equal(campSheet.lines.find((l) => l.memberId === a2)?.row?.status, "PRESENT");
  assert.equal((await getActivityScreen(unitSecA, camp.id, d(5))).day, d(0), "a day not held falls back to the latest held day");

  // Input checks.
  await rejectsWith(recordAttendance(unitSecA, { activityId: act.id, day, entries: [{ memberId: a1, status: "PRESENT" }, { memberId: a1, status: "LATE" }] }), "INVALID_INPUT");
  await rejectsWith(recordAttendance(admin, { activityId: act.id, day: d(-31), entries: [{ memberId: e1, status: "PRESENT" }] }), "ATTENDANCE_DAY_OUTSIDE");
  const old = await createActivity(admin, { typeId: outing, level: "UNIT", unitId: org.scoutsA.id, startDate: d(-25) });
  await rejectsWith(recordAttendance(admin, { activityId: old.id, day: d(-25), entries: [{ memberId: e1, status: "PRESENT" }] }), "ATTENDANCE_MEMBER_ENDED");

  // The database: one live row per member and day; unit and group filled from the memberships, not the client.
  await sqlRejects(
    `INSERT INTO "AttendanceRecord" ("id", "activityId", "memberId", "day", "status", "updatedAt") VALUES ($1, $2, $3, $4::date, 'PRESENT', now())`,
    /23505[\s\S]*\("activityId", "memberId", day\)[\s\S]*already exists/, // AttendanceRecord_one_per_day
    randomUUID(),
    act.id,
    a1,
    day,
  );
  const raced = await prisma.attendanceRecord.create({ data: { activityId: act.id, memberId: a1, day: new Date(`${day}T00:00:00.000Z`), status: "PRESENT" } }).catch((e: unknown) => e);
  assert.equal((toRegistryError(raced) as RegistryError).code, "ATTENDANCE_ALREADY_RECORDED");
  const sqlId = randomUUID();
  await prisma.$executeRawUnsafe(
    `INSERT INTO "AttendanceRecord" ("id", "activityId", "memberId", "day", "status", "unitId", "updatedAt") VALUES ($1, $2, $3, $4::date, 'PRESENT', $5, now())`,
    sqlId,
    old.id,
    a1,
    d(-25),
    org.scoutsB.id,
  );
  const filled = await prisma.attendanceRecord.findUniqueOrThrow({ where: { id: sqlId } });
  assert.equal(filled.unitId, org.scoutsA.id);
  assert.equal(filled.groupId, gA1.id);
  await sqlRejects(`UPDATE "AttendanceRecord" SET "day" = $2::date WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, sqlId, d(-24));
  await sqlRejects(`UPDATE "AttendanceRecord" SET "unitId" = $2 WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, sqlId, org.scoutsB.id);
  await sqlRejects(`DELETE FROM "AttendanceRecord" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, sqlId);
  await sqlRejects(
    `INSERT INTO "AttendanceRecord" ("id", "activityId", "memberId", "day", "status", "updatedAt") VALUES ($1, $2, $3, $4::date, 'PRESENT', now())`,
    /RF_ATTENDANCE_MEMBER_ENDED/,
    randomUUID(),
    old.id,
    e1,
    d(-25),
  );
  await sqlRejects(
    `INSERT INTO "AttendanceRecord" ("id", "activityId", "memberId", "day", "status", "updatedAt") VALUES ($1, $2, $3, $4::date, 'PRESENT', now())`,
    /RF_ATTENDANCE_FUTURE/,
    randomUUID(),
    camp.id,
    a1,
    d(1),
  );
  await sqlRejects(
    `INSERT INTO "AttendanceRecord" ("id", "activityId", "memberId", "day", "status", "removedAt", "removedReason", "updatedAt") VALUES ($1, $2, $3, $4::date, 'PRESENT', now(), 'x', now())`,
    /RF_PROFILE_INSERTED_REMOVED/,
    randomUUID(),
    camp.id,
    b1,
    d(-1),
  );
});

test("a row stays with the unit it was recorded under: after a move, that unit and group still correct it; new days go to the new unit", async () => {
  const act = await createActivity(unitSecA, { typeId: outing, level: "UNIT", unitId: org.scoutsA.id, startDate: d(-15), title: "قبل الانتقال 7a" });
  await recordAttendance(unitSecA, { activityId: act.id, day: d(-15), entries: [{ memberId: a1, status: "PRESENT", note: "ملاحظة 7a" }] });
  await transferToUnit(admin, { memberId: a1, toUnitId: org.scoutsB.id, date: d(-10) });

  const before = await row(act.id, a1, d(-15));
  assert.equal(before.unitId, org.scoutsA.id);
  assert.equal(before.groupId, gA1.id);
  // Question 12: the unit keeps correcting its own past activities; the group too.
  await recordAttendance(unitSecA, { activityId: act.id, day: d(-15), entries: [{ memberId: a1, status: "LATE" }] });
  await recordAttendance(groupSecA1, { activityId: act.id, day: d(-15), entries: [{ memberId: a1, status: "PRESENT", note: "" }] });
  const after = await row(act.id, a1, d(-15));
  assert.equal(after.unitId, org.scoutsA.id, "the row keeps its unit");
  assert.equal(after.note, "");
  // Unit B's secretary covers the member now, but does not see unit A's activity: no writing there.
  await rejectsWith(recordAttendance(unitSecB, { activityId: act.id, day: d(-15), entries: [{ memberId: a1, status: "LATE" }] }), "FORBIDDEN");
  await rejectsWith(removeAttendance(unitSecB, { id: after.id, reason: "خطأ" }), "FORBIDDEN");

  // The old sheet still lists the member for unit A; the new days do not.
  assert.ok((await getActivityScreen(unitSecA, act.id)).lines.some((l) => l.memberId === a1 && l.row));
  const later = await createActivity(unitSecA, { typeId: outing, level: "UNIT", unitId: org.scoutsA.id, startDate: d(-5) });
  assert.ok(!(await getActivityScreen(unitSecA, later.id)).lines.some((l) => l.memberId === a1));
  await rejectsWith(recordAttendance(unitSecA, { activityId: later.id, day: d(-5), entries: [{ memberId: a1, status: "PRESENT" }] }), "FORBIDDEN");
  await rejectsWith(recordAttendance(unitSecB, { activityId: later.id, day: d(-5), entries: [{ memberId: a1, status: "PRESENT" }] }), "FORBIDDEN");
  // At a troop activity, the new unit's secretary marks them; the row is unit B's, and the
  // member is "added by name" on that day's sheet if their unit is not one of the activity's.
  const troop = await createActivity(troopSecretary, { typeId: outing, level: "TROOP", unitIds: [org.scoutsA.id], startDate: d(-5) });
  await recordAttendance(unitSecB, { activityId: troop.id, day: d(-5), entries: [{ memberId: a1, status: "PRESENT" }] });
  assert.equal((await row(troop.id, a1, d(-5))).unitId, org.scoutsB.id);
  const visit = (await getActivityScreen(unitSecB, troop.id)).lines.find((l) => l.memberId === a1);
  assert.ok(visit && !visit.expected && visit.canRecord);
  assert.ok(!(await getActivityScreen(unitSecA, troop.id)).lines.some((l) => l.memberId === a1), "unit A does not read unit B's row");
  // The member's page links only to the activities the reader may open.
  const page = await getMemberAttendanceScreen(troopLeader, a1);
  assert.ok(page.rows.every((r) => r.activity.open));
});

test("members with no unit are recorded at troop level; a troop activity's sheet shows each secretary their own units", async () => {
  const act = await createActivity(troopSecretary, { typeId: outing, level: "TROOP", unitIds: [org.scoutsA.id, org.scoutsB.id], startDate: d(-4) });
  // The troop secretary takes the members' with no unit, and the units' too when needed (D131).
  await recordAttendance(troopSecretary, { activityId: act.id, day: d(-4), entries: [{ memberId: n1, status: "PRESENT" }] });
  assert.equal((await row(act.id, n1, d(-4))).unitId, null);
  await rejectsWith(recordAttendance(unitSecA, { activityId: act.id, day: d(-4), entries: [{ memberId: n1, status: "LATE" }] }), "FORBIDDEN");
  const troopSheet = await getActivityScreen(troopSecretary, act.id);
  assert.ok(troopSheet.candidates.some((c) => c.id === n1) || troopSheet.lines.some((l) => l.memberId === n1));

  await recordAttendance(unitSecA, { activityId: act.id, day: d(-4), entries: [{ memberId: a2, status: "PRESENT" }] });
  await recordAttendance(unitSecB, { activityId: act.id, day: d(-4), entries: [{ memberId: b1, status: "ABSENT" }] });
  const sheetA = await getActivityScreen(unitSecA, act.id);
  assert.ok(sheetA.lines.some((l) => l.memberId === a2));
  assert.ok(!sheetA.lines.some((l) => l.memberId === b1 || l.memberId === n1), "unit B's and troop-level rows are not unit A's");
  const leaderSheet = await getActivityScreen(troopLeader, act.id);
  assert.ok([a2, b1, n1].every((id) => leaderSheet.lines.some((l) => l.memberId === id)), "the troop leader reads everything");
  assert.ok(leaderSheet.lines.every((l) => !l.canRecord));

  // A unit with attendance stays on the activity.
  await rejectsWith(updateActivity(troopSecretary, { activityId: act.id, unitIds: [org.scoutsA.id] }), "ACTIVITY_UNIT_HAS_ATTENDANCE");
  await rejectsWith(updateActivity(troopSecretary, { activityId: act.id, unitIds: [org.scoutsB.id] }), "ACTIVITY_UNIT_HAS_ATTENDANCE");
  const widened = await updateActivity(troopSecretary, { activityId: act.id, unitIds: [org.scoutsA.id, org.scoutsB.id, org.rovers.id] });
  assert.deepEqual(widened.changed, ["units"]);
  await rejectsWith(updateActivity(unitSecA, { activityId: act.id, title: "x" }), "FORBIDDEN");
});

test("notes are read by those who may record the row or read the member's personal data; the sheet is filtered to what the reader may see", async () => {
  const act = await createActivity(unitSecA, { typeId: outing, level: "UNIT", unitId: org.scoutsA.id, startDate: d(-8) });
  await recordAttendance(unitSecA, { activityId: act.id, day: d(-8), entries: [{ memberId: a2, status: "EXCUSED", note: "سفر عائلي 7a" }] });
  const noteOf = async (actor: Actor) => (await getActivityScreen(actor, act.id)).lines.find((l) => l.memberId === a2)?.row?.note;
  assert.equal(await noteOf(unitSecA), "سفر عائلي 7a");
  assert.equal(await noteOf(unitLeaderA), "سفر عائلي 7a");
  assert.equal(await noteOf(troopLeader), "سفر عائلي 7a");
  // The group leader of A1 does not read a2 (no group) at all.
  assert.equal((await getActivityScreen(groupLeaderA1, act.id)).lines.find((l) => l.memberId === a2), undefined);

  // The member's own page: their readers, the unit's secretary among them (D104); not another unit's.
  const page = await getMemberAttendanceScreen(unitLeaderA, a2);
  assert.ok(page.rows.some((r) => r.activity.id === act.id && r.status === "EXCUSED" && r.note === "سفر عائلي 7a"));
  const bySecretary = await getMemberAttendanceScreen(unitSecA, a2);
  assert.equal(bySecretary.rows.find((r) => r.activity.id === act.id)?.note, "سفر عائلي 7a");
  await rejectsWith(getMemberAttendanceScreen(unitSecB, a2), "FORBIDDEN");
  await rejectsWith(getMemberAttendanceScreen(groupSecA1, a2), "FORBIDDEN");
  await rejectsWith(getMemberAttendanceScreen(unitLeaderA, b1), "FORBIDDEN");
  const viewer = (await userWith("vw7a", { role: "viewer", unitId: org.scoutsA.id })).actor;
  const viewed = await getMemberAttendanceScreen(viewer, a2);
  assert.equal(viewed.rows.find((r) => r.activity.id === act.id)?.note, null, "no personal data, no note");
});

test("removing a wrong row or guest keeps it with a reason; a removed row is frozen", async () => {
  const act = await createActivity(unitSecA, { typeId: outing, level: "UNIT", unitId: org.scoutsA.id, startDate: d(-7) });
  await recordAttendance(unitSecA, { activityId: act.id, day: d(-7), entries: [{ memberId: a2, status: "PRESENT" }] });
  const wrong = await row(act.id, a2, d(-7));
  await rejectsWith(removeAttendance(unitSecA, { id: wrong.id, reason: " " }), "REMOVAL_REASON_REQUIRED");
  await rejectsWith(removeAttendance(unitSecB, { id: wrong.id, reason: "خطأ" }), "FORBIDDEN");
  await removeAttendance(unitSecA, { id: wrong.id, reason: "سُجّل لعضو آخر" });
  await rejectsWith(removeAttendance(unitSecA, { id: wrong.id, reason: "مرّة ثانية" }), "ATTENDANCE_NOT_FOUND");
  await sqlRejects(`UPDATE "AttendanceRecord" SET "status" = 'ABSENT' WHERE "id" = $1`, /RF_HISTORY_REOPEN_FORBIDDEN/, wrong.id);
  await sqlRejects(`UPDATE "AttendanceRecord" SET "removedAt" = now(), "removedReason" = ' ' WHERE "id" = $1`, /RF_HISTORY_REOPEN_FORBIDDEN|AttendanceRecord_required/, wrong.id);
  // The member can be marked again that day; the screen lists the removed row with its reason.
  await recordAttendance(unitSecA, { activityId: act.id, day: d(-7), entries: [{ memberId: a2, status: "ABSENT" }] });
  const sheet = await getActivityScreen(unitSecA, act.id);
  assert.equal(sheet.lines.find((l) => l.memberId === a2)?.row?.status, "ABSENT");
  assert.deepEqual(sheet.removed.map((r) => r.reason), ["سُجّل لعضو آخر"]);
  assert.equal((await audits("attendance.remove", wrong.id)).length, 1);

  // Guests: by name, by whoever may record for the activity's place; never in the audit log.
  await rejectsWith(addGuest(unitSecB, { activityId: act.id, day: d(-7), fullName: "ضيف" }), "FORBIDDEN");
  await rejectsWith(addGuest(unitSecA, { activityId: act.id, day: d(-6), fullName: "ضيف" }), "ATTENDANCE_DAY_OUTSIDE");
  const guest = await addGuest(unitSecA, { activityId: act.id, day: d(-7), fullName: "  وليد   الضيف 7a ", note: "من فوج آخر" });
  assert.equal((await prisma.activityGuest.findUniqueOrThrow({ where: { id: guest.id } })).fullName, "وليد الضيف 7a");
  const [guestAudit] = await audits("activity_guest.create", guest.id);
  assert.ok(!(guestAudit.meta ?? "").includes("وليد"));
  assert.equal((await getActivityScreen(unitSecA, act.id)).counts.guests, 1);
  await rejectsWith(removeGuest(unitSecA, { id: guest.id, reason: "" }), "REMOVAL_REASON_REQUIRED");
  await removeGuest(unitSecA, { id: guest.id, reason: "أُدخل مرّتين" });
  await rejectsWith(removeGuest(unitSecA, { id: guest.id, reason: "مرّة ثانية" }), "GUEST_NOT_FOUND");
  await sqlRejects(`DELETE FROM "ActivityGuest" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, guest.id);
  await sqlRejects(`UPDATE "ActivityGuest" SET "fullName" = 'x' WHERE "id" = $1`, /RF_HISTORY_REOPEN_FORBIDDEN/, guest.id);
  const sheetAfter = await getActivityScreen(unitSecA, act.id);
  assert.equal(sheetAfter.counts.guests, 0);
  assert.equal(sheetAfter.guests.length, 1);
});

test("cancelling: only an activity with nothing recorded, with a reason, and it is final; dates cannot leave a recorded day out", async () => {
  const act = await createActivity(unitSecA, { typeId: outing, level: "UNIT", unitId: org.scoutsA.id, startDate: d(-6), endDate: d(-5) });
  await recordAttendance(unitSecA, { activityId: act.id, day: d(-5), entries: [{ memberId: a2, status: "PRESENT" }] });
  await rejectsWith(cancelActivity(unitSecA, { activityId: act.id, reason: "الطقس" }), "ACTIVITY_HAS_ATTENDANCE");
  await rejectsWith(updateActivity(unitSecA, { activityId: act.id, endDate: "" }), "ACTIVITY_DAYS_RECORDED");
  await rejectsWith(updateActivity(unitSecA, { activityId: act.id, startDate: d(-4), endDate: d(-3) }), "ACTIVITY_DAYS_RECORDED");
  const moved = await updateActivity(unitSecA, { activityId: act.id, startDate: d(-5), title: "طلعة مصحّحة 7a" });
  assert.deepEqual(moved.changed.sort(), ["startDate", "title"]);
  await rejectsWith(updateActivity(unitSecA, { activityId: act.id, startDate: d(-5), endDate: d(-6) }), "END_BEFORE_START");

  const empty = await createActivity(groupSecA1, { typeId: outing, level: "GROUP", groupId: gA1.id, startDate: d(2) });
  await rejectsWith(cancelActivity(groupSecA1, { activityId: empty.id, reason: "" }), "CANCEL_REASON_REQUIRED");
  await rejectsWith(cancelActivity(unitSecB, { activityId: empty.id, reason: "الطقس" }), "FORBIDDEN");
  await cancelActivity(unitSecA, { activityId: empty.id, reason: "الطقس" });
  await rejectsWith(cancelActivity(groupSecA1, { activityId: empty.id, reason: "مرّة ثانية" }), "ACTIVITY_CANCELLED");
  await rejectsWith(updateActivity(groupSecA1, { activityId: empty.id, title: "x" }), "ACTIVITY_CANCELLED");
  await sqlRejects(`UPDATE "ScoutingActivity" SET "title" = 'x' WHERE "id" = $1`, /RF_ACTIVITY_CANCELLED/, empty.id);
  await sqlRejects(`UPDATE "ScoutingActivity" SET "cancelledAt" = now(), "cancelReason" = 'x' WHERE "id" = $1`, /RF_ACTIVITY_HAS_ATTENDANCE/, act.id);
  const screen = await getActivityScreen(groupSecA1, empty.id);
  assert.ok(screen.activity.cancelled && screen.days.length === 0 && !screen.can.manage && !screen.can.guests);
});

test("who sees which activities: troop activities for all readers, then their units' and groups' own", async () => {
  const unitA = await createActivity(unitSecA, { typeId: outing, level: "UNIT", unitId: org.scoutsA.id, startDate: d(3), title: "وحدة أ 7a" });
  const unitB = await createActivity(unitSecB, { typeId: outing, level: "UNIT", unitId: org.scoutsB.id, startDate: d(3), title: "وحدة ب 7a" });
  const groupA1 = await createActivity(groupSecA1, { typeId: outing, level: "GROUP", groupId: gA1.id, startDate: d(3), title: "طليعة أ1 7a" });
  const groupA2 = await createActivity(unitSecA, { typeId: outing, level: "GROUP", groupId: gA2.id, startDate: d(3), title: "طليعة أ2 7a" });
  const troop = await createActivity(troopSecretary, { typeId: outing, level: "TROOP", startDate: d(3), title: "الفوج 7a" });
  const ours = [unitA.id, unitB.id, groupA1.id, groupA2.id, troop.id];
  const seen = async (actor: Actor) =>
    (await getActivitiesScreen(actor)).upcoming
      .map((a) => a.id)
      .filter((id) => ours.includes(id))
      .sort();

  assert.deepEqual(await seen(troopLeader), [...ours].sort());
  assert.deepEqual(await seen(unitSecA), [unitA.id, groupA1.id, groupA2.id, troop.id].sort());
  assert.deepEqual(await seen(unitSecB), [unitB.id, troop.id].sort());
  assert.deepEqual(await seen(groupSecA1), [unitA.id, groupA1.id, troop.id].sort());
  assert.deepEqual(await seen(groupLeaderA1), [unitA.id, groupA1.id, troop.id].sort());
  await rejectsWith(getActivityScreen(unitSecB, unitA.id), "FORBIDDEN");
  await rejectsWith(getActivityScreen(groupSecA1, groupA2.id), "FORBIDDEN");
  await rejectsWith(getActivitiesScreen(editor), "FORBIDDEN");
  await rejectsWith(getActivityScreen(editor, troop.id), "FORBIDDEN");
  await rejectsWith(getActivityScreen(troopLeader, "no-such-activity"), "ACTIVITY_NOT_FOUND");

  // The menu and the new-activity form follow the same rules.
  assert.equal((await getWorkspace(editor)).sections.activities, false);
  assert.equal((await getWorkspace(unitSecA)).sections.activities, true);
  assert.equal((await getWorkspace(troopLeader)).sections.activities, true);
  const forms = await getActivitiesScreen(unitSecA);
  assert.ok(forms.can.create && !forms.can.create.troop);
  assert.deepEqual(forms.can.create.units.map((u) => u.id), [org.scoutsA.id]);
  assert.deepEqual(forms.can.create.groups.map((g) => g.id).sort(), [gA1.id, gA2.id].sort());
  assert.equal((await getActivitiesScreen(troopLeader)).can.create, null);
  assert.equal((await getActivitiesScreen(troopSecretary)).can.create?.troop, true);
});

test("the unit and group secretaries open their members' files: general, personal and health data, read only, within their unit or group (D104)", async () => {
  // A member of group A1 (a1 has moved to unit B by now), and a2: unit A, no group.
  const g1 = await member("غسان 7a", org.scoutsA.id, gA1.id);
  await addEmergencyContact(admin, { memberId: g1, fullName: "والد أحمد 7a", relationship: "أب", phone: "+96170000071" });
  const healthOfficer = (await userWith("ho7a", { role: "health_officer", org: true })).actor;
  await updateHealthProfile(healthOfficer, { memberId: g1, bloodType: "O_POS" });

  // The unit secretary: the unit's members, groups or none.
  for (const memberId of [g1, a2]) {
    const page = await getMemberScreen(unitSecA, memberId);
    assert.equal(page.record.access.personal, true);
    assert.equal(page.can.viewHealth, true);
  }
  const profile = await getMemberProfileScreen(unitSecA, g1);
  assert.ok(profile.personal?.emergencyContacts.some((c) => c.fullName === "والد أحمد 7a"), "emergency contacts (personal data)");
  assert.equal(profile.restricted, null, "no restricted data");
  assert.equal(profile.can.editPersonal, false);
  const health = await getMemberHealthScreen(unitSecA, g1);
  assert.equal(health.health?.bloodType, "O_POS");
  assert.equal(health.can.edit, false);
  assert.equal((await audits("member.health.read", g1)).length >= 1, true, "opening the health page is logged");
  // The group secretary: the group's members only.
  assert.equal((await getMemberScreen(groupSecA1, g1)).record.access.personal, true);
  assert.equal((await getMemberHealthScreen(groupSecA1, g1)).health?.bloodType, "O_POS");
  await rejectsWith(getMemberScreen(groupSecA1, a2), "FORBIDDEN");
  await rejectsWith(getMemberHealthScreen(groupSecA1, a2), "FORBIDDEN");
  // Not another unit's members.
  await rejectsWith(getMemberScreen(unitSecA, b1), "FORBIDDEN");
  await rejectsWith(getMemberHealthScreen(unitSecA, b1), "FORBIDDEN");
  await rejectsWith(getMemberHealthScreen(unitSecB, g1), "FORBIDDEN");
  // Reading only: no change to any class.
  await rejectsWith(updateMemberBasics(unitSecA, { memberId: a2, fullName: "اسم آخر 7a" }), "FORBIDDEN");
  await rejectsWith(addEmergencyContact(unitSecA, { memberId: a2, fullName: "جهة 7a", relationship: "أم", phone: "+96170000072" }), "FORBIDDEN");
  await rejectsWith(updateHealthProfile(unitSecA, { memberId: g1, bloodType: "A_POS" }), "FORBIDDEN");
  await rejectsWith(updateHealthProfile(groupSecA1, { memberId: g1, bloodType: "A_POS" }), "FORBIDDEN");
  // The members' list is theirs now.
  assert.equal((await getWorkspace(unitSecA)).sections.members, true);
  assert.equal((await getWorkspace(groupSecA1)).sections.members, true);
});

test("the secretary roles: granted only by whoever may grant health roles (the troop leader), at their own level", async () => {
  const roleId = async (key: string) => (await prisma.role.findUniqueOrThrow({ where: { key } })).id;
  const target = (await userWith("target7a")).id;
  // The roles hold members.health.read (D104), protected: the troop secretary, who manages accounts (D127), may not grant them.
  const secretaryWithUsers = (await userWith("tsg7a", { role: "troop_secretary", org: true })).actor;
  await rejectsWith(grantRole(secretaryWithUsers, { userId: target, roleId: await roleId("unit_secretary"), scopeType: "UNIT", unitId: org.scoutsA.id }), "HEALTH_GRANT_REQUIRED");
  await rejectsWith(grantRole(secretaryWithUsers, { userId: target, roleId: await roleId("group_secretary"), scopeType: "GROUP", groupId: gA1.id }), "HEALTH_GRANT_REQUIRED");
  // The troop leader may (D126), though their own role doesn't take attendance.
  const leader = (await userWith("tlg7a", { role: "troop_leader", org: true })).actor;
  await grantRole(leader, { userId: target, roleId: await roleId("group_secretary"), scopeType: "GROUP", groupId: gA1.id });
  await rejectsWith(grantRole(admin, { userId: target, roleId: await roleId("unit_secretary"), scopeType: "ORGANIZATION" }), "ROLE_SCOPE_NOT_ALLOWED");
  await rejectsWith(grantRole(admin, { userId: target, roleId: await roleId("group_secretary"), scopeType: "UNIT", unitId: org.scoutsA.id }), "ROLE_SCOPE_NOT_ALLOWED");
  await grantRole(admin, { userId: target, roleId: await roleId("unit_secretary"), scopeType: "UNIT", unitId: org.scoutsB.id });
  const migrated = await prisma.auditLog.count({ where: { id: { startsWith: "audit_7a_" }, action: "role.permissions" } });
  assert.ok(migrated >= 1, "the migration logged its role changes");
  const followUp = await prisma.auditLog.findMany({ where: { id: { startsWith: "audit_7a2_" }, action: "role.permissions" }, select: { meta: true } });
  assert.equal(followUp.length, 6, "the follow-up migration logged its 6 additions");
  const added = followUp.map((a) => JSON.parse(a.meta ?? "{}") as { key: string; added: string });
  assert.deepEqual(
    added.map((a) => `${a.key}:${a.added}`).sort(),
    ["group_secretary", "unit_secretary"].flatMap((k) => ["members.health.read", "members.personal.read", "members.read"].map((p) => `${k}:${p}`)).sort(),
  );
});
