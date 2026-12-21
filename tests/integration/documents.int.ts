import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  createGroup,
  createMember,
  endMembership,
  finishDocumentUpload,
  getMemberDocumentsScreen,
  openDocument,
  placeInUnit,
  startDocumentUpload,
  withdrawDocument,
  type Actor,
} from "@/modules/registry";
import { ObjectTooLargeError, setDocumentStoreForTests, type DocumentStore } from "@/modules/registry/document-store";
import { createOrg, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// Increment 5a: member documents in the private bucket (02 §7, questions 10
// and 16). Storage is a memory stand-in: these tests never reach R2.

class MemoryStore implements DocumentStore {
  objects = new Map<string, { bytes: Uint8Array; contentType: string }>();
  signed: { key: string; contentType: string; contentLength: number }[] = [];
  failRemove = false;
  async presignUpload(key: string, file: { contentType: string; contentLength: number }) {
    this.signed.push({ key, ...file });
    return { url: `https://storage.invalid/${key}`, headers: { "Content-Type": file.contentType } };
  }
  async read(key: string, maxBytes: number) {
    const o = this.objects.get(key);
    if (!o) return null;
    if (o.bytes.byteLength > maxBytes) throw new ObjectTooLargeError();
    return o.bytes;
  }
  async write(key: string, bytes: Uint8Array, contentType: string) {
    this.objects.set(key, { bytes, contentType });
  }
  async remove(key: string) {
    if (this.failRemove) throw new Error("storage unavailable");
    this.objects.delete(key);
  }
  async presignDownload(key: string, o: { fileName: string; contentType: string; inline: boolean }) {
    return `https://storage.invalid/${key}?name=${encodeURIComponent(o.fileName)}&type=${o.contentType}&inline=${o.inline}`;
  }
}

const store = new MemoryStore();

let org: Org;
let admin: Actor; // system_admin: everything
let registry: Actor; // upload P/R (and health, with personal data since 14b), read P/R
let secretary: Actor; // the troop's file: every class
let unitAdminA: Actor; // upload P (and health) for unit A only
let groupLeader: Actor; // reads; uploads nothing
let purger: Actor; // troop leader + troop secretary: reads former members' files
let mA: string;
let mB: string;

const pdf = (tag = randomBytes(8).toString("hex")) => new TextEncoder().encode(`%PDF-1.7\n% ${tag}\n%%EOF\n`);
const png = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...randomBytes(16)]);
const html = () => new TextEncoder().encode(`<html><script>alert(1)</script>${randomBytes(4).toString("hex")}</html>`);

type UploadOptions = { category: string; sensitivity?: string; mimeType?: string; fileName?: string; replacesId?: string; title?: string; arrive?: Uint8Array | null };

async function start(actor: Actor, memberId: string, bytes: Uint8Array, o: UploadOptions) {
  return startDocumentUpload(actor, {
    memberId,
    category: o.category,
    sensitivity: o.sensitivity,
    title: o.title ?? "",
    fileName: o.fileName ?? "scan.pdf",
    mimeType: o.mimeType ?? "application/pdf",
    sizeBytes: bytes.byteLength,
    replacesId: o.replacesId ?? null,
  });
}

/** The three steps as the page runs them; the browser's PUT is simulated by writing the bytes to the incoming key. */
async function upload(actor: Actor, memberId: string, bytes: Uint8Array, o: UploadOptions) {
  const started = await start(actor, memberId, bytes, o);
  const { incomingKey } = await prisma.documentUpload.findUniqueOrThrow({ where: { id: started.uploadId } });
  const arrive = o.arrive === undefined ? bytes : o.arrive;
  if (arrive) store.objects.set(incomingKey, { bytes: arrive, contentType: o.mimeType ?? "application/pdf" });
  const { documentId } = await finishDocumentUpload(actor, { memberId, uploadId: started.uploadId });
  return { documentId, uploadId: started.uploadId, incomingKey };
}

const doc = (id: string) => prisma.memberDocument.findUniqueOrThrow({ where: { id } });
const lastAudit = (action: string) => prisma.auditLog.findFirst({ where: { action }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });

