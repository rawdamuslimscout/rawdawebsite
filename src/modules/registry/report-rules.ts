/**
 * The reports' counting rules (increment 10a, 10 §2), as plain functions on
 * rows already read, so each is unit-tested on its own. Days are UTC
 * midnights of the troop's calendar day (Beirut), like every date column.
 */
import type { MembershipStatus } from "@prisma/client";

const DAY_MS = 86_400_000;

export const utcDay = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (d: Date, days: number) => new Date(d.getTime() + days * DAY_MS);

/** A YYYY-MM-DD that is a real day. */
export function parseIsoDay(value: string | null | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = utcDay(value);
  return Number.isNaN(d.getTime()) || isoDay(d) !== value ? null : d;
}

/** The troop's calendar day of a moment (Beirut). */
export function beirutDayOf(moment: Date): Date {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Beirut", year: "numeric", month: "2-digit", day: "2-digit" }).format(moment);
  return utcDay(day);
}

// ============================================================ scouting year

/** The scouting year runs from 1 September to 31 August (D111, question 3 (أ)); named by the year it starts. */
export const scoutingYearOf = (day: Date) => (day.getUTCMonth() >= 8 ? day.getUTCFullYear() : day.getUTCFullYear() - 1);

export function scoutingYear(startYear: number): { from: Date; to: Date } {
  return { from: new Date(Date.UTC(startYear, 8, 1)), to: new Date(Date.UTC(startYear + 1, 7, 31)) };
}

export const scoutingYearLabel = (startYear: number) => `${startYear}–${startYear + 1}`;

/** The first day of the next scouting year: when units are formed again. */
export const nextScoutingYearStart = (today: Date) => scoutingYear(scoutingYearOf(today) + 1).from;

/**
 * A period from the filters: a scouting year when one is chosen, else two
 * days (swapped when reversed), else the current scouting year.
 */
export function periodOf(filters: { from?: string; to?: string; year?: string }, today: Date) {
  if (filters.year && /^\d{4}$/.test(filters.year)) return { ...scoutingYear(Number(filters.year)), year: Number(filters.year) };
  const from = parseIsoDay(filters.from);
  const to = parseIsoDay(filters.to);
  if (from && to) return from <= to ? { from, to, year: null } : { from: to, to: from, year: null };
  const year = scoutingYearOf(today);
  return { ...scoutingYear(year), year };
}

// ================================================================ members

export type StatusChange = { fromStatus: MembershipStatus; toStatus: MembershipStatus; effectiveOn: Date; changedAt: Date };

/**
 * A member's membership status on a day, from its history: the last change
 * in effect that day (a change counts from its effective day), else the
 * status before the first change, else the current one.
 */
export function statusOn(current: MembershipStatus, changes: readonly StatusChange[], day: Date): MembershipStatus {
  const sorted = [...changes].sort(
    (a, b) => a.effectiveOn.getTime() - b.effectiveOn.getTime() || a.changedAt.getTime() - b.changedAt.getTime(),
  );
  const before = sorted.filter((c) => c.effectiveOn.getTime() <= day.getTime());
  if (before.length) return before[before.length - 1].toStatus;
  return sorted.length ? sorted[0].fromStatus : current;
}

export type Span = { startDate: Date; endDate: Date | null };

/** Whether a placement or an appointment covers a day: from its start, until (not including) its end. */
export const covers = (span: Span, day: Date) =>
  span.startDate.getTime() <= day.getTime() && (span.endDate === null || span.endDate.getTime() > day.getTime());

/**
 * When a member joined, for the reports: the start of their first placement
 * in a unit; for a member never placed (at troop level), the day their file
 * was created.
 */
export function joinedOn(placements: readonly Span[], createdAt: Date): Date {
  if (!placements.length) return beirutDayOf(createdAt);
  return new Date(Math.min(...placements.map((p) => p.startDate.getTime())));
}

/**
 * Whether a member is counted in the troop on a day, and in which unit
 * (null: at troop level): joined by then, and their status that day ACTIVE
 * or SUSPENDED.
 */
export function placeOn<P extends Span & { unitId: string }>(
  member: { membershipStatus: MembershipStatus; createdAt: Date; placements: readonly P[]; changes: readonly StatusChange[] },
  day: Date,
): { status: "ACTIVE" | "SUSPENDED"; unitId: string | null } | null {
  if (joinedOn(member.placements, member.createdAt).getTime() > day.getTime()) return null;
  const status = statusOn(member.membershipStatus, member.changes, day);
  if (status === "ENDED") return null;
  return { status, unitId: member.placements.find((p) => covers(p, day))?.unitId ?? null };
}

/** The unit a member was in when something happened to them: the last placement begun by that day (even one ending that day). */
export function unitAt<P extends Span & { unitId: string }>(placements: readonly P[], day: Date): string | null {
  const begun = placements.filter((p) => p.startDate.getTime() <= day.getTime());
  if (!begun.length) return null;
  return begun.reduce((a, b) => (b.startDate.getTime() >= a.startDate.getTime() ? b : a)).unitId;
}

// ============================================================ applications

/** «كيف عرفتم بالفوج» is free text: answers grouped when they differ only by spaces. */
export const heardKey = (text: string) => text.replace(/\s+/g, " ").trim();

/** The month of a day, as a sortable YYYY-MM. */
export const monthOf = (day: Date) => isoDay(day).slice(0, 7);

/** A whole percentage of a rate in [0, 1], or null. */
export const percent = (rate: number | null) => (rate === null ? null : Math.round(rate * 100));
