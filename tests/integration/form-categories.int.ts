import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { beirutToday } from "@/lib/beirut-day";
import {
  addExternalPosition,
  addWoodBadge,
  appoint,
  createField,
  createMember,
  createSection,
  discardDraft,
  endAssignment,
  getConfigPreview,
  getDraftReview,
  getMemberExtraScreen,
  getMemberVerificationScreen,
  getMyAccount,
  getProfileConfigScreen,
  placeInUnit,
  publishDraft,
  runReport,
  setCategories,
  setCustomFieldValues,
  startDraft,
  submitForReview,
  transferToUnit,
  updateField,
  updateSection,
  type Actor,
} from "@/modules/registry";
import { LIMITABLE_CORE_SECTIONS, loadConfig } from "@/modules/registry/config";
import { loadCompletion } from "@/modules/registry/completion";
import { memberCategory, memberSectionKeys } from "@/modules/registry/member-config";
import { createOrg, position, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// Increment 13c (13-form-builder-2.md §3, D125): a section of the troop's own,
// the official sections employment, leadership and general, and a custom
// field may be limited to member categories (the stage of the member's
// current unit; leaders). Outside them a section or field is not asked of the
// member: not in the forms, not counted, nothing to review; what is stored
// stays, read only. A member who changes unit or position simply has the form
// of their new category. The database holds the same rules.

let org: Org;
let admin: Actor;
let secretary: Actor;
let sectionId: string;
let sectionKey: string;
let identityRequired: boolean;
const keys = { trip: "custom.trip13c", note: "custom.leadnote13c", secret: "custom.secret13c" };
const ROVERS = "stg_rovers";
const everyone = { P: true, R: true, H: true };

const fieldId = async (key: string) => (await prisma.fieldDefinition.findUniqueOrThrow({ where: { key } })).id;
const coreSectionId = async (key: string) => (await prisma.profileSection.findUniqueOrThrow({ where: { key } })).id;
const draftId = async () => (await prisma.profileSchemaVersion.findFirstOrThrow({ where: { status: "DRAFT" } })).id;
const publishedId = async () => (await prisma.profileSchemaVersion.findFirstOrThrow({ where: { status: "PUBLISHED" } })).id;
const stored = (memberId: string, key: string) => prisma.customFieldValue.count({ where: { memberId, field: { key } } });
const status = async (memberId: string) => (await prisma.member.findUniqueOrThrow({ where: { id: memberId } })).registryStatus;
const sqlCategory = async (memberId: string) => {
  const [row] = await prisma.$queryRawUnsafe<{ stage: string | null; leader: boolean }[]>(`SELECT rf_member_stage($1) AS stage, rf_member_is_leader($1) AS leader`, memberId);
  return { stageId: row.stage, leader: row.leader };
};
const isoDaysFromToday = (n: number) => new Date(beirutToday().getTime() + n * 86_400_000).toISOString().slice(0, 10);

/** A member placed in a unit (and appointed to a position), from 2026. */
async function member(name: string, unitId: string | null, positionKey?: string) {
  const m = await createMember(admin, { fullName: `${name} ١٣ج`, gender: "MALE", dateOfBirth: "2008-04-05" });
  if (unitId) await placeInUnit(admin, { memberId: m.id, unitId, startDate: "2026-01-10" });
  if (positionKey) await appoint(admin, { memberId: m.id, positionId: (await position(positionKey)).id, startDate: "2026-02-01" });
  return m.id;
}

/** A section's review written as the database takes it (four eyes, the last edit seen), as 13a's tests do. */
async function reviewed(memberId: string, key: string) {
  const seen = await prisma.sectionState.findUnique({ where: { memberId_sectionKey: { memberId, sectionKey: key } } });
  await prisma.sectionReview.create({ data: { memberId, sectionKey: key, decision: "VERIFIED", reviewerId: secretary.userId, seenEditAt: seen?.lastEditedAt ?? null } });
}

before(async () => {
  org = await createOrg("p13c");
  admin = org.actor;
  secretary = (await userWith("ts13c", { role: "troop_secretary", org: true })).actor;
  // Not yet in the published version of a new database: a draft adds it, required.
  identityRequired = (await loadConfig(prisma, "published"))!.fields.find((f) => f.key === "member.identityDocument")?.isRequired ?? true;
});

// The configuration is global and the test files share the database: no
// categories left anywhere, and the troop's own fields and sections disabled.
after(async () => {
  if (await loadConfig(prisma, "draft")) await discardDraft(admin);
  await startDraft(admin);
  const draft = (await loadConfig(prisma, "draft"))!;
  for (const s of draft.sections) if (s.categories.length) await setCategories(admin, { sectionId: s.id });
  for (const f of draft.fields) if (f.categories.length) await setCategories(admin, { fieldId: f.id });
  for (const f of draft.fields) if (f.source === "CUSTOM" && f.isEnabled) await updateField(admin, { fieldId: f.id, isEnabled: false, isRequired: false });
  for (const s of draft.sections) if (!s.isCore && s.isEnabled) await updateSection(admin, { sectionId: s.id, isEnabled: false });
  if (identityRequired) await updateField(admin, { fieldId: await fieldId("member.identityDocument"), isRequired: true });
  await publishDraft(admin, { notes: "13c test cleanup" });
  await prisma.$disconnect();
});

test("13c: categories only for the troop's sections, employment, leadership, general and custom fields; copied into each draft, frozen once published", async () => {
  if (await loadConfig(prisma, "draft")) await discardDraft(admin);
  await startDraft(admin);
  const section = await createSection(admin, { labelAr: "الرحلات" });
  sectionId = section.id;
  sectionKey = section.key;
  await createField(admin, { sectionId, keyName: "trip13c", dataType: "ANSWER", labelAr: "شارك في رحلة؟", isRequired: true });
  await createField(admin, { sectionId, keyName: "leadnote13c", dataType: "TEXT", labelAr: "ملاحظة القائد" });
  await createField(admin, { sectionId, keyName: "secret13c", dataType: "TEXT", labelAr: "رقم داخلي", sensitivity: "RESTRICTED" });
  // Files are 4e's: the sections' reviews below need no identity document (restored afterwards).
  await updateField(admin, { fieldId: await fieldId("member.identityDocument"), isRequired: false });

  // Not the other official sections, nor an official field: by the service and by the database.
  for (const key of ["personal", "education", "residence", "health", "emergency", "scouting"]) {
    await rejectsWith(setCategories(admin, { sectionId: await coreSectionId(key), leaders: true }), "CATEGORY_NOT_ALLOWED");
  }
  await rejectsWith(setCategories(admin, { fieldId: await fieldId("member.placeOfBirth"), leaders: true }), "CATEGORY_NOT_ALLOWED");
  await rejectsWith(setCategories(admin, { fieldId: await fieldId("leadership.woodBadges"), leaders: true }), "CATEGORY_NOT_ALLOWED");
  await rejectsWith(setCategories(admin, { sectionId, stageIds: ["stg_nowhere"] }), "CATEGORY_INVALID");
  // A restricted field's categories: roles.manage, as its access rules.
  await prisma.role.create({ data: { key: "form_editor_13c", nameAr: "محرّر الاستمارة ١٣ج", scopeTypes: ["ORGANIZATION"], permissions: { create: [{ permission: "profile-config.edit" }] } } });
  const editor = (await userWith("fe13c", { role: "form_editor_13c", org: true })).actor;
  await rejectsWith(setCategories(editor, { fieldId: await fieldId(keys.secret), leaders: true }), "SENSITIVE_CONFIG_NEEDS_ROLES_MANAGE");

  await setCategories(editor, { sectionId, stageIds: [ROVERS] });
  await setCategories(admin, { fieldId: await fieldId(keys.note), leaders: true });
  await setCategories(admin, { sectionId: await coreSectionId("leadership"), leaders: true });
  await setCategories(admin, { sectionId: await coreSectionId("employment"), leaders: true, stageIds: [ROVERS, "stg_advanced"] });
  await setCategories(admin, { sectionId: await coreSectionId("employment") }); // none again: everyone
  const draft = await draftId();
  assert.equal(await prisma.formCategory.count({ where: { schemaVersionId: draft } }), 3);

  const insert = `INSERT INTO "FormCategory" ("id", "schemaVersionId", "sectionId", "fieldId", "kind", "stageId") VALUES ($1, $2, $3, $4, $5::"FormCategoryKind", $6)`;
  const id = () => randomUUID();
  await sqlRejects(insert, /RF_CATEGORY_NOT_ALLOWED/, id(), draft, await coreSectionId("personal"), null, "LEADERS", null);
  await sqlRejects(insert, /RF_CATEGORY_NOT_ALLOWED/, id(), draft, null, await fieldId("member.placeOfBirth"), "LEADERS", null);
  await sqlRejects(insert, /23505|already exists/, id(), draft, sectionId, null, "STAGE", ROVERS); // FormCategory_once
  await sqlRejects(insert, /FormCategory_stage/, id(), draft, sectionId, null, "STAGE", null);
  await sqlRejects(insert, /FormCategory_stage/, id(), draft, sectionId, null, "LEADERS", ROVERS);
  await sqlRejects(insert, /FormCategory_one_target/, id(), draft, sectionId, await fieldId(keys.note), "LEADERS", null);

  // The database and the code agree on the official sections that may be limited.
  for (const s of await prisma.profileSection.findMany({ where: { isCore: true }, select: { key: true } })) {
    const [row] = await prisma.$queryRawUnsafe<{ ok: boolean }[]>(`SELECT rf_section_limitable($1) AS ok`, s.key);
    assert.equal(row.ok, LIMITABLE_CORE_SECTIONS.has(s.key), s.key);
  }

  // The builder and the preview name them.
  const screen = await getProfileConfigScreen(admin);
  assert.deepEqual(screen.draft!.sections.find((s) => s.key === sectionKey)!.categories, [{ kind: "STAGE", stageId: ROVERS }]);
  assert.deepEqual(screen.draft!.sections.find((s) => s.key === "leadership")!.categories, [{ kind: "LEADERS", stageId: null }]);
  assert.deepEqual(screen.limitable.sort(), ["employment", "general", "leadership"]);
  assert.ok(screen.stages.some((s) => s.id === ROVERS && s.isActive));
  const preview = await getConfigPreview(admin, "draft");
  assert.deepEqual(preview.sections.find((s) => s.key === sectionKey)!.fields.find((f) => f.key === keys.note)!.categories, [{ kind: "LEADERS", stageId: null }]);

  await publishDraft(admin, { notes: "13c categories" });
  const published = await publishedId();
  assert.equal(published, draft);
  await sqlRejects(`DELETE FROM "FormCategory" WHERE "schemaVersionId" = $1`, /RF_CONFIG_PUBLISHED_FROZEN/, published);
  await sqlRejects(insert, /RF_CONFIG_PUBLISHED_FROZEN/, id(), published, await coreSectionId("general"), null, "LEADERS", null);
  const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "config.section.categories", meta: { contains: sectionKey } }, orderBy: { createdAt: "desc" } });
  assert.ok(audit.meta.includes('"stages":1'));

  // A new draft starts with the same categories; discarding it leaves the published ones.
  await startDraft(admin);
  assert.equal(await prisma.formCategory.count({ where: { schemaVersionId: await draftId() } }), 3);
  await discardDraft(admin);
  assert.equal(await prisma.formCategory.count({ where: { schemaVersionId: published } }), 3);
});

