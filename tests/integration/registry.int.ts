import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import {
  appoint,
  archiveGroup,
  archivePosition,
  changeActivityStatus,
  changeMembershipStatus,
  createGroup,
  createMember,
  createPosition,
  deletePosition,
  endAssignment,
  endMembership,
  findMemberByCode,
  getMemberRecord,
  joinGroup,
  leaveGroup,
  leaveUnit,
  listPositionsForUnit,
  placeInUnit,
  setFormerUnitVisibility,
  setUnitGender,
  transferToUnit,
  updatePosition,
} from "@/modules/registry";
import { createOrg, day, position, rejectsWith, type Org } from "./registry-fixtures";

// Business rules of the organization core, exercised through the services
// (pnpm test:integration: a wiped local *_test database, migrated from
// prisma/migrations). The numbers refer to the brief's critical test scenarios.

let org: Org;
let actor: Org["actor"];
before(async () => {
  org = await createOrg("rules");
  actor = org.actor;
});
after(async () => {
  await prisma.$disconnect();
});

const newMember = (fullName: string, extra: Partial<Parameters<typeof createMember>[1]> = {}) =>
  createMember(actor, { fullName, ...extra });

async function placedMember(fullName: string, unitId: string, startDate = "2026-01-10") {
  const member = await newMember(fullName);
  await placeInUnit(actor, { memberId: member.id, unitId, startDate });
  return member;
}

test("#1 a member can belong to several groups of the same unit", async () => {
  const eagles = await createGroup(actor, { unitId: org.scoutsA.id, name: "طليعة النسور" });
  const wolves = await createGroup(actor, { unitId: org.scoutsA.id, name: "طليعة الذئاب" });
  const member = await placedMember("عضو في مجموعتين", org.scoutsA.id);

  await joinGroup(actor, { memberId: member.id, groupId: eagles.id, startDate: "2026-01-15" });
  await joinGroup(actor, { memberId: member.id, groupId: wolves.id, startDate: "2026-02-01" });

  const record = await getMemberRecord(actor, member.id);
  assert.deepEqual(record.current.groups.map((g) => g.groupName).sort(), ["طليعة الذئاب", "طليعة النسور"]);
  // …but only once in the same group at a time.
  await rejectsWith(joinGroup(actor, { memberId: member.id, groupId: eagles.id, startDate: "2026-03-01" }), "ALREADY_IN_GROUP");
});

test("#2 a member can't have two current unit memberships (transfer instead)", async () => {
  const member = await placedMember("عضو في وحدة واحدة", org.scoutsA.id);
  await rejectsWith(placeInUnit(actor, { memberId: member.id, unitId: org.scoutsB.id, startDate: "2026-02-01" }), "ALREADY_IN_UNIT");
  await rejectsWith(placeInUnit(actor, { memberId: member.id, unitId: org.scoutsA.id, startDate: "2026-02-01" }), "ALREADY_IN_UNIT");
  // Groups of another unit are out of reach while placed here.
  const otherGroup = await createGroup(actor, { unitId: org.scoutsB.id, name: "طليعة الصقور" });
  await rejectsWith(joinGroup(actor, { memberId: member.id, groupId: otherGroup.id, startDate: "2026-02-01" }), "GROUP_OF_ANOTHER_UNIT");
  assert.equal(await prisma.unitMembership.count({ where: { memberId: member.id, endDate: null } }), 1);
});

test("#3 an ordinary member of one group can hold an appointment in another", async () => {
  const a = await createGroup(actor, { unitId: org.scoutsA.id, name: "طليعة الأسود" });
  const b = await createGroup(actor, { unitId: org.scoutsA.id, name: "طليعة الفهود" });
  const member = await placedMember("عضو وعريف", org.scoutsA.id);
  await joinGroup(actor, { memberId: member.id, groupId: a.id, startDate: "2026-01-15" });
  await joinGroup(actor, { memberId: member.id, groupId: b.id, startDate: "2026-01-15" });

  const groupLeader = await position("group_leader");
  await appoint(actor, { memberId: member.id, positionId: groupLeader.id, groupId: b.id, startDate: "2026-02-01" });

  const record = await getMemberRecord(actor, member.id);
  assert.equal(record.current.appointments.length, 1);
  assert.equal(record.current.appointments[0].groupName, "طليعة الفهود");
  assert.equal(record.current.appointments[0].title, "عريف"); // the scouts stage's title
  const inA = record.current.groups.find((g) => g.groupName === "طليعة الأسود")!;
  assert.equal(await prisma.officialAssignment.count({ where: { groupMembershipId: inA.id } }), 0, "plain member in A");
});

