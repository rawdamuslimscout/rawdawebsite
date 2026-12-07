import { test } from "node:test";
import assert from "node:assert/strict";
import { PERMISSIONS } from "@/modules/access";
import { PERMISSION_GROUPS, formatDay } from "@/modules/registry/labels";

test("the roles screen names every permission of the catalog exactly once, and nothing else", () => {
  const listed = PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => p.key));
  assert.equal(new Set(listed).size, listed.length, "no duplicates");
  assert.deepEqual([...listed].sort(), [...PERMISSIONS].sort());
  for (const g of PERMISSION_GROUPS) for (const p of g.permissions) assert.match(p.label, /[؀-ۿ]/, p.key);
});

test("dates are shown as stored calendar days", () => {
  assert.equal(formatDay(new Date("2026-03-01T00:00:00.000Z")), "2026-03-01");
  assert.equal(formatDay(null), "");
  assert.equal(formatDay("not a date"), "");
});
