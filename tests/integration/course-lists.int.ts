import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  addCourseParticipation,
  addStudyParticipation,
  createCourseType,
  createMember,
  createStudyType,
  createUser,
  getCourseListsScreen,
  getCourseTypeScreen,
  getStudyTypeScreen,
  placeInUnit,
  removeScoutingEntry,
  updateCourse,
  updateCourseType,
  updateStudyType,
  type Actor,
} from "@/modules/registry";
import { RegistryError, toRegistryError } from "@/modules/registry/errors";
import { createOrg, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// Increment 4e: the lists of courses and leadership studies, kept by the
// secretariat (records.write for the whole troop); each held year after year,
// a session per year; a course's page lists who took it, by year, filtered to
// the members the reader may see.

let org: Org;
let admin: Actor;
let mA: string; // scouts A
let mB: string; // scouts B
let mC: string; // rovers
let secretary: Actor; // troop secretary: troop-wide records.write
let registry: Actor; // registry officer: troop-wide records.write
let troopLeader: Actor; // reads the troop, no records.write
let unitLeaderA: Actor; // reads scouts A only
let unitRecordsA: Actor; // records.write for scouts A only
let assistant: Actor; // مساعد قائد 4e

async function member(name: string, unitId: string) {
  const m = await createMember(admin, { fullName: name, gender: "MALE" });
  await placeInUnit(admin, { memberId: m.id, unitId, startDate: "2026-01-10" });
  return m.id;
}

const audits = (action: string, targetId: string) => prisma.auditLog.findMany({ where: { action, targetId }, orderBy: { createdAt: "asc" } });
const lastEditor = async (memberId: string, sectionKey: string) =>
  (await prisma.sectionState.findUnique({ where: { memberId_sectionKey: { memberId, sectionKey } } }))?.lastEditedById ?? null;

before(async () => {
  org = await createOrg("p4e");
  admin = org.actor;
  mA = await member("أحمد 4e", org.scoutsA.id);
  mB = await member("بلال 4e", org.scoutsB.id);
  mC = await member("جاد 4e", org.rovers.id);
  secretary = (await userWith("ts4e", { role: "troop_secretary", org: true })).actor;
  registry = (await userWith("ro4e", { role: "registry_officer", org: true })).actor;
  troopLeader = (await userWith("tl4e", { role: "troop_leader", org: true })).actor;
  unitLeaderA = (await userWith("ul4e", { role: "unit_leader", unitId: org.scoutsA.id })).actor;
  await prisma.role.create({
    data: {
      key: "unit_records_4e",
      nameAr: "سجلّ الوحدة 4e",
      scopeTypes: ["UNIT"],
      permissions: { create: [{ permission: "members.read" }, { permission: "records.write" }] },
    },
  });
  unitRecordsA = (await userWith("ur4e", { role: "unit_records_4e", unitId: org.scoutsA.id })).actor;
});
after(async () => {
  await prisma.$disconnect();
});

test("the lists are the secretariat's: troop-level records staff add, rename and withdraw; names are unique, spaces and case ignored", async () => {
  for (const actor of [unitRecordsA, troopLeader, unitLeaderA]) {
    await rejectsWith(createCourseType(actor, { name: "دورة لا تُضاف 4e" }), "LIST_EDIT_NEEDS_TROOP_LEVEL");
  }
  const course = await createCourseType(secretary, { name: "  دورة   مساعد قائد 4e ", notes: "دورة المفوضية السنوية" });
  const row = await prisma.scoutingCourseType.findUniqueOrThrow({ where: { id: course.id } });
  assert.equal(row.name, "دورة مساعد قائد 4e");
  assert.equal(row.isActive, true);
  await rejectsWith(createCourseType(registry, { name: "دورة مساعد قائد 4E" }), "LIST_NAME_TAKEN");
  await rejectsWith(createCourseType(registry, { name: " " }), "INVALID_INPUT");

  const other = await createCourseType(registry, { name: "دورة إسعافات 4e" });
  await rejectsWith(updateCourseType(registry, { typeId: other.id, name: "دورة  مساعد قائد 4e" }), "LIST_NAME_TAKEN");
  await rejectsWith(updateCourseType(unitRecordsA, { typeId: other.id, notes: "x" }), "LIST_EDIT_NEEDS_TROOP_LEVEL");
  await rejectsWith(updateCourseType(registry, { typeId: "no-such-type", notes: "x" }), "COURSE_TYPE_NOT_FOUND");
  const changed = await updateCourseType(registry, { typeId: other.id, name: "دورة الإسعافات الأولية 4e", notes: "مع الصليب الأحمر" });
  assert.deepEqual(changed.changed.sort(), ["name", "notes"]);
  const [audit] = await audits("course_type.update", other.id);
  assert.match(audit.meta ?? "", /name,notes/);
  assert.ok(!(audit.meta ?? "").includes("الصليب"), "the audit log names fields, never values");
  assert.equal((await audits("course_type.create", course.id)).length, 1);

  // Studies: the same name may exist in two tracks; a study's track is fixed.
  const commission = await createStudyType(secretary, { name: "دراسة قائد وحدة 4e", track: "COMMISSIONATE" });
  await createStudyType(secretary, { name: "دراسة قائد وحدة 4e", track: "FEDERATION" });
  await rejectsWith(createStudyType(secretary, { name: "دراسة  قائد وحدة 4E", track: "COMMISSIONATE" }), "LIST_NAME_TAKEN");
  await updateStudyType(secretary, { typeId: commission.id, track: "FEDERATION", notes: "x" } as never);
  assert.equal((await prisma.leadershipStudyType.findUniqueOrThrow({ where: { id: commission.id } })).track, "COMMISSIONATE");

  // The database keeps the same rules.
  await sqlRejects(
    `INSERT INTO "ScoutingCourseType" ("id", "name", "updatedAt") VALUES ($1, ' دورة مساعد  قائد 4E', now())`,
    /23505.*rf_list_name_key/, // ScoutingCourseType_name_unique
    randomUUID(),
  );
  // Two of the secretariat adding the same name at once: the index decides, with the same message.
  const raced = await prisma.scoutingCourseType.create({ data: { name: "دورة مساعد قائد 4E" } }).catch((e: unknown) => e);
  const mapped = toRegistryError(raced);
  assert.ok(mapped instanceof RegistryError && mapped.code === "LIST_NAME_TAKEN", String(raced));
  const racedStudy = await prisma.leadershipStudyType.create({ data: { name: "دراسة قائد وحدة 4E", track: "FEDERATION" } }).catch((e: unknown) => e);
  assert.equal((toRegistryError(racedStudy) as RegistryError).code, "LIST_NAME_TAKEN");
  await sqlRejects(`INSERT INTO "ScoutingCourseType" ("id", "name", "updatedAt") VALUES ($1, '  ', now())`, /ScoutingCourseType_required/, randomUUID());
  await sqlRejects(`DELETE FROM "ScoutingCourseType" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, course.id);
  await sqlRejects(`DELETE FROM "LeadershipStudyType" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, commission.id);
  await sqlRejects(`UPDATE "LeadershipStudyType" SET "track" = 'FEDERATION' WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, commission.id);
  await sqlRejects(`UPDATE "ScoutingCourseType" SET "id" = 'other' WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, course.id);
});

test("a course held year after year: a session per year, and its page lists who took it, by year", async () => {
  const type = (await prisma.scoutingCourseType.findFirstOrThrow({ where: { name: "دورة مساعد قائد 4e" } })).id;
  const s2023 = await addCourseParticipation(secretary, {
    memberId: mA,
    course: { typeId: type, year: 2023, location: "صوفر", leaderName: "القائد سمير" },
    completion: "COMPLETED",
    certificateRef: "ش/23",
  });
  await addCourseParticipation(registry, { memberId: mB, courseId: s2023.courseId });
  // The same course, another year: a new session, found by its typed name too (spaces and case ignored).
  const s2025 = await addCourseParticipation(secretary, { memberId: mC, course: { newName: "دورة مساعد قائد 4E", startDate: "2025-07-01" } });
  assert.notEqual(s2025.courseId, s2023.courseId);
  assert.equal(await prisma.scoutingCourseType.count({ where: { name: { contains: "مساعد قائد 4" } } }), 1, "no second entry for the same name");
  const session2025 = await prisma.scoutingCourse.findUniqueOrThrow({ where: { id: s2025.courseId } });
  assert.deepEqual([session2025.typeId, session2025.year], [type, 2025]);
  // A unit-scoped records role picks the course from the list (adding a name is the secretariat's).
  const byUnit = await addCourseParticipation(unitRecordsA, { memberId: mA, course: { typeId: type, year: 2024 } });

  // The secretariat sees everyone, newest year first.
  const full = await getCourseTypeScreen(secretary, type);
  assert.equal(full.type.name, "دورة مساعد قائد 4e");
  assert.deepEqual(full.sessions.map((s) => s.year), [2025, 2024, 2023]);
  assert.deepEqual(full.sessions[2].participants.map((p) => p.member.fullName), ["أحمد 4e", "بلال 4e"]);
  assert.equal(full.sessions[2].participants[0].member.unit, "p4e فرقة أ");
  assert.equal(full.sessions[2].participants[0].certificateRef, "ش/23");
  assert.equal(full.participants, 3, "members, not participations: أحمد took it twice");
  assert.equal(full.can.manage, true);

  // A unit leader sees the sessions, and only their unit's participants.
  const mine = await getCourseTypeScreen(unitLeaderA, type);
  assert.deepEqual(mine.sessions.map((s) => [s.year, s.participants.map((p) => p.member.id)]), [
    [2025, []],
    [2024, [mA]],
    [2023, [mA]],
  ]);
  assert.equal(mine.participants, 1);
  assert.equal(mine.can.manage, false);
  const lists = await getCourseListsScreen(unitLeaderA);
  const entry = lists.courses.find((c) => c.id === type)!;
  assert.deepEqual([entry.sessions, entry.years, entry.participants], [3, { first: 2023, last: 2025 }, 1]);
  assert.equal(lists.can.manage, false);
  assert.ok(!JSON.stringify(mine).includes("بلال"), "no member outside the reader's scope");

  // A removed participation is not listed.
  await removeScoutingEntry(registry, { kind: "course", id: byUnit.id, reason: "مكرّر" });
  assert.deepEqual((await getCourseTypeScreen(unitLeaderA, type)).sessions.map((s) => s.participants.length), [0, 0, 1]);

  // Without members.read, no list at all.
  const plain = await createUser(admin, { username: `pl4e-${randomUUID().slice(0, 6)}`, displayName: "بلا دور" });
  await rejectsWith(getCourseListsScreen({ userId: plain.id }), "FORBIDDEN");
  await rejectsWith(getCourseTypeScreen({ userId: plain.id }, type), "FORBIDDEN");
  await rejectsWith(getCourseTypeScreen(secretary, "no-such-type"), "COURSE_TYPE_NOT_FOUND");
});

test("withdrawn from the list: no new session of it; its sessions stay, and may still take participants", async () => {
  const type = (await prisma.scoutingCourseType.findFirstOrThrow({ where: { name: "دورة الإسعافات الأولية 4e" } })).id;
  const held = await addCourseParticipation(secretary, { memberId: mA, course: { typeId: type, year: 2022 } });
  await updateCourseType(secretary, { typeId: type, isActive: false });
  await rejectsWith(addCourseParticipation(secretary, { memberId: mB, course: { typeId: type, year: 2026 } }), "OPTION_INACTIVE");
  await addCourseParticipation(secretary, { memberId: mB, courseId: held.courseId });
  // Its sessions keep it when corrected.
  await updateCourse(registry, { courseId: held.courseId, typeId: type, location: "بيروت" });
  // A typed name of a withdrawn course is refused the same way (it is that course).
  await rejectsWith(addCourseParticipation(secretary, { memberId: mC, course: { newName: "دورة الإسعافات الأولية 4E", year: 2026 } }), "OPTION_INACTIVE");
  await updateCourseType(secretary, { typeId: type, isActive: true });
});

test("renaming a course renames its sessions and reopens the scouting section of every participant; its notes don't", async () => {
  const type = (await prisma.scoutingCourseType.findFirstOrThrow({ where: { name: "دورة مساعد قائد 4e" } })).id;
  await updateCourseType(registry, { typeId: type, notes: "ملاحظة" });
  assert.equal(await lastEditor(mC, "scouting"), secretary.userId, "a note of the list is not a change of the member's record");

  await updateCourseType(registry, { typeId: type, name: "دورة مساعد القائد 4e" });
  const sessions = await prisma.scoutingCourse.findMany({ where: { typeId: type } });
  assert.ok(sessions.length === 3 && sessions.every((s) => s.name === "دورة مساعد القائد 4e"), "every session follows");
  for (const m of [mA, mB, mC]) assert.equal(await lastEditor(m, "scouting"), registry.userId);
});

test("a session corrected: another course of the list or a new name (which wins), and its year", async () => {
  const from = (await prisma.scoutingCourseType.findFirstOrThrow({ where: { name: "دورة الإسعافات الأولية 4e" } })).id;
  const to = (await prisma.scoutingCourseType.findFirstOrThrow({ where: { name: "دورة مساعد القائد 4e" } })).id;
  const p = await addCourseParticipation(secretary, { memberId: mC, course: { typeId: from, year: 2019 } });
  const changed = await updateCourse(registry, { courseId: p.courseId, typeId: to, year: 2018 });
  assert.deepEqual(changed.changed.sort(), ["typeId", "year"]);
  let s = await prisma.scoutingCourse.findUniqueOrThrow({ where: { id: p.courseId } });
  assert.deepEqual([s.typeId, s.name, s.year], [to, "دورة مساعد القائد 4e", 2018]);
  // A typed name wins over the chosen entry, and is added to the list.
  await updateCourse(registry, { courseId: p.courseId, typeId: from, newName: "دورة قادة الطلائع 4e" });
  s = await prisma.scoutingCourse.findUniqueOrThrow({ where: { id: p.courseId } });
  assert.equal(s.name, "دورة قادة الطلائع 4e");
  // A start date in another year than the session's is refused; with the year changed too, accepted.
  await rejectsWith(updateCourse(registry, { courseId: p.courseId, startDate: "2017-04-01" }), "SESSION_YEAR_MISMATCH");
  await updateCourse(registry, { courseId: p.courseId, startDate: "2017-04-01", year: 2017 });
  await rejectsWith(updateCourse(unitRecordsA, { courseId: p.courseId, year: 2016 }), "SHARED_EDIT_NEEDS_TROOP_LEVEL");

  // The database: a year agrees with its start date and stays in range; a session needs its course and year.
  await sqlRejects(`UPDATE "ScoutingCourse" SET "year" = 2016 WHERE "id" = $1`, /ScoutingCourse_year/, p.courseId);
  await sqlRejects(`UPDATE "ScoutingCourse" SET "startDate" = NULL, "year" = 1800 WHERE "id" = $1`, /ScoutingCourse_year/, p.courseId);
  await sqlRejects(
    `INSERT INTO "ScoutingCourse" ("id", "name", "updatedAt") VALUES ($1, 'دورة بلا قائمة', now())`,
    /23502/, // NOT NULL on typeId and year: a release before 4e can't add a session
    randomUUID(),
  );
});

test("studies: a session of a study of the list, by track; its page lists who took it, by year", async () => {
  const federation = (await prisma.leadershipStudyType.findFirstOrThrow({ where: { name: "دراسة قائد وحدة 4e", track: "FEDERATION" } })).id;
  const commission = (await prisma.leadershipStudyType.findFirstOrThrow({ where: { name: "دراسة قائد وحدة 4e", track: "COMMISSIONATE" } })).id;
  await addStudyParticipation(secretary, { memberId: mA, study: { typeId: federation, year: 2024, trainerQualification: "قائد وحدة (حطبتين)" } });
  await addStudyParticipation(secretary, { memberId: mB, study: { typeId: commission, year: 2024 } });
  // A typed name with its track: the entry of that track.
  const typed = await addStudyParticipation(secretary, { memberId: mC, study: { newName: "دراسة قائد وحدة 4E", newTrack: "FEDERATION", year: 2025 } });
  const session = await prisma.leadershipStudy.findUniqueOrThrow({ where: { id: typed.studyId } });
  assert.deepEqual([session.typeId, session.track, session.name], [federation, "FEDERATION", "دراسة قائد وحدة 4e"]);
  await rejectsWith(addStudyParticipation(unitRecordsA, { memberId: mA, study: { newName: "دراسة جديدة 4e", newTrack: "FEDERATION", year: 2025 } }), "LIST_EDIT_NEEDS_TROOP_LEVEL");

  const screen = await getStudyTypeScreen(secretary, federation);
  assert.equal(screen.type.track, "FEDERATION");
  assert.deepEqual(screen.sessions.map((s) => [s.year, s.participants.map((p) => p.member.id)]), [
    [2025, [mC]],
    [2024, [mA]],
  ]);
  assert.equal(screen.sessions[1].trainerQualification, "قائد وحدة (حطبتين)");
  assert.deepEqual((await getStudyTypeScreen(unitLeaderA, commission)).sessions.map((s) => s.participants.length), [0], "another unit's participant");

  // Renaming a study: its sessions follow, and so do their participants' sections.
  await updateStudyType(registry, { typeId: federation, name: "دراسة قائد الوحدة 4e" });
  assert.equal((await prisma.leadershipStudy.findUniqueOrThrow({ where: { id: typed.studyId } })).name, "دراسة قائد الوحدة 4e");
  assert.equal(await lastEditor(mC, "leadership"), registry.userId);
  // The database keeps a session's name and track those of its study.
  await prisma.$executeRawUnsafe(`UPDATE "LeadershipStudy" SET "track" = 'COMMISSIONATE', "name" = 'x' WHERE "id" = $1`, typed.studyId);
  const kept = await prisma.leadershipStudy.findUniqueOrThrow({ where: { id: typed.studyId } });
  assert.deepEqual([kept.track, kept.name], ["FEDERATION", "دراسة قائد الوحدة 4e"]);
});
