import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import {
  addEmployment,
  createMember,
  discardDraft,
  getDraftReview,
  getMemberProfileScreen,
  getMemberScoutingScreen,
  getMyAccount,
  publishDraft,
  setMemberLanguages,
  startDraft,
  updateField,
  updatePersonalDetails,
  updateRestrictedDetails,
  updateScoutingDetails,
  updateSection,
  type Actor,
} from "@/modules/registry";
import { actorGrants } from "@/modules/registry/access";
import { HIDEABLE_CORE_KEYS, loadConfig } from "@/modules/registry/config";
import { fieldName, inFieldOrder, inSectionOrder, isAsked, sectionName } from "@/modules/registry/form-view";
import { listColumns } from "@/modules/registry/member-lists";
import { completionOf, createOrg, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// Increment 13a (13-form-builder-2.md §1, D125): the official fields and
// sections are renamed and reordered in a draft and shown so once published;
// the official fields nothing else reads may be hidden: no longer asked nor
// required, their values kept and shown read only. The database holds which
// ones, and keeps the official sections enabled.

let org: Org;
let admin: Actor;
let memberId: string;

const fieldId = async (key: string) => (await prisma.fieldDefinition.findUniqueOrThrow({ where: { key } })).id;
const sectionId = async (key: string) => (await prisma.profileSection.findUniqueOrThrow({ where: { key } })).id;
const draftId = async () => (await prisma.profileSchemaVersion.findFirstOrThrow({ where: { status: "DRAFT" } })).id;

before(async () => {
  org = await createOrg("p13a");
  admin = org.actor;
  const m = await createMember(admin, { fullName: "سارة ١٣أ", gender: "FEMALE", dateOfBirth: "2010-03-04" });
  memberId = m.id;
  await updatePersonalDetails(admin, { memberId, placeOfBirth: "طرابلس", isEmployed: "NO" });
  await updateRestrictedDetails(admin, { memberId, civilRegistryPlace: "الميناء" });
  await updateScoutingDetails(admin, { memberId, firstScoutingDate: "2018-09-01" });
});

// The configuration is global and the test files share the database: leave the
// official fields and sections named, ordered and asked as version 1 has them.
after(async () => {
  if (await loadConfig(prisma, "draft")) await discardDraft(admin);
  const v1 = (await loadConfig(prisma, { versionId: "pcv_1" }))!;
  await startDraft(admin);
  const draft = (await loadConfig(prisma, "draft"))!;
  for (const f of draft.fields.filter((x) => x.source === "CORE")) {
    const was = v1.fields.find((x) => x.key === f.key);
    if (was && (was.labelAr !== f.labelAr || was.order !== f.order || was.isEnabled !== f.isEnabled)) {
      await updateField(admin, { fieldId: f.id, labelAr: was.labelAr, order: was.order, isEnabled: was.isEnabled });
    }
  }
  for (const s of draft.sections.filter((x) => x.isCore)) {
    const was = v1.sections.find((x) => x.key === s.key)!;
    if (was.labelAr !== s.labelAr || was.order !== s.order) await updateSection(admin, { sectionId: s.id, labelAr: was.labelAr, order: was.order });
  }
  await publishDraft(admin, { notes: "13a test cleanup" });
  await prisma.$disconnect();
});

test("13a: the database and the code agree on the official fields that may be hidden", async () => {
  const keys = (await prisma.fieldDefinition.findMany({ where: { source: "CORE" }, select: { key: true } })).map((f) => f.key);
  for (const key of keys) {
    const [row] = await prisma.$queryRaw<{ hideable: boolean }[]>`SELECT rf_core_field_hideable(${key}) AS hideable`;
    assert.equal(row.hideable, HIDEABLE_CORE_KEYS.has(key), key);
  }
  for (const key of HIDEABLE_CORE_KEYS) assert.ok(keys.includes(key), `${key} is an official field`);
});

test("13a: official fields and sections renamed and reordered in a draft, shown so once published", async () => {
  if (await loadConfig(prisma, "draft")) await discardDraft(admin);
  await startDraft(admin);
  await updateField(admin, { fieldId: await fieldId("member.placeOfBirth"), labelAr: "محلّ الولادة", labelEn: "Place of birth", order: 5 });
  await updateSection(admin, { sectionId: await sectionId("education"), labelAr: "التعليم", order: 45 });
  // An official field keeps its type's place: no sensitivity change, no section move; a section is never disabled.
  await rejectsWith(updateField(admin, { fieldId: await fieldId("member.email"), sensitivity: "RESTRICTED" }), "CORE_FIELD_FIXED");
  await rejectsWith(updateSection(admin, { sectionId: await sectionId("education"), isEnabled: false }), "CORE_SECTION_FIXED");
  await sqlRejects(`UPDATE "SectionVersion" SET "isEnabled" = false WHERE "schemaVersionId" = $1 AND "sectionId" = $2`, /RF_CORE_SECTION_FIXED/, await draftId(), await sectionId("residence"));

  // Nothing changes before publishing.
  let form = (await getMemberProfileScreen(admin, memberId)).form;
  assert.equal(fieldName(form, "member.placeOfBirth"), "مكان الولادة");
  await publishDraft(admin, { notes: "13a names" });

  form = (await getMemberProfileScreen(admin, memberId)).form;
  assert.equal(fieldName(form, "member.placeOfBirth"), "محلّ الولادة");
  assert.equal(sectionName(form, "education"), "التعليم");
  assert.deepEqual(inSectionOrder(form, ["personal", "education", "residence", "employment", "emergency"]), ["personal", "residence", "employment", "education", "emergency"]);
  assert.deepEqual(inFieldOrder(form, ["member.fullName", "member.placeOfBirth"], (k) => k), ["member.placeOfBirth", "member.fullName"]);
  // The same names on حسابي's data, the scouting page, the edit page's unanswered fields and the member lists.
  assert.equal(fieldName((await getMemberScoutingScreen(admin, memberId)).form, "member.placeOfBirth"), "محلّ الولادة");
  assert.equal((await completionOf(memberId, "personal")).find((i) => i.key === "member.placeOfBirth")?.label, "محلّ الولادة");
  const columns = listColumns(await loadConfig(prisma, "published"), await actorGrants(prisma, admin)).flatMap((g) => g.columns);
  assert.equal(columns.find((c) => c.key === "member.placeOfBirth")?.label, "محلّ الولادة");
});

test("13a: a field nothing else reads may be hidden: not asked nor required, its value kept and shown read only", async () => {
  if (await loadConfig(prisma, "draft")) await discardDraft(admin);
  await startDraft(admin);
  const draft = await draftId();
  // Not what other parts read: refused by the service and by the database.
  await rejectsWith(updateField(admin, { fieldId: await fieldId("member.gender"), isEnabled: false }), "CORE_FIELD_NOT_HIDEABLE");
  await rejectsWith(updateField(admin, { fieldId: await fieldId("family.fatherPhone"), isEnabled: false }), "CORE_FIELD_NOT_HIDEABLE");
  await rejectsWith(updateField(admin, { fieldId: await fieldId("health.bloodType"), isEnabled: false }), "CORE_FIELD_NOT_HIDEABLE");
  await sqlRejects(`UPDATE "FieldVersion" SET "isEnabled" = false WHERE "schemaVersionId" = $1 AND "fieldId" = $2`, /RF_CORE_FIELD_FIXED/, draft, await fieldId("member.gender"));
  await sqlRejects(`UPDATE "FieldVersion" SET "isEnabled" = false WHERE "schemaVersionId" = $1 AND "fieldId" = $2`, /RF_CORE_FIELD_FIXED/, draft, await fieldId("scouting.ranks"));

  for (const key of ["member.placeOfBirth", "member.civilRegistryPlace", "member.firstScoutingDate", "general.languages", "member.isEmployed"]) {
    await updateField(admin, { fieldId: await fieldId(key), isEnabled: false });
  }
  // «هل يعمل حاليًا؟» takes the current job with it.
  const drafted = (await loadConfig(prisma, "draft"))!;
  assert.equal(drafted.fields.find((f) => f.key === "employment.currentJob")?.isEnabled, false);

  const review = await getDraftReview(admin);
  assert.deepEqual(review.problems, []);
  const notAsked = new Map(review.impact.notAsked.map((n) => [n.key, n.members]));
  assert.deepEqual([...notAsked.keys()].sort(), ["employment.currentJob", "general.languages", "member.civilRegistryPlace", "member.firstScoutingDate", "member.isEmployed", "member.placeOfBirth"]);
  assert.ok(notAsked.get("member.placeOfBirth")! >= 1, "the values hiding keeps are counted");
  await publishDraft(admin, { notes: "13a hidden" });
  const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "config.publish" }, orderBy: { createdAt: "desc" } });
  assert.match(String(JSON.parse(audit.meta).notAsked), /member\.placeOfBirth/);

  // A value sent anyway is ignored, the stored one kept; the other fields still save.
  const saved = await updatePersonalDetails(admin, { memberId, placeOfBirth: "", isEmployed: "YES", motherMaidenName: "ليلى" });
  assert.deepEqual(saved.changed, ["motherMaidenName"]);
  await updateRestrictedDetails(admin, { memberId, civilRegistryPlace: "" });
  await updateScoutingDetails(admin, { memberId, firstScoutingDate: "" });
  const m = await prisma.member.findUniqueOrThrow({ where: { id: memberId } });
  assert.deepEqual([m.placeOfBirth, m.isEmployed, m.civilRegistryPlace, m.firstScoutingDate?.toISOString().slice(0, 10)], ["طرابلس", "NO", "الميناء", "2018-09-01"]);
  // A list no longer asked takes nothing new.
  await rejectsWith(addEmployment(admin, { memberId, employerName: "شركة", isCurrent: true }), "FIELD_NOT_ASKED");
  await rejectsWith(setMemberLanguages(admin, { memberId, languageIds: [], others: [] }), "FIELD_NOT_ASKED");

  // Not required, not offered as a column; the page still has the value, read only.
  const required = (await completionOf(memberId)).map((i) => i.key);
  assert.ok(!required.includes("member.placeOfBirth") && !required.includes("employment.currentJob") && !required.includes("member.civilRegistryPlace"));
  const columns = listColumns(await loadConfig(prisma, "published"), await actorGrants(prisma, admin)).flatMap((g) => g.columns.map((c) => c.key));
  assert.ok(!columns.includes("member.placeOfBirth"));
  const screen = await getMemberProfileScreen(admin, memberId);
  assert.equal(isAsked(screen.form, "member.placeOfBirth"), false);
  assert.equal(screen.personal?.details.placeOfBirth, "طرابلس");

  // Asked again: the same value, editable.
  await startDraft(admin);
  await updateField(admin, { fieldId: await fieldId("member.placeOfBirth"), isEnabled: true });
  await updateField(admin, { fieldId: await fieldId("employment.currentJob"), isEnabled: true });
  assert.equal((await loadConfig(prisma, "draft"))!.fields.find((f) => f.key === "member.isEmployed")?.isEnabled, true, "and «هل يعمل حاليًا؟» with it");
  await publishDraft(admin, { notes: "13a asked again" });
  assert.equal(isAsked((await getMemberProfileScreen(admin, memberId)).form, "member.placeOfBirth"), true);
  await updatePersonalDetails(admin, { memberId, placeOfBirth: "صيدا" });
  assert.equal((await prisma.member.findUniqueOrThrow({ where: { id: memberId } })).placeOfBirth, "صيدا");
});

test("13a: حسابي names the member's data as the published form does", async () => {
  const user = await userWith("me13a", { role: "viewer", org: true });
  await prisma.user.update({ where: { id: user.actor.userId }, data: { memberId } });
  const account = await getMyAccount(user.actor);
  assert.ok(account.record);
  assert.equal(fieldName(account.record.form, "member.placeOfBirth"), "محلّ الولادة");
  // Only what حسابي shows: no restricted or health field, not even by name.
  assert.ok(!Object.keys(account.record.form.fields).some((k) => k.startsWith("health.") || k.startsWith("member.civilRegistry") || k === "member.nationality"));
  assert.ok(!("health" in account.record.form.sections));
});
