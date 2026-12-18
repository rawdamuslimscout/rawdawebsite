import type { ConditionOperator, FieldDataType } from "@prisma/client";
import { CORE_CONDITION_SOURCES, HIDDEN_TOGETHER, HIDEABLE_CORE_KEYS, liveFields, SENSITIVITY_RANK, type ConfigField, type ProfileConfig } from "./config";
import { defaultAnswer, parseDefault } from "./field-values";

/**
 * Validation of a configuration before it is published (03 §4). Pure: the
 * same checks run when a condition is saved and on the whole draft. Each
 * problem names the field and says what to fix, in Arabic.
 */

export type ConfigProblem = { fieldKey: string | null; message: string };

const ANSWER_VALUES = ["YES", "NO", "UNKNOWN", "NOT_PROVIDED"];

/** The operators that suit a source field, and the values it may be compared with. */
export function conditionSourceRules(source: Pick<ConfigField, "key" | "dataType" | "options">): { operators: ConditionOperator[]; values: string[] } {
  const core = CORE_CONDITION_SOURCES[source.key];
  const type: FieldDataType = source.dataType;
  if (type === "ANSWER") return { operators: ["IS_YES", "IS_NO", "IS_ANSWERED", "EQUALS", "NOT_EQUALS", "IN"], values: ANSWER_VALUES };
  if (type === "SINGLE_SELECT" || type === "MULTI_SELECT") {
    return { operators: ["EQUALS", "NOT_EQUALS", "IN", "IS_ANSWERED"], values: core ?? source.options.map((o) => o.key) };
  }
  return { operators: ["IS_ANSWERED"], values: [] };
}

/** Problems of one field's conditions within a configuration. */
export function conditionProblems(config: ProfileConfig, target: ConfigField, conditions: ConfigField["conditions"]): ConfigProblem[] {
  const problems: ConfigProblem[] = [];
  const say = (message: string) => problems.push({ fieldKey: target.key, message: `«${target.labelAr}»: ${message}` });
  const live = new Set(liveFields(config).map((f) => f.key));
  const sectionOrder = (key: string) => config.sections.find((s) => s.key === key)?.order ?? Number.MAX_SAFE_INTEGER;
  if (target.source !== "CUSTOM" && conditions.length) say("الشروط تُضاف للحقول المضافة فقط؛ شروط الحقول الأساسية ثابتة.");
  for (const c of conditions) {
    const source = config.fields.find((f) => f.key === c.dependsOnKey);
    if (!source) {
      say(`يعتمد على حقل غير موجود (${c.dependsOnKey}).`);
      continue;
    }
    if (source.key === target.key) say("لا يعتمد الحقل على نفسه.");
    if (source.source === "CORE" && !CORE_CONDITION_SOURCES[source.key]) say(`لا يُعتمد على الحقل الأساسي «${source.labelAr}» في الشروط.`);
    // A file field's "value" is its documents, which conditions don't read.
    else if (source.dataType === "FILE") say(`لا يُعتمد على حقل الملف «${source.labelAr}» في الشروط.`);
    if (!live.has(source.key)) say(`يعتمد على حقل معطّل أو في قسم معطّل («${source.labelAr}»).`);
    if (sectionOrder(source.sectionKey) > sectionOrder(target.sectionKey)) say(`يعتمد على حقل في قسم لاحق («${source.labelAr}»): الشرط يكون على حقل في القسم نفسه أو قسم سابق.`);
    if (SENSITIVITY_RANK[source.sensitivity] > SENSITIVITY_RANK[target.sensitivity]) {
      say(`يعتمد على حقل أكثر حساسية («${source.labelAr}»): ظهوره سيكشف تلك البيانات. ارفع حساسية الحقل أو غيّر الشرط.`);
    }
    const rules = conditionSourceRules(source);
    if (!rules.operators.includes(c.operator)) say(`نوع الشرط لا يناسب الحقل «${source.labelAr}».`);
    const needsValues = c.operator === "EQUALS" || c.operator === "NOT_EQUALS" || c.operator === "IN";
    if (needsValues && (!c.values.length || (c.operator !== "IN" && c.values.length !== 1))) say("اختر القيمة التي يُقارن بها الشرط.");
    if (c.values.some((v) => !rules.values.includes(v))) say(`قيمة غير موجودة في خيارات «${source.labelAr}».`);
  }
  return problems;
}

