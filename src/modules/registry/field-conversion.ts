import type { ConfigField } from "./config";
import { FieldValueError, parseFieldValue } from "./field-values";
import { ANSWER_LABELS } from "./labels";

/**
 * Converting a custom field's values to another data type (increment 13d,
 * 03-form-builder.md §6, 13-form-builder-2.md §4). Never in place: a new
 * field of the new type replaces the old one, which keeps every original
 * value; each value is converted on its own, shown before it is written, and
 * one that doesn't convert is left for a person. Pure: shared by the
 * wizard's preview and by the service that writes.
 *
 * A value is read as text (an option by its Arabic name, a yes-no answer by
 * «نعم» / «لا», a date as YYYY-MM-DD) and then read again as the new type,
 * with the same checks a form applies (its limits, its active options).
 * Digits may be Arabic-Indic; a date may be written day first (12/3/2015 is
 * 12 March 2015), as in Lebanon. Nothing is guessed beyond that.
 */

/** The types a custom field may be converted from or to: any but files (documents, not values). */
export const CONVERTIBLE_TYPES = ["TEXT", "LONG_TEXT", "INTEGER", "DECIMAL", "DATE", "DATETIME", "PHONE", "EMAIL", "URL", "ANSWER", "SINGLE_SELECT", "MULTI_SELECT"] as const;
export type ConvertibleType = (typeof CONVERTIBLE_TYPES)[number];
export const isConvertible = (type: string): type is ConvertibleType => (CONVERTIBLE_TYPES as readonly string[]).includes(type);

const TEXTS = new Set(["TEXT", "LONG_TEXT", "PHONE", "EMAIL", "URL"]);
const SELECTS = new Set(["SINGLE_SELECT", "MULTI_SELECT"]);
export const isSelect = (type: string) => SELECTS.has(type);

/** Arabic-Indic and Persian digits as ASCII, the Arabic decimal separator as a point, spaces collapsed. */
export function normalizeText(s: string): string {
  return s
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\u066B/g, ".")
    .replace(/\s+/g, " ")
    .trim();
}
const comparable = (s: string) => normalizeText(s).toLowerCase();

/** The words read as a yes-no answer (the answer's own names, and English). */
const YES = new Set(["نعم", "yes", "y"]);
const NO = new Set(["لا", "no", "n"]);

/** Whether a stored answer is a value (a yes-no question "not provided" is none). */
export const hasValue = (field: Pick<ConfigField, "dataType">, answers: readonly string[]) =>
  answers.length > 0 && !(field.dataType === "ANSWER" && answers[0] === "NOT_PROVIDED");

const day = (iso: string) => {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat("ar-LB", { dateStyle: "long", timeZone: "UTC", numberingSystem: "latn" }).format(d);
};

/**
 * A stored value (its answers: option keys, YES / NO, YYYY-MM-DD…) as a
 * person reads it: options by name, a date in words (no doubt about the day
 * and the month), a yes-no answer as «نعم» / «لا».
 */
export function displayValue(field: ConfigField, answers: readonly string[]): string {
  if (isSelect(field.dataType)) return answers.map((k) => field.options.find((o) => o.key === k)?.labelAr ?? k).join("، ");
  const one = answers[0] ?? "";
  if (field.dataType === "ANSWER") return ANSWER_LABELS[one as keyof typeof ANSWER_LABELS] ?? one;
  if (field.dataType === "DATE") return day(one);
  if (field.dataType === "DATETIME") return `${day(one)} ${one.slice(11, 16)}`;
  return one;
}

/** The value as text: options by name, a yes-no answer as «نعم» / «لا», dates as YYYY-MM-DD (HH:MM). */
function asText(field: ConfigField, answers: readonly string[]): string {
  if (isSelect(field.dataType)) return answers.map((k) => field.options.find((o) => o.key === k)?.labelAr ?? k).join("، ");
  const one = answers[0] ?? "";
  if (field.dataType === "ANSWER") return ANSWER_LABELS[one as keyof typeof ANSWER_LABELS] ?? one;
  if (field.dataType === "DATETIME") return one.replace("T", " ");
  return one;
}

