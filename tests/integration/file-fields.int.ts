import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  addMissingCoreFields,
  createField,
  createGroup,
  createMember,
  discardDraft,
  finishDocumentUpload,
  getDraftReview,
  getMemberDocumentsScreen,
  getMemberProfileScreen,
  getMemberScoutingScreen,
  getMemberVerificationScreen,
  getProfileConfigScreen,
  joinGroup,
  openDocument,
  placeInUnit,
  publishDraft,
  reviewDocument,
  reviewSection,
  setAccessRules,
  setConditions,
  setCustomFieldValues,
  startDocumentUpload,
  startDraft,
  submitForReview,
  updateField,
  updateSection,
  withdrawDocument,
  type Actor,
} from "@/modules/registry";
import { loadConfig } from "@/modules/registry/config";
import { setDocumentStoreForTests, type DocumentStore } from "@/modules/registry/document-store";
import { createOrg, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// Increment 5b: file fields in the form builder, the identity PDF of the
// official form, and required documents in completion and verification.
// Storage is a memory stand-in: these tests never reach R2.

class MemoryStore implements DocumentStore {
  objects = new Map<string, { bytes: Uint8Array; contentType: string }>();
  async presignUpload(key: string, file: { contentType: string; contentLength: number }) {
    return { url: `https://storage.invalid/${key}`, headers: { "Content-Type": file.contentType } };
  }
  async read(key: string) {
    return this.objects.get(key)?.bytes ?? null;
  }
  async write(key: string, bytes: Uint8Array, contentType: string) {
    this.objects.set(key, { bytes, contentType });
  }
  async remove(key: string) {
    this.objects.delete(key);
  }
  async presignDownload(key: string) {
    return `https://storage.invalid/${key}`;
  }
}
const store = new MemoryStore();

let org: Org;
let admin: Actor; // system administrator: profile-config.*, roles.manage
let registry: Actor; // uploads P/R, verifies documents and sections
let secretary: Actor; // the same, plus the health read
let unitAdminA: Actor; // uploads P in unit A
let groupLeader: Actor; // general data only
let mA: string;

const pdf = () => new TextEncoder().encode(`%PDF-1.7\n% ${randomBytes(8).toString("hex")}\n%%EOF\n`);
const fieldId = async (key: string) => (await prisma.fieldDefinition.findUniqueOrThrow({ where: { key } })).id;
const sectionId = async (key: string) => (await prisma.profileSection.findUniqueOrThrow({ where: { key } })).id;
const doc = (id: string) => prisma.memberDocument.findUniqueOrThrow({ where: { id } });
const lastEdit = (memberId: string, sectionKey: string) => prisma.sectionState.findUnique({ where: { memberId_sectionKey: { memberId, sectionKey } } });

type UploadOptions = { category: string; fieldKey?: string; sensitivity?: string; replacesId?: string };
const start = (actor: Actor, memberId: string, bytes: Uint8Array, o: UploadOptions) =>
  startDocumentUpload(actor, {
    memberId,
    category: o.category,
    fieldKey: o.fieldKey ?? null,
    sensitivity: o.sensitivity,
    title: "",
    fileName: "scan.pdf",
    mimeType: "application/pdf",
    sizeBytes: bytes.byteLength,
    replacesId: o.replacesId ?? null,
  });
async function upload(actor: Actor, memberId: string, o: UploadOptions) {
  const bytes = pdf();
  const started = await start(actor, memberId, bytes, o);
  const { incomingKey } = await prisma.documentUpload.findUniqueOrThrow({ where: { id: started.uploadId } });
  store.objects.set(incomingKey, { bytes, contentType: "application/pdf" });
  return (await finishDocumentUpload(actor, { memberId, uploadId: started.uploadId })).documentId;
}

async function member(name: string) {
  const m = await createMember(admin, { fullName: name, gender: "MALE", dateOfBirth: "2007-03-01" });
  await placeInUnit(admin, { memberId: m.id, unitId: org.scoutsA.id, startDate: "2026-01-10" });
  return m.id;
}

before(async () => {
  setDocumentStoreForTests(store);
  org = await createOrg("p5b");
  admin = org.actor;
  registry = (await userWith("ro5b", { role: "registry_officer", org: true })).actor;
  secretary = (await userWith("ts5b", { role: "troop_secretary", org: true })).actor;
  unitAdminA = (await userWith("ua5b", { role: "unit_admin", unitId: org.scoutsA.id })).actor;
  const group = await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة الصقور" });
  groupLeader = (await userWith("gl5b", { role: "group_leader", groupId: group.id })).actor;
  mA = await member("رامي ك");
  await joinGroup(admin, { memberId: mA, groupId: group.id, startDate: "2026-01-15" });
});

// The configuration is global and the test files share the database: leave a
// published configuration with nothing custom live and the identity PDF optional.
after(async () => {
  if (await loadConfig(prisma, "draft")) await discardDraft(admin);
  await startDraft(admin);
  const draft = (await loadConfig(prisma, "draft"))!;
  for (const f of draft.fields) {
    if (f.source === "CUSTOM" && f.isEnabled) await updateField(admin, { fieldId: f.id, isEnabled: false, isRequired: false });
  }
  for (const section of draft.sections) if (!section.isCore && section.isEnabled) await updateSection(admin, { sectionId: section.id, isEnabled: false });
  await updateField(admin, { fieldId: await fieldId("member.identityDocument"), isRequired: false });
  await publishDraft(admin, { notes: "test cleanup (5b)" });
  setDocumentStoreForTests(null);
  await prisma.$disconnect();
});

test("the identity PDF: a core field of the personal section, restricted, its category fixed; every identity bundle belongs to it", async () => {
  const identity = await prisma.fieldDefinition.findUniqueOrThrow({ where: { key: "member.identityDocument" }, include: { section: true } });
  assert.deepEqual(
    [identity.source, identity.dataType, identity.documentCategory, identity.section.key, identity.sensitivityFloor, identity.lockedRequired],
    ["CORE", "FILE", "IDENTITY_BUNDLE", "personal", "RESTRICTED", false],
  );
  // The database: the category is fixed, only file fields have one, the identity bundle is this field's alone.
  await sqlRejects(`UPDATE "FieldDefinition" SET "documentCategory" = 'OTHER_OFFICIAL' WHERE "id" = $1`, /RF_FIELD_IDENTITY_IMMUTABLE/, identity.id);
  const insert = (pattern: RegExp, key: string, type: string, section: string, floor: string, category: string | null) =>
    sqlRejects(
      `INSERT INTO "FieldDefinition" ("id", "key", "source", "dataType", "sectionId", "sensitivityFloor", "documentCategory")
       VALUES ($1, $2, 'CUSTOM', $3::"FieldDataType", $4, $5::"Sensitivity", $6::"DocumentCategory")`,
      pattern,
      randomUUID(),
      key,
      type,
      section,
      floor,
      category,
    );
  const general = await sectionId("general");
  await insert(/FieldDefinition_document_category/, "custom.no_category", "FILE", general, "PERSONAL", null);
  await insert(/FieldDefinition_document_category/, "custom.text_category", "TEXT", general, "PERSONAL", "OTHER_OFFICIAL");
  await insert(/RF_FIELD_DOCUMENT_CATEGORY/, "custom.passport", "FILE", await sectionId("personal"), "RESTRICTED", "IDENTITY_BUNDLE");
  await insert(/RF_SENSITIVITY_BELOW_FLOOR/, "custom.cert_general", "FILE", general, "GENERAL", "TRAINING_CERTIFICATE");
  await insert(/RF_SENSITIVITY_BELOW_FLOOR/, "custom.medical_here", "FILE", general, "PERSONAL", "MEDICAL");
});

test("file fields in the builder: a category fixed at creation, at least its class, no explicit answers, never a condition source", async () => {
  if (!(await loadConfig(prisma, "draft"))) await startDraft(admin);
  const scouting = await sectionId("scouting");
  await rejectsWith(createField(admin, { sectionId: scouting, dataType: "FILE", labelAr: "شهادة" }), "FILE_FIELD_CATEGORY_REQUIRED");
  await rejectsWith(createField(admin, { sectionId: scouting, dataType: "TEXT", labelAr: "نص", documentCategory: "OTHER_OFFICIAL" }), "INVALID_INPUT");
  await rejectsWith(createField(admin, { sectionId: scouting, dataType: "FILE", labelAr: "هوية", documentCategory: "IDENTITY_BUNDLE" as "OTHER_OFFICIAL" }), "INVALID_INPUT");
  await rejectsWith(createField(admin, { sectionId: scouting, dataType: "FILE", labelAr: "طبية", documentCategory: "MEDICAL" }), "FILE_FIELD_CATEGORY_NOT_ALLOWED");
  await rejectsWith(
    createField(admin, { sectionId: scouting, dataType: "FILE", labelAr: "شهادة", documentCategory: "LEADERSHIP_DEGREE", sensitivity: "GENERAL" }),
    "SENSITIVITY_BELOW_FLOOR",
  );
  await rejectsWith(
    createField(admin, { sectionId: scouting, dataType: "FILE", labelAr: "شهادة", documentCategory: "LEADERSHIP_DEGREE", allowNotApplicable: true }),
    "FILE_FIELD_NO_EXPLICIT_ANSWER",
  );

  const badge = await createField(admin, {
    sectionId: scouting,
    keyName: "wood_badge_cert",
    dataType: "FILE",
    labelAr: "شهادة الشارة الخشبية",
    documentCategory: "LEADERSHIP_DEGREE",
    isRequired: true,
  });
  const definition = await prisma.fieldDefinition.findUniqueOrThrow({ where: { id: badge.id } });
  assert.deepEqual([definition.dataType, definition.documentCategory, definition.sensitivityFloor], ["FILE", "LEADERSHIP_DEGREE", "PERSONAL"], "a document is never general");
  const medical = await createField(admin, { sectionId: await sectionId("health"), keyName: "medical_report", dataType: "FILE", labelAr: "تقرير طبي", documentCategory: "MEDICAL" });
  assert.equal((await prisma.fieldDefinition.findUniqueOrThrow({ where: { id: medical.id } })).sensitivityFloor, "HEALTH");
  await createField(admin, { sectionId: await sectionId("general"), keyName: "first_aid_cert", dataType: "FILE", labelAr: "شهادة الإسعاف", documentCategory: "TRAINING_CERTIFICATE" });

  await rejectsWith(updateField(admin, { fieldId: badge.id, allowUnknown: true }), "FILE_FIELD_NO_EXPLICIT_ANSWER");
  const draft = (await prisma.profileSchemaVersion.findFirstOrThrow({ where: { status: "DRAFT" } })).id;
  await sqlRejects(`UPDATE "FieldVersion" SET "allowNotApplicable" = true WHERE "schemaVersionId" = $1 AND "fieldId" = $2`, /RF_FILE_FIELD_NO_EXPLICIT_ANSWER/, draft, badge.id);
  await sqlRejects(
    `UPDATE "FieldVersion" SET "allowUnknown" = true WHERE "schemaVersionId" = $1 AND "fieldId" = $2`,
    /RF_FILE_FIELD_NO_EXPLICIT_ANSWER/,
    draft,
    await fieldId("member.identityDocument"),
  );
  // A document is not an answer conditions could read.
  const note = await createField(admin, { sectionId: scouting, keyName: "badge_note", dataType: "TEXT", labelAr: "ملاحظة" });
  await rejectsWith(setConditions(admin, { fieldId: note.id, conditions: [{ dependsOnKey: "custom.wood_badge_cert", operator: "IS_ANSWERED" }] }), "CONDITION_INVALID");

  // The identity PDF, required as the form asks.
  await updateField(admin, { fieldId: await fieldId("member.identityDocument"), isRequired: true });
  assert.deepEqual((await getDraftReview(admin)).problems, []);
  await publishDraft(admin, { notes: "وثائق مطلوبة" });
  const published = await loadConfig(prisma, "published");
  assert.ok(published.fields.some((f) => f.key === "member.identityDocument" && f.isRequired));
});

test("uploading for a field: its category and class, linked for good, a newer scan keeps the link; an upload is an edit of its section", async () => {
  await rejectsWith(start(registry, mA, pdf(), { category: "TRAINING_CERTIFICATE", fieldKey: "custom.wood_badge_cert" }), "DOCUMENT_FIELD_MISMATCH");
  await rejectsWith(start(registry, mA, pdf(), { category: "OTHER_OFFICIAL", fieldKey: "custom.nothing" }), "FILE_FIELD_NOT_FOUND");
  await rejectsWith(start(registry, mA, pdf(), { category: "OTHER_OFFICIAL", fieldKey: "member.email" }), "FILE_FIELD_NOT_FOUND");
  await rejectsWith(start(registry, mA, pdf(), { category: "LEADERSHIP_DEGREE", fieldKey: "custom.badge_note" }), "FILE_FIELD_NOT_FOUND");

  const badge = await upload(registry, mA, { category: "LEADERSHIP_DEGREE", fieldKey: "custom.wood_badge_cert" });
  assert.equal((await doc(badge)).fieldId, await fieldId("custom.wood_badge_cert"));
  assert.equal((await doc(badge)).sensitivity, "PERSONAL");
  assert.equal((await lastEdit(mA, "scouting"))?.lastEditedById, registry.userId, "an edit of the field's section");
  const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "member.document.upload", targetId: mA }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
  assert.match(audit.meta, /"field":"custom\.wood_badge_cert"/);
  assert.match(audit.meta, /"section":"scouting"/);

  // Identity bundles belong to the identity PDF, with or without naming it.
  const identity = await upload(registry, mA, { category: "IDENTITY_BUNDLE" });
  assert.equal((await doc(identity)).fieldId, await fieldId("member.identityDocument"));
  assert.equal((await lastEdit(mA, "personal"))?.lastEditedById, registry.userId);
  const newer = await upload(registry, mA, { category: "IDENTITY_BUNDLE", replacesId: identity });
  assert.equal((await doc(newer)).fieldId, (await doc(identity)).fieldId, "a newer scan keeps the field");
  await rejectsWith(start(registry, mA, pdf(), { category: "LEADERSHIP_DEGREE", fieldKey: "custom.wood_badge_cert", replacesId: newer }), "DOCUMENT_REPLACE_INVALID");

  // A document of no field stays one: not an edit of any section (as in 5a).
  const before = await lastEdit(mA, "scouting");
  await upload(registry, mA, { category: "LEADERSHIP_DEGREE" });
  assert.deepEqual(await lastEdit(mA, "scouting"), before);

  // The database: the link never changes, only to a file field of the document's category.
  await sqlRejects(`UPDATE "MemberDocument" SET "fieldId" = NULL WHERE "id" = $1`, /RF_DOCUMENT_FIXED/, badge);
  const d = await doc(badge);
  const insert = (fieldKey: string, category: string) =>
    sqlRejects(
      `INSERT INTO "MemberDocument" ("id", "memberId", "category", "sensitivity", "storageKey", "originalName", "mimeType", "sizeBytes", "sha256", "uploadedById", "fieldId")
       SELECT $1, $2, $3::"DocumentCategory", 'PERSONAL', $4, 'a.pdf', 'application/pdf', 10, $5, $6, f."id" FROM "FieldDefinition" f WHERE f."key" = $7`,
      /RF_DOCUMENT_FIELD/,
      randomUUID(),
      mA,
      category,
      `members/${mA}/${randomUUID()}.pdf`,
      randomBytes(32).toString("hex"),
      d.uploadedById,
      fieldKey,
    );
  await insert("custom.badge_note", "LEADERSHIP_DEGREE");
  await insert("custom.wood_badge_cert", "TRAINING_CERTIFICATE");
  await sqlRejects(`UPDATE "DocumentUpload" SET "fieldId" = NULL WHERE "documentId" = $1`, /RF_UPLOAD_FIXED/, badge);

  // The page: uploads by field; identity bundles only through the identity PDF.
  const screen = await getMemberDocumentsScreen(registry, mA);
  assert.deepEqual(screen.can.uploadFields.map((f) => [f.key, f.category, f.least]).sort(), [
    ["custom.first_aid_cert", "TRAINING_CERTIFICATE", "PERSONAL"],
    ["custom.wood_badge_cert", "LEADERSHIP_DEGREE", "PERSONAL"],
    ["member.identityDocument", "IDENTITY_BUNDLE", "RESTRICTED"],
  ]);
  assert.ok(!screen.can.uploadCategories.includes("IDENTITY_BUNDLE"));
  assert.equal(screen.documents.find((x) => x.id === badge)!.field?.label, "شهادة الشارة الخشبية");
  // The unit administrator writes personal data only: not the identity PDF.
  assert.deepEqual((await getMemberDocumentsScreen(unitAdminA, mA)).can.uploadFields.map((f) => f.key).sort(), ["custom.first_aid_cert", "custom.wood_badge_cert"]);
});

