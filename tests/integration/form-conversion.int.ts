import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  convertField,
  convertValues,
  createField,
  createMember,
  createSection,
  discardDraft,
  getConvertedValuesScreen,
  getDraftReview,
  getFieldConversionScreen,
  getMemberExtraScreen,
  getVersionChanges,
  placeInUnit,
  publishDraft,
  setAccessRules,
  setCustomFieldValues,
  setFieldResponse,
  startDraft,
  updateField,
  updateSection,
  type Actor,
} from "@/modules/registry";
import { loadConfig } from "@/modules/registry/config";
import { createOrg, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// Increment 13d (13-form-builder-2.md §4, 03 §6, D125): a custom field's type
// changes only through a new field that replaces it. In a draft the new field
// takes the old one's place and rules, the old one is disabled with every
// value; once published, a person moves the values, converted one by one,
// after a preview: never over a value already there, only for the members
// they may read and write, what doesn't convert left for a person. The
// database holds the link and its rules. And what each version changed.

let org: Org;
let admin: Actor;
/** May edit the form for the whole troop, and members of one unit (scouts A) only. */
let unitEditor: Actor;
/** The troop's secretary who may also edit the form: the only one to read a field limited to secretaries. */
let secretaryEditor: Actor;
let sectionId: string;
let sectionKey: string;
let identityRequired: boolean;
const K = {
  count: "custom.count13d",
  club: "custom.club13d",
  when: "custom.when13d",
  health: "custom.health13d",
  degree: "custom.degree13d",
  secret: "custom.secret13d",
};
const m: Record<"a1" | "a2" | "a3" | "b1" | "a4", string> = { a1: "", a2: "", a3: "", b1: "", a4: "" };

const fieldId = async (key: string) => (await prisma.fieldDefinition.findUniqueOrThrow({ where: { key } })).id;
const value = async (memberId: string, key: string) => {
  const row = await prisma.customFieldValue.findFirst({
    where: { memberId, field: { key } },
    select: { valueText: true, valueNumber: true, valueDate: true, options: { select: { option: { select: { key: true } } } } },
  });
  if (!row) return null;
  if (row.options.length) return row.options.map((o) => o.option.key).sort().join(",");
  return row.valueText ?? row.valueNumber?.toString() ?? row.valueDate?.toISOString().slice(0, 10) ?? null;
};
const freshDraft = async () => {
  if (await loadConfig(prisma, "draft")) await discardDraft(admin);
  await startDraft(admin);
};

async function member(name: string, unitId: string) {
  const created = await createMember(admin, { fullName: `${name} ١٣د`, gender: "MALE", dateOfBirth: "2009-04-05" });
  await placeInUnit(admin, { memberId: created.id, unitId, startDate: "2026-01-10" });
  return created.id;
}

before(async () => {
  org = await createOrg("p13d");
  admin = org.actor;
  identityRequired = (await loadConfig(prisma, "published"))!.fields.find((f) => f.key === "member.identityDocument")?.isRequired ?? true;
  await prisma.role.create({ data: { key: "form_editor_13d", nameAr: "محرّر الاستمارة ١٣د", scopeTypes: ["ORGANIZATION"], permissions: { create: [{ permission: "profile-config.edit" }] } } });
  await prisma.role.create({
    data: { key: "unit_members_13d", nameAr: "ملفّات الوحدة ١٣د", scopeTypes: ["UNIT"], permissions: { create: [{ permission: "members.read" }, { permission: "members.write" }] } },
  });
  unitEditor = (await userWith("ue13d", { role: "form_editor_13d", org: true }, { role: "unit_members_13d", unitId: org.scoutsA.id })).actor;
  secretaryEditor = (await userWith("se13d", { role: "form_editor_13d", org: true }, { role: "troop_secretary", org: true })).actor;
  for (const [k, unit] of [
    ["a1", org.scoutsA],
    ["a2", org.scoutsA],
    ["a3", org.scoutsA],
    ["a4", org.scoutsA],
    ["b1", org.scoutsB],
  ] as const) {
    m[k] = await member(k, unit.id);
  }

  // The fields as the troop had them, with values.
  await freshDraft();
  const section = await createSection(admin, { labelAr: "النشاطات ١٣د" });
  sectionId = section.id;
  sectionKey = section.key;
  await createField(admin, { sectionId, keyName: "count13d", dataType: "TEXT", labelAr: "عدد المخيّمات", allowUnknown: true });
  await createField(admin, { sectionId, keyName: "club13d", dataType: "TEXT", labelAr: "النادي" });
  await updateField(admin, { fieldId: await fieldId(K.club), defaultValue: "الكشاف" });
  await createField(admin, { sectionId, keyName: "when13d", dataType: "TEXT", labelAr: "تاريخ الوعد", sensitivity: "PERSONAL" });
  const secretaryRole = await prisma.role.findUniqueOrThrow({ where: { key: "troop_secretary" } });
  await setAccessRules(admin, { fieldId: await fieldId(K.when), rules: [{ roleId: secretaryRole.id, access: "VIEW" }] });
  await createField(admin, { sectionId, keyName: "degree13d", dataType: "FILE", documentCategory: "SCOUTING_DEGREE", labelAr: "شهادة" });
  await createField(admin, { sectionId, keyName: "secret13d", dataType: "TEXT", labelAr: "رقم داخلي", sensitivity: "RESTRICTED" });
  await createField(admin, { sectionId: (await prisma.profileSection.findUniqueOrThrow({ where: { key: "health" } })).id, keyName: "health13d", dataType: "TEXT", labelAr: "ملاحظة صحية ١٣د" });
  await publishDraft(admin, { notes: "13d test: the fields before" });

  const set = (memberId: string, values: Record<string, string>, actor = admin) => setCustomFieldValues(actor, { memberId, sectionKey, values });
  await set(m.a1, { [K.count]: "12", [K.club]: "الكشاف" });
  await set(m.a2, { [K.count]: "١٥", [K.club]: "الرواد" });
  await set(m.a3, { [K.count]: "حوالي ٣", [K.club]: "الكشاف " });
  await set(m.b1, { [K.count]: "7", [K.club]: "الرواد" });
  await set(m.a4, { [K.club]: "الكشاف" });
  await setFieldResponse(admin, { memberId: m.a4, fieldKey: K.count, state: "UNKNOWN", originalValue: "N.A." });
  await set(m.a1, { [K.when]: "12/3/2015" }, secretaryEditor);
  await set(m.b1, { [K.when]: "قبل سنتين" }, secretaryEditor);
});

// The configuration is global and the test files share the database: the troop's own fields and sections disabled again.
after(async () => {
  await freshDraft();
  const draft = (await loadConfig(prisma, "draft"))!;
  for (const f of draft.fields) if (f.source === "CUSTOM" && f.isEnabled) await updateField(admin, { fieldId: f.id, isEnabled: false, isRequired: false });
  for (const s of draft.sections) if (!s.isCore && s.isEnabled) await updateSection(admin, { sectionId: s.id, isEnabled: false });
  if (identityRequired) await updateField(admin, { fieldId: await fieldId("member.identityDocument"), isRequired: true });
  await publishDraft(admin, { notes: "13d test cleanup" });
  await prisma.$disconnect();
});

test("13d: the database links a new field only to a custom field of another type, same section, never health, never less sensitive", async () => {
  await freshDraft();
  const insert = `INSERT INTO "FieldDefinition" ("id", "key", "source", "dataType", "sectionId", "sensitivityFloor", "convertedFromId")
    VALUES ($1, $2, $3::"FieldSource", $4::"FieldDataType", $5, $6::"Sensitivity", $7)`;
  const key = () => `custom.x${randomUUID().slice(0, 8)}`;
  const count = await fieldId(K.count);
  const general = (await prisma.profileSection.findUniqueOrThrow({ where: { key: "general" } })).id;
  const personal = (await prisma.profileSection.findUniqueOrThrow({ where: { key: "personal" } })).id;
  const health = (await prisma.profileSection.findUniqueOrThrow({ where: { key: "health" } })).id;
  await sqlRejects(insert, /RF_FIELD_CONVERSION_NOT_ALLOWED/, randomUUID(), key(), "CUSTOM", "TEXT", sectionId, "GENERAL", count); // same type
  await sqlRejects(insert, /RF_FIELD_CONVERSION_NOT_ALLOWED/, randomUUID(), key(), "CUSTOM", "INTEGER", general, "GENERAL", count); // another section
  await sqlRejects(insert, /RF_FIELD_CONVERSION_NOT_ALLOWED/, randomUUID(), key(), "CUSTOM", "INTEGER", personal, "PERSONAL", await fieldId("member.placeOfBirth")); // an official field
  await sqlRejects(insert, /RF_FIELD_CONVERSION_NOT_ALLOWED/, randomUUID(), key(), "CUSTOM", "ANSWER", health, "HEALTH", await fieldId(K.health)); // health
  await sqlRejects(insert, /RF_FIELD_CONVERSION_NOT_ALLOWED/, randomUUID(), key(), "CUSTOM", "INTEGER", sectionId, "GENERAL", await fieldId(K.degree)); // a file
  // Less sensitive by its floor than the field it replaces.
  const personalOne = randomUUID();
  await prisma.$executeRawUnsafe(insert, personalOne, key(), "CUSTOM", "TEXT", sectionId, "PERSONAL", null);
  await sqlRejects(insert, /RF_FIELD_CONVERSION_NOT_ALLOWED/, randomUUID(), key(), "CUSTOM", "INTEGER", sectionId, "GENERAL", personalOne);
});

test("13d: only a field the troop added, not a file nor a health field, changes type; sensitive ones by roles.manage", async () => {
  await rejectsWith(convertField(admin, { fieldId: await fieldId("member.placeOfBirth"), dataType: "INTEGER", labelAr: "x" }), "FIELD_CONVERSION_NOT_ALLOWED");
  await rejectsWith(convertField(admin, { fieldId: await fieldId(K.degree), dataType: "TEXT", labelAr: "x" }), "FIELD_CONVERSION_NOT_ALLOWED");
  await rejectsWith(convertField(admin, { fieldId: await fieldId(K.health), dataType: "LONG_TEXT", labelAr: "x" }), "FIELD_CONVERSION_NOT_ALLOWED");
  await rejectsWith(convertField(admin, { fieldId: await fieldId(K.count), dataType: "TEXT", labelAr: "x" }), "FIELD_CONVERSION_NOT_ALLOWED");
  await rejectsWith(getFieldConversionScreen(admin, await fieldId(K.health)), "FIELD_CONVERSION_NOT_ALLOWED");
  await rejectsWith(convertField(admin, { fieldId: await fieldId(K.count), dataType: "INTEGER", labelAr: "x", keyName: "club13d" }), "FIELD_KEY_TAKEN");
  // A restricted field: by whoever manages roles, as its access rules.
  await rejectsWith(convertField(unitEditor, { fieldId: await fieldId(K.secret), dataType: "INTEGER", labelAr: "x" }), "SENSITIVE_CONFIG_NEEDS_ROLES_MANAGE");
  assert.equal((await getFieldConversionScreen(unitEditor, await fieldId(K.secret), "INTEGER")).can.convert, false);
  assert.equal((await getFieldConversionScreen(admin, await fieldId(K.secret), "INTEGER")).can.convert, true);
  // Without a draft there is nothing to change.
  await discardDraft(admin);
  await rejectsWith(convertField(admin, { fieldId: await fieldId(K.count), dataType: "INTEGER", labelAr: "x" }), "NO_DRAFT");
});

test("13d: the preview shows what each value becomes, only to readers; the new field takes the old one's place and rules, the old one is disabled", async () => {
  await freshDraft();
  const count = await fieldId(K.count);
  const preview = await getFieldConversionScreen(admin, count, "INTEGER");
  assert.equal(preview.members.total, 5);
  assert.equal(preview.members.hidden, 0);
  assert.deepEqual(
    preview.preview.map((p) => [p.from, p.to, p.members]).sort(),
    [
      ["12", "12", 1],
      ["7", "7", 1],
      ["حوالي ٣", null, 1],
      ["غير معروف", "غير معروف", 1],
      ["١٥", "15", 1],
    ].sort(),
  );
  assert.equal(preview.keyName, "count13d_v2");
  // Someone who reads only scouts A's files sees their values, and how many others there are.
  const partial = await getFieldConversionScreen(unitEditor, count, "INTEGER");
  assert.equal(partial.members.hidden, 1);
  assert.ok(!partial.preview.some((p) => p.from === "7"));

  const converted = await convertField(admin, { fieldId: count, dataType: "INTEGER", labelAr: "عدد المخيّمات" });
  assert.equal(converted.key, "custom.count13d_v2");
  await rejectsWith(convertField(admin, { fieldId: count, dataType: "DECIMAL", labelAr: "x" }), "FIELD_ALREADY_CONVERTED");
  assert.ok((await getFieldConversionScreen(admin, count)).replacedBy);
  const draft = (await loadConfig(prisma, "draft"))!;
  const old = draft.fields.find((f) => f.key === K.count)!;
  const next = draft.fields.find((f) => f.key === converted.key)!;
  assert.equal(old.isEnabled, false);
  assert.equal(next.isEnabled, true);
  assert.equal(next.dataType, "INTEGER");
  assert.equal(next.convertedFromKey, K.count);
  assert.equal(next.order, old.order + 1);
  assert.equal(next.allowUnknown, true);
  assert.equal(next.sectionKey, sectionKey);
  // The link never changes.
  await sqlRejects(`UPDATE "FieldDefinition" SET "convertedFromId" = NULL WHERE "id" = $1`, /RF_FIELD_IDENTITY_IMMUTABLE/, converted.id);

  // A select from the values stored, most frequent first; the default follows.
  const clubPreview = await getFieldConversionScreen(admin, await fieldId(K.club), "SINGLE_SELECT");
  assert.deepEqual(clubPreview.options, ["الكشاف", "الرواد"]);
  assert.deepEqual(clubPreview.defaultValue, { from: "الكشاف", to: "الكشاف" });
  assert.ok(clubPreview.preview.every((p) => p.to !== null));
  const club = await convertField(admin, { fieldId: await fieldId(K.club), dataType: "SINGLE_SELECT", labelAr: "النادي" });
  const clubField = (await loadConfig(prisma, "draft"))!.fields.find((f) => f.key === club.key)!;
  assert.deepEqual(
    clubField.options.map((o) => [o.key, o.labelAr]),
    [
      ["o1", "الكشاف"],
      ["o2", "الرواد"],
    ],
  );
  assert.equal(clubField.defaultValue, "o1");
  assert.equal(clubField.displayAs, "select");

  // A field limited to some roles: the new one has the same rules; an editor who can't read its values makes no options from them.
  const whenPreview = await getFieldConversionScreen(unitEditor, await fieldId(K.when), "SINGLE_SELECT");
  assert.equal(whenPreview.members.hidden, 2);
  assert.deepEqual(whenPreview.options, []);
  const when = await convertField(secretaryEditor, { fieldId: await fieldId(K.when), dataType: "DATE", labelAr: "تاريخ الوعد", keyName: "promise13d" });
  const whenField = (await loadConfig(prisma, "draft"))!.fields.find((f) => f.key === when.key)!;
  assert.equal(whenField.sensitivity, "PERSONAL");
  assert.equal(whenField.accessRules.length, 1);

  const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "config.field.convert", meta: { contains: K.club } }, orderBy: { createdAt: "desc" } });
  assert.match(audit.meta ?? "", /"to":"custom.club13d_v2"/);
  // The review names the replacements.
  const review = await getDraftReview(admin);
  assert.deepEqual(review.problems, []);
  const lines = review.changes.flatMap((s) => s.changes);
  assert.ok(lines.some((l) => l.includes("بدل «عدد المخيّمات» (نص قصير)")));
  assert.ok(lines.includes("«عدد المخيّمات»: عُطّل، وحلّ محلّه حقل جديد من نوع «عدد صحيح» (تبقى قيمه المحفوظة)."));
});