/** Fields whose conditions form a cycle (each would wait for the other). */
export function conditionCycles(config: ProfileConfig): string[] {
  const deps = new Map(config.fields.map((f) => [f.key, f.conditions.map((c) => c.dependsOnKey)]));
  const state = new Map<string, "visiting" | "done">();
  const inCycle = new Set<string>();
  const visit = (key: string, path: string[]) => {
    if (state.get(key) === "done") return;
    if (state.get(key) === "visiting") {
      for (const k of path.slice(path.indexOf(key))) inCycle.add(k);
      return;
    }
    state.set(key, "visiting");
    for (const next of deps.get(key) ?? []) visit(next, [...path, key]);
    state.set(key, "done");
  };
  for (const key of deps.keys()) visit(key, []);
  return [...inCycle];
}

/** Every problem that blocks publishing this configuration. */
export function validateConfig(config: ProfileConfig): ConfigProblem[] {
  const problems: ConfigProblem[] = [];
  for (const f of liveFields(config)) {
    if ((f.dataType === "SINGLE_SELECT" || f.dataType === "MULTI_SELECT") && f.source === "CUSTOM" && !f.options.some((o) => o.isActive)) {
      problems.push({ fieldKey: f.key, message: `«${f.labelAr}»: حقل اختيار بلا خيار فعّال.` });
    }
    if (f.lockedRequired && !f.isRequired) problems.push({ fieldKey: f.key, message: `«${f.labelAr}»: حقل مطلوب دائمًا.` });
    // 13b: a default still fitting the field as it is now (limits, an option since disabled…).
    if (f.defaultValue !== null) {
      let fits = true;
      try {
        fits = parseDefault(f, f.dataType === "MULTI_SELECT" ? defaultAnswer(f) : f.defaultValue) !== null;
      } catch {
        fits = false;
      }
      if (!fits) problems.push({ fieldKey: f.key, message: `«${f.labelAr}»: القيمة الافتراضية لا تناسب الحقل كما هو الآن (نوعه أو حدوده أو خياراته الفعّالة).` });
    }
    problems.push(...conditionProblems(config, f, f.conditions));
  }
  // Official fields (13a): hidden only when nothing else reads them; some only together.
  const live = new Set(liveFields(config).map((f) => f.key));
  for (const f of config.fields) {
    if (f.source === "CORE" && !live.has(f.key) && !HIDEABLE_CORE_KEYS.has(f.key)) {
      problems.push({ fieldKey: f.key, message: `«${f.labelAr}»: حقل أساسي تقرؤه أجزاء أخرى من النظام، فلا يُخفى.` });
    }
  }
  for (const keys of HIDDEN_TOGETHER) {
    const fields = keys.map((k) => config.fields.find((f) => f.key === k)).filter((f): f is ConfigField => !!f);
    const asked = fields.filter((f) => live.has(f.key));
    if (asked.length && asked.length !== fields.length) {
      problems.push({ fieldKey: fields[0].key, message: `${fields.map((f) => `«${f.labelAr}»`).join(" و")}: يُطلبان معًا أو يُخفيان معًا.` });
    }
  }
  const cycles = conditionCycles(config);
  if (cycles.length) {
    const labels = cycles.map((k) => config.fields.find((f) => f.key === k)?.labelAr ?? k);
    problems.push({ fieldKey: cycles[0], message: `شروط دائرية بين الحقول: ${labels.map((l) => `«${l}»`).join("، ")}.` });
  }
  return problems;
}
