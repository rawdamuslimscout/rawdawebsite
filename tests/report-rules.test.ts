import { test } from "node:test";
import assert from "node:assert/strict";
import {
  beirutDayOf,
  covers,
  heardKey,
  isoDay,
  joinedOn,
  monthOf,
  nextScoutingYearStart,
  parseIsoDay,
  percent,
  periodOf,
  placeOn,
  scoutingYear,
  scoutingYearOf,
  statusOn,
  unitAt,
  utcDay,
} from "../src/modules/registry/report-rules";

const d = utcDay;

test("days: only real YYYY-MM-DD days are read", () => {
  assert.equal(isoDay(parseIsoDay("2026-02-28")!), "2026-02-28");
  assert.equal(parseIsoDay("2026-02-30"), null);
  assert.equal(parseIsoDay("2026-2-3"), null);
  assert.equal(parseIsoDay(""), null);
  assert.equal(parseIsoDay(undefined), null);
  // 23:30 UTC on 31 August is 1 September in Beirut (summer time, UTC+3).
  assert.equal(isoDay(beirutDayOf(new Date("2026-08-31T23:30:00Z"))), "2026-09-01");
  assert.equal(isoDay(beirutDayOf(new Date("2026-12-15T21:30:00Z"))), "2026-12-15");
  assert.equal(isoDay(beirutDayOf(new Date("2026-12-15T22:30:00Z"))), "2026-12-16");
});

test("the scouting year runs from 1 September to 31 August (D111)", () => {
  assert.equal(scoutingYearOf(d("2026-08-31")), 2025);
  assert.equal(scoutingYearOf(d("2026-09-01")), 2026);
  assert.equal(scoutingYearOf(d("2027-01-15")), 2026);
  const y = scoutingYear(2026);
  assert.equal(isoDay(y.from), "2026-09-01");
  assert.equal(isoDay(y.to), "2027-08-31");
  assert.equal(isoDay(nextScoutingYearStart(d("2026-12-15"))), "2027-09-01");
  assert.equal(isoDay(nextScoutingYearStart(d("2026-08-31"))), "2026-09-01");
  assert.equal(isoDay(nextScoutingYearStart(d("2026-09-01"))), "2027-09-01");
});

test("a period: a chosen scouting year, else two days (in order), else the current year", () => {
  const today = d("2026-12-15");
  const p = periodOf({}, today);
  assert.deepEqual([isoDay(p.from), isoDay(p.to), p.year], ["2026-09-01", "2027-08-31", 2026]);
  const y = periodOf({ year: "2024", from: "2026-01-01", to: "2026-02-01" }, today);
  assert.deepEqual([isoDay(y.from), isoDay(y.to), y.year], ["2024-09-01", "2025-08-31", 2024]);
  const days = periodOf({ from: "2026-03-01", to: "2026-01-01" }, today);
  assert.deepEqual([isoDay(days.from), isoDay(days.to), days.year], ["2026-01-01", "2026-03-01", null]);
  const half = periodOf({ from: "2026-03-01" }, today);
  assert.equal(half.year, 2026);
});

test("status on a day: the last change in effect, else the status before the first", () => {
  const changes = [
    { fromStatus: "ACTIVE" as const, toStatus: "SUSPENDED" as const, effectiveOn: d("2026-03-01"), changedAt: new Date("2026-03-02T10:00:00Z") },
    { fromStatus: "SUSPENDED" as const, toStatus: "ACTIVE" as const, effectiveOn: d("2026-05-01"), changedAt: new Date("2026-05-01T10:00:00Z") },
    { fromStatus: "ACTIVE" as const, toStatus: "ENDED" as const, effectiveOn: d("2026-07-01"), changedAt: new Date("2026-07-03T10:00:00Z") },
  ];
  // Given in any order.
  const shuffled = [changes[2], changes[0], changes[1]];
  assert.equal(statusOn("ENDED", shuffled, d("2026-02-28")), "ACTIVE");
  assert.equal(statusOn("ENDED", shuffled, d("2026-03-01")), "SUSPENDED", "from its effective day");
  assert.equal(statusOn("ENDED", shuffled, d("2026-06-30")), "ACTIVE");
  assert.equal(statusOn("ENDED", shuffled, d("2026-07-01")), "ENDED");
  assert.equal(statusOn("ACTIVE", [], d("2020-01-01")), "ACTIVE");
  // Two changes on the same day: the later one recorded wins.
  const sameDay = [
    { fromStatus: "ACTIVE" as const, toStatus: "SUSPENDED" as const, effectiveOn: d("2026-03-01"), changedAt: new Date("2026-03-01T08:00:00Z") },
    { fromStatus: "SUSPENDED" as const, toStatus: "ACTIVE" as const, effectiveOn: d("2026-03-01"), changedAt: new Date("2026-03-01T09:00:00Z") },
  ];
  assert.equal(statusOn("ACTIVE", sameDay.reverse(), d("2026-03-01")), "ACTIVE");
});