test("13c: a member's categories: their current unit's stage, and leading today (troop or unit leadership; not the senior patrol leader, nor an office)", async () => {
  const cases: [string, string | null, string | undefined, { stageId: string | null; leader: boolean }][] = [
    ["شبل", org.cubs.id, undefined, { stageId: "stg_cubs", leader: false }],
    ["قائد عشيرة", org.rovers.id, "unit_leader", { stageId: ROVERS, leader: true }],
    ["مساعد", org.advanced.id, "assistant_mosaed", { stageId: "stg_advanced", leader: true }],
    ["نائب القائد", null, "deputy_troop_leader", { stageId: null, leader: true }],
    ["كا", org.brownies.id, "senior_patrol_leader", { stageId: "stg_cubs", leader: false }],
    ["أمين سرّ", org.scoutsA.id, "unit_secretary", { stageId: "stg_scouts", leader: false }],
    ["بلا وحدة", null, undefined, { stageId: null, leader: false }],
  ];
  for (const [name, unitId, positionKey, expected] of cases) {
    const id = await member(name, unitId, positionKey);
    assert.deepEqual(await memberCategory(prisma, id), expected, name);
    assert.deepEqual(await sqlCategory(id), expected, `${name}: the database reads the same`);
  }

  // An appointment ended, or not started yet, doesn't count; it does from its first day to the day before its end.
  const ended = await member("منتهٍ", org.scoutsB.id, "assistant_moaawen");
  const appointment = await prisma.officialAssignment.findFirstOrThrow({ where: { memberId: ended } });
  await endAssignment(admin, { assignmentId: appointment.id, date: "2026-03-01" });
  const later = await member("لاحق", org.scoutsB.id);
  await appoint(admin, { memberId: later, positionId: (await position("assistant_mosaed")).id, startDate: isoDaysFromToday(2) });
  for (const id of [ended, later]) {
    assert.deepEqual(await memberCategory(prisma, id), { stageId: "stg_scouts", leader: false });
    assert.deepEqual(await sqlCategory(id), { stageId: "stg_scouts", leader: false });
  }
});

