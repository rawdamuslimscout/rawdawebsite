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
