import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isPermission,
  isProtected,
  neededToGive,
  OFFICE_OPTIONS,
  officeOptionsOf,
  withNeeded,
  withOfficeOptions,
  type OfficeLevel,
} from "@/modules/access";
import { positionTitle, type TitleUnit } from "@/modules/registry/structure";

// What a level's leader may change in its offices (12-offices.md §4 and §10,
// D115), and how an office is named in each stage. The database side is in
// tests/integration/offices.int.ts.

const LEVELS: OfficeLevel[] = ["TROOP", "UNIT", "GROUP"];
const treasurer = { key: "unit_treasurer", level: "UNIT" } as const;
const training = { key: "troop_training_leader", level: "TROOP" } as const;

test("the options never include health, accounts, roles, appointments or the options themselves", () => {
  const never = [
    "users.manage",
    "roles.manage",
    "audit.read",
    "offices.manage",
    "positions.manage",
    "appointments.manage",
    "members.export.health",
  ];
  for (const level of LEVELS) {
    const permissions = OFFICE_OPTIONS[level].map((o) => o.permission);
    assert.equal(new Set(permissions).size, permissions.length, `${level}: no option twice`);
    for (const o of OFFICE_OPTIONS[level]) {
      assert.ok(isPermission(o.permission), o.permission);
      assert.ok(!isProtected(o.permission), `${level}: ${o.permission} is health`);
      assert.ok(!never.includes(o.permission), `${level}: ${o.permission}`);
      assert.match(o.label, /[؀-ۿ]/);
      if (o.needs) assert.ok(permissions.includes(o.needs), `${level}: ${o.permission} needs an option of the same level`);
    }
  }
  // Restricted data, former members, the applications and every level's letters and minutes are the troop's: never an option of a unit or a group.
  for (const p of ["members.restricted.read", "members.former.read", "applications.read", "site.content", "letters.oversee", "meetings.oversee"] as const) {
    assert.ok(!OFFICE_OPTIONS.UNIT.some((o) => o.permission === p) && !OFFICE_OPTIONS.GROUP.some((o) => o.permission === p), p);
  }
});

test("the leaders', secretaries' and council members' offices are fixed; every other one has its level's options", () => {
  for (const [key, level] of [
    ["troop_leader", "TROOP"],
    ["troop_secretary", "TROOP"],
    ["troop_council_member", "TROOP"],
    ["unit_leader", "UNIT"],
    ["unit_secretary", "UNIT"],
    ["unit_council_member", "UNIT"],
    ["group_leader", "GROUP"],
    ["group_secretary", "GROUP"],
  ] as const) {
    assert.deepEqual(officeOptionsOf({ key, level }), [], key);
    // A stored row changes nothing there.
    assert.deepEqual([...withOfficeOptions({ key, level }, ["members.read"], [{ permission: "members.personal.read", allowed: true }])], ["members.read"]);
  }
  assert.equal(officeOptionsOf(treasurer), OFFICE_OPTIONS.UNIT);
  assert.equal(officeOptionsOf({ key: "custom-of-a-group", level: "GROUP" }), OFFICE_OPTIONS.GROUP);
});

test("an option brings what it needs", () => {
  assert.deepEqual([...withNeeded(training, ["reports.export"])].sort(), ["members.read", "reports.export", "reports.view"]);
  assert.deepEqual([...withNeeded(treasurer, ["members.personal.read"])].sort(), ["members.personal.read", "members.read"]);
  assert.deepEqual([...withNeeded(treasurer, [])], []);
  // Whoever keeps the letters reads them (increment 12b1).
  assert.deepEqual([...withNeeded(treasurer, ["letters.manage"])].sort(), ["letters.manage", "letters.read"]);
  // And whoever writes the minutes reads them (increment 12b2); their closing is final, nobody approves them (D120).
  assert.deepEqual([...withNeeded(treasurer, ["meetings.manage"])].sort(), ["meetings.manage", "meetings.read"]);
  for (const level of LEVELS) assert.ok(!OFFICE_OPTIONS[level].some((o) => (o.permission as string) === "meetings.approve"), level);
});