test("13c: outside their categories a section or field isn't asked of a member; what they stored stays, read only; a new unit, a new form", async () => {
  const scout = await member("كشّاف", org.scoutsA.id);
  const rover = await member("جوّال", org.rovers.id);
  const roverLeader = await member("قائد", org.rovers.id, "assistant_mosaed");

  // The scout: the trips section isn't asked at all.
  assert.equal((await getMemberExtraScreen(admin, scout)).sections.find((s) => s.key === sectionKey), undefined);
  await rejectsWith(setCustomFieldValues(admin, { memberId: scout, sectionKey, values: { [keys.trip]: "YES" } }), "FIELD_NOT_ASKED");
  assert.ok(!(await loadCompletion(prisma, scout, everyone)).some((i) => i.key === keys.trip), "its required field isn't counted");
  assert.ok(!(await memberSectionKeys(prisma, scout)).includes(sectionKey));
  assert.ok(!(await memberSectionKeys(prisma, scout)).includes("leadership"));

  // The rover who doesn't lead: the section, without the leaders' note; a value sent for it is ignored.
  let form = (await getMemberExtraScreen(admin, rover)).sections.find((s) => s.key === sectionKey)!.form!;
  assert.deepEqual(form.fields.map((f) => f.key).sort(), [keys.secret, keys.trip].sort());
  assert.equal((await loadCompletion(prisma, rover, everyone)).find((i) => i.key === keys.trip)?.state, "missing");
  await setCustomFieldValues(admin, { memberId: rover, sectionKey, values: { [keys.trip]: "YES", [keys.note]: "لا" } });
  assert.deepEqual([await stored(rover, keys.trip), await stored(rover, keys.note)], [1, 0]);
  await rejectsWith(addWoodBadge(admin, { memberId: rover, levelId: "wb_preparatory" }), "FIELD_NOT_ASKED");
  await rejectsWith(addExternalPosition(admin, { memberId: rover, title: "مفوّض" }), "FIELD_NOT_ASKED");
  assert.deepEqual((await memberSectionKeys(prisma, rover)).filter((k) => k === sectionKey || k === "leadership"), [sectionKey]);
  const verification = await getMemberVerificationScreen(admin, rover);
  assert.ok(verification.sections.some((s) => s.key === sectionKey) && !verification.sections.some((s) => s.key === "leadership"));

  // حسابي: what the member is asked, never a field outside their categories.
  const user = await userWith("me13c", { role: "viewer", org: true });
  await prisma.user.update({ where: { id: user.actor.userId }, data: { memberId: rover } });
  const own = (await getMyAccount(user.actor)).record!.extra.flatMap((s) => s.fields.map((f) => f.key));
  assert.ok(own.includes(keys.trip) && !own.includes(keys.note));

  // The rovers' leader: everything.
  form = (await getMemberExtraScreen(admin, roverLeader)).sections.find((s) => s.key === sectionKey)!.form!;
  assert.ok(form.fields.some((f) => f.key === keys.note));
  await setCustomFieldValues(admin, { memberId: roverLeader, sectionKey, values: { [keys.trip]: "NO", [keys.note]: "يقود الرحلات" } });
  assert.deepEqual([await stored(roverLeader, keys.trip), await stored(roverLeader, keys.note)], [1, 1]);
  await addWoodBadge(admin, { memberId: roverLeader, levelId: "wb_preparatory" });
  await addExternalPosition(admin, { memberId: roverLeader, title: "مفوّض" });
  const leaderKeys = await memberSectionKeys(prisma, roverLeader);
  assert.ok(leaderKeys.includes(sectionKey) && leaderKeys.includes("leadership"));

  // Transferred to the scouts (the unit's appointment ends with it): the form of the new category; nothing written or removed.
  await transferToUnit(admin, { memberId: roverLeader, toUnitId: org.scoutsA.id, date: "2026-06-01" });
  assert.deepEqual(await memberCategory(prisma, roverLeader), { stageId: "stg_scouts", leader: false });
  const now = (await getMemberExtraScreen(admin, roverLeader)).sections.find((s) => s.key === sectionKey)!;
  assert.equal(now.asked, false);
  assert.equal(now.form, null);
  assert.deepEqual(now.fields.map((f) => [f.key, f.value, f.input, f.canEdit, f.outside]).sort(), [
    [keys.note, ["يقود الرحلات"], [], false, true],
    [keys.trip, ["NO"], [], false, true],
  ]);
  await rejectsWith(setCustomFieldValues(admin, { memberId: roverLeader, sectionKey, values: { [keys.trip]: "YES" } }), "FIELD_NOT_ASKED");
  await rejectsWith(addWoodBadge(admin, { memberId: roverLeader, levelId: "wb_unit_leader" }), "FIELD_NOT_ASKED");
  assert.deepEqual([await stored(roverLeader, keys.trip), await stored(roverLeader, keys.note)], [1, 1]);
  assert.equal(await prisma.woodBadgeQualification.count({ where: { memberId: roverLeader } }), 1);
  assert.equal(await prisma.externalPosition.count({ where: { memberId: roverLeader } }), 1);
});

