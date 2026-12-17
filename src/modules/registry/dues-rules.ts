import type { PositionLevel } from "@prisma/client";
import { monthLabel, type Cents, type FundCurrencyKey } from "./fund-rules";
import { registerPlaceKey } from "./register-rules";

/**
 * The dues' rules (increment 12c2; 12-offices.md §7, §22, D122): a plan's
 * periods, what a member owes for one, and who collects it. No I/O, safe in
 * the browser. The database holds to the same (migration
 * 20261218120000_dues): a period counted from its rate's day, the amount less
 * the exemption, the collector's place.
 */

export const DUES_FREQUENCIES = ["WEEKLY", "MONTHLY", "YEARLY"] as const;
export type DuesFrequencyKey = (typeof DUES_FREQUENCIES)[number];

export const DUES_COLLECTORS = ["FUND", "UNIT", "GROUP"] as const;
export type DuesCollectorKey = (typeof DUES_COLLECTORS)[number];

export const DUES_FREQUENCY_LABELS: Record<DuesFrequencyKey, string> = { WEEKLY: "أسبوعي", MONTHLY: "شهري", YEARLY: "سنوي" };
/** «15 $ في الشهر». */
export const DUES_EVERY: Record<DuesFrequencyKey, string> = { WEEKLY: "في الأسبوع", MONTHLY: "في الشهر", YEARLY: "في السنة" };

/** Who collects, said for the plan's fund. */
export function collectorLabel(collector: DuesCollectorKey, level: PositionLevel): string {
  if (collector === "UNIT") return "أمناء صناديق الوحدات، كلٌّ من أعضاء وحدته";
  if (collector === "GROUP") return "أمناء صناديق المجموعات، كلٌّ من أعضاء مجموعته، وأمين صندوق الوحدة ممّن ليس في مجموعة لها أمين";
  return level === "TROOP" ? "أمين صندوق الفوج" : level === "UNIT" ? "أمين صندوق الوحدة" : "أمين صندوق المجموعة";
}

/** The collectors a plan of this level may have (the database's DuesPlan_collector). */
export const collectorsFor = (level: PositionLevel): DuesCollectorKey[] =>
  level === "TROOP" ? ["FUND", "UNIT", "GROUP"] : level === "UNIT" ? ["FUND", "GROUP"] : ["FUND"];

/** At most this many payments in one collection. */
export const MAX_COLLECTION = 600;

/** Paid ahead: a year at most (the database: 366 days). */
export const AHEAD_DAYS = 366;

// ================================================================= periods

export type Rate = { startDate: Date; frequency: DuesFrequencyKey; amount: Cents; currency: FundCurrencyKey };

export type Period = {
  /** Its first day (UTC midnight, as a @db.Date). */
  start: Date;
  /** The day after its last. */
  end: Date;
  frequency: DuesFrequencyKey;
  /** The rate's amount, before any exemption. */
  amount: Cents;
  currency: FundCurrencyKey;
};

const DAY = 86_400_000;
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));

/** The day after a period's last: a week, a month or a year after its first (as the database's rf_dues_period_end). */
export function periodEnd(start: Date, frequency: DuesFrequencyKey): Date {
  if (frequency === "WEEKLY") return new Date(start.getTime() + 7 * DAY);
  const months = frequency === "MONTHLY" ? 1 : 12;
  return utc(start.getUTCFullYear(), start.getUTCMonth() + months, start.getUTCDate());
}

/** Whether a rate may start that day: a month's or a year's on a month's first. */
export const validRateStart = (day: Date, frequency: DuesFrequencyKey) => frequency === "WEEKLY" || day.getUTCDate() === 1;

