import { test } from "node:test";
import assert from "node:assert/strict";
import type { ConfigField, ProfileConfig } from "../src/modules/registry/config";
import { conditionCycles, validateConfig } from "../src/modules/registry/config-rules";
import { conditionHolds, FieldValueError, parseFieldValue, shownFields } from "../src/modules/registry/field-values";
import { sectionDocumentsState, type FieldDocument } from "../src/modules/registry/file-fields";

// The pure rules of the form builder (increment 4d): conditions, value
// parsing per type, and the validation that blocks publishing.

function field(key: string, over: Partial<ConfigField> = {}): ConfigField {
  return {
    id: `id_${key}`,
    key,
    source: "CUSTOM",
    dataType: "TEXT",
    sectionId: "s_general",
    sectionKey: "general",
    floor: "GENERAL",
    lockedRequired: false,
    documentCategory: null,
    labelAr: key,
    labelEn: null,
    helpAr: "",
    order: 10,
    isEnabled: true,
    isRequired: false,
    allowUnknown: false,
    allowNotApplicable: false,
    displayAs: null,
    minNumber: null,
    maxNumber: null,
    minLength: null,
    maxLength: null,
    sensitivity: "GENERAL",
    isExportable: true,
    options: [],
    conditions: [],
    accessRules: [],
    ...over,
  };
}
const option = (key: string, isActive = true) => ({ id: `o_${key}`, key, labelAr: key, labelEn: null, order: 0, isActive });
const cond = (dependsOnKey: string, operator: ConfigField["conditions"][number]["operator"], values: string[] = []) => ({
  id: `c_${dependsOnKey}`,
  dependsOnFieldId: `id_${dependsOnKey}`,
  dependsOnKey,
  operator,
  values,
});
function config(fields: ConfigField[]): ProfileConfig {
  return {
    versionId: "v",
    number: 2,
    status: "DRAFT",
    sections: [
      { id: "s_personal", key: "personal", isCore: true, labelAr: "شخصية", labelEn: null, descriptionAr: "", order: 10, isEnabled: true },
      { id: "s_general", key: "general", isCore: true, labelAr: "عامة", labelEn: null, descriptionAr: "", order: 90, isEnabled: true },
    ],
    fields,
  };
}

test("conditions: an unanswered question is never «no», and «not equal» holds when unanswered", () => {
  assert.equal(conditionHolds("IS_YES", [], ["YES"]), true);
  assert.equal(conditionHolds("IS_NO", [], ["NOT_PROVIDED"]), false);
  assert.equal(conditionHolds("IS_ANSWERED", [], ["NOT_PROVIDED"]), false);
  assert.equal(conditionHolds("IS_ANSWERED", [], ["UNKNOWN"]), true);
  assert.equal(conditionHolds("EQUALS", ["FEMALE"], ["FEMALE"]), true);
  assert.equal(conditionHolds("EQUALS", ["red"], ["blue", "red"]), true, "a multi-select contains it");
  assert.equal(conditionHolds("NOT_EQUALS", ["red"], []), true);
  assert.equal(conditionHolds("IN", ["a", "b"], ["b"]), true);
  assert.equal(conditionHolds("IN", ["a", "b"], []), false);
});

test("a field is shown only when its conditions hold; a hidden source hides what depends on it; cycles hide", () => {
  const fields = [
    field("custom.employed", { dataType: "ANSWER" }),
    field("custom.employer", { conditions: [cond("custom.employed", "IS_YES")] }),
    field("custom.shift", { conditions: [cond("custom.employer", "IS_ANSWERED")] }),
    field("custom.off", { isEnabled: false }),
  ];
  const answers = new Map([["custom.employed", ["NO"]], ["custom.employer", ["مكتبة"]]]);
  assert.deepEqual([...shownFields(fields, answers)].sort(), ["custom.employed"], "employer hidden, so shift hidden too");
  answers.set("custom.employed", ["YES"]);
  assert.deepEqual([...shownFields(fields, answers)].sort(), ["custom.employed", "custom.employer", "custom.shift"]);
  const looped = [field("custom.a", { conditions: [cond("custom.b", "IS_ANSWERED")] }), field("custom.b", { conditions: [cond("custom.a", "IS_ANSWERED")] })];
  assert.equal(shownFields(looped, new Map()).size, 0);
  assert.deepEqual(conditionCycles(config(looped)).sort(), ["custom.a", "custom.b"]);
});