async function member(name: string, unitId: string, startDate = "2026-01-10") {
  const m = await createMember(admin, { fullName: name, gender: "MALE", dateOfBirth: "2008-04-02" });
  await placeInUnit(admin, { memberId: m.id, unitId, startDate });
  return m.id;
}

before(async () => {
  setDocumentStoreForTests(store);
  org = await createOrg("p5a");
  admin = org.actor;
  registry = (await userWith("ro5a", { role: "registry_officer", org: true })).actor;
  secretary = (await userWith("ts5a", { role: "troop_secretary", org: true })).actor;
  unitAdminA = (await userWith("ua5a", { role: "unit_admin", unitId: org.scoutsA.id })).actor;
  purger = (await userWith("pg5a", { role: "troop_leader", org: true }, { role: "troop_secretary", org: true })).actor;
  mA = await member("سامر أ", org.scoutsA.id);
  mB = await member("نادر ب", org.scoutsB.id);
  const group = await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة النسور" });
  groupLeader = (await userWith("gl5a", { role: "group_leader", groupId: group.id })).actor;
});
beforeEach(() => {
  store.failRemove = false;
});
after(async () => {
  setDocumentStoreForTests(null);
  await prisma.$disconnect();
});

test("upload: authorized, sent straight to storage, checked, stored under the member's own key, audited without names", async () => {
  const bytes = pdf();
  const started = await start(registry, mA, bytes, { category: "SCOUTING_DEGREE", fileName: "../../شهادة‮.pdf", title: "الشارة الخشبية" });
  const signed = store.signed.at(-1)!;
  assert.match(signed.key, /^incoming\/[0-9a-f-]{36}$/);
  assert.deepEqual([signed.contentType, signed.contentLength], ["application/pdf", bytes.byteLength], "type and length are signed");
  assert.equal(started.expiresInSeconds, 300);

  store.objects.set(signed.key, { bytes, contentType: "application/pdf" });
  const { documentId } = await finishDocumentUpload(registry, { memberId: mA, uploadId: started.uploadId });
  const d = await doc(documentId);
  assert.match(d.storageKey, new RegExp(`^members/${mA}/[0-9a-f-]{36}\\.pdf$`));
  assert.equal(d.sensitivity, "PERSONAL", "a certificate is personal data by default");
  assert.equal(d.sha256, createHash("sha256").update(bytes).digest("hex"));
  assert.equal(d.originalName, "شهادة.pdf", "no path, no bidirectional override");
  assert.equal(d.reviewStatus, "PENDING");
  assert.ok(store.objects.has(d.storageKey));
  assert.ok(!store.objects.has(signed.key), "the temporary object is removed");
  assert.equal(store.objects.get(d.storageKey)!.contentType, "application/pdf");

  const audit = (await lastAudit("member.document.upload"))!;
  assert.equal(audit.targetId, mA);
  assert.doesNotMatch(audit.meta ?? "", /شهادة|الشارة|scan/);
  assert.match(audit.meta ?? "", new RegExp(documentId));
  // A document is not a section edit (increment 5a).
  assert.equal(await prisma.sectionState.count({ where: { memberId: mA, sectionKey: { in: ["personal", "scouting"] }, lastEditedById: registry.userId } }), 0);

  await rejectsWith(finishDocumentUpload(registry, { memberId: mA, uploadId: started.uploadId }), "UPLOAD_USED");
});

