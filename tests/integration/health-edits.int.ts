import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import {
  applyProposal,
  approveHealthChange,
  countHealthEdits,
  createActivity,
  createGroup,
  createMember,
  getHealthEditsScreen,
  getHealthSheet,
  getMemberHealthScreen,
  getMemberVerificationScreen,
  getWorkspace,
  joinGroup,
  NO_ANSWERS,
  placeInUnit,
  proposeHealthChange,
  refuseHealthChange,
  reviewSection,
  setHealthEdits,
  submitForReview,
  transferToUnit,
  updateHealthProfile,
  withdrawHealthChange,
  type Actor,
} from "@/modules/registry";
import { beirutToday } from "@/modules/registry/activities";
import { createOrg, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// The units' secretaries' health edits (increment 12a2; 12-offices.md §4;
// D115 question 8, D117): the troop secretary's setting, proposals that
// change nothing until approved, and what is kept of them.

const today = beirutToday().toISOString().slice(0, 10);

let org: Org;
let admin: Actor; // system administrator: no health permission
let secretary: Actor; // troop secretary: writes, decides, holds the setting
let secretary2: Actor;
let secA: Actor; // scouts A's secretary: proposes
let secB: Actor;
let groupSecA: Actor; // reads the group's health data, proposes nothing
let unitLeaderA: Actor; // reads the unit's health data
let troopLeader: Actor; // no health data
let groupA: { id: string };

async function member(name: string, unitId = org.scoutsA.id) {
  const m = await createMember(admin, { fullName: name, dateOfBirth: "2011-04-04" });
  await placeInUnit(admin, { memberId: m.id, unitId, startDate: "2026-01-10" });
  return m.id;
}
const stored = (memberId: string) => prisma.memberHealthProfile.findUnique({ where: { memberId } });
const seenOf = async (memberId: string) => (await stored(memberId))?.updatedAt.toISOString() ?? "";
const request = (id: string) => prisma.healthChangeRequest.findUniqueOrThrow({ where: { id } });
const entries = (memberId: string, action: string) =>
  prisma.auditLog.findMany({ where: { action, targetId: memberId }, orderBy: { createdAt: "asc" } }).then((r) => r.map((e) => ({ by: e.adminId, meta: JSON.parse(e.meta) as Record<string, string> })));
/** A proposal from the page as it is now. */
async function propose(actor: Actor, memberId: string, answers: Omit<Parameters<typeof proposeHealthChange>[1], "memberId" | "seen" | "replaces">) {
  const waiting = await prisma.healthChangeRequest.findFirst({ where: { memberId, status: "WAITING" } });
  return proposeHealthChange(actor, { memberId, seen: await seenOf(memberId), replaces: waiting?.id ?? null, ...answers });
}
const PENICILLIN = { medicationAllergies: "YES", medicationAllergiesDetails: "البنسلين" } as const;

before(async () => {
  org = await createOrg("hedits");
  admin = org.actor;
  groupA = await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة الصقر" });
  secretary = (await userWith("he-ts", { role: "troop_secretary", org: true })).actor;
  secretary2 = (await userWith("he-ts2", { role: "troop_secretary", org: true })).actor;
  secA = (await userWith("he-sa", { role: "unit_secretary", unitId: org.scoutsA.id })).actor;
  secB = (await userWith("he-sb", { role: "unit_secretary", unitId: org.scoutsB.id })).actor;
  groupSecA = (await userWith("he-gs", { role: "group_secretary", groupId: groupA.id })).actor;
  unitLeaderA = (await userWith("he-ul", { role: "unit_leader", unitId: org.scoutsA.id })).actor;
  troopLeader = (await userWith("he-tl", { role: "troop_leader", org: true })).actor;
});
beforeEach(() => setHealthEdits(secretary, { on: true }));
after(async () => {
  await setHealthEdits(secretary, { on: false });
  await prisma.$disconnect();
});

// =================================================================== the setting

test("the setting: off as shipped, the troop secretary's alone, logged; proposing needs it on", async () => {
  const m = await member("إعداد");
  await setHealthEdits(secretary, { on: false });
  await rejectsWith(propose(secA, m, PENICILLIN), "HEALTH_EDITS_OFF");
  assert.equal((await getMemberHealthScreen(secA, m)).can.propose, false);
  assert.equal((await getWorkspace(secA)).sections.healthEdits, false, "nothing in the menu while it is off");
  assert.equal((await getWorkspace(secretary)).sections.healthEdits, true, "the troop secretary's setting is there");
  for (const other of [admin, troopLeader, unitLeaderA, secA, groupSecA]) await rejectsWith(setHealthEdits(other, { on: true }), "FORBIDDEN");
  await sqlRejects(
    `INSERT INTO "HealthChangeRequest" ("id","memberId","fields","values","proposedById") VALUES ('x1',$1,ARRAY['bloodType'],'{"bloodType":"A_POS"}',$2)`,
    /RF_HEALTH_EDITS_OFF/,
    m,
    secA.userId,
  );

  const before = await prisma.auditLog.count({ where: { action: "health.settings.update" } });
  assert.deepEqual(await setHealthEdits(secretary, { on: true }), { changed: true });
  assert.deepEqual(await setHealthEdits(secretary, { on: true }), { changed: false });
  assert.equal(await prisma.auditLog.count({ where: { action: "health.settings.update" } }), before + 1);
  const screen = await getHealthEditsScreen(secretary);
  assert.equal(screen.setting.on, true);
  assert.equal(screen.setting.changedBy, "he-ts");
  assert.equal((await getWorkspace(secA)).sections.healthEdits, true);
  for (const other of [admin, troopLeader, unitLeaderA, groupSecA]) {
    assert.equal((await getWorkspace(other)).sections.healthEdits, false);
    await rejectsWith(getHealthEditsScreen(other), "FORBIDDEN");
    assert.equal(await countHealthEdits(other), null);
  }
});

// =================================================================== proposing

test("a proposal changes nothing, holds only what it changes, and is shown as waiting to every health reader", async () => {
  const m = await member("مقترح");
  await joinGroup(admin, { memberId: m, groupId: groupA.id, startDate: "2026-01-15" });
  await updateHealthProfile(secretary, { memberId: m, bloodType: "A_POS", surgery: "NO", chronicDiseases: "YES", chronicDiseasesDetails: "ربو" });
  const before = await stored(m);
  const { id } = await propose(secA, m, { bloodType: "A_POS", surgery: "NO", chronicDiseases: "YES", chronicDiseasesDetails: "ربو", ...PENICILLIN });
  assert.deepEqual(await stored(m), before, "the member's data is as it was");
  const row = await request(id);
  assert.deepEqual([row.status, row.fields, row.values], ["WAITING", ["medicationAllergies"], { medicationAllergies: { answer: "YES", details: "البنسلين" } }]);

  for (const [reader, can] of [
    [secA, { propose: true, decide: false, withdraw: true }],
    [secretary, { propose: false, decide: true, withdraw: false }],
    [unitLeaderA, { propose: false, decide: false, withdraw: false }],
    [groupSecA, { propose: false, decide: false, withdraw: false }],
  ] as const) {
    const s = await getMemberHealthScreen(reader, m);
    assert.equal(s.health?.medicationAllergies, "NOT_PROVIDED");
    assert.equal(s.waiting?.by, "he-sa");
    assert.equal(applyProposal(s.health ?? NO_ANSWERS, s.waiting!.proposed).medicationAllergiesDetails, "البنسلين");
    assert.deepEqual({ propose: s.can.propose, decide: s.can.decide, withdraw: s.can.withdraw }, can);
  }
  // Not a word of it in the log, nor on the pages outside the health page.
  const log = await prisma.auditLog.findMany({ where: { targetId: m } });
  assert.ok(!log.some((e) => e.meta.includes("البنسلين")));
  assert.deepEqual((await entries(m, "member.health.propose")).map((e) => [e.by, e.meta.fields]), [[secA.userId, "medicationAllergies"]]);
  assert.ok(!JSON.stringify(await getHealthEditsScreen(secretary)).includes("البنسلين"));
  assert.equal((await entries(m, "member.health.update")).length, 1, "only the troop secretary's own");
});

test("who proposes: the member's unit's secretary only, on their own members", async () => {
  const m = await member("نطاق");
  for (const other of [secB, groupSecA, unitLeaderA, troopLeader, admin]) await rejectsWith(propose(other, m, PENICILLIN), "FORBIDDEN");
  // The form alone isn't enough: direct writing stays the troop secretary's.
  await rejectsWith(updateHealthProfile(secA, { memberId: m, ...PENICILLIN }), "FORBIDDEN");
  await rejectsWith(propose(secA, m, {}), "HEALTH_CHANGE_NONE");
  await rejectsWith(propose(secA, m, { surgery: "YES" }), "DETAILS_REQUIRED");
  await rejectsWith(propose(secA, m, { medicationAllergies: "MAYBE" as "YES" }), "INVALID_INPUT");
  assert.equal(await prisma.healthChangeRequest.count({ where: { memberId: m } }), 0);

  // The member moves to another unit while it waits: the old unit's secretary no longer proposes, and the troop secretary still decides.
  const { id } = await propose(secA, m, PENICILLIN);
  await transferToUnit(admin, { memberId: m, toUnitId: org.scoutsB.id, date: today });
  await rejectsWith(getMemberHealthScreen(secA, m), "FORBIDDEN");
  assert.ok(!(await getHealthEditsScreen(secA)).waiting.some((w) => w.id === id));
  assert.ok((await getHealthEditsScreen(secB)).waiting.some((w) => w.id === id));
  assert.equal((await getMemberHealthScreen(secB, m)).can.propose, true);
  await approveHealthChange(secretary, { requestId: id, seen: "" });
  assert.equal((await stored(m))?.medicationAllergiesDetails, "البنسلين");
});

test("one waits per member: a newer one takes its place, from what the page showed only", async () => {
  const m = await member("بديل");
  const first = await propose(secA, m, PENICILLIN);
  await rejectsWith(proposeHealthChange(secA, { memberId: m, seen: "", replaces: null, bloodType: "B_POS" }), "HEALTH_STALE");
  const second = await propose(secA, m, { ...PENICILLIN, bloodType: "B_POS" });
  const old = await request(first.id);
  assert.deepEqual([old.status, old.values, old.closedById], ["REPLACED", null, secA.userId]);
  assert.deepEqual((await request(second.id)).fields, ["bloodType", "medicationAllergies"]);
  // The data changed after the page was opened.
  const seen = await seenOf(m);
  await updateHealthProfile(secretary, { memberId: m, surgery: "NO" });
  await rejectsWith(proposeHealthChange(secA, { memberId: m, seen, replaces: second.id, bloodType: "O_POS" }), "HEALTH_STALE");

  // Two tabs at the same time, from the same page: one wins.
  const n = await member("متزامن");
  const results = await Promise.allSettled([1, 2, 3].map(() => proposeHealthChange(secA, { memberId: n, seen: "", replaces: null, ...PENICILLIN })));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(await prisma.healthChangeRequest.count({ where: { memberId: n } }), 1);
});

test("taking it back: by whoever sent it, while it waits; the setting turned off doesn't keep them from it", async () => {
  const m = await member("سحب");
  const { id } = await propose(secA, m, PENICILLIN);
  for (const other of [secB, secretary, unitLeaderA]) await rejectsWith(withdrawHealthChange(other, { requestId: id }), "FORBIDDEN");
  await setHealthEdits(secretary, { on: false });
  assert.deepEqual((await getMemberHealthScreen(secA, m)).can.withdraw, true);
  await withdrawHealthChange(secA, { requestId: id });
  const row = await request(id);
  assert.deepEqual([row.status, row.values, row.closedById], ["WITHDRAWN", null, secA.userId]);
  assert.ok(row.closedAt);
  await rejectsWith(withdrawHealthChange(secA, { requestId: id }), "HEALTH_CHANGE_CLOSED");
  await rejectsWith(approveHealthChange(secretary, { requestId: id, seen: "" }), "HEALTH_CHANGE_CLOSED");
  await rejectsWith(withdrawHealthChange(secA, { requestId: "nope" }), "HEALTH_CHANGE_NOT_FOUND");
  assert.equal(await stored(m), null);
});

// =================================================================== deciding

test("approving: the proposed answers replace the member's, the others stay, and the answers are kept once", async () => {
  const m = await member("موافقة");
  await updateHealthProfile(secretary, { memberId: m, bloodType: "A_POS", surgery: "NO" });
  const { id } = await propose(secA, m, { ...PENICILLIN, surgery: "YES", surgeryDetails: "الزائدة" });
  for (const other of [secA, secB, unitLeaderA, troopLeader, admin]) await rejectsWith(approveHealthChange(other, { requestId: id, seen: await seenOf(m) }), "FORBIDDEN");

  // The data moved after the approver opened the page: they look again first.
  const seen = await seenOf(m);
  await updateHealthProfile(secretary2, { memberId: m, polioVaccine: "YES" });
  await rejectsWith(approveHealthChange(secretary, { requestId: id, seen }), "HEALTH_STALE");
  assert.equal((await request(id)).status, "WAITING");

  await setHealthEdits(secretary, { on: false }); // what waits is still decided
  const { changed } = await approveHealthChange(secretary, { requestId: id, seen: await seenOf(m) });
  assert.deepEqual(changed.sort(), ["medicationAllergies", "medicationAllergiesDetails", "surgery", "surgeryDetails"]);
  const p = await stored(m);
  assert.deepEqual([p?.bloodType, p?.polioVaccine, p?.surgeryDetails, p?.medicationAllergiesDetails], ["A_POS", "YES", "الزائدة", "البنسلين"]);
  const row = await request(id);
  assert.deepEqual([row.status, row.values, row.closedById, row.fields], ["APPROVED", null, secretary.userId, ["surgery", "medicationAllergies"]]);
  const updates = await entries(m, "member.health.update");
  assert.deepEqual([updates.at(-1)?.by, updates.at(-1)?.meta.proposedBy, updates.at(-1)?.meta.request], [secretary.userId, secA.userId, id]);
  assert.equal((await entries(m, "member.health.approve")).length, 1);
  await rejectsWith(approveHealthChange(secretary, { requestId: id, seen: await seenOf(m) }), "HEALTH_CHANGE_CLOSED");
  const past = (await getMemberHealthScreen(secA, m)).past;
  assert.deepEqual(past.map((x) => [x.approved, x.by, x.closedBy]), [[true, "he-sa", "he-ts"]]);
  assert.deepEqual((await getMemberHealthScreen(unitLeaderA, m)).past, [], "the past ones are for those who propose or decide");
});

test("approved twice at once, or approved and taken back at once: one thing happens", async () => {
  const m = await member("سباق");
  const a = await propose(secA, m, PENICILLIN);
  const twice = await Promise.allSettled([secretary, secretary2, secretary].map((s) => approveHealthChange(s, { requestId: a.id, seen: "" })));
  assert.equal(twice.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await entries(m, "member.health.approve")).length, 1);

  const b = await propose(secA, m, { bloodType: "O_NEG" });
  const race = await Promise.allSettled([approveHealthChange(secretary, { requestId: b.id, seen: await seenOf(m) }), withdrawHealthChange(secA, { requestId: b.id })]);
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await stored(m))?.bloodType, (await request(b.id)).status === "APPROVED" ? "O_NEG" : null);
});