const monthsBetween = (from: Date, to: Date) => (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + to.getUTCMonth() - from.getUTCMonth();

/**
 * Whether a rate may follow another from that day: after a yearly one, only
 * where one of its years ends, so no year is cut (the database's
 * rf_dues_rate_follows). After a week or a month, any day the new rate may
 * start: a week that would run past it is not a period (`periodsBetween`).
 */
export function rateFollows(previous: { startDate: Date; frequency: DuesFrequencyKey }, start: Date): boolean {
  return previous.frequency !== "YEARLY" || (start.getUTCDate() === 1 && monthsBetween(previous.startDate, start) % 12 === 0);
}

const byStart = (rates: readonly Rate[]) => [...rates].sort((a, b) => a.startDate.getTime() - b.startDate.getTime());

/** The rate in force on a day, if any. */
export function rateOn(rates: readonly Rate[], day: Date): Rate | null {
  let found: Rate | null = null;
  for (const r of byStart(rates)) if (r.startDate <= day) found = r;
  return found;
}

const period = (start: Date, r: Rate): Period => ({ start, end: periodEnd(start, r.frequency), frequency: r.frequency, amount: r.amount, currency: r.currency });

/** The day the rate after this one starts, if any. */
const nextStart = (rates: readonly Rate[], r: Rate) => byStart(rates).find((x) => x.startDate > r.startDate)?.startDate ?? null;

/** A rate's period, unless it would run past the next rate's day (a week cut by a change: not owed). */
const whole = (rates: readonly Rate[], start: Date, r: Rate): Period | null => {
  const next = nextStart(rates, r);
  const p = period(start, r);
  return next && p.end > next ? null : p;
};

/**
 * The plan's periods that start from `from` to `to` (both included), in
 * order. Each rate runs from its day to the next rate's: its periods are
 * those that end by then, so no two overlap. The plan's end stops new
 * periods; the one running on it is owed whole.
 */
export function periodsBetween(rates: readonly Rate[], endDate: Date | null, from: Date, to: Date): Period[] {
  const sorted = byStart(rates);
  const out: Period[] = [];
  sorted.forEach((r, i) => {
    const next = sorted[i + 1]?.startDate ?? null;
    let at = r.startDate;
    // Weeks: jump to the first on or after `from`.
    if (r.frequency === "WEEKLY" && at < from) at = new Date(at.getTime() + Math.floor((from.getTime() - at.getTime()) / (7 * DAY)) * 7 * DAY);
    for (; (!endDate || at < endDate) && at <= to; at = periodEnd(at, r.frequency)) {
      const end = periodEnd(at, r.frequency);
      if (next && end > next) break;
      if (at >= from) out.push(period(at, r));
    }
  });
  return out;
}

/** The period starting that day, if the plan has one: of the rate in force then, counted from its day. */
export function periodAt(rates: readonly Rate[], endDate: Date | null, start: Date): Period | null {
  const r = rateOn(rates, start);
  if (!r || (endDate && start >= endDate)) return null;
  if (r.frequency === "WEEKLY") return (start.getTime() - r.startDate.getTime()) % (7 * DAY) === 0 ? whole(rates, start, r) : null;
  if (start.getUTCDate() !== 1) return null;
  return r.frequency === "MONTHLY" || monthsBetween(r.startDate, start) % 12 === 0 ? whole(rates, start, r) : null;
}

/** The period a day falls in, if the plan runs then and the day is in one. */
export function periodOf(rates: readonly Rate[], endDate: Date | null, day: Date): Period | null {
  const r = rateOn(rates, day);
  if (!r || (endDate && day >= endDate)) return null;
  let start: Date;
  if (r.frequency === "WEEKLY") start = new Date(r.startDate.getTime() + Math.floor((day.getTime() - r.startDate.getTime()) / (7 * DAY)) * 7 * DAY);
  else if (r.frequency === "MONTHLY") start = utc(day.getUTCFullYear(), day.getUTCMonth(), 1);
  else {
    const months = monthsBetween(r.startDate, day);
    start = utc(r.startDate.getUTCFullYear(), r.startDate.getUTCMonth() + months - (months % 12), 1);
  }
  return whole(rates, start, r);
}

/** The day after the last paid period, from which a new rate may start: periods do not overlap, so the latest's end. */
export function paidUntil(rates: readonly Rate[], lastPaidStart: Date | null): Date | null {
  if (!lastPaidStart) return null;
  const r = rateOn(rates, lastPaidStart);
  return r ? periodEnd(lastPaidStart, r.frequency) : null;
}

const MONTHS_SHORT = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيّار", "حزيران", "تمّوز", "آب", "أيلول", "تشرين الأوّل", "تشرين الثاني", "كانون الأوّل"];

/** A period's name: «أيلول 2026», «أسبوع 6 كانون الأوّل 2026», «2026–2027». */
export function periodLabel(p: { start: Date; frequency: DuesFrequencyKey }): string {
  const y = p.start.getUTCFullYear();
  const m = p.start.getUTCMonth();
  if (p.frequency === "MONTHLY") return monthLabel(y, m + 1);
  if (p.frequency === "WEEKLY") return `أسبوع ${p.start.getUTCDate()} ${MONTHS_SHORT[m]} ${y}`;
  return m === 0 ? String(y) : `${y}–${y + 1}`;
}

/** A column's head: «أيلول», «6/12», «2026–2027». */
export function periodShort(p: { start: Date; frequency: DuesFrequencyKey }): string {
  if (p.frequency === "MONTHLY") return MONTHS_SHORT[p.start.getUTCMonth()];
  if (p.frequency === "WEEKLY") return `${p.start.getUTCDate()}/${p.start.getUTCMonth() + 1}`;
  return periodLabel(p);
}

// ================================================================== amounts

/**
 * What a member owes for a period: the rate's amount less the exemption's
 * share, rounded half up to the cent (dollars) or to the pound (as the
 * database's round()). 0 when wholly exempted.
 */
export function dueCents(amount: Cents, currency: FundCurrencyKey, percent: number | null): Cents {
  const keep = 100 - (percent ?? 0);
  if (currency === "USD") return Math.floor((amount * keep + 50) / 100);
  const pounds = amount / 100;
  return Math.floor((pounds * keep + 50) / 100) * 100;
}

export type Exemption = { fromDate: Date; untilDate: Date | null; percent: number };

/** The exemption standing for a period's first day, if any. */
export const exemptionOn = <T extends Exemption>(exemptions: readonly T[], start: Date): T | null =>
  exemptions.find((e) => e.fromDate <= start && (!e.untilDate || e.untilDate >= start)) ?? null;

/** «معفى» or «تخفيض 50%». */
export const exemptionLabel = (percent: number) => (percent >= 100 ? "معفى" : `تخفيض ${percent}%`);

// ================================================================ collectors

export type PlaceRef = { level: PositionLevel; unitId: string | null; groupId: string | null };

/** A member's stay in a unit, with the groups they were in there. `end`: the day they left (excluded), or null. */
export type UnitStay = {
  unitId: string;
  start: Date;
  end: Date | null;
  groups: { groupId: string; start: Date; end: Date | null; /** It has a treasurer's book (D121): active, and its stage has offices. */ open: boolean }[];
};

const overlaps = (s: { start: Date; end: Date | null }, p: { start: Date; end: Date }) => s.start < p.end && (!s.end || s.end > p.start);

/**
 * Who collects a member's dues for a period: for each unit they were in
 * during it that the plan concerns (wholly, or through one of its groups they
 * were in), the plan's own fund, that unit, or the groups with a book they
 * were in there (the unit when none). Empty when the plan doesn't concern
 * them then. As the database checks it (rf_dues_payment_guard).
 */
export function collectorsOf(
  plan: PlaceRef & { collector: DuesCollectorKey },
  places: readonly { unitId: string; groupId: string | null }[],
  stays: readonly UnitStay[],
  p: { start: Date; end: Date },
): PlaceRef[] {
  const out = new Map<string, PlaceRef>();
  for (const stay of stays) {
    if (!overlaps(stay, p)) continue;
    const whole = places.some((x) => x.unitId === stay.unitId && x.groupId === null);
    const groups = stay.groups.filter((g) => overlaps(g, p));
    const concerned = groups.filter((g) => places.some((x) => x.unitId === stay.unitId && x.groupId === g.groupId));
    if (!whole && !concerned.length) continue;
    if (plan.collector === "FUND") {
      out.set(registerPlaceKey(plan), { level: plan.level, unitId: plan.unitId, groupId: plan.groupId });
    } else if (plan.collector === "UNIT") {
      out.set(registerPlaceKey({ unitId: stay.unitId, groupId: null }), { level: "UNIT", unitId: stay.unitId, groupId: null });
    } else {
      const books = (whole ? groups : concerned).filter((g) => g.open);
      if (!books.length) out.set(registerPlaceKey({ unitId: stay.unitId, groupId: null }), { level: "UNIT", unitId: stay.unitId, groupId: null });
      for (const g of books) out.set(registerPlaceKey({ unitId: stay.unitId, groupId: g.groupId }), { level: "GROUP", unitId: stay.unitId, groupId: g.groupId });
    }
  }
  return [...out.values()];
}

// ================================================================ handovers

/** Whether money may be handed from one fund to the other: the same branch, one above the other (FundTransfer_branch). */
export function mayHandOver(from: PlaceRef, to: PlaceRef): boolean {
  if (from.level === "TROOP") return to.level !== "TROOP";
  if (to.level === "TROOP") return true;
  return from.level !== to.level && from.unitId === to.unitId;
}
