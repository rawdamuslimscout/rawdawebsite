import { test } from "node:test";
import assert from "node:assert/strict";
import { letterNumber } from "@/modules/registry/letter-rules";
import { keepsLetters, leadsLetters, readsLetters } from "@/modules/registry/letters";
import { groupPlace } from "@/modules/registry/register-places";
import { parseRegisterPlace, registerPlaceKey } from "@/modules/registry/register-rules";
import type { Grants, ScopeRef } from "@/modules/access";

// The secretariat's letters (increment 12b1, D118): the parts with no database.

test("a letter's number, as it is written on it", () => {
  assert.equal(letterNumber({ direction: "OUTGOING", number: 7, year: 2026 }), "7/2026 ص");
  assert.equal(letterNumber({ direction: "INCOMING", number: 3, year: 2027 }), "3/2027 و");
});

test("a register's name in an address: the troop, a unit or a group, and nothing else", () => {
  assert.deepEqual(parseRegisterPlace("troop"), { level: "TROOP" });
  assert.deepEqual(parseRegisterPlace("unit-clx01"), { level: "UNIT", unitId: "clx01" });
  assert.deepEqual(parseRegisterPlace("group-clx02"), { level: "GROUP", groupId: "clx02" });
  for (const bad of ["", "Troop", "unit-", "unit", "files", "group-a/b", "group-a b", "unit-" + "x".repeat(65), "troop-1"]) {
    assert.equal(parseRegisterPlace(bad), null, bad);
  }
  for (const p of [
    { unitId: null, groupId: null },
    { unitId: "u1", groupId: null },
    { unitId: "u1", groupId: "g1" },
  ]) {
    const ref = parseRegisterPlace(registerPlaceKey(p))!;
    assert.equal(ref.level, p.groupId ? "GROUP" : p.unitId ? "UNIT" : "TROOP");
  }
});

const unit = { id: "u1", title: "فرقة عمر", stage: { groupTermAr: "طليعة", groupOffices: true } };

test("a group's register: named with its stage's word once, closed when archived or where groups have no offices", () => {
  assert.equal(groupPlace({ id: "g1", name: "النسر", isActive: true }, unit).title, "طليعة النسر (فرقة عمر)");
  assert.equal(groupPlace({ id: "g1", name: "طليعة النسر", isActive: true }, unit).title, "طليعة النسر (فرقة عمر)");
  assert.equal(groupPlace({ id: "g1", name: "النسر", isActive: true }, { ...unit, stage: null }).title, "مجموعة النسر (فرقة عمر)");
  assert.equal(groupPlace({ id: "g1", name: "النسر", isActive: true }, unit).open, true);
  assert.equal(groupPlace({ id: "g1", name: "النسر", isActive: false }, unit).open, false);
  assert.equal(groupPlace({ id: "g1", name: "البيضاء", isActive: true }, { ...unit, stage: { groupTermAr: "سداسية", groupOffices: false } }).open, false);
});

const TROOP = { level: "TROOP", unitId: null, groupId: null } as const;
const U1 = { level: "UNIT", unitId: "u1", groupId: null } as const;
const U2 = { level: "UNIT", unitId: "u2", groupId: null } as const;
const G1 = { level: "GROUP", unitId: "u1", groupId: "g1" } as const;
const G2 = { level: "GROUP", unitId: "u1", groupId: "g2" } as const;

const grants = (scope: ScopeRef, ...permissions: string[]): Grants => ({
  userId: "x",
  grants: [{ assignmentId: "a", roleId: "r", roleKey: "k", grantsAll: false, permissions: new Set(permissions), scope }],
});
const reads = (g: Grants) => [TROOP, U1, U2, G1, G2].filter((p) => readsLetters(g, p)).map((p) => p.groupId ?? p.unitId ?? "troop");
const keeps = (g: Grants) => [TROOP, U1, U2, G1, G2].filter((p) => keepsLetters(g, p)).map((p) => p.groupId ?? p.unitId ?? "troop");

test("reading is of one's own level; overseeing of every level below; keeping never of another's", () => {
  // The troop's treasurer: the troop's letters, and no unit's.
  assert.deepEqual(reads(grants({ type: "ORGANIZATION" }, "letters.read")), ["troop"]);
  assert.deepEqual(reads(grants({ type: "ORGANIZATION" }, "letters.read", "letters.oversee")), ["troop", "u1", "u2", "g1", "g2"]);
  assert.deepEqual(reads(grants({ type: "UNIT", unitId: "u1" }, "letters.read")), ["u1"]);
  assert.deepEqual(reads(grants({ type: "UNIT", unitId: "u1" }, "letters.oversee")), ["u1", "g1", "g2"]);
  assert.deepEqual(reads(grants({ type: "GROUP", groupId: "g1" }, "letters.read")), ["g1"]);
  assert.deepEqual(reads(grants({ type: "GROUP", groupId: "g1" }, "members.read")), []);
  // The troop's secretary keeps the troop's register only; whoever keeps one reads it.
  assert.deepEqual(keeps(grants({ type: "ORGANIZATION" }, "letters.read", "letters.oversee", "letters.manage")), ["troop"]);
  assert.deepEqual(keeps(grants({ type: "UNIT", unitId: "u1" }, "letters.manage")), ["u1"]);
  assert.deepEqual(reads(grants({ type: "UNIT", unitId: "u1" }, "letters.manage")), ["u1"]);
  // An "all permissions" role for the troop reads everything, and keeps the troop's.
  const admin: Grants = { userId: "x", grants: [{ ...grants({ type: "ORGANIZATION" }).grants[0], grantsAll: true }] };
  assert.deepEqual(reads(admin), ["troop", "u1", "u2", "g1", "g2"]);
  assert.deepEqual(keeps(admin), ["troop"]);
});

test("the level's leader, for the decisions that wait", () => {
  assert.equal(leadsLetters(grants({ type: "UNIT", unitId: "u1" }, "letters.read", "offices.manage"), U1), true);
  assert.equal(leadsLetters(grants({ type: "UNIT", unitId: "u1" }, "letters.read", "offices.manage"), G1), false);
  assert.equal(leadsLetters(grants({ type: "UNIT", unitId: "u1" }, "letters.read"), U1), false, "a treasurer");
});
