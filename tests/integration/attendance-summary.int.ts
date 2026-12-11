import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import {
  cancelActivity,
  countRepeatedAbsences,
  createActivity,
  createGroup,
  createMember,
  getAttendanceSummaryScreen,
  getMemberAttendanceScreen,
  getMyAttendance,
  joinGroup,
  placeInUnit,
  recordAttendance,
  removeAttendance,
  transferToUnit,
  type Actor,
} from "@/modules/registry";
import { beirutToday } from "@/modules/registry/activities";
import { createOrg, rejectsWith, userWith, type Org } from "./registry-fixtures";

// Increment 7b: the attendance summaries (07 §7, D102). Rates per member and
// per unit over a period, each counted from the rows the reader may see;
// repeated absence from a unit's last 3 weekly meetings; «حسابي».

const DAY = 86_400_000;
const today = beirutToday();
const d = (offset: number) => new Date(today.getTime() + offset * DAY).toISOString().slice(0, 10);
type Status = "PRESENT" | "LATE" | "ABSENT" | "EXCUSED";

let org: Org;
let admin: Actor;
let gA1: { id: string };
let m1: string; // unit A, group A1: one of each status in the last 12 months, one older day
let m2: string; // unit A, group A1: absent at the unit's last 3 meetings
let m3: string; // unit A: absent twice, excused once
let m4: string; // unit A: never recorded
let t1: string; // unit A, then unit B from d(-5): absent at A's last 3 meetings before moving
let b1: string; // unit B
let unitSecA: Actor;
let unitSecB: Actor;
let groupSecA1: Actor;
let unitLeaderA: Actor;
let troopLeader: Actor;
let editor: Actor;
let weekly: string;

async function member(name: string, unitId: string, groupId?: string) {
  const m = await createMember(admin, { fullName: name, gender: "MALE" });
  await placeInUnit(admin, { memberId: m.id, unitId, startDate: d(-500) });
  if (groupId) await joinGroup(admin, { memberId: m.id, groupId, startDate: d(-500) });
  return m.id;
}

async function meeting(actor: Actor, unitId: string, day: string, marks: [string, Status, string?][], typeId = weekly) {
  const act = await createActivity(actor, { typeId, level: "UNIT", unitId, startDate: day });
  if (marks.length) await recordAttendance(actor, { activityId: act.id, day, entries: marks.map(([memberId, status, note]) => ({ memberId, status, note })) });
  return act.id;
}

before(async () => {
  org = await createOrg("p7b");
  admin = org.actor;
  gA1 = await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة الشهب 7b" });
  m1 = await member("أيمن 7b", org.scoutsA.id, gA1.id);
  m2 = await member("باسم 7b", org.scoutsA.id, gA1.id);
  m3 = await member("ثائر 7b", org.scoutsA.id);
  m4 = await member("جاد 7b", org.scoutsA.id);
  t1 = await member("حازم 7b", org.scoutsA.id);
  b1 = await member("خليل 7b", org.scoutsB.id);
  unitSecA = (await userWith("usa7b", { role: "unit_secretary", unitId: org.scoutsA.id })).actor;
  unitSecB = (await userWith("usb7b", { role: "unit_secretary", unitId: org.scoutsB.id })).actor;
  groupSecA1 = (await userWith("gsa7b", { role: "group_secretary", groupId: gA1.id })).actor;
  unitLeaderA = (await userWith("ula7b", { role: "unit_leader", unitId: org.scoutsA.id })).actor;
  troopLeader = (await userWith("tl7b", { role: "troop_leader", org: true })).actor;
  editor = (await userWith("ed7b", { role: "site_editor", org: true })).actor;
  weekly = (await prisma.scoutingActivityType.findUniqueOrThrow({ where: { key: "weekly_meeting" } })).id;
  const outing = (await prisma.scoutingActivityType.findUniqueOrThrow({ where: { key: "outing" } })).id;

  const A = org.scoutsA.id;
  await meeting(unitSecA, A, d(-400), [[m1, "PRESENT"]]);
  await meeting(unitSecA, A, d(-40), [[m1, "EXCUSED", "ملاحظة خاصة 7b"], [m2, "PRESENT"], [m3, "PRESENT"], [t1, "PRESENT"]]);
  await meeting(unitSecA, A, d(-30), [[m1, "ABSENT"], [m2, "ABSENT"], [m3, "ABSENT"], [t1, "ABSENT"]]);
  await meeting(unitSecA, A, d(-20), [[m1, "LATE"], [m2, "ABSENT"], [m3, "EXCUSED"], [t1, "ABSENT"]]);
  // Not a weekly meeting: counted in the rates, not in repeated absence. One row removed: never counted.
  await meeting(unitSecA, A, d(-15), [[m2, "PRESENT"], [m1, "PRESENT"]], outing);
  const wrong = await prisma.attendanceRecord.findFirstOrThrow({ where: { memberId: m1, day: new Date(`${d(-15)}T00:00:00.000Z`) } });
  await removeAttendance(unitSecA, { id: wrong.id, reason: "لم يحضر 7b" });
  await meeting(unitSecA, A, d(-10), [[m1, "PRESENT"], [m2, "ABSENT"], [m3, "ABSENT"], [t1, "ABSENT"]]);
  await transferToUnit(admin, { memberId: t1, toUnitId: org.scoutsB.id, date: d(-5) });
  // Later meetings whose attendance was not taken, or cancelled, say nothing about anyone.
  await meeting(unitSecA, A, d(-3), []);
  const cancelled = await meeting(unitSecA, A, d(-2), []);
  await cancelActivity(unitSecA, { activityId: cancelled, reason: "عطلة 7b" });
  // Unit B: one meeting so far.
  await meeting(unitSecB, org.scoutsB.id, d(-4), [[t1, "PRESENT"], [b1, "ABSENT"]]);
});
after(async () => {
  await prisma.$disconnect();
});

