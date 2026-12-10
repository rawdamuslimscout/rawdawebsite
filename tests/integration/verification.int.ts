import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  addCourseParticipation,
  addEmployment,
  addEducation,
  clearFieldResponse,
  createGroup,
  createMember,
  getMembersScreen,
  getMemberVerificationScreen,
  joinGroup,
  placeInUnit,
  reviewSection,
  setFieldResponse,
  submitForReview,
  updateCourse,
  updateEducation,
  updateHealthProfile,
  updatePersonalDetails,
  updateRestrictedDetails,
  updateScoutingDetails,
  type Actor,
  type SectionKey,
} from "@/modules/registry";
import { createOrg, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// Increment 4c: completion (the form's required fields, explicit "unknown /
// not applicable" answers) and four-eyes verification per section (question
// 14): the reviewer is never the section's last editor; the file is VERIFIED
// only when every section is; an edit reopens its section.

let org: Org;
let admin: Actor; // system_admin: verifies everything but health
let mA: string; // completion and answers
let mV: string; // the whole workflow
let unitAdminA: Actor; // fills general and personal data (unit A); no verify
let unitLeaderA: Actor; // reads; no verify
let groupLeaderA1: Actor; // general data only
let registry: Actor; // verifies; reads P and R, not health
let secretary: Actor; // verifies, health included
let health: Actor; // health officer: writes health, doesn't verify

const SECTIONS: SectionKey[] = ["personal", "education", "residence", "employment", "health", "emergency", "scouting", "leadership", "general"];

async function member(name: string, groupId?: string) {
  const m = await createMember(admin, { fullName: name, gender: "MALE", dateOfBirth: "2010-04-02" });
  await placeInUnit(admin, { memberId: m.id, unitId: org.scoutsA.id, startDate: "2026-01-10" });
  if (groupId) await joinGroup(admin, { memberId: m.id, groupId, startDate: "2026-01-15" });
  return m.id;
}

const screenOf = (actor: Actor, memberId: string) => getMemberVerificationScreen(actor, memberId);
const sectionOf = async (actor: Actor, memberId: string, key: SectionKey) => (await screenOf(actor, memberId)).sections.find((s) => s.key === key);

/** A review as the page sends it: with the section's last edit the reviewer saw. */
async function review(actor: Actor, memberId: string, key: SectionKey, decision: "VERIFIED" | "CHANGES_REQUESTED" = "VERIFIED", note = "") {
  const seen = await prisma.sectionState.findUnique({ where: { memberId_sectionKey: { memberId, sectionKey: key } } });
  return reviewSection(actor, { memberId, sectionKey: key, decision, note, seenEditAt: seen?.lastEditedAt ?? null });
}

const registryStatus = async (memberId: string) => (await prisma.member.findUniqueOrThrow({ where: { id: memberId } })).registryStatus;
const lastEditor = async (memberId: string, key: SectionKey) =>
  (await prisma.sectionState.findUnique({ where: { memberId_sectionKey: { memberId, sectionKey: key } } }))?.lastEditedById ?? null;

/** Fills the required fields of section 1: personal data by the unit administrator, restricted data by the secretary. */
async function completePersonal(memberId: string) {
  await updatePersonalDetails(unitAdminA, {
    memberId,
    placeOfBirth: "طرابلس",
    maritalStatus: "SINGLE",
    personalPhoneSource: "NONE",
    email: "x@example.com",
    motherMaidenName: "هدى",
    fatherPhone: "03 111 222",
    motherPhone: "03 333 444",
  });
  const lebanese = await prisma.nationality.findUniqueOrThrow({ where: { key: "lebanese" } });
  await updateRestrictedDetails(secretary, { memberId, nationalityId: lebanese.id, civilRegistryNumber: "77", civilRegistryPlace: "الميناء" });
}

before(async () => {
  org = await createOrg("p4c");
  admin = org.actor;
  const gA1 = await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة الصقور" });
  mA = await member("رامي أ", gA1.id);
  mV = await member("جاد ف");
  unitAdminA = (await userWith("ua4c", { role: "unit_admin", unitId: org.scoutsA.id })).actor;
  unitLeaderA = (await userWith("ul4c", { role: "unit_leader", unitId: org.scoutsA.id })).actor;
  groupLeaderA1 = (await userWith("gl4c", { role: "group_leader", groupId: gA1.id })).actor;
  registry = (await userWith("ro4c", { role: "registry_officer", org: true })).actor;
  secretary = (await userWith("ts4c", { role: "troop_secretary", org: true })).actor;
  health = (await userWith("ho4c", { role: "health_officer", org: true })).actor;
});
after(async () => {
  await prisma.$disconnect();
});

test("completion: the form's required fields, each shown only to readers of its class", async () => {
  const personal = (await sectionOf(registry, mA, "personal"))!;
  assert.equal(personal.required.length, 13);
  assert.deepEqual(
    personal.required.filter((f) => f.state === "value").map((f) => f.key).sort(),
    ["member.dateOfBirth", "member.fullName", "member.gender"],
  );
  assert.equal(personal.missingCount, 10);

  // The unit administrator reads personal but not restricted data: those fields aren't even evaluated.
  const forUnitAdmin = (await sectionOf(unitAdminA, mA, "personal"))!;
  assert.equal(forUnitAdmin.partial, true);
  assert.ok(!forUnitAdmin.required.some((f) => f.key.startsWith("member.civilRegistry") || f.key === "member.nationality"));
  // A group leader reads general data only: no personal, employment or health section at all.
  assert.deepEqual((await screenOf(groupLeaderA1, mA)).sections.map((s) => s.key), ["scouting", "leadership", "general"]);
  // Health appears only to health readers.
  assert.ok(!(await screenOf(registry, mA)).sections.some((s) => s.key === "health"));
  assert.ok((await screenOf(health, mA)).sections.some((s) => s.key === "health"));

  // «لا يوجد رقم» answers the personal phone.
  await updatePersonalDetails(unitAdminA, { memberId: mA, personalPhoneSource: "NONE" });
  assert.equal((await sectionOf(registry, mA, "personal"))!.required.find((f) => f.key === "member.personalPhone")!.state, "value");

  // Employment: a current job is required only when the member works.
  assert.equal((await sectionOf(registry, mA, "employment"))!.required.length, 0);
  await updatePersonalDetails(unitAdminA, { memberId: mA, isEmployed: "YES" });
  assert.deepEqual((await sectionOf(registry, mA, "employment"))!.required.map((f) => [f.key, f.state]), [["employment.currentJob", "missing"]]);
  await addEmployment(unitAdminA, { memberId: mA, employerName: "مكتبة السلام" });
  assert.equal((await sectionOf(registry, mA, "employment"))!.missingCount, 0);
});

test("explicit answers: «unknown / not applicable» per field, with its class's write permission; a value clears them", async () => {
  await setFieldResponse(unitAdminA, { memberId: mA, fieldKey: "member.email", state: "NOT_APPLICABLE" });
  assert.equal(await lastEditor(mA, "personal"), unitAdminA.userId, "an explicit answer is an edit of its section");
  await rejectsWith(setFieldResponse(unitAdminA, { memberId: mA, fieldKey: "member.civilRegistryNumber", state: "NOT_APPLICABLE" }), "FORBIDDEN");
  await setFieldResponse(registry, { memberId: mA, fieldKey: "member.civilRegistryNumber", state: "NOT_APPLICABLE", originalValue: "N.A." });
  await rejectsWith(setFieldResponse(registry, { memberId: mA, fieldKey: "member.maritalStatus", state: "UNKNOWN" }), "RESPONSE_NOT_ALLOWED");
  await rejectsWith(setFieldResponse(registry, { memberId: mA, fieldKey: "member.dateOfBirth", state: "NOT_APPLICABLE" }), "RESPONSE_NOT_ALLOWED");
  await rejectsWith(setFieldResponse(registry, { memberId: mA, fieldKey: "member.fullName", state: "UNKNOWN" }), "RESPONSE_NOT_ALLOWED");
  await rejectsWith(setFieldResponse(registry, { memberId: mA, fieldKey: "member.dateOfBirth", state: "UNKNOWN" }), "FIELD_HAS_VALUE");
  await rejectsWith(setFieldResponse(groupLeaderA1, { memberId: mA, fieldKey: "member.email", state: "UNKNOWN" }), "FORBIDDEN");

  let personal = (await sectionOf(registry, mA, "personal"))!;
  const civil = personal.required.find((f) => f.key === "member.civilRegistryNumber")!;
  assert.equal(civil.state, "NOT_APPLICABLE");
  assert.equal(civil.originalValue, "N.A.");
  assert.equal(personal.required.find((f) => f.key === "member.email")!.state, "NOT_APPLICABLE");
  const entry = await prisma.auditLog.findFirstOrThrow({ where: { action: "member.field_response.set", targetId: mA }, orderBy: { createdAt: "desc" } });
  assert.match(entry.meta, /member\.civilRegistryNumber/);
  assert.ok(!entry.meta.includes("N.A."), "the audit log names the field, not the text");

  // Entering a value supersedes the explicit answer.
  await updatePersonalDetails(unitAdminA, { memberId: mA, email: "rami@example.com" });
  assert.equal(await prisma.memberFieldResponse.count({ where: { memberId: mA, fieldKey: "member.email" } }), 0);
  // Clearing one is also possible (and audited).
  await clearFieldResponse(registry, { memberId: mA, fieldKey: "member.civilRegistryNumber" });
  personal = (await sectionOf(registry, mA, "personal"))!;
  assert.equal(personal.required.find((f) => f.key === "member.civilRegistryNumber")!.state, "missing");
  await sqlRejects(`INSERT INTO "MemberFieldResponse" ("memberId", "fieldKey", "state") VALUES ($1, 'bad key', 'UNKNOWN')`, /MemberFieldResponse_key/, mA);
});

test("the workflow: sent for review, verified section by section by someone else, VERIFIED only when all are", async () => {
  await rejectsWith(review(registry, mV, "scouting"), "NOT_SUBMITTED");
  await rejectsWith(submitForReview(groupLeaderA1, { memberId: mV }), "FORBIDDEN");
  await submitForReview(unitAdminA, { memberId: mV });
  assert.equal(await registryStatus(mV), "PENDING_REVIEW");
  await rejectsWith(submitForReview(unitAdminA, { memberId: mV }), "ALREADY_SUBMITTED");

  // Who may review: members.verify and the section's classes.
  await rejectsWith(review(unitAdminA, mV, "scouting"), "FORBIDDEN");
  await rejectsWith(review(unitLeaderA, mV, "scouting"), "FORBIDDEN");
  await rejectsWith(review(health, mV, "health"), "FORBIDDEN");
  await rejectsWith(review(registry, mV, "health"), "FORBIDDEN");
  await rejectsWith(review(admin, mV, "health"), "FORBIDDEN"); // "all permissions" never includes health

  // A section with missing required fields isn't verified.
  await rejectsWith(review(registry, mV, "personal"), "SECTION_INCOMPLETE");
  await completePersonal(mV);
  assert.equal(await lastEditor(mV, "personal"), secretary.userId);
  // The last editor can't review it (four eyes)…
  await rejectsWith(review(secretary, mV, "personal"), "FOUR_EYES");
  // …nor slip past the rule in the database.
  const seen = await prisma.sectionState.findUniqueOrThrow({ where: { memberId_sectionKey: { memberId: mV, sectionKey: "personal" } } });
  await sqlRejects(
    `INSERT INTO "SectionReview" ("id", "memberId", "sectionKey", "decision", "reviewerId", "seenEditAt") VALUES ($1, $2, 'personal', 'VERIFIED', $3, $4)`,
    /RF_FOUR_EYES/,
    randomUUID(),
    mV,
    secretary.userId,
    seen.lastEditedAt,
  );
  // A review of a section that changed since the page was opened is refused.
  await rejectsWith(reviewSection(registry, { memberId: mV, sectionKey: "personal", decision: "VERIFIED", seenEditAt: new Date("2026-01-01") }), "REVIEW_STALE");
  await review(registry, mV, "personal");
  assert.equal((await sectionOf(registry, mV, "personal"))!.status, "VERIFIED");

  // Sent back: a note is required; the file waits for the correction.
  await addEducation(registry, { memberId: mV, institutionName: "ثانوية خطأ" });
  await rejectsWith(review(secretary, mV, "education", "CHANGES_REQUESTED", " "), "NOTE_REQUIRED");
  await review(secretary, mV, "education", "CHANGES_REQUESTED", "اسم الثانوية غير صحيح");
  assert.equal(await registryStatus(mV), "CHANGES_REQUESTED");
  const entry = await prisma.auditLog.findFirstOrThrow({ where: { action: "member.verification.status", targetId: mV }, orderBy: { createdAt: "desc" } });
  assert.match(entry.meta, /CHANGES_REQUESTED/);
  // The correction reopens the section and the file goes back to review.
  const education = await prisma.memberEducation.findFirstOrThrow({ where: { memberId: mV } });
  await updateEducation(unitAdminA, { educationId: education.id, institutionName: "ثانوية الفيحاء" });
  assert.equal((await sectionOf(registry, mV, "education"))!.status, "PENDING");
  assert.equal(await registryStatus(mV), "PENDING_REVIEW");

  // Health: only a reviewer who reads health (the troop secretary).
  await updateHealthProfile(health, { memberId: mV, bloodType: "A_POS" });
  await review(secretary, mV, "health");

  // Every other section, by someone who didn't edit it last.
  for (const key of SECTIONS.filter((k) => !["personal", "health"].includes(k))) await review(registry, mV, key);
  assert.equal(await registryStatus(mV), "VERIFIED");

  // An edit after verification reopens its section and the file.
  await updateScoutingDetails(unitAdminA, { memberId: mV, firstScoutingDate: "2016-10-01" });
  assert.equal((await sectionOf(registry, mV, "scouting"))!.status, "PENDING");
  assert.equal(await registryStatus(mV), "PENDING_REVIEW");
  await review(registry, mV, "scouting");
  assert.equal(await registryStatus(mV), "VERIFIED");

  // The history of reviews stays, newest first.
  const history = (await sectionOf(registry, mV, "education"))!.history;
  assert.deepEqual(history.map((h) => h.decision), ["VERIFIED", "CHANGES_REQUESTED"]);
  assert.equal(history[1].note, "اسم الثانوية غير صحيح");
});

test("a correction of a shared course reopens the scouting section of each participant", async () => {
  const course = await addCourseParticipation(secretary, { memberId: mV, course: { newName: "دورة مهارات 4c", level: "TROOP", year: 2025 } });
  await review(registry, mV, "scouting");
  assert.equal(await registryStatus(mV), "VERIFIED");
  await updateCourse(registry, { courseId: course.courseId, location: "طرابلس" });
  assert.equal(await lastEditor(mV, "scouting"), registry.userId);
  assert.equal(await registryStatus(mV), "PENDING_REVIEW");
  await rejectsWith(review(registry, mV, "scouting"), "FOUR_EYES");
  await review(secretary, mV, "scouting");
  assert.equal(await registryStatus(mV), "VERIFIED");
});

test("the database: reviews are append-only, VERIFIED needs every section, a new member starts as a draft", async () => {
  const one = await prisma.sectionReview.findFirstOrThrow({ where: { memberId: mV } });
  await sqlRejects(`UPDATE "SectionReview" SET "decision" = 'CHANGES_REQUESTED' WHERE "id" = $1`, /RF_APPEND_ONLY/, one.id);
  await sqlRejects(`DELETE FROM "SectionReview" WHERE "id" = $1`, /RF_APPEND_ONLY/, one.id);
  await sqlRejects(`DELETE FROM "SectionState" WHERE "memberId" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, mV);
  await sqlRejects(`UPDATE "SectionState" SET "memberId" = $2 WHERE "memberId" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, mV, mA);
  // mA was never sent for review: it can't be reviewed, nor marked verified by hand.
  await sqlRejects(
    `INSERT INTO "SectionReview" ("id", "memberId", "sectionKey", "decision", "reviewerId") VALUES ($1, $2, 'general', 'VERIFIED', $3)`,
    /RF_REVIEW_NOT_SUBMITTED/,
    randomUUID(),
    mA,
    registry.userId,
  );
  await sqlRejects(`UPDATE "Member" SET "registryStatus" = 'VERIFIED' WHERE "id" = $1`, /RF_MEMBER_NOT_VERIFIED/, mA);
  await submitForReview(unitAdminA, { memberId: mA });
  await sqlRejects(`UPDATE "Member" SET "registryStatus" = 'VERIFIED' WHERE "id" = $1`, /RF_MEMBER_NOT_VERIFIED/, mA);
  await sqlRejects(
    `INSERT INTO "SectionReview" ("id", "memberId", "sectionKey", "decision", "reviewerId") VALUES ($1, $2, 'general', 'CHANGES_REQUESTED', $3)`,
    /SectionReview_note/,
    randomUUID(),
    mA,
    registry.userId,
  );
  // A section that isn't in the configuration (increment 4d: a foreign key, no longer a fixed list).
  await sqlRejects(`INSERT INTO "SectionState" ("memberId", "sectionKey", "lastEditedAt") VALUES ($1, 'family', now())`, /SectionState_sectionKey_fkey/, mA);
  await sqlRejects(
    `INSERT INTO "Member" ("id", "memberCode", "fullName", "registryStatus", "updatedAt") VALUES ($1, 'RF-0000-0000', 'x', 'VERIFIED', now())`,
    /RF_MEMBER_MUST_START_DRAFT|Member_code_valid/,
    randomUUID(),
  );
});

test("the verification page and the member list: what each role sees and may do", async () => {
  const forUnitAdmin = await screenOf(unitAdminA, mA);
  assert.equal(forUnitAdmin.can.submit, false, "already sent");
  assert.ok(forUnitAdmin.sections.every((s) => !s.can.review), "the unit administrator fills, doesn't verify");
  const email = forUnitAdmin.sections.find((s) => s.key === "personal")!.required.find((f) => f.key === "member.email")!;
  assert.deepEqual([email.state, email.canRespond], ["value", true], "may answer it (the page offers it only while empty)");

  // The registry officer cleared an answer in mA's personal section: four eyes. The secretary may review it.
  assert.equal((await sectionOf(registry, mA, "personal"))!.can.blocked, "FOUR_EYES");
  const personal = (await sectionOf(secretary, mA, "personal"))!;
  assert.equal(personal.can.review, true);
  assert.equal(personal.can.verify, false, "required fields are missing");
  // When the reader edited a section last, the page says why it can't review it.
  await addEducation(registry, { memberId: mA, institutionName: "مدرسة" });
  const education = (await sectionOf(registry, mA, "education"))!;
  assert.equal(education.can.blocked, "FOUR_EYES");
  assert.equal(education.lastEdit?.by, "ro4c");

  const listed = await getMembersScreen(registry, { verification: "VERIFIED" });
  assert.ok(listed.rows.some((r) => r.id === mV));
  assert.ok(!listed.rows.some((r) => r.id === mA));
  assert.equal((await getMembersScreen(registry, { verification: "PENDING_REVIEW" })).rows.find((r) => r.id === mA)?.registryStatus, "PENDING_REVIEW");
});
