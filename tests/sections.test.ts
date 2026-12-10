import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { recordStatusOf, sectionsOfChange, SECTION_KEYS, type SectionView } from "../src/modules/registry/sections";

// Which section of a member's file an audited change touches (the last editor
// the four-eyes rule reads), and the file's status from its sections.

test("each change of a member's file maps to its section; reads, statuses and placement map to none", () => {
  const cases: [string, Record<string, string>, string[]][] = [
    ["member.create", {}, ["personal"]],
    ["member.update", { fields: "fullName" }, ["personal"]],
    ["member.update", { fields: "" }, []],
    ["member.personal.update", { fields: "placeOfBirth,email" }, ["personal"]],
    ["member.personal.update", { fields: "isEmployed" }, ["employment"]],
    ["member.personal.update", { fields: "email,isEmployed" }, ["personal", "employment"]],
    ["member.restricted.update", { fields: "civilRegistryNumber" }, ["personal"]],
    ["member.address.add", {}, ["residence"]],
    ["member.education.remove", {}, ["education"]],
    ["member.employment.update", {}, ["employment"]],
    ["member.emergency_contact.add", {}, ["emergency"]],
    ["member.health.update", { fields: "bloodType" }, ["health"]],
    ["member.scouting.update", { fields: "previousTroopId" }, ["scouting"]],
    ["member.rank.add", {}, ["scouting"]],
    ["member.degree.update", {}, ["scouting"]],
    ["member.course.remove", {}, ["scouting"]],
    ["member.task.add", {}, ["scouting"]],
    ["member.study.add", {}, ["leadership"]],
    ["member.wood_badge.update", {}, ["leadership"]],
    ["member.leadership_body.add", {}, ["leadership"]],
    ["member.external_position.remove", {}, ["leadership"]],
    ["member.languages.update", {}, ["general"]],
    ["member.hobbies.update", {}, ["general"]],
    ["member.field_response.set", { section: "personal" }, ["personal"]],
    ["member.field_response.clear", { section: "Not a key!" }, []],
    ["member.custom_field.update", { section: "custom_1", fields: "custom.size" }, ["custom_1"]],
    // Not edits of a section.
    ["member.health.read", {}, []],
    ["member.status", {}, []],
    ["member.activity", {}, []],
    ["member.end", {}, []],
    ["member.section.review", { section: "personal" }, []],
    ["member.verification.submit", {}, []],
    ["member.verification.status", {}, []],
    ["placement.unit.join", {}, []],
    ["appointment.create", {}, []],
    // Documents (5b): uploading or withdrawing one of a file field edits the field's section;
    // a document of no field, opening, reviewing and purging don't.
    ["member.document.upload", { document: "d1", field: "custom.cert", section: "scouting" }, ["scouting"]],
    ["member.document.withdraw", { document: "d1", field: "member.identityDocument", section: "personal" }, ["personal"]],
    ["member.document.upload", { document: "d1" }, []],
    // Documents of records (5c): the record's section; an appointment's, none.
    ["member.document.upload", { document: "d1", record: "RANK", entry: "r1", section: "scouting" }, ["scouting"]],
    ["member.document.withdraw", { document: "d1", record: "WOOD_BADGE", entry: "w1", section: "leadership" }, ["leadership"]],
    ["member.document.upload", { document: "d1", record: "APPOINTMENT", entry: "a1" }, []],
    ["member.document.withdraw", {}, []],
    ["member.document.access", { section: "personal" }, []],
    ["member.document.review", { section: "personal" }, []],
    ["member.document.purge", { section: "personal" }, []],
    ["member.health.documents.read", {}, []],
  ];
  for (const [action, meta, expected] of cases) assert.deepEqual(sectionsOfChange(action, meta), expected, action);
});

test("every audited change of the profile and scouting services is mapped to a section", () => {
  const source = (file: string) => readFileSync(join(process.cwd(), "src/modules/registry", file), "utf8");
  const prefixes = [...source("profile.ts").matchAll(/:\s*"(member\.[a-z_]+)"/g), ...source("scouting.ts").matchAll(/:\s*"(member\.[a-z_]+)"/g)].map((m) => m[1]);
  assert.ok(prefixes.length >= 12, "the services' audit names were found");
  for (const prefix of prefixes) {
    for (const verb of ["add", "update", "remove", "close"]) {
      assert.ok(sectionsOfChange(`${prefix}.${verb}`, {}).length > 0, `${prefix}.${verb}`);
    }
  }
});

test("the file's status: a draft stays a draft; any section sent back; all verified; otherwise pending", () => {
  const view = (status: SectionView["status"]): SectionView => ({ status, lastEditedById: null, lastEditedAt: null, latest: null });
  const all = (status: SectionView["status"]) => Object.fromEntries(SECTION_KEYS.map((k) => [k, view(status)])) as Record<(typeof SECTION_KEYS)[number], SectionView>;
  assert.equal(recordStatusOf("DRAFT", all("VERIFIED")), "DRAFT");
  assert.equal(recordStatusOf("PENDING_REVIEW", all("VERIFIED")), "VERIFIED");
  assert.equal(recordStatusOf("VERIFIED", { ...all("VERIFIED"), health: view("PENDING") }), "PENDING_REVIEW");
  assert.equal(recordStatusOf("PENDING_REVIEW", { ...all("PENDING"), general: view("CHANGES_REQUESTED") }), "CHANGES_REQUESTED");
});
