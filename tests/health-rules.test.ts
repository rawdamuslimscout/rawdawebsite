import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { OFFICE_OPTIONS, PERMISSIONS, PROTECTED_PERMISSIONS } from "@/modules/access";
import { answerTo, applyProposal, changedQuestions, HEALTH_FIELDS, mergeAnswers, NO_ANSWERS, proposalOf, proposedSchema, type HealthAnswers } from "@/modules/registry/health-rules";
import { HEALTH_FIELD_LABELS } from "@/modules/registry/labels";

// Increment 12a2: how a member's health answers change, and what a waiting proposal holds.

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

test("what changed: a question once, for its answer or its details", () => {
  assert.deepEqual(changedQuestions(some, some), []);
  assert.deepEqual(changedQuestions(some, { ...some, chronicDiseasesDetails: "ربو خفيف" }), ["chronicDiseases"]);
  assert.deepEqual(changedQuestions(some, { ...some, surgery: "YES", surgeryDetails: "x", bloodType: null }), ["bloodType", "surgery"]);
});

test("a proposal holds only what it changes, and applies on answers that moved meanwhile", () => {
  const after = mergeAnswers(some, { chronicDiseases: "YES", chronicDiseasesDetails: "ربو وسكري", polioVaccine: "YES" }).next;
  const proposed = proposalOf(after, changedQuestions(some, after));
  assert.deepEqual(proposed, { polioVaccine: "YES", chronicDiseases: { answer: "YES", details: "ربو وسكري" } });
  assert.deepEqual(proposedSchema.parse(JSON.parse(JSON.stringify(proposed))), proposed);
  assert.deepEqual(applyProposal(some, proposed), after);
  // Someone answered «لا» to the same question, and changed another, meanwhile: the answer comes whole, the other stays.
  const moved: HealthAnswers = { ...some, chronicDiseases: "NO", chronicDiseasesDetails: null, bloodType: "O_NEG" };
  const now = applyProposal(moved, proposed);
  assert.equal(now.bloodType, "O_NEG");
  assert.deepEqual(answerTo(now, "chronicDiseases"), { value: "YES", details: "ربو وسكري" });
  // Clearing the blood type is a change of its own, not an absence.
  assert.deepEqual(applyProposal(some, proposalOf({ ...some, bloodType: null }, ["bloodType"])).bloodType, null);
});

test("a stored proposal that isn't one is refused", () => {
  for (const bad of [{ other: "YES" }, { surgery: "YES" }, { surgery: { answer: "YES", details: null } }, { surgery: { answer: "NO", details: "x" } }, { polioVaccine: "MAYBE" }]) {
    assert.equal(proposedSchema.safeParse(bad).success, false, JSON.stringify(bad));
  }
});

test("every question has its label, and the database knows the same list", () => {
  assert.deepEqual(Object.keys(HEALTH_FIELD_LABELS).sort(), [...HEALTH_FIELDS].sort());
  const sql = readFileSync(join(process.cwd(), "prisma/migrations/20261216120000_health_change_requests/migration.sql"), "utf8");
  const list = /"fields" <@ ARRAY\[([^\]]*)\]/.exec(sql)?.[1] ?? "";
  assert.deepEqual([...list.matchAll(/'(\w+)'/g)].map((m) => m[1]).sort(), [...HEALTH_FIELDS].sort());
});

test("proposing is a protected permission, never an option a leader hands out", () => {
  assert.ok(PERMISSIONS.includes("members.health.propose"));
  assert.ok(PROTECTED_PERMISSIONS.has("members.health.propose"));
  for (const options of Object.values(OFFICE_OPTIONS)) assert.ok(!options.some((o) => PROTECTED_PERMISSIONS.has(o.permission)));
});
