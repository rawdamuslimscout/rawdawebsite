import { test } from "node:test";
import assert from "node:assert/strict";
import {
  askedFields,
  forMember,
  hasCategories,
  HIDEABLE_CORE_KEYS,
  inCategories,
  liveFields,
  notAskedCore,
  reviewedSections,
  withoutNotAsked,
  type ConfigField,
  type ProfileConfig,
} from "../src/modules/registry/config";
import { formCategoriesLabel } from "../src/modules/registry/labels";
import { fieldName, formFacts, formView, inFieldOrder, inSectionOrder, isAsked, NOT_ASKED, sectionName } from "../src/modules/registry/form-view";
import { conditionCycles, validateConfig } from "../src/modules/registry/config-rules";
import { conditionHolds, defaultAnswer, FieldValueError, parseDefault, parseFieldValue, shownFields } from "../src/modules/registry/field-values";
import { liveShown, type LiveRules } from "../src/modules/registry/conditions";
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
    convertedFromKey: null,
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
    defaultValue: null,
    categories: [],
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
      { id: "s_personal", key: "personal", isCore: true, labelAr: "شخصية", labelEn: null, descriptionAr: "", order: 10, isEnabled: true, categories: [] },
      { id: "s_general", key: "general", isCore: true, labelAr: "عامة", labelEn: null, descriptionAr: "", order: 90, isEnabled: true, categories: [] },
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

// Increment 13a (13-form-builder-2.md §1): the official form as the troop names it.

test("13a: the form view names, orders and tells what the form no longer asks", () => {
  const c = config([
    field("member.placeOfBirth", { source: "CORE", sectionId: "s_personal", sectionKey: "personal", labelAr: "محلّ الولادة", order: 20, isEnabled: false }),
    field("member.gender", { source: "CORE", sectionId: "s_personal", sectionKey: "personal", labelAr: "الجنس", order: 10 }),
    field("general.hobbies", { source: "CORE", labelAr: "الهوايات", order: 10 }),
  ]);
  // loadConfig sorts by section, then order; the helpers keep that order.
  c.fields.sort((a, b) => (a.sectionKey === b.sectionKey ? a.order - b.order : a.sectionKey === "personal" ? -1 : 1));
  const view = formView(c);
  assert.equal(fieldName(view, "member.placeOfBirth"), "محلّ الولادة");
  assert.equal(fieldName(view, "custom.unknown", "اسم"), "اسم");
  assert.equal(sectionName(view, "general"), "عامة");
  assert.equal(isAsked(view, "member.placeOfBirth"), false);
  assert.equal(isAsked(view, "member.gender"), true);
  assert.equal(isAsked(view, "not.a.field"), true, "nothing hides a key the form doesn't know");
  assert.deepEqual(
    inFieldOrder(view, ["general.hobbies", "page.own", "member.placeOfBirth", "member.gender"], (k) => (k.startsWith("page.") ? null : k)),
    ["member.gender", "member.placeOfBirth", "general.hobbies", "page.own"],
  );
  assert.deepEqual(inSectionOrder(view, ["general", "personal"]), ["personal", "general"]);

  // A field no longer asked: shown only with a value, marked; asked fields always, empty or not.
  const facts = formFacts(view, [
    { key: "member.placeOfBirth", value: null as string | null },
    { key: "member.gender", value: null },
  ]);
  assert.deepEqual(facts, [{ key: "member.gender", label: "الجنس", value: null }]);
  const kept = formFacts(view, [{ key: "member.placeOfBirth", value: "بيروت" }]);
  assert.deepEqual(kept, [{ key: "member.placeOfBirth", label: `محلّ الولادة (${NOT_ASKED})`, value: "بيروت" }]);
  assert.equal(formFacts(view, [{ key: "member.placeOfBirth", value: "  " }]).length, 0, "a blank string is no value");
  assert.equal(formFacts(view, [{ key: "member.placeOfBirth", has: true, value: "x" }]).length, 1);
});

test("13a: only the fields nothing else reads may be hidden; «هل يعمل حاليًا؟» and the current job only together", () => {
  assert.equal(HIDEABLE_CORE_KEYS.size, 14);
  for (const key of ["member.fullName", "member.gender", "member.dateOfBirth", "family.fatherPhone", "family.motherPhone", "member.previousTroop", "member.identityDocument"]) {
    assert.equal(HIDEABLE_CORE_KEYS.has(key), false, key);
  }
  for (const key of ["education.entries", "residence.currentAddress", "emergency.contacts", "health.bloodType", "scouting.ranks", "leadership.studies"]) {
    assert.equal(HIDEABLE_CORE_KEYS.has(key), false, key);
  }
  const core = (key: string, isEnabled: boolean, section = "personal") =>
    field(key, { source: "CORE", sectionId: `s_${section}`, sectionKey: section, isEnabled, sensitivity: "PERSONAL", floor: "PERSONAL" });
  assert.deepEqual(validateConfig(config([core("member.placeOfBirth", false)])), []);
  const fixed = validateConfig(config([core("member.gender", false)]));
  assert.equal(fixed.length, 1);
  assert.match(fixed[0].message, /لا يُخفى/);
  const apart = validateConfig(config([core("member.isEmployed", false), core("employment.currentJob", true)]));
  assert.equal(apart.length, 1);
  assert.match(apart[0].message, /معًا/);
  assert.deepEqual(validateConfig(config([core("member.isEmployed", false), core("employment.currentJob", false)])), []);
  assert.deepEqual(notAskedCore(config([core("member.isEmployed", false), core("member.email", true)])), new Set(["member.isEmployed"]));

  // A condition on a field no longer asked blocks publishing (its source must be shown, D65).
  const marital = field("member.maritalStatus", { source: "CORE", sectionId: "s_personal", sectionKey: "personal", dataType: "SINGLE_SELECT", isEnabled: false, sensitivity: "PERSONAL" });
  const spouse = field("custom.spouse", { sectionId: "s_personal", sectionKey: "personal", sensitivity: "PERSONAL", conditions: [cond("member.maritalStatus", "EQUALS", ["MARRIED"])] });
  assert.ok(validateConfig(config([marital, spouse])).some((p) => p.fieldKey === "custom.spouse"));
});