test("refusing: with a reason, read on the health page only; the author is told until they follow it up", async () => {
  const m = await member("رفض");
  const { id } = await propose(secA, m, PENICILLIN);
  await rejectsWith(refuseHealthChange(secretary, { requestId: id, reason: "  " }), "INVALID_INPUT");
  for (const other of [secA, unitLeaderA, admin]) await rejectsWith(refuseHealthChange(other, { requestId: id, reason: "x" }), "FORBIDDEN");
  const before = await countHealthEdits(secA);
  assert.ok((await countHealthEdits(secretary))!.toDecide >= 1);
  await refuseHealthChange(secretary, { requestId: id, reason: "اسم الدواء غير واضح" });
  assert.equal(await stored(m), null);
  const row = await request(id);
  assert.deepEqual([row.status, row.values, row.note], ["REFUSED", null, "اسم الدواء غير واضح"]);
  assert.ok(!(await prisma.auditLog.findMany({ where: { targetId: m } })).some((e) => e.meta.includes("الدواء")));
  assert.ok(!JSON.stringify(await getHealthEditsScreen(secA)).includes("الدواء"));
  assert.equal((await getMemberHealthScreen(secA, m)).past[0].note, "اسم الدواء غير واضح");
  assert.equal((await countHealthEdits(secA))!.refused, before!.refused + 1);
  await propose(secA, m, { medicationAllergies: "YES", medicationAllergiesDetails: "أموكسيسيلين" });
  assert.equal((await countHealthEdits(secA))!.refused, before!.refused, "followed up");
});