test("a member's two rates over a period: the last 12 months by default, removed rows never counted", async () => {
  const page = await getMemberAttendanceScreen(unitLeaderA, m1);
  assert.deepEqual(page.counts, { PRESENT: 1, LATE: 1, ABSENT: 1, EXCUSED: 1 });
  assert.equal(page.rates.withoutExcused, 2 / 3);
  assert.equal(page.rates.withExcused, 2 / 4);
  assert.equal(page.rows.length, 5, "the removed row is listed, not counted");
  assert.ok(page.rows.some((r) => r.removed));
  assert.ok(!page.rows.some((r) => r.day.toISOString().startsWith(d(-400))), "older than 12 months: outside the default period");
  const wider = await getMemberAttendanceScreen(unitLeaderA, m1, { from: d(-450), to: d(0) });
  assert.deepEqual(wider.counts, { PRESENT: 2, LATE: 1, ABSENT: 1, EXCUSED: 1 });
  assert.equal(wider.rates.withoutExcused, 3 / 4);
  assert.equal(wider.rates.withExcused, 3 / 5);
  const narrow = await getMemberAttendanceScreen(unitLeaderA, m1, { from: d(-25), to: d(-35) });
  assert.deepEqual(narrow.counts, { PRESENT: 0, LATE: 0, ABSENT: 1, EXCUSED: 0 }, "dates the wrong way round are swapped");
  await rejectsWith(getMemberAttendanceScreen(unitSecB, m1), "FORBIDDEN");
});

test("the units' summary: each reader counts the rows they may see, in the units they cover", async () => {
  const ours = [org.scoutsA.id, org.scoutsB.id];
  const overviewOf = async (actor: Actor) => {
    const s = await getAttendanceSummaryScreen(actor);
    assert.equal(s.unit, null);
    return new Map(s.overview!.filter((u) => ours.includes(u.id)).map((u) => [u.id, u]));
  };

  // The troop leader: every unit; unit A's rows in the period (17), whoever they belong to now.
  const troop = await overviewOf(troopLeader);
  const a = troop.get(org.scoutsA.id)!;
  assert.deepEqual(a.counts, { PRESENT: 5, LATE: 1, ABSENT: 9, EXCUSED: 2 });
  assert.equal(a.rates.withoutExcused, 6 / 15);
  assert.equal(a.rates.withExcused, 6 / 17);
  assert.equal(a.members, 4);
  assert.equal(a.repeated, 1);
  const b = troop.get(org.scoutsB.id)!;
  assert.deepEqual(b.counts, { PRESENT: 1, LATE: 0, ABSENT: 1, EXCUSED: 0 });
  assert.equal(b.repeated, 0);

  // The unit secretaries: their own unit only.
  assert.deepEqual([...(await overviewOf(unitSecA)).keys()], [org.scoutsA.id]);
  assert.deepEqual([...(await overviewOf(unitSecB)).keys()], [org.scoutsB.id]);
  await rejectsWith(getAttendanceSummaryScreen(unitSecB, { unitId: org.scoutsA.id }), "FORBIDDEN");
  await rejectsWith(getAttendanceSummaryScreen(unitSecA, { unitId: "no-such-unit" }), "FORBIDDEN");

  // The group secretary: their group's unit, counting their group's rows only (m1, m2).
  const group = await overviewOf(groupSecA1);
  assert.deepEqual([...group.keys()], [org.scoutsA.id]);
  const g = group.get(org.scoutsA.id)!;
  assert.equal(g.members, 2);
  assert.deepEqual(g.counts, { PRESENT: 3, LATE: 1, ABSENT: 4, EXCUSED: 1 });
  assert.equal(g.repeated, 1);

  // Whoever reads no activity: refused.
  await rejectsWith(getAttendanceSummaryScreen(editor), "FORBIDDEN");
});