test("#4 an appointment must reference a valid current membership of that member", async () => {
  const groupLeader = await position("group_leader");
  const unitLeader = await position("unit_leader");
  const troopLeader = await position("troop_leader");
  const group = await createGroup(actor, { unitId: org.scoutsB.id, name: "طليعة الغزلان" });
  const member = await placedMember("عضو بلا مجموعة", org.scoutsB.id);

  // GROUP position without membership of that group.
  await rejectsWith(appoint(actor, { memberId: member.id, positionId: groupLeader.id, groupId: group.id, startDate: "2026-02-01" }), "NEEDS_GROUP_MEMBERSHIP");
  // …or without saying which group.
  await rejectsWith(appoint(actor, { memberId: member.id, positionId: groupLeader.id, startDate: "2026-02-01" }), "INVALID_INPUT");
  // A group membership that has ended doesn't count.
  const gm = await joinGroup(actor, { memberId: member.id, groupId: group.id, startDate: "2026-01-15" });
  await leaveGroup(actor, { groupMembershipId: gm.id, date: "2026-01-20" });
  await rejectsWith(appoint(actor, { memberId: member.id, positionId: groupLeader.id, groupId: group.id, startDate: "2026-02-01" }), "NEEDS_GROUP_MEMBERSHIP");
  // Appointments can't start before the membership they hang from.
  await joinGroup(actor, { memberId: member.id, groupId: group.id, startDate: "2026-03-01" });
  await rejectsWith(appoint(actor, { memberId: member.id, positionId: groupLeader.id, groupId: group.id, startDate: "2026-02-15" }), "STARTS_BEFORE_PARENT");

  // UNIT position without a current unit.
  const unplaced = await newMember("عضو بلا وحدة");
  await rejectsWith(appoint(actor, { memberId: unplaced.id, positionId: unitLeader.id, startDate: "2026-02-01" }), "NEEDS_UNIT_MEMBERSHIP");
  // TROOP position: no anchor at all, and none may be given.
  await rejectsWith(appoint(actor, { memberId: unplaced.id, positionId: troopLeader.id, groupId: group.id, startDate: "2026-02-01" }), "POSITION_LEVEL_ANCHOR");
  const troopLevel = await appoint(actor, { memberId: unplaced.id, positionId: troopLeader.id, startDate: "2026-02-01" });
  assert.equal(troopLevel.unitMembershipId, null);
  assert.equal(troopLevel.groupMembershipId, null);
  await endAssignment(actor, { assignmentId: troopLevel.id, date: "2026-02-02" }); // free the single seat for other tests
  // An appointment never creates a membership.
  assert.equal(await prisma.unitMembership.count({ where: { memberId: unplaced.id } }), 0);
});

