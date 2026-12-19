import { test } from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import type { Grant, Grants } from "../src/modules/access";
import type { ConfigField, ProfileConfig } from "../src/modules/registry/config";
import { customCell, listable, listColumns, readableSomewhere } from "../src/modules/registry/member-lists";
import { parseReportFilters } from "../src/modules/registry/reports";
import { RegistryError } from "../src/modules/registry/errors";

// «قائمة الأعضاء» (increment 10b, D113): which fields may be columns, for
// whom, and how a stored value becomes a cell; the list's filters.

function field(key: string, over: Partial<ConfigField> = {}): ConfigField {
  const sectionKey = over.sectionKey ?? key.split(".")[0];
  return {
    id: `id_${key}`,
    key,
    source: "CUSTOM",
    dataType: "TEXT",
    sectionId: `s_${sectionKey}`,
    sectionKey,
    floor: "GENERAL",
    lockedRequired: false,
    documentCategory: null,
    convertedFromKey: null,
    labelAr: key,
    labelEn: null,
    helpAr: "",
    order: 10,
    isEnabled: true,
    isRequired: false,
    allowUnknown: false,
    allowNotApplicable: false,
    displayAs: null,
    minNumber: null,
    maxNumber: null,
    minLength: null,
    maxLength: null,
    sensitivity: "GENERAL",
    isExportable: true,
    defaultValue: null,
    categories: [],
    options: [],
    conditions: [],
    accessRules: [],
    ...over,
  };
}
const core = (key: string, sensitivity: ConfigField["sensitivity"], over: Partial<ConfigField> = {}) =>
  field(key, { source: "CORE", sensitivity, sectionKey: over.sectionKey ?? (key.startsWith("member.") || key.startsWith("family.") ? "personal" : key.split(".")[0]), ...over });

const section = (key: string, order: number, isEnabled = true) => ({ id: `s_${key}`, key, isCore: true, labelAr: `قسم ${key}`, labelEn: null, descriptionAr: "", order, isEnabled, categories: [] });

function config(fields: ConfigField[]): ProfileConfig {
  return {
    versionId: "v",
    number: 3,
    status: "PUBLISHED",
    sections: [section("personal", 10), section("residence", 30), section("health", 50), section("emergency", 60), section("scouting", 70), section("general", 90)],
    fields,
  };
}

const grant = (roleId: string, permissions: string[], grantsAll = false): Grant => ({
  assignmentId: `ra_${roleId}`,
  roleId,
  roleKey: roleId,
  grantsAll,
  permissions: new Set(permissions),
  scope: { type: "ORGANIZATION" },
});
const grants = (...list: Grant[]): Grants => ({ userId: "u", grants: list });

test("a list never offers health, files, the name (always there) or a field not exportable", () => {
  assert.equal(listable(core("member.dateOfBirth", "PERSONAL")), true);
  assert.equal(listable(core("member.civilRegistryNumber", "RESTRICTED")), true);
  assert.equal(listable(core("health.bloodType", "HEALTH", { sectionKey: "health" })), false);
  // A field the troop added to another section and raised to health: still never.
  assert.equal(listable(field("custom.allergy_note", { sectionKey: "general", sensitivity: "HEALTH" })), false);
  // Any field of the health section, whatever its class.
  assert.equal(listable(field("custom.health_general", { sectionKey: "health", sensitivity: "GENERAL" })), false);
  assert.equal(listable(core("member.identityDocument", "RESTRICTED", { dataType: "FILE" })), false);
  assert.equal(listable(field("custom.photo", { dataType: "FILE" })), false);
  assert.equal(listable(core("member.fullName", "GENERAL")), false);
  // The troop's own field: only with «يُصدَّر».
  assert.equal(listable(field("custom.shirt", { isExportable: true })), true);
  assert.equal(listable(field("custom.secret", { isExportable: false })), false);
  // A core field the list doesn't know how to read is not offered.
  assert.equal(listable(core("member.somethingNew", "GENERAL")), false);
});