test("placements: half-open spans; joining is the first placement, or the file's creation", () => {
  const span = { startDate: d("2026-01-10"), endDate: d("2026-06-01") };
  assert.equal(covers(span, d("2026-01-09")), false);
  assert.equal(covers(span, d("2026-01-10")), true);
  assert.equal(covers(span, d("2026-05-31")), true);
  assert.equal(covers(span, d("2026-06-01")), false, "not on its end day");
  assert.equal(covers({ startDate: d("2026-01-10"), endDate: null }, d("2030-01-01")), true);

  const placements = [
    { unitId: "b", startDate: d("2026-06-01"), endDate: null },
    { unitId: "a", startDate: d("2025-09-15"), endDate: d("2026-06-01") },
  ];
  assert.equal(isoDay(joinedOn(placements, new Date("2026-12-01T10:00:00Z"))), "2025-09-15");
  assert.equal(isoDay(joinedOn([], new Date("2026-12-01T22:30:00Z"))), "2026-12-02", "the Beirut day of the file's creation");
  assert.equal(unitAt(placements, d("2026-05-31")), "a");
  assert.equal(unitAt(placements, d("2026-06-01")), "b");
  assert.equal(unitAt(placements, d("2025-01-01")), null);
  assert.equal(unitAt([{ unitId: "a", startDate: d("2025-09-15"), endDate: d("2026-06-01") }], d("2026-06-01")), "a", "the unit just left");
});

test("in the troop on a day: joined by then, not ended, in the unit of that day", () => {
  const member = {
    membershipStatus: "ENDED" as const,
    createdAt: new Date("2026-12-01T10:00:00Z"),
    placements: [
      { unitId: "a", startDate: d("2025-09-15"), endDate: d("2026-06-01") },
      { unitId: "b", startDate: d("2026-06-01"), endDate: d("2026-09-01") },
    ],
    changes: [
      { fromStatus: "ACTIVE" as const, toStatus: "SUSPENDED" as const, effectiveOn: d("2026-02-01"), changedAt: new Date("2026-02-01T10:00:00Z") },
      { fromStatus: "SUSPENDED" as const, toStatus: "ACTIVE" as const, effectiveOn: d("2026-03-01"), changedAt: new Date("2026-03-01T10:00:00Z") },
      { fromStatus: "ACTIVE" as const, toStatus: "ENDED" as const, effectiveOn: d("2026-09-01"), changedAt: new Date("2026-09-01T10:00:00Z") },
    ],
  };
  assert.equal(placeOn(member, d("2025-09-14")), null, "not joined yet");
  assert.deepEqual(placeOn(member, d("2025-09-15")), { status: "ACTIVE", unitId: "a" });
  assert.deepEqual(placeOn(member, d("2026-02-15")), { status: "SUSPENDED", unitId: "a" });
  assert.deepEqual(placeOn(member, d("2026-07-01")), { status: "ACTIVE", unitId: "b" });
  assert.equal(placeOn(member, d("2026-09-01")), null, "ended");
  // Never placed: at troop level from the day the file was created.
  const troopLevel = { membershipStatus: "ACTIVE" as const, createdAt: new Date("2026-12-01T10:00:00Z"), placements: [], changes: [] };
  assert.equal(placeOn(troopLevel, d("2026-11-30")), null);
  assert.deepEqual(placeOn(troopLevel, d("2026-12-01")), { status: "ACTIVE", unitId: null });
  // Joined, then between units: counted at troop level.
  const between = { ...troopLevel, placements: [{ unitId: "a", startDate: d("2026-01-01"), endDate: d("2026-03-01") }] };
  assert.deepEqual(placeOn(between, d("2026-04-01")), { status: "ACTIVE", unitId: null });
});

test("applications: free answers grouped by their words, months, percentages", () => {
  assert.equal(heardKey("  من   الأصدقاء \n"), "من الأصدقاء");
  assert.equal(heardKey("   "), "");
  assert.equal(monthOf(d("2026-12-15")), "2026-12");
  assert.equal(percent(null), null);
  assert.equal(percent(0.666), 67);
  assert.equal(percent(1), 100);
});