/** The parts of a value, for a multiple choice: the chosen options' names, or a text cut at commas («،» or «,») and semicolons. */
function parts(field: ConfigField, answers: readonly string[]): string[] {
  if (isSelect(field.dataType)) return answers.map((k) => field.options.find((o) => o.key === k)?.labelAr ?? k);
  return asText(field, answers)
    .split(/[،,؛;]/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** YYYY-MM-DD from a date written year first or day first (12/3/2015, 12-03-2015, 2015/3/12); null otherwise. */
export function readDate(text: string): string | null {
  const s = normalizeText(text);
  const pad = (n: string) => n.padStart(2, "0");
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  return null;
}

/** YYYY-MM-DDTHH:MM from a date and a time (24 hours); null otherwise. */
export function readDateTime(text: string): string | null {
  const m = /^(.+?)[ T](\d{1,2}):(\d{2})$/.exec(normalizeText(text));
  const date = m ? readDate(m[1]) : null;
  return m && date ? `${date}T${m[2].padStart(2, "0")}:${m[3]}` : null;
}

/** The target's active option with this name (Arabic or English) or key. */
function option(target: ConfigField, text: string): string | null {
  const wanted = comparable(text);
  const o = target.options.find((x) => x.isActive && (comparable(x.labelAr) === wanted || (x.labelEn && comparable(x.labelEn) === wanted) || x.key === text.trim()));
  return o?.key ?? null;
}

/** What the target's form would be given for this value, before its own checks. */
function candidate(source: ConfigField, target: ConfigField, answers: readonly string[]): string | string[] | null {
  const text = asText(source, answers);
  const single = isSelect(source.dataType) && answers.length !== 1 ? null : text;
  if (TEXTS.has(target.dataType)) return text;
  switch (target.dataType) {
    case "INTEGER":
    case "DECIMAL": {
      if (single === null) return null;
      const n = normalizeText(single).replace(/\s/g, "");
      // A whole number written with decimals (12.0) is still a whole number.
      return target.dataType === "INTEGER" ? n.replace(/^(-?\d+)\.0+$/, "$1") : n;
    }
    case "DATE":
      if (single === null) return null;
      return source.dataType === "DATETIME" ? single.slice(0, 10) : readDate(single);
    case "DATETIME":
      if (single === null) return null;
      return source.dataType === "DATE" ? `${single}T00:00` : readDateTime(single);
    case "ANSWER": {
      if (single === null) return null;
      const word = comparable(single);
      return YES.has(word) ? "YES" : NO.has(word) ? "NO" : null;
    }
    case "SINGLE_SELECT":
      return single === null ? null : option(target, single);
    case "MULTI_SELECT": {
      const keys = parts(source, answers).map((p) => option(target, p));
      return keys.length && keys.every((k): k is string => k !== null) ? [...new Set(keys)] : null;
    }
    default:
      return null;
  }
}

/**
 * One stored value converted for the target field: its answers in the
 * target's own format (what a form would send), or null when it doesn't
 * convert. The target's checks apply as for a value typed in its form.
 */
export function convertValue(source: ConfigField, target: ConfigField, answers: readonly string[]): string[] | null {
  if (!hasValue(source, answers) || !isConvertible(source.dataType) || !isConvertible(target.dataType)) return null;
  const input = candidate(source, target, answers);
  if (input === null) return null;
  try {
    const parsed = parseFieldValue(target, input);
    if (parsed.column === "options") return parsed.value.length ? parsed.value : null;
    if (parsed.value === null) return null;
    if (parsed.column === "valueDate") return [parsed.value.toISOString().slice(0, 10)];
    if (parsed.column === "valueDateTime") return [parsed.value.toISOString().slice(0, 16)];
    return [String(parsed.value)];
  } catch (err) {
    if (err instanceof FieldValueError) return null;
    throw err;
  }
}

export type PlannedOption = { key: string; labelAr: string; labelEn: string | null; isActive: boolean };

/**
 * The choices a new select field starts with: the old field's options (their
 * keys too) when it is a select, «نعم» and «لا» for a yes-no question;
 * otherwise the distinct values stored (`stored`, read only by someone who
 * may read them), most frequent first. The caller refuses too many.
 */
export function plannedOptions(source: ConfigField, targetType: string, stored: readonly (readonly string[])[] | null): PlannedOption[] {
  if (!isSelect(targetType)) return [];
  if (isSelect(source.dataType)) return source.options.map((o) => ({ key: o.key, labelAr: o.labelAr, labelEn: o.labelEn, isActive: o.isActive }));
  if (source.dataType === "ANSWER") {
    return [
      { key: "yes", labelAr: ANSWER_LABELS.YES, labelEn: "Yes", isActive: true },
      { key: "no", labelAr: ANSWER_LABELS.NO, labelEn: "No", isActive: true },
    ];
  }
  if (!stored) return [];
  const counts = new Map<string, { label: string; n: number }>();
  for (const answers of stored) {
    if (!hasValue(source, answers)) continue;
    const labels = targetType === "MULTI_SELECT" ? parts(source, answers) : [asText(source, answers).trim()];
    for (const label of labels) {
      const key = comparable(label);
      if (!key) continue;
      const seen = counts.get(key);
      if (seen) seen.n++;
      else counts.set(key, { label: label.slice(0, 150), n: 1 });
    }
  }
  return [...counts.values()]
    .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, "ar"))
    .map((c, i) => ({ key: `o${i + 1}`, labelAr: c.label, labelEn: null, isActive: true }));
}

/** The old field's limits the new type keeps (numbers to numbers, text to text); the others don't apply. */
export function keptLimits(source: ConfigField, targetType: string) {
  const numbers = (t: string) => t === "INTEGER" || t === "DECIMAL";
  const lengths = (t: string) => t === "TEXT" || t === "LONG_TEXT";
  return {
    minNumber: numbers(source.dataType) && numbers(targetType) ? source.minNumber : null,
    maxNumber: numbers(source.dataType) && numbers(targetType) ? source.maxNumber : null,
    minLength: lengths(source.dataType) && lengths(targetType) ? source.minLength : null,
    maxLength: lengths(source.dataType) && lengths(targetType) ? source.maxLength : null,
  };
}
