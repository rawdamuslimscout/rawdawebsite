import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import {
  addOption,
  createField,
  createMember,
  createSection,
  discardDraft,
  getConfigPreview,
  getDraftReview,
  getMemberExtraScreen,
  getMyAccount,
  publishDraft,
  setAccessRules,
  setConditions,
  setCustomFieldValues,
  startDraft,
  updateField,
  updateOption,
  updateSection,
  type Actor,
} from "@/modules/registry";
import { liveShown } from "@/modules/registry/conditions";
import { loadConfig } from "@/modules/registry/config";
import { createOrg, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// Increment 13b (13-form-builder-2.md §2, D125): a custom field's default
// value, checked like a value of its type and stored in a member's file only
// when a form is saved; the form follows its conditions while it is filled;
// حسابي shows, read only, the troop's own fields a member may read of themselves.

let org: Org;
let admin: Actor;
let memberId: string;
let sectionId: string;
let sectionKey: string;
const keys = { club: "custom.club13b", clubName: "custom.clubname13b", count: "custom.count13b", shirt: "custom.shirt13b", colors: "custom.colors13b", joined: "custom.joined13b" };

const fieldId = async (key: string) => (await prisma.fieldDefinition.findUniqueOrThrow({ where: { key } })).id;
const draftId = async () => (await prisma.profileSchemaVersion.findFirstOrThrow({ where: { status: "DRAFT" } })).id;
const storedDefault = async (key: string) =>
  (await prisma.fieldVersion.findFirstOrThrow({ where: { schemaVersionId: await draftId(), field: { key } }, select: { defaultValue: true } })).defaultValue;
const values = () => prisma.customFieldValue.count({ where: { memberId } });

before(async () => {
  org = await createOrg("p13b");
  admin = org.actor;
  memberId = (await createMember(admin, { fullName: "ليلى ١٣ب", gender: "FEMALE", dateOfBirth: "2012-02-03" })).id;
});

// The configuration is global and the test files share the database: leave the
// troop's own fields and sections disabled, as the other files' cleanups do.
after(async () => {
  if (await loadConfig(prisma, "draft")) await discardDraft(admin);
  await startDraft(admin);
  const draft = (await loadConfig(prisma, "draft"))!;
  for (const f of draft.fields) if (f.source === "CUSTOM" && f.isEnabled) await updateField(admin, { fieldId: f.id, isEnabled: false, isRequired: false });
  for (const s of draft.sections) if (!s.isCore && s.isEnabled) await updateSection(admin, { sectionId: s.id, isEnabled: false });
  await publishDraft(admin, { notes: "13b test cleanup" });
  await prisma.$disconnect();
});

test("13b: a default fits its field (type, limits, active options), never an official field's or a file's, and is checked again before publishing", async () => {
  if (await loadConfig(prisma, "draft")) await discardDraft(admin);
  await startDraft(admin);
  const section = await createSection(admin, { labelAr: "النادي" });
  sectionId = section.id;
  sectionKey = section.key;
  await createField(admin, { sectionId, keyName: "club13b", dataType: "ANSWER", labelAr: "في النادي؟" });
  await createField(admin, { sectionId, keyName: "count13b", dataType: "INTEGER", labelAr: "عدد الإخوة", minNumber: "0", maxNumber: "9" });
  await createField(admin, { sectionId, keyName: "shirt13b", dataType: "SINGLE_SELECT", labelAr: "مقاس القميص", allowUnknown: true });
  await createField(admin, { sectionId, keyName: "colors13b", dataType: "MULTI_SELECT", labelAr: "الألوان" });
  await createField(admin, { sectionId, keyName: "joined13b", dataType: "DATE", labelAr: "تاريخ الدخول" });
  for (const k of ["s", "m", "l"]) await addOption(admin, { fieldId: await fieldId(keys.shirt), keyName: k, labelAr: k.toUpperCase() });
  for (const k of ["red", "blue"]) await addOption(admin, { fieldId: await fieldId(keys.colors), keyName: k, labelAr: k });

  // Of its type, within its limits, an active option; «unknown» is no default.
  await updateField(admin, { fieldId: await fieldId(keys.club), defaultValue: "YES" });
  await rejectsWith(updateField(admin, { fieldId: await fieldId(keys.club), defaultValue: "UNKNOWN" }), "FIELD_DEFAULT_INVALID");
  await rejectsWith(updateField(admin, { fieldId: await fieldId(keys.count), defaultValue: "12" }), "FIELD_DEFAULT_INVALID");
  await updateField(admin, { fieldId: await fieldId(keys.count), defaultValue: "3" });
  await rejectsWith(updateField(admin, { fieldId: await fieldId(keys.shirt), defaultValue: "xl" }), "FIELD_DEFAULT_INVALID");
  await updateField(admin, { fieldId: await fieldId(keys.shirt), defaultValue: "m" });
  await updateField(admin, { fieldId: await fieldId(keys.colors), defaultValue: ["red", "blue"] });
  await updateField(admin, { fieldId: await fieldId(keys.joined), defaultValue: "2026-09-01" });
  assert.deepEqual(
    [await storedDefault(keys.club), await storedDefault(keys.count), await storedDefault(keys.shirt), await storedDefault(keys.colors), await storedDefault(keys.joined)],
    ["YES", "3", "m", "red,blue", "2026-09-01"],
  );
  // Empty removes it.
  await updateField(admin, { fieldId: await fieldId(keys.joined), defaultValue: "" });
  assert.equal(await storedDefault(keys.joined), null);

  // Never an official field's, nor a file's: by the service and by the database.
  await rejectsWith(updateField(admin, { fieldId: await fieldId("member.placeOfBirth"), defaultValue: "طرابلس" }), "CORE_FIELD_FIXED");
  const file = await createField(admin, { sectionId, keyName: "card13b", dataType: "FILE", labelAr: "بطاقة النادي", documentCategory: "OTHER_OFFICIAL" });
  await rejectsWith(updateField(admin, { fieldId: file.id, defaultValue: "x" }), "FIELD_DEFAULT_NOT_ALLOWED");
  const draft = await draftId();
  const set = `UPDATE "FieldVersion" SET "defaultValue" = $1 WHERE "schemaVersionId" = $2 AND "fieldId" = $3`;
  await sqlRejects(set, /RF_FIELD_DEFAULT_NOT_ALLOWED/, "طرابلس", draft, await fieldId("member.placeOfBirth"));
  await sqlRejects(set, /RF_FIELD_DEFAULT_NOT_ALLOWED/, "x", draft, file.id);
  await sqlRejects(set, /RF_FIELD_DEFAULT_INVALID/, "abc", draft, await fieldId(keys.count));
  await sqlRejects(set, /RF_FIELD_DEFAULT_INVALID/, "zz", draft, await fieldId(keys.shirt));
  await sqlRejects(set, /RF_FIELD_DEFAULT_INVALID/, "UNKNOWN", draft, await fieldId(keys.club));

  // A default the field no longer fits blocks publishing: an option disabled, a limit narrowed.
  const m = await prisma.fieldOption.findFirstOrThrow({ where: { fieldId: await fieldId(keys.shirt), key: "m" } });
  await updateOption(admin, { optionId: m.id, isActive: false });
  await updateField(admin, { fieldId: await fieldId(keys.count), maxNumber: "2" });
  let problems = (await getDraftReview(admin)).problems.map((p) => p.fieldKey);
  assert.ok(problems.includes(keys.shirt) && problems.includes(keys.count), "both defaults no longer fit");
  await updateOption(admin, { optionId: m.id, isActive: true });
  await updateField(admin, { fieldId: await fieldId(keys.count), maxNumber: "9" });
  problems = (await getDraftReview(admin)).problems.map((p) => p.fieldKey);
  assert.deepEqual(problems, []);
  const preview = await getConfigPreview(admin, "draft");
  assert.equal(preview.sections.find((s) => s.key === sectionKey)?.fields.find((f) => f.key === keys.shirt)?.defaultValue, "m");

  // Publishing writes nothing into any file.
  await publishDraft(admin, { notes: "13b defaults" });
  assert.equal(await values(), 0);
  const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "config.field.update", meta: { contains: keys.colors } }, orderBy: { createdAt: "desc" } });
  assert.ok(audit.meta.includes("defaultValue") && !audit.meta.includes("red"), "the change is logged by name, never its value");
});

