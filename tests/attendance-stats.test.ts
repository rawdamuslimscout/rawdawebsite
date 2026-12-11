import { test } from "node:test";
import assert from "node:assert/strict";
import { attendanceRates, countStatuses, emptyCounts, formatRate, repeatedlyAbsent, summaryPeriod } from "@/modules/registry/attendance-stats";

// Increment 7b: the attendance statistics (07 §7, D102), counted from rows.

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

test("the two rates of question 14: late counts as present; excused left out, or counted as absent", () => {
  const counts = countStatuses([
    ...Array(3).fill({ status: "PRESENT" }),
    { status: "LATE" },
    ...Array(2).fill({ status: "ABSENT" }),
    ...Array(2).fill({ status: "EXCUSED" }),
  ]);
  assert.deepEqual(counts, { PRESENT: 3, LATE: 1, ABSENT: 2, EXCUSED: 2 });
  const rates = attendanceRates(counts);
  assert.equal(rates.withoutExcused, 4 / 6);
  assert.equal(rates.withExcused, 4 / 8);
  assert.equal(rates.days, 8);
  assert.equal(formatRate(rates.withoutExcused), "67%");
  assert.equal(formatRate(rates.withExcused), "50%");

  // Nothing recorded: no rate at all, never 0%.
  assert.deepEqual(attendanceRates(emptyCounts()), { withoutExcused: null, withExcused: null, days: 0 });
  assert.equal(formatRate(null), "—");
  // Only excused days: nothing to count in the first rate; the second counts them as absences.
  assert.deepEqual(attendanceRates({ ...emptyCounts(), EXCUSED: 2 }), { withoutExcused: null, withExcused: 0, days: 2 });
  assert.equal(attendanceRates({ ...emptyCounts(), LATE: 1 }).withoutExcused, 1);
});

test("the period: any dates; by default the 12 months ending today; swapped when reversed", () => {
  const today = day("2026-12-11");
  const range = (input: { from?: string; to?: string }) => {
    const p = summaryPeriod(input, today);
    return [iso(p.from), iso(p.to)];
  };
  assert.deepEqual(range({}), ["2025-12-12", "2026-12-11"]);
  assert.deepEqual(range({ from: "2026-09-01", to: "2026-11-30" }), ["2026-09-01", "2026-11-30"]);
  assert.deepEqual(range({ from: "2026-11-30", to: "2026-09-01" }), ["2026-09-01", "2026-11-30"]);
  assert.deepEqual(range({ to: "2026-06-30" }), ["2025-07-01", "2026-06-30"]);
  // A leap day: the day after the end of February a year before.
  assert.deepEqual(range({ to: "2028-02-29" }), ["2027-03-01", "2028-02-29"]);
  // Unreadable dates fall back to the default, never to an error.
  assert.deepEqual(range({ from: "2026-02-30", to: "yesterday" }), ["2025-12-12", "2026-12-11"]);
  assert.deepEqual(range({ from: "2026-01-01" }), ["2026-01-01", "2026-12-11"]);
});

test("repeated absence (question 15): absent without excuse at each of the last 3 meetings", () => {
  const meetings = ["m3", "m2", "m1"];
  const row = (activityId: string, memberId: string, status: "PRESENT" | "LATE" | "ABSENT" | "EXCUSED") => ({ activityId, memberId, status });
  const rows = [
    // a: absent at all three.
    row("m1", "a", "ABSENT"),
    row("m2", "a", "ABSENT"),
    row("m3", "a", "ABSENT"),
    // b: excused once.
    row("m1", "b", "ABSENT"),
    row("m2", "b", "EXCUSED"),
    row("m3", "b", "ABSENT"),
    // c: not on one sheet.
    row("m1", "c", "ABSENT"),
    row("m3", "c", "ABSENT"),
    // d: a meeting over two days, absent one day and present the other.
    row("m1", "d", "ABSENT"),
    row("m2", "d", "ABSENT"),
    row("m3", "d", "ABSENT"),
    row("m3", "d", "PRESENT"),
    // e: late counts as present.
    row("m1", "e", "ABSENT"),
    row("m2", "e", "LATE"),
    row("m3", "e", "ABSENT"),
    // An older meeting is not one of the three.
    row("m0", "f", "ABSENT"),
  ];
  assert.deepEqual(repeatedlyAbsent(meetings, rows), ["a"]);
  // Fewer than 3 meetings: nobody yet.
  assert.deepEqual(repeatedlyAbsent(["m3", "m2"], rows), []);
});