test("nobody decides their own proposal, whatever roles they hold; the database refuses it too", async () => {
  const both = (await userWith("he-both", { role: "unit_secretary", unitId: org.scoutsA.id }, { role: "troop_secretary", org: true })).actor;
  const m = await member("أربع عيون");
  const { id } = await propose(both, m, PENICILLIN);
  await rejectsWith(approveHealthChange(both, { requestId: id, seen: "" }), "HEALTH_CHANGE_OWN");
  await rejectsWith(refuseHealthChange(both, { requestId: id, reason: "x" }), "HEALTH_CHANGE_OWN");
  assert.equal((await getMemberHealthScreen(both, m)).can.decide, false);
  await sqlRejects(`UPDATE "HealthChangeRequest" SET "status"='APPROVED', "closedById"="proposedById" WHERE "id"=$1`, /HealthChangeRequest_four_eyes/, id);
  await sqlRejects(`UPDATE "HealthChangeRequest" SET "status"='WITHDRAWN', "closedById"=$2 WHERE "id"=$1`, /HealthChangeRequest_four_eyes/, id, secretary.userId);
});

// =================================================================== around it

test("the review of the health section: its author is who proposed, so the troop secretary may verify what they approved", async () => {
  const m = await member("تدقيق");
  const { id } = await propose(secA, m, {
    bloodType: "A_POS",
    tripleVaccine: "YES",
    polioVaccine: "YES",
    otherVaccines: "NO",
    chronicDiseases: "NO",
    medicalGlasses: "NO",
    surgery: "NO",
    regularMedication: "NO",
    ...PENICILLIN,
  });
  await submitForReview(admin, { memberId: m });
  const edited = async () => (await prisma.sectionState.findUnique({ where: { memberId_sectionKey: { memberId: m, sectionKey: "health" } } })) ?? null;
  assert.equal(await edited(), null, "a proposal is not an edit of the file");
  await approveHealthChange(secretary, { requestId: id, seen: "" });
  assert.equal((await edited())?.lastEditedById, secA.userId);
  const section = (await getMemberVerificationScreen(secretary, m)).sections.find((s) => s.key === "health");
  assert.ok(section);
  await reviewSection(secretary, { memberId: m, sectionKey: "health", decision: "VERIFIED", note: "", seenEditAt: (await edited())!.lastEditedAt });
  // A later approval reopens it; the troop secretary's own edit stays for someone else to verify.
  const again = await propose(secA, m, { bloodType: "A_NEG" });
  await approveHealthChange(secretary, { requestId: again.id, seen: await seenOf(m) });
  await updateHealthProfile(secretary, { memberId: m, bloodType: "O_NEG" });
  await rejectsWith(
    reviewSection(secretary, { memberId: m, sectionKey: "health", decision: "VERIFIED", note: "", seenEditAt: (await edited())!.lastEditedAt }),
    "FOUR_EYES",
  );
});

