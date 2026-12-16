import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  addCourseParticipation,
  addDegreeRecord,
  addExternalPosition,
  addLeadershipMembership,
  addRankRecord,
  addScoutingTask,
  addStudyParticipation,
  addWoodBadge,
  createGroup,
  createMember,
  createUser,
  getMemberScoutingScreen,
  getMyAccount,
  joinGroup,
  placeInUnit,
  removeScoutingEntry,
  setMemberHobbies,
  setMemberLanguages,
  updateCourse,
  updateCourseParticipation,
  updateDegreeRecord,
  updateExternalPosition,
  updateLeadershipMembership,
  updateRankRecord,
  updateScoutingDetails,
  updateScoutingTask,
  updateStudy,
  updateWoodBadge,
  type Actor,
} from "@/modules/registry";
import { createOrg, day, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// Increment 4b: profile sections 6–8 (scouting, leadership, general). Class G:
// read with members.read; dates, previous troop, languages and hobbies written
// with members.write; the records with records.write, which the shipped roles
// give to the secretariat only (troop secretary, registry officer). Rows are
// reached by their own id, never deleted; courses and studies are shared.

let org: Org;
let admin: Actor; // system_admin
let mA: string; // in scouts A, group A1
let mB: string; // in scouts B
let unitLeaderA: Actor; // reads, no members.write, no records.write
let unitAdminA: Actor; // members.write (unit A); no records.write
let groupLeaderA1: Actor; // reads general data only
let registry: Actor; // registry officer: troop-wide, records.write included
let secretary: Actor; // troop secretary: troop-wide, records.write included
let troopLeader: Actor; // troop leader: everything else, but not the records
let unitRecordsA: Actor; // a custom role with records.write for unit A only
let health: Actor; // health officer: members.read, nothing to write here

async function member(name: string, unitId: string, groupId?: string) {
  const m = await createMember(admin, { fullName: name, gender: "MALE" });
  await placeInUnit(admin, { memberId: m.id, unitId, startDate: "2026-01-10" });
  if (groupId) await joinGroup(admin, { memberId: m.id, groupId, startDate: "2026-01-15" });
  return m.id;
}

type RefModel = "troop" | "rank" | "degreeType" | "woodBadgeLevel" | "leadershipBody" | "language" | "hobby" | "stageDefinition";
const ref = (model: RefModel, key: string) =>
  // @ts-expect-error -- these delegates share findUniqueOrThrow({ where: { key } })
  prisma[model].findUniqueOrThrow({ where: { key } }) as Promise<{ id: string }>;

const audits = (action: string, targetId: string) => prisma.auditLog.findMany({ where: { action, targetId }, orderBy: { createdAt: "asc" } });

before(async () => {
  org = await createOrg("p4b");
  admin = org.actor;
  const gA1 = await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة النسور" });
  mA = await member("كريم أ", org.scoutsA.id, gA1.id);
  mB = await member("وسيم ب", org.scoutsB.id);
  unitLeaderA = (await userWith("ul4b", { role: "unit_leader", unitId: org.scoutsA.id })).actor;
  unitAdminA = (await userWith("ua4b", { role: "unit_admin", unitId: org.scoutsA.id })).actor;
  groupLeaderA1 = (await userWith("gl4b", { role: "group_leader", groupId: gA1.id })).actor;
  registry = (await userWith("ro4b", { role: "registry_officer", org: true })).actor;
  secretary = (await userWith("ts4b", { role: "troop_secretary", org: true })).actor;
  troopLeader = (await userWith("tl4b", { role: "troop_leader", org: true })).actor;
  health = (await userWith("ho4b", { role: "health_officer", org: true })).actor;
  // A troop may still give records.write to a unit-scoped role of its own: it adds, never removes or edits shared rows.
  await prisma.role.create({
    data: {
      key: "unit_records_4b",
      nameAr: "سجلّ الوحدة",
      scopeTypes: ["UNIT"],
      permissions: { create: [{ permission: "members.read" }, { permission: "records.write" }] },
    },
  });
  unitRecordsA = (await userWith("ur4b", { role: "unit_records_4b", unitId: org.scoutsA.id })).actor;
});
after(async () => {
  await prisma.$disconnect();
});

test("reference lists from the form: troops, ranks, degrees, wood badges, bodies, languages, hobbies", async () => {
  const keys = async (model: Exclude<RefModel, "stageDefinition">) =>
    // @ts-expect-error -- these delegates share findMany({ orderBy, select })
    ((await prisma[model].findMany({ orderBy: { order: "asc" }, select: { key: true } })) as { key: string }[]).map((r) => r.key);
  assert.equal((await keys("troop")).length, 14);
  assert.deepEqual(
    (await prisma.troop.findMany({ where: { OR: [{ isNone: true }, { isOther: true }] }, orderBy: { order: "asc" } })).map((t) => [t.key, t.isNone, t.isOther]),
    [
      ["none", true, false],
      ["other", false, true],
    ],
  );
  // Each rank its own entry, of one stage (increment 4e); the combined ranks of 4b are kept, inactive.
  const ranks = await prisma.rank.findMany({ orderBy: { order: "asc" }, select: { key: true, labelAr: true, isActive: true, stage: { select: { key: true } } } });
  const levels = ["scout", "group_leader", "senior_patrol_leader", "assistant_moaawen", "assistant_mosaed", "unit_leader"];
  assert.deepEqual(ranks.filter((r) => !r.isActive).map((r) => r.key), levels);
  const active = ranks.filter((r) => r.isActive);
  assert.deepEqual(active.map((r) => r.key), ["cubs", "scouts", "rovers"].flatMap((stage) => levels.map((level) => `${stage}_${level}`)));
  assert.ok(active.every((r) => r.stage && r.key.startsWith(`${r.stage.key}_`)), "each rank of its own stage");
  assert.deepEqual(
    active.map((r) => r.labelAr),
    ["جرموز", "سادوس", "كا", "بالو", "باغيرا", "أكيلا", "كشاف", "عريف طليعة", "عريف أول", "معاون قائد", "مساعد قائد", "قائد", "جوال", "رائد رهط", "رائد أكبر", "معاون قائد", "مساعد قائد", "شيخ عشيرة"],
  );
  assert.equal((await keys("degreeType")).length, 9);
  assert.equal((await keys("woodBadgeLevel")).length, 6);
  assert.equal((await keys("leadershipBody")).length, 6);
  assert.deepEqual(await keys("language"), ["arabic", "english", "french"]);
  assert.equal((await keys("hobby")).length, 12);

  const rank = await ref("rank", "scout");
  await sqlRejects(`UPDATE "Rank" SET "key" = 'cub' WHERE "id" = $1`, /RF_REFERENCE_KEY_IMMUTABLE/, rank.id);
  await sqlRejects(`INSERT INTO "Hobby" ("id", "key", "labelAr") VALUES ($1, 'Bad Key', 'x')`, /Hobby_key_format/, randomUUID());
  await sqlRejects(`INSERT INTO "Troop" ("id", "key", "labelAr", "isOther", "isNone") VALUES ($1, 'both', 'x', true, true)`, /Troop_key_format/, randomUUID());
  // Labels may still be corrected.
  await prisma.rank.update({ where: { id: rank.id }, data: { labelEn: "Scout" } });
});

test("section 6 details: members.write on the member; «a troop not in the list» needs its name; audited by field name", async () => {
  const other = await ref("troop", "other");
  const none = await ref("troop", "none");
  const ours = await ref("troop", "rawda_fayhaa");

  await rejectsWith(updateScoutingDetails(unitAdminA, { memberId: mA, previousTroopId: other.id }), "PREVIOUS_TROOP_OTHER_REQUIRED");
  await updateScoutingDetails(unitAdminA, {
    memberId: mA,
    firstScoutingDate: "2015-03-01",
    associationJoinDate: "2016-09-15",
    previousTroopId: other.id,
    previousTroopOther: "فوج الإيمان",
  });
  let m = await prisma.member.findUniqueOrThrow({ where: { id: mA } });
  assert.equal(day(m.firstScoutingDate), "2015-03-01");
  assert.equal(day(m.associationJoinDate), "2016-09-15");
  assert.equal(m.previousTroopOther, "فوج الإيمان");

  // Another choice drops the name; nothing about the placement changes.
  await updateScoutingDetails(unitAdminA, { memberId: mA, previousTroopId: ours.id });
  m = await prisma.member.findUniqueOrThrow({ where: { id: mA } });
  assert.equal(m.previousTroopId, ours.id);
  assert.equal(m.previousTroopOther, null);
  assert.equal(await prisma.unitMembership.count({ where: { memberId: mA, endDate: null } }), 1);
  await updateScoutingDetails(unitAdminA, { memberId: mA, previousTroopId: none.id, previousTroopOther: "ignored" });
  assert.equal((await prisma.member.findUniqueOrThrow({ where: { id: mA } })).previousTroopOther, null);

  const entries = await audits("member.scouting.update", mA);
  assert.equal(entries.length, 3);
  assert.match(entries[0].meta ?? "", /firstScoutingDate/);
  assert.ok(!(entries[0].meta ?? "").includes("الإيمان"), "the audit log names fields, never values");

  await rejectsWith(updateScoutingDetails(unitAdminA, { memberId: mB, firstScoutingDate: "2015-01-01" }), "FORBIDDEN"); // other unit
  await rejectsWith(updateScoutingDetails(unitLeaderA, { memberId: mA, firstScoutingDate: "2015-01-01" }), "FORBIDDEN"); // reads only
  await rejectsWith(updateScoutingDetails(groupLeaderA1, { memberId: mA, firstScoutingDate: "2015-01-01" }), "FORBIDDEN");
  await rejectsWith(updateScoutingDetails(unitAdminA, { memberId: mA, previousTroopId: "no-such-troop" }), "INVALID_INPUT");
  await rejectsWith(updateScoutingDetails(unitAdminA, { memberId: mA, firstScoutingDate: "2015-02-30" }), "INVALID_INPUT");

  // An inactive troop is refused unless it is the stored answer.
  const music = await ref("troop", "music");
  await prisma.troop.update({ where: { id: none.id }, data: { isActive: false } });
  await prisma.troop.update({ where: { id: music.id }, data: { isActive: false } });
  await updateScoutingDetails(unitAdminA, { memberId: mA, previousTroopId: none.id, firstScoutingDate: "2015-03-02" });
  await rejectsWith(updateScoutingDetails(unitAdminA, { memberId: mA, previousTroopId: music.id }), "OPTION_INACTIVE");
  await prisma.troop.updateMany({ where: { id: { in: [none.id, music.id] } }, data: { isActive: true } });

  // The database: a troop name needs a troop.
  await sqlRejects(`UPDATE "Member" SET "previousTroopId" = NULL, "previousTroopOther" = 'x' WHERE "id" = $1`, /Member_previous_troop_other/, mA);
});

test("records are the secretariat's work: troop secretary and registry officer, not the unit administrator or the troop leader", async () => {
  const scout = await ref("rank", "scouts_scout");
  const scouts = await ref("stageDefinition", "scouts");
  const beginner = await ref("degreeType", "beginner");

  const rank = await addRankRecord(secretary, { memberId: mA, rankId: scout.id, stageId: scouts.id, attainedOn: "2016-05-01", certificationRef: "ق/12", notes: "ملاحظة داخلية" });
  await updateRankRecord(registry, { rankRecordId: rank.id, attainedOn: "2016-05-02", certificationRef: "ق/12-ب" });
  const [update] = await audits("member.rank.update", mA);
  assert.match(update.meta ?? "", /attainedOn/);
  assert.match(update.meta ?? "", /certificationRef/);
  assert.ok(!(update.meta ?? "").includes("2016"), "the audit log names fields, never values");

  const degree = await addDegreeRecord(secretary, { memberId: mA, degreeTypeId: beginner.id, stageId: scouts.id, awardedOn: "2015-01-01", issuingAuthority: "مفوضية الشمال" });
  assert.ok(degree.id);

  // Unit administrator, troop leader, unit leader, group leader, health officer: none of them records.
  for (const actor of [unitAdminA, troopLeader, unitLeaderA, groupLeaderA1, health]) {
    await rejectsWith(addRankRecord(actor, { memberId: mA, rankId: scout.id }), "FORBIDDEN");
    await rejectsWith(updateDegreeRecord(actor, { degreeRecordId: degree.id, issuingAuthority: "x" }), "FORBIDDEN");
  }
  await rejectsWith(addRankRecord(unitRecordsA, { memberId: mB, rankId: scout.id }), "FORBIDDEN"); // a unit-scoped records role: other unit
  await rejectsWith(addRankRecord(secretary, { memberId: mA, rankId: "no-such-rank" }), "INVALID_INPUT");
  await rejectsWith(addDegreeRecord(secretary, { memberId: mA, degreeTypeId: beginner.id, stageId: "no-such-stage" }), "INVALID_INPUT");

  // A deactivated rank stays valid where it is stored, and can't be chosen anew.
  await prisma.rank.update({ where: { id: scout.id }, data: { isActive: false } });
  await updateRankRecord(secretary, { rankRecordId: rank.id, certificationRef: "ق/13" });
  await rejectsWith(addRankRecord(secretary, { memberId: mA, rankId: scout.id }), "OPTION_INACTIVE");
  await prisma.rank.update({ where: { id: scout.id }, data: { isActive: true } });
});

test("the history of ranks: each rank is its own record and keeps its rank; the latest by date is the last rank", async () => {
  const groupLeader = await ref("rank", "scouts_group_leader");
  const senior = await ref("rank", "scouts_senior_patrol_leader");
  const later = await addRankRecord(secretary, { memberId: mA, rankId: senior.id, attainedOn: "2020-09-01" });
  const middle = await addRankRecord(registry, { memberId: mA, rankId: groupLeader.id, attainedOn: "2018-03-01" });

  const screen = await getMemberScoutingScreen(groupLeaderA1, mA);
  assert.deepEqual(screen.sections.ranks.map((r) => day(r.attainedOn)), ["2020-09-01", "2018-03-01", "2016-05-02"], "every rank kept, newest first");
  assert.equal(screen.sections.latestRankId, later.id);

  // A record never changes rank: not through the service, nor in the database.
  await updateRankRecord(secretary, { rankRecordId: middle.id, rankId: senior.id, certificationRef: "ق/20" } as never);
  assert.equal((await prisma.rankRecord.findUniqueOrThrow({ where: { id: middle.id } })).rankId, groupLeader.id);
  await sqlRejects(`UPDATE "RankRecord" SET "rankId" = $2 WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, middle.id, senior.id);

  // A wrong last rank is removed (kept, with its reason); the previous one is the last rank again.
  await removeScoutingEntry(secretary, { kind: "rank", id: later.id, reason: "تاريخ خاطئ، يُعاد إدخالها" });
  assert.equal((await getMemberScoutingScreen(groupLeaderA1, mA)).sections.latestRankId, middle.id);
  const self = await createUser(admin, { username: `rk-${randomUUID().slice(0, 6)}`, displayName: "كريم", memberId: mA });
  const own = (await getMyAccount({ userId: self.id })).record!.scouting;
  assert.equal(own.latestRankId, middle.id);
  assert.ok(!own.ranks.some((r) => r.id === later.id), "the member doesn't see the removed rank");
});

test("each rank of one stage: the record takes it; another stage is refused; a combined rank of 4b keeps its own", async () => {
  const cubs = await ref("stageDefinition", "cubs");
  const rovers = await ref("stageDefinition", "rovers");
  const scouts = await ref("stageDefinition", "scouts");
  const roverMosaed = await ref("rank", "rovers_assistant_mosaed");
  const scoutMosaed = await ref("rank", "scouts_assistant_mosaed");

  // Same name, two ranks: مساعد قائد of the scouts and of the rovers.
  assert.notEqual(roverMosaed.id, scoutMosaed.id);
  const rec = await addRankRecord(secretary, { memberId: mB, rankId: roverMosaed.id, attainedOn: "2025-02-01" });
  assert.equal((await prisma.rankRecord.findUniqueOrThrow({ where: { id: rec.id } })).stageId, rovers.id, "the stage comes from the rank");
  await rejectsWith(addRankRecord(secretary, { memberId: mB, rankId: scoutMosaed.id, stageId: cubs.id }), "RANK_STAGE_MISMATCH");
  await addRankRecord(secretary, { memberId: mB, rankId: scoutMosaed.id, stageId: scouts.id, attainedOn: "2023-02-01" });

  // An update: another stage is refused, an empty one changes nothing.
  await rejectsWith(updateRankRecord(secretary, { rankRecordId: rec.id, stageId: cubs.id }), "RANK_STAGE_MISMATCH");
  const unchanged = await updateRankRecord(secretary, { rankRecordId: rec.id, stageId: null, certificationRef: "ق/7" });
  assert.deepEqual(unchanged.changed, ["certificationRef"]);
  assert.equal((await prisma.rankRecord.findUniqueOrThrow({ where: { id: rec.id } })).stageId, rovers.id);

  // A combined rank of 4b (no stage), recorded before 4e: its record keeps a stage of its own.
  const old = await prisma.rankRecord.create({ data: { memberId: mB, rankId: "rank_scout", stageId: scouts.id } });
  await updateRankRecord(secretary, { rankRecordId: old.id, stageId: rovers.id });
  assert.equal((await prisma.rankRecord.findUniqueOrThrow({ where: { id: old.id } })).stageId, rovers.id);
  await rejectsWith(addRankRecord(secretary, { memberId: mB, rankId: "rank_scout" }), "OPTION_INACTIVE");

  // The page offers each rank with its stage.
  const screen = await getMemberScoutingScreen(secretary, mB);
  assert.ok(screen.options.ranks.filter((r) => r.isActive).every((r) => r.stageId), "every active rank has its stage");
  assert.ok(screen.options.stages.some((s) => s.id === cubs.id), "the stages of the ranks are listed");

  // The database: a record's stage is its rank's, filled in when missing; a rank's stage is fixed.
  await sqlRejects(`UPDATE "RankRecord" SET "stageId" = $2 WHERE "id" = $1`, /RF_RANK_STAGE/, rec.id, cubs.id);
  await sqlRejects(`INSERT INTO "RankRecord" ("id", "memberId", "rankId", "stageId", "updatedAt") VALUES ($1, $2, $3, $4, now())`, /RF_RANK_STAGE/, randomUUID(), mB, roverMosaed.id, cubs.id);
  const filled = randomUUID();
  await prisma.$executeRawUnsafe(`INSERT INTO "RankRecord" ("id", "memberId", "rankId", "updatedAt") VALUES ($1, $2, $3, now())`, filled, mB, scoutMosaed.id);
  assert.equal((await prisma.rankRecord.findUniqueOrThrow({ where: { id: filled } })).stageId, scouts.id);
  await sqlRejects(`UPDATE "Rank" SET "stageId" = $2 WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, roverMosaed.id, scouts.id);
  await sqlRejects(`UPDATE "Rank" SET "stageId" = $1 WHERE "id" = 'rank_scout'`, /RF_HISTORY_IDENTITY_IMMUTABLE/, scouts.id);
  await removeScoutingEntry(secretary, { kind: "rank", id: filled, reason: "أُدخلت للاختبار" });
});

test("records are reached by their own id: the member comes from the stored row", async () => {
  const first = await ref("degreeType", "first_class");
  const theirs = await addDegreeRecord(admin, { memberId: mB, degreeTypeId: first.id });
  // A records role for unit A, naming unit B's record: refused on the stored member.
  await rejectsWith(updateDegreeRecord(unitRecordsA, { degreeRecordId: theirs.id, issuingAuthority: "x" }), "FORBIDDEN");
  await rejectsWith(removeScoutingEntry(unitRecordsA, { kind: "degree", id: theirs.id, reason: "x" }), "FORBIDDEN");
  await rejectsWith(updateDegreeRecord(secretary, { degreeRecordId: "no-such-entry", issuingAuthority: "x" }), "ENTRY_NOT_FOUND");
  // A rank id given as a degree id is not found, not mixed up.
  const rank = await prisma.rankRecord.findFirstOrThrow({ where: { memberId: mA } });
  await rejectsWith(updateDegreeRecord(secretary, { degreeRecordId: rank.id, issuingAuthority: "x" }), "ENTRY_NOT_FOUND");
  await rejectsWith(removeScoutingEntry(registry, { kind: "degree", id: rank.id, reason: "x" }), "ENTRY_NOT_FOUND");
  assert.equal((await prisma.degreeRecord.findUniqueOrThrow({ where: { id: theirs.id } })).issuingAuthority, null);
});

test("removing a wrong record: troop-level records staff only, with a reason; the row is kept and frozen", async () => {
  const task = await addScoutingTask(unitRecordsA, { memberId: mA, title: "قائد مسيرة خطأ", level: "TROOP", notes: "ملاحظة داخلية" });
  await rejectsWith(removeScoutingEntry(unitRecordsA, { kind: "task", id: task.id, reason: "خطأ" }), "RECORD_REMOVAL_NEEDS_TROOP_LEVEL");
  await rejectsWith(removeScoutingEntry(unitAdminA, { kind: "task", id: task.id, reason: "خطأ" }), "FORBIDDEN");
  await rejectsWith(removeScoutingEntry(registry, { kind: "task", id: task.id, reason: " " }), "INVALID_INPUT");
  await removeScoutingEntry(registry, { kind: "task", id: task.id, reason: "أُدخلت لعضو آخر" });

  const row = await prisma.scoutingTask.findUniqueOrThrow({ where: { id: task.id } });
  assert.ok(row.removedAt);
  assert.equal(row.removeReason, "أُدخلت لعضو آخر");
  await rejectsWith(updateScoutingTask(secretary, { taskId: task.id, title: "x" }), "ENTRY_REMOVED");
  await rejectsWith(removeScoutingEntry(registry, { kind: "task", id: task.id, reason: "مرة ثانية" }), "ENTRY_REMOVED");

  // The database keeps the same rules.
  await sqlRejects(`DELETE FROM "ScoutingTask" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, task.id);
  await sqlRejects(`UPDATE "ScoutingTask" SET "removedAt" = NULL, "removedById" = NULL, "removeReason" = NULL WHERE "id" = $1`, /RF_HISTORY_REOPEN_FORBIDDEN/, task.id);
  const rank = await prisma.rankRecord.findFirstOrThrow({ where: { memberId: mA, removedAt: null } });
  await sqlRejects(`UPDATE "RankRecord" SET "memberId" = $2 WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, rank.id, mB);
  await sqlRejects(`UPDATE "RankRecord" SET "removedAt" = now() WHERE "id" = $1`, /RankRecord_removal/, rank.id);
  await sqlRejects(`DELETE FROM "RankRecord" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, rank.id);
  await sqlRejects(
    `INSERT INTO "DegreeRecord" ("id", "memberId", "degreeTypeId", "updatedAt", "removedAt", "removedById", "removeReason") VALUES ($1, $2, 'degree_training', now(), now(), 'u', 'r')`,
    /RF_PROFILE_INSERTED_REMOVED/,
    randomUUID(),
    mA,
  );

  // The registry sees the removed record with its reason.
  const screen = await getMemberScoutingScreen(registry, mA);
  const shown = screen.sections.tasks.find((t) => t.id === task.id);
  assert.equal(shown?.removed?.reason, "أُدخلت لعضو آخر");
  assert.equal(shown?.removed?.by, "ro4b");
  assert.equal(screen.can.removeEntries, true);
  assert.equal((await getMemberScoutingScreen(unitRecordsA, mA)).can.removeEntries, false);
  assert.equal((await getMemberScoutingScreen(unitAdminA, mA)).can.removeEntries, false);
});

test("courses: a session of a course of the list, with its year; shared by its participants; details edited at troop level only", async () => {
  await rejectsWith(addCourseParticipation(secretary, { memberId: mA }), "COURSE_REQUIRED");
  await rejectsWith(addCourseParticipation(secretary, { memberId: mA, course: { year: 2025 } }), "COURSE_REQUIRED");
  await rejectsWith(addCourseParticipation(secretary, { memberId: mA, courseId: "no-such-course" }), "COURSE_NOT_FOUND");
  await rejectsWith(addCourseParticipation(secretary, { memberId: mA, course: { typeId: "no-such-type", year: 2025 } }), "COURSE_TYPE_NOT_FOUND");
  await rejectsWith(addCourseParticipation(unitAdminA, { memberId: mA, course: { newName: "دورة", year: 2025 } }), "FORBIDDEN"); // the secretariat's work
  // A name new to the list: troop-level records staff only.
  await rejectsWith(addCourseParticipation(unitRecordsA, { memberId: mA, course: { newName: "دورة جديدة", year: 2025 } }), "LIST_EDIT_NEEDS_TROOP_LEVEL");
  await rejectsWith(
    addCourseParticipation(secretary, { memberId: mA, course: { newName: "دورة مقلوبة", year: 2025, startDate: "2025-05-05", endDate: "2025-05-01" } }),
    "END_BEFORE_START",
  );
  await rejectsWith(addCourseParticipation(secretary, { memberId: mA, course: { newName: "دورة معاون قائد" } }), "SESSION_YEAR_REQUIRED");
  await rejectsWith(addCourseParticipation(secretary, { memberId: mA, course: { newName: "دورة معاون قائد", year: 2024, startDate: "2025-05-01" } }), "SESSION_YEAR_MISMATCH");
  await rejectsWith(addCourseParticipation(secretary, { memberId: mA, course: { newName: "دورة معاون قائد", year: 1800 } }), "INVALID_INPUT");
  assert.equal(await prisma.scoutingCourseType.count({ where: { name: { in: ["دورة", "دورة جديدة", "دورة مقلوبة", "دورة معاون قائد"] } } }), 0, "a refused session adds nothing to the list");
  const first = await addCourseParticipation(secretary, {
    memberId: mA,
    course: { newName: "  دورة   معاون قائد ", level: "COMMISSIONATE", location: "صوفر", startDate: "2025-05-01", endDate: "2025-05-05" },
    completion: "COMPLETED",
  });
  const session = await prisma.scoutingCourse.findUniqueOrThrow({ where: { id: first.courseId }, include: { type: true } });
  assert.equal(session.year, 2025, "the year from the start date");
  assert.equal(session.type.name, "دورة معاون قائد", "the name trimmed, its spaces collapsed");
  assert.equal(session.name, session.type.name, "the session's name is its course's");
  // A troop-level officer adds another member to the same course.
  const second = await addCourseParticipation(registry, { memberId: mB, courseId: first.courseId });
  assert.equal(second.courseId, first.courseId);
  const participants = await prisma.courseParticipation.findMany({ where: { courseId: first.courseId, removedAt: null }, select: { memberId: true } });
  assert.deepEqual(new Set(participants.map((p) => p.memberId)), new Set([mA, mB]), "who took this course is one query");

  await rejectsWith(addCourseParticipation(secretary, { memberId: mA, courseId: first.courseId }), "ALREADY_IN_COURSE");
  await rejectsWith(addCourseParticipation(unitRecordsA, { memberId: mB, courseId: first.courseId }), "FORBIDDEN");
  await rejectsWith(updateCourseParticipation(unitRecordsA, { participationId: second.id, completion: "COMPLETED" }), "FORBIDDEN");
  await updateCourseParticipation(unitRecordsA, { participationId: first.id, certificateRef: "ش/45" });

  // The course itself: shared, so troop-level only.
  await rejectsWith(updateCourse(unitRecordsA, { courseId: first.courseId, location: "عاليه" }), "SHARED_EDIT_NEEDS_TROOP_LEVEL");
  await rejectsWith(updateCourse(troopLeader, { courseId: first.courseId, location: "عاليه" }), "SHARED_EDIT_NEEDS_TROOP_LEVEL");
  await rejectsWith(updateCourse(registry, { courseId: first.courseId, endDate: "2025-04-01" }), "END_BEFORE_START");
  await rejectsWith(updateCourse(registry, { courseId: first.courseId, year: 2026 }), "SESSION_YEAR_MISMATCH");
  const changed = await updateCourse(registry, { courseId: first.courseId, location: "عاليه", leaderName: "القائد سمير" });
  assert.deepEqual(changed.changed.sort(), ["leaderName", "location"]);
  assert.equal((await audits("course.update", first.courseId)).length, 1);

  // A removed participation frees its place; the course is never deleted and a participation stays on it.
  await removeScoutingEntry(registry, { kind: "course", id: first.id, reason: "مكرّر" });
  const again = await addCourseParticipation(secretary, { memberId: mA, courseId: first.courseId });
  const other = await addCourseParticipation(secretary, { memberId: mA, course: { newName: "دورة مهارات", level: "TROOP", year: 2024 } });
  await sqlRejects(`UPDATE "CourseParticipation" SET "courseId" = $2 WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, again.id, other.courseId);
  await sqlRejects(`DELETE FROM "ScoutingCourse" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, first.courseId);
  await sqlRejects(
    `INSERT INTO "CourseParticipation" ("id", "courseId", "memberId", "updatedAt") VALUES ($1, $2, $3, now())`,
    /23505.*\("courseId", "memberId"\)/, // CourseParticipation_one_per_member
    randomUUID(),
    first.courseId,
    mA,
  );
  // The session's name is its course's: the database keeps the copy.
  await prisma.$executeRawUnsafe(`UPDATE "ScoutingCourse" SET "name" = ' ' WHERE "id" = $1`, first.courseId);
  assert.equal((await prisma.scoutingCourse.findUniqueOrThrow({ where: { id: first.courseId } })).name, "دورة معاون قائد");
  await sqlRejects(`UPDATE "ScoutingCourse" SET "typeId" = 'no-such-type' WHERE "id" = $1`, /ScoutingCourse_typeId_fkey/, first.courseId);
});

test("leadership studies: kept apart from courses, tracked by level, shared like courses", async () => {
  await rejectsWith(addStudyParticipation(secretary, { memberId: mA }), "STUDY_REQUIRED");
  await rejectsWith(addStudyParticipation(secretary, { memberId: mA, study: { newName: "دراسة بلا مستوى", year: 2023 } }), "STUDY_TRACK_REQUIRED");
  const commission = await addStudyParticipation(secretary, {
    memberId: mA,
    study: { newName: "دراسة مساعد قائد", newTrack: "COMMISSIONATE", year: 2023, leaderName: "القائد فادي" },
    completion: "COMPLETED",
  });
  const federation = await addStudyParticipation(secretary, {
    memberId: mA,
    study: { newName: "دراسة شارة خشبية - قائد وحدة", newTrack: "FEDERATION", year: 2024, trainerQualification: "قائد وحدة (حطبتين)" },
  });
  await rejectsWith(addStudyParticipation(secretary, { memberId: mA, studyId: commission.studyId }), "ALREADY_IN_STUDY");
  await rejectsWith(updateStudy(unitRecordsA, { studyId: federation.studyId, location: "بيروت" }), "SHARED_EDIT_NEEDS_TROOP_LEVEL");
  await updateStudy(registry, { studyId: federation.studyId, location: "بيروت" });

  const screen = await getMemberScoutingScreen(groupLeaderA1, mA);
  const tracks = screen.sections.studies.map((s) => s.study.track).sort();
  assert.deepEqual(tracks, ["COMMISSIONATE", "FEDERATION"]);
  assert.equal(await prisma.courseParticipation.count({ where: { course: { name: "دراسة مساعد قائد" } } }), 0, "a study is never a course");
  await sqlRejects(`UPDATE "StudyParticipation" SET "studyId" = $2 WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, commission.id, federation.studyId);
  await sqlRejects(`DELETE FROM "LeadershipStudy" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, commission.studyId);
});

test("wood badges: one row per level held; the related study must be one of the member's own", async () => {
  const unitLevel = await ref("woodBadgeLevel", "unit_leader");
  const prep = await ref("woodBadgeLevel", "preparatory");
  const study = await prisma.studyParticipation.findFirstOrThrow({ where: { memberId: mA, removedAt: null, study: { track: "FEDERATION" } } });
  const theirStudy = await addStudyParticipation(admin, { memberId: mB, study: { newName: "دراسة تحضيري شارة", newTrack: "COMMISSIONATE", year: 2022 } });

  const badge = await addWoodBadge(secretary, { memberId: mA, levelId: unitLevel.id, awardedOn: "2024-08-01", studyParticipationId: study.id });
  await addWoodBadge(secretary, { memberId: mA, levelId: prep.id });
  await rejectsWith(addWoodBadge(secretary, { memberId: mA, levelId: unitLevel.id }), "WOOD_BADGE_ALREADY_HELD");
  await rejectsWith(updateWoodBadge(secretary, { woodBadgeId: badge.id, levelId: prep.id }), "WOOD_BADGE_ALREADY_HELD");
  await rejectsWith(addWoodBadge(registry, { memberId: mA, levelId: (await ref("woodBadgeLevel", "trainer")).id, studyParticipationId: theirStudy.id }), "STUDY_OF_ANOTHER_MEMBER");
  await rejectsWith(updateWoodBadge(secretary, { woodBadgeId: badge.id, studyParticipationId: theirStudy.id }), "STUDY_OF_ANOTHER_MEMBER");

  // The database: another member's study is refused, a level twice too.
  await sqlRejects(`UPDATE "WoodBadgeQualification" SET "studyParticipationId" = $2 WHERE "id" = $1`, /WoodBadgeQualification_studyParticipationId_memberId_fkey/, badge.id, theirStudy.id);
  await sqlRejects(
    `INSERT INTO "WoodBadgeQualification" ("id", "memberId", "levelId", "updatedAt") VALUES ($1, $2, $3, now())`,
    /23505.*\("memberId", "levelId"\)/, // WoodBadgeQualification_one_per_level
    randomUUID(),
    mA,
    unitLevel.id,
  );
  const shown = (await getMemberScoutingScreen(unitLeaderA, mA)).sections.woodBadges.find((w) => w.id === badge.id);
  assert.equal(shown?.studyParticipation?.study.name, "دراسة شارة خشبية - قائد وحدة");
});

test("leadership bodies and positions outside the troop: current or previous; a current one has no end date", async () => {
  const council = await ref("leadershipBody", "troop_council");
  const regional = await ref("leadershipBody", "regional_commissionate");
  const current = await addLeadershipMembership(secretary, { memberId: mA, bodyId: council.id, startDate: "2023-01-01" });
  assert.equal((await prisma.leadershipMembership.findUniqueOrThrow({ where: { id: current.id } })).isCurrent, true);
  // An old membership, recorded without its end date: explicitly previous.
  const old = await addLeadershipMembership(secretary, { memberId: mA, bodyId: regional.id, isCurrent: false, scopeName: "مفوضية الشمال" });
  let row = await prisma.leadershipMembership.findUniqueOrThrow({ where: { id: old.id } });
  assert.equal(row.isCurrent, false);
  assert.equal(row.endDate, null);
  // Ending a membership makes it previous.
  await updateLeadershipMembership(secretary, { leadershipMembershipId: current.id, endDate: "2025-12-31" });
  row = await prisma.leadershipMembership.findUniqueOrThrow({ where: { id: current.id } });
  assert.equal(row.isCurrent, false);
  assert.equal(day(row.endDate), "2025-12-31");
  await rejectsWith(updateLeadershipMembership(secretary, { leadershipMembershipId: current.id, startDate: "2026-02-01" }), "END_BEFORE_START");
  await sqlRejects(`UPDATE "LeadershipMembership" SET "isCurrent" = true WHERE "id" = $1`, /LeadershipMembership_current_open/, current.id);

  const position = await addExternalPosition(secretary, { memberId: mA, title: "أمين العلاقات العامة في مجلس المفوضية", level: "COMMISSIONATE", isCurrent: true, startDate: "2024-01-01" });
  await updateExternalPosition(registry, { externalPositionId: position.id, isCurrent: false, endDate: "2025-06-30" });
  const ext = await prisma.externalPosition.findUniqueOrThrow({ where: { id: position.id } });
  assert.equal(ext.isCurrent, false);
  await rejectsWith(addExternalPosition(secretary, { memberId: mA, title: " " }), "INVALID_INPUT");
  await rejectsWith(addExternalPosition(secretary, { memberId: mA, title: "x", level: "PLANET" as "TROOP" }), "INVALID_INPUT");
  await sqlRejects(`UPDATE "ExternalPosition" SET "isCurrent" = true WHERE "id" = $1`, /ExternalPosition_current_open/, position.id);

  // Leadership memberships are not group memberships, and add no appointment.
  assert.equal(await prisma.groupMembership.count({ where: { memberId: mA } }), 1);
  assert.equal(await prisma.officialAssignment.count({ where: { memberId: mA } }), 0);
});

test("tasks: a new row each time, never overwritten", async () => {
  await addScoutingTask(secretary, { memberId: mA, title: "أمين سر", relatedActivity: "دورة معاونين", location: "صوفر", startDate: "2025-05-05" });
  await addScoutingTask(secretary, { memberId: mA, title: "قائد مسيرة عيد الأضحى", location: "طرابلس", startDate: "1990-03-03" });
  await rejectsWith(addScoutingTask(secretary, { memberId: mA, title: "x", startDate: "2025-05-05", endDate: "2025-05-01" }), "END_BEFORE_START");
  const tasks = (await getMemberScoutingScreen(groupLeaderA1, mA)).sections.tasks.filter((t) => !t.removed);
  assert.deepEqual(tasks.map((t) => t.title), ["أمين سر", "قائد مسيرة عيد الأضحى"], "newest first");
});

test("languages and hobbies: ticked from the list or named; unticking keeps the row, marked removed", async () => {
  const arabic = await ref("language", "arabic");
  const english = await ref("language", "english");
  const swimming = await ref("hobby", "swimming");
  const camping = await ref("hobby", "camping");

  await setMemberLanguages(unitAdminA, { memberId: mA, languageIds: [arabic.id, english.id], others: ["التركية", " التركية "] });
  let rows = await prisma.memberLanguage.findMany({ where: { memberId: mA, removedAt: null } });
  assert.equal(rows.length, 3, "a name given twice is stored once");
  await setMemberLanguages(unitAdminA, { memberId: mA, languageIds: [arabic.id], others: ["التركية"] });
  rows = await prisma.memberLanguage.findMany({ where: { memberId: mA } });
  const english1 = rows.find((r) => r.languageId === english.id)!;
  assert.ok(english1.removedAt, "unticked: kept, marked removed");
  assert.equal(english1.removeReason, "أُلغي الاختيار");
  await setMemberLanguages(unitAdminA, { memberId: mA, languageIds: [arabic.id, english.id], others: ["التركية"] });
  assert.equal(await prisma.memberLanguage.count({ where: { memberId: mA, languageId: english.id } }), 2, "ticked again: a new row");
  const unchanged = await setMemberLanguages(unitAdminA, { memberId: mA, languageIds: [english.id, arabic.id], others: ["التركية"] });
  assert.deepEqual(unchanged, { added: 0, removed: 0 });

  await setMemberHobbies(unitAdminA, { memberId: mA, hobbies: [{ hobbyId: swimming.id, notes: "مسابقات" }, { hobbyId: camping.id }], others: [{ name: "الرسم" }] });
  const result = await setMemberHobbies(unitAdminA, { memberId: mA, hobbies: [{ hobbyId: swimming.id, notes: "مسابقات محلية" }], others: [{ name: "الرسم", notes: "زيتي" }] });
  assert.deepEqual(result, { added: 0, removed: 1, notes: 2 });
  const hobbies = (await getMemberScoutingScreen(groupLeaderA1, mA)).sections.hobbies;
  assert.deepEqual(hobbies.map((h) => [h.hobby?.labelAr ?? h.customName, h.notes]), [
    ["السباحة", "مسابقات محلية"],
    ["الرسم", "زيتي"],
  ]);
  const entry = (await audits("member.hobbies.update", mA)).at(-1);
  assert.ok(entry && !(entry.meta ?? "").includes("الرسم"), "the audit log names counts, not values");

  await rejectsWith(setMemberLanguages(unitLeaderA, { memberId: mA, languageIds: [], others: [] }), "FORBIDDEN");
  await rejectsWith(setMemberHobbies(unitAdminA, { memberId: mB, hobbies: [], others: [] }), "FORBIDDEN");
  await rejectsWith(setMemberHobbies(unitAdminA, { memberId: mA, hobbies: [{ hobbyId: "no-such-hobby" }], others: [] }), "INVALID_INPUT");

  // The database: listed or named (exactly one), once per member, and a row keeps what it records.
  await sqlRejects(`INSERT INTO "MemberHobby" ("id", "memberId", "hobbyId", "customName", "updatedAt") VALUES ($1, $2, $3, 'x', now())`, /MemberHobby_listed_or_named/, randomUUID(), mA, swimming.id);
  await sqlRejects(`INSERT INTO "MemberLanguage" ("id", "memberId") VALUES ($1, $2)`, /MemberLanguage_listed_or_named/, randomUUID(), mA);
  await sqlRejects(`INSERT INTO "MemberLanguage" ("id", "memberId", "customName") VALUES ($1, $2, 'التركية')`, /23505.*customName/, randomUUID(), mA); // MemberLanguage_one_named
  const arabicRow = await prisma.memberLanguage.findFirstOrThrow({ where: { memberId: mA, languageId: arabic.id, removedAt: null } });
  await sqlRejects(`UPDATE "MemberLanguage" SET "languageId" = $2 WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, arabicRow.id, english.id);
  await sqlRejects(`DELETE FROM "MemberLanguage" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, arabicRow.id);
});

test("the scouting page: general data for every reader of the member; forms by permission; placement from the record", async () => {
  const forGroupLeader = await getMemberScoutingScreen(groupLeaderA1, mA);
  assert.deepEqual(forGroupLeader.can, {
    editDetails: false,
    editRecords: false,
    removeEntries: false,
    // The courses have their own permission too (the training leader, D115).
    editCourses: false,
    removeCourses: false,
    editShared: false,
    addListNames: false,
    viewProfile: false,
    viewHealth: false,
    // Documents of records (5c): personal data, not for a reader of general data.
    viewDocuments: false,
    uploadRecordDocuments: false,
  });
  assert.deepEqual(forGroupLeader.documents, {});
  assert.equal(forGroupLeader.options.ranks.length, 0, "no options without a form");
  assert.equal(forGroupLeader.placement.unit?.stage, "الكشافة والمرشدات");
  assert.ok(forGroupLeader.sections.ranks.length > 0);

  const forUnitAdmin = await getMemberScoutingScreen(unitAdminA, mA);
  assert.equal(forUnitAdmin.can.editDetails, true);
  assert.equal(forUnitAdmin.can.editRecords, false, "the records are the secretariat's");
  assert.equal(forUnitAdmin.options.troops.length, 14);
  assert.equal(forUnitAdmin.options.courses.length, 0);
  assert.equal((await getMemberScoutingScreen(troopLeader, mA)).can.editRecords, false);

  const forSecretary = await getMemberScoutingScreen(secretary, mA);
  assert.deepEqual([forSecretary.can.editRecords, forSecretary.can.removeEntries, forSecretary.can.editShared], [true, true, true]);
  assert.ok(forSecretary.options.courses.length >= 2, "existing sessions are offered");
  assert.ok(forSecretary.options.courseTypes.length >= 2, "and the list of courses");
  assert.ok(forSecretary.options.studyTypes.some((t) => t.track === "FEDERATION"));
  assert.equal(forSecretary.can.addListNames, true);
  assert.equal((await getMemberScoutingScreen(unitRecordsA, mA)).can.addListNames, false);
  const forUnitRecords = await getMemberScoutingScreen(unitRecordsA, mA);
  assert.deepEqual([forUnitRecords.can.editRecords, forUnitRecords.can.removeEntries, forUnitRecords.can.editShared], [true, false, false]);
  assert.equal((await getMemberScoutingScreen(registry, mA)).can.editShared, true);
  assert.equal((await getMemberScoutingScreen(health, mA)).can.editRecords, false);
  await rejectsWith(getMemberScoutingScreen(unitAdminA, mB), "FORBIDDEN");
  await rejectsWith(getMemberScoutingScreen(unitAdminA, "no-such-member"), "MEMBER_NOT_FOUND");
});

test("the member's own page: scouting sections without notes or removed records", async () => {
  // The member's account was created with the rank history test.
  const user = await prisma.user.findFirstOrThrow({ where: { memberId: mA } });
  const self: Actor = { userId: user.id };
  const { record } = await getMyAccount(self);
  assert.ok(record);
  const s = record.scouting;
  assert.equal(day(s.details.firstScoutingDate), "2015-03-02");
  assert.ok(s.ranks.length > 0 && s.ranks.every((r) => r.removed === null && r.notes === ""));
  assert.ok(!s.tasks.some((t) => t.title === "قائد مسيرة خطأ"), "removed records are left out");
  assert.ok(s.courses.every((c) => c.course.notes === ""));
  const json = JSON.stringify(s);
  for (const hidden of ["ملاحظة داخلية", "أُدخلت لعضو آخر", "مكرّر", "أُلغي الاختيار"]) assert.ok(!json.includes(hidden), `the member's own page doesn't show ${hidden}`);
  await rejectsWith(getMemberScoutingScreen(self, mA), "FORBIDDEN");
});
