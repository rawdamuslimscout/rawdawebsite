import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HEALTH_FOLLOWS, OFFICE_OPTIONS, PERMISSIONS } from "@/modules/access";
import { HEALTH_FIELDS, mergeAnswers, NO_ANSWERS, type HealthAnswers } from "@/modules/registry/health-rules";
import { HEALTH_FIELD_LABELS } from "@/modules/registry/labels";

// Increment 12a2: how a member's health answers change. Since 14b (D132) nothing waits:
// health goes with the member's file.

const some: HealthAnswers = { ...NO_ANSWERS, bloodType: "A_POS", surgery: "NO", chronicDiseases: "YES", chronicDiseasesDetails: "ربو" };

test("merging: an absent field keeps its answer, details go with «نعم» only", () => {
  assert.deepEqual(mergeAnswers(some, {}), { next: some, missing: [] });
  const { next } = mergeAnswers(some, { bloodType: "", chronicDiseases: "NO", surgery: "YES", surgeryDetails: "  الزائدة  " });
  assert.equal(next.bloodType, null);
  assert.equal(next.chronicDiseasesDetails, null, "details of a withdrawn yes go");
  assert.equal(next.surgeryDetails, "الزائدة");
  assert.deepEqual(mergeAnswers(some, { regularMedication: "YES", surgery: "YES", surgeryDetails: " " }).missing, ["surgeryDetails", "regularMedicationDetails"]);
  assert.deepEqual(mergeAnswers(some, { chronicDiseases: "YES" }).missing, [], "the details already stored are enough");
  assert.deepEqual(mergeAnswers(some, { surgery: "NO", surgeryDetails: "x" }).next.surgeryDetails, null);
});

test("every question has its label, and the database knows the same list", () => {
  assert.deepEqual(Object.keys(HEALTH_FIELD_LABELS).sort(), [...HEALTH_FIELDS].sort());
  const sql = readFileSync(join(process.cwd(), "prisma/migrations/20261216120000_health_change_requests/migration.sql"), "utf8");
  const list = /"fields" <@ ARRAY\[([^\]]*)\]/.exec(sql)?.[1] ?? "";
  assert.deepEqual([...list.matchAll(/'(\w+)'/g)].map((m) => m[1]).sort(), [...HEALTH_FIELDS].sort());
});

test("health has no permission of its own: it follows the file, and no office or proposal hands it out (D132)", () => {
  assert.deepEqual(HEALTH_FOLLOWS, { "members.health.read": "members.read", "members.health.write": "members.personal.write" });
  for (const gone of ["members.health.read", "members.health.write", "members.health.propose", "members.export.health", "roles.grant.health"]) {
    assert.ok(!(PERMISSIONS as readonly string[]).includes(gone), gone);
    for (const options of Object.values(OFFICE_OPTIONS)) assert.ok(!options.some((o) => o.permission === gone), gone);
  }
});