test("13a: a form's inputs of fields no longer asked are dropped, the others kept", () => {
  const data = { memberId: "m", placeOfBirth: "", maritalStatus: null, personalPhone: "1", personalPhoneSource: "OWN", fatherPhone: "2", nationalityId: "n", nationalityOther: "x" };
  assert.deepEqual(withoutNotAsked(data, new Set(["member.placeOfBirth", "member.personalPhone", "member.nationality"])), {
    memberId: "m",
    maritalStatus: null,
    fatherPhone: "2",
  });
  assert.deepEqual(withoutNotAsked(data, new Set()), data);
  // The parents' phones can't be hidden: nothing drops them.
  assert.equal("fatherPhone" in withoutNotAsked(data, new Set(["family.fatherPhone"])), true);
});

test("13b: a default is a value of its field, kept in the form's own format; «unknown», files and official fields take none", () => {
  assert.equal(parseDefault(field("custom.t"), "  مرحبا "), "مرحبا");
  assert.equal(parseDefault(field("custom.t"), ""), null);
  assert.equal(parseDefault(field("custom.n", { dataType: "INTEGER", minNumber: "0", maxNumber: "9" }), "3"), "3");
  assert.throws(() => parseDefault(field("custom.n", { dataType: "INTEGER", maxNumber: "9" }), "12"), FieldValueError);
  assert.equal(parseDefault(field("custom.d", { dataType: "DATE" }), "2026-09-01"), "2026-09-01");
  assert.equal(parseDefault(field("custom.dt", { dataType: "DATETIME" }), "2026-09-01T08:30"), "2026-09-01T08:30");
  assert.equal(parseDefault(field("custom.a", { dataType: "ANSWER" }), "NO"), "NO");
  assert.throws(() => parseDefault(field("custom.a", { dataType: "ANSWER" }), "UNKNOWN"), FieldValueError);
  const select = { options: [option("s"), option("m"), option("old", false)] };
  assert.equal(parseDefault(field("custom.s", { dataType: "SINGLE_SELECT", ...select }), "m"), "m");
  assert.throws(() => parseDefault(field("custom.s", { dataType: "SINGLE_SELECT", ...select }), "old"), FieldValueError, "never an inactive option");
  assert.equal(parseDefault(field("custom.ms", { dataType: "MULTI_SELECT", ...select }), ["m", "s", "m"]), "m,s");
  assert.equal(parseDefault(field("custom.ms", { dataType: "MULTI_SELECT", ...select }), []), null);
  assert.throws(() => parseDefault(field("custom.f", { dataType: "FILE" }), "x"), FieldValueError);
  assert.throws(() => parseDefault(field("member.placeOfBirth", { source: "CORE" }), "x"), FieldValueError);
  assert.deepEqual(defaultAnswer({ dataType: "MULTI_SELECT", defaultValue: "m,s" }), ["m", "s"]);
  assert.deepEqual(defaultAnswer({ dataType: "TEXT", defaultValue: "a,b" }), ["a,b"]);
  assert.deepEqual(defaultAnswer({ dataType: "TEXT", defaultValue: null }), []);
  // Checked again before publishing: an option since disabled blocks it.
  const problems = validateConfig(config([field("custom.s", { dataType: "SINGLE_SELECT", options: [option("m", false)], defaultValue: "m" })]));
  assert.ok(problems.some((p) => p.fieldKey === "custom.s" && p.message.includes("القيمة الافتراضية")));
});

