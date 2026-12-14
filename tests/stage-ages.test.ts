import { test } from "node:test";
import assert from "node:assert/strict";
import { inStage, stageAgesText, stageForAge, suggestUnit, type UnitChoice } from "../src/modules/registry/stage-ages";

// The troop's four stages (D110): half-open, a child who turns 10 is a scout.
const STAGES = [
  { id: "cubs", labelAr: "الجراميز والزهرات", fromAge: 7, untilAge: 10 },
  { id: "scouts", labelAr: "الكشافة والمرشدات", fromAge: 10, untilAge: 14 },
  { id: "advanced", labelAr: "الكشاف المتقدّم", fromAge: 14, untilAge: 17 },
  { id: "rovers", labelAr: "الجوّالة والدليلات", fromAge: 17, untilAge: 24 },
];

const unit = (id: string, stageId: string | null, gender: UnitChoice["gender"]): UnitChoice => ({ id, title: id, stageId, gender });

test("stage-ages: a stage holds its first age, not its last", () => {
  assert.equal(inStage(STAGES[0], 7), true);
  assert.equal(inStage(STAGES[0], 9), true);
  assert.equal(inStage(STAGES[0], 10), false);
  assert.equal(inStage(STAGES[1], 10), true);
  assert.equal(inStage({ fromAge: null, untilAge: null }, 12), false, "a stage without ages holds no one");
  assert.equal(inStage({ fromAge: 17, untilAge: null }, 40), true);
  assert.equal(inStage({ fromAge: null, untilAge: 10 }, 3), true);
});

test("stage-ages: each age in one stage; younger and older in none", () => {
  assert.deepEqual(
    [6, 7, 9, 10, 13, 14, 16, 17, 23, 24].map((age) => stageForAge(STAGES, age)?.id ?? null),
    [null, "cubs", "cubs", "scouts", "scouts", "advanced", "advanced", "rovers", "rovers", null],
  );
});

test("stage-ages: the ages as the registry writes them", () => {
  assert.equal(stageAgesText(7, 10), "7–10");
  assert.equal(stageAgesText(17, null), "17+");
  assert.equal(stageAgesText(null, 10), "حتّى 10");
  assert.equal(stageAgesText(null, null), "");
});

test("stage-ages: the unit of the stage of the age on the joining day, for the child's gender", () => {
  const units = [
    unit("koala", "cubs", "MALE"),
    unit("cherry", "cubs", "FEMALE"),
    unit("omar", "scouts", "MALE"),
    unit("khadija", "scouts", "FEMALE"),
    unit("abubakr", "advanced", "MALE"),
    unit("maryam", "advanced", "FEMALE"),
  ];
  const boy = { gender: "MALE" as const, dateOfBirth: "2016-09-20" };
  // 9 the day before his birthday, 10 on it: the joining day decides.
  const before = suggestUnit(STAGES, units, boy, "2026-09-19");
  assert.equal(before.age, 9);
  assert.equal(before.stage?.id, "cubs");
  assert.equal(before.suggested?.id, "koala");
  assert.deepEqual(before.matches.map((u) => u.id), ["koala"]);
  const on = suggestUnit(STAGES, units, boy, "2026-09-20");
  assert.equal(on.age, 10);
  assert.equal(on.suggested?.id, "omar");

  const girl = suggestUnit(STAGES, units, { gender: "FEMALE", dateOfBirth: "2011-01-05" }, "2026-12-14");
  assert.equal(girl.age, 15);
  assert.equal(girl.suggested?.id, "maryam");
});

test("stage-ages: units without a gender are offered after the child's own; a choice is not made for the person accepting", () => {
  const child = { gender: "FEMALE" as const, dateOfBirth: "2014-06-01" }; // 12 on 2026-12-14
  // Not set yet: the only unit of the stage without a gender is chosen.
  assert.equal(suggestUnit(STAGES, [unit("a", "scouts", null), unit("b", "cubs", null)], child, "2026-12-14").suggested?.id, "a");
  // Two without a gender: offered, none chosen.
  const two = suggestUnit(STAGES, [unit("a", "scouts", null), unit("b", "scouts", null)], child, "2026-12-14");
  assert.equal(two.suggested, null);
  assert.deepEqual(two.matches.map((u) => u.id), ["a", "b"]);
  // Her own first, then those without a gender; the other gender's never.
  const mixed = suggestUnit(STAGES, [unit("m", "scouts", null), unit("boys", "scouts", "MALE"), unit("girls", "scouts", "FEMALE")], child, "2026-12-14");
  assert.equal(mixed.suggested?.id, "girls");
  assert.deepEqual(mixed.matches.map((u) => u.id), ["girls", "m"]);
  // Two of her own: a choice.
  assert.equal(suggestUnit(STAGES, [unit("g1", "scouts", "FEMALE"), unit("g2", "scouts", "FEMALE")], child, "2026-12-14").suggested, null);
  // Only the other gender's units: nothing chosen, nothing offered.
  const none = suggestUnit(STAGES, [unit("boys", "scouts", "MALE")], child, "2026-12-14");
  assert.deepEqual([none.stage?.id, none.matches.length, none.suggested], ["scouts", 0, null]);
});

test("stage-ages: no stage without a valid date of birth or joining day, or outside the stages' ages", () => {
  const units = [unit("a", "cubs", null)];
  assert.deepEqual(suggestUnit(STAGES, units, { gender: "MALE", dateOfBirth: null }, "2026-12-14"), { age: null, stage: null, matches: [], suggested: null });
  assert.equal(suggestUnit(STAGES, units, { gender: "MALE", dateOfBirth: "2016-01-01" }, "").age, null);
  assert.equal(suggestUnit(STAGES, units, { gender: "MALE", dateOfBirth: "2016-13-01" }, "2026-12-14").age, null);
  const tooYoung = suggestUnit(STAGES, units, { gender: "MALE", dateOfBirth: "2021-01-01" }, "2026-12-14");
  assert.deepEqual([tooYoung.age, tooYoung.stage, tooYoung.suggested], [5, null, null]);
});
