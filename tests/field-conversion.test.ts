import { test } from "node:test";
import assert from "node:assert/strict";
import type { ConfigField, ProfileConfig } from "../src/modules/registry/config";
import { configChanges } from "../src/modules/registry/config-changes";
import { convertValue, displayValue, hasValue, keptLimits, normalizeText, plannedOptions, readDate, readDateTime } from "../src/modules/registry/field-conversion";

// Changing a field's type (increment 13d): each value converted on its own,
// with the target's own checks, nothing guessed; and what changed between
// two versions of the form.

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
const option = (key: string, labelAr: string, isActive = true, labelEn: string | null = null) => ({ id: `o_${key}`, key, labelAr, labelEn, order: 0, isActive });
const text = (over: Partial<ConfigField> = {}) => field("custom.old", over);
const to = (dataType: ConfigField["dataType"], over: Partial<ConfigField> = {}) => field("custom.old_v2", { dataType, ...over });

test("13d: dates are read year first or day first (12/3/2015 is 12 March), with Arabic digits; nothing else", () => {
  assert.equal(readDate("2015-03-12"), "2015-03-12");
  assert.equal(readDate("2015/3/12"), "2015-03-12");
  assert.equal(readDate("12/3/2015"), "2015-03-12");
  assert.equal(readDate("12-03-2015"), "2015-03-12");
  assert.equal(readDate("١٢/٣/٢٠١٥"), "2015-03-12");
  assert.equal(readDate("12.3.2015"), "2015-03-12");
  assert.equal(readDate("March 2015"), null);
  assert.equal(readDate("12/3/15"), null, "a two-digit year is not guessed");
  assert.equal(readDateTime("12/3/2015 9:05"), "2015-03-12T09:05");
  assert.equal(readDateTime("2015-03-12T18:30"), "2015-03-12T18:30");
  assert.equal(readDateTime("12/3/2015"), null);
  assert.equal(normalizeText("  ١٢٫٥   كغ "), "12.5 كغ");
});

test("13d: text to numbers and dates, with the target's checks; what doesn't read is null", () => {
  const n = to("INTEGER", { minNumber: "0", maxNumber: "100" });
  assert.deepEqual(convertValue(text(), n, ["42"]), ["42"]);
  assert.deepEqual(convertValue(text(), n, ["٤٢"]), ["42"]);
  assert.deepEqual(convertValue(text(), n, ["12.0"]), ["12"], "a whole number written with decimals");
  assert.equal(convertValue(text(), n, ["12.5"]), null);
  assert.equal(convertValue(text(), n, ["150"]), null, "outside the target's limits");
  assert.equal(convertValue(text(), n, ["about 40"]), null);
  assert.deepEqual(convertValue(text(), to("DECIMAL"), ["١٢٫٥"]), ["12.5"]);
  assert.deepEqual(convertValue(text(), to("DATE"), ["12/3/2015"]), ["2015-03-12"]);
  assert.equal(convertValue(text(), to("DATE"), ["31/2/2015"]), null, "no such day");
  assert.deepEqual(convertValue(text(), to("DATETIME"), ["12/3/2015 09:30"]), ["2015-03-12T09:30"]);
  assert.equal(convertValue(text(), to("INTEGER"), []), null, "nothing stored, nothing converted");
});

test("13d: numbers and dates to text keep what was stored; dates move between date and date-time", () => {
  const date = text({ dataType: "DATE" });
  const at = text({ dataType: "DATETIME" });
  assert.deepEqual(convertValue(text({ dataType: "INTEGER" }), to("TEXT"), ["42"]), ["42"]);
  assert.deepEqual(convertValue(date, to("TEXT"), ["2015-03-12"]), ["2015-03-12"]);
  assert.deepEqual(convertValue(date, to("DATETIME"), ["2015-03-12"]), ["2015-03-12T00:00"]);
  assert.deepEqual(convertValue(at, to("DATE"), ["2015-03-12T18:30"]), ["2015-03-12"]);
  assert.deepEqual(convertValue(at, to("TEXT"), ["2015-03-12T18:30"]), ["2015-03-12 18:30"]);
  assert.equal(convertValue(text(), to("TEXT", { maxLength: 3 }), ["longer"]), null, "the target's length");
  assert.equal(convertValue(text(), to("EMAIL"), ["not an address"]), null);
});