test("#5 several appointments follow the configured rules (different positions, limits, unit-only positions)", async () => {
  const unitLeader = await position("unit_leader");
  const quartermaster = await position("unit_quartermaster");
  const groupLeader = await position("group_leader");
  const g1 = await createGroup(actor, { unitId: org.cubs.id, name: "السداسية الحمراء" });
  const g2 = await createGroup(actor, { unitId: org.cubs.id, name: "السداسية الزرقاء" });
  const akela = await placedMember("أكيلا القطيع", org.cubs.id);
  const other = await placedMember("قائد ثانٍ", org.cubs.id);

  // Two different positions for one member: allowed.
  await appoint(actor, { memberId: akela.id, positionId: unitLeader.id, startDate: "2026-02-01" });
  await appoint(actor, { memberId: akela.id, positionId: quartermaster.id, startDate: "2026-02-01" });
  // The same position twice for the same anchor: refused.
  await rejectsWith(appoint(actor, { memberId: akela.id, positionId: unitLeader.id, startDate: "2026-02-02" }), "DUPLICATE_ASSIGNMENT");
  // One unit leader per unit (maxHolders 1).
  await rejectsWith(appoint(actor, { memberId: other.id, positionId: unitLeader.id, startDate: "2026-02-02" }), "MAX_HOLDERS");
  // One group leader per group, but each group has its own seat.
  await joinGroup(actor, { memberId: akela.id, groupId: g1.id, startDate: "2026-01-15" });
  await joinGroup(actor, { memberId: other.id, groupId: g1.id, startDate: "2026-01-15" });
  await joinGroup(actor, { memberId: other.id, groupId: g2.id, startDate: "2026-01-15" });
  await appoint(actor, { memberId: akela.id, positionId: groupLeader.id, groupId: g1.id, startDate: "2026-02-01" });
  await rejectsWith(appoint(actor, { memberId: other.id, positionId: groupLeader.id, groupId: g1.id, startDate: "2026-02-01" }), "MAX_HOLDERS");
  await appoint(actor, { memberId: other.id, positionId: groupLeader.id, groupId: g2.id, startDate: "2026-02-01" });

  // Titles follow the unit's stage: أكيلا and سادوس in a cubs unit, and «الوحدة» becomes the stage's own word (D115).
  const record = await getMemberRecord(actor, akela.id);
  assert.deepEqual(record.current.appointments.map((a) => a.title).sort(), ["أكيلا", "أمين تجهيزات القطيع", "سادوس"].sort());

  // A unit's own position: usable in that unit only, listed with the unit's positions.
  const own = await createPosition(actor, { unitId: org.cubs.id, titleAr: "مسؤول الإسعاف", category: "ADMINISTRATIVE", level: "UNIT" });
  await appoint(actor, { memberId: other.id, positionId: own.id, startDate: "2026-02-01" });
  const elsewhere = await placedMember("عضو في وحدة أخرى", org.scoutsB.id);
  await rejectsWith(appoint(actor, { memberId: elsewhere.id, positionId: own.id, startDate: "2026-02-01" }), "POSITION_OF_ANOTHER_UNIT");
  const listed = await listPositionsForUnit(actor, org.cubs.id);
  assert.ok(listed.some((p) => p.id === own.id));
  assert.ok(listed.some((p) => p.displayTitle === "أكيلا"));
  assert.ok(!(await listPositionsForUnit(actor, org.scoutsB.id)).some((p) => p.id === own.id));
  await rejectsWith(createPosition(actor, { unitId: org.cubs.id, titleAr: "مهمة فوج", category: "LEADERSHIP", level: "TROOP" }), "UNIT_POSITION_LEVEL");
});

test("#5 the holder limit holds under concurrent appointments", async () => {
  const unitLeader = await position("unit_leader");
  const candidates = await Promise.all([1, 2, 3, 4].map((i) => placedMember(`مرشّح ${i}`, org.rovers.id)));
  const results = await Promise.allSettled(
    candidates.map((m) => appoint(actor, { memberId: m.id, positionId: unitLeader.id, startDate: "2026-02-01" })),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1, "exactly one unit leader");
  for (const r of results) {
    if (r.status === "rejected") assert.equal((r.reason as { code?: string }).code, "MAX_HOLDERS");
  }
});

