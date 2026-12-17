import { test } from "node:test";
import assert from "node:assert/strict";
import {
  available,
  BORROWER_KINDS,
  BORROWER_LABELS,
  CONDITION_LABELS,
  EQUIPMENT_CONDITIONS,
  EQUIPMENT_SOURCES,
  LEAVE_REASON_LABELS,
  LEAVE_REASONS,
  loanState,
  loanStateKey,
  MAX_QUANTITY,
  MOVEMENT_KINDS,
  MOVEMENT_LABELS,
  parseQuantity,
  SOURCE_LABELS,
  SOURCE_NOTE_HINTS,
  stocktakeLineResult,
} from "@/modules/registry/equipment-rules";
import { PERMISSIONS } from "@/modules/access";
import { PERMISSION_GROUPS } from "@/modules/registry/labels";

/** The stores' pure rules (increment 12d, D124). */

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

test("the conditions are the troop's four, best first, each with its word", () => {
  assert.deepEqual([...EQUIPMENT_CONDITIONS], ["EXCELLENT", "VERY_GOOD", "GOOD", "POOR"]);
  assert.deepEqual(
    EQUIPMENT_CONDITIONS.map((c) => CONDITION_LABELS[c]),
    ["ممتاز", "جيد جدًّا", "جيد", "سيّئ"],
  );
});

test("every source, reason, movement and borrower kind has its words", () => {
  for (const s of EQUIPMENT_SOURCES) assert.ok(SOURCE_LABELS[s] && SOURCE_NOTE_HINTS[s], s);
  for (const r of LEAVE_REASONS) assert.ok(LEAVE_REASON_LABELS[r], r);
  for (const k of MOVEMENT_KINDS) assert.ok(MOVEMENT_LABELS[k], k);
  for (const k of BORROWER_KINDS) assert.ok(BORROWER_LABELS[k], k);
  // §8: an item leaves for damage, loss or a gift; a move to another store is a movement of its own.
  assert.deepEqual([...LEAVE_REASONS], ["DAMAGED", "LOST", "GIVEN", "OTHER"]);
  assert.deepEqual([...MOVEMENT_KINDS], ["LEFT", "MOVED", "CONDITION"]);
});

test("a count is whole digits, Arabic-Indic too, from its minimum up to the most a line holds", () => {
  assert.equal(parseQuantity("12"), 12);
  assert.equal(parseQuantity(" ١٢ "), 12);
  assert.equal(parseQuantity("۳"), 3);
  assert.equal(parseQuantity("0"), null);
  assert.equal(parseQuantity("0", 0), 0);
  assert.equal(parseQuantity(String(MAX_QUANTITY)), MAX_QUANTITY);
  assert.equal(parseQuantity(String(MAX_QUANTITY + 1)), null);
  for (const bad of ["", "1.5", "-2", "2 3", "abc", "1e3", null, undefined]) assert.equal(parseQuantity(bad as string), null, String(bad));
});

test("what may leave or be lent is what is in the store: held less lent, never below zero", () => {
  assert.equal(available({ held: 10, onLoan: 3 }), 7);
  assert.equal(available({ held: 3, onLoan: 3 }), 0);
  assert.equal(available({ held: 0, onLoan: 0 }), 0);
  assert.equal(available({ held: 1, onLoan: 2 }), 0);
});

test("a loan is out while a line is not back, late after its day, and what did not come back is lost", () => {
  const today = day("2026-12-17");
  const out = { dueOn: day("2026-12-16"), cancelledAt: null, items: [{ quantity: 4, returnedOn: null, returnedQuantity: null }] };
  assert.deepEqual(loanState(out, today), { out: true, overdue: true, returned: false, lost: 0 });
  assert.equal(loanStateKey(loanState(out, today), false), "overdue");
  // Due today: not late yet.
  assert.equal(loanState({ ...out, dueOn: today }, today).overdue, false);
  assert.equal(loanStateKey(loanState({ ...out, dueOn: today }, today), false), "out");

  const back = {
    dueOn: day("2026-12-10"),
    cancelledAt: null,
    items: [
      { quantity: 4, returnedOn: day("2026-12-09"), returnedQuantity: 3 },
      { quantity: 2, returnedOn: day("2026-12-12"), returnedQuantity: 2 },
    ],
  };
  assert.deepEqual(loanState(back, today), { out: false, overdue: false, returned: true, lost: 1 });
  assert.equal(loanStateKey(loanState(back, today), false), "returned");

  // One line back, one not: still out, and late.
  const part = { ...back, items: [back.items[0], { quantity: 2, returnedOn: null, returnedQuantity: null }] };
  assert.deepEqual(loanState(part, today), { out: true, overdue: true, returned: false, lost: 1 });

  // Cancelled: neither out nor returned.
  const cancelled = { ...out, cancelledAt: new Date() };
  assert.deepEqual(loanState(cancelled, today), { out: false, overdue: false, returned: false, lost: 0 });
  assert.equal(loanStateKey(loanState(cancelled, today), true), "cancelled");
});

test("a stocktake line says what was not found, and a change of condition only for what was found", () => {
  assert.deepEqual(stocktakeLineResult({ expected: 5, counted: 3, condition: "GOOD", conditionFound: "GOOD" }), { missing: 2, changed: false });
  assert.deepEqual(stocktakeLineResult({ expected: 5, counted: 5, condition: "GOOD", conditionFound: "POOR" }), { missing: 0, changed: true });
  assert.deepEqual(stocktakeLineResult({ expected: 5, counted: 0, condition: "GOOD", conditionFound: "POOR" }), { missing: 5, changed: false });
});

test("the equipment permissions exist and are labelled under «أمانة التجهيزات»", () => {
  for (const p of ["equipment.read", "equipment.oversee", "equipment.manage"]) assert.ok((PERMISSIONS as readonly string[]).includes(p), p);
  const group = PERMISSION_GROUPS.find((g) => g.label === "أمانة التجهيزات");
  assert.ok(group);
  assert.deepEqual(
    group.permissions.map((p) => p.key),
    ["equipment.read", "equipment.oversee", "equipment.manage"],
  );
});