test("13d: yes-no answers read «نعم» / «لا» (and yes / no), nothing else", () => {
  const answer = to("ANSWER");
  assert.deepEqual(convertValue(text(), answer, ["نعم"]), ["YES"]);
  assert.deepEqual(convertValue(text(), answer, [" No "]), ["NO"]);
  assert.equal(convertValue(text(), answer, ["ربما"]), null);
  const fromAnswer = text({ dataType: "ANSWER" });
  assert.deepEqual(convertValue(fromAnswer, to("TEXT"), ["YES"]), ["نعم"]);
  assert.equal(convertValue(fromAnswer, to("TEXT"), ["NOT_PROVIDED"]), null, "«not provided» is no value");
  assert.equal(hasValue(fromAnswer, ["NOT_PROVIDED"]), false);
  const select = to("SINGLE_SELECT", { options: plannedOptions(fromAnswer, "SINGLE_SELECT", null).map((o) => option(o.key, o.labelAr)) });
  assert.deepEqual(convertValue(fromAnswer, select, ["NO"]), ["no"]);
  assert.equal(convertValue(fromAnswer, select, ["UNKNOWN"]), null, "«لا أعرف» is no option");
});

test("13d: selects: by option name (Arabic, English or key), active options only; a multiple choice from its parts", () => {
  const sizes = [option("s", "صغير", true, "Small"), option("m", "وسط"), option("l", "كبير", false)];
  const single = to("SINGLE_SELECT", { options: sizes });
  assert.deepEqual(convertValue(text(), single, ["وسط"]), ["m"]);
  assert.deepEqual(convertValue(text(), single, ["small"]), ["s"]);
  assert.equal(convertValue(text(), single, ["كبير"]), null, "an inactive option");
  assert.equal(convertValue(text(), single, ["متوسط"]), null);
  const multi = to("MULTI_SELECT", { options: sizes });
  assert.deepEqual(convertValue(text(), multi, ["صغير، وسط"]), ["s", "m"]);
  assert.deepEqual(convertValue(text(), multi, ["صغير; صغير"]), ["s"]);
  assert.equal(convertValue(text(), multi, ["صغير، ضخم"]), null, "every part must be an option");
  // From a select: by its options' names; a single choice needs one.
  const old = text({ dataType: "MULTI_SELECT", options: [option("a", "صغير"), option("b", "وسط")] });
  assert.deepEqual(convertValue(old, single, ["b"]), ["m"]);
  assert.equal(convertValue(old, single, ["a", "b"]), null);
  assert.deepEqual(convertValue(old, to("TEXT"), ["a", "b"]), ["صغير، وسط"]);
});

test("13d: the new select's options: the old options (keys too), yes / no, or the values stored, most frequent first", () => {
  const old = text({ dataType: "SINGLE_SELECT", options: [option("x", "س"), option("y", "ص", false)] });
  assert.deepEqual(
    plannedOptions(old, "MULTI_SELECT", null).map((o) => [o.key, o.labelAr, o.isActive]),
    [
      ["x", "س", true],
      ["y", "ص", false],
    ],
  );
  assert.deepEqual(
    plannedOptions(text({ dataType: "ANSWER" }), "SINGLE_SELECT", null).map((o) => o.key),
    ["yes", "no"],
  );
  const stored = [["وسط"], ["صغير"], ["وسط "], ["VSAT"], ["vsat"], ["وسط"]];
  assert.deepEqual(
    plannedOptions(text(), "SINGLE_SELECT", stored).map((o) => [o.key, o.labelAr]),
    [
      ["o1", "وسط"],
      ["o2", "VSAT"],
      ["o3", "صغير"],
    ],
  );
  assert.deepEqual(
    plannedOptions(text(), "MULTI_SELECT", [["أ، ب"], ["ب"]]).map((o) => o.labelAr),
    ["ب", "أ"],
  );
  assert.deepEqual(plannedOptions(text(), "SINGLE_SELECT", null), [], "values not read: no options from them");
  assert.deepEqual(plannedOptions(text(), "INTEGER", stored), []);
});

test("13d: limits are kept only between numbers, or between texts", () => {
  const n = text({ dataType: "INTEGER", minNumber: "1", maxNumber: "9", minLength: null });
  assert.deepEqual(keptLimits(n, "DECIMAL"), { minNumber: "1", maxNumber: "9", minLength: null, maxLength: null });
  assert.deepEqual(keptLimits(n, "TEXT"), { minNumber: null, maxNumber: null, minLength: null, maxLength: null });
  assert.deepEqual(keptLimits(text({ maxLength: 50 }), "LONG_TEXT"), { minNumber: null, maxNumber: null, minLength: null, maxLength: 50 });
});