test("values are parsed for their type; an inactive option only stays where it is already stored", () => {
  const invalid = (f: ConfigField, raw: string | string[], stored: string[] = []) =>
    assert.throws(() => parseFieldValue(f, raw, stored), (e: unknown) => e instanceof FieldValueError && e.fieldKey === f.key);
  assert.deepEqual(parseFieldValue(field("t"), "  نص  "), { column: "valueText", value: "نص" });
  assert.deepEqual(parseFieldValue(field("t"), ""), { column: "valueText", value: null }, "empty clears");
  invalid(field("t", { maxLength: 3 }), "أربعة");
  assert.deepEqual(parseFieldValue(field("n", { dataType: "INTEGER" }), "42"), { column: "valueNumber", value: "42" });
  invalid(field("n", { dataType: "INTEGER" }), "4.5");
  invalid(field("d", { dataType: "DECIMAL", maxNumber: "10" }), "10.5");
  invalid(field("date", { dataType: "DATE" }), "2025-02-30");
  assert.equal((parseFieldValue(field("dt", { dataType: "DATETIME" }), "2025-05-01T18:30") as { value: Date }).value.toISOString(), "2025-05-01T18:30:00.000Z");
  invalid(field("dt", { dataType: "DATETIME" }), "2025-05-01 18:30");
  assert.deepEqual(parseFieldValue(field("e", { dataType: "EMAIL" }), "A@Example.com"), { column: "valueText", value: "a@example.com" });
  invalid(field("u", { dataType: "URL" }), "javascript:alert(1)");
  invalid(field("p", { dataType: "PHONE" }), "call me");
  invalid(field("a", { dataType: "ANSWER" }), "MAYBE");
  const select = field("s", { dataType: "SINGLE_SELECT", options: [option("red"), option("old", false)] });
  assert.deepEqual(parseFieldValue(select, "red"), { column: "options", value: ["red"] });
  invalid(select, "old");
  assert.deepEqual(parseFieldValue(select, "old", ["old"]), { column: "options", value: ["old"] }, "the stored answer stays valid");
  invalid(select, "nope");
  const multi = field("m", { dataType: "MULTI_SELECT", options: [option("a"), option("b")] });
  assert.deepEqual(parseFieldValue(multi, ["a", "b", "a"]), { column: "options", value: ["a", "b"] });
  assert.deepEqual(parseFieldValue(multi, []), { column: "options", value: [] });
});

test("validation blocks publishing: empty selects, later sections, sensitivity leaks, wrong operators and values, core targets", () => {
  const gender = field("member.gender", { source: "CORE", dataType: "SINGLE_SELECT", sectionId: "s_personal", sectionKey: "personal" });
  const email = field("member.email", { source: "CORE", dataType: "EMAIL", sectionId: "s_personal", sectionKey: "personal", sensitivity: "PERSONAL" });
  const ok = config([gender, field("custom.size", { dataType: "SINGLE_SELECT", options: [option("s")], conditions: [cond("member.gender", "EQUALS", ["FEMALE"])] })]);
  assert.deepEqual(validateConfig(ok), []);

  const messages = (fields: ConfigField[]) => validateConfig(config(fields)).map((p) => p.message);
  assert.match(messages([field("custom.empty", { dataType: "SINGLE_SELECT", options: [option("x", false)] })]).join(), /بلا خيار فعّال/);
  const later = field("custom.later", { sectionId: "s_personal", sectionKey: "personal", sensitivity: "PERSONAL", conditions: [cond("custom.g", "IS_ANSWERED")] });
  assert.match(messages([field("custom.g"), later]).join(), /قسم لاحق/);
  // A general field shown only when a personal answer is X would reveal it.
  const leak = field("custom.leak", { conditions: [cond("custom.private", "IS_ANSWERED")] });
  assert.match(messages([field("custom.private", { sensitivity: "PERSONAL" }), leak]).join(), /أكثر حساسية/);
  assert.match(messages([gender, field("custom.x", { conditions: [cond("member.gender", "IS_YES")] })]).join(), /نوع الشرط/);
  assert.match(messages([gender, field("custom.y", { conditions: [cond("member.gender", "EQUALS", ["OTHER"])] })]).join(), /قيمة غير موجودة/);
  assert.match(messages([email, field("custom.z", { sensitivity: "PERSONAL", conditions: [cond("member.email", "IS_ANSWERED")] })]).join(), /لا يُعتمد على الحقل الأساسي/);
});

