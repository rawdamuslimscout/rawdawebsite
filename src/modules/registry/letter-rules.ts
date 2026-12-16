/**
 * The secretariat's letters (increment 12b1, D118): the names and the small
 * rules the forms and the services share. No I/O, safe in the browser.
 */

export const LETTER_DIRECTIONS = ["OUTGOING", "INCOMING"] as const;
export type LetterDirectionKey = (typeof LETTER_DIRECTIONS)[number];

export const LETTER_DIRECTION_LABELS: Record<LetterDirectionKey, string> = { OUTGOING: "الصادر", INCOMING: "الوارد" };

export const LETTER_DECISIONS = ["APPROVED", "REJECTED", "NOTED"] as const;
export type LetterDecisionKey = (typeof LETTER_DECISIONS)[number];

/** The book's «القرارات» (question 11). */
export const LETTER_DECISION_LABELS: Record<LetterDecisionKey, string> = { APPROVED: "موافقة", REJECTED: "رفض", NOTED: "للعلم" };

/** A letter's number as it is written on the letter: «7/2026 ص», «3/2026 و». */
export const letterNumber = (l: { direction: LetterDirectionKey; number: number; year: number }) =>
  `${l.number}/${l.year} ${l.direction === "OUTGOING" ? "ص" : "و"}`;

/** A register's first letter may start where the paper register stopped; the next ones follow it. */
export const MAX_FIRST_NUMBER = 99_999;

export const MAX_LETTER_FILES = 10;

/**
 * Whose register: in an address and in a form, «troop», «unit-<id>» or
 * «group-<id>». It only names the place; the services look it up and check
 * what the reader may do there.
 */
export type LetterPlaceRef = { level: "TROOP" } | { level: "UNIT"; unitId: string } | { level: "GROUP"; groupId: string };

export function parseLetterPlace(key: string): LetterPlaceRef | null {
  if (key === "troop") return { level: "TROOP" };
  const match = /^(unit|group)-([A-Za-z0-9_-]{1,64})$/.exec(key);
  if (!match) return null;
  return match[1] === "unit" ? { level: "UNIT", unitId: match[2] } : { level: "GROUP", groupId: match[2] };
}

export const letterPlaceKey = (p: { unitId: string | null; groupId: string | null }) =>
  p.groupId ? `group-${p.groupId}` : p.unitId ? `unit-${p.unitId}` : "troop";