test("a column is offered only to readers of its class, through the field's access rules", () => {
  const p = core("member.personalPhone", "PERSONAL");
  const r = core("member.civilRegistryNumber", "RESTRICTED");
  const leader = grants(grant("role_unit_leader", ["members.read", "members.personal.read"]));
  assert.equal(readableSomewhere(leader, p), true);
  assert.equal(readableSomewhere(leader, r), false);
  // An access rule only narrows: the role must be listed AND hold the class.
  const ruled = field("custom.passport", { sensitivity: "PERSONAL", accessRules: [{ roleId: "role_secretary", access: "VIEW" }] });
  assert.equal(readableSomewhere(leader, ruled), false);
  assert.equal(readableSomewhere(grants(grant("role_secretary", ["members.read", "members.personal.read"])), ruled), true);
  assert.equal(readableSomewhere(grants(grant("role_secretary", ["members.read"])), ruled), false);
  // The system administrator (grantsAll) reads P and R.
  assert.equal(readableSomewhere(grants(grant("role_system_admin", [], true)), r), true);
  // Nobody reads anything without a grant.
  assert.equal(readableSomewhere(grants(), field("custom.x")), false);
});

test("the chooser: the list's own columns, then each enabled section's fields the reader may read", () => {
  const cfg = config([
    core("member.fullName", "GENERAL"),
    core("member.gender", "GENERAL", { order: 20 }),
    core("member.dateOfBirth", "PERSONAL", { order: 30, dataType: "DATE" }),
    core("member.civilRegistryNumber", "RESTRICTED", { order: 120 }),
    core("residence.currentAddress", "PERSONAL", { dataType: "RECORDS" }),
    core("health.bloodType", "HEALTH", { sectionKey: "health" }),
    core("emergency.contacts", "PERSONAL", { dataType: "RECORDS", labelAr: "جهة اتصال واحدة على الأقل" }),
    core("scouting.ranks", "GENERAL", { dataType: "RECORDS" }),
    field("custom.shirt", { sectionKey: "general", labelAr: "مقاس القميص" }),
    field("custom.off", { sectionKey: "general", isEnabled: false }),
  ]);
  const generalOnly = listColumns(cfg, grants(grant("role_viewer", ["members.read"])));
  assert.deepEqual(
    generalOnly.map((g) => [g.key, g.columns.map((c) => c.key)]),
    [
      ["list", ["list.unit", "list.stage", "list.groups", "list.positions", "list.membershipStatus", "list.activityStatus", "list.registryStatus", "list.joinedOn", "list.age"]],
      ["personal", ["member.gender"]],
      ["scouting", ["scouting.ranks"]],
      ["general", ["custom.shirt"]],
    ],
  );
  const secretary = listColumns(cfg, grants(grant("role_troop_secretary", ["members.read", "members.personal.read", "members.restricted.read", "members.health.read"])));
  const keys = secretary.flatMap((g) => g.columns.map((c) => c.key));
  assert.ok(keys.includes("member.dateOfBirth") && keys.includes("member.civilRegistryNumber") && keys.includes("residence.currentAddress"));
  // Even for a reader of health data: never a health column.
  assert.equal(keys.includes("health.bloodType"), false);
  assert.equal(secretary.some((g) => g.key === "health"), false);
  const byKey = new Map(secretary.flatMap((g) => g.columns).map((c) => [c.key, c]));
  assert.equal(byKey.get("member.dateOfBirth")!.cls, "P");
  assert.equal(byKey.get("member.dateOfBirth")!.kind, "date");
  assert.equal(byKey.get("member.civilRegistryNumber")!.cls, "R");
  assert.equal(byKey.get("member.gender")!.cls, "G");
  // A record field's heading is the list's own, not the form's requirement.
  assert.equal(byKey.get("emergency.contacts")!.label, "جهات الاتصال في الطوارئ");
  assert.equal(byKey.get("scouting.ranks")!.label, "الرتبة الأخيرة");
  assert.equal(byKey.get("custom.shirt")!.label, "مقاس القميص");
  // A disabled section offers nothing.
  const off = { ...cfg, sections: cfg.sections.map((s) => (s.key === "general" ? { ...s, isEnabled: false } : s)) };
  assert.equal(listColumns(off, grants(grant("role_viewer", ["members.read"]))).some((g) => g.key === "general"), false);
});

