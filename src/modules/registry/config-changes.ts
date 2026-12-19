import type { ConfigCategory, ConfigField, ConfigSection, ProfileConfig } from "./config";
import { defaultAnswer } from "./field-values";
import { displayValue } from "./field-conversion";
import { ANSWER_LABELS, FIELD_TYPE_LABELS, GENDER_LABELS, MARITAL_STATUS_LABELS, OPERATOR_LABELS, SENSITIVITY_LABELS, formCategoriesLabel } from "./labels";

/**
 * What changed from one version of the form to the next (increment 13d,
 * 13-form-builder-2.md §4): per section, in the newer version's order, one
 * sentence per change: names, order, fields asked or hidden, required rules,
 * accepted answers, sensitivity, options, conditions, access, categories,
 * default values, and the fields that replace another with a new type.
 * Configuration only: never a member's value. Pure.
 */

export type ChangeContext = {
  /** To name the roles of access rules. */
  roles: readonly { id: string; nameAr: string }[];
  /** To name the stages of categories. */
  stages: readonly { id: string; labelAr: string }[];
};

export type SectionChanges = { key: string; labelAr: string; changes: string[] };

/** The values of the official fields a condition may compare with. */
const CORE_VALUES: Record<string, Record<string, string>> = {
  "member.gender": GENDER_LABELS,
  "member.maritalStatus": MARITAL_STATUS_LABELS,
  "member.isEmployed": ANSWER_LABELS,
};

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const categoryKeys = (c: readonly ConfigCategory[]) => c.map((x) => `${x.kind}|${x.stageId ?? ""}`).sort();

function categoriesSentence(c: readonly ConfigCategory[], ctx: ChangeContext) {
  return c.length ? `صار يُطلب من: ${formCategoriesLabel([...c], [...ctx.stages])}.` : "صار يُطلب من كلّ الأعضاء.";
}

/** The conditions as the builder states them. */
function conditionsText(field: ConfigField, config: ProfileConfig): string {
  return field.conditions
    .map((c) => {
      const source = config.fields.find((f) => f.key === c.dependsOnKey);
      const name = (v: string) =>
        CORE_VALUES[c.dependsOnKey]?.[v] ?? (source?.dataType === "ANSWER" ? ANSWER_LABELS[v as keyof typeof ANSWER_LABELS] : undefined) ?? source?.options.find((o) => o.key === v)?.labelAr ?? v;
      const values = c.values.map(name).join(" أو ");
      return `«${source?.labelAr ?? c.dependsOnKey}» ${OPERATOR_LABELS[c.operator]}${values ? ` ${values}` : ""}`;
    })
    .join("، و");
}

function accessText(field: ConfigField, ctx: ChangeContext): string {
  if (!field.accessRules.length) return "صار يطّلع عليه ويعدّله كلّ من تسمح له أدواره بحساسيته.";
  const names = (access: "VIEW" | "EDIT") =>
    field.accessRules
      .filter((r) => r.access === access)
      .map((r) => ctx.roles.find((x) => x.id === r.roleId)?.nameAr ?? "دور")
      .join("، ");
  const view = names("VIEW");
  const edit = names("EDIT");
  return `صار يقتصر على أدوار: ${[view && `يطّلع عليه ${view}`, edit && `يعدّله ${edit}`].filter(Boolean).join("؛ ")}.`;
}

function sectionChanges(before: ConfigSection | undefined, after: ConfigSection, ctx: ChangeContext): string[] {
  if (!before) return [`قسم جديد${after.isEnabled ? "" : " (معطّل)"}.`, ...(after.categories.length ? [categoriesSentence(after.categories, ctx)] : [])];
  const out: string[] = [];
  if (before.labelAr !== after.labelAr) out.push(`تغيّر اسمه من «${before.labelAr}» إلى «${after.labelAr}».`);
  if ((before.labelEn ?? "") !== (after.labelEn ?? "")) out.push("تغيّر اسمه بالإنكليزية.");
  if (before.descriptionAr !== after.descriptionAr) out.push("تغيّر وصفه.");
  if (before.order !== after.order) out.push("تغيّر موضعه بين الأقسام.");
  if (before.isEnabled !== after.isEnabled) out.push(after.isEnabled ? "فُعّل." : "عُطّل.");
  if (!same(categoryKeys(before.categories), categoryKeys(after.categories))) out.push(categoriesSentence(after.categories, ctx));
  return out;
}