// Increment 5b: a file field holds documents, not a value.
const fileField = (key: string, over: Partial<ConfigField> = {}) =>
  field(key, { dataType: "FILE", documentCategory: "TRAINING_CERTIFICATE", floor: "PERSONAL", sensitivity: "PERSONAL", ...over });

test("a file field: no value to parse, and never a condition's source", () => {
  assert.throws(() => parseFieldValue(fileField("custom.cert"), "scan.pdf"), FieldValueError);
  assert.throws(() => parseFieldValue(fileField("custom.cert"), ""), FieldValueError);
  const note = field("custom.note", { sensitivity: "PERSONAL", conditions: [cond("custom.cert", "IS_ANSWERED")] });
  assert.match(validateConfig(config([fileField("custom.cert"), note])).map((p) => p.message).join(), /لا يُعتمد على حقل الملف/);
});

test("a section's documents: verified only once none is pending and every required file field shown has a verified one", () => {
  const cert = fileField("custom.cert", { isRequired: true });
  const extra = fileField("custom.extra");
  const off = fileField("custom.off", { isRequired: true, isEnabled: false });
  const cfg = config([cert, extra, off]);
  const all = new Set(["custom.cert", "custom.extra", "custom.off"]);
  const d = (fieldId: string, reviewStatus: FieldDocument["reviewStatus"], sectionKey = "general"): FieldDocument => ({
    id: `d_${fieldId}_${reviewStatus}`,
    fieldId,
    sectionKey,
    reviewStatus,
    sensitivity: "PERSONAL",
    uploadedAt: new Date("2026-12-01T10:00:00Z"),
    expiresOn: null,
  });
  const state = (docs: FieldDocument[], shown: ReadonlySet<string> = all) => {
    const s = sectionDocumentsState(cfg, "general", docs, shown);
    return { ready: s.ready, pending: s.pending, unverified: s.unverified.map((f) => f.key), fields: s.fields.map((f) => f.key) };
  };
  // A disabled field isn't in force: neither listed nor required.
  assert.deepEqual(state([]), { ready: false, pending: 0, unverified: ["custom.cert"], fields: ["custom.cert", "custom.extra"] });
  assert.deepEqual(state([d(cert.id, "PENDING")]), { ready: false, pending: 1, unverified: ["custom.cert"], fields: ["custom.cert", "custom.extra"] });
  assert.equal(state([d(cert.id, "REJECTED")]).ready, false);
  assert.equal(state([d(cert.id, "VERIFIED")]).ready, true);
  // A pending document of an optional field still waits for review.
  assert.deepEqual(state([d(cert.id, "VERIFIED"), d(extra.id, "PENDING")]).pending, 1);
  // Any field defined in the section counts, even one no longer in force (the database checks the same).
  assert.equal(state([d(cert.id, "VERIFIED"), d(off.id, "PENDING")]).ready, false);
  // Documents of another section don't.
  assert.equal(state([d(cert.id, "VERIFIED"), d("id_custom.elsewhere", "PENDING", "scouting")]).ready, true);
  // A required field hidden by its conditions isn't asked for.
  assert.equal(state([], new Set(["custom.extra"])).ready, true);
});