test("13d: values move only once published, per member the reader may read and write, never over a value, and again safely", async () => {
  const countV2 = await fieldId("custom.count13d_v2");
  // Not published yet: nothing to move.
  await rejectsWith(getConvertedValuesScreen(admin, countV2), "NOT_FOUND");
  const { number } = await publishDraft(admin, { notes: "13d test: conversions" });

  // A value entered by hand in the new field before the move is kept.
  await setCustomFieldValues(admin, { memberId: m.a2, sectionKey, values: { "custom.count13d_v2": "16" } });
  const screen = await getConvertedValuesScreen(admin, countV2);
  assert.equal(screen.ready, true);
  assert.equal(screen.protectedEnough, true);
  assert.deepEqual(screen.counts, { values: 2, responses: 1, unconvertible: 1, filled: 1, notYours: 0 });
  assert.deepEqual(
    screen.unconvertible.map((u) => [u.memberId, u.value]),
    [[m.a3, "حوالي ٣"]],
  );
  assert.equal(screen.target.page, "extra");

  // Scouts A only: scouts B's member is not theirs.
  const mine = await convertValues(unitEditor, { fieldId: countV2 });
  assert.deepEqual(mine, { values: 1, responses: 1, unconvertible: 1, skipped: 0 });
  assert.equal(await value(m.a1, "custom.count13d_v2"), "12");
  assert.equal(await value(m.b1, "custom.count13d_v2"), null);
  assert.equal(await value(m.a2, "custom.count13d_v2"), "16", "never overwritten");
  assert.equal(await value(m.a3, "custom.count13d_v2"), null, "doesn't convert: left for a person");
  const response = await prisma.memberFieldResponse.findUniqueOrThrow({ where: { memberId_fieldKey: { memberId: m.a4, fieldKey: "custom.count13d_v2" } } });
  assert.equal(response.state, "UNKNOWN");
  assert.equal(response.originalValue, "N.A.");
  assert.equal(response.recordedById, unitEditor.userId);
  // The old field keeps every original value and answer.
  assert.equal(await value(m.a2, K.count), "١٥");
  assert.equal(await prisma.memberFieldResponse.count({ where: { memberId: m.a4, fieldKey: K.count } }), 1);
  // An edit of the member's section by the person who moved it.
  const state = await prisma.sectionState.findUniqueOrThrow({ where: { memberId_sectionKey: { memberId: m.a1, sectionKey } } });
  assert.equal(state.lastEditedById, unitEditor.userId);
  const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "member.custom_field.update", targetId: m.a1, adminId: unitEditor.userId } });
  assert.match(audit.meta ?? "", /"convertedFrom":"custom.count13d"/);
  assert.doesNotMatch(audit.meta ?? "", /"12"/, "audited by key, never by value");

  // The whole troop's, then again: only what is left, nothing twice.
  assert.deepEqual(await convertValues(admin, { fieldId: countV2 }), { values: 1, responses: 0, unconvertible: 1, skipped: 0 });
  assert.equal(await value(m.b1, "custom.count13d_v2"), "7");
  assert.deepEqual(await convertValues(admin, { fieldId: countV2 }), { values: 0, responses: 0, unconvertible: 1, skipped: 0 });
  assert.equal(await prisma.auditLog.count({ where: { action: "member.custom_field.update", targetId: m.b1, meta: { contains: "convertedFrom" } } }), 1);
  assert.equal((await prisma.auditLog.count({ where: { action: "config.field.convert_values" } })) >= 3, true);

  // Selects: by option.
  const clubV2 = await fieldId("custom.club13d_v2");
  assert.deepEqual(await convertValues(admin, { fieldId: clubV2 }), { values: 5, responses: 0, unconvertible: 0, skipped: 0 });
  assert.equal(await value(m.a3, "custom.club13d_v2"), "o1");
  assert.equal(await value(m.b1, "custom.club13d_v2"), "o2");

  // The old field's value stays readable on the member's page, with the disabled ones.
  const extra = await getMemberExtraScreen(admin, m.a3);
  assert.ok(extra.disabled.some((s) => s.fields.some((f) => f.key === K.count && f.value[0] === "حوالي ٣")));

  // What changed in that version.
  const changes = await getVersionChanges(admin, number);
  assert.ok(changes.previous !== null && changes.previous < number);
  assert.ok(changes.sections.flatMap((s) => s.changes).some((l) => l.includes("بدل «النادي» (نص قصير)")));
  const first = await prisma.profileSchemaVersion.findFirstOrThrow({ orderBy: { number: "asc" } });
  assert.equal((await getVersionChanges(admin, first.number)).previous, null);
});

