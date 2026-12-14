import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  addBadgeRequirement,
  awardBadge,
  chooseBadge,
  countBadgeFollowUp,
  createMember,
  createTroopBadge,
  endMembership,
  enterEarlierBadge,
  getBadgeFollowUpScreen,
  getBadgeHolders,
  getBadgeSettings,
  getMemberBadgesScreen,
  getMyBadges,
  getUnitBadgeRecord,
  linkUserToMember,
  passRequirements,
  placeInUnit,
  presentBadges,
  presentMedal,
  removeBadgePass,
  removeMedal,
  removeMemberBadge,
  resumeBadge,
  setRolePermission,
  setUnitBadgeGuide,
  stopBadge,
  undoBadgeAward,
  updateBadge,
  updateBadgePass,
  updateBadgeRequirement,
  updateMedal,
  updateMemberBadge,
  type Actor,
} from "@/modules/registry";
import { beirutToday } from "@/modules/registry/activities";
import { createOrg, day, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// Increment 8b: members' badges (08, D106, D108). Only the troop secretary
// gives badges (badges.manage), for the whole troop; the system administrator
// may let the unit leaders or the unit secretaries give them to their own
// unit's members («من يمنح الشارات»). The database holds the rules: the badge
// from the unit's guide, earning only when the rule holds, frozen once earned,
// dates in order and none in the future, nothing deleted.

const DAY = 86_400_000;
const today = beirutToday();
/** A day relative to today in Beirut, as YYYY-MM-DD. */
const d = (offset: number) => new Date(today.getTime() + offset * DAY).toISOString().slice(0, 10);

const MANAGE = "badges.manage";
const UNIT_LEADER = "role_unit_leader";
const UNIT_SECRETARY = "role_unit_secretary";

let org: Org;
let admin: Actor;
let troopSecretary: { id: string; actor: Actor }; // gives badges to the whole troop
let troopLeader: Actor; // reads every member, manages roles, gives no badge
let unitLeaderA: Actor; // reads scouts A
let unitSecA: Actor; // reads scouts A
let unitSecB: Actor; // reads scouts B
let editor: Actor; // site content only
let memberAccount: Actor; // a1's own account
let a1: string; // scouts A: works on «راكب الدراجة»
let a2: string; // scouts A: stops, resumes, is late
let a3: string; // scouts A: badges entered later, the sports medal
let b1: string; // scouts B
let n1: string; // no unit
let e1: string; // scouts A, left the troop
let cyclist: string; // scouts.cyclist: 7 of 9, with 8 and 9 compulsory
let cyclistReq: Record<number, string>;
let cyclistEntry: string; // a1's

async function member(name: string, unitId: string | null) {
  const m = await createMember(admin, { fullName: name, gender: "MALE" });
  if (unitId) await placeInUnit(admin, { memberId: m.id, unitId, startDate: d(-400) });
  return m.id;
}
const badgeId = async (key: string) => (await prisma.badge.findUniqueOrThrow({ where: { key } })).id;
const requirementsOf = async (key: string) =>
  Object.fromEntries(
    (await prisma.badgeRequirement.findMany({ where: { badge: { key } }, orderBy: { number: "asc" } })).map((r) => [r.number, r.id]),
  ) as Record<number, string>;
const audits = (action: string, targetId: string) => prisma.auditLog.findMany({ where: { action, targetId }, orderBy: { createdAt: "asc" } });
const entry = (id: string) => prisma.memberBadge.findUniqueOrThrow({ where: { id } });

before(async () => {
  org = await createOrg("p8b");
  admin = org.actor;
  troopSecretary = await userWith("ts8b", { role: "troop_secretary", org: true });
  troopLeader = (await userWith("tl8b", { role: "troop_leader", org: true })).actor;
  unitLeaderA = (await userWith("ula8b", { role: "unit_leader", unitId: org.scoutsA.id })).actor;
  unitSecA = (await userWith("usa8b", { role: "unit_secretary", unitId: org.scoutsA.id })).actor;
  unitSecB = (await userWith("usb8b", { role: "unit_secretary", unitId: org.scoutsB.id })).actor;
  editor = (await userWith("ed8b", { role: "site_editor", org: true })).actor;
  a1 = await member("كشاف أول 8b", org.scoutsA.id);
  a2 = await member("كشاف ثان 8b", org.scoutsA.id);
  a3 = await member("كشاف ثالث 8b", org.scoutsA.id);
  b1 = await member("كشاف فرقة ب 8b", org.scoutsB.id);
  n1 = await member("قائد بلا وحدة 8b", null);
  e1 = await member("كشاف سابق 8b", org.scoutsA.id);
  await endMembership(admin, { memberId: e1, effectiveOn: d(-30), endReason: "WITHDREW" });
  const own = await userWith("m8b");
  await linkUserToMember(admin, { userId: own.id, memberId: a1 });
  memberAccount = own.actor;
  cyclist = await badgeId("scouts.cyclist");
  cyclistReq = await requirementsOf("scouts.cyclist");
});

after(async () => {
  // The roles are shared by every test file: put the shipped permissions back.
  try {
    for (const roleId of [UNIT_LEADER, UNIT_SECRETARY]) await setRolePermission(admin, { roleId, permission: MANAGE, allowed: false });
  } finally {
    await prisma.$disconnect();
  }
});

test("the migration gives badges.manage to the troop secretary alone, and records it", async () => {
  const holders = await prisma.rolePermission.findMany({ where: { permission: MANAGE }, select: { roleId: true } });
  assert.deepEqual(holders.map((h) => h.roleId), ["role_troop_secretary"]);
  const role = await prisma.role.findUniqueOrThrow({ where: { id: "role_troop_secretary" } });
  // 9a appends «وطلبات الانتساب» to the same sentence.
  assert.match(role.description, /وأنشطة الفوج، وشارات الأعضاء[،.]/);
  const logged = await prisma.auditLog.findMany({ where: { id: { startsWith: "audit_8b_" } } });
  assert.equal(logged.length, 1);
  assert.equal(logged[0].action, "role.permissions");
  assert.match(logged[0].meta, /"added" ?: ?"badges\.manage"/);
});

test("only the troop secretary gives badges; the leaders read them, others see nothing", async () => {
  for (const actor of [unitLeaderA, unitSecA, troopLeader, editor, memberAccount]) {
    await rejectsWith(chooseBadge(actor, { memberId: a1, badgeId: cyclist, chosenOn: d(-90) }), "FORBIDDEN");
  }
  const { id } = await chooseBadge(troopSecretary.actor, { memberId: a1, badgeId: cyclist, chosenOn: d(-90), notes: "اختارها في الاجتماع" });
  cyclistEntry = id;
  const row = await entry(id);
  assert.equal(row.unitId, org.scoutsA.id, "the database fills the unit in");
  assert.equal(day(row.chosenOn), d(-90));
  assert.equal(row.createdById, troopSecretary.id);
  const [audit] = await audits("member.badge.choose", a1);
  assert.match(audit.meta, new RegExp(`"entry":"${id}"`));
  assert.match(audit.meta, /"badge":"scouts\.cyclist"/);
  assert.ok(!audit.meta.includes("الاجتماع"), "the audit log never holds the note");

  // The unit leader reads the member's badges, without what may be chosen.
  const read = await getMemberBadgesScreen(unitLeaderA, a1);
  assert.equal(read.can.manage, false);
  assert.equal(read.options, null);
  assert.deepEqual(read.badges.map((b) => [b.badge.nameAr, b.status, b.unitTitle]), [["راكب الدراجة", "IN_PROGRESS", org.scoutsA.title]]);
  assert.equal(read.badges[0].rule.needed, 7);
  assert.equal(read.badges[0].overdue, true, "chosen 90 days ago, the scouts' guide says 75");
  await rejectsWith(getMemberBadgesScreen(unitSecB, a1), "FORBIDDEN");
  await rejectsWith(getMemberBadgesScreen(editor, a1), "FORBIDDEN");

  // The troop secretary sees what may be chosen: the scouts' guide, without the open one.
  const manage = await getMemberBadgesScreen(troopSecretary.actor, a1);
  assert.equal(manage.can.manage, true);
  assert.equal(manage.options?.guide?.key, "scouts");
  const choosable = manage.options!.choose.flatMap((g) => g.badges.map((b) => b.id));
  assert.ok(!choosable.includes(cyclist));
  assert.ok(choosable.includes(await badgeId("scouts.archer")));
  assert.ok(!choosable.includes(await badgeId("cubs.cyclist")));
});

test("«من يمنح الشارات»: the system administrator lets the unit leaders or secretaries give their unit's members badges", async () => {
  assert.equal(await getBadgeSettings(troopSecretary.actor), null, "no roles.manage");
  const seen = await getBadgeSettings(troopLeader);
  assert.equal(seen?.mayChange, false, "manages roles but doesn't hold badges.manage");
  assert.equal(seen?.troopSecretary?.gives, true);
  assert.deepEqual(seen?.givers.map((g) => [g.key, g.gives]), [["unit_leader", false], ["unit_secretary", false]]);

  // No escalation: the troop leader may not confer a permission they don't hold.
  await rejectsWith(setRolePermission(troopLeader, { roleId: UNIT_SECRETARY, permission: MANAGE, allowed: true }), "PRIVILEGE_ESCALATION");
  await rejectsWith(setRolePermission(troopSecretary.actor, { roleId: UNIT_SECRETARY, permission: MANAGE, allowed: true }), "FORBIDDEN");

  assert.deepEqual(await setRolePermission(admin, { roleId: UNIT_SECRETARY, permission: MANAGE, allowed: true }), { changed: true });
  assert.deepEqual(await setRolePermission(admin, { roleId: UNIT_SECRETARY, permission: MANAGE, allowed: true }), { changed: false });
  const now = await getBadgeSettings(admin);
  assert.equal(now?.mayChange, true);
  assert.deepEqual(now?.givers.map((g) => [g.key, g.gives]), [["unit_leader", false], ["unit_secretary", true]]);

  // Their own unit's members only.
  const archer = await badgeId("scouts.archer");
  await chooseBadge(unitSecA, { memberId: a2, badgeId: archer, chosenOn: d(-90) });
  await rejectsWith(chooseBadge(unitSecA, { memberId: b1, badgeId: archer, chosenOn: d(-10) }), "FORBIDDEN");
  await chooseBadge(unitSecB, { memberId: b1, badgeId: archer, chosenOn: d(-10) });
  await rejectsWith(chooseBadge(unitLeaderA, { memberId: a3, badgeId: archer, chosenOn: d(-10) }), "FORBIDDEN");
  assert.equal((await getMemberBadgesScreen(unitSecA, a2)).can.manage, true);
  assert.deepEqual(await countBadgeFollowUp(unitSecA), { overdue: 2, late: 0 }, "a1's and a2's, chosen 90 days ago");

  assert.deepEqual(await setRolePermission(admin, { roleId: UNIT_SECRETARY, permission: MANAGE, allowed: false }), { changed: true });
  await rejectsWith(chooseBadge(unitSecA, { memberId: a3, badgeId: archer, chosenOn: d(-10) }), "FORBIDDEN");
  assert.equal(await countBadgeFollowUp(unitSecA), null);
  assert.equal((await getMemberBadgesScreen(unitSecA, a2)).can.manage, false);

  // The unit leaders likewise.
  await setRolePermission(admin, { roleId: UNIT_LEADER, permission: MANAGE, allowed: true });
  const [a2Archer] = await prisma.memberBadge.findMany({ where: { memberId: a2, badgeId: archer } });
  assert.deepEqual(await updateMemberBadge(unitLeaderA, { memberBadgeId: a2Archer.id, notes: "يتابعها القائد" }), { changed: ["notes"] });
  await setRolePermission(admin, { roleId: UNIT_LEADER, permission: MANAGE, allowed: false });
  await rejectsWith(updateMemberBadge(unitLeaderA, { memberBadgeId: a2Archer.id, notes: "" }), "FORBIDDEN");

  const logged = (await audits("role.permissions", UNIT_SECRETARY))
    .map((a) => JSON.parse(a.meta) as { added?: string; removed?: string; by?: string })
    .filter((m) => !m.by && (m.added === MANAGE || m.removed === MANAGE));
  assert.deepEqual(logged.map((m) => m.added ?? `-${m.removed}`), [MANAGE, `-${MANAGE}`]);
});

test("requirements are ticked while in progress, and a badge is earned only when its rule holds", async () => {
  const pass = (requirementIds: string[], passedOn: string, more: { examiner?: string; simplified?: boolean; simplifiedNote?: string } = {}) =>
    passRequirements(troopSecretary.actor, { memberBadgeId: cyclistEntry, requirementIds, passedOn, ...more });
  await rejectsWith(pass([cyclistReq[1]], d(-95)), "BADGE_PASSED_BEFORE_CHOSEN");
  await rejectsWith(pass([cyclistReq[1]], d(1)), "BADGE_FUTURE");
  const archerReq = await requirementsOf("scouts.archer");
  await rejectsWith(pass([cyclistReq[1], archerReq[1]], d(-20)), "BADGE_REQUIREMENT_OTHER_BADGE");
  await rejectsWith(passRequirements(unitLeaderA, { memberBadgeId: cyclistEntry, requirementIds: [cyclistReq[1]], passedOn: d(-20) }), "FORBIDDEN");

  assert.deepEqual(await pass([1, 2, 3, 4, 5, 6].map((n) => cyclistReq[n]), d(-20), { examiner: "القائد سامر" }), { count: 6 });
  await rejectsWith(pass([cyclistReq[1]], d(-20)), "BADGE_REQUIREMENT_ALREADY_PASSED");
  await assert.rejects(awardBadge(troopSecretary.actor, { memberBadgeId: cyclistEntry, earnedOn: d(-1) }), (err: Error & { code?: string }) => {
    assert.equal(err.code, "BADGE_NOT_MET");
    assert.equal(err.message, "لم تكتمل قاعدة الشارة بعد: بقي متطلبان، ومنها الإلزامي رقم 8 ورقم 9.");
    return true;
  });
  await pass([cyclistReq[7]], d(-15), { simplified: true, simplifiedNote: "مسافة أقصر لإصابته" });
  await rejectsWith(awardBadge(troopSecretary.actor, { memberBadgeId: cyclistEntry, earnedOn: d(-1) }), "BADGE_NOT_MET");
  // The database refuses it too, at commit, whoever writes.
  await sqlRejects(`UPDATE "MemberBadge" SET "earnedOn" = $2::date WHERE "id" = $1`, /RF_BADGE_NOT_MET/, cyclistEntry, d(-1));
  // A day chosen after a requirement passed is refused. Only the database checks it, at commit: the
  // refusal must reach the caller (Prisma 5 doesn't throw a failed COMMIT; inTransaction checks before it).
  await rejectsWith(updateMemberBadge(troopSecretary.actor, { memberBadgeId: cyclistEntry, chosenOn: d(-19) }), "BADGE_PASSED_DATE");

  // Correcting a requirement passed, and removing one ticked by mistake.
  const seventh = await prisma.memberBadgeRequirement.findFirstOrThrow({ where: { memberBadgeId: cyclistEntry, requirementId: cyclistReq[7] } });
  assert.equal(seventh.simplified, true);
  assert.deepEqual(await updateBadgePass(troopSecretary.actor, { passId: seventh.id, simplified: false }), { changed: ["simplified", "simplifiedNote"] });
  assert.equal((await prisma.memberBadgeRequirement.findUniqueOrThrow({ where: { id: seventh.id } })).simplifiedNote, "");
  const first = await prisma.memberBadgeRequirement.findFirstOrThrow({ where: { memberBadgeId: cyclistEntry, requirementId: cyclistReq[1] } });
  await rejectsWith(removeBadgePass(troopSecretary.actor, { id: first.id, reason: "  " }), "INVALID_INPUT");
  await removeBadgePass(troopSecretary.actor, { id: first.id, reason: "سُجّل خطأً" });
  await rejectsWith(updateBadgePass(troopSecretary.actor, { passId: first.id, examiner: "x" }), "ENTRY_REMOVED");
  await pass([cyclistReq[1]], d(-14), { examiner: "القائد سامر" });
  assert.equal(await prisma.memberBadgeRequirement.count({ where: { memberBadgeId: cyclistEntry } }), 8, "the removed row is kept");

  await pass([cyclistReq[8], cyclistReq[9]], d(-10));
  await rejectsWith(awardBadge(troopSecretary.actor, { memberBadgeId: cyclistEntry, earnedOn: d(-12) }), "BADGE_PASSED_DATE");
  await awardBadge(troopSecretary.actor, { memberBadgeId: cyclistEntry, earnedOn: d(-5) });
  const earned = await entry(cyclistEntry);
  assert.equal(day(earned.earnedOn), d(-5));
  assert.equal(earned.earnedById, troopSecretary.id);
  await rejectsWith(awardBadge(troopSecretary.actor, { memberBadgeId: cyclistEntry, earnedOn: d(-5) }), "BADGE_ALREADY_EARNED");

  // Earned: the requirements are frozen.
  await rejectsWith(pass([cyclistReq[1]], d(-3)), "BADGE_FROZEN");
  await rejectsWith(updateBadgePass(troopSecretary.actor, { passId: seventh.id, examiner: "آخر" }), "BADGE_FROZEN");
  await rejectsWith(removeBadgePass(troopSecretary.actor, { id: seventh.id, reason: "خطأ" }), "BADGE_FROZEN");
  await rejectsWith(stopBadge(troopSecretary.actor, { memberBadgeId: cyclistEntry, stoppedOn: d(-1) }), "BADGE_FROZEN");
  await sqlRejects(`UPDATE "MemberBadgeRequirement" SET "examiner" = 'آخر' WHERE "id" = $1`, /RF_BADGE_FROZEN/, seventh.id);

  // The day earned may be corrected, never before a requirement passed.
  await rejectsWith(updateMemberBadge(troopSecretary.actor, { memberBadgeId: cyclistEntry, earnedOn: d(-11) }), "BADGE_PASSED_DATE");
  assert.deepEqual(await updateMemberBadge(troopSecretary.actor, { memberBadgeId: cyclistEntry, earnedOn: d(-8) }), { changed: ["earnedOn"] });

  // The catalogue keeps the wording of a requirement a member passed (question 17).
  await sqlRejects(`UPDATE "BadgeRequirement" SET "textAr" = "textAr" || ' (معدّل)' WHERE "id" = $1`, /RF_BADGE_REQUIREMENT_IN_USE/, cyclistReq[8]);
  await sqlRejects(`UPDATE "BadgeRequirement" SET "isCompulsory" = false WHERE "id" = $1`, /RF_BADGE_REQUIREMENT_IN_USE/, cyclistReq[8]);

  const awarded = await audits("member.badge.award", a1);
  assert.equal(awarded.length, 1);
  assert.equal((await audits("member.badge.pass", a1)).length, 4);
});

test("presenting earned badges, undoing an award, and correcting the details", async () => {
  const [a2Archer] = await prisma.memberBadge.findMany({ where: { memberId: a2, badge: { key: "scouts.archer" } } });
  await rejectsWith(presentBadges(troopSecretary.actor, { memberBadgeIds: [cyclistEntry], presentedOn: d(-9) }), "BADGE_DATES_ORDER");
  await rejectsWith(presentBadges(troopSecretary.actor, { memberBadgeIds: [cyclistEntry, a2Archer.id], presentedOn: d(-2) }), "BADGE_NOT_EARNED");
  assert.equal((await entry(cyclistEntry)).presentedOn, null, "all or nothing");
  await rejectsWith(presentBadges(unitLeaderA, { memberBadgeIds: [cyclistEntry], presentedOn: d(-2) }), "FORBIDDEN");
  assert.deepEqual(await presentBadges(troopSecretary.actor, { memberBadgeIds: [cyclistEntry], presentedOn: d(-2), presentedAt: "حفل الشارات" }), { count: 1 });
  const presented = await entry(cyclistEntry);
  assert.equal(day(presented.presentedOn), d(-2));
  assert.equal(presented.presentedAt, "حفل الشارات");
  await rejectsWith(presentBadges(troopSecretary.actor, { memberBadgeIds: [cyclistEntry], presentedOn: d(-1) }), "BADGE_ALREADY_PRESENTED");

  // An award given by mistake: the presentation is cleared first, then the award undone with a reason.
  await rejectsWith(undoBadgeAward(troopSecretary.actor, { memberBadgeId: cyclistEntry, reason: "منحت قبل موعدها" }), "BADGE_PRESENTED_FIRST");
  assert.deepEqual(await updateMemberBadge(troopSecretary.actor, { memberBadgeId: cyclistEntry, presentedOn: "" }), { changed: ["presentedOn", "presentedAt"] });
  await rejectsWith(undoBadgeAward(troopSecretary.actor, { memberBadgeId: cyclistEntry, reason: " " }), "INVALID_INPUT");
  await undoBadgeAward(troopSecretary.actor, { memberBadgeId: cyclistEntry, reason: "منحت قبل موعدها" });
  const undone = await entry(cyclistEntry);
  assert.equal(undone.earnedOn, null);
  assert.equal(undone.earnedById, null);
  const [unaward] = await audits("member.badge.unaward", a1);
  assert.match(unaward.meta, /منحت قبل موعدها/);
  await rejectsWith(undoBadgeAward(troopSecretary.actor, { memberBadgeId: cyclistEntry, reason: "مرة أخرى" }), "BADGE_NOT_EARNED");
  await awardBadge(troopSecretary.actor, { memberBadgeId: cyclistEntry, earnedOn: d(-4) });

  assert.deepEqual(
    await updateMemberBadge(troopSecretary.actor, { memberBadgeId: cyclistEntry, certificateRef: "ش-12/2026", notes: "يستحق التنويه" }),
    { changed: ["certificateRef", "notes"] },
  );
  const updates = await audits("member.badge.update", a1);
  assert.match(updates[updates.length - 1].meta, /"fields":"certificateRef,notes"/);
  assert.ok(!updates.some((u) => u.meta.includes("التنويه")), "the audit log names fields, never values");
  await rejectsWith(updateMemberBadge(troopSecretary.actor, { memberBadgeId: a2Archer.id, presentedOn: d(-1) }), "BADGE_NOT_EARNED");
  await rejectsWith(updateMemberBadge(troopSecretary.actor, { memberBadgeId: a2Archer.id, earnedOn: d(-1) }), "BADGE_NOT_EARNED");
});

test("stopping, resuming, choosing again, and removing with a reason; nothing is deleted", async () => {
  const swimmer = await badgeId("scouts.swimmer");
  const { id: first } = await chooseBadge(troopSecretary.actor, { memberId: a2, badgeId: swimmer, chosenOn: d(-30) });
  await rejectsWith(chooseBadge(troopSecretary.actor, { memberId: a2, badgeId: swimmer, chosenOn: d(-20) }), "BADGE_ALREADY_CHOSEN");
  await rejectsWith(stopBadge(troopSecretary.actor, { memberBadgeId: first, stoppedOn: d(-31) }), "BADGE_DATES_ORDER");
  await stopBadge(troopSecretary.actor, { memberBadgeId: first, stoppedOn: d(-5), reason: "انتقل إلى شارة أخرى" });
  assert.equal((await entry(first)).stopReason, "انتقل إلى شارة أخرى");
  await rejectsWith(passRequirements(troopSecretary.actor, { memberBadgeId: first, requirementIds: [(await requirementsOf("scouts.swimmer"))[1]], passedOn: d(-3) }), "BADGE_STOPPED");
  await rejectsWith(awardBadge(troopSecretary.actor, { memberBadgeId: first, earnedOn: d(-1) }), "BADGE_STOPPED");
  const [a2Archer] = await prisma.memberBadge.findMany({ where: { memberId: a2, badge: { key: "scouts.archer" } } });
  await rejectsWith(resumeBadge(troopSecretary.actor, { memberBadgeId: a2Archer.id }), "BADGE_NOT_STOPPED");

  // Chosen again: the stopped one can't be resumed while the new one is open.
  const { id: again } = await chooseBadge(troopSecretary.actor, { memberId: a2, badgeId: swimmer, chosenOn: d(-3) });
  await rejectsWith(resumeBadge(troopSecretary.actor, { memberBadgeId: first }), "BADGE_ALREADY_CHOSEN");
  await rejectsWith(removeMemberBadge(troopSecretary.actor, { memberBadgeId: again, reason: "" }), "INVALID_INPUT");
  await removeMemberBadge(troopSecretary.actor, { memberBadgeId: again, reason: "أُدخلت مرّتين" });
  await resumeBadge(troopSecretary.actor, { memberBadgeId: first });
  const resumed = await entry(first);
  assert.equal(resumed.stoppedOn, null);
  assert.equal(resumed.stopReason, "");
  await rejectsWith(updateMemberBadge(troopSecretary.actor, { memberBadgeId: again, notes: "x" }), "MEMBER_BADGE_REMOVED");
  await rejectsWith(updateMemberBadge(troopSecretary.actor, { memberBadgeId: randomUUID() }), "MEMBER_BADGE_NOT_FOUND");

  // Kept, with who and why; shown to whoever gives badges, hidden from readers.
  const removed = await entry(again);
  assert.ok(removed.removedAt);
  assert.equal(removed.removedById, troopSecretary.id);
  assert.equal(removed.removeReason, "أُدخلت مرّتين");
  const read = await getMemberBadgesScreen(unitLeaderA, a2);
  assert.ok(!read.badges.some((b) => b.id === again));
  const manage = await getMemberBadgesScreen(troopSecretary.actor, a2);
  assert.equal(manage.badges.find((b) => b.id === again)?.removed?.reason, "أُدخلت مرّتين");

  await sqlRejects(`DELETE FROM "MemberBadge" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, first);
  await sqlRejects(`UPDATE "MemberBadge" SET "removedAt" = NULL, "removeReason" = NULL WHERE "id" = $1`, /RF_HISTORY_REOPEN_FORBIDDEN/, again);
  await sqlRejects(`UPDATE "MemberBadge" SET "memberId" = $2 WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, first, a3);
  await sqlRejects(`UPDATE "MemberBadge" SET "badgeId" = $2 WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, first, cyclist);
  await sqlRejects(`UPDATE "MemberBadge" SET "unitId" = $2 WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, first, org.scoutsB.id);
  await sqlRejects(`DELETE FROM "MemberBadgeRequirement" WHERE "memberBadgeId" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, cyclistEntry);
  await sqlRejects(`UPDATE "MemberBadge" SET "removedAt" = now() WHERE "id" = $1`, /MemberBadge_text/, first);
});

test("choosing: from the guide of the member's unit, for a current member with a unit, never in the future", async () => {
  const archer = await badgeId("scouts.archer");
  await rejectsWith(chooseBadge(troopSecretary.actor, { memberId: a1, badgeId: await badgeId("cubs.cyclist"), chosenOn: d(-1) }), "BADGE_NOT_UNIT_GUIDE");
  await rejectsWith(chooseBadge(troopSecretary.actor, { memberId: n1, badgeId: archer, chosenOn: d(-1) }), "BADGE_NO_UNIT");
  await rejectsWith(chooseBadge(troopSecretary.actor, { memberId: e1, badgeId: archer, chosenOn: d(-1) }), "BADGE_MEMBER_ENDED");
  await rejectsWith(enterEarlierBadge(troopSecretary.actor, { memberId: e1, badgeId: archer, earnedOn: d(-100) }), "BADGE_MEMBER_ENDED");
  await rejectsWith(chooseBadge(troopSecretary.actor, { memberId: a3, badgeId: archer, chosenOn: d(1) }), "BADGE_FUTURE");
  await rejectsWith(chooseBadge(troopSecretary.actor, { memberId: randomUUID(), badgeId: archer, chosenOn: d(-1) }), "MEMBER_NOT_FOUND");
  await rejectsWith(chooseBadge(troopSecretary.actor, { memberId: a3, badgeId: randomUUID(), chosenOn: d(-1) }), "BADGE_NOT_FOUND");

  // A unit with its own guide: its badges, not its stage's.
  await setUnitBadgeGuide(admin, { unitId: org.scoutsB.id, guideId: "badgeguide_advanced" });
  try {
    const advanced = await prisma.badge.findFirstOrThrow({ where: { guideId: "badgeguide_advanced", isActive: true }, orderBy: { order: "asc" } });
    await chooseBadge(troopSecretary.actor, { memberId: b1, badgeId: advanced.id, chosenOn: d(-1) });
    await rejectsWith(chooseBadge(troopSecretary.actor, { memberId: b1, badgeId: await badgeId("scouts.swimmer"), chosenOn: d(-1) }), "BADGE_NOT_UNIT_GUIDE");
    assert.equal((await getMemberBadgesScreen(troopSecretary.actor, b1)).options?.guide?.key, "advanced");
  } finally {
    await setUnitBadgeGuide(admin, { unitId: org.scoutsB.id, guideId: null });
  }

  // Written directly: the unit given is ignored, and earning skips no step.
  const direct = randomUUID();
  await prisma.$executeRawUnsafe(
    `INSERT INTO "MemberBadge" ("id", "memberId", "badgeId", "unitId", "chosenOn", "updatedAt") VALUES ($1, $2, $3, $4, $5::date, now())`,
    direct,
    a3,
    archer,
    org.scoutsB.id,
    d(-2),
  );
  assert.equal((await entry(direct)).unitId, org.scoutsA.id);
  await sqlRejects(
    `INSERT INTO "MemberBadge" ("id", "memberId", "badgeId", "chosenOn", "earnedOn", "updatedAt") VALUES ($1, $2, $3, $4::date, $4::date, now())`,
    /RF_BADGE_CHOOSE_FIRST/,
    randomUUID(),
    a3,
    await badgeId("scouts.fisherman"),
    d(-2),
  );
  await sqlRejects(
    `INSERT INTO "MemberBadge" ("id", "memberId", "badgeId", "updatedAt") VALUES ($1, $2, $3, now())`,
    /MemberBadge_chosen/,
    randomUUID(),
    a3,
    await badgeId("scouts.fisherman"),
  );
  await sqlRejects(
    `INSERT INTO "MemberBadge" ("id", "memberId", "badgeId", "chosenOn", "removedAt", "removeReason", "updatedAt") VALUES ($1, $2, $3, $4::date, now(), 'x', now())`,
    /RF_PROFILE_INSERTED_REMOVED/,
    randomUUID(),
    a3,
    await badgeId("scouts.fisherman"),
    d(-2),
  );
  await removeMemberBadge(troopSecretary.actor, { memberBadgeId: direct, reason: "إدخال تجريبي" });
});

test("badges earned before the system, and the medals of the scouts' guide", async () => {
  const cubsCyclist = await badgeId("cubs.cyclist");
  await rejectsWith(enterEarlierBadge(troopSecretary.actor, { memberId: a3, badgeId: cubsCyclist, earnedOn: d(1) }), "BADGE_FUTURE");
  await rejectsWith(enterEarlierBadge(troopSecretary.actor, { memberId: a3, badgeId: cubsCyclist, earnedOn: d(-500), presentedOn: d(-501) }), "BADGE_DATES_ORDER");
  await rejectsWith(enterEarlierBadge(unitLeaderA, { memberId: a3, badgeId: cubsCyclist, earnedOn: d(-500) }), "FORBIDDEN");
  // From another guide: earned as a cub.
  const { id: cub } = await enterEarlierBadge(troopSecretary.actor, { memberId: a3, badgeId: cubsCyclist, earnedOn: d(-500), presentedOn: d(-490), presentedAt: "حفل القطيع" });
  const row = await entry(cub);
  assert.equal(row.enteredLater, true);
  assert.equal(row.chosenOn, null);
  assert.equal(row.unitId, org.scoutsA.id);
  const cubReq = await requirementsOf("cubs.cyclist");
  await rejectsWith(passRequirements(troopSecretary.actor, { memberBadgeId: cub, requirementIds: [cubReq[1]], passedOn: d(-1) }), "BADGE_ENTERED_LATER");
  await rejectsWith(awardBadge(troopSecretary.actor, { memberBadgeId: cub, earnedOn: d(-1) }), "BADGE_ENTERED_LATER");
  await rejectsWith(undoBadgeAward(troopSecretary.actor, { memberBadgeId: cub, reason: "خطأ" }), "BADGE_ENTERED_LATER");
  await rejectsWith(stopBadge(troopSecretary.actor, { memberBadgeId: cub, stoppedOn: d(-1) }), "BADGE_ENTERED_LATER");
  await rejectsWith(updateMemberBadge(troopSecretary.actor, { memberBadgeId: cub, chosenOn: d(-600) }), "BADGE_ENTERED_LATER");
  await sqlRejects(`UPDATE "MemberBadge" SET "earnedOn" = NULL, "earnedById" = NULL, "presentedOn" = NULL, "presentedAt" = '' WHERE "id" = $1`, /MemberBadge_entered_later/, cub);

  // The sports group's medal: four badges of the group earned.
  const sports = "badgegroup_scouts_sports";
  for (const [key, offset] of [["scouts.swimmer", -300], ["scouts.fisherman", -250], ["scouts.horse_rider", -200]] as const) {
    await enterEarlierBadge(troopSecretary.actor, { memberId: a3, badgeId: await badgeId(key), earnedOn: d(offset) });
  }
  await rejectsWith(presentMedal(troopSecretary.actor, { memberId: a3, groupId: sports, presentedOn: d(-10) }), "MEDAL_NOT_EARNED");
  await enterEarlierBadge(troopSecretary.actor, { memberId: a3, badgeId: await badgeId("scouts.team_player"), earnedOn: d(-100) });
  await rejectsWith(presentMedal(troopSecretary.actor, { memberId: a3, groupId: sports, presentedOn: d(-150) }), "MEDAL_BEFORE_EARNED");
  await rejectsWith(presentMedal(troopSecretary.actor, { memberId: a3, groupId: sports, presentedOn: d(1) }), "BADGE_FUTURE");
  await rejectsWith(presentMedal(troopSecretary.actor, { memberId: a3, groupId: "badgegroup_cubs_culture", presentedOn: d(-10) }), "MEDAL_NONE");
  await rejectsWith(presentMedal(unitLeaderA, { memberId: a3, groupId: sports, presentedOn: d(-50) }), "FORBIDDEN");
  const { id: medal } = await presentMedal(troopSecretary.actor, { memberId: a3, groupId: sports, presentedOn: d(-50), presentedAt: "المخيّم الصيفي" });
  await rejectsWith(presentMedal(troopSecretary.actor, { memberId: a3, groupId: sports, presentedOn: d(-40) }), "MEDAL_ALREADY_PRESENTED");
  await rejectsWith(updateMedal(troopSecretary.actor, { medalId: medal, presentedOn: d(-120) }), "MEDAL_BEFORE_EARNED");
  assert.deepEqual(await updateMedal(troopSecretary.actor, { medalId: medal, presentedOn: d(-40) }), { changed: ["presentedOn"] });

  const screen = await getMemberBadgesScreen(troopSecretary.actor, a3);
  const sportsMedal = screen.medals.find((m) => m.groupId === sports);
  assert.equal(sportsMedal?.needed, 4);
  assert.equal(sportsMedal?.earnedCount, 4);
  assert.equal(day(sportsMedal?.earnedOn), d(-100));
  assert.equal(day(sportsMedal?.presentation?.presentedOn), d(-40));
  assert.equal(screen.badges.find((b) => b.id === cub)?.presentation, null, "a badge entered later is not followed up");

  await removeMedal(troopSecretary.actor, { id: medal, reason: "سُجّل للعضو الخطأ" });
  await rejectsWith(updateMedal(troopSecretary.actor, { medalId: medal, presentedAt: "x" }), "ENTRY_REMOVED");
  await presentMedal(troopSecretary.actor, { memberId: a3, groupId: sports, presentedOn: d(-30) });
  assert.equal((await getMemberBadgesScreen(troopSecretary.actor, a3)).removedMedals, 1);
  assert.equal((await getMemberBadgesScreen(unitLeaderA, a3)).removedMedals, 0);
  await sqlRejects(`DELETE FROM "MemberMedal" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, medal);
});

test("a requirement a member passed keeps its wording; withdrawn badges and requirements", async () => {
  const troopBadge = await createTroopBadge(admin, { guideId: "badgeguide_scouts", nameAr: "شارة الفوج للاختبار 8b" });
  const q1 = await addBadgeRequirement(admin, { badgeId: troopBadge.id, textAr: "يعرّف بتاريخ الفوج." });
  const q2 = await addBadgeRequirement(admin, { badgeId: troopBadge.id, textAr: "يزور مقرّ الفوج." });
  const { id } = await chooseBadge(troopSecretary.actor, { memberId: a1, badgeId: troopBadge.id, chosenOn: d(-10) });
  await passRequirements(troopSecretary.actor, { memberBadgeId: id, requirementIds: [q1.id], passedOn: d(-5) });

  await rejectsWith(updateBadgeRequirement(admin, { requirementId: q1.id, textAr: "نصّ آخر." }), "BADGE_REQUIREMENT_IN_USE");
  await rejectsWith(updateBadgeRequirement(admin, { requirementId: q1.id, isCompulsory: true }), "BADGE_REQUIREMENT_IN_USE");
  await updateBadgeRequirement(admin, { requirementId: q2.id, textAr: "يزور مقرّ الفوج القديم." });
  await updateBadgeRequirement(admin, { requirementId: q2.id, isActive: false });
  await rejectsWith(passRequirements(troopSecretary.actor, { memberBadgeId: id, requirementIds: [q2.id], passedOn: d(-4) }), "BADGE_REQUIREMENT_WITHDRAWN");
  // All its active requirements are passed: earned.
  await awardBadge(troopSecretary.actor, { memberBadgeId: id, earnedOn: d(-3) });

  await updateBadge(admin, { badgeId: troopBadge.id, isActive: false });
  await rejectsWith(chooseBadge(troopSecretary.actor, { memberId: a2, badgeId: troopBadge.id, chosenOn: d(-1) }), "BADGE_WITHDRAWN");
  const options = (await getMemberBadgesScreen(troopSecretary.actor, a2)).options!;
  assert.ok(!options.choose.flatMap((g) => g.badges).some((b) => b.id === troopBadge.id));
  // Earned before it was withdrawn: still held.
  assert.equal((await getMemberBadgesScreen(troopSecretary.actor, a1)).badges.find((b) => b.id === id)?.status, "EARNED");
});

test("the follow-up, the unit's record, who earned a badge, and the member's own badges", async () => {
  // Earned more than a month ago and not presented: late.
  const late = await createTroopBadge(admin, { guideId: "badgeguide_scouts", nameAr: "شارة المتابعة 8b" });
  const q = await addBadgeRequirement(admin, { badgeId: late.id, textAr: "يحضر ثلاثة اجتماعات." });
  const { id: lateEntry } = await chooseBadge(troopSecretary.actor, { memberId: a2, badgeId: late.id, chosenOn: d(-90) });
  await passRequirements(troopSecretary.actor, { memberBadgeId: lateEntry, requirementIds: [q.id], passedOn: d(-60) });
  await awardBadge(troopSecretary.actor, { memberBadgeId: lateEntry, earnedOn: d(-40) });

  await rejectsWith(getBadgeFollowUpScreen(troopLeader), "FORBIDDEN");
  assert.equal(await countBadgeFollowUp(troopLeader), null);
  assert.equal(await countBadgeFollowUp(editor), null);
  const follow = await getBadgeFollowUpScreen(troopSecretary.actor);
  const a2Archer = await prisma.memberBadge.findFirstOrThrow({ where: { memberId: a2, badge: { key: "scouts.archer" } } });
  assert.ok(follow.overdue.some((r) => r.id === a2Archer.id && r.reminderDays === 75 && r.member.id === a2));
  assert.ok(!follow.overdue.some((r) => r.id === cyclistEntry), "earned");
  assert.deepEqual(
    follow.awaiting.filter((r) => r.id === lateEntry || r.id === cyclistEntry).map((r) => [r.id, r.late]),
    [[lateEntry, true], [cyclistEntry, false]],
  );
  const counted = await countBadgeFollowUp(troopSecretary.actor);
  assert.ok(counted && counted.overdue >= 1 && counted.late >= 1);

  // Presented at one occasion, several members at once.
  await presentBadges(troopSecretary.actor, { memberBadgeIds: [lateEntry, cyclistEntry], presentedOn: d(0), presentedAt: "الاجتماع الأسبوعي" });
  const after = await getBadgeFollowUpScreen(troopSecretary.actor);
  assert.ok(!after.awaiting.some((r) => r.id === lateEntry || r.id === cyclistEntry));

  // The unit's personal progress record.
  const record = await getUnitBadgeRecord(unitLeaderA, org.scoutsA.id);
  assert.equal(record.guide?.key, "scouts");
  assert.equal(record.can.manage, false);
  assert.ok(!record.lines.some((l) => l.id === e1), "former members are not in the unit's record");
  const lineA1 = record.lines.find((l) => l.id === a1)!;
  assert.deepEqual(lineA1.earned.map((b) => [b.nameAr, b.presented]), [["راكب الدراجة", true], ["شارة الفوج للاختبار 8b", false]]);
  const lineA2 = record.lines.find((l) => l.id === a2)!;
  assert.deepEqual(lineA2.inProgress.map((b) => [b.nameAr, b.overdue]).sort(), [["رامي القوس والسهم", true], ["السباح", false]].sort());
  const lineA3 = record.lines.find((l) => l.id === a3)!;
  assert.equal(lineA3.earned.length, 5);
  assert.ok(lineA3.earned.every((b) => b.presented), "entered later: not followed up");
  assert.equal((await getUnitBadgeRecord(troopSecretary.actor, org.scoutsA.id)).can.manage, true);
  await rejectsWith(getUnitBadgeRecord(unitLeaderA, org.scoutsB.id), "FORBIDDEN");
  await rejectsWith(getUnitBadgeRecord(editor, org.scoutsA.id), "FORBIDDEN");
  assert.ok((await getUnitBadgeRecord(unitSecB, org.scoutsB.id)).lines.some((l) => l.id === b1));

  // Who earned a badge, among the members the reader may see.
  const holders = await getBadgeHolders(troopLeader, cyclist);
  assert.ok(holders?.earned.some((h) => h.id === a1 && day(h.earnedOn) === d(-4)));
  assert.ok(!(await getBadgeHolders(unitSecB, cyclist))?.earned.some((h) => h.id === a1));
  assert.equal(await getBadgeHolders(editor, cyclist), null);

  // The member's own badges, without notes, examiners or removed entries.
  const mine = await getMyBadges(memberAccount);
  assert.ok(mine);
  const own = mine.badges.find((b) => b.id === cyclistEntry)!;
  assert.equal(own.status, "EARNED");
  assert.deepEqual(own.rule, { needed: 7, passed: 9 });
  assert.deepEqual(own.passed.map((p) => p.number), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.ok(!("notes" in own) && !("examiner" in own.passed[0]));
  assert.ok(!JSON.stringify(mine).includes("يستحق التنويه") && !JSON.stringify(mine).includes("القائد سامر"));
  assert.equal(await getMyBadges(editor), null);
});