test("classes: identity documents are restricted at least, medical ones health; each needs its class's write permission", async () => {
  await rejectsWith(start(registry, mA, pdf(), { category: "IDENTITY_BUNDLE", sensitivity: "PERSONAL" }), "DOCUMENT_CLASS_BELOW_FLOOR");
  await rejectsWith(start(registry, mA, pdf(), { category: "MEDICAL", sensitivity: "RESTRICTED" }), "DOCUMENT_CLASS_BELOW_FLOOR");
  const id = (await upload(registry, mA, pdf(), { category: "IDENTITY_BUNDLE" })).documentId;
  assert.equal((await doc(id)).sensitivity, "RESTRICTED");

  // The unit administrator uploads personal documents for their own unit only, never identity ones.
  await rejectsWith(start(unitAdminA, mA, pdf(), { category: "IDENTITY_BUNDLE" }), "FORBIDDEN");
  await rejectsWith(start(unitAdminA, mB, pdf(), { category: "STUDY_CERTIFICATE" }), "FORBIDDEN");
  await upload(unitAdminA, mA, pdf(), { category: "STUDY_CERTIFICATE" });
  // Medical documents: whoever edits the member's personal data and uploads documents (14b, D132).
  await rejectsWith(start(unitAdminA, mB, pdf(), { category: "MEDICAL" }), "FORBIDDEN");
  await upload(unitAdminA, mA, pdf(), { category: "MEDICAL" });
  await upload(registry, mA, pdf(), { category: "MEDICAL" });
  const medical = (await upload(secretary, mA, pdf(), { category: "MEDICAL" })).documentId;
  assert.equal((await doc(medical)).sensitivity, "HEALTH");
  await rejectsWith(start(groupLeader, mA, pdf(), { category: "OTHER_OFFICIAL" }), "FORBIDDEN");
});

test("files: only PDF, JPEG, PNG or WebP of 1 byte to 10 MB, recognised by their bytes", async () => {
  await rejectsWith(start(registry, mA, html(), { category: "OTHER_OFFICIAL", mimeType: "text/html" }), "FILE_TYPE_NOT_ALLOWED");
  await rejectsWith(start(registry, mA, new Uint8Array(0), { category: "OTHER_OFFICIAL" }), "FILE_EMPTY");
  await rejectsWith(
    startDocumentUpload(registry, { memberId: mA, category: "OTHER_OFFICIAL", fileName: "big.pdf", mimeType: "application/pdf", sizeBytes: 10 * 1024 * 1024 + 1 }),
    "FILE_TOO_LARGE",
  );

  // HTML named .pdf: refused at finish, nothing stored, the temporary object removed.
  const before = await prisma.memberDocument.count({ where: { memberId: mA } });
  const fake = html();
  const s1 = await start(registry, mA, fake, { category: "OTHER_OFFICIAL" });
  const k1 = (await prisma.documentUpload.findUniqueOrThrow({ where: { id: s1.uploadId } })).incomingKey;
  store.objects.set(k1, { bytes: fake, contentType: "application/pdf" });
  await rejectsWith(finishDocumentUpload(registry, { memberId: mA, uploadId: s1.uploadId }), "FILE_TYPE_NOT_ALLOWED");
  assert.ok(!store.objects.has(k1));
  // A PNG declared as JPEG.
  await rejectsWith(upload(registry, mA, png(), { category: "OTHER_OFFICIAL", mimeType: "image/jpeg", fileName: "a.jpg" }), "FILE_CONTENT_MISMATCH");
  // Not what was announced, or nothing at all.
  const announced = pdf();
  await rejectsWith(upload(registry, mA, announced, { category: "OTHER_OFFICIAL", arrive: new Uint8Array([...announced, 0x20]) }), "UPLOAD_SIZE_MISMATCH");
  await rejectsWith(upload(registry, mA, pdf(), { category: "OTHER_OFFICIAL", arrive: null }), "UPLOAD_MISSING");
  assert.equal(await prisma.memberDocument.count({ where: { memberId: mA } }), before);

  // A PNG is stored as .png with its own type; the same file twice is refused.
  const image = png();
  const { documentId } = await upload(registry, mA, image, { category: "OTHER_OFFICIAL", mimeType: "image/png", fileName: "photo.png" });
  assert.match((await doc(documentId)).storageKey, /\.png$/);
  await rejectsWith(upload(registry, mA, image, { category: "OTHER_OFFICIAL", mimeType: "image/png" }), "DOCUMENT_DUPLICATE");
});