test("simultaneous duplicate requests: one succeeds, the other gets the clear message", async () => {
  const member = await newMember("طلبان متزامنان");
  const settle = async (codes: string[], calls: Promise<unknown>[]) => {
    const results = await Promise.allSettled(calls);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    assert.ok(codes.includes(rejected.reason?.code), String(rejected.reason?.stack ?? rejected.reason));
  };
  await settle(["ALREADY_IN_UNIT"], [
    placeInUnit(actor, { memberId: member.id, unitId: org.scoutsA.id, startDate: "2026-01-10" }),
    placeInUnit(actor, { memberId: member.id, unitId: org.scoutsB.id, startDate: "2026-01-10" }),
  ]);
  const current = await prisma.unitMembership.findFirstOrThrow({ where: { memberId: member.id, endDate: null } });
  const group = await createGroup(actor, { unitId: current.unitId, name: "مجموعة الطلبات المتزامنة" });
  await settle(["ALREADY_IN_GROUP"], [
    joinGroup(actor, { memberId: member.id, groupId: group.id, startDate: "2026-02-01" }),
    joinGroup(actor, { memberId: member.id, groupId: group.id, startDate: "2026-02-01" }),
  ]);
  const treasurer = await position("troop_treasurer"); // troop level: no membership to lock on
  await settle(["DUPLICATE_ASSIGNMENT"], [
    appoint(actor, { memberId: member.id, positionId: treasurer.id, startDate: "2026-02-01" }),
    appoint(actor, { memberId: member.id, positionId: treasurer.id, startDate: "2026-02-01" }),
  ]);
});

test("#6 ending a membership keeps its history; a transfer is one step that ends and opens periods", async () => {
  const groupLeader = await position("group_leader");
  const unitAssistant = await position("assistant_mosaed");
  const from = await createGroup(actor, { unitId: org.scoutsA.id, name: "طليعة البواسل" });
  const member = await placedMember("عضو منقول", org.scoutsA.id);
  const gm = await joinGroup(actor, { memberId: member.id, groupId: from.id, startDate: "2026-01-15" });
  await appoint(actor, { memberId: member.id, positionId: groupLeader.id, groupId: from.id, startDate: "2026-02-01" });
  await appoint(actor, { memberId: member.id, positionId: unitAssistant.id, startDate: "2026-02-01" });

  // A group membership with a current appointment ends together with it.
  const left = await leaveGroup(actor, { groupMembershipId: gm.id, date: "2026-03-01", reason: "إعادة توزيع" });
  assert.equal(left.endedAssignments, 1);
  const endedGm = await prisma.groupMembership.findUniqueOrThrow({ where: { id: gm.id } });
  assert.equal(day(endedGm.endDate), "2026-03-01");
  assert.equal(endedGm.endReason, "إعادة توزيع");
  // Rejoining later is a new period; the old one stays.
  await joinGroup(actor, { memberId: member.id, groupId: from.id, startDate: "2026-04-01" });

  // Transfer: unit-level appointment, group membership and unit membership end on the same day.
  const moved = await transferToUnit(actor, { memberId: member.id, toUnitId: org.scoutsB.id, date: "2026-05-01", reason: "انتقال" });
  assert.deepEqual(moved.ended, { groupMemberships: 1, assignments: 1 });
  const record = await getMemberRecord(actor, member.id);
  assert.equal(record.current.unit?.unitId, org.scoutsB.id);
  assert.equal(record.current.groups.length, 0, "groups of the new unit are chosen explicitly");
  assert.equal(record.current.appointments.length, 0);
  assert.deepEqual(record.history.unitPeriods.map((p) => [p.unitId, day(p.startDate), day(p.endDate)]), [
    [org.scoutsA.id, "2026-01-10", "2026-05-01"],
    [org.scoutsB.id, "2026-05-01", null],
  ]);
  assert.equal(record.history.groupPeriods.length, 2);
  assert.equal(record.history.appointments.length, 2);
  assert.ok(record.history.appointments.every((a) => day(a.endDate)));
  await rejectsWith(transferToUnit(actor, { memberId: member.id, toUnitId: org.scoutsB.id, date: "2026-06-01" }), "SAME_UNIT");
  await rejectsWith(transferToUnit(actor, { memberId: member.id, toUnitId: org.scoutsA.id, date: "2026-04-01" }), "END_BEFORE_START");
});