test("13c: a file is verified once every section asked of its member is; the database agrees; publishing a change of categories refreshes it", async () => {
  const rover = await member("جوّال ثانٍ", org.rovers.id);
  const chief = await member("مساعد العشيرة", org.rovers.id, "assistant_moaawen");
  const scout = await member("كشّاف ثانٍ", org.scoutsB.id);
  await setCustomFieldValues(admin, { memberId: rover, sectionKey, values: { [keys.trip]: "YES" } });
  for (const id of [rover, chief, scout]) await submitForReview(admin, { memberId: id });

  const roverKeys = await memberSectionKeys(prisma, rover);
  const chiefKeys = await memberSectionKeys(prisma, chief);
  assert.ok(roverKeys.includes(sectionKey) && !roverKeys.includes("leadership"));
  assert.ok(chiefKeys.includes(sectionKey) && chiefKeys.includes("leadership"));
  for (const [id, sections] of [
    [rover, roverKeys],
    [chief, chiefKeys],
  ] as const) {
    for (const key of sections.slice(0, -1)) await reviewed(id, key);
    await sqlRejects(`UPDATE "Member" SET "registryStatus" = 'VERIFIED' WHERE "id" = $1`, /RF_MEMBER_NOT_VERIFIED/, id);
    await reviewed(id, sections.at(-1)!);
    await prisma.member.update({ where: { id }, data: { registryStatus: "VERIFIED" } });
  }

  // The open files: the scout's pending sections never name what isn't asked of them.
  const files = await runReport(admin, "files");
  const row = files.tables[0].rows.find((r) => r[0] === "كشّاف ثانٍ ١٣ج")!;
  assert.ok(row && !String(row[5]).includes("الرحلات"));
  assert.ok(!files.tables[0].rows.some((r) => r[0] === "جوّال ثانٍ ١٣ج"), "verified");

  // The leadership section asked of everyone again, the trips only of leaders.
  await startDraft(admin);
  await setCategories(admin, { sectionId: await coreSectionId("leadership") });
  await setCategories(admin, { fieldId: await fieldId(keys.trip), leaders: true });
  const impact = (await getDraftReview(admin)).impact;
  assert.ok(impact.filesBackToReview >= 1, "the rover's file: leadership now asked of them");
  assert.ok(impact.hiddenValues >= 1, "the rover's answer about trips: no longer asked of them");
  await publishDraft(admin, { notes: "13c leadership for all" });
  assert.equal(await status(rover), "PENDING_REVIEW");
  assert.equal(await status(chief), "VERIFIED");
  const trip = (await getMemberExtraScreen(admin, rover)).sections.find((s) => s.key === sectionKey)!.fields.find((f) => f.key === keys.trip)!;
  assert.deepEqual([trip.value, trip.canEdit, trip.outside], [["YES"], false, true], "kept, read only");
  await reviewed(rover, "leadership");
  await prisma.member.update({ where: { id: rover }, data: { registryStatus: "VERIFIED" } });
});
