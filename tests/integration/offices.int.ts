import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { beirutToday } from "@/lib/beirut-day";
import { userCan, type Permission, type Target } from "@/modules/access";
import {
  addCourseParticipation,
  addRankRecord,
  appoint,
  confirmOfficeAccess,
  countWaitingOfficeAccess,
  createGroup,
  createMember,
  createPosition,
  createRole,
  createUser,
  deactivateUser,
  endAssignment,
  endMembership,
  getMemberScreen,
  getOfficesScreen,
  getUserScreen,
  getUsersScreen,
  getWorkspace,
  grantRole,
  issueAccountLink,
  joinGroup,
  leaveGroup,
  leaveUnit,
  linkUserToMember,
  placeInUnit,
  reactivateUser,
  removeScoutingEntry,
  revokeRole,
  setOfficeOptions,
  transferToUnit,
  updateStageTerms,
  type Actor,
} from "@/modules/registry";
import { createOrg, position, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// The troop's offices and their access (increment 12a; docs/platform/12-offices.md §4, D115).

const START = "2026-02-01";

let org: Org;
let admin: Actor; // system administrator: confirms anything
let troopLeader: Actor;
let secretary: Actor;
let unitLeaderA: Actor;
let groupLeaderA1: Actor;
let gA1: { id: string };
let gA2: { id: string };
let gB1: { id: string };
const pos: Record<string, string> = {};

const unitA = () => ({ kind: "unit", unitId: org.scoutsA.id }) as const;
const groupA1 = () => ({ kind: "group", unitId: org.scoutsA.id, groupId: gA1.id }) as const;
const ORG = { kind: "organization" } as const;

/** A member of a unit (and a group), with an account unless told otherwise. */
async function person(name: string, at: { unitId?: string; groupId?: string } = {}, account = true) {
  const member = await createMember(admin, { fullName: name, dateOfBirth: "2010-03-03" });
  const unitId = at.unitId ?? org.scoutsA.id;
  await placeInUnit(admin, { memberId: member.id, unitId, startDate: "2026-01-10" });
  const gm = at.groupId ? await joinGroup(admin, { memberId: member.id, groupId: at.groupId, startDate: "2026-01-15" }) : null;
  const user = account ? await createUser(admin, { username: `office-${randomUUID().slice(0, 8)}`, displayName: name, memberId: member.id }) : null;
  return { id: member.id, groupMembershipId: gm?.id ?? "", userId: user?.id ?? "", actor: { userId: user?.id ?? "" } as Actor };
}
const can = (p: { userId: string }, permission: Permission, target: Target) => userCan(prisma, p.userId, permission, target);
const liveGrants = (userId: string) =>
  prisma.roleAssignment.findMany({ where: { userId, revokedAt: null }, select: { id: true, role: { select: { key: true } }, scopeType: true, unitId: true, groupId: true, officialAssignmentId: true } });
const grantOf = (appointmentId: string) => prisma.roleAssignment.findMany({ where: { officialAssignmentId: appointmentId }, orderBy: { grantedAt: "asc" } });

before(async () => {
  org = await createOrg("offices");
  admin = org.actor;
  gA1 = await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة الأسد" });
  gA2 = await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة النمر" });
  gB1 = await createGroup(admin, { unitId: org.scoutsB.id, name: "طليعة الذئب" });
  troopLeader = (await userWith("of-tl", { role: "troop_leader", org: true })).actor;
  secretary = (await userWith("of-ts", { role: "troop_secretary", org: true })).actor;
  unitLeaderA = (await userWith("of-ul", { role: "unit_leader", unitId: org.scoutsA.id })).actor;
  groupLeaderA1 = (await userWith("of-gl", { role: "group_leader", groupId: gA1.id })).actor;
  for (const p of await prisma.position.findMany({ where: { isSystem: true } })) pos[p.key] = p.id;
});

after(async () => {
  await prisma.$disconnect();
});

// ================================================== the access follows the appointment

test("an appointment gives its office's access at its own place, at once when the appointer holds all of it", async () => {
  const p = await person("عضو مجلس الفرقة", { groupId: gA1.id });
  const a = await appoint(unitLeaderA, { memberId: p.id, positionId: pos.unit_council_member, startDate: START });
  assert.equal(a.access, "LIVE");
  assert.deepEqual(await liveGrants(p.userId), [
    { id: (await grantOf(a.id))[0].id, role: { key: "unit_council_member" }, scopeType: "UNIT", unitId: org.scoutsA.id, groupId: null, officialAssignmentId: a.id },
  ]);
  assert.equal(await can(p, "dashboard.view", unitA()), true);
  assert.equal(await can(p, "members.read", unitA()), false, "the council alone opens no member's file");
  const entry = await prisma.auditLog.findFirstOrThrow({ where: { action: "role.grant", targetId: p.userId } });
  assert.equal(JSON.parse(entry.meta).appointmentId, a.id);

  // The treasurer keeps the unit's fund (12c1), the quartermaster its store (12d), which its leader only reads: the
  // leader's appointment waits, as a secretary's does, for the troop leader (D126).
  for (const [office, permission, name] of [
    ["unit_treasurer", "funds.manage", "أمين صندوق الفرقة"],
    ["unit_quartermaster", "equipment.manage", "أمين تجهيزات الفرقة"],
  ] as const) {
    const t = await person(name, { groupId: gA1.id });
    const kept = await appoint(unitLeaderA, { memberId: t.id, positionId: pos[office], startDate: START });
    assert.equal(kept.access, "WAITING", office);
    assert.equal((await getUsersScreen(secretary)).waiting.find((w) => w.appointmentId === kept.id)?.refused, "PRIVILEGE_ESCALATION");
    assert.equal((await getUsersScreen(troopLeader)).waiting.find((w) => w.appointmentId === kept.id)?.refused, null);
    await confirmOfficeAccess(troopLeader, { appointmentId: kept.id });
    assert.equal(await can(t, permission, unitA()), true);
    assert.equal(await can(t, "members.read", unitA()), false, `${office}: the office alone opens no member's file`);
  }

  // A group's office: that group only.
  const s = await person("أمين سرّ الطليعة", { groupId: gA1.id });
  const g = await appoint(admin, { memberId: s.id, positionId: pos.group_secretary, groupId: gA1.id, startDate: START });
  assert.equal(g.access, "LIVE");
  assert.equal(await can(s, "members.health.read", { kind: "member", memberId: p.id }), true, "a member of their group (D104, D115 question 6)");
  const inA2 = await person("عضو من الطليعة الثانية", { groupId: gA2.id }, false);
  assert.equal(await can(s, "members.read", { kind: "member", memberId: inA2.id }), false);
});

test("otherwise it waits: whoever may give all of it confirms, nobody else", async () => {
  const p = await person("أمين سرّ الفرقة");
  const before = (await countWaitingOfficeAccess(admin))!;
  // A unit's secretary reads health data: the unit leader appoints them, the access waits.
  const a = await appoint(unitLeaderA, { memberId: p.id, positionId: pos.unit_secretary, startDate: START });
  assert.equal(a.access, "WAITING");
  assert.deepEqual(await liveGrants(p.userId), []);
  assert.equal(await can(p, "members.read", unitA()), false);
  assert.equal(await countWaitingOfficeAccess(admin), before + 1);
  assert.equal(await countWaitingOfficeAccess(unitLeaderA), null, "not an account administrator");

  // The troop secretary, who manages the accounts (D127), sees it waiting, and why they can't confirm it themselves.
  const listed = (await getUsersScreen(secretary)).waiting.find((w) => w.appointmentId === a.id)!;
  assert.equal(listed.title, "أمين سرّ الفرقة");
  assert.equal(listed.place, org.scoutsA.title);
  assert.equal(listed.health, true);
  assert.equal(listed.member?.id, p.id);
  assert.equal(listed.refused, "HEALTH_GRANT_REQUIRED");
  assert.equal((await getUserScreen(troopLeader, p.userId)).waiting.find((w) => w.appointmentId === a.id)?.refused, null);
  assert.equal((await getMemberScreen(unitLeaderA, p.id)).officeAccess[a.id], "WAITING");

  await rejectsWith(confirmOfficeAccess(unitLeaderA, { appointmentId: a.id }), "FORBIDDEN");
  await rejectsWith(confirmOfficeAccess(p.actor, { appointmentId: a.id }), "FORBIDDEN");
  await rejectsWith(confirmOfficeAccess(secretary, { appointmentId: a.id }), "HEALTH_GRANT_REQUIRED");
  assert.deepEqual(await liveGrants(p.userId), []);
  // The troop leader confirms it (D126).
  await confirmOfficeAccess(troopLeader, { appointmentId: a.id });
  assert.equal(await can(p, "members.health.read", { kind: "member", memberId: p.id }), true);
  await rejectsWith(confirmOfficeAccess(troopLeader, { appointmentId: a.id }), "OFFICE_ACCESS_NONE");
  await rejectsWith(confirmOfficeAccess(troopLeader, { appointmentId: "no-such-appointment" }), "OFFICE_ACCESS_NONE");

  // The troop leader's appointments start at once, the secretariat's and the training leader's too, though
  // their own role doesn't do that work (D126).
  const t = await person("قائد التدريب");
  const training = await appoint(troopLeader, { memberId: t.id, positionId: pos.troop_training_leader, startDate: START });
  assert.equal(training.access, "LIVE");
  await endAssignment(admin, { assignmentId: training.id, date: "2026-03-01" });
  await rejectsWith(confirmOfficeAccess(admin, { appointmentId: training.id }), "OFFICE_ACCESS_NONE");
});

test("confirming twice at the same time gives one grant", async () => {
  const p = await person("تأكيد متزامن");
  const a = await appoint(unitLeaderA, { memberId: p.id, positionId: pos.unit_secretary, startDate: START });
  const results = await Promise.allSettled([1, 2, 3].map(() => confirmOfficeAccess(admin, { appointmentId: a.id })));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  for (const r of results) if (r.status === "rejected") assert.equal((r.reason as { code?: string }).code, "OFFICE_ACCESS_NONE");
  assert.equal((await grantOf(a.id)).length, 1);
});

test("the access ends with the appointment, however it ends, and is written in the log", async () => {
  const ways: [string, (p: Awaited<ReturnType<typeof person>>, appointmentId: string) => Promise<unknown>][] = [
    ["ended by hand", (_, id) => endAssignment(admin, { assignmentId: id, date: "2026-03-01" })],
    ["left the group", (p) => leaveGroup(admin, { groupMembershipId: p.groupMembershipId, date: "2026-03-01" })],
    ["left the unit", (p) => leaveUnit(admin, { memberId: p.id, date: "2026-03-01" })],
    ["transferred", (p) => transferToUnit(admin, { memberId: p.id, toUnitId: org.scoutsB.id, date: "2026-03-01" })],
    ["membership ended", (p) => endMembership(admin, { memberId: p.id, effectiveOn: "2026-03-01", endReason: "WITHDREW" })],
  ];
  for (const [way, end] of ways) {
    const p = await person(`نهاية: ${way}`, { groupId: gA1.id });
    const a = await appoint(admin, { memberId: p.id, positionId: pos.group_secretary, groupId: gA1.id, startDate: START });
    assert.equal(await can(p, "members.read", groupA1()), true, way);
    await end(p, a.id);
    assert.equal(await can(p, "members.read", groupA1()), false, way);
    const [grant] = await grantOf(a.id);
    assert.ok(grant.revokedAt, way);
    assert.equal(grant.revokedById, admin.userId, way);
    const entry = await prisma.auditLog.findFirstOrThrow({ where: { action: "role.revoke", targetId: p.userId }, orderBy: { createdAt: "desc" } });
    assert.equal(JSON.parse(entry.meta).appointmentId, a.id, way);
  }
});

test("a role given by hand at the same place is another thing: it doesn't end with the appointment", async () => {
  const p = await person("دور يدوي ومهمّة");
  const unitSecretary = await prisma.role.findUniqueOrThrow({ where: { key: "unit_secretary" } });
  await grantRole(admin, { userId: p.userId, roleId: unitSecretary.id, scopeType: "UNIT", unitId: org.scoutsA.id });
  const a = await appoint(unitLeaderA, { memberId: p.id, positionId: pos.unit_secretary, startDate: START });
  assert.equal(a.access, "WAITING");
  assert.equal((await getUserScreen(admin, p.userId)).waiting[0].givenByHand, true, "the administrator is told");
  await confirmOfficeAccess(admin, { appointmentId: a.id });
  assert.equal((await liveGrants(p.userId)).length, 2);
  await endAssignment(admin, { assignmentId: a.id, date: "2026-03-01" });
  assert.deepEqual((await liveGrants(p.userId)).map((g) => g.officialAssignmentId), [null]);
  assert.equal(await can(p, "members.read", unitA()), true);
});

test("the account: created, linked or reactivated after the appointment, it gets the access then; unlinked, it loses it", async () => {
  const p = await person("عضو بلا حساب", {}, false);
  const a = await appoint(admin, { memberId: p.id, positionId: pos.unit_council_member, startDate: START });
  assert.equal(a.access, "NO_ACCOUNT");
  const account = await createUser(troopLeader, { username: `office-${randomUUID().slice(0, 8)}`, displayName: "حساب لاحق", memberId: p.id });
  assert.deepEqual((await liveGrants(account.id)).map((g) => g.role.key), ["unit_council_member"]);

  await linkUserToMember(admin, { userId: account.id, memberId: null });
  assert.deepEqual(await liveGrants(account.id), []);
  await linkUserToMember(admin, { userId: account.id, memberId: p.id });
  assert.equal((await liveGrants(account.id)).length, 1);
  assert.equal((await grantOf(a.id)).length, 2, "a new grant; the first stays as history");

  // Deactivated: nothing applies, and an appointment made meanwhile gets its access on reactivation.
  await deactivateUser(admin, { userId: account.id });
  assert.equal(await userCan(prisma, account.id, "dashboard.view", unitA()), false);
  const later = await appoint(admin, { memberId: p.id, positionId: pos.unit_treasurer, startDate: START });
  assert.equal(later.access, "NO_ACCOUNT");
  await reactivateUser(admin, { userId: account.id });
  assert.deepEqual((await liveGrants(account.id)).map((g) => g.role.key).sort(), ["unit_council_member", "unit_treasurer"]);

  // Even a change made around the services ends it (the database), and it is logged.
  await prisma.user.update({ where: { id: account.id }, data: { memberId: null } });
  assert.deepEqual(await liveGrants(account.id), []);
  assert.equal(await prisma.auditLog.count({ where: { action: "role.revoke", targetId: account.id, meta: { contains: "member link changed" } } }), 2);
});

test("it applies from the appointment's first day", async () => {
  const p = await person("مهمّة مقبلة");
  const a = await appoint(admin, { memberId: p.id, positionId: pos.unit_secretary, startDate: "2099-01-01" });
  assert.equal(a.access, "LATER");
  assert.equal((await liveGrants(p.userId)).length, 1);
  assert.equal(await can(p, "members.read", unitA()), false);
  assert.equal((await getMemberScreen(admin, p.id)).officeAccess[a.id], "LATER");
  const q = await person("مهمّة تبدأ اليوم");
  const today = await appoint(admin, { memberId: q.id, positionId: pos.unit_secretary, startDate: beirutToday().toISOString().slice(0, 10) });
  assert.equal(today.access, "LIVE");
  assert.equal(await can(q, "members.read", unitA()), true);
});

test("revoked by hand, it waits again while the appointment lasts", async () => {
  const p = await person("سحب يدوي");
  const a = await appoint(admin, { memberId: p.id, positionId: pos.unit_secretary, startDate: START });
  await rejectsWith(revokeRole(secretary, { assignmentId: (await grantOf(a.id))[0].id }), "HEALTH_GRANT_REQUIRED");
  await revokeRole(troopLeader, { assignmentId: (await grantOf(a.id))[0].id, reason: "تجربة" });
  assert.equal(await can(p, "members.read", unitA()), false);
  assert.equal((await getMemberScreen(admin, p.id)).officeAccess[a.id], "WAITING");
  await confirmOfficeAccess(admin, { appointmentId: a.id });
  assert.equal(await can(p, "members.read", unitA()), true);
});

// ================================================== what an office may do

test("the unit's leader sets its offices, for their unit only, from the list", async () => {
  const mine = await person("أمين تجهيزات الفرقة أ");
  const theirs = await person("أمين تجهيزات الفرقة ب", { unitId: org.scoutsB.id });
  for (const p of [mine, theirs]) await appoint(admin, { memberId: p.id, positionId: pos.unit_quartermaster, startDate: START });
  // The office's own role (the whole list is sent: what isn't in it is turned off).
  const role = ["dashboard.view", "equipment.manage", "equipment.read", "letters.read", "meetings.read"];
  const set = (actor: Actor, on: string[], unitId = org.scoutsA.id) => setOfficeOptions(actor, { positionId: pos.unit_quartermaster, unitId, on: [...role, ...on] });

  // What the leader holds there (D130): personal data brings the general.
  assert.deepEqual(await set(unitLeaderA, ["members.personal.read"]), { changed: true });
  assert.equal(await can(mine, "members.personal.read", unitA()), true);
  assert.equal(await can(mine, "members.read", unitA()), true);
  assert.equal(await can(theirs, "members.read", { kind: "unit", unitId: org.scoutsB.id }), false, "the other unit's office is unchanged");
  assert.equal(await can(mine, "members.read", { kind: "unit", unitId: org.scoutsB.id }), false);
  const entry = await prisma.auditLog.findFirstOrThrow({ where: { action: "office.options", adminId: unitLeaderA.userId }, orderBy: { createdAt: "desc" } });
  assert.equal(JSON.parse(entry.meta).added, "members.read,members.personal.read");
  // Attendance is the secretariat's work: not the unit leader's to give, nor the store's book theirs to take away.
  await rejectsWith(set(unitLeaderA, ["members.personal.read", "attendance.record"]), "OFFICE_OPTION_NOT_YOURS");
  await rejectsWith(setOfficeOptions(unitLeaderA, { positionId: pos.unit_quartermaster, unitId: org.scoutsA.id, on: ["members.personal.read"] }), "OFFICE_OPTION_NOT_YOURS");
  // The troop leader gives anything (D126), and the unit leader then can't take it away.
  await set(troopLeader, ["members.personal.read", "attendance.record"]);
  assert.equal(await can(mine, "attendance.record", unitA()), true);
  assert.equal(await can(unitLeaderA as { userId: string }, "attendance.record", unitA()), false);
  await rejectsWith(set(unitLeaderA, ["members.personal.read"]), "OFFICE_OPTION_NOT_YOURS");

  await rejectsWith(set(unitLeaderA, ["members.read"], org.scoutsB.id), "FORBIDDEN");
  await rejectsWith(set(groupLeaderA1, []), "FORBIDDEN");
  await rejectsWith(set(secretary, []), "FORBIDDEN");
  await rejectsWith(set(mine.actor, []), "FORBIDDEN");
  for (const p of ["members.health.read", "users.manage", "offices.manage", "site.content", "members.former.read", "nonsense"]) {
    await rejectsWith(set(admin, [p]), "UNKNOWN_PERMISSION");
  }
  // Only the leaders' own offices are fixed (D130): a secretary's or a council member's has options.
  await rejectsWith(setOfficeOptions(admin, { positionId: pos.unit_leader, unitId: org.scoutsA.id, on: [] }), "OFFICE_OPTIONS_FIXED");
  assert.deepEqual(await setOfficeOptions(unitLeaderA, { positionId: pos.unit_council_member, unitId: org.scoutsA.id, on: ["dashboard.view", "meetings.read"] }), { changed: false });
  // The place must be the position's level's.
  await rejectsWith(setOfficeOptions(admin, { positionId: pos.unit_quartermaster, on: [] }), "INVALID_INPUT");
  await rejectsWith(setOfficeOptions(admin, { positionId: pos.unit_quartermaster, groupId: gA1.id, on: [] }), "INVALID_INPUT");
  await rejectsWith(setOfficeOptions(admin, { positionId: pos.troop_treasurer, unitId: org.scoutsA.id, on: [] }), "INVALID_INPUT");

  // Saved as it is: nothing changes. Back to the start: no row is kept.
  assert.deepEqual(await set(unitLeaderA, ["members.read", "members.personal.read", "attendance.record"]), { changed: false });
  await set(troopLeader, []);
  assert.equal(await prisma.officeOption.count({ where: { positionId: pos.unit_quartermaster, unitId: org.scoutsA.id } }), 0);
  assert.equal(await can(mine, "members.read", unitA()), false);
});

test("a role's own permission can be turned off in one unit, and back on", async () => {
  const p = await person("معاون القائد");
  const a = await appoint(unitLeaderA, { memberId: p.id, positionId: pos.assistant_moaawen, startDate: START });
  assert.equal(a.access, "LIVE");
  assert.equal(await can(p, "members.personal.read", unitA()), true);
  await setOfficeOptions(unitLeaderA, { positionId: pos.assistant_moaawen, unitId: org.scoutsA.id, on: ["dashboard.view", "meetings.read", "members.read"] });
  assert.equal(await can(p, "members.personal.read", unitA()), false);
  assert.equal(await can(p, "members.read", unitA()), true);
  const row = await prisma.officeOption.findFirstOrThrow({ where: { positionId: pos.assistant_moaawen, unitId: org.scoutsA.id } });
  assert.deepEqual([row.permission, row.allowed], ["members.personal.read", false]);
  await setOfficeOptions(unitLeaderA, { positionId: pos.assistant_moaawen, unitId: org.scoutsA.id, on: ["dashboard.view", "meetings.read", "members.read", "members.personal.read"] });
  assert.equal(await can(p, "members.personal.read", unitA()), true);
});

test("the group's leader sets their group's offices, with what they hold there", async () => {
  const p = await person("أمين صندوق الطليعة", { groupId: gA1.id });
  await appoint(admin, { memberId: p.id, positionId: pos.group_treasurer, groupId: gA1.id, startDate: START });
  const role = ["dashboard.view", "funds.manage", "funds.read", "letters.read", "meetings.read"];
  const set = (actor: Actor, on: string[], groupId = gA1.id) => setOfficeOptions(actor, { positionId: pos.group_treasurer, groupId, on: [...role, ...on] });
  await set(groupLeaderA1, ["members.read"]);
  assert.equal(await can(p, "members.read", groupA1()), true);
  assert.equal(await can(p, "members.read", unitA()), false);
  // Group leaders read general data only, and take no attendance (D130).
  await rejectsWith(set(groupLeaderA1, ["members.read", "members.personal.read"]), "OFFICE_OPTION_NOT_YOURS");
  await rejectsWith(set(groupLeaderA1, ["members.read", "attendance.record"]), "OFFICE_OPTION_NOT_YOURS");
  await rejectsWith(set(groupLeaderA1, [], gA2.id), "FORBIDDEN");
  // Nor do they take the fund's book away.
  await rejectsWith(setOfficeOptions(groupLeaderA1, { positionId: pos.group_treasurer, groupId: gA1.id, on: ["dashboard.view", "funds.read", "letters.read", "meetings.read"] }), "OFFICE_OPTION_NOT_YOURS");
  // The unit's leader sets the groups' offices too, and reads personal data.
  await set(unitLeaderA, ["members.read", "members.personal.read"]);
  assert.equal(await can(p, "members.personal.read", groupA1()), true);
  // What the group's leader doesn't hold, they don't take away either.
  await rejectsWith(set(groupLeaderA1, []), "OFFICE_OPTION_NOT_YOURS");
  await set(unitLeaderA, []);
  assert.equal(await can(p, "members.read", groupA1()), false);
});

test("nobody gives themselves anything through an office", async () => {
  // A unit leader who is also one of the unit's assistants (معاون): an office whose role holds nothing they lack. (The
  // equipment officer's keeps the store since 12d, which no leader does.)
  const p = await person("قائد ومعاون", { unitId: org.advanced.id });
  const leader = await appoint(admin, { memberId: p.id, positionId: pos.unit_leader, startDate: START });
  assert.equal(leader.access, "LIVE");
  const here = { kind: "unit", unitId: org.advanced.id } as const;
  const own = await appoint(p.actor, { memberId: p.id, positionId: pos.assistant_moaawen, startDate: START });
  assert.equal(own.access, "LIVE", "the role alone gives nothing they lack");
  const set = (on: string[]) => setOfficeOptions(p.actor, { positionId: pos.assistant_moaawen, unitId: org.advanced.id, on });
  await rejectsWith(set(["attendance.record"]), "OFFICE_OPTION_NOT_YOURS");
  assert.equal(await can(p, "attendance.record", here), false);
  await set(["members.personal.read"]); // what they hold already: no gain

  // The other way round: the troop leader turns it on (D126), then the unit's leader appoints themselves. It waits,
  // as for anyone they appoint there now: they don't hold all of it.
  await endAssignment(p.actor, { assignmentId: own.id, date: "2026-03-01" });
  const assistant = ["dashboard.view", "meetings.read", "members.personal.read", "members.read"];
  await setOfficeOptions(troopLeader, { positionId: pos.assistant_moaawen, unitId: org.advanced.id, on: [...assistant, "attendance.record"] });
  const again = await appoint(p.actor, { memberId: p.id, positionId: pos.assistant_moaawen, startDate: "2026-03-02" });
  assert.equal(again.access, "WAITING");
  assert.equal(await can(p, "attendance.record", here), false);
  const other = await person("معاون آخر", { unitId: org.advanced.id });
  const theirs = await appoint(p.actor, { memberId: other.id, positionId: pos.assistant_moaawen, startDate: START });
  assert.equal(theirs.access, "WAITING");
  await confirmOfficeAccess(troopLeader, { appointmentId: theirs.id });
  assert.equal(await can(other, "attendance.record", here), true);
  await setOfficeOptions(troopLeader, { positionId: pos.assistant_moaawen, unitId: org.advanced.id, on: assistant });
});

test("what a leader adds to an office counts for whoever manages its holder's account", async () => {
  // An account administrator who reads personal data, but not the restricted one.
  const role = await createRole(admin, {
    nameAr: "إدارة الحسابات فقط",
    scopeTypes: ["ORGANIZATION"],
    permissions: ["users.manage", "dashboard.view", "members.read", "members.personal.read", "letters.read", "meetings.read"],
  });
  const clerk = await userWith("of-clerk");
  await grantRole(admin, { userId: clerk.id, roleId: role.id, scopeType: "ORGANIZATION" });
  // An office the troop added, whose role holds nothing the troop's leader lacks. (The troop's equipment officer keeps
  // the store since 12d, which no leader does.)
  const office = await createPosition(troopLeader, { titleAr: `مسؤول المكتبة ${randomUUID().slice(0, 6)}`, category: "ADMINISTRATIVE", level: "TROOP" });
  const set = (on: string[]) => setOfficeOptions(troopLeader, { positionId: office.id, on });

  const p = await person("مسؤول المكتبة");
  const a = await appoint(troopLeader, { memberId: p.id, positionId: office.id, startDate: START });
  assert.equal(a.access, "LIVE");
  await issueAccountLink(clerk.actor, { userId: p.userId });
  await set(["members.restricted.read"]);
  assert.equal(await can(p, "members.restricted.read", ORG), true);
  await rejectsWith(issueAccountLink(clerk.actor, { userId: p.userId }), "PRIVILEGE_ESCALATION");
  await rejectsWith(deactivateUser(clerk.actor, { userId: p.userId }), "PRIVILEGE_ESCALATION");
  assert.equal((await getUserScreen(clerk.actor, p.userId)).can.manage, false);

  // Nor through a new account of their own making, for someone in that office.
  const q = await person("مسؤول مكتبة بلا حساب", {}, false);
  await appoint(troopLeader, { memberId: q.id, positionId: office.id, startDate: START });
  const made = await createUser(clerk.actor, { username: `office-${randomUUID().slice(0, 8)}`, displayName: "حساب", password: "a-long-enough-password", memberId: q.id });
  assert.deepEqual(await liveGrants(made.id), [], "it waits for someone who reads the restricted data");
  // The troop leader gives anything (D126), and still manages the account.
  await set(["attendance.record", "courses.write"]);
  assert.equal(await can(p, "attendance.record", ORG), true);
  await issueAccountLink(troopLeader, { userId: p.userId });
  await set([]);
});

test("the cubs' groups have a leader only, as their stage says", async () => {
  const six = await createGroup(admin, { unitId: org.cubs.id, name: "السداسية البيضاء" });
  const p = await person("شبل", { unitId: org.cubs.id, groupId: six.id });
  const asTreasurer = () => appoint(admin, { memberId: p.id, positionId: pos.group_treasurer, groupId: six.id, startDate: START });
  await rejectsWith(asTreasurer(), "GROUP_OFFICES_NOT_USED");
  await rejectsWith(setOfficeOptions(admin, { positionId: pos.group_treasurer, groupId: six.id, on: ["members.read"] }), "GROUP_OFFICES_NOT_USED");
  assert.deepEqual((await getOfficesScreen(admin, { groupId: six.id })).positions.map((x) => x.title), ["سادوس"]);
  assert.ok(!(await getMemberScreen(admin, p.id)).options.appointOptions.some((o) => o.level === "GROUP" && o.positionId !== pos.group_leader));
  await appoint(admin, { memberId: p.id, positionId: pos.group_leader, groupId: six.id, startDate: START });

  // The troop may decide otherwise.
  const cubs = await prisma.stageDefinition.findUniqueOrThrow({ where: { key: "cubs" } });
  await rejectsWith(updateStageTerms(unitLeaderA, { stageId: cubs.id, groupOffices: true }), "FORBIDDEN");
  await updateStageTerms(troopLeader, { stageId: cubs.id, groupOffices: true });
  try {
    assert.equal((await asTreasurer()).access, "LIVE");
  } finally {
    await updateStageTerms(troopLeader, { stageId: cubs.id, groupOffices: false });
  }
});

test("«صلاحيات المهامّ»: each leader's own places only", async () => {
  const leader = await getOfficesScreen(unitLeaderA);
  assert.equal(leader.places.troop, false);
  assert.deepEqual(leader.places.units.map((u) => [u.id, u.whole]), [[org.scoutsA.id, true]]);
  assert.deepEqual([...leader.places.units[0].groups.map((g) => g.id)].sort(), [gA1.id, gA2.id].sort());
  assert.equal(leader.place.unitId, org.scoutsA.id);
  assert.ok(leader.positions.every((p) => !p.title.includes("الوحدة")), "named by the stage");
  const assistant = leader.positions.find((p) => p.id === pos.assistant_moaawen)!;
  assert.deepEqual(
    assistant.options.filter((o) => o.byDefault).map((o) => o.permission),
    ["dashboard.view", "members.read", "members.personal.read", "meetings.read"],
  );
  assert.ok(assistant.options.every((o) => o.mayTurnOn), "they hold it, or hand it out");
  await rejectsWith(getOfficesScreen(unitLeaderA, { unitId: org.scoutsB.id }), "FORBIDDEN");
  await rejectsWith(getOfficesScreen(unitLeaderA, { groupId: gB1.id }), "FORBIDDEN");

  const group = await getOfficesScreen(groupLeaderA1);
  assert.deepEqual([group.place.level, group.place.groupId], ["GROUP", gA1.id]);
  assert.deepEqual(group.places.units.map((u) => [u.whole, u.groups.map((g) => g.id)]), [[false, [gA1.id]]]);
  // What they don't hold isn't offered (D130), and the book isn't theirs to take away.
  const treasurer = group.positions.find((p) => p.id === pos.group_treasurer)!;
  assert.ok(!treasurer.options.some((o) => o.permission === "members.personal.read"));
  assert.deepEqual(treasurer.options.filter((o) => o.on && !o.mayTurnOff).map((o) => o.permission), ["funds.manage"]);
  await rejectsWith(getOfficesScreen(groupLeaderA1, { unitId: org.scoutsA.id }), "FORBIDDEN");

  assert.equal((await getOfficesScreen(troopLeader)).place.level, "TROOP");
  await rejectsWith(getOfficesScreen(secretary), "FORBIDDEN");
  assert.deepEqual(
    await Promise.all([troopLeader, unitLeaderA, groupLeaderA1, secretary].map(async (a) => (await getWorkspace(a)).sections.offices)),
    [true, true, true, false],
  );
});

test("a position the troop or a unit adds opens nothing until its leader says so", async () => {
  const own = await createPosition(unitLeaderA, { unitId: org.scoutsA.id, titleAr: "مسؤول الإسعاف", category: "ADMINISTRATIVE", level: "UNIT" });
  assert.equal(own.roleId, "role_office_holder");
  const p = await person("مسؤول الإسعاف");
  assert.equal((await appoint(unitLeaderA, { memberId: p.id, positionId: own.id, startDate: START })).access, "LIVE");
  assert.equal(await can(p, "members.read", unitA()), false);
  await setOfficeOptions(unitLeaderA, { positionId: own.id, unitId: org.scoutsA.id, on: ["members.read"] });
  assert.equal(await can(p, "members.read", unitA()), true);
  await rejectsWith(setOfficeOptions(admin, { positionId: own.id, unitId: org.scoutsB.id, on: [] }), "POSITION_OF_ANOTHER_UNIT");
});

test("the training leader keeps the courses and studies, and nothing else of the scouting record", async () => {
  const p = await person("قائد التدريب");
  const a = await appoint(admin, { memberId: p.id, positionId: pos.troop_training_leader, startDate: START });
  assert.equal(a.access, "LIVE");
  const member = await person("مشارك في دورة", {}, false);
  const added = await addCourseParticipation(p.actor, { memberId: member.id, course: { newName: `دورة الإسعاف ${randomUUID().slice(0, 6)}`, year: 2025 } });
  const rank = await prisma.rank.findFirstOrThrow({ where: { isActive: true } });
  await rejectsWith(addRankRecord(p.actor, { memberId: member.id, rankId: rank.id }), "FORBIDDEN");
  const removal = { kind: "course", id: added.id, reason: "خطأ في الإدخال" } as const;
  await rejectsWith(removeScoutingEntry(unitLeaderA, removal), "FORBIDDEN");
  await removeScoutingEntry(p.actor, removal);
  // Their leader may take it back.
  await setOfficeOptions(troopLeader, { positionId: pos.troop_training_leader, on: ["members.read"] });
  await rejectsWith(addCourseParticipation(p.actor, { memberId: member.id, course: { newName: "دورة أخرى", year: 2025 } }), "FORBIDDEN");
  await setOfficeOptions(troopLeader, { positionId: pos.troop_training_leader, on: ["courses.write", "dashboard.view", "meetings.read", "members.read"] });
  await endAssignment(admin, { assignmentId: a.id, date: "2026-03-01" }); // a single seat, shared with the other test files
});

// ================================================== the database

test("the database: a linked grant is the appointment's own, once; options and roles of positions are guarded", async () => {
  const p = await person("قيود القاعدة", { groupId: gA1.id });
  const stranger = await person("حساب آخر");
  const a = await appoint(unitLeaderA, { memberId: p.id, positionId: pos.unit_secretary, startDate: START });
  const insert = `INSERT INTO "RoleAssignment" (id, "userId", "roleId", "scopeType", "unitId", "groupId", "officialAssignmentId") VALUES ($1, $2, $3, $4::"ScopeType", $5, $6, $7)`;
  const role = "role_unit_secretary";
  await sqlRejects(insert, /RF_RA_APPOINTMENT_MISMATCH/, randomUUID(), stranger.userId, role, "UNIT", org.scoutsA.id, null, a.id);
  await sqlRejects(insert, /RF_RA_APPOINTMENT_MISMATCH/, randomUUID(), p.userId, "role_unit_leader", "UNIT", org.scoutsA.id, null, a.id);
  await sqlRejects(insert, /RF_RA_APPOINTMENT_MISMATCH/, randomUUID(), p.userId, role, "UNIT", org.scoutsB.id, null, a.id);
  await confirmOfficeAccess(admin, { appointmentId: a.id });
  await sqlRejects(insert, /23505.*officialAssignmentId/, randomUUID(), p.userId, role, "UNIT", org.scoutsA.id, null, a.id);
  const [grant] = await grantOf(a.id);
  await sqlRejects(`UPDATE "RoleAssignment" SET "officialAssignmentId" = NULL WHERE id = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, grant.id);
  await endAssignment(admin, { assignmentId: a.id, date: "2026-03-01" });
  await sqlRejects(insert, /RF_RA_APPOINTMENT_ENDED/, randomUUID(), p.userId, role, "UNIT", org.scoutsA.id, null, a.id);

  const option = `INSERT INTO "OfficeOption" (id, "positionId", "level", "unitId", "groupId", "permission", "allowed", "updatedAt") VALUES ($1, $2, $3::"PositionLevel", $4, $5, $6, true, now())`;
  for (const never of ["members.health.read", "members.health.write", "site.content", "roles.manage", "offices.manage", "appointments.manage"]) {
    await sqlRejects(option, /OfficeOption_never/, randomUUID(), pos.unit_treasurer, "UNIT", org.scoutsA.id, null, never);
  }
  await sqlRejects(option, /OfficeOption_place_shape/, randomUUID(), pos.unit_treasurer, "UNIT", null, null, "members.read");
  await sqlRejects(option, /OfficeOption_place_shape/, randomUUID(), pos.troop_treasurer, "TROOP", org.scoutsA.id, null, "members.read");
  await sqlRejects(option, /foreign key/i, randomUUID(), pos.unit_treasurer, "TROOP", null, null, "members.read"); // not the position's level
  await sqlRejects(option, /foreign key/i, randomUUID(), pos.group_treasurer, "GROUP", org.scoutsB.id, gA1.id, "members.read"); // a group of another unit
  await sqlRejects(option, /foreign key/i, randomUUID(), pos.unit_treasurer, "UNIT", org.troop.id, null, "members.read"); // not a unit

  await sqlRejects(`UPDATE "Position" SET "roleId" = 'role_system_admin' WHERE id = $1`, /RF_POSITION_ROLE/, pos.troop_treasurer);
  await sqlRejects(`UPDATE "Position" SET "roleId" = 'role_unit_leader' WHERE id = $1`, /RF_POSITION_ROLE/, pos.troop_treasurer);
  assert.equal((await position("troop_treasurer")).roleId, "role_troop_treasurer");
});