test("completion and verification: complete with a document not rejected; the section verified once its documents are reviewed", async () => {
  const m = await member("وليد ن");
  await submitForReview(registry, { memberId: m });
  const scoutingOf = async (actor: Actor) => (await getMemberVerificationScreen(actor, m)).sections.find((s) => s.key === "scouting")!;

  let s = await scoutingOf(secretary);
  assert.deepEqual(s.files.map((f) => [f.key, f.state, f.required]), [["custom.wood_badge_cert", "none", true]]);
  assert.equal(s.required.find((f) => f.key === "custom.wood_badge_cert")?.state, "missing");
  assert.equal(s.can.verifyBlocked, "MISSING");

  // Uploaded, awaiting review: complete, but the section waits for the document.
  const first = await upload(registry, m, { category: "LEADERSHIP_DEGREE", fieldKey: "custom.wood_badge_cert" });
  s = await scoutingOf(secretary);
  assert.equal(s.required.find((f) => f.key === "custom.wood_badge_cert")?.state, "value");
  assert.deepEqual([s.files[0].state, s.can.verify, s.can.verifyBlocked], ["pending", false, "DOCUMENTS"]);
  // (In raw SQL a Date is a timestamptz: read in UTC, as the application stores it, whatever the server's time zone.)
  const seen = async (key = "scouting") => (await getMemberVerificationScreen(secretary, m)).sections.find((x) => x.key === key)!.seenEditAt;
  await rejectsWith(reviewSection(secretary, { memberId: m, sectionKey: "scouting", decision: "VERIFIED", seenEditAt: await seen() }), "SECTION_DOCUMENTS_PENDING");
  await sqlRejects(
    `INSERT INTO "SectionReview" ("id", "memberId", "sectionKey", "decision", "reviewerId", "seenEditAt") VALUES ($1, $2, 'scouting', 'VERIFIED', $3, $4::timestamptz AT TIME ZONE 'UTC')`,
    /RF_SECTION_DOCUMENTS_NOT_VERIFIED/,
    randomUUID(),
    m,
    secretary.userId,
    await seen(),
  );
  // Sending it back needs no document.
  await reviewSection(secretary, { memberId: m, sectionKey: "scouting", decision: "CHANGES_REQUESTED", note: "الشهادة غير واضحة", seenEditAt: await seen() });

  // Rejected: missing again.
  await reviewDocument(secretary, { memberId: m, documentId: first, decision: "REJECTED", note: "غير واضحة" });
  s = await scoutingOf(secretary);
  assert.deepEqual([s.files[0].state, s.required.find((f) => f.key === "custom.wood_badge_cert")?.state], ["rejected", "missing"]);
  await rejectsWith(reviewSection(secretary, { memberId: m, sectionKey: "scouting", decision: "VERIFIED", seenEditAt: await seen() }), "SECTION_INCOMPLETE");

  // A newer scan, verified by someone else: the section can be verified, by someone other than its last editor.
  const second = await upload(registry, m, { category: "LEADERSHIP_DEGREE", replacesId: first });
  assert.equal((await doc(second)).fieldId, await fieldId("custom.wood_badge_cert"));
  await rejectsWith(reviewDocument(registry, { memberId: m, documentId: second, decision: "VERIFIED" }), "DOCUMENT_FOUR_EYES");
  await reviewDocument(secretary, { memberId: m, documentId: second, decision: "VERIFIED" });
  s = await scoutingOf(secretary);
  assert.deepEqual([s.files[0].state, s.can.verify, s.can.verifyBlocked], ["verified", true, null]);
  await rejectsWith(reviewSection(registry, { memberId: m, sectionKey: "scouting", decision: "VERIFIED", seenEditAt: await seen() }), "FOUR_EYES");
  await reviewSection(secretary, { memberId: m, sectionKey: "scouting", decision: "VERIFIED", seenEditAt: await seen() });
  assert.equal((await getMemberVerificationScreen(secretary, m)).sections.find((x) => x.key === "scouting")!.status, "VERIFIED");

  // Another document for the field reopens the section and waits for review; withdrawing it is an edit too.
  const extra = await upload(registry, m, { category: "LEADERSHIP_DEGREE", fieldKey: "custom.wood_badge_cert" });
  s = await scoutingOf(secretary);
  assert.deepEqual([s.status, s.files[0].state, s.can.verifyBlocked], ["PENDING", "pending", "DOCUMENTS"]);
  await withdrawDocument(registry, { memberId: m, documentId: extra, reason: "رُفعت مرّتين" });
  s = await scoutingOf(secretary);
  assert.deepEqual([s.status, s.files[0].state, s.can.verify], ["PENDING", "verified", true]);
  await reviewSection(secretary, { memberId: m, sectionKey: "scouting", decision: "VERIFIED", seenEditAt: await seen() });

  // The identity PDF is required in force: the personal section can't be verified without a verified one (database too).
  await sqlRejects(
    `INSERT INTO "SectionReview" ("id", "memberId", "sectionKey", "decision", "reviewerId", "seenEditAt") VALUES ($1, $2, 'personal', 'VERIFIED', $3, $4::timestamptz AT TIME ZONE 'UTC')`,
    /RF_SECTION_DOCUMENTS_NOT_VERIFIED/,
    randomUUID(),
    m,
    secretary.userId,
    await seen("personal"),
  );
  assert.equal(
    (await getMemberVerificationScreen(secretary, m)).sections.find((x) => x.key === "personal")!.required.find((f) => f.key === "member.identityDocument")?.state,
    "missing",
  );
});

