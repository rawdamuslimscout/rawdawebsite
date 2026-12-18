import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  addOption,
  createField,
  createGroup,
  createMember,
  createSection,
  discardDraft,
  getDraftReview,
  getMemberExtraScreen,
  getMemberHealthScreen,
  getMemberScoutingScreen,
  getMemberVerificationScreen,
  joinGroup,
  placeInUnit,
  publishDraft,
  reviewSection,
  setAccessRules,
  setConditions,
  setCustomFieldValues,
  startDraft,
  submitForReview,
  updateField,
  updateOption,
  updatePersonalDetails,
  updateSection,
  type Actor,
} from "@/modules/registry";
import { loadConfig } from "@/modules/registry/config";
import { createOrg, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// Increment 4d: the configurable profile. Version 1 carries increment 4c's
// rules; changes go to a draft, are validated, show their impact and are
// published; published versions are frozen; custom fields are stored typed,
// with their sensitivity's permissions, access rules that only narrow, and
// conditions the server evaluates again. The database keeps every protection.

let org: Org;
let admin: Actor; // system administrator: profile-config.*, roles.manage
let editor: Actor; // profile-config.edit only
let mA: string;
let unitAdminA: Actor;
let groupLeaderA1: Actor;
let registry: Actor;
let secretary: Actor;
let health: Actor;

const fieldId = async (key: string) => (await prisma.fieldDefinition.findUniqueOrThrow({ where: { key } })).id;
const sectionId = async (key: string) => (await prisma.profileSection.findUniqueOrThrow({ where: { key } })).id;

before(async () => {
  org = await createOrg("p4d");
  admin = org.actor;
  const gA1 = await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة البرق" });
  const m = await createMember(admin, { fullName: "مازن أ", gender: "FEMALE", dateOfBirth: "2011-01-01" });
  await placeInUnit(admin, { memberId: m.id, unitId: org.scoutsA.id, startDate: "2026-01-10" });
  await joinGroup(admin, { memberId: m.id, groupId: gA1.id, startDate: "2026-01-15" });
  mA = m.id;
  await prisma.role.create({ data: { key: "form_editor_4d", nameAr: "محرّر الاستمارة", scopeTypes: ["ORGANIZATION"], permissions: { create: [{ permission: "profile-config.edit" }] } } });
  editor = (await userWith("fe4d", { role: "form_editor_4d", org: true })).actor;
  unitAdminA = (await userWith("ua4d", { role: "unit_admin", unitId: org.scoutsA.id })).actor;
  groupLeaderA1 = (await userWith("gl4d", { role: "group_leader", groupId: gA1.id })).actor;
  registry = (await userWith("ro4d", { role: "registry_officer", org: true })).actor;
  secretary = (await userWith("ts4d", { role: "troop_secretary", org: true })).actor;
  health = (await userWith("ho4d", { role: "health_officer", org: true })).actor;
});
// The configuration is global and the test files share the database: leave a
// published configuration equivalent to version 1 (4c's rules, nothing custom live).
after(async () => {
  if (await loadConfig(prisma, "draft")) await discardDraft(admin);
  await startDraft(admin);
  const draft = (await loadConfig(prisma, "draft"))!;
  for (const f of draft.fields) {
    if (f.source === "CUSTOM" && f.isEnabled) await updateField(admin, { fieldId: f.id, isEnabled: false, isRequired: false });
  }
  for (const section of draft.sections) if (!section.isCore && section.isEnabled) await updateSection(admin, { sectionId: section.id, isEnabled: false });
  await updateField(admin, { fieldId: await fieldId("member.placeOfBirth"), isRequired: true });
  // The identity PDF (increment 5b) stays in every later version, optional like version 1 had it.
  await updateField(admin, { fieldId: await fieldId("member.identityDocument"), isRequired: false });
  await updateField(admin, { fieldId: await fieldId("education.entries"), isRequired: false });
  await publishDraft(admin, { notes: "test cleanup" });
  await prisma.$disconnect();
});

test("version 1 is published and carries increment 4c's rules exactly", async () => {
  const config = await loadConfig(prisma, "published");
  assert.equal(config.number, 1);
  assert.equal(config.sections.length, 9);
  assert.deepEqual(
    config.fields.filter((f) => f.isRequired).map((f) => f.key).sort(),
    [
      "employment.currentJob",
      "family.fatherPhone",
      "family.motherMaidenName",
      "family.motherPhone",
      "member.civilRegistryNumber",
      "member.civilRegistryPlace",
      "member.dateOfBirth",
      "member.email",
      "member.fullName",
      "member.gender",
      "member.maritalStatus",
      "member.nationality",
      "member.personalPhone",
      "member.placeOfBirth",
    ],
  );
  const email = config.fields.find((f) => f.key === "member.email")!;
  assert.deepEqual([email.allowUnknown, email.allowNotApplicable], [true, true]);
  assert.ok(config.fields.filter((f) => f.sectionKey === "health").every((f) => f.sensitivity === "HEALTH"));
});

test("drafts: one at a time, a copy of the published version, which stays frozen", async () => {
  await rejectsWith(startDraft(registry), "FORBIDDEN");
  await startDraft(editor);
  await rejectsWith(startDraft(admin), "DRAFT_EXISTS");
  const draft = (await loadConfig(prisma, "draft"))!;
  assert.equal(draft.number, 2);
  // A copy, plus the core field added to the form after version 1: the identity PDF (increment 5b), required as the form asks.
  assert.equal(draft.fields.length, (await loadConfig(prisma, "published")).fields.length + 1);
  const identity = draft.fields.find((f) => f.key === "member.identityDocument")!;
  assert.deepEqual([identity.dataType, identity.documentCategory, identity.sectionKey, identity.sensitivity, identity.isRequired], ["FILE", "IDENTITY_BUNDLE", "personal", "RESTRICTED", true]);

  const published = await prisma.profileSchemaVersion.findFirstOrThrow({ where: { status: "PUBLISHED" } });
  await sqlRejects(`UPDATE "FieldVersion" SET "isRequired" = false WHERE "schemaVersionId" = $1`, /RF_CONFIG_PUBLISHED_FROZEN/, published.id);
  await sqlRejects(`DELETE FROM "SectionVersion" WHERE "schemaVersionId" = $1`, /RF_CONFIG_PUBLISHED_FROZEN/, published.id);
  await sqlRejects(`DELETE FROM "ProfileSchemaVersion" WHERE "id" = $1`, /RF_CONFIG_PUBLISHED_FROZEN/, published.id);
  await sqlRejects(`UPDATE "ProfileSchemaVersion" SET "status" = 'DRAFT', "publishedAt" = NULL WHERE "id" = $1`, /RF_CONFIG_PUBLISHED_FROZEN/, published.id);
  await sqlRejects(`INSERT INTO "ProfileSchemaVersion" ("id", "number", "status", "publishedAt") VALUES ($1, 99, 'PUBLISHED', now())`, /RF_CONFIG_STARTS_DRAFT/, randomUUID());

  await discardDraft(editor);
  assert.equal(await loadConfig(prisma, "draft"), null);
  await startDraft(editor);
  // This file keeps 4c's rules; the identity PDF's requirement is tested in file-fields.int.ts.
  await updateField(editor, { fieldId: await fieldId("member.identityDocument"), isRequired: false });
});

test("core fields: their rule changes (13a: their name and order too, form-core.int.ts); a field the domain requires stays required", async () => {
  await updateField(editor, { fieldId: await fieldId("member.placeOfBirth"), isRequired: false });
  await updateField(editor, { fieldId: await fieldId("education.entries"), isRequired: true, allowNotApplicable: true });
  await rejectsWith(updateField(editor, { fieldId: await fieldId("member.email"), sensitivity: "RESTRICTED" }), "CORE_FIELD_FIXED");
  await rejectsWith(updateField(editor, { fieldId: await fieldId("member.fullName"), isRequired: false }), "FIELD_LOCKED_REQUIRED");
  await rejectsWith(updateField(editor, { fieldId: await fieldId("member.fullName"), isEnabled: false }), "FIELD_LOCKED_REQUIRED");
  const draft = await prisma.profileSchemaVersion.findFirstOrThrow({ where: { status: "DRAFT" } });
  await sqlRejects(`UPDATE "FieldVersion" SET "isEnabled" = false WHERE "schemaVersionId" = $1 AND "fieldId" = $2`, /RF_CORE_FIELD_FIXED/, draft.id, await fieldId("member.gender"));
  await sqlRejects(`UPDATE "FieldVersion" SET "sensitivity" = 'RESTRICTED' WHERE "schemaVersionId" = $1 AND "fieldId" = $2`, /RF_CORE_FIELD_FIXED/, draft.id, await fieldId("member.email"));
  await sqlRejects(`UPDATE "FieldVersion" SET "isRequired" = false WHERE "schemaVersionId" = $1 AND "fieldId" = $2`, /RF_FIELD_LOCKED_REQUIRED/, draft.id, await fieldId("member.fullName"));
});

test("custom fields: stable keys, fixed type and section, sensitivity floors, health pinned", async () => {
  const size = await createField(editor, { sectionId: await sectionId("general"), keyName: "tshirt_size", dataType: "SINGLE_SELECT", labelAr: "قياس القميص", isRequired: true });
  assert.equal(size.key, "custom.tshirt_size");
  await rejectsWith(createField(editor, { sectionId: await sectionId("general"), keyName: "tshirt_size", dataType: "TEXT", labelAr: "x" }), "FIELD_KEY_TAKEN");
  await rejectsWith(createField(editor, { sectionId: await sectionId("education"), dataType: "TEXT", labelAr: "x", sensitivity: "GENERAL" }), "SENSITIVITY_BELOW_FLOOR");
  await rejectsWith(createField(editor, { sectionId: await sectionId("general"), dataType: "TEXT", labelAr: "x", sensitivity: "RESTRICTED" }), "SENSITIVE_CONFIG_NEEDS_ROLES_MANAGE");
  await rejectsWith(createField(editor, { sectionId: await sectionId("health"), dataType: "ANSWER", labelAr: "x" }), "SENSITIVE_CONFIG_NEEDS_ROLES_MANAGE");
  const allergy = await createField(admin, { sectionId: await sectionId("health"), keyName: "food_allergy", dataType: "LONG_TEXT", labelAr: "حساسية غذائية" });
  assert.equal((await prisma.fieldDefinition.findUniqueOrThrow({ where: { id: allergy.id } })).sensitivityFloor, "HEALTH");
  await rejectsWith(updateField(admin, { fieldId: allergy.id, sensitivity: "PERSONAL" }), "SENSITIVITY_BELOW_FLOOR");

  // The database: identity fixed, never deleted, health pinned, records type core only.
  await sqlRejects(`UPDATE "FieldDefinition" SET "dataType" = 'TEXT' WHERE "id" = $1`, /RF_FIELD_IDENTITY_IMMUTABLE/, size.id);
  await sqlRejects(`UPDATE "FieldDefinition" SET "sectionId" = $2 WHERE "id" = $1`, /RF_FIELD_IDENTITY_IMMUTABLE/, size.id, await sectionId("scouting"));
  await sqlRejects(`DELETE FROM "FieldDefinition" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, size.id);
  await sqlRejects(
    `INSERT INTO "FieldDefinition" ("id", "key", "source", "dataType", "sectionId", "sensitivityFloor") VALUES ($1, 'custom.sneaky', 'CUSTOM', 'TEXT', $2, 'PERSONAL')`,
    /RF_HEALTH_PINNED/,
    randomUUID(),
    await sectionId("health"),
  );
  await sqlRejects(
    `INSERT INTO "FieldDefinition" ("id", "key", "source", "dataType", "sectionId", "sensitivityFloor") VALUES ($1, 'custom.rows', 'CUSTOM', 'RECORDS', $2, 'GENERAL')`,
    /RF_FIELD_TYPE_NOT_ALLOWED/,
    randomUUID(),
    await sectionId("general"),
  );
  const draft = await prisma.profileSchemaVersion.findFirstOrThrow({ where: { status: "DRAFT" } });
  await sqlRejects(`UPDATE "FieldVersion" SET "sensitivity" = 'GENERAL' WHERE "schemaVersionId" = $1 AND "fieldId" = $2`, /RF_SENSITIVITY_BELOW_FLOOR/, draft.id, allergy.id);
  await sqlRejects(`DELETE FROM "ProfileSection" WHERE "key" = 'general'`, /RF_HISTORY_DELETE_FORBIDDEN/);
});

test("options, conditions and validation: publishing is refused while the draft has problems", async () => {
  const size = await fieldId("custom.tshirt_size");
  let review = await getDraftReview(editor);
  assert.match(review.problems.map((p) => p.message).join(), /بلا خيار فعّال/);
  await rejectsWith(publishDraft(admin, {}), "CONFIG_INVALID");
  const small = await addOption(editor, { fieldId: size, keyName: "s", labelAr: "صغير" });
  await addOption(editor, { fieldId: size, labelAr: "كبير" });
  await rejectsWith(addOption(editor, { fieldId: size, keyName: "s", labelAr: "x" }), "OPTION_KEY_TAKEN");
  await updateOption(editor, { optionId: small.id, labelAr: "صغير (S)" });

  // Conditions: earlier sections only, never on a more sensitive field, values of the source.
  const note = await createField(editor, { sectionId: await sectionId("general"), keyName: "size_note", dataType: "TEXT", labelAr: "ملاحظة القياس" });
  await setConditions(editor, { fieldId: note.id, conditions: [{ dependsOnKey: "custom.tshirt_size", operator: "EQUALS", values: [small.key] }] });
  await rejectsWith(setConditions(editor, { fieldId: note.id, conditions: [{ dependsOnKey: "member.maritalStatus", operator: "EQUALS", values: ["SINGLE"] }] }), "CONDITION_INVALID"); // personal → general: a leak
  await rejectsWith(setConditions(editor, { fieldId: note.id, conditions: [{ dependsOnKey: "member.gender", operator: "IS_YES" }] }), "CONDITION_INVALID");
  await rejectsWith(setConditions(editor, { fieldId: await fieldId("member.email"), conditions: [] }), "CORE_FIELD_FIXED");
  const earlier = await createField(editor, { sectionId: await sectionId("personal"), keyName: "nickname", dataType: "TEXT", labelAr: "اللقب" });
  await rejectsWith(setConditions(editor, { fieldId: earlier.id, conditions: [{ dependsOnKey: "custom.tshirt_size", operator: "IS_ANSWERED" }] }), "CONDITION_INVALID"); // a later section

  review = await getDraftReview(editor);
  assert.deepEqual(review.problems, []);
  // Impact on the real data, nothing written: «education.entries» is now required.
  assert.ok(review.impact.newlyIncomplete.some((s) => s.section === "الوضع العلمي والأكاديمي" && s.members > 0));
});

test("publishing: its own permission, audited, the previous version kept", async () => {
  await rejectsWith(publishDraft(editor, {}), "FORBIDDEN");
  const result = await publishDraft(admin, { notes: "قياس القميص وحقول إضافية" });
  assert.equal(result.number, 2);
  const versions = await prisma.profileSchemaVersion.findMany({ orderBy: { number: "asc" } });
  assert.deepEqual(versions.map((v) => [v.number, v.status]), [[1, "SUPERSEDED"], [2, "PUBLISHED"]]);
  const entry = await prisma.auditLog.findFirstOrThrow({ where: { action: "config.publish" } });
  assert.match(entry.meta, /"number":2/);
  await rejectsWith(updateField(editor, { fieldId: await fieldId("member.email"), isRequired: false }), "NO_DRAFT");
});

test("custom values: the sensitivity's permissions, types checked, conditions evaluated by the server", async () => {
  // A general field: members.write (the unit administrator of the member's unit).
  await setCustomFieldValues(unitAdminA, { memberId: mA, sectionKey: "general", values: { "custom.tshirt_size": "s", "custom.size_note": "أكمام قصيرة" } });
  let value = await prisma.customFieldValue.findFirstOrThrow({ where: { memberId: mA, field: { key: "custom.size_note" } } });
  assert.equal(value.valueText, "أكمام قصيرة");
  await rejectsWith(setCustomFieldValues(unitAdminA, { memberId: mA, sectionKey: "general", values: { "custom.tshirt_size": "xxl" } }), "FIELD_VALUE_INVALID");
  await rejectsWith(setCustomFieldValues(groupLeaderA1, { memberId: mA, sectionKey: "general", values: { "custom.tshirt_size": "s" } }), "FORBIDDEN");
  await rejectsWith(setCustomFieldValues(unitAdminA, { memberId: mA, sectionKey: "general", values: { "custom.nope": "x" } }), "INVALID_INPUT");

  // Hidden by its condition (another size): the note sent alongside is ignored, the stored one kept.
  const large = (await prisma.fieldOption.findFirstOrThrow({ where: { field: { key: "custom.tshirt_size" }, key: { not: "s" } } })).key;
  const result = await setCustomFieldValues(unitAdminA, { memberId: mA, sectionKey: "general", values: { "custom.tshirt_size": large, "custom.size_note": "ignored" } });
  assert.deepEqual(result.changed, ["custom.tshirt_size"]);
  value = await prisma.customFieldValue.findFirstOrThrow({ where: { memberId: mA, field: { key: "custom.size_note" } } });
  assert.equal(value.valueText, "أكمام قصيرة");
  const scouting = await getMemberScoutingScreen(groupLeaderA1, mA);
  assert.deepEqual(scouting.custom.general.fields.map((f) => [f.key, f.value, f.canEdit]), [["custom.tshirt_size", [large], false]], "hidden: not listed");

  // Audited by key, never by value; the section's last editor is recorded (four eyes).
  const entry = await prisma.auditLog.findFirstOrThrow({ where: { action: "member.custom_field.update", targetId: mA }, orderBy: { createdAt: "desc" } });
  assert.match(entry.meta, /custom\.tshirt_size/);
  assert.ok(!entry.meta.includes(large));
  assert.equal((await prisma.sectionState.findUniqueOrThrow({ where: { memberId_sectionKey: { memberId: mA, sectionKey: "general" } } })).lastEditedById, unitAdminA.userId);

  // Health: only the health permissions; read on the audited health page.
  await rejectsWith(setCustomFieldValues(unitAdminA, { memberId: mA, sectionKey: "health", values: { "custom.food_allergy": "فول سوداني" } }), "FORBIDDEN");
  await setCustomFieldValues(health, { memberId: mA, sectionKey: "health", values: { "custom.food_allergy": "فول سوداني" } });
  const healthPage = await getMemberHealthScreen(secretary, mA);
  assert.deepEqual(healthPage.custom.fields.map((f) => f.value), [["فول سوداني"]]);
  const extra = await getMemberExtraScreen(registry, mA);
  assert.ok(!JSON.stringify(extra).includes("فول"), "health values never leave the health page");

  // A required custom field counts in completion.
  const general = (await getMemberVerificationScreen(registry, mA)).sections.find((s) => s.key === "general")!;
  assert.equal(general.required.find((f) => f.key === "custom.tshirt_size")?.state, "value");
});

test("access rules only narrow: a listed role still needs the sensitivity's permission", async () => {
  await startDraft(editor);
  const field = await createField(editor, { sectionId: await sectionId("general"), keyName: "uniform_no", dataType: "INTEGER", labelAr: "رقم الزيّ" });
  const officer = await prisma.role.findUniqueOrThrow({ where: { key: "registry_officer" } });
  const groupLeader = await prisma.role.findUniqueOrThrow({ where: { key: "group_leader" } });
  await setAccessRules(editor, {
    fieldId: field.id,
    rules: [
      { roleId: officer.id, access: "VIEW" },
      { roleId: officer.id, access: "EDIT" },
      { roleId: groupLeader.id, access: "VIEW" },
      { roleId: groupLeader.id, access: "EDIT" },
    ],
  });
  await publishDraft(admin, {});
  await rejectsWith(setCustomFieldValues(unitAdminA, { memberId: mA, sectionKey: "general", values: { "custom.uniform_no": "12" } }), "FORBIDDEN");
  await rejectsWith(setCustomFieldValues(groupLeaderA1, { memberId: mA, sectionKey: "general", values: { "custom.uniform_no": "12" } }), "FORBIDDEN"); // listed, but no members.write
  await setCustomFieldValues(registry, { memberId: mA, sectionKey: "general", values: { "custom.uniform_no": "12" } });
  const forUnitAdmin = (await getMemberScoutingScreen(unitAdminA, mA)).custom.general.fields.map((f) => f.key);
  assert.ok(!forUnitAdmin.includes("custom.uniform_no"), "not listed for a role outside the rules");
  const forGroupLeader = (await getMemberScoutingScreen(groupLeaderA1, mA)).custom.general.fields.find((f) => f.key === "custom.uniform_no");
  assert.deepEqual([forGroupLeader?.value, forGroupLeader?.canEdit], [["12"], false]);
});

test("the database refuses values in the wrong column, a second single option, an option of another field, deletion", async () => {
  const value = await prisma.customFieldValue.findFirstOrThrow({ where: { memberId: mA, field: { key: "custom.tshirt_size" } } });
  const note = await prisma.customFieldValue.findFirstOrThrow({ where: { memberId: mA, field: { key: "custom.size_note" } } });
  await sqlRejects(`UPDATE "CustomFieldValue" SET "valueText" = NULL, "valueNumber" = 3 WHERE "id" = $1`, /RF_CUSTOM_VALUE_TYPE/, note.id);
  // Two columns at once: refused by the type rule (which runs first) or the one-column CHECK.
  await sqlRejects(`UPDATE "CustomFieldValue" SET "valueText" = 'a', "valueAnswer" = 'YES' WHERE "id" = $1`, /RF_CUSTOM_VALUE_TYPE|CustomFieldValue_one_column/, note.id);
  const small = await prisma.fieldOption.findFirstOrThrow({ where: { field: { key: "custom.tshirt_size" }, key: "s" } });
  await sqlRejects(`INSERT INTO "CustomFieldValueOption" ("valueId", "fieldId", "optionId") VALUES ($1, $2, $3)`, /RF_CUSTOM_VALUE_TYPE/, value.id, value.fieldId, small.id);
  const otherField = await prisma.fieldDefinition.findUniqueOrThrow({ where: { key: "custom.size_note" } });
  // An option of another field: refused by the composite foreign keys (or, for a non-select field, by the type rule first).
  await sqlRejects(`INSERT INTO "CustomFieldValueOption" ("valueId", "fieldId", "optionId") VALUES ($1, $2, $3)`, /foreign key|RF_CUSTOM_VALUE_TYPE/, value.id, otherField.id, small.id);
  await sqlRejects(`DELETE FROM "CustomFieldValue" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, value.id);
  await sqlRejects(
    `INSERT INTO "CustomFieldValue" ("id", "memberId", "fieldId", "fieldSource", "valueText", "updatedAt") VALUES ($1, $2, $3, 'CORE', 'x', now())`,
    /foreign key|CustomFieldValue_custom/,
    randomUUID(),
    mA,
    await fieldId("member.email"),
  );
  await sqlRejects(`DELETE FROM "FieldOption" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN|foreign key/, small.id);
});

test("a section the troop adds: on its own page, verified like the others, and required for a verified file", async () => {
  await startDraft(editor);
  const section = await createSection(editor, { labelAr: "النقل إلى النشاطات" });
  assert.match(section.key, /^custom_\d+$/);
  await createField(editor, { sectionId: section.id, keyName: "bus_route", dataType: "TEXT", labelAr: "خطّ الباص" });
  // A member whose file was verified under version 3 (here: by hand in the database, all sections verified).
  const verified = await createMember(admin, { fullName: "سامر ف", gender: "MALE" });
  await updatePersonalDetails(unitAdminA, { memberId: verified.id, placeOfBirth: "طرابلس" }).catch(() => undefined);
  await prisma.member.update({ where: { id: verified.id }, data: { registryStatus: "PENDING_REVIEW" } });
  for (const key of (await loadConfig(prisma, "published")).sections.filter((s) => s.isEnabled).map((s) => s.key)) {
    const seen = await prisma.sectionState.findUnique({ where: { memberId_sectionKey: { memberId: verified.id, sectionKey: key } } });
    await prisma.sectionReview.create({ data: { memberId: verified.id, sectionKey: key, decision: "VERIFIED", reviewerId: secretary.userId, seenEditAt: seen?.lastEditedAt ?? null } });
  }
  await prisma.member.update({ where: { id: verified.id }, data: { registryStatus: "VERIFIED" } });

  const review = await getDraftReview(admin);
  assert.ok(review.impact.filesBackToReview >= 1);
  await publishDraft(admin, {});
  assert.equal((await prisma.member.findUniqueOrThrow({ where: { id: verified.id } })).registryStatus, "PENDING_REVIEW", "a new section makes it pending again");

  await setCustomFieldValues(unitAdminA, { memberId: mA, sectionKey: section.key, values: { "custom.bus_route": "الميناء" } });
  const extra = await getMemberExtraScreen(groupLeaderA1, mA);
  assert.deepEqual(extra.sections.map((s) => [s.key, s.fields.map((f) => f.value)]), [[section.key, [["الميناء"]]]]);
  const page = await getMemberVerificationScreen(registry, mA);
  assert.ok(page.sections.some((s) => s.key === section.key && s.label === "النقل إلى النشاطات"));
  await submitForReview(unitAdminA, { memberId: mA }).catch(() => undefined);
  const seen = await prisma.sectionState.findUniqueOrThrow({ where: { memberId_sectionKey: { memberId: mA, sectionKey: section.key } } });
  await reviewSection(registry, { memberId: mA, sectionKey: section.key, decision: "VERIFIED", seenEditAt: seen.lastEditedAt });
  const last = await prisma.sectionReview.findFirstOrThrow({ where: { memberId: mA, sectionKey: section.key } });
  assert.equal(last.schemaVersionId, (await loadConfig(prisma, "published")).versionId, "the review names the configuration it was made under");
  await sqlRejects(`UPDATE "Member" SET "registryStatus" = 'VERIFIED' WHERE "id" = $1`, /RF_MEMBER_NOT_VERIFIED/, verified.id);
});
