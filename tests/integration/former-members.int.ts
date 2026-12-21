import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import {
  createGroup,
  createMember,
  endMembership,
  getFieldResponses,
  getMemberHealthScreen,
  getMemberProfileScreen,
  getMemberScreen,
  getMembersScreen,
  joinGroup,
  leaveGroup,
  placeInUnit,
  searchMembersQuick,
  setFormerUnitVisibility,
  transferToUnit,
  updatePersonalDetails,
  type Actor,
} from "@/modules/registry";
import { departureReasonLabel } from "@/modules/registry/labels";
import { createOrg, rejectsWith, userWith, type Org } from "./registry-fixtures";

// Former members for the units' and groups' leaders (14b, D133, the user's
// ROL-068 and ROL-072): who left the unit or the group, with when and why,
// read only (general and personal data as when the member was theirs), never
// their health data. A reader without «عرض الأعضاء السابقين» still sees only
// the departures the troop opened to the unit (as before).

let org: Org;
let admin: Actor;
let unitLeaderA: Actor; // unit_leader: members.former.read since 14b
let groupLeaderA1: Actor; // group_leader: the same, for the group
let assistantA: Actor; // unit_assistant: no members.former.read
let unitLeaderB: Actor;
let troopLeader: Actor;
let gA1: { id: string; name: string };
let gA2: { id: string; name: string };
const m: Record<"stay" | "leftGroup" | "otherGroup" | "moved" | "ended", string> = { stay: "", leftGroup: "", otherGroup: "", moved: "", ended: "" };

async function member(name: string, groupId: string) {
  const x = await createMember(admin, { fullName: name, gender: "MALE", dateOfBirth: "2011-04-04" });
  await placeInUnit(admin, { memberId: x.id, unitId: org.scoutsA.id, startDate: "2026-01-10" });
  await joinGroup(admin, { memberId: x.id, groupId, startDate: "2026-01-15" });
  return x.id;
}
const list = (actor: Actor, status: "current" | "former" | "all") => getMembersScreen(actor, { status, search: "سابق" });
const ids = async (actor: Actor, status: "current" | "former" | "all") => new Set((await list(actor, status)).rows.map((r) => r.id));
const opens = (actor: Actor, memberId: string) => getMemberScreen(actor, memberId).then(() => true, () => false);

before(async () => {
  org = await createOrg("former14b");
  admin = org.actor;
  gA1 = await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة الذئب" });
  gA2 = await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة الفهد" });
  m.stay = await member("سابق باقٍ", gA1.id);
  m.leftGroup = await member("سابق ترك الطليعة", gA1.id);
  m.otherGroup = await member("سابق في طليعة أخرى", gA2.id);
  m.moved = await member("سابق نُقل", gA1.id);
  m.ended = await member("سابق انتهت عضويته", gA1.id);
  const gm = await prisma.groupMembership.findFirstOrThrow({ where: { memberId: m.leftGroup, endDate: null } });
  await leaveGroup(admin, { groupMembershipId: gm.id, date: "2026-03-01" });
  await updatePersonalDetails(admin, { memberId: m.moved, placeOfBirth: "طرابلس" });
  await transferToUnit(admin, { memberId: m.moved, toUnitId: org.scoutsB.id, date: "2026-04-01", reason: "انتقال السكن" });
  await endMembership(admin, { memberId: m.ended, effectiveOn: "2026-05-01", endReason: "WITHDREW" });

  unitLeaderA = (await userWith("fm-ul", { role: "unit_leader", unitId: org.scoutsA.id })).actor;
  groupLeaderA1 = (await userWith("fm-gl", { role: "group_leader", groupId: gA1.id })).actor;
  assistantA = (await userWith("fm-as", { role: "unit_assistant", unitId: org.scoutsA.id })).actor;
  unitLeaderB = (await userWith("fm-ulb", { role: "unit_leader", unitId: org.scoutsB.id })).actor;
  troopLeader = (await userWith("fm-tl", { role: "troop_leader", org: true })).actor;
});
after(async () => {
  await prisma.$disconnect();
});