test("13b: a member's form starts with the defaults, follows its conditions while filled, and stores a default only when saved", async () => {
  await startDraft(admin);
  await createField(admin, { sectionId, keyName: "clubname13b", dataType: "TEXT", labelAr: "اسم النادي" });
  await setConditions(admin, { fieldId: await fieldId(keys.clubName), conditions: [{ dependsOnKey: keys.club, operator: "IS_YES" }] });
  await updateField(admin, { fieldId: await fieldId(keys.clubName), defaultValue: "نادي الفوج" });
  await publishDraft(admin, { notes: "13b conditions" });

  // An explicit answer is an answer: no default over it (a custom key with digits takes one since 13b).
  await prisma.memberFieldResponse.create({ data: { memberId, fieldKey: keys.shirt, state: "UNKNOWN", recordedById: admin.userId } });

  let form = (await getMemberExtraScreen(admin, memberId)).sections.find((s) => s.key === sectionKey)!.form!;
  const byKey = (k: string) => form.fields.find((f) => f.key === k)!;
  assert.deepEqual([byKey(keys.club).input, byKey(keys.club).prefilled, byKey(keys.club).value], [["YES"], true, []]);
  assert.deepEqual([byKey(keys.count).input, byKey(keys.colors).input], [["3"], ["red", "blue"]]);
  assert.deepEqual([byKey(keys.shirt).input, byKey(keys.shirt).prefilled], [[], false]);
  // «اسم النادي» opens with «في النادي؟» answered yes, as the form starts: shown, and followed live.
  assert.equal(byKey(keys.clubName).shown, true);
  assert.deepEqual(form.rules[keys.clubName], { fixed: true, live: [{ source: keys.club, operator: "IS_YES", values: [] }] });
  assert.equal(liveShown(form.rules, (k) => (k === keys.club ? ["NO"] : [])).has(keys.clubName), false);
  assert.equal(liveShown(form.rules, (k) => (k === keys.club ? ["YES"] : [])).has(keys.clubName), true);
  // Nothing stored before the form is saved; no fact shows a default.
  assert.equal(await values(), 0);
  const facts = (await getMemberExtraScreen(admin, memberId)).sections.find((s) => s.key === sectionKey)!.fields;
  assert.ok(facts.every((f) => f.value.length === 0));

  // Saved as the form sends it: the defaults become the member's values, logged by name.
  const saved = await setCustomFieldValues(admin, { memberId, sectionKey, values: { [keys.club]: "YES", [keys.clubName]: "نادي الفوج", [keys.count]: "3" } });
  assert.deepEqual([...saved.changed].sort(), [keys.club, keys.clubName, keys.count].sort());
  assert.equal(await values(), 3);
  form = (await getMemberExtraScreen(admin, memberId)).sections.find((s) => s.key === sectionKey)!.form!;
  assert.deepEqual([byKey(keys.club).input, byKey(keys.club).prefilled], [["YES"], false]);

  // Hidden by its condition when saving: the value sent is ignored, the stored one kept; the form starts it hidden.
  await setCustomFieldValues(admin, { memberId, sectionKey, values: { [keys.club]: "NO", [keys.clubName]: "نادٍ آخر" } });
  const stored = await prisma.customFieldValue.findFirstOrThrow({ where: { memberId, field: { key: keys.clubName } } });
  assert.equal(stored.valueText, "نادي الفوج");
  form = (await getMemberExtraScreen(admin, memberId)).sections.find((s) => s.key === sectionKey)!.form!;
  assert.equal(byKey(keys.clubName).shown, false);
  assert.deepEqual(byKey(keys.clubName).input, ["نادي الفوج"], "its stored value, for when the form opens it again");
});