test("a stored value of the troop's own field becomes a cell of its type", () => {
  const row = (over: Partial<Parameters<typeof customCell>[1] & object> = {}) => ({
    valueText: null,
    valueNumber: null,
    valueDate: null,
    valueDateTime: null,
    valueAnswer: null,
    options: [],
    ...over,
  });
  assert.equal(customCell(field("custom.a"), null), null);
  assert.equal(customCell(field("custom.a"), row({ valueText: "نصّ" })), "نصّ");
  assert.equal(customCell(field("custom.a"), row({ valueText: "" })), null);
  assert.equal(customCell(field("custom.n", { dataType: "DECIMAL" }), row({ valueNumber: new Prisma.Decimal("12.50") })), 12.5);
  const day = new Date("2026-03-01T00:00:00.000Z");
  assert.equal(customCell(field("custom.d", { dataType: "DATE" }), row({ valueDate: day })), day);
  assert.equal(customCell(field("custom.t", { dataType: "DATETIME" }), row({ valueDateTime: new Date("2026-03-01T17:30:00.000Z") })), "2026-03-01 17:30");
  assert.equal(customCell(field("custom.y", { dataType: "ANSWER" }), row({ valueAnswer: "YES" })), "نعم");
  assert.equal(customCell(field("custom.y", { dataType: "ANSWER" }), row({ valueAnswer: "NOT_PROVIDED" })), null);
  const options = [
    { id: "o1", key: "s", labelAr: "صغير", labelEn: null, order: 1, isActive: true },
    { id: "o2", key: "m", labelAr: "وسط", labelEn: null, order: 2, isActive: false },
  ];
  const chosen = (...keys: string[]) => row({ options: keys.map((key) => ({ option: { key } })) });
  // Labels in the field's order; an option since deactivated still shows its label.
  assert.equal(customCell(field("custom.m", { dataType: "MULTI_SELECT", options }), chosen("m", "s")), "صغير، وسط");
  assert.equal(customCell(field("custom.s", { dataType: "SINGLE_SELECT", options }), chosen()), null);
});

test("the list's filters: columns from the boxes or the address, checked", () => {
  assert.deepEqual(parseReportFilters({ c: ["member.gender", "list.unit", "member.gender"] }), { cols: "member.gender,list.unit" });
  assert.deepEqual(parseReportFilters({ cols: "list.unit,custom.shirt_size" }), { cols: "list.unit,custom.shirt_size" });
  assert.deepEqual(parseReportFilters({ c: "list.age" }), { cols: "list.age" });
  assert.deepEqual(parseReportFilters({ status: "former", verification: "VERIFIED", q: "  أحمد ", group: "g1" }), {
    status: "former",
    verification: "VERIFIED",
    q: "أحمد",
    group: "g1",
  });
  const refused = (input: Record<string, unknown>, fields: string[]) =>
    assert.throws(
      () => parseReportFilters(input),
      (e: unknown) => e instanceof RegistryError && e.code === "INVALID_INPUT" && JSON.stringify(e.fields) === JSON.stringify(fields),
    );
  refused({ cols: "member.gender,DROP TABLE" }, ["cols"]);
  refused({ c: ["list.unit", 7] }, ["cols"]);
  refused({ cols: Array.from({ length: 61 }, (_, i) => `custom.f${i}`).join(",") }, ["cols"]);
  refused({ status: "everyone" }, ["status"]);
  refused({ verification: "ARCHIVED" }, ["verification"]);
  refused({ q: "x".repeat(101) }, ["q"]);
});