test("an activity's health sheet marks the questions that wait, with the current answers", async () => {
  const m = await member("ورقة");
  const other = await member("ورقة ثانية");
  await updateHealthProfile(secretary, { memberId: m, medicationAllergies: "NO" });
  await propose(secA, m, { ...PENICILLIN, otherVaccines: "YES" });
  const type = await prisma.scoutingActivityType.findFirstOrThrow({ where: { isActive: true } });
  const activity = await createActivity(secA, { title: "مخيّم", typeId: type.id, level: "UNIT", unitId: org.scoutsA.id, startDate: today });
  const { lines } = await getHealthSheet(unitLeaderA, activity.id, today);
  const line = lines.find((l) => l.memberId === m)!;
  assert.deepEqual(line.waiting, ["otherVaccines", "medicationAllergies"]);
  assert.equal(line.medicationAllergies?.text, "لا");
  assert.ok(!JSON.stringify(line).includes("البنسلين"), "the sheet marks it; the answer is on the health page");
  assert.deepEqual(lines.find((l) => l.memberId === other)!.waiting, []);
});

test("a direct change refused when the answers moved since the page was opened", async () => {
  const m = await member("مباشر");
  await updateHealthProfile(secretary, { memberId: m, seen: "", bloodType: "A_POS" });
  await rejectsWith(updateHealthProfile(secretary2, { memberId: m, seen: "", bloodType: "B_POS" }), "HEALTH_STALE");
  await updateHealthProfile(secretary2, { memberId: m, seen: await seenOf(m), bloodType: "B_POS" });
  assert.equal((await stored(m))?.bloodType, "B_POS");
});

