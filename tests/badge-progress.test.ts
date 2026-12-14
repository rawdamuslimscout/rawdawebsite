import { test } from "node:test";
import assert from "node:assert/strict";
import {
  badgeStatus,
  checkRule,
  daysBetween,
  isOverdue,
  medalEarnedOn,
  missingText,
  presentationState,
  PRESENTATION_DAYS,
} from "@/modules/registry/badge-progress";

// Increment 8b: the rule of a member's badge, the follow-up and the medals
// (08 §2, §4, §7), as the screens explain them; the database checks the rule
// again when a badge is earned.

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const req = (number: number, opts: { compulsory?: boolean; active?: boolean } = {}) => ({
  id: `r${number}`,
  number,
  isCompulsory: opts.compulsory ?? false,
  isActive: opts.active ?? true,
});
const passed = (...numbers: number[]) => new Set(numbers.map((n) => `r${n}`));

// «راكب الدراجة» of the scouts: 7 of 9, with 8 and 9 compulsory.
const cyclist = [1, 2, 3, 4, 5, 6, 7].map((n) => req(n)).concat([req(8, { compulsory: true }), req(9, { compulsory: true })]);

test("a badge's status: earned, else stopped, else in progress", () => {
  assert.equal(badgeStatus({ earnedOn: null, stoppedOn: null }), "IN_PROGRESS");
  assert.equal(badgeStatus({ earnedOn: null, stoppedOn: day("2026-05-01") }), "STOPPED");
  assert.equal(badgeStatus({ earnedOn: day("2026-05-01"), stoppedOn: null }), "EARNED");
});

test("the rule: the badge's number of requirements, with every compulsory one", () => {
  assert.deepEqual(checkRule(7, cyclist, passed(1, 2, 3, 4, 5, 6)), { needed: 7, passed: 6, compulsoryMissing: [8, 9], met: false });
  // Seven passed, but not the compulsory ones.
  assert.deepEqual(checkRule(7, cyclist, passed(1, 2, 3, 4, 5, 6, 7)), { needed: 7, passed: 7, compulsoryMissing: [8, 9], met: false });
  assert.equal(checkRule(7, cyclist, passed(1, 2, 3, 4, 5, 8, 9)).met, true);
  assert.equal(checkRule(7, cyclist, passed(1, 2, 3, 4, 5, 6, 7, 8, 9)).met, true);
  assert.equal(checkRule(7, cyclist, passed(1, 2, 3, 4, 8, 9)).met, false);
});

test("the rule: no number means all the active requirements, and none passed never earns", () => {
  const three = [req(1), req(2), req(3)];
  assert.deepEqual(checkRule(null, three, passed(1, 2)), { needed: 3, passed: 2, compulsoryMissing: [], met: false });
  assert.equal(checkRule(null, three, passed(1, 2, 3)).met, true);
  assert.equal(checkRule(null, [], passed()).met, false);
  assert.equal(checkRule(0, three, passed()).met, false);
});

test("the rule: a requirement withdrawn from the catalogue no longer counts, passed or not", () => {
  const list = [req(1), req(2), req(3, { active: false }), req(4, { compulsory: true, active: false })];
  // Withdrawn 3 is not counted though passed; withdrawn compulsory 4 is not missing.
  assert.deepEqual(checkRule(null, list, passed(1, 3)), { needed: 2, passed: 1, compulsoryMissing: [], met: false });
  assert.equal(checkRule(null, list, passed(1, 2)).met, true);
});

test("what is missing, in a sentence", () => {
  assert.equal(missingText(checkRule(7, cyclist, passed(1, 2, 3, 4, 5, 6, 7, 8, 9))), "");
  assert.equal(missingText(checkRule(7, cyclist, passed(1, 2, 3, 4, 5, 6))), "بقي متطلبان، ومنها الإلزامي رقم 8 ورقم 9.");
  assert.equal(missingText(checkRule(7, cyclist, passed(1, 2, 3, 4, 5, 8))), "بقي متطلب واحد، ومنها الإلزامي رقم 9.");
  assert.equal(missingText(checkRule(7, cyclist, passed(8, 9))), "بقي 5 متطلبات.");
  assert.equal(missingText(checkRule(null, [req(1), req(2)], passed())), "بقي متطلبان.");
  assert.equal(missingText(checkRule(null, [], passed())), "بقي متطلب واحد.");
});

test("overdue: in progress for longer than the guide's delay", () => {
  const today = day("2026-12-14");
  assert.equal(daysBetween(day("2026-09-30"), today), 75);
  const row = (chosen: string, more: { earnedOn?: Date; stoppedOn?: Date } = {}) => ({
    chosenOn: day(chosen),
    earnedOn: more.earnedOn ?? null,
    stoppedOn: more.stoppedOn ?? null,
  });
  assert.equal(isOverdue(row("2026-09-30"), 75, today), false);
  assert.equal(isOverdue(row("2026-09-29"), 75, today), true);
  assert.equal(isOverdue(row("2026-09-29", { earnedOn: day("2026-12-01") }), 75, today), false);
  assert.equal(isOverdue(row("2026-09-29", { stoppedOn: day("2026-12-01") }), 75, today), false);
  assert.equal(isOverdue({ chosenOn: null, earnedOn: null, stoppedOn: null }, 75, today), false);
});

test("presentation: earned and not presented, late after a month; badges entered later are not followed", () => {
  const today = day("2026-12-14");
  assert.equal(PRESENTATION_DAYS, 30);
  const earned = (on: string) => ({ earnedOn: day(on), presentedOn: null, enteredLater: false });
  assert.deepEqual(presentationState(earned("2026-11-14"), today), { late: false });
  assert.deepEqual(presentationState(earned("2026-11-13"), today), { late: true });
  assert.equal(presentationState({ ...earned("2026-11-13"), presentedOn: day("2026-12-01") }, today), null);
  assert.equal(presentationState({ ...earned("2026-11-13"), enteredLater: true }, today), null);
  assert.equal(presentationState({ earnedOn: null, presentedOn: null, enteredLater: false }, today), null);
});

test("a medal: earned on the day of the badge that completed the group's number", () => {
  const group = { id: "g", medalBadgeCount: 4 };
  const days = ["2026-06-01", "2026-02-01", "2026-09-01", "2026-04-01", "2026-11-01"].map(day);
  assert.deepEqual(medalEarnedOn(group, days), day("2026-09-01"));
  assert.equal(medalEarnedOn(group, days.slice(0, 3)), null);
  assert.equal(medalEarnedOn({ id: "g", medalBadgeCount: null }, days), null);
  // The input is not reordered.
  assert.deepEqual(days[0], day("2026-06-01"));
});