test("a unit's table: its members with rows or still in it, a member who moved kept with the unit's rows only", async () => {
  const s = await getAttendanceSummaryScreen(unitSecA, { unitId: org.scoutsA.id });
  assert.equal(s.overview, null);
  const unit = s.unit!;
  const line = (id: string) => unit.lines.find((l) => l.id === id)!;
  assert.deepEqual(
    unit.lines.map((l) => l.id),
    [m1, m2, m3, m4, t1],
    "current members first, by name; then those who left",
  );
  assert.deepEqual(line(m1).counts, { PRESENT: 1, LATE: 1, ABSENT: 1, EXCUSED: 1 });
  assert.deepEqual(line(m1).groups, ["طليعة الشهب 7b"]);
  assert.equal(line(m1).open, true, "the unit's secretary reads its members (D104)");
  // Never recorded: listed, with no rate rather than 0%.
  assert.equal(line(m4).rates.days, 0);
  assert.equal(line(m4).rates.withoutExcused, null);
  // Moved to unit B: unit A keeps its own rows (question 12), not the member's file, nor B's rows.
  assert.equal(line(t1).inUnit, false);
  assert.equal(line(t1).open, false);
  assert.deepEqual(line(t1).counts, { PRESENT: 1, LATE: 0, ABSENT: 3, EXCUSED: 0 });

  // Repeated absence: the last 3 weekly meetings whose attendance was taken (not the outing, the empty or the cancelled one).
  assert.equal(unit.repeated.enough, true);
  assert.deepEqual(unit.repeated.meetings.map((m) => m.toISOString().slice(0, 10)), [d(-10), d(-20), d(-30)]);
  assert.deepEqual(
    unit.repeated.members.map((m) => m.id),
    [m2],
    "m3 was excused once; t1 is no longer in the unit",
  );

  // Unit B: t1 counted with B's row only; not enough meetings yet.
  const sb = await getAttendanceSummaryScreen(unitSecB, { unitId: org.scoutsB.id });
  const tb = sb.unit!.lines.find((l) => l.id === t1)!;
  assert.equal(tb.inUnit, true);
  assert.deepEqual(tb.counts, { PRESENT: 1, LATE: 0, ABSENT: 0, EXCUSED: 0 });
  assert.equal(sb.unit!.repeated.enough, false);
  assert.deepEqual(sb.unit!.repeated.members, []);

  // The group secretary's table of unit A: their group's members only.
  const sg = await getAttendanceSummaryScreen(groupSecA1, { unitId: org.scoutsA.id });
  assert.deepEqual(sg.unit!.lines.map((l) => l.id), [m1, m2]);
  assert.deepEqual(sg.unit!.repeated.members.map((m) => m.id), [m2]);

  // A chosen period applies to the table too.
  const older = await getAttendanceSummaryScreen(unitSecA, { unitId: org.scoutsA.id, from: d(-450), to: d(-300) });
  assert.deepEqual(older.unit!.counts, { PRESENT: 1, LATE: 0, ABSENT: 0, EXCUSED: 0 });
});

test("the home page's count of repeated absences, and «حسابي»: the member's own days, without notes", async () => {
  assert.equal(await countRepeatedAbsences(unitLeaderA), 1);
  assert.equal(await countRepeatedAbsences(groupSecA1), 1);
  assert.equal(await countRepeatedAbsences(unitSecB), 0);
  assert.equal(await countRepeatedAbsences(editor), null);

  const me = await userWith("me7b");
  await prisma.user.update({ where: { id: me.id }, data: { memberId: m1 } });
  const mine = await getMyAttendance(me.actor);
  assert.ok(mine);
  assert.deepEqual(mine.counts, { PRESENT: 1, LATE: 1, ABSENT: 1, EXCUSED: 1 });
  assert.equal(mine.rates.withoutExcused, 2 / 3);
  assert.equal(mine.rows.length, 4, "the removed row is not shown");
  assert.doesNotMatch(JSON.stringify(mine), /ملاحظة خاصة 7b|"note"|"unit"/, "no note, no unit");
  const all = await getMyAttendance(me.actor, { from: d(-450) });
  assert.equal(all?.counts.PRESENT, 2);
  // An account that is not a member's has nothing here.
  assert.equal(await getMyAttendance(editor), null);
});
