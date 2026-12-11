import type { AttendanceStatus } from "@prisma/client";

/**
 * Attendance statistics (increment 7b; docs/platform/07-activities-
 * attendance.md §7, decision D102). Computed from the stored rows each time,
 * never stored. Pure functions: the services choose the rows (each reader's
 * own, 07 §5), these only count them.
 */

export type StatusCounts = Record<AttendanceStatus, number>;

export const emptyCounts = (): StatusCounts => ({ PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0 });

/** One per row: every row is one member on one day of one activity, so each day counts once (D102). */
export function countStatuses(rows: Iterable<{ status: AttendanceStatus }>): StatusCounts {
  const counts = emptyCounts();
  for (const r of rows) counts[r.status]++;
  return counts;
}

export type Rates = {
  /** Present ÷ (present + absent): excused days are left out (question 14, a). */
  withoutExcused: number | null;
  /** Present ÷ every recorded day: an excused absence counts as an absence (question 14, b). */
  withExcused: number | null;
  /** The recorded days. */
  days: number;
};

/** The two rates of question 14 (the troop chose both). «متأخّر» counts as present (D102, to confirm). Null: nothing to divide by. */
export function attendanceRates(c: StatusCounts): Rates {
  const present = c.PRESENT + c.LATE;
  const counted = present + c.ABSENT;
  const days = counted + c.EXCUSED;
  return { withoutExcused: counted ? present / counted : null, withExcused: days ? present / days : null, days };
}

/** A rate as the screens show it: a whole percentage, or a dash. */
export const formatRate = (rate: number | null) => (rate === null ? "—" : `${Math.round(rate * 100)}%`);

const DAY = /^\d{4}-\d{2}-\d{2}$/;
function parseDay(value: string | null | undefined): Date | null {
  if (!value || !DAY.test(value)) return null;
  const d = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value ? null : d;
}

/** The default period: the 12 months up to and including `to` (D102, to confirm). */
export const DEFAULT_MONTHS = 12;

/**
 * The period of a summary (question 13: no scouting year, any period). An
 * unreadable date falls back to the default: the 12 months that end today.
 * Dates given the wrong way round are swapped.
 */
export function summaryPeriod(input: { from?: string | null; to?: string | null }, today: Date): { from: Date; to: Date } {
  let to = parseDay(input.to) ?? today;
  let from = parseDay(input.from) ?? monthsBefore(to, DEFAULT_MONTHS);
  if (from > to) [from, to] = [to, from];
  return { from, to };
}

/** The day after the same date `months` earlier (the end of the month if that month is shorter): 2026-12-11 → 2025-12-12. */
function monthsBefore(to: Date, months: number): Date {
  const y = to.getUTCFullYear();
  const m = to.getUTCMonth() - months;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(to.getUTCDate(), lastDay) + 1));
}

/** How many of a unit's last weekly meetings a member must have missed without excuse (question 15). */
export const REPEATED_ABSENCE_MEETINGS = 3;

/**
 * Repeated absence (question 15): the members whose every row at each of
 * the given meetings is «غائب». A member with no row at one of them (not on
 * that sheet), or present, late or excused on any day of one, is not listed.
 * Fewer meetings than required: nobody.
 */
export function repeatedlyAbsent(
  meetingIds: readonly string[],
  rows: Iterable<{ activityId: string; memberId: string; status: AttendanceStatus }>,
  required = REPEATED_ABSENCE_MEETINGS,
): string[] {
  if (meetingIds.length < required) return [];
  const wanted = new Set(meetingIds.slice(0, required));
  const byMember = new Map<string, Map<string, boolean>>();
  for (const r of rows) {
    if (!wanted.has(r.activityId)) continue;
    const meetings = byMember.get(r.memberId) ?? new Map<string, boolean>();
    meetings.set(r.activityId, (meetings.get(r.activityId) ?? true) && r.status === "ABSENT");
    byMember.set(r.memberId, meetings);
  }
  return [...byMember]
    .filter(([, meetings]) => [...wanted].every((id) => meetings.get(id) === true))
    .map(([memberId]) => memberId);
}