test("13d: a field limited to some roles moves only by them, and not while the new field is less protected or the old one still asked", async () => {
  const whenV2 = await fieldId("custom.promise13d");
  // Only the secretaries read the old field: the others move nothing.
  assert.deepEqual((await getConvertedValuesScreen(admin, whenV2)).counts.notYours, 2);
  assert.deepEqual(await convertValues(admin, { fieldId: whenV2 }), { values: 0, responses: 0, unconvertible: 0, skipped: 0 });

  // The old field asked again: not ready.
  await freshDraft();
  await updateField(admin, { fieldId: await fieldId(K.when), isEnabled: true });
  await publishDraft(admin, { notes: "13d test: old field again" });
  await rejectsWith(convertValues(secretaryEditor, { fieldId: whenV2 }), "CONVERSION_NOT_READY");

  // The new field open to every role: less protected.
  await freshDraft();
  await updateField(admin, { fieldId: await fieldId(K.when), isEnabled: false });
  await setAccessRules(admin, { fieldId: whenV2, rules: [] });
  await publishDraft(admin, { notes: "13d test: less protected" });
  assert.equal((await getConvertedValuesScreen(secretaryEditor, whenV2)).protectedEnough, false);
  await rejectsWith(convertValues(secretaryEditor, { fieldId: whenV2 }), "CONVERSION_LESS_PROTECTED");

  // As protected again: the day is read first.
  await freshDraft();
  const secretaryRole = await prisma.role.findUniqueOrThrow({ where: { key: "troop_secretary" } });
  await setAccessRules(admin, { fieldId: whenV2, rules: [{ roleId: secretaryRole.id, access: "VIEW" }] });
  await publishDraft(admin, { notes: "13d test: protected again" });
  const screen = await getConvertedValuesScreen(secretaryEditor, whenV2);
  assert.deepEqual(
    screen.preview.map((p) => [p.from, p.to]),
    [["12/3/2015", "12 آذار 2015"]],
  );
  assert.deepEqual(
    screen.unconvertible.map((u) => u.value),
    ["قبل سنتين"],
  );
  assert.deepEqual(await convertValues(secretaryEditor, { fieldId: whenV2 }), { values: 1, responses: 0, unconvertible: 1, skipped: 0 });
  assert.equal(await value(m.a1, "custom.promise13d"), "2015-03-12");
  // A field that replaces none has nothing to receive.
  await rejectsWith(getConvertedValuesScreen(admin, await fieldId(K.club)), "NOT_FOUND");
});