test("13b: the browser's rule shows the same fields as the server's, a condition outside the form decided beforehand", () => {
  const fields = [
    field("custom.employed", { dataType: "ANSWER" }),
    field("custom.employer", { conditions: [cond("custom.employed", "IS_YES")] }),
    field("custom.shift", { conditions: [cond("custom.employer", "IS_ANSWERED")] }),
    field("custom.loop1", { conditions: [cond("custom.loop2", "IS_ANSWERED")] }),
    field("custom.loop2", { conditions: [cond("custom.loop1", "IS_ANSWERED")] }),
  ];
  const rules: LiveRules = Object.fromEntries(
    fields.map((f) => [f.key, { fixed: true, live: f.conditions.map((c) => ({ source: c.dependsOnKey, operator: c.operator, values: c.values })) }]),
  );
  for (const answers of [
    { "custom.employed": ["YES"], "custom.employer": ["شركة"], "custom.loop1": ["x"], "custom.loop2": ["y"] },
    { "custom.employed": ["NO"], "custom.employer": ["شركة"] },
    { "custom.employed": ["YES"], "custom.employer": [] },
    {},
  ] as Record<string, string[]>[]) {
    const server = shownFields(fields, new Map(Object.entries(answers)));
    const browser = liveShown(rules, (k) => answers[k] ?? []);
    assert.deepEqual([...browser].sort(), [...server].sort(), JSON.stringify(answers));
  }
  // A condition on a source outside the form: decided when the form is built.
  const outside: LiveRules = { "custom.x": { fixed: false, live: [] }, "custom.y": { fixed: true, live: [{ source: "custom.x", operator: "IS_ANSWERED", values: [] }] } };
  assert.deepEqual([...liveShown(outside, () => ["a"])], [], "hidden with the source it depends on");
});

test("13c: categories combine with «or», none asks everyone, and a member without a unit has no stage", () => {
  const leaders = { kind: "LEADERS" as const, stageId: null };
  const cubs = { kind: "STAGE" as const, stageId: "stg_cubs" };
  const scout = { stageId: "stg_scouts", leader: false };
  const leader = { stageId: null, leader: true };
  const cub = { stageId: "stg_cubs", leader: false };
  const nobody = { stageId: null, leader: false };
  assert.equal(inCategories([], nobody), true);
  assert.equal(inCategories([leaders], leader), true);
  assert.equal(inCategories([leaders], cub), false);
  assert.equal(inCategories([cubs], cub), true);
  assert.equal(inCategories([cubs], scout), false);
  assert.equal(inCategories([cubs], nobody), false);
  assert.equal(inCategories([leaders, cubs], cub), true);
  assert.equal(inCategories([leaders, cubs], leader), true);
  assert.equal(inCategories([leaders, cubs], scout), false);
  assert.equal(formCategoriesLabel([leaders, cubs], [{ id: "stg_cubs", labelAr: "الجراميز والزهرات" }]), "القادة، الجراميز والزهرات");
  assert.equal(formCategoriesLabel([], []), "");
});

test("13c: outside its categories a section or field is not asked of the member, and a source not asked counts as unanswered", () => {
  const base = config([
    field("general.club", { categories: [{ kind: "STAGE", stageId: "stg_rovers" }] }),
    field("general.plain"),
    field("custom.employed", { dataType: "ANSWER", sectionId: "s_personal", sectionKey: "personal", categories: [{ kind: "LEADERS", stageId: null }] }),
    field("custom.employer", { sectionId: "s_personal", sectionKey: "personal", conditions: [cond("custom.employed", "IS_YES")] }),
  ]);
  assert.equal(hasCategories(base), true);
  const plain = config([field("general.plain")]);
  assert.equal(hasCategories(plain), false);
  assert.equal(forMember(plain, { stageId: null, leader: false }), plain, "no categories: the same configuration");

  // A rover leader is asked everything, unchanged.
  assert.deepEqual(forMember(base, { stageId: "stg_rovers", leader: true }), base);

  // A scout who doesn't lead: the club and the employment question aren't asked.
  const scout = forMember(base, { stageId: "stg_scouts", leader: false });
  assert.deepEqual(
    scout.fields.filter((f) => f.outside).map((f) => f.key),
    ["general.club", "custom.employed"],
  );
  assert.deepEqual(liveFields(scout).map((f) => f.key).sort(), ["custom.employer", "general.plain"]);
  const answers = new Map([["custom.employed", ["YES"]], ["custom.employer", ["مكتبة"]], ["general.club", ["x"]]]);
  assert.deepEqual([...shownFields(askedFields(scout), answers)].sort(), ["general.plain"], "a source not asked: its dependants are hidden");
  assert.deepEqual([...shownFields(liveFields(scout), answers)].sort(), ["custom.employer", "general.plain"], "(why askedFields: a missing source counts as shown)");

  // A whole section outside: its fields are outside too, and it has nothing to review.
  const limited = { ...base, sections: base.sections.map((s) => (s.key === "general" ? { ...s, categories: [{ kind: "LEADERS" as const, stageId: null }] } : s)) };
  const view = forMember(limited, { stageId: "stg_rovers", leader: false });
  assert.deepEqual(view.sections.filter((s) => s.outside).map((s) => s.key), ["general"]);
  assert.equal(view.fields.find((f) => f.key === "general.plain")!.outside, true);
  assert.deepEqual(reviewedSections(view).map((s) => s.key), ["personal"], "general: nothing to review; personal still asks the employer (a condition decides per answer, as in 13a)");
  assert.deepEqual(reviewedSections(forMember(limited, { stageId: "stg_rovers", leader: true })).map((s) => s.key), ["personal", "general"]);
});