test("a unit's leader: those who left the unit, with when and why; who only left a group is still theirs", async () => {
  assert.deepEqual(await ids(unitLeaderA, "current"), new Set([m.stay, m.leftGroup, m.otherGroup]));
  const former = await list(unitLeaderA, "former");
  assert.deepEqual(new Set(former.rows.map((r) => r.id)), new Set([m.moved, m.ended]));
  assert.equal(former.can.seeFormer, true);
  const moved = former.rows.find((r) => r.id === m.moved)!;
  assert.equal(moved.left?.level, "unit");
  assert.equal(moved.left?.place, org.scoutsA.title);
  assert.equal(moved.left?.date.toISOString().slice(0, 10), "2026-04-01");
  assert.equal(departureReasonLabel(moved.left!.reason, moved.left!.level), "نقل إلى وحدة أخرى: انتقال السكن");
  assert.equal(moved.unit?.id, org.scoutsB.id, "where they went: the file's general data");
  const ended = former.rows.find((r) => r.id === m.ended)!;
  assert.match(departureReasonLabel(ended.left!.reason, ended.left!.level), /^انتهاء العضوية \(/);
  // In «الكل», a departure only for those who are no longer theirs.
  const all = await list(unitLeaderA, "all");
  assert.equal(all.rows.find((r) => r.id === m.leftGroup)!.left, null);
  assert.equal(all.rows.find((r) => r.id === m.moved)!.left?.level, "unit");
});

test("a group's leader: those who left the group, whatever took them out of it", async () => {
  assert.deepEqual(await ids(groupLeaderA1, "current"), new Set([m.stay]));
  const former = await list(groupLeaderA1, "former");
  assert.deepEqual(new Set(former.rows.map((r) => r.id)), new Set([m.leftGroup, m.moved, m.ended]));
  const left = former.rows.find((r) => r.id === m.leftGroup)!;
  assert.deepEqual([left.left?.level, left.left?.place], ["group", gA1.name]);
  assert.equal(departureReasonLabel(left.left!.reason, left.left!.level), "ترك المجموعة");
  assert.equal(former.rows.find((r) => r.id === m.moved)!.left?.level, "group", "the group's leader doesn't see the unit");
  assert.ok(!(await ids(groupLeaderA1, "all")).has(m.otherGroup), "another group's members are not theirs, then or now");
});

test("read only: the file as when the member was theirs, never their health data, nothing to edit or answer", async () => {
  for (const [actor, who] of [
    [unitLeaderA, m.moved],
    [groupLeaderA1, m.leftGroup],
  ] as const) {
    assert.equal(await opens(actor, who), true);
    await rejectsWith(getMemberHealthScreen(actor, who), "FORBIDDEN");
    assert.deepEqual(await getFieldResponses(actor, who), []);
  }
  // The unit's leader reads personal data of their members: of those who left too.
  const profile = await getMemberProfileScreen(unitLeaderA, m.moved);
  assert.equal(profile.personal?.details.placeOfBirth, "طرابلس");
  assert.equal(profile.can.editPersonal, false);
  // The new unit has them as its own.
  assert.ok((await ids(unitLeaderB, "current")).has(m.moved));
  assert.ok(!(await ids(unitLeaderB, "former")).has(m.moved));
});

test("without «عرض الأعضاء السابقين»: only what the troop opened to the unit, as before", async () => {
  assert.equal(await opens(assistantA, m.moved), false);
  assert.ok(!(await ids(assistantA, "former")).has(m.moved));
  const um = await prisma.unitMembership.findFirstOrThrow({ where: { memberId: m.moved, unitId: org.scoutsA.id } });
  await setFormerUnitVisibility(admin, { unitMembershipId: um.id, visible: true });
  assert.equal(await opens(assistantA, m.moved), true);
  assert.ok((await ids(assistantA, "former")).has(m.moved));
  await rejectsWith(getMemberHealthScreen(assistantA, m.moved), "FORBIDDEN");
  await setFormerUnitVisibility(admin, { unitMembershipId: um.id, visible: false });
});

test("the troop's former members are those whose membership ended; the list and the file agree for every reader", async () => {
  const former = await ids(troopLeader, "former");
  assert.ok(former.has(m.ended) && !former.has(m.moved));
  for (const actor of [unitLeaderA, groupLeaderA1, assistantA, unitLeaderB, troopLeader]) {
    const listed = await ids(actor, "all");
    for (const who of Object.values(m)) assert.equal(listed.has(who), await opens(actor, who), `${actor.userId} ${who}`);
  }
});

test("the page search (15b) finds, by code or name, exactly the members whose file the reader opens", async () => {
  const codes = await prisma.member.findMany({ where: { id: { in: Object.values(m) } }, select: { id: true, memberCode: true, fullName: true } });
  for (const actor of [unitLeaderA, groupLeaderA1, assistantA, unitLeaderB, troopLeader]) {
    for (const row of codes) {
      const byCode = await searchMembersQuick(actor, { search: row.memberCode });
      const byName = await searchMembersQuick(actor, { search: row.fullName });
      const opened = await opens(actor, row.id);
      assert.equal(byCode.some((r) => r.id === row.id), opened, `${actor.userId} ${row.id} by code`);
      assert.equal(byName.some((r) => r.id === row.id), opened, `${actor.userId} ${row.id} by name`);
      for (const r of [...byCode, ...byName]) assert.deepEqual(Object.keys(r).sort(), ["ended", "fullName", "id", "memberCode", "unit"]);
    }
  }
  assert.deepEqual(await searchMembersQuick(troopLeader, { search: "ب" }), [], "one letter finds nothing");
});
