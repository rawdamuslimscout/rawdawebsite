import { z } from "zod";
import type { Answer, ConditionOperator } from "@prisma/client";
import { dateSchema } from "./common";
import type { ConfigField } from "./config";
import { PHONE_TYPED } from "./phone";

/**
 * Pure rules of configurable fields (03 §5, §8): when a field is shown, and
 * what a submitted value must look like for its type. The same functions run
 * for the page and on the server, where they are authoritative.
 */

/** A field's current answer as option keys / enum values / one text; [] = no answer. */
export type Answers = ReadonlyMap<string, readonly string[]>;

export function conditionHolds(operator: ConditionOperator, expected: readonly string[], actual: readonly string[]): boolean {
  const answered = actual.length > 0 && !(actual.length === 1 && (actual[0] === "" || actual[0] === "NOT_PROVIDED"));
  switch (operator) {
    case "IS_ANSWERED":
      return answered;
    case "IS_YES":
      return actual[0] === "YES";
    case "IS_NO":
      return actual[0] === "NO";
    case "EQUALS":
      return answered && expected.length > 0 && actual.includes(expected[0]);
    case "NOT_EQUALS":
      return !(answered && expected.length > 0 && actual.includes(expected[0]));
    case "IN":
      return actual.some((v) => expected.includes(v));
    default:
      return false;
  }
}

/**
 * The keys of the fields shown for these answers: a field is shown when all its
 * conditions hold, and a field that is not shown counts as unanswered for the
 * fields that depend on it. A cycle (refused when publishing) hides its fields.
 */
export function shownFields(fields: readonly ConfigField[], answers: Answers): Set<string> {
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const memo = new Map<string, boolean>();
  const visiting = new Set<string>();
  const shown = (key: string): boolean => {
    const field = byKey.get(key);
    if (!field) return true; // a core source outside this list (always shown)
    if (memo.has(key)) return memo.get(key)!;
    if (visiting.has(key)) return false;
    visiting.add(key);
    const ok =
      field.isEnabled &&
      field.conditions.every((c) => {
        const sourceShown = shown(c.dependsOnKey);
        return conditionHolds(c.operator, c.values, sourceShown ? (answers.get(c.dependsOnKey) ?? []) : []);
      });
    visiting.delete(key);
    memo.set(key, ok);
    return ok;
  };
  return new Set(fields.filter((f) => shown(f.key)).map((f) => f.key));
}

export type StoredValue =
  | { column: "valueText"; value: string | null }
  | { column: "valueNumber"; value: string | null }
  | { column: "valueDate"; value: Date | null }
  | { column: "valueDateTime"; value: Date | null }
  | { column: "valueAnswer"; value: Answer | null }
  | { column: "options"; value: string[] };

const ANSWERS = ["YES", "NO", "UNKNOWN", "NOT_PROVIDED"] as const;

/** Thrown for a submitted value that doesn't fit its field. */
export class FieldValueError extends Error {
  constructor(readonly fieldKey: string) {
    super(`invalid value for ${fieldKey}`);
  }
}

const inRange = (n: number, min: string | null, max: string | null) => (min === null || n >= Number(min)) && (max === null || n <= Number(max));

/**
 * Parses one submitted value for a custom field. `""` clears it. Options must
 * be active, unless they are the ones already stored (an old answer stays valid).
 */
export function parseFieldValue(field: ConfigField, raw: string | readonly string[] | undefined, storedOptionKeys: readonly string[] = []): StoredValue {
  const bad = () => {
    throw new FieldValueError(field.key);
  };
  const one = typeof raw === "string" ? raw.trim() : Array.isArray(raw) ? (raw[0] ?? "").trim() : "";
  const list = (Array.isArray(raw) ? raw : typeof raw === "string" && raw ? [raw] : []).map((v) => v.trim()).filter(Boolean);
  const usable = (key: string) => field.options.some((o) => o.key === key && (o.isActive || storedOptionKeys.includes(key)));
  switch (field.dataType) {
    case "TEXT":
    case "LONG_TEXT": {
      if (!one) return { column: "valueText", value: null };
      const max = field.maxLength ?? (field.dataType === "TEXT" ? 200 : 2000);
      if (one.length > max || (field.minLength !== null && one.length < field.minLength)) bad();
      return { column: "valueText", value: one };
    }
    case "PHONE":
      if (!one) return { column: "valueText", value: null };
      if (one.length > 30 || !PHONE_TYPED.test(one)) bad();
      return { column: "valueText", value: one };
    case "EMAIL":
      if (!one) return { column: "valueText", value: null };
      if (!z.email().max(254).safeParse(one).success) bad();
      return { column: "valueText", value: one.toLowerCase() };
    case "URL": {
      if (!one) return { column: "valueText", value: null };
      let url: URL | null = null;
      try {
        url = new URL(one);
      } catch {
        bad();
      }
      if (!url || !["http:", "https:"].includes(url.protocol) || one.length > 500) bad();
      return { column: "valueText", value: one };
    }
    case "INTEGER":
    case "DECIMAL": {
      if (!one) return { column: "valueNumber", value: null };
      const pattern = field.dataType === "INTEGER" ? /^-?\d{1,12}$/ : /^-?\d{1,12}(\.\d{1,6})?$/;
      if (!pattern.test(one) || !inRange(Number(one), field.minNumber, field.maxNumber)) bad();
      return { column: "valueNumber", value: one };
    }
    case "DATE": {
      if (!one) return { column: "valueDate", value: null };
      const parsed = dateSchema.safeParse(one);
      if (!parsed.success) bad();
      return { column: "valueDate", value: parsed.data! };
    }
    case "DATETIME": {
      if (!one) return { column: "valueDateTime", value: null };
      // As typed (the form's local time), stored and shown without conversion.
      const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(one);
      const day = m ? dateSchema.safeParse(m[1]) : null;
      if (!m || !day?.success || Number(m[2]) > 23 || Number(m[3]) > 59) bad();
      return { column: "valueDateTime", value: new Date(`${m![1]}T${m![2]}:${m![3]}:00.000Z`) };
    }
    case "ANSWER":
      if (!one) return { column: "valueAnswer", value: null };
      if (!(ANSWERS as readonly string[]).includes(one)) bad();
      return { column: "valueAnswer", value: one as Answer };
    case "SINGLE_SELECT":
      if (!one) return { column: "options", value: [] };
      if (!usable(one)) bad();
      return { column: "options", value: [one] };
    case "MULTI_SELECT": {
      const keys = [...new Set(list)];
      if (keys.length > 50 || !keys.every(usable)) bad();
      return { column: "options", value: keys };
    }
    default:
      return bad();
  }
}

/** A stored value as answers for conditions and completion ([] = no answer). */
export function answerOf(
  stored: { valueText: string | null; valueNumber: { toString(): string } | null; valueDate: Date | null; valueDateTime: Date | null; valueAnswer: string | null; optionKeys: string[] } | null,
): string[] {
  if (!stored) return [];
  if (stored.optionKeys.length) return stored.optionKeys;
  const v =
    stored.valueText ??
    stored.valueNumber?.toString() ??
    (stored.valueDate ? stored.valueDate.toISOString().slice(0, 10) : null) ??
    (stored.valueDateTime ? stored.valueDateTime.toISOString().slice(0, 16) : null) ??
    stored.valueAnswer;
  return v === null || v === "" ? [] : [v];
}