test("13d: a value as a person reads it: options by name, dates in words, yes-no in Arabic", () => {
  assert.equal(displayValue(text({ dataType: "DATE" }), ["2015-03-12"]), "12 آذار 2015");
  assert.equal(displayValue(text({ dataType: "DATETIME" }), ["2015-03-12T09:30"]), "12 آذار 2015 09:30");
  assert.equal(displayValue(text({ dataType: "ANSWER" }), ["NO"]), "لا");
  assert.equal(displayValue(text({ dataType: "MULTI_SELECT", options: [option("a", "أ"), option("b", "ب")] }), ["a", "b"]), "أ، ب");
});

function version(fields: ConfigField[], sections: Partial<ProfileConfig["sections"][number]>[] = []): ProfileConfig {
  return {
    versionId: "v",
    number: 2,
    status: "DRAFT",
    sections: [
      { id: "s_general", key: "general", isCore: true, labelAr: "معلومات عامة", labelEn: null, descriptionAr: "", order: 90, isEnabled: true, categories: [] },
      ...sections.map((s, i) => ({ id: `s${i}`, key: `custom_${i + 1}`, isCore: false, labelAr: "قسم", labelEn: null, descriptionAr: "", order: 100 + i, isEnabled: true, categories: [], ...s })),
    ],
    fields,
  };
}
const ctx = { roles: [{ id: "r1", nameAr: "أمين السرّ" }], stages: [{ id: "st1", labelAr: "الكشافة" }] };

test("13d: what changed: nothing, then one sentence per change, by section in the newer order", () => {
  const before = version([field("custom.size", { labelAr: "المقاس" }), field("custom.club", { labelAr: "النادي", dataType: "SINGLE_SELECT", options: [option("a", "أ"), option("b", "ب")] })]);
  assert.deepEqual(configChanges(before, before, ctx), []);
  const after = version(
    [
      field("custom.size", { labelAr: "مقاس القميص", isRequired: true, isEnabled: false, accessRules: [{ roleId: "r1", access: "VIEW" }] }),
      field("custom.club", {
        labelAr: "النادي",
        dataType: "SINGLE_SELECT",
        options: [option("a", "أ", false), option("b", "باء"), option("c", "ج")],
        categories: [{ kind: "STAGE", stageId: "st1" }],
      }),
      field("custom.size_v2", { labelAr: "مقاس القميص", dataType: "SINGLE_SELECT", convertedFromKey: "custom.size", options: [option("o1", "وسط")] }),
    ],
    [{ labelAr: "قسم جديد" }],
  );
  const changes = configChanges(before, after, ctx);
  assert.deepEqual(
    changes.map((s) => s.key),
    ["general", "custom_1"],
  );
  const general = changes[0].changes;
  assert.ok(general.includes("«مقاس القميص»: تغيّر اسمه (كان «المقاس»)."));
  assert.ok(general.includes("«مقاس القميص»: عُطّل، وحلّ محلّه حقل جديد من نوع «اختيار واحد» (تبقى قيمه المحفوظة)."));
  assert.ok(general.includes("«مقاس القميص»: صار مطلوبًا."));
  assert.ok(general.some((c) => c.startsWith("«مقاس القميص»: صار يقتصر على أدوار: يطّلع عليه أمين السرّ")));
  assert.ok(general.includes("«النادي»: عُطّل الخيار «أ» (تبقى الإجابات المحفوظة به)."));
  assert.ok(general.includes("«النادي»: أُعيدت تسمية الخيار «ب» إلى «باء»."));
  assert.ok(general.includes("«النادي»: أُضيف الخيار «ج»."));
  assert.ok(general.some((c) => c.startsWith("«النادي»: صار يُطلب من:") && c.includes("الكشافة")));
  assert.ok(general.some((c) => c.includes("حقل جديد (اختيار واحد) بدل «مقاس القميص» (نص قصير)")));
  assert.deepEqual(changes[1].changes, ["قسم جديد."]);
  // A field gone from the newer version is named.
  assert.deepEqual(configChanges(before, version([before.fields[0]]), ctx)[0].changes, ["«النادي»: لم يعد في الاستمارة."]);
});
