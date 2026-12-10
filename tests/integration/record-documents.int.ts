import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  addRankRecord,
  addScoutingTask,
  addWoodBadge,
  appoint,
  createGroup,
  createMember,
  endAssignment,
  finishDocumentUpload,
  getMemberDocumentsScreen,
  getMemberScoutingScreen,
  getMemberScreen,
  getMemberVerificationScreen,
  joinGroup,
  placeInUnit,
  removeScoutingEntry,
  reviewDocument,
  reviewSection,
  startDocumentUpload,
  submitForReview,
  withdrawDocument,
  type Actor,
} from "@/modules/registry";
import { setDocumentStoreForTests, type DocumentStore } from "@/modules/registry/document-store";
import { sectionsOfChange } from "@/modules/registry/sections";
import { createOrg, position, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// Increment 5c: documents of the scouting records and of appointments.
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
let admin: Actor; // system administrator
let registry: Actor; // registry officer: records, appointments, uploads P/R, verifies
let secretary: Actor; // troop secretary: the same, plus the health read
let unitAdminA: Actor; // uploads (P) in unit A; writes no record (the troop's answer of 2026-12-08)
let unitRecordsA: Actor; // a unit role that writes records and uploads (P) in unit A; no appointments
let unitLeaderA: Actor; // appointments in unit A; no uploads
let uploaderOnly: Actor; // uploads P for the troop, but writes no record
let viewer: Actor; // general data only
let mA: string;

const pdf = () => new TextEncoder().encode(`%PDF-1.7\n% ${randomBytes(8).toString("hex")}\n%%EOF\n`);
const doc = (id: string) => prisma.memberDocument.findUniqueOrThrow({ where: { id } });
const lastEdit = (memberId: string, sectionKey: string) => prisma.sectionState.findUnique({ where: { memberId_sectionKey: { memberId, sectionKey } } });
const lastAudit = (action: string, memberId: string) =>
  prisma.auditLog.findFirstOrThrow({ where: { action, targetId: memberId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });

type Kind = "RANK" | "DEGREE" | "COURSE" | "STUDY" | "WOOD_BADGE" | "LEADERSHIP_BODY" | "EXTERNAL_POSITION" | "TASK" | "APPOINTMENT";
type UploadOptions = { category: string; record?: { kind: Kind; id: string } | null; fieldKey?: string; replacesId?: string; sensitivity?: string };
const start = (actor: Actor, memberId: string, bytes: Uint8Array, o: UploadOptions) =>
  startDocumentUpload(actor, {
    memberId,
    category: o.category,
    record: o.record ?? null,
    fieldKey: o.fieldKey ?? null,
    sensitivity: o.sensitivity,
    title: "",
    fileName: "certificate.pdf",
    mimeType: "application/pdf",
    sizeBytes: bytes.byteLength,
    replacesId: o.replacesId ?? null,
  });
/** Puts the file where the browser would have, as a started upload expects. */
async function send(uploadId: string, bytes: Uint8Array) {
  const { incomingKey } = await prisma.documentUpload.findUniqueOrThrow({ where: { id: uploadId } });
  store.objects.set(incomingKey, { bytes, contentType: "application/pdf" });
}
async function upload(actor: Actor, memberId: string, o: UploadOptions) {
  const bytes = pdf();
  const started = await start(actor, memberId, bytes, o);
  await send(started.uploadId, bytes);
  return (await finishDocumentUpload(actor, { memberId, uploadId: started.uploadId })).documentId;
}

async function member(name: string) {
  const m = await createMember(admin, { fullName: name, gender: "MALE", dateOfBirth: "2006-05-01" });
  await placeInUnit(admin, { memberId: m.id, unitId: org.scoutsA.id, startDate: "2026-01-10" });
  return m.id;
}
const rank = async (actor: Actor, memberId: string) => (await addRankRecord(actor, { memberId, rankId: "rank_scouts_scout", attainedOn: "2026-03-01" })).id;

/** A document row written straight into the database, as a buggy service might. */
async function insertDocument(memberId: string, o: { category: string; recordKind?: string | null; recordId?: string | null; fieldKey?: string }) {
  return prisma.$executeRawUnsafe(
    `INSERT INTO "MemberDocument" ("id", "memberId", "category", "sensitivity", "storageKey", "originalName", "mimeType", "sizeBytes", "sha256", "uploadedById", "recordKind", "recordId", "fieldId")
     VALUES ($1, $2, $3::"DocumentCategory", $4::"Sensitivity", $5, 'a.pdf', 'application/pdf', 10, $6, $7, $8::"DocumentRecordKind", $9,
             (SELECT "id" FROM "FieldDefinition" WHERE "key" = $10))`,
    randomUUID(),
    memberId,
    o.category,
    o.category === "MEDICAL" ? "HEALTH" : o.category === "IDENTITY_BUNDLE" ? "RESTRICTED" : "PERSONAL",
    `members/${memberId}/${randomUUID()}.pdf`,
    randomBytes(32).toString("hex"),
    registry.userId,
    o.recordKind ?? null,
    o.recordId ?? null,
    o.fieldKey ?? null,
  );
}

before(async () => {
  setDocumentStoreForTests(store);
  org = await createOrg("p5c");
  admin = org.actor;
  registry = (await userWith("ro5c", { role: "registry_officer", org: true })).actor;
  secretary = (await userWith("ts5c", { role: "troop_secretary", org: true })).actor;
  unitAdminA = (await userWith("ua5c", { role: "unit_admin", unitId: org.scoutsA.id })).actor;
  unitLeaderA = (await userWith("ul5c", { role: "unit_leader", unitId: org.scoutsA.id })).actor;
  viewer = (await userWith("vw5c", { role: "viewer", org: true })).actor;
  // Roles the troop could make: one that uploads personal documents but writes no record and appoints
  // no one (troop-wide), one that also writes records (in a unit).
  const roleWith = (key: string, scope: "ORGANIZATION" | "UNIT", permissions: string[]) =>
    prisma.role.create({
      data: {
        key: `${key}_${randomUUID().slice(0, 8)}`,
        nameAr: key,
        scopeTypes: [scope],
        permissions: { create: ["members.read", "members.personal.read", "members.personal.write", "documents.upload", ...permissions].map((permission) => ({ permission })) },
      },
    });
  uploaderOnly = (await userWith("up5c", { role: (await roleWith("uploader", "ORGANIZATION", [])).key, org: true })).actor;
  unitRecordsA = (await userWith("ur5c", { role: (await roleWith("unit_records", "UNIT", ["records.write"])).key, unitId: org.scoutsA.id })).actor;
  mA = await member("سامر ح");
});

after(async () => {
  setDocumentStoreForTests(null);
  await prisma.$disconnect();
});

test("a record's document: the member's own record, linked for good, a newer scan keeps it; an upload is an edit of the record's section", async () => {
  const r = await rank(registry, mA);
  const d = await upload(registry, mA, { category: "OTHER_OFFICIAL", record: { kind: "RANK", id: r } });
  const row = await doc(d);
  assert.deepEqual([row.recordKind, row.recordId, row.fieldId, row.sensitivity], ["RANK", r, null, "PERSONAL"]);
  assert.equal((await lastEdit(mA, "scouting"))?.lastEditedById, registry.userId, "an edit of the scouting section");
  const audit = await lastAudit("member.document.upload", mA);
  assert.match(audit.meta, /"record":"RANK"/);
  assert.match(audit.meta, new RegExp(`"entry":"${r}"`));
  assert.deepEqual(sectionsOfChange(audit.action, JSON.parse(audit.meta)), ["scouting"]);

  // A wood badge belongs to the leadership section.
  const wb = (await addWoodBadge(registry, { memberId: mA, levelId: "wb_preparatory" })).id;
  await upload(registry, mA, { category: "LEADERSHIP_DEGREE", record: { kind: "WOOD_BADGE", id: wb } });
  assert.equal((await lastEdit(mA, "leadership"))?.lastEditedById, registry.userId);

  // A newer scan keeps the record, named or not; it can't move to another record.
  const newer = await upload(registry, mA, { category: "OTHER_OFFICIAL", replacesId: d });
  assert.deepEqual([(await doc(newer)).recordKind, (await doc(newer)).recordId], ["RANK", r]);
  await rejectsWith(start(registry, mA, pdf(), { category: "OTHER_OFFICIAL", replacesId: newer, record: { kind: "WOOD_BADGE", id: wb } }), "DOCUMENT_REPLACE_INVALID");
  // A document of no record stays one.
  const loose = await upload(registry, mA, { category: "OTHER_OFFICIAL" });
  await rejectsWith(start(registry, mA, pdf(), { category: "OTHER_OFFICIAL", replacesId: loose, record: { kind: "RANK", id: r } }), "DOCUMENT_REPLACE_INVALID");

  // Only the member's own records; never identity or medical; never a field's and a record's at once.
  const other = await member("نادر ع");
  const othersRank = await rank(registry, other);
  await rejectsWith(start(registry, mA, pdf(), { category: "OTHER_OFFICIAL", record: { kind: "RANK", id: othersRank } }), "DOCUMENT_RECORD_NOT_FOUND");
  await rejectsWith(start(registry, mA, pdf(), { category: "OTHER_OFFICIAL", record: { kind: "TASK", id: r } }), "DOCUMENT_RECORD_NOT_FOUND");
  await rejectsWith(start(registry, mA, pdf(), { category: "IDENTITY_BUNDLE", record: { kind: "RANK", id: r } }), "DOCUMENT_RECORD_CATEGORY");
  await rejectsWith(start(registry, mA, pdf(), { category: "OTHER_OFFICIAL", record: { kind: "RANK", id: r }, fieldKey: "member.identityDocument" }), "DOCUMENT_RECORD_CATEGORY");

  // Appointments: any appointment of the member, ended too; no verified section.
  const appointment = await appoint(registry, { memberId: mA, positionId: (await position("unit_leader")).id, startDate: "2026-02-01" });
  const before = [await lastEdit(mA, "scouting"), await lastEdit(mA, "leadership")];
  const letter = await upload(registry, mA, { category: "APPOINTMENT", record: { kind: "APPOINTMENT", id: appointment.id } });
  assert.deepEqual([await lastEdit(mA, "scouting"), await lastEdit(mA, "leadership")], before, "no section is edited");
  assert.deepEqual(sectionsOfChange("member.document.upload", JSON.parse((await lastAudit("member.document.upload", mA)).meta)), []);
  await endAssignment(registry, { assignmentId: appointment.id, date: "2026-11-30", reason: "" });
  const late = await upload(registry, mA, { category: "APPOINTMENT", replacesId: letter });
  assert.equal((await doc(late)).recordId, appointment.id, "an ended appointment still takes documents");
});

test("who may: the record's own write permission too; a removed record takes no new document, its documents stay", async () => {
  const m = await member("كريم ص");
  const r = await rank(registry, m);
  const appointment = await appoint(registry, { memberId: m, positionId: (await position("group_leader")).id, groupId: await groupOf(m), startDate: "2026-02-01" });

  // records.write in the member's unit is enough for a rank, not for an appointment.
  await upload(unitRecordsA, m, { category: "OTHER_OFFICIAL", record: { kind: "RANK", id: r } });
  await rejectsWith(start(unitRecordsA, m, pdf(), { category: "APPOINTMENT", record: { kind: "APPOINTMENT", id: appointment.id } }), "FORBIDDEN");
  // The shipped unit administrator uploads, but writes no record.
  await rejectsWith(start(unitAdminA, m, pdf(), { category: "OTHER_OFFICIAL", record: { kind: "RANK", id: r } }), "FORBIDDEN");
  // Appointing without uploading: no.
  await rejectsWith(start(unitLeaderA, m, pdf(), { category: "APPOINTMENT", record: { kind: "APPOINTMENT", id: appointment.id } }), "FORBIDDEN");
  // Uploading without writing records: documents of no record only.
  await upload(uploaderOnly, m, { category: "OTHER_OFFICIAL" });
  await rejectsWith(start(uploaderOnly, m, pdf(), { category: "OTHER_OFFICIAL", record: { kind: "RANK", id: r } }), "FORBIDDEN");
  const byRegistry = await upload(registry, m, { category: "TRAINING_CERTIFICATE", record: { kind: "RANK", id: r } });
  await rejectsWith(withdrawDocument(uploaderOnly, { memberId: m, documentId: byRegistry, reason: "خطأ" }), "FORBIDDEN");
  await rejectsWith(start(uploaderOnly, m, pdf(), { category: "TRAINING_CERTIFICATE", replacesId: byRegistry }), "FORBIDDEN");

  // An upload started before the record was removed is refused at the end (the database refuses it too).
  const bytes = pdf();
  const pending = await start(registry, m, bytes, { category: "OTHER_OFFICIAL", record: { kind: "RANK", id: r } });
  await send(pending.uploadId, bytes);
  await removeScoutingEntry(registry, { kind: "rank", id: r, reason: "أُدخلت لعضو آخر" });
  await rejectsWith(finishDocumentUpload(registry, { memberId: m, uploadId: pending.uploadId }), "DOCUMENT_RECORD_REMOVED");
  await rejectsWith(start(registry, m, pdf(), { category: "OTHER_OFFICIAL", record: { kind: "RANK", id: r } }), "DOCUMENT_RECORD_REMOVED");
  await rejectsWith(start(registry, m, pdf(), { category: "TRAINING_CERTIFICATE", replacesId: byRegistry }), "DOCUMENT_RECORD_REMOVED");
  // Its documents stay: shown with the record, withdrawable, but not replaceable.
  const screen = await getMemberDocumentsScreen(registry, m);
  const shown = screen.documents.find((x) => x.id === byRegistry)!;
  assert.deepEqual([shown.record?.kind, shown.record?.removed, shown.can.replace, shown.can.withdraw], ["RANK", true, false, true]);
  assert.ok(!screen.can.uploadRecords.some((x) => x.ref === `RANK:${r}`), "a removed record isn't offered");
  await withdrawDocument(registry, { memberId: m, documentId: byRegistry, reason: "رُفعت للبند الخاطئ" });
});

/** A group of unit A made for the member, who joins it (a group position needs one). */
async function groupOf(memberId: string) {
  const group = await createGroup(admin, { unitId: org.scoutsA.id, name: `طليعة ${randomUUID().slice(0, 6)}` });
  await joinGroup(admin, { memberId, groupId: group.id, startDate: "2026-01-15" });
  return group.id;
}

test("the database: a record's document is the member's, of an open record, linked for good", async () => {
  const m = await member("فادي ر");
  const r = await rank(registry, m);
  const other = await member("جاد ل");
  const removed = await rank(registry, other);
  await removeScoutingEntry(registry, { kind: "rank", id: removed, reason: "مكرّرة" });

  // Another member's record, a removed record, a record that doesn't exist.
  await assert.rejects(insertDocument(m, { category: "OTHER_OFFICIAL", recordKind: "RANK", recordId: removed }), /RF_DOCUMENT_RECORD/);
  await assert.rejects(insertDocument(other, { category: "OTHER_OFFICIAL", recordKind: "RANK", recordId: removed }), /RF_DOCUMENT_RECORD/);
  await assert.rejects(insertDocument(m, { category: "OTHER_OFFICIAL", recordKind: "TASK", recordId: r }), /RF_DOCUMENT_RECORD/);
  // Kind and id together (a kind alone names no record); never identity or medical; never with a field.
  await assert.rejects(insertDocument(m, { category: "OTHER_OFFICIAL", recordKind: "RANK" }), /RF_DOCUMENT_RECORD/);
  await assert.rejects(insertDocument(m, { category: "OTHER_OFFICIAL", recordId: r }), /MemberDocument_record/);
  await assert.rejects(insertDocument(m, { category: "MEDICAL", recordKind: "RANK", recordId: r }), /MemberDocument_record/);
  await assert.rejects(insertDocument(m, { category: "IDENTITY_BUNDLE", recordKind: "RANK", recordId: r }), /MemberDocument_record/);
  // A file field of the same category (a definition in no version, made for this test).
  const fileField = `custom.cert_5c_${randomUUID().slice(0, 8)}`;
  await prisma.$executeRawUnsafe(
    `INSERT INTO "FieldDefinition" ("id", "key", "source", "dataType", "sectionId", "sensitivityFloor", "lockedRequired", "documentCategory")
     VALUES ($1, $2, 'CUSTOM', 'FILE', 'psec_scouting', 'PERSONAL', false, 'OTHER_OFFICIAL')`,
    randomUUID(),
    fileField,
  );
  assert.equal(await insertDocument(m, { category: "OTHER_OFFICIAL", fieldKey: fileField }), 1, "the field alone is accepted");
  await assert.rejects(insertDocument(m, { category: "OTHER_OFFICIAL", recordKind: "RANK", recordId: r, fieldKey: fileField }), /MemberDocument_record/);
  // An open record of the member: accepted.
  assert.equal(await insertDocument(m, { category: "OTHER_OFFICIAL", recordKind: "RANK", recordId: r }), 1);

  // The link never changes, on the document or on its upload; an upload becomes only a document with the same link.
  const d = await upload(registry, m, { category: "OTHER_OFFICIAL", record: { kind: "RANK", id: r } });
  await sqlRejects(`UPDATE "MemberDocument" SET "recordId" = NULL, "recordKind" = NULL WHERE "id" = $1`, /RF_DOCUMENT_FIXED/, d);
  await sqlRejects(`UPDATE "DocumentUpload" SET "recordId" = NULL, "recordKind" = NULL WHERE "documentId" = $1`, /RF_UPLOAD_FIXED/, d);
  const bytes = pdf();
  const started = await start(registry, m, bytes, { category: "OTHER_OFFICIAL", record: { kind: "RANK", id: r } });
  const loose = await upload(registry, m, { category: "OTHER_OFFICIAL" });
  await sqlRejects(`UPDATE "DocumentUpload" SET "documentId" = $1 WHERE "id" = $2`, /RF_UPLOAD_MISMATCH/, loose, started.uploadId);
  // A replacement keeps the record.
  await sqlRejects(
    `INSERT INTO "MemberDocument" ("id", "memberId", "category", "sensitivity", "storageKey", "originalName", "mimeType", "sizeBytes", "sha256", "uploadedById", "replacesId")
     VALUES ($1, $2, 'OTHER_OFFICIAL', 'PERSONAL', $3, 'a.pdf', 'application/pdf', 10, $4, $5, $6)`,
    /RF_DOCUMENT_REPLACE/,
    randomUUID(),
    m,
    `members/${m}/${randomUUID()}.pdf`,
    randomBytes(32).toString("hex"),
    registry.userId,
    d,
  );
  // The upload authorization itself: an open record of the member.
  await sqlRejects(
    `INSERT INTO "DocumentUpload" ("id", "memberId", "incomingKey", "category", "sensitivity", "originalName", "mimeType", "sizeBytes", "createdById", "expiresAt", "recordKind", "recordId")
     VALUES ($1, $2, $3, 'OTHER_OFFICIAL', 'PERSONAL', 'a.pdf', 'application/pdf', 10, $4, now(), 'RANK', $5)`,
    /RF_DOCUMENT_RECORD/,
    randomUUID(),
    m,
    `incoming/${randomUUID()}`,
    registry.userId,
    removed,
  );
});

test("verification: a section waits for its records' pending documents; a removed record's and an appointment's don't count", async () => {
  const m = await member("طارق ب");
  await submitForReview(registry, { memberId: m });
  const sectionOf = async (actor: Actor, key: string) => (await getMemberVerificationScreen(actor, m)).sections.find((s) => s.key === key)!;
  const seen = async (key: string) => (await sectionOf(secretary, key)).seenEditAt;

  const task = (await addScoutingTask(registry, { memberId: m, title: "أمين سرّ مخيّم" })).id;
  const letter = await upload(registry, m, { category: "APPOINTMENT", record: { kind: "TASK", id: task } });
  let s = await sectionOf(secretary, "scouting");
  assert.deepEqual([s.recordDocumentsPending, s.can.verify, s.can.verifyBlocked], [1, false, "DOCUMENTS"]);
  await rejectsWith(reviewSection(secretary, { memberId: m, sectionKey: "scouting", decision: "VERIFIED", seenEditAt: await seen("scouting") }), "SECTION_DOCUMENTS_PENDING");
  await sqlRejects(
    `INSERT INTO "SectionReview" ("id", "memberId", "sectionKey", "decision", "reviewerId", "seenEditAt") VALUES ($1, $2, 'scouting', 'VERIFIED', $3, $4::timestamptz AT TIME ZONE 'UTC')`,
    /RF_SECTION_DOCUMENTS_NOT_VERIFIED/,
    randomUUID(),
    m,
    secretary.userId,
    await seen("scouting"),
  );
  // Reviewed: the section can be verified (a rejected document doesn't block, as for file fields).
  await reviewDocument(secretary, { memberId: m, documentId: letter, decision: "REJECTED", note: "ليست الوثيقة الصحيحة" });
  s = await sectionOf(secretary, "scouting");
  assert.deepEqual([s.recordDocumentsPending, s.can.verify], [0, true]);
  await reviewSection(secretary, { memberId: m, sectionKey: "scouting", decision: "VERIFIED", seenEditAt: await seen("scouting") });

  // A document of an appointment reopens no section.
  const appointment = await appoint(registry, { memberId: m, positionId: (await position("group_leader")).id, groupId: await groupOf(m), startDate: "2026-02-02" });
  await upload(registry, m, { category: "APPOINTMENT", record: { kind: "APPOINTMENT", id: appointment.id } });
  assert.equal((await sectionOf(secretary, "scouting")).status, "VERIFIED");

  // A removed record's pending document doesn't hold its section back (the database agrees).
  const wb = (await addWoodBadge(registry, { memberId: m, levelId: "wb_unit_leader" })).id;
  await upload(registry, m, { category: "LEADERSHIP_DEGREE", record: { kind: "WOOD_BADGE", id: wb } });
  assert.equal((await sectionOf(secretary, "leadership")).can.verifyBlocked, "DOCUMENTS");
  await removeScoutingEntry(registry, { kind: "woodBadge", id: wb, reason: "أُدخلت خطأً" });
  s = await sectionOf(secretary, "leadership");
  assert.deepEqual([s.recordDocumentsPending, s.can.verifyBlocked], [0, null]);
  await reviewSection(secretary, { memberId: m, sectionKey: "leadership", decision: "VERIFIED", seenEditAt: await seen("leadership") });
});

test("the pages: each record's documents for readers of their class; the documents page names the record and offers the reader's records", async () => {
  const m = await member("مازن ف");
  const r = await rank(registry, m);
  const wb = (await addWoodBadge(registry, { memberId: m, levelId: "wb_preparatory" })).id;
  const appointment = await appoint(registry, { memberId: m, positionId: (await position("group_leader")).id, groupId: await groupOf(m), startDate: "2026-02-03" });
  const d = await upload(registry, m, { category: "OTHER_OFFICIAL", record: { kind: "RANK", id: r }, sensitivity: "RESTRICTED" });
  await upload(registry, m, { category: "APPOINTMENT", record: { kind: "APPOINTMENT", id: appointment.id } });

  // الملف الكشفي: the state by record, for readers of the class.
  const scouting = await getMemberScoutingScreen(registry, m);
  assert.deepEqual(scouting.documents[`RANK:${r}`], { state: "pending", count: 1 });
  assert.equal(scouting.documents[`WOOD_BADGE:${wb}`], undefined);
  assert.deepEqual([scouting.can.viewDocuments, scouting.can.uploadRecordDocuments], [true, true]);
  // The unit administrator reads personal data, not restricted: the restricted scan isn't counted; and writes no record.
  const byUnitAdmin = await getMemberScoutingScreen(unitAdminA, m);
  assert.deepEqual([byUnitAdmin.documents[`RANK:${r}`], byUnitAdmin.can.viewDocuments, byUnitAdmin.can.uploadRecordDocuments], [undefined, true, false]);
  assert.equal((await getMemberScoutingScreen(unitRecordsA, m)).can.uploadRecordDocuments, true);
  const byViewer = await getMemberScoutingScreen(viewer, m);
  assert.deepEqual([byViewer.documents, byViewer.can.viewDocuments, byViewer.can.uploadRecordDocuments], [{}, false, false]);

  // The member page: appointments' documents, and which the reader may add to.
  const page = await getMemberScreen(registry, m);
  assert.deepEqual(page.appointmentDocuments[appointment.id], { state: "pending", count: 1 });
  assert.deepEqual(page.can.uploadAppointmentDocumentIds, [appointment.id]);
  assert.deepEqual((await getMemberScreen(unitAdminA, m)).can.uploadAppointmentDocumentIds, [], "no appointments.manage");
  assert.deepEqual((await getMemberScreen(unitLeaderA, m)).can.uploadAppointmentDocumentIds, [], "no documents.upload");
  const byViewerPage = await getMemberScreen(viewer, m);
  assert.deepEqual([byViewerPage.appointmentDocuments, byViewerPage.can.viewDocuments], [{}, false]);

  // The documents page: the record's name, and the records the reader may add to, with the category proposed.
  const screen = await getMemberDocumentsScreen(registry, m);
  const shown = screen.documents.find((x) => x.id === d)!;
  assert.deepEqual([shown.record?.kind, shown.record?.label, shown.record?.removed], ["RANK", "كشاف — الكشافة والمرشدات (2026-03-01)", false]);
  assert.deepEqual(
    screen.can.uploadRecords.map((x) => [x.kind, x.defaultCategory]).sort(),
    [
      ["APPOINTMENT", "APPOINTMENT"],
      ["RANK", "OTHER_OFFICIAL"],
      ["WOOD_BADGE", "LEADERSHIP_DEGREE"],
    ].sort(),
  );
  const categories: readonly string[] = screen.can.recordCategories;
  assert.ok(!categories.includes("IDENTITY_BUNDLE") && !categories.includes("MEDICAL"));
  assert.deepEqual((await getMemberDocumentsScreen(unitRecordsA, m)).can.uploadRecords.map((x) => x.kind).sort(), ["RANK", "WOOD_BADGE"]);
  assert.deepEqual((await getMemberDocumentsScreen(unitAdminA, m)).can.uploadRecords, []);
  assert.deepEqual((await getMemberDocumentsScreen(uploaderOnly, m)).can.uploadRecords, []);
});