test("a file field in its section: its state for readers of the field, no title or file name; never set as a value", async () => {
  const profile = await getMemberProfileScreen(registry, mA);
  const identity = profile.custom!.personal.fields.find((f) => f.key === "member.identityDocument")!;
  assert.equal(identity.file?.state, "pending");
  assert.equal(identity.canEdit, false);
  assert.deepEqual(Object.keys(identity.file!.documents[0]).sort(), ["expiresOn", "status", "uploadedAt"]);
  const scouting = await getMemberScoutingScreen(registry, mA);
  assert.equal(scouting.custom.scouting.fields.find((f) => f.key === "custom.wood_badge_cert")?.file?.state, "pending");
  // General readers don't see a personal field, nor its documents.
  assert.ok(!(await getMemberScoutingScreen(groupLeader, mA)).custom.scouting.fields.some((f) => f.key === "custom.wood_badge_cert"));
  await rejectsWith(
    setCustomFieldValues(registry, { memberId: mA, sectionKey: "scouting", values: { "custom.wood_badge_cert": "x" } }),
    "FILE_FIELD_NOT_A_VALUE",
  );
});

test("a file field's access rules govern its documents too (they only narrow)", async () => {
  await startDraft(admin);
  const firstAid = await fieldId("custom.first_aid_cert");
  const registryRole = await prisma.role.findUniqueOrThrow({ where: { key: "registry_officer" } });
  await setAccessRules(admin, { fieldId: firstAid, rules: [{ roleId: registryRole.id, access: "VIEW" }, { roleId: registryRole.id, access: "EDIT" }] });
  await publishDraft(admin, {});

  const cert = await upload(registry, mA, { category: "TRAINING_CERTIFICATE", fieldKey: "custom.first_aid_cert" });
  // The troop secretary holds the same permissions, but not the role the field allows.
  assert.ok(!(await getMemberDocumentsScreen(secretary, mA)).documents.some((d) => d.id === cert));
  await rejectsWith(openDocument(secretary, { memberId: mA, documentId: cert }), "DOCUMENT_NOT_FOUND");
  await rejectsWith(reviewDocument(secretary, { memberId: mA, documentId: cert, decision: "VERIFIED" }), "DOCUMENT_NOT_FOUND");
  await rejectsWith(withdrawDocument(secretary, { memberId: mA, documentId: cert, reason: "x" }), "DOCUMENT_NOT_FOUND");
  await rejectsWith(start(secretary, mA, pdf(), { category: "TRAINING_CERTIFICATE", fieldKey: "custom.first_aid_cert" }), "FORBIDDEN");
  assert.ok(!(await getMemberDocumentsScreen(secretary, mA)).can.uploadFields.some((f) => f.key === "custom.first_aid_cert"));
  assert.ok((await getMemberDocumentsScreen(registry, mA)).documents.some((d) => d.id === cert));
  await openDocument(registry, { memberId: mA, documentId: cert });
});

test("a draft made before a core field was added can't be published without it; the builder adds it", async () => {
  await startDraft(admin);
  const draft = (await prisma.profileSchemaVersion.findFirstOrThrow({ where: { status: "DRAFT" } })).id;
  // As if the draft predated increment 5b.
  await prisma.$executeRawUnsafe(`DELETE FROM "FieldVersion" WHERE "schemaVersionId" = $1 AND "fieldId" = $2`, draft, await fieldId("member.identityDocument"));
  assert.deepEqual((await getProfileConfigScreen(admin)).missingCore, ["ملف الهوية وإخراج القيد الفردي والإقامة"]);
  assert.match((await getDraftReview(admin)).problems.map((p) => p.message).join(), /ملف الهوية/);
  await rejectsWith(publishDraft(admin, {}), "DRAFT_MISSING_CORE_FIELDS");
  assert.deepEqual((await addMissingCoreFields(admin)).added, ["member.identityDocument"]);
  assert.deepEqual((await getProfileConfigScreen(admin)).missingCore, []);
  await discardDraft(admin);
});