test("the database's own rules: one waiting, the questions and answers agree, nothing changes or goes once closed", async () => {
  const m = await member("قاعدة");
  const insert = (id: string, fields: string, values: string, extra = "") =>
    `INSERT INTO "HealthChangeRequest" ("id","memberId","fields","values","proposedById"${extra ? `,"status"` : ""}) VALUES ('${id}',$1,${fields},${values},$2${extra})`;
  const bad = (sql: string, pattern: RegExp) => sqlRejects(sql, pattern, m, secA.userId);
  await bad(insert("d1", "ARRAY['bloodType']", `'{"surgery":{"answer":"NO","details":null}}'`), /RF_HEALTH_CHANGE_VALUES/);
  await bad(insert("d2", "ARRAY['bloodType']", "NULL"), /RF_HEALTH_CHANGE_VALUES/);
  await bad(insert("d3", "ARRAY['other']", `'{"other":"YES"}'`), /HealthChangeRequest_fields/);
  await bad(insert("d4", "ARRAY[]::text[]", "'{}'"), /HealthChangeRequest_fields/);
  await bad(insert("d5", "NULL", "'{}'"), /HealthChangeRequest_fields/);
  await bad(insert("d6", "ARRAY['bloodType']", `'{"bloodType":"A_POS"}'`, `,'APPROVED'`), /RF_HEALTH_CHANGE_STARTS_WAITING/);
  const { id } = await propose(secA, m, PENICILLIN);
  await bad(insert("d7", "ARRAY['bloodType']", `'{"bloodType":"A_POS"}'`), /HealthChangeRequest_one_waiting_per_member|Unique|already exists/);
  await sqlRejects(`UPDATE "HealthChangeRequest" SET "values"='{"medicationAllergies":{"answer":"NO","details":null}}' WHERE "id"=$1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, id);
  await sqlRejects(`UPDATE "HealthChangeRequest" SET "status"='REFUSED', "closedById"=$2 WHERE "id"=$1`, /HealthChangeRequest_note/, id, secretary.userId);
  // Closing erases the answers even when the statement tries to keep them.
  await prisma.$executeRaw`UPDATE "HealthChangeRequest" SET "status"='REFUSED', "note"='x', "closedById"=${secretary.userId} WHERE "id"=${id}`;
  assert.equal((await request(id)).values, null);
  await sqlRejects(`UPDATE "HealthChangeRequest" SET "note"='y' WHERE "id"=$1`, /RF_HEALTH_CHANGE_CLOSED/, id);
  await sqlRejects(`DELETE FROM "HealthChangeRequest" WHERE "id"=$1`, /RF_HISTORY_DELETE_FORBIDDEN/, id);
  await sqlRejects(`DELETE FROM "HealthSettings"`, /RF_APPEND_ONLY/);
  await sqlRejects(`INSERT INTO "HealthSettings" ("id","updatedAt") VALUES ('other', now())`, /HealthSettings_one/);
});
