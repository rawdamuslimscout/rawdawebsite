/**
 * The quartermasters' stores, pure rules (increment 12d; 12-offices.md §8,
 * D124): the words of the pages and the counts a line, a loan and a
 * stocktake show. What may happen is the database's (migration
 * 20261219120000_equipment); these only say it.
 */

export const EQUIPMENT_CONDITIONS = ["EXCELLENT", "VERY_GOOD", "GOOD", "POOR"] as const;
export type EquipmentConditionKey = (typeof EQUIPMENT_CONDITIONS)[number];
export const CONDITION_LABELS: Record<EquipmentConditionKey, string> = {
  EXCELLENT: "ممتاز",
  VERY_GOOD: "جيد جدًّا",
  GOOD: "جيد",
  POOR: "سيّئ",
};

export const EQUIPMENT_SOURCES = ["PURCHASE", "DONATION", "TROOP", "OTHER"] as const;
export type EquipmentSourceKey = (typeof EQUIPMENT_SOURCES)[number];
export const SOURCE_LABELS: Record<EquipmentSourceKey, string> = {
  PURCHASE: "شراء",
  DONATION: "تبرّع",
  TROOP: "من الفوج",
  OTHER: "أخرى",
};
/** What the note beside the source says: the shop, the donor. */
export const SOURCE_NOTE_HINTS: Record<EquipmentSourceKey, string> = {
  PURCHASE: "من أين اشتُري",
  DONATION: "اسم المتبرّع",
  TROOP: "من أيّ مخزن أو مناسبة",
  OTHER: "ما هو",
};

export const LEAVE_REASONS = ["DAMAGED", "LOST", "GIVEN", "OTHER"] as const;
export type LeaveReasonKey = (typeof LEAVE_REASONS)[number];
export const LEAVE_REASON_LABELS: Record<LeaveReasonKey, string> = {
  DAMAGED: "تلف",
  LOST: "فقدان",
  GIVEN: "إهداء",
  OTHER: "أخرى",
};

export const MOVEMENT_KINDS = ["LEFT", "MOVED", "CONDITION"] as const;
export type MovementKindKey = (typeof MOVEMENT_KINDS)[number];
export const MOVEMENT_LABELS: Record<MovementKindKey, string> = {
  LEFT: "خروج",
  MOVED: "نقل إلى مخزن آخر",
  CONDITION: "تغيّر الحالة",
};

export const BORROWER_KINDS = ["MEMBER", "PLACE", "OUTSIDE"] as const;
export type BorrowerKindKey = (typeof BORROWER_KINDS)[number];
export const BORROWER_LABELS: Record<BorrowerKindKey, string> = {
  MEMBER: "عضو",
  PLACE: "مستوى آخر من الفوج",
  OUTSIDE: "من خارج الفوج",
};

/** The most a line or a loan line holds: more than any store has of one thing. */
export const MAX_QUANTITY = 100_000;

/** A count as typed: digits only, Arabic-Indic ones too. Null when it is not a whole number from `min`. */
export function parseQuantity(raw: string | null | undefined, min = 1): number | null {
  const text = String(raw ?? "")
    .trim()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  if (!/^\d{1,7}$/.test(text)) return null;
  const n = Number(text);
  return n >= min && n <= MAX_QUANTITY ? n : null;
}

/** What a line holds and where: in the store, out on loan. */
export type Holding = { held: number; onLoan: number };
/** What may leave, move or be lent: what is in the store. */
export const available = (h: Holding) => Math.max(0, h.held - h.onLoan);

/** A loan line's state. */
export type LoanLineState = { quantity: number; returnedOn: Date | null; returnedQuantity: number | null };

/** Whether a loan is still out (some line not returned) and late (its day passed). */
export function loanState(loan: { dueOn: Date; cancelledAt: Date | null; items: LoanLineState[] }, today: Date) {
  const out = loan.cancelledAt === null && loan.items.some((i) => i.returnedOn === null);
  const lost = loan.items.reduce((s, i) => s + (i.returnedOn ? i.quantity - (i.returnedQuantity ?? 0) : 0), 0);
  return {
    out,
    overdue: out && loan.dueOn < today,
    returned: loan.cancelledAt === null && !out,
    /** What a return didn't bring back: lost through the loan. */
    lost,
  };
}

export const LOAN_STATE_LABELS = { out: "معارة", overdue: "متأخرة", returned: "رجعت", cancelled: "ملغاة" } as const;
export const loanStateKey = (s: ReturnType<typeof loanState>, cancelled: boolean) =>
  cancelled ? "cancelled" : s.overdue ? "overdue" : s.out ? "out" : "returned";

/** A stocktake line: what was not found, and whether its condition changed. */
export function stocktakeLineResult(l: { expected: number; counted: number; condition: EquipmentConditionKey; conditionFound: EquipmentConditionKey }) {
  return { missing: l.expected - l.counted, changed: l.counted > 0 && l.conditionFound !== l.condition };
}

/** «3 × خيمة كبيرة». */
export const countLabel = (quantity: number, name: string) => `${quantity} × ${name}`;