test("#7 ending an appointment keeps its history", async () => {
  const assistant = await position("assistant_moaawen");
  const member = await placedMember("معاون سابق", org.scoutsA.id);
  const first = await appoint(actor, { memberId: member.id, positionId: assistant.id, startDate: "2026-02-01", appointmentRef: "قرار 12/2026" });
  const ended = await endAssignment(actor, { assignmentId: first.id, date: "2026-06-30", reason: "انتهاء الولاية" });
  assert.equal(day(ended.endDate), "2026-06-30");
  assert.equal(ended.endReason, "انتهاء الولاية");
  assert.equal(ended.appointmentRef, "قرار 12/2026");
  await rejectsWith(endAssignment(actor, { assignmentId: first.id, date: "2026-07-01" }), "ALREADY_ENDED");
  // Re-appointed later: a second record, the first one untouched.
  await appoint(actor, { memberId: member.id, positionId: assistant.id, startDate: "2026-09-01" });
  const history = await prisma.officialAssignment.findMany({ where: { memberId: member.id }, orderBy: { startDate: "asc" } });
  assert.deepEqual(history.map((a) => [day(a.startDate), day(a.endDate)]), [
    ["2026-02-01", "2026-06-30"],
    ["2026-09-01", null],
  ]);
  await rejectsWith(endAssignment(actor, { assignmentId: history[1].id, date: "2026-08-01" }), "END_BEFORE_START");
});

test("#12 a former member's whole history stays readable by authorised administrators", async () => {
  const groupLeader = await position("group_leader");
  const secretary = await position("troop_secretary");
  const group = await createGroup(actor, { unitId: org.rovers.id, name: "رهط بدر" });
  const member = await placedMember("عضو سابق", org.rovers.id);
  await joinGroup(actor, { memberId: member.id, groupId: group.id, startDate: "2026-01-15" });
  await appoint(actor, { memberId: member.id, positionId: groupLeader.id, groupId: group.id, startDate: "2026-02-01" });
  await appoint(actor, { memberId: member.id, positionId: secretary.id, startDate: "2026-02-01" });
  await changeActivityStatus(actor, { memberId: member.id, toStatus: "AWAY", effectiveOn: "2026-05-01", reason: "سفر" });

  const { ended } = await endMembership(actor, { memberId: member.id, effectiveOn: "2026-06-01", endReason: "WITHDREW" });
  assert.deepEqual(ended, { unitMembership: ended.unitMembership, groupMemberships: 1, assignments: 2 });

  const record = await getMemberRecord(actor, member.id);
  assert.equal(record.member.membershipStatus, "ENDED");
  assert.equal(record.member.activityStatus, "AWAY");
  assert.equal(record.current.unit, null);
  assert.equal(record.history.unitPeriods.length, 1);
  assert.equal(record.history.groupPeriods.length, 1);
  assert.deepEqual(record.history.appointments.map((a) => a.title).sort(), ["أمين سر الفوج", "رائد رهط"].sort());
  assert.deepEqual(record.history.membershipChanges.map((c) => [c.fromStatus, c.toStatus, c.endReason]), [["ACTIVE", "ENDED", "WITHDREW"]]);
  assert.deepEqual(record.history.activityChanges.map((c) => [c.fromStatus, c.toStatus]), [[null, "AWAY"]]);

  // A former member can't be placed or appointed until re-admitted.
  await rejectsWith(placeInUnit(actor, { memberId: member.id, unitId: org.rovers.id, startDate: "2026-07-01" }), "MEMBERSHIP_ENDED");
  await rejectsWith(appoint(actor, { memberId: member.id, positionId: secretary.id, startDate: "2026-07-01" }), "MEMBERSHIP_ENDED");
  await changeMembershipStatus(actor, { memberId: member.id, toStatus: "ACTIVE", effectiveOn: "2027-01-01", reason: "عودة" });
  await placeInUnit(actor, { memberId: member.id, unitId: org.rovers.id, startDate: "2027-01-01" });
  assert.equal((await getMemberRecord(actor, member.id)).history.unitPeriods.length, 2);
});

