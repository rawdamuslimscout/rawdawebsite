import { test } from "node:test";
import assert from "node:assert/strict";
import { activityDays, healthAnswer, onHealthSheet, sheetDay } from "@/modules/registry/health-sheet";

// Increment 10c: the health sheet's own rules (D114): its days, the day it
// opens on, who is on it, and how an answer reads.

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

test("an activity's days, first to last", () => {
  assert.deepEqual(activityDays(day("2026-12-20"), null), ["2026-12-20"]);
  assert.deepEqual(activityDays(day("2026-12-30"), day("2027-01-02")), ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
});

test("the day the sheet opens on", () => {
  const camp = ["2026-12-20", "2026-12-21", "2026-12-22"];
  assert.equal(sheetDay(camp, "2026-12-15"), "2026-12-20", "before: the first day");
  assert.equal(sheetDay(camp, "2026-12-21"), "2026-12-21", "during: today");
  assert.equal(sheetDay(camp, "2027-01-05"), "2026-12-22", "after: the last day");
  assert.equal(sheetDay(camp, "2026-12-15", "2026-12-22"), "2026-12-22", "a day asked for");
  assert.equal(sheetDay(camp, "2026-12-15", "2026-12-25"), "2026-12-20", "a day outside: the default");
  assert.equal(sheetDay(camp, "2026-12-15", "not a day"), "2026-12-20");
});

test("who is on the sheet", () => {
  const base = { expected: true, apart: false, ended: false, status: null };
  assert.equal(onHealthSheet(base), true, "expected");
  assert.equal(onHealthSheet({ ...base, apart: true }), false, "suspended, inactive or away");
  assert.equal(onHealthSheet({ ...base, ended: true }), false, "membership ended");
  assert.equal(onHealthSheet({ ...base, expected: false }), false, "not on the day's sheet");
  assert.equal(onHealthSheet({ ...base, status: "ABSENT" }), false, "marked absent");
  assert.equal(onHealthSheet({ ...base, status: "EXCUSED" }), false, "excused");
  assert.equal(onHealthSheet({ ...base, expected: false, status: "PRESENT" }), true, "added by name");
  assert.equal(onHealthSheet({ ...base, apart: true, status: "LATE" }), true, "set apart, but came");
});

test("an answer as the sheet shows it", () => {
  assert.deepEqual(healthAnswer("YES", "  ربو  "), { text: "نعم: ربو", flag: true });
  assert.deepEqual(healthAnswer("YES", null), { text: "نعم", flag: true });
  assert.deepEqual(healthAnswer("YES", "   "), { text: "نعم", flag: true });
  assert.deepEqual(healthAnswer("NO", "ignored"), { text: "لا", flag: false });
  assert.deepEqual(healthAnswer("UNKNOWN", null), { text: "غير معروف", flag: false });
  assert.equal(healthAnswer("NOT_PROVIDED", "x"), null);
});
