import type { ConditionOperator } from "@prisma/client";

/**
 * When a condition holds (03 §5, D65): pure, with no server import, so the
 * member pages' forms follow the same rule in the browser (13b) that the
 * server applies when it shows and saves.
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
 * What a form needs to show and hide its fields while it is being filled
 * (13b): per field of the form, whether its conditions on sources outside the
 * form hold (`fixed`, decided by the server from the stored answers), and its
 * conditions on the form's own fields (`live`, followed in the browser).
 */
export type LiveRules = Record<string, { fixed: boolean; live: { source: string; operator: ConditionOperator; values: string[] }[] }>;

/** The form's fields shown for these answers of its own fields (the same rule as shownFields). */
export function liveShown(rules: LiveRules, answerOf: (key: string) => readonly string[]): Set<string> {
  const memo = new Map<string, boolean>();
  const visiting = new Set<string>();
  const shown = (key: string): boolean => {
    const rule = rules[key];
    if (!rule) return true;
    if (memo.has(key)) return memo.get(key)!;
    if (visiting.has(key)) return false;
    visiting.add(key);
    const ok = rule.fixed && rule.live.every((c) => conditionHolds(c.operator, c.values, shown(c.source) ? answerOf(c.source) : []));
    visiting.delete(key);
    memo.set(key, ok);
    return ok;
  };
  return new Set(Object.keys(rules).filter(shown));
}