test("13b: حسابي shows, read only, the troop's own fields a member may read of themselves", async () => {
  await startDraft(admin);
  const note = await createField(admin, { sectionId, keyName: "note13b", dataType: "TEXT", labelAr: "ملاحظة شخصية", sensitivity: "PERSONAL" });
  const restricted = await createField(admin, { sectionId, keyName: "id13b", dataType: "TEXT", labelAr: "رقم داخلي", sensitivity: "RESTRICTED" });
  const limited = await createField(admin, { sectionId, keyName: "limited13b", dataType: "TEXT", labelAr: "ملاحظة القادة" });
  const registry = await prisma.role.findUniqueOrThrow({ where: { key: "registry_officer" } });
  await setAccessRules(admin, { fieldId: limited.id, rules: [{ roleId: registry.id, access: "EDIT" }] });
  await createField(admin, { sectionId: (await prisma.profileSection.findUniqueOrThrow({ where: { key: "health" } })).id, keyName: "diet13b", dataType: "TEXT", labelAr: "نظام غذائي" });
  await publishDraft(admin, { notes: "13b own page" });
  await setCustomFieldValues(admin, { memberId, sectionKey, values: { [note.key]: "أحبّ الرسم" } });
  // Restricted data, and a field kept for one role, are written by that role, not by the system's administrator.
  const officer = await userWith("off13b", { role: "registry_officer", org: true });
  await setCustomFieldValues(officer.actor, { memberId, sectionKey, values: { [restricted.key]: "77", [limited.key]: "—" } });

  const user = await userWith("me13b", { role: "viewer", org: true });
  await prisma.user.update({ where: { id: user.actor.userId }, data: { memberId } });
  const extra = (await getMyAccount(user.actor)).record!.extra;
  const shown = extra.flatMap((s) => s.fields.map((f) => f.key));
  // «في النادي؟» answered no hides «اسم النادي»; the restricted, the role-limited and the health ones never show.
  assert.ok(shown.includes(keys.club) && shown.includes(keys.count) && shown.includes(note.key));
  assert.ok(!shown.includes(keys.clubName) && !shown.includes(restricted.key) && !shown.includes(limited.key) && !shown.includes("custom.diet13b"));
  assert.equal(extra.find((s) => s.key === sectionKey)?.labelAr, "النادي");
  assert.ok(extra.every((s) => s.fields.every((f) => !f.canEdit && f.input.length === 0)), "read only, never a default");
  assert.deepEqual(extra.flatMap((s) => s.fields).find((f) => f.key === keys.shirt)?.value, [], "a field with no value shows empty, not its default");
});