test("finishing: only the person who started the upload, once, before it expires", async () => {
  const bytes = pdf();
  const s = await start(registry, mA, bytes, { category: "OTHER_OFFICIAL" });
  const key = (await prisma.documentUpload.findUniqueOrThrow({ where: { id: s.uploadId } })).incomingKey;
  store.objects.set(key, { bytes, contentType: "application/pdf" });
  await rejectsWith(finishDocumentUpload(admin, { memberId: mA, uploadId: s.uploadId }), "UPLOAD_NOT_FOUND");
  await rejectsWith(finishDocumentUpload(registry, { memberId: mB, uploadId: s.uploadId }), "UPLOAD_NOT_FOUND");
  // Expired (the database sets the limit: 30 minutes after its own clock).
  await prisma.$executeRawUnsafe(`ALTER TABLE "DocumentUpload" DISABLE TRIGGER rf_document_upload_guard`);
  try {
    await prisma.$executeRawUnsafe(`UPDATE "DocumentUpload" SET "expiresAt" = '2020-01-01 00:00:00' WHERE "id" = $1`, s.uploadId);
  } finally {
    await prisma.$executeRawUnsafe(`ALTER TABLE "DocumentUpload" ENABLE TRIGGER rf_document_upload_guard`);
  }
  await rejectsWith(finishDocumentUpload(registry, { memberId: mA, uploadId: s.uploadId }), "UPLOAD_EXPIRED");
  assert.equal((await prisma.documentUpload.findUniqueOrThrow({ where: { id: s.uploadId } })).documentId, null);
  // The database refuses it too, whatever the application believes.
  const other = (await upload(registry, mA, pdf(), { category: "OTHER_OFFICIAL" })).documentId;
  await sqlRejects(`UPDATE "DocumentUpload" SET "documentId" = $1 WHERE "id" = $2`, /RF_UPLOAD_EXPIRED/, other, s.uploadId);
});

test("reading: each class only to its readers; health lists and every opening are audited", async () => {
  const m = await member("ليث ق", org.scoutsA.id);
  const cert = (await upload(registry, m, pdf(), { category: "TRAINING_CERTIFICATE" })).documentId;
  const identity = (await upload(registry, m, pdf(), { category: "IDENTITY_BUNDLE" })).documentId;
  const medical = (await upload(secretary, m, pdf(), { category: "MEDICAL" })).documentId;
  const ids = async (actor: Actor) => (await getMemberDocumentsScreen(actor, m)).documents.map((d) => d.id).sort();

  // Health documents go with the file (14b, D132); identity ones stay restricted.
  assert.deepEqual(await ids(unitAdminA), [cert, medical].sort());
  assert.deepEqual(await ids(registry), [cert, identity, medical].sort());
  assert.deepEqual(await ids(secretary), [cert, identity, medical].sort());
  await rejectsWith(getMemberDocumentsScreen(groupLeader, m), "FORBIDDEN");

  const healthReads = () => prisma.auditLog.count({ where: { action: "member.health.documents.read", targetId: m } });
  const n = await healthReads();
  await getMemberDocumentsScreen(unitAdminA, m);
  assert.equal(await healthReads(), n + 1, "a health document shown: logged, whoever reads");
  await getMemberDocumentsScreen(registry, mB);
  assert.equal(await healthReads(), n + 1, "another member's, without health documents");

  // Opening: a 60-second link (the stand-in shows its parameters), after an audit entry.
  const url = await openDocument(registry, { memberId: m, documentId: identity, inline: true });
  assert.match(url, /inline=true/);
  assert.match(url, /type=application\/pdf/);
  const access = (await lastAudit("member.document.access"))!;
  assert.equal(access.adminId, registry.userId);
  assert.match(access.meta ?? "", new RegExp(identity));
  // Without the class's permission the document doesn't exist for the reader.
  await rejectsWith(openDocument(unitAdminA, { memberId: m, documentId: identity }), "DOCUMENT_NOT_FOUND");
  await openDocument(unitAdminA, { memberId: m, documentId: medical });
  await rejectsWith(openDocument(registry, { memberId: mB, documentId: identity }), "DOCUMENT_NOT_FOUND");
  await openDocument(secretary, { memberId: m, documentId: medical });
});