test("ending a membership requires a reason, and a stale screen changes nothing", async () => {
  const member = await placedMember("عضو للحالة", org.scoutsB.id);
  await rejectsWith(endMembership(actor, { memberId: member.id, effectiveOn: "2026-06-01", endReason: "OTHER" }), "END_REASON_REQUIRED");
  await changeMembershipStatus(actor, { memberId: member.id, toStatus: "SUSPENDED", effectiveOn: "2026-03-01" });
  // Suspension keeps the placement.
  assert.equal(await prisma.unitMembership.count({ where: { memberId: member.id, endDate: null } }), 1);
  await rejectsWith(changeMembershipStatus(actor, { memberId: member.id, toStatus: "ACTIVE", effectiveOn: "2026-04-01", expectedFrom: "ACTIVE" }), "STATUS_STALE");
  await rejectsWith(changeMembershipStatus(actor, { memberId: member.id, toStatus: "SUSPENDED", effectiveOn: "2026-04-01" }), "STATUS_UNCHANGED");
  await endMembership(actor, { memberId: member.id, effectiveOn: "2026-06-01", endReason: "TRANSFERRED_TO_ANOTHER_TROOP", expectedFrom: "SUSPENDED" });
  await rejectsWith(endMembership(actor, { memberId: member.id, effectiveOn: "2026-06-02", endReason: "WITHDREW" }), "STATUS_UNCHANGED");
});

test("a unit's former members: the troop decides, per departure, whether the unit still sees them", async () => {
  const member = await placedMember("عضو غادر الوحدة", org.scoutsA.id);
  const um = await prisma.unitMembership.findFirstOrThrow({ where: { memberId: member.id, endDate: null } });
  await rejectsWith(setFormerUnitVisibility(actor, { unitMembershipId: um.id, visible: true }), "FORMER_VIEW_NEEDS_END");
  await leaveUnit(actor, { memberId: member.id, date: "2026-04-01" });
  const updated = await setFormerUnitVisibility(actor, { unitMembershipId: um.id, visible: true });
  assert.equal(updated.formerUnitMayView, true);
  assert.equal(day(updated.endDate), "2026-04-01", "the period itself is unchanged");
});

test("gender that doesn't match the unit is a warning, never a block", async () => {
  await setUnitGender(actor, { unitId: org.brownies.id, gender: "FEMALE" });
  const boy = await newMember("عضو ذكر", { gender: "MALE" });
  const placed = await placeInUnit(actor, { memberId: boy.id, unitId: org.brownies.id, startDate: "2026-01-10" });
  assert.deepEqual(placed.warnings.map((w) => w.code), ["GENDER_MISMATCH"]);
  const girl = await newMember("عضوة", { gender: "FEMALE" });
  assert.deepEqual((await placeInUnit(actor, { memberId: girl.id, unitId: org.brownies.id, startDate: "2026-01-10" })).warnings, []);
});

test("member codes: generated, unique, found however typed; the association number is separate", async () => {
  const m = await newMember("عضو برقم", { associationNumber: "LB-12/77" });
  assert.match(m.memberCode, /^RF-[1-9]\d{3}-\d{4}$/);
  assert.equal(m.associationNumber, "LB-12/77");
  const arabicDigits = m.memberCode.replace(/\d/g, (d) => String.fromCharCode(0x0660 + Number(d)));
  assert.equal((await findMemberByCode(actor, arabicDigits))?.id, m.id);
  assert.equal(await findMemberByCode(actor, "RF-1234-5675"), null, "a wrong check digit never matches anyone");
  assert.equal(m.registryStatus, "DRAFT");
  assert.equal(m.membershipStatus, "ACTIVE");
});

test("groups: archived only when empty, and an archived group takes no one", async () => {
  const group = await createGroup(actor, { unitId: org.scoutsB.id, name: "طليعة مؤقتة" });
  await rejectsWith(createGroup(actor, { unitId: org.scoutsB.id, name: "طليعة مؤقتة" }), "GROUP_NAME_TAKEN");
  const member = await placedMember("عضو طليعة مؤقتة", org.scoutsB.id);
  const gm = await joinGroup(actor, { memberId: member.id, groupId: group.id, startDate: "2026-02-01" });
  await rejectsWith(archiveGroup(actor, { groupId: group.id }), "GROUP_HAS_CURRENT_MEMBERS");
  await leaveGroup(actor, { groupMembershipId: gm.id, date: "2026-03-01" });
  await archiveGroup(actor, { groupId: group.id });
  await rejectsWith(joinGroup(actor, { memberId: member.id, groupId: group.id, startDate: "2026-04-01" }), "GROUP_ARCHIVED");
  // Its history is still there.
  assert.equal(await prisma.groupMembership.count({ where: { groupId: group.id } }), 1);
});