test("an office may do its role's permissions, with its leader's changes; unknown, foreign and health rows change nothing", () => {
  const role = ["dashboard.view", "members.read", "courses.write", "not.a.permission"];
  assert.deepEqual([...withOfficeOptions(training, role, [])].sort(), ["courses.write", "dashboard.view", "members.read"]);
  assert.deepEqual(
    [
      ...withOfficeOptions(training, role, [
        { permission: "courses.write", allowed: false },
        { permission: "reports.view", allowed: true },
        { permission: "members.health.read", allowed: true },
        { permission: "users.manage", allowed: true },
        { permission: "not.a.permission", allowed: true },
        { permission: "dashboard.view", allowed: false }, // not an option: stays
      ]),
    ].sort(),
    ["dashboard.view", "members.read", "reports.view"],
  );
  // A unit's office never gets a troop's option.
  assert.deepEqual([...withOfficeOptions(treasurer, [], [{ permission: "members.restricted.read", allowed: true }])], []);
});

test("giving an office takes its role and what was turned on in it, except the work its leader hands out", () => {
  const on = (permission: string) => ({ permission, allowed: true });
  const choices = [on("members.personal.read"), on("attendance.record"), on("activities.manage")];
  assert.deepEqual([...neededToGive(treasurer, ["dashboard.view"], choices)].sort(), ["dashboard.view", "members.personal.read"]);
  // In one's own office everything counts.
  assert.deepEqual([...neededToGive(treasurer, ["dashboard.view"], choices, true)].sort(), [
    "activities.manage",
    "attendance.record",
    "dashboard.view",
    "members.personal.read",
  ]);
  // Handed out or not, what the role itself gives always counts, even when turned off here.
  assert.ok(neededToGive(training, ["courses.write"], []).has("courses.write"));
  assert.ok(neededToGive(training, ["courses.write"], [{ permission: "courses.write", allowed: false }]).has("courses.write"));
});

test("an office is named by the unit's stage and gender; a title of the stage's own wins", () => {
  const stage = (unitTermAr: string, groupTermAr: string, unitTermFemaleAr: string | null = null) => ({ id: unitTermAr, unitTermAr, unitTermFemaleAr, groupTermAr });
  const cubs: TitleUnit = { gender: "MALE", stage: stage("قطيع", "سداسية", "باقة") };
  const brownies: TitleUnit = { gender: "FEMALE", stage: stage("قطيع", "سداسية", "باقة") };
  const scouts: TitleUnit = { gender: "FEMALE", stage: stage("فرقة", "طليعة") };
  const rovers: TitleUnit = { gender: null, stage: stage("عشيرة", "رهط") };
  const of = (titleAr: string, titles: { stageId: string; titleAr: string }[] = []) => ({ titleAr, titles });

  assert.equal(positionTitle(of("أمين سرّ الوحدة"), cubs), "أمين سرّ القطيع");
  assert.equal(positionTitle(of("أمين سرّ الوحدة"), brownies), "أمين سرّ الباقة");
  assert.equal(positionTitle(of("أمين سرّ الوحدة"), scouts), "أمين سرّ الفرقة");
  assert.equal(positionTitle(of("عضو مجلس الوحدة"), rovers), "عضو مجلس العشيرة");
  assert.equal(positionTitle(of("أمين صندوق المجموعة"), scouts), "أمين صندوق الطليعة");
  assert.equal(positionTitle(of("أمين تجهيزات المجموعة"), rovers), "أمين تجهيزات الرهط");
  assert.equal(positionTitle(of("قائد الوحدة", [{ stageId: "عشيرة", titleAr: "شيخ عشيرة" }]), rovers), "شيخ عشيرة");
  // The troop's offices, and a unit with no stage, keep the title as written.
  assert.equal(positionTitle(of("أمين صندوق الفوج"), scouts), "أمين صندوق الفوج");
  assert.equal(positionTitle(of("أمين سرّ الوحدة"), { gender: null, stage: null }), "أمين سرّ الوحدة");
  assert.equal(positionTitle(of("أمين سرّ الوحدة"), null), "أمين سرّ الوحدة");
});