test("no review (14b, D134): an upload is «مرفوعة» at once, and the screen offers no review", async () => {
  const m = await member("وسيم ر", org.scoutsA.id);
  const a = (await upload(registry, m, pdf(), { category: "LEADERSHIP_DEGREE" })).documentId;
  const d = await doc(a);
  assert.deepEqual([d.reviewStatus, d.reviewedById, d.reviewedAt], ["PENDING", null, null]);
  for (const reader of [registry, secretary]) {
    const row = (await getMemberDocumentsScreen(reader, m)).documents.find((x) => x.id === a)!;
    assert.deepEqual(Object.keys(row.can).sort(), ["open", "replace", "withdraw"]);
  }
});

test("replacement: a newer scan of the same category, at least as sensitive, once; the old one stays as history", async () => {
  const m = await member("مازن س", org.scoutsA.id);
  const old = (await upload(registry, m, pdf(), { category: "IDENTITY_BUNDLE" })).documentId;
  await rejectsWith(start(registry, m, pdf(), { category: "OTHER_OFFICIAL", replacesId: old }), "DOCUMENT_REPLACE_INVALID");
  await rejectsWith(start(unitAdminA, m, pdf(), { category: "IDENTITY_BUNDLE", replacesId: old }), "FORBIDDEN");
  const newer = (await upload(registry, m, pdf(), { category: "IDENTITY_BUNDLE", replacesId: old })).documentId;
  assert.equal((await doc(newer)).replacesId, old);
  await rejectsWith(start(registry, m, pdf(), { category: "IDENTITY_BUNDLE", replacesId: old }), "DOCUMENT_REPLACE_INVALID");
  const screen = await getMemberDocumentsScreen(registry, m);
  assert.equal(screen.documents.find((d) => d.id === old)!.state, "replaced");
  assert.equal(screen.documents.find((d) => d.id === newer)!.state, "current");
  assert.ok(store.objects.has((await doc(old)).storageKey), "the replaced scan stays readable");

  // Withdrawing the replacement makes the earlier one current again, and replaceable.
  await withdrawDocument(registry, { memberId: m, documentId: newer, reason: "ملف عضو آخر" });
  assert.equal((await getMemberDocumentsScreen(registry, m)).documents.find((d) => d.id === old)!.state, "current");
  // The class may go up, for those who may write it: health with personal data since 14b (D132).
  assert.equal((await doc((await upload(registry, m, pdf(), { category: "IDENTITY_BUNDLE", replacesId: old, sensitivity: "HEALTH" })).documentId)).sensitivity, "HEALTH");
});

test("withdrawal: the file is deleted, the row stays with who, when and why; one verified before 14b is kept", async () => {
  const m = await member("كريم ت", org.scoutsA.id);
  const verified = (await upload(registry, m, pdf(), { category: "STUDY_CERTIFICATE" })).documentId;
  await prisma.$executeRaw`UPDATE "MemberDocument" SET "reviewStatus" = 'VERIFIED', "reviewedById" = ${admin.userId}, "reviewedAt" = now() WHERE "id" = ${verified}`;
  await rejectsWith(withdrawDocument(registry, { memberId: m, documentId: verified, reason: "خطأ" }), "DOCUMENT_VERIFIED_KEPT");

  const wrong = (await upload(unitAdminA, m, pdf(), { category: "STUDY_CERTIFICATE" })).documentId;
  const key = (await doc(wrong)).storageKey;
  await rejectsWith(withdrawDocument(groupLeader, { memberId: m, documentId: wrong, reason: "خطأ" }), "DOCUMENT_NOT_FOUND");
  // Storage failing: nothing changes.
  store.failRemove = true;
  await assert.rejects(withdrawDocument(unitAdminA, { memberId: m, documentId: wrong, reason: "ملف عضو آخر" }));
  assert.equal((await doc(wrong)).withdrawnAt, null);
  assert.ok(store.objects.has(key));
  store.failRemove = false;

  await withdrawDocument(unitAdminA, { memberId: m, documentId: wrong, reason: "ملف عضو آخر" });
  const d = await doc(wrong);
  assert.ok(d.withdrawnAt && d.purgedAt);
  assert.deepEqual([d.withdrawnById, d.withdrawReason], [unitAdminA.userId, "ملف عضو آخر"]);
  assert.ok(!store.objects.has(key));
  await rejectsWith(openDocument(registry, { memberId: m, documentId: wrong }), "DOCUMENT_PURGED");
  await rejectsWith(withdrawDocument(unitAdminA, { memberId: m, documentId: wrong, reason: "مرة ثانية" }), "DOCUMENT_PURGED");
  const row = (await getMemberDocumentsScreen(registry, m)).documents.find((x) => x.id === wrong)!;
  assert.deepEqual([row.state, row.can.open], ["withdrawn", false]);
});