test("positions are editable; principal ones can't be deleted; used ones are archived, not deleted", async () => {
  const unitLeader = await position("unit_leader");
  await rejectsWith(deletePosition(actor, { positionId: unitLeader.id }), "POSITION_SYSTEM_PROTECTED");
  const stages = await prisma.stageDefinition.findMany();
  const rovers = stages.find((s) => s.key === "rovers")!;
  const edited = await updatePosition(actor, { positionId: unitLeader.id, titleAr: "قائد الوحدة", stageTitles: [{ stageId: rovers.id, titleAr: "شيخ العشيرة" }] });
  assert.equal(edited.titles.find((t) => t.stageId === rovers.id)?.titleAr, "شيخ العشيرة");
  await updatePosition(actor, { positionId: unitLeader.id, stageTitles: [{ stageId: rovers.id, titleAr: "شيخ عشيرة" }] });

  const unused = await createPosition(actor, { titleAr: "مسؤول الإعلام", category: "ADMINISTRATIVE", level: "TROOP" });
  await rejectsWith(createPosition(actor, { titleAr: "مسؤول الإعلام", category: "ADMINISTRATIVE", level: "TROOP" }), "POSITION_TITLE_TAKEN");
  await deletePosition(actor, { positionId: unused.id });

  const used = await createPosition(actor, { titleAr: "مسؤول التصوير", category: "ADMINISTRATIVE", level: "TROOP", maxHolders: 2 });
  const holder = await newMember("مصوّر الفوج");
  await appoint(actor, { memberId: holder.id, positionId: used.id, startDate: "2026-02-01" });
  await rejectsWith(deletePosition(actor, { positionId: used.id }), "POSITION_IN_USE");
  await archivePosition(actor, { positionId: used.id });
  const another = await newMember("مصوّر ثانٍ");
  await rejectsWith(appoint(actor, { memberId: another.id, positionId: used.id, startDate: "2026-02-01" }), "POSITION_ARCHIVED");
  assert.equal(await prisma.officialAssignment.count({ where: { positionId: used.id, endDate: null } }), 1, "current holder kept");
});

test("every change is audited in its own transaction; a refused change leaves no trace", async () => {
  const before = await prisma.auditLog.count();
  const member = await placedMember("عضو للتدقيق", org.scoutsA.id); // create + place
  assert.equal(await prisma.auditLog.count(), before + 2);
  const entries = await prisma.auditLog.findMany({ where: { targetId: member.id }, orderBy: { createdAt: "asc" } });
  assert.deepEqual(entries.map((e) => e.action), ["member.create", "placement.unit.join"]);
  assert.ok(entries.every((e) => e.adminId === actor.userId)); // the column keeps its historical name

  await rejectsWith(placeInUnit(actor, { memberId: member.id, unitId: org.scoutsB.id, startDate: "2026-02-01" }), "ALREADY_IN_UNIT");
  assert.equal(await prisma.auditLog.count(), before + 2);
});

test("an unknown or forged account is refused, and bad input never reaches the database", async () => {
  const forged = { userId: "not-a-real-user" };
  await rejectsWith(createMember(forged, { fullName: "دخيل" }), "FORBIDDEN");
  const member = await newMember("عضو محمي");
  await rejectsWith(getMemberRecord(forged, member.id), "FORBIDDEN");
  await rejectsWith(placeInUnit(forged, { memberId: member.id, unitId: org.scoutsA.id, startDate: "2026-01-10" }), "FORBIDDEN");
  await rejectsWith(createMember(actor, { fullName: "   " }), "INVALID_INPUT");
  await rejectsWith(placeInUnit(actor, { memberId: member.id, unitId: org.scoutsA.id, startDate: "2026-02-31" }), "INVALID_INPUT");
  // A unit id that is a troop (not a unit) is not a unit.
  await rejectsWith(placeInUnit(actor, { memberId: member.id, unitId: org.troop.id, startDate: "2026-01-10" }), "UNIT_NOT_FOUND");
});