function fieldChanges(before: ConfigField | undefined, after: ConfigField, from: ProfileConfig, to: ProfileConfig, ctx: ChangeContext): string[] {
  const name = `«${after.labelAr}»`;
  const out: string[] = [];
  const say = (text: string) => out.push(`${name}: ${text}`);
  if (!before) {
    const replaced = after.convertedFromKey ? (to.fields.find((f) => f.key === after.convertedFromKey) ?? from.fields.find((f) => f.key === after.convertedFromKey)) : null;
    say(
      `حقل جديد (${FIELD_TYPE_LABELS[after.dataType]})${replaced ? ` بدل «${replaced.labelAr}» (${FIELD_TYPE_LABELS[replaced.dataType]})، تُنقل إليه قيمه بعد النشر` : ""}${after.isEnabled ? "" : "، معطّل"}${after.isRequired && after.isEnabled ? "، مطلوب" : ""}.`,
    );
    if (after.conditions.length) say(`يظهر عندما: ${conditionsText(after, to)}.`);
    if (after.accessRules.length) say(accessText(after, ctx));
    if (after.categories.length) say(categoriesSentence(after.categories, ctx));
    if (after.defaultValue !== null) say(`قيمته الافتراضية: ${displayValue(after, defaultAnswer(after))}.`);
    return out;
  }
  if (before.labelAr !== after.labelAr) say(`تغيّر اسمه (كان «${before.labelAr}»).`);
  if ((before.labelEn ?? "") !== (after.labelEn ?? "")) say("تغيّر اسمه بالإنكليزية.");
  if (before.helpAr !== after.helpAr) say("تغيّر شرحه.");
  if (before.order !== after.order) say("تغيّر موضعه.");
  if (before.isEnabled !== after.isEnabled) {
    if (after.source === "CORE") say(after.isEnabled ? "عاد يُطلب." : "لم يعد يُطلب (أُخفي، وتبقى قيمه المحفوظة).");
    else {
      // Disabled because a new field of another type replaces it (13d): said here too.
      const by = after.isEnabled ? undefined : to.fields.find((f) => f.convertedFromKey === after.key && !from.fields.some((x) => x.key === f.key));
      say(after.isEnabled ? "فُعّل." : by ? `عُطّل، وحلّ محلّه حقل جديد من نوع «${FIELD_TYPE_LABELS[by.dataType]}» (تبقى قيمه المحفوظة).` : "عُطّل (تبقى قيمه المحفوظة).");
    }
  }
  if (before.isRequired !== after.isRequired) say(after.isRequired ? "صار مطلوبًا." : "لم يعد مطلوبًا.");
  if (before.allowUnknown !== after.allowUnknown) say(after.allowUnknown ? "صار يقبل «غير معروف»." : "لم يعد يقبل «غير معروف».");
  if (before.allowNotApplicable !== after.allowNotApplicable) say(after.allowNotApplicable ? "صار يقبل «لا ينطبق»." : "لم يعد يقبل «لا ينطبق».");
  if (before.sensitivity !== after.sensitivity) say(`تغيّرت حساسيته من «${SENSITIVITY_LABELS[before.sensitivity]}» إلى «${SENSITIVITY_LABELS[after.sensitivity]}».`);
  if (before.isExportable !== after.isExportable) say(after.isExportable ? "صار يُصدَّر." : "لم يعد يُصدَّر.");
  if (before.displayAs !== after.displayAs) say("تغيّرت طريقة عرض خياراته.");
  if (before.minNumber !== after.minNumber || before.maxNumber !== after.maxNumber || before.minLength !== after.minLength || before.maxLength !== after.maxLength) {
    say("تغيّرت حدوده.");
  }
  if (before.defaultValue !== after.defaultValue) {
    say(after.defaultValue === null ? "أُزيلت قيمته الافتراضية." : `صارت قيمته الافتراضية: ${displayValue(after, defaultAnswer(after))}.`);
  }
  for (const o of after.options) {
    const was = before.options.find((x) => x.key === o.key);
    if (!was) say(`أُضيف الخيار «${o.labelAr}»${o.isActive ? "" : " (معطّل)"}.`);
    else {
      if (was.labelAr !== o.labelAr) say(`أُعيدت تسمية الخيار «${was.labelAr}» إلى «${o.labelAr}».`);
      if (was.isActive !== o.isActive) say(o.isActive ? `فُعّل الخيار «${o.labelAr}».` : `عُطّل الخيار «${o.labelAr}» (تبقى الإجابات المحفوظة به).`);
    }
  }
  const kept = after.options.filter((o) => before.options.some((x) => x.key === o.key)).map((o) => o.key);
  const orderOf = (c: ConfigField) => c.options.filter((o) => kept.includes(o.key)).map((o) => o.key);
  if (!same(orderOf(before), orderOf(after))) say("تغيّر ترتيب الخيارات.");
  const conditionKeys = (f: ConfigField) => f.conditions.map((c) => `${c.dependsOnKey}|${c.operator}|${[...c.values].sort().join(",")}`).sort();
  if (!same(conditionKeys(before), conditionKeys(after))) say(after.conditions.length ? `صار يظهر عندما: ${conditionsText(after, to)}.` : "لم تعد له شروط ظهور: يظهر دائمًا.");
  const ruleKeys = (f: ConfigField) => f.accessRules.map((r) => `${r.roleId}|${r.access}`).sort();
  if (!same(ruleKeys(before), ruleKeys(after))) say(accessText(after, ctx));
  if (!same(categoryKeys(before.categories), categoryKeys(after.categories))) say(categoriesSentence(after.categories, ctx));
  return out;
}

/** The changes from `before` to `after`, per section of `after` that has any, in its order. */
export function configChanges(before: ProfileConfig, after: ProfileConfig, ctx: ChangeContext): SectionChanges[] {
  const out: SectionChanges[] = [];
  for (const section of after.sections) {
    const changes = sectionChanges(
      before.sections.find((s) => s.key === section.key),
      section,
      ctx,
    );
    const fields = after.fields.filter((f) => f.sectionKey === section.key).sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
    for (const f of fields) changes.push(...fieldChanges(before.fields.find((x) => x.key === f.key), f, before, after, ctx));
    for (const f of before.fields.filter((x) => x.sectionKey === section.key && !after.fields.some((y) => y.key === x.key))) changes.push(`«${f.labelAr}»: لم يعد في الاستمارة.`);
    if (changes.length) out.push({ key: section.key, labelAr: section.labelAr, changes });
  }
  return out;
}