test("no purge (14b, D134): medical documents stay after the membership ended, for whoever reads the file", async () => {
  const gone = await member("فادي ق", org.rovers.id, "2019-09-01");
  const med = (await upload(secretary, gone, pdf(), { category: "MEDICAL" })).documentId;
  await endMembership(admin, { memberId: gone, effectiveOn: "2024-06-01", endReason: "WITHDREW" });
  await openDocument(purger, { memberId: gone, documentId: med });
  const d = await doc(med);
  assert.deepEqual([d.purgedAt, d.withdrawnAt], [null, null]);
  assert.ok(store.objects.has(d.storageKey));
});

test("the database keeps documents and their rules even against direct SQL", async () => {
  const m = await member("رائد ل", org.scoutsA.id);
  const id = (await upload(registry, m, pdf(), { category: "OTHER_OFFICIAL" })).documentId;
  const d = await doc(id);
  const sha = "a".repeat(64);
  const key = (memberId: string, ext = "pdf") => `members/${memberId}/0b0e1c3a-1111-4222-8333-944455556666.${ext}`;
  const insert = (fields: Record<string, unknown>) => {
    const row = {
      id: `doc_${randomBytes(6).toString("hex")}`,
      memberId: m,
      category: "OTHER_OFFICIAL",
      sensitivity: "PERSONAL",
      storageKey: key(m),
      originalName: "a.pdf",
      mimeType: "application/pdf",
      sizeBytes: 10,
      sha256: sha,
      uploadedById: registry.userId,
      ...fields,
    };
    const cols = Object.keys(row);
    const casts: Record<string, string> = { category: '::"DocumentCategory"', sensitivity: '::"Sensitivity"', reviewStatus: '::"DocumentStatus"' };
    return `INSERT INTO "MemberDocument" (${cols.map((c) => `"${c}"`).join(", ")}) VALUES (${cols
      .map((c) => `'${String(row[c as keyof typeof row]).replace(/'/g, "''")}'${casts[c] ?? ""}`)
      .join(", ")})`;
  };

  await sqlRejects(`DELETE FROM "MemberDocument" WHERE "id" = '${id}'`, /RF_DOCUMENT_KEPT/);
  await sqlRejects(`UPDATE "MemberDocument" SET "storageKey" = '${key(m)}' WHERE "id" = '${id}'`, /RF_DOCUMENT_FIXED/);
  await sqlRejects(`UPDATE "MemberDocument" SET "sensitivity" = 'HEALTH' WHERE "id" = '${id}'`, /RF_DOCUMENT_FIXED/);
  await sqlRejects(insert({ reviewStatus: "VERIFIED" }), /RF_DOCUMENT_STARTS_PENDING/);
  await sqlRejects(insert({ category: "MEDICAL" }), /MemberDocument_class/);
  // (5b: an identity bundle belongs to the identity PDF, whose floor refuses it first.)
  await sqlRejects(insert({ category: "IDENTITY_BUNDLE" }), /MemberDocument_class|RF_DOCUMENT_FIELD/);
  await sqlRejects(insert({ sensitivity: "GENERAL" }), /MemberDocument_class/);
  await sqlRejects(insert({ storageKey: key(mB) }), /MemberDocument_file/);
  await sqlRejects(insert({ storageKey: key(m, "png") }), /MemberDocument_file/);
  await sqlRejects(insert({ mimeType: "text/html" }), /MemberDocument_file/);
  await sqlRejects(insert({ sizeBytes: 10 * 1024 * 1024 + 1 }), /MemberDocument_file/);
  await sqlRejects(insert({ replacesId: id, memberId: mB, storageKey: key(mB) }), /foreign key|MemberDocument_replacesId_memberId_fkey/);
  // Four eyes, a reason to reject, one review.
  await sqlRejects(`UPDATE "MemberDocument" SET "reviewStatus" = 'VERIFIED', "reviewedById" = "uploadedById", "reviewedAt" = now() WHERE "id" = '${id}'`, /MemberDocument_four_eyes/);
  await sqlRejects(`UPDATE "MemberDocument" SET "reviewStatus" = 'REJECTED', "reviewedById" = '${admin.userId}', "reviewedAt" = now() WHERE "id" = '${id}'`, /MemberDocument_rejection_reason/);
  await prisma.$executeRawUnsafe(`UPDATE "MemberDocument" SET "reviewStatus" = 'VERIFIED', "reviewedById" = $1, "reviewedAt" = now() WHERE "id" = $2`, admin.userId, id);
  await sqlRejects(`UPDATE "MemberDocument" SET "reviewNote" = 'later' WHERE "id" = '${id}'`, /RF_DOCUMENT_REVIEWED/);
  // A verified document is never withdrawn; a non-medical one never purged; a purge is final.
  await sqlRejects(
    `UPDATE "MemberDocument" SET "withdrawnAt" = now(), "withdrawnById" = 'x', "withdrawReason" = 'r', "purgedAt" = now(), "purgedById" = 'x', "purgeReason" = 'r' WHERE "id" = '${id}'`,
    /MemberDocument_withdrawal/,
  );
  await sqlRejects(`UPDATE "MemberDocument" SET "purgedAt" = now(), "purgedById" = 'x', "purgeReason" = 'r' WHERE "id" = '${id}'`, /RF_DOCUMENT_RETAINED/);
  // The database clock sets the times, whatever is sent.
  assert.ok(Math.abs(d.uploadedAt.getTime() - Date.now()) < 60_000);

  // Uploads: kept, used once, only for what was authorized.
  const s = await start(registry, m, pdf(), { category: "OTHER_OFFICIAL", title: "غير ما سُجّل" });
  await sqlRejects(`DELETE FROM "DocumentUpload" WHERE "id" = '${s.uploadId}'`, /RF_HISTORY_DELETE_FORBIDDEN/);
  await sqlRejects(`UPDATE "DocumentUpload" SET "sizeBytes" = 1 WHERE "id" = '${s.uploadId}'`, /RF_UPLOAD_FIXED/);
  await sqlRejects(`UPDATE "DocumentUpload" SET "documentId" = '${id}' WHERE "id" = '${s.uploadId}'`, /RF_UPLOAD_MISMATCH/);
  const used = await prisma.documentUpload.findFirstOrThrow({ where: { documentId: { not: null }, memberId: m } });
  await sqlRejects(`UPDATE "DocumentUpload" SET "documentId" = NULL WHERE "id" = '${used.id}'`, /RF_UPLOAD_USED/);
  await sqlRejects(
    `INSERT INTO "DocumentUpload" ("id","memberId","incomingKey","category","sensitivity","originalName","mimeType","sizeBytes","createdById","expiresAt") VALUES ('u_${randomBytes(4).toString("hex")}','${m}','incoming/../../x','OTHER_OFFICIAL','PERSONAL','a','application/pdf',1,'u',now())`,
    /DocumentUpload_file/,
  );

  // Every guard function runs with a fixed search_path.
  const fns = await prisma.$queryRawUnsafe<{ proname: string; proconfig: string[] | null }[]>(
    `SELECT proname, proconfig FROM pg_proc WHERE proname IN ('rf_member_document_guard', 'rf_document_upload_guard')`,
  );
  assert.equal(fns.length, 2);
  for (const f of fns) assert.deepEqual(f.proconfig, ["search_path=public, pg_temp"], f.proname);
});
