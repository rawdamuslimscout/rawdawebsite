import { randomUUID } from "node:crypto";
import type { Sensitivity } from "@prisma/client";
import { z } from "zod";
import { evaluate, resolveTarget, roleGrants, type Grants, type Permission } from "@/modules/access";
import { actorGrants, allowed, authorize, type Actor } from "./access";
import { auditTx, dateSchema, idSchema, inTransaction, isoDay, parseInput, read, textSchema, type Tx } from "./common";
import { liveFields, loadConfig, type ProfileConfig } from "./config";
import { CLASS_READ, CLASS_WRITE, fieldAccess } from "./custom-fields";
import { downloadName, safeDocumentName, sha256Hex, sniffDocumentType } from "./document-files";
import {
  CATEGORY_FLOOR,
  DOCUMENT_CATEGORIES,
  DOCUMENT_CLASSES,
  DOCUMENT_TYPES,
  HEALTH_RETENTION_YEARS,
  IDENTITY_FIELD_KEY,
  MAX_DOCUMENT_BYTES,
  classesOf,
  isDocumentMimeType,
  type DocumentClass,
  type DocumentMimeType,
} from "./document-rules";
import { documentStore, ObjectTooLargeError } from "./document-store";
import { fail, RegistryError } from "./errors";
import { memberTarget } from "./placement";

/**
 * Member documents (increment 5a; 02 §7, questions 10 and 16). The bytes are
 * in the private R2 bucket; PostgreSQL holds the metadata.
 *
 * Who may do what (04 §2): uploading needs `documents.upload` and the write
 * permission of the document's class; seeing, downloading or opening needs
 * the read permission of its class (identity documents R, medical H; every
 * access is audited); reviewing needs `documents.verify` and the read
 * permission, and is never done by the uploader; withdrawing a document
 * uploaded by mistake needs what uploading needs, and only before it is
 * verified; purging needs `documents.purge` and the read permission, and only
 * for medical documents 2 years after the membership ended. The database
 * enforces the same rules again (migration 20261209180000).
 *
 * Increment 5b: a document may be uploaded for a file field of the
 * configuration in force (every identity bundle belongs to the identity
 * PDF); it is then at least as sensitive as the field, the field's access
 * rules apply to it as well (they only narrow), and uploading or
 * withdrawing it is an edit of the field's section. The link to the field
 * never changes, and a newer scan keeps it (database, 20261209210100).
 */

const RANK: Record<Sensitivity, number> = { GENERAL: 0, PERSONAL: 1, RESTRICTED: 2, HEALTH: 3 };
const highest = (...classes: Sensitivity[]) => classes.reduce((a, b) => (RANK[b] > RANK[a] ? b : a));

const UPLOAD_LINK_SECONDS = 300;

// ------------------------------------------------------------------ inputs

const categorySchema = z.enum(DOCUMENT_CATEGORIES);
const classSchema = z.enum(DOCUMENT_CLASSES);
const optionalDate = z.union([z.literal(""), dateSchema]).nullable().optional();
const reasonSchema = z.string().trim().min(1).max(500);

const startSchema = z.object({
  memberId: idSchema,
  category: categorySchema,
  sensitivity: classSchema.optional(),
  title: textSchema(200).default(""),
  issuedOn: optionalDate,
  expiresOn: optionalDate,
  replacesId: idSchema.nullable().optional(),
  /** The file field it is for (its key), when uploaded for one. */
  fieldKey: z.string().trim().max(80).nullable().optional(),
  fileName: z.string().max(1000),
  mimeType: z.string().max(100),
  sizeBytes: z.number().int(),
});

const refSchema = z.object({ memberId: idSchema, documentId: idSchema });

// ------------------------------------------------------------------ helpers

const dateOrNull = (d: Date | "" | null | undefined) => (d instanceof Date ? d : null);

async function memberHead(db: Tx, memberId: string) {
  const head = await db.member.findUnique({
    where: { id: memberId },
    select: { id: true, memberCode: true, fullName: true, membershipStatus: true },
  });
  if (!head) fail("MEMBER_NOT_FOUND");
  return head;
}

async function permits(db: Tx, grants: Grants, memberId: string, ...permissions: Permission[]) {
  for (const p of permissions) if (!(await allowed(db, grants, p, memberTarget(memberId)))) return false;
  return true;
}

async function requireAll(db: Tx, actor: Actor, memberId: string, ...permissions: Permission[]) {
  const grants = await actorGrants(db, actor);
  if (!(await permits(db, grants, memberId, ...permissions))) fail("FORBIDDEN");
  return grants;
}

type DocRow = Awaited<ReturnType<typeof loadDocument>>;

async function loadDocument(db: Tx, memberId: string, documentId: string) {
  const doc = await db.memberDocument.findFirst({ where: { id: documentId, memberId } });
  if (!doc) fail("DOCUMENT_NOT_FOUND");
  return doc;
}

/** A document that is neither withdrawn, purged, nor replaced by a live newer scan. */
async function isCurrent(db: Tx, doc: NonNullable<DocRow>) {
  if (doc.withdrawnAt || doc.purgedAt) return false;
  const newer = await db.memberDocument.count({ where: { replacesId: doc.id, withdrawnAt: null } });
  return newer === 0;
}

/**
 * The field rules that also govern a document linked to a field of the
 * configuration in force (03 §7: rules only narrow): seeing it needs the
 * field's view access, changing it (uploading, replacing, withdrawing) its
 * edit access. A document of no field, or of a field in no published
 * version yet, follows its class alone.
 */
export async function documentFieldGate(db: Tx, grants: Grants, memberId: string, given?: ProfileConfig) {
  const config = given ?? (await loadConfig(db, "published"));
  const target = await resolveTarget(db, memberTarget(memberId));
  const byId = new Map(config.fields.map((f) => [f.id, f]));
  const live = new Set(liveFields(config).map((f) => f.id));
  const allows = (fieldId: string | null, access: "VIEW" | "EDIT") => {
    const field = fieldId ? byId.get(fieldId) : undefined;
    return !field || (!!target && fieldAccess(grants, target, field, access));
  };
  return {
    config,
    /** The field in the configuration in force (null: no field, or in no published version). */
    field: (fieldId: string | null) => (fieldId ? (byId.get(fieldId) ?? null) : null),
    inForce: (fieldId: string) => live.has(fieldId),
    view: (fieldId: string | null) => allows(fieldId, "VIEW"),
    edit: (fieldId: string | null) => allows(fieldId, "EDIT"),
  };
}

/** The field's key and section, for the audit entry (the section's last editor follows from it). */
async function fieldOf(db: Tx, fieldId: string | null) {
  if (!fieldId) return { field: undefined, section: undefined };
  const f = await db.fieldDefinition.findUnique({ where: { id: fieldId }, select: { key: true, section: { select: { key: true } } } });
  return { field: f?.key, section: f?.section.key };
}

/** The latest end of the membership, when the member's membership is ENDED. */
async function membershipEndedOn(db: Tx, memberId: string, status: string): Promise<Date | null> {
  if (status !== "ENDED") return null;
  const last = await db.membershipStatusChange.findFirst({
    where: { memberId, toStatus: "ENDED" },
    orderBy: [{ effectiveOn: "desc" }],
    select: { effectiveOn: true },
  });
  return last?.effectiveOn ?? null;
}

/** Whether the retention period of medical documents is over (the database checks it again on the UTC date). */
export function retentionOver(endedOn: Date | null, today: Date = new Date()): boolean {
  if (!endedOn) return false;
  const limit = new Date(Date.UTC(today.getUTCFullYear() - HEALTH_RETENTION_YEARS, today.getUTCMonth(), today.getUTCDate()));
  return endedOn.getTime() <= limit.getTime();
}

// ------------------------------------------------------------------ upload

/**
 * Step 1 of an upload: checks who may upload what, records the authorized
 * upload, and returns a 5-minute URL the browser PUTs the file to (its type
 * and length are signed, so R2 refuses anything else).
 */
export async function startDocumentUpload(actor: Actor, input: unknown) {
  const data = parseInput(startSchema, input);
  if (data.sensitivity && !classesOf(data.category).includes(data.sensitivity)) fail("DOCUMENT_CLASS_BELOW_FLOOR");
  if (!isDocumentMimeType(data.mimeType)) fail("FILE_TYPE_NOT_ALLOWED");
  if (data.sizeBytes < 1) fail("FILE_EMPTY");
  if (data.sizeBytes > MAX_DOCUMENT_BYTES) fail("FILE_TOO_LARGE");
  const issuedOn = dateOrNull(data.issuedOn);
  const expiresOn = dateOrNull(data.expiresOn);
  if (issuedOn && expiresOn && expiresOn < issuedOn) fail("END_BEFORE_START");

  const upload = await inTransaction(async (tx) => {
    await memberHead(tx, data.memberId);
    // Who can't write the class asked for (or the category's least) at all is refused first, as in 5a.
    const grants = await requireAll(tx, actor, data.memberId, "documents.upload", CLASS_WRITE[data.sensitivity ?? CATEGORY_FLOOR[data.category]]);
    const gate = await documentFieldGate(tx, grants, data.memberId);
    const prev = data.replacesId ? await loadDocument(tx, data.memberId, data.replacesId) : null;
    if (prev && (!(await permits(tx, grants, data.memberId, CLASS_READ[prev.sensitivity])) || !gate.view(prev.fieldId))) fail("DOCUMENT_NOT_FOUND");
    if (prev && prev.category !== data.category) fail("DOCUMENT_REPLACE_INVALID");

    // Its file field: the one chosen, the replaced document's, or the identity PDF for an identity bundle.
    const where = data.fieldKey
      ? { key: data.fieldKey }
      : prev?.fieldId
        ? { id: prev.fieldId }
        : data.category === "IDENTITY_BUNDLE"
          ? { key: IDENTITY_FIELD_KEY }
          : null;
    const definition = where
      ? await tx.fieldDefinition.findUnique({ where, select: { id: true, dataType: true, documentCategory: true, sensitivityFloor: true } })
      : null;
    if (where && (!definition || definition.dataType !== "FILE")) fail("FILE_FIELD_NOT_FOUND");
    if (data.fieldKey && !gate.inForce(definition!.id)) fail("FILE_FIELD_NOT_FOUND");
    if (definition && definition.documentCategory !== data.category) fail("DOCUMENT_FIELD_MISMATCH");
    const field = definition ? gate.field(definition.id) : null;

    // At least the category's class, the field's floor and its sensitivity in force.
    const least = highest(CATEGORY_FLOOR[data.category], ...(definition ? [definition.sensitivityFloor] : []), ...(field ? [field.sensitivity] : []));
    const sensitivity = data.sensitivity ?? (least as DocumentClass);
    if (RANK[sensitivity] < RANK[least]) fail(definition ? "DOCUMENT_FIELD_MISMATCH" : "DOCUMENT_CLASS_BELOW_FLOOR");
    if (!(await permits(tx, grants, data.memberId, CLASS_WRITE[sensitivity])) || !gate.edit(definition?.id ?? null)) fail("FORBIDDEN");
    if (prev) {
      if (
        prev.category !== data.category ||
        prev.fieldId !== (definition?.id ?? null) ||
        RANK[sensitivity] < RANK[prev.sensitivity] ||
        !(await isCurrent(tx, prev))
      ) {
        fail("DOCUMENT_REPLACE_INVALID");
      }
    }
    return tx.documentUpload.create({
      data: {
        memberId: data.memberId,
        incomingKey: `incoming/${randomUUID()}`,
        category: data.category,
        sensitivity,
        title: data.title,
        issuedOn,
        expiresOn,
        replacesId: data.replacesId ?? null,
        fieldId: definition?.id ?? null,
        originalName: safeDocumentName(data.fileName),
        mimeType: data.mimeType,
        sizeBytes: data.sizeBytes,
        createdById: actor.userId,
        expiresAt: new Date(), // set by the database: 30 minutes after its own clock
      },
      select: { id: true, incomingKey: true, mimeType: true, sizeBytes: true },
    });
  });
  const link = await documentStore().presignUpload(upload.incomingKey, { contentType: upload.mimeType, contentLength: upload.sizeBytes });
  return { uploadId: upload.id, url: link.url, headers: link.headers, expiresInSeconds: UPLOAD_LINK_SECONDS };
}

/**
 * Step 2: the browser has sent the file. Reads it back, checks its size and
 * real type, stores it under the member's own key, and records the document
 * (and the audit entry) once. The temporary object is always removed.
 */
export async function finishDocumentUpload(actor: Actor, input: unknown) {
  const { memberId, uploadId } = parseInput(z.object({ memberId: idSchema, uploadId: idSchema }), input);
  const upload = await read(async (db) => {
    const u = await db.documentUpload.findFirst({ where: { id: uploadId, memberId } });
    // Only the person who started the upload may finish it.
    if (!u || u.createdById !== actor.userId) fail("UPLOAD_NOT_FOUND");
    if (u.documentId) fail("UPLOAD_USED");
    if (u.expiresAt.getTime() < Date.now()) fail("UPLOAD_EXPIRED");
    const grants = await requireAll(db, actor, memberId, "documents.upload", CLASS_WRITE[u.sensitivity]);
    if (u.fieldId && !(await documentFieldGate(db, grants, memberId)).edit(u.fieldId)) fail("FORBIDDEN");
    return u;
  });
  const store = documentStore();
  const discardIncoming = () => store.remove(upload.incomingKey).catch(() => {});

  let bytes: Uint8Array | null;
  try {
    bytes = await store.read(upload.incomingKey, upload.sizeBytes);
  } catch (err) {
    if (err instanceof ObjectTooLargeError) {
      await discardIncoming();
      fail("UPLOAD_SIZE_MISMATCH");
    }
    throw err;
  }
  if (!bytes) fail("UPLOAD_MISSING");
  if (bytes.byteLength !== upload.sizeBytes) {
    await discardIncoming();
    fail("UPLOAD_SIZE_MISMATCH");
  }
  const realType = sniffDocumentType(bytes);
  if (!realType || realType !== upload.mimeType) {
    await discardIncoming();
    fail(realType ? "FILE_CONTENT_MISMATCH" : "FILE_TYPE_NOT_ALLOWED");
  }
  const sha256 = sha256Hex(bytes);
  const storageKey = `members/${memberId}/${randomUUID()}.${DOCUMENT_TYPES[realType]}`;

  const duplicate = await read((db) =>
    db.memberDocument.findFirst({ where: { memberId, sha256, purgedAt: null }, select: { id: true } }),
  );
  if (duplicate) {
    await discardIncoming();
    fail("DOCUMENT_DUPLICATE");
  }

  await store.write(storageKey, bytes, realType);
  try {
    const doc = await inTransaction(async (tx) => {
      const grants = await requireAll(tx, actor, memberId, "documents.upload", CLASS_WRITE[upload.sensitivity]);
      if (upload.fieldId && !(await documentFieldGate(tx, grants, memberId)).edit(upload.fieldId)) fail("FORBIDDEN");
      const created = await tx.memberDocument.create({
        data: {
          memberId,
          category: upload.category,
          sensitivity: upload.sensitivity,
          title: upload.title,
          storageKey,
          originalName: upload.originalName,
          mimeType: realType,
          sizeBytes: upload.sizeBytes,
          sha256,
          issuedOn: upload.issuedOn,
          expiresOn: upload.expiresOn,
          uploadedById: actor.userId,
          replacesId: upload.replacesId,
          fieldId: upload.fieldId,
        },
        select: { id: true, category: true, sensitivity: true, replacesId: true, fieldId: true },
      });
      const used = await tx.documentUpload.updateMany({ where: { id: upload.id, documentId: null }, data: { documentId: created.id } });
      if (used.count !== 1) fail("UPLOAD_USED");
      // For a file field: an edit of its section (its last editor; a verified section reopens).
      await auditTx(tx, actor, "member.document.upload", { resource: "member", id: memberId }, {
        document: created.id,
        category: created.category,
        sensitivity: created.sensitivity,
        replaces: created.replacesId ?? undefined,
        sizeBytes: upload.sizeBytes,
        ...(await fieldOf(tx, created.fieldId)),
      });
      return created;
    });
    await discardIncoming();
    return { documentId: doc.id };
  } catch (err) {
    // The row was not recorded: the stored copy must not stay behind.
    await store.remove(storageKey).catch(() => {});
    throw err;
  }
}

// ------------------------------------------------------------------ reading

/**
 * A 60-second link to one document, after checking the reader may see its
 * class; the access is recorded in the audit log first (02 §7).
 */
export async function openDocument(actor: Actor, input: unknown) {
  const { memberId, documentId, inline } = parseInput(refSchema.extend({ inline: z.boolean().default(false) }), input);
  const doc = await inTransaction(async (tx) => {
    await memberHead(tx, memberId);
    const grants = await authorize(tx, actor, "members.read", memberTarget(memberId));
    const d = await loadDocument(tx, memberId, documentId);
    // A reader without the class's permission (or the field's) learns nothing, not even that it exists.
    if (!(await permits(tx, grants, memberId, CLASS_READ[d.sensitivity]))) fail("DOCUMENT_NOT_FOUND");
    if (d.fieldId && !(await documentFieldGate(tx, grants, memberId)).view(d.fieldId)) fail("DOCUMENT_NOT_FOUND");
    if (d.purgedAt) fail("DOCUMENT_PURGED");
    await auditTx(tx, actor, "member.document.access", { resource: "member", id: memberId }, {
      document: d.id,
      category: d.category,
      sensitivity: d.sensitivity,
      inline,
    });
    return d;
  });
  const mimeType = doc.mimeType as DocumentMimeType;
  return documentStore().presignDownload(doc.storageKey, {
    fileName: downloadName(doc.originalName, mimeType),
    contentType: mimeType,
    inline,
  });
}

/**
 * A member's documents the reader may see (by class), newest first, with
 * what the reader may do with each. Opening the list when it shows medical
 * documents is a health read, recorded like the health page.
 */
export async function getMemberDocumentsScreen(actor: Actor, memberId: string) {
  const id = parseInput(idSchema, memberId);
  return inTransaction(async (tx) => {
    const head = await memberHead(tx, id);
    const grants = await authorize(tx, actor, "members.read", memberTarget(id));
    const may = async (p: Permission) => allowed(tx, grants, p, memberTarget(id));
    const [readP, readR, readH, writeP, writeR, writeH, upload, verify] = await Promise.all([
      may("members.personal.read"),
      may("members.restricted.read"),
      may("members.health.read"),
      may("members.personal.write"),
      may("members.restricted.write"),
      may("members.health.write"),
      may("documents.upload"),
      may("documents.verify"),
    ]);
    const reads: Record<DocumentClass, boolean> = { PERSONAL: readP, RESTRICTED: readR, HEALTH: readH };
    const writes: Record<DocumentClass, boolean> = { PERSONAL: writeP, RESTRICTED: writeR, HEALTH: writeH };
    const visible = DOCUMENT_CLASSES.filter((c) => reads[c]);
    if (!visible.length) fail("FORBIDDEN");

    const gate = await documentFieldGate(tx, grants, id);
    const rows = (
      await tx.memberDocument.findMany({
        where: { memberId: id, sensitivity: { in: visible } },
        orderBy: [{ uploadedAt: "desc" }, { id: "desc" }],
        take: 500,
      })
    ).filter((r) => gate.view(r.fieldId));
    if (rows.some((r) => r.sensitivity === "HEALTH")) {
      await auditTx(tx, actor, "member.health.documents.read", { resource: "member", id });
    }
    const liveReplacements = new Set(rows.filter((r) => r.replacesId && !r.withdrawnAt).map((r) => r.replacesId as string));
    const userIds = [...new Set(rows.flatMap((r) => [r.uploadedById, r.reviewedById, r.withdrawnById, r.purgedById].filter((u): u is string => !!u)))];
    const names = new Map((await tx.user.findMany({ where: { id: { in: userIds } }, select: { id: true, displayName: true } })).map((u) => [u.id, u.displayName]));
    const today = isoDay(new Date());

    const documents = rows.map((r) => {
      const state = r.purgedAt
        ? r.withdrawnAt
          ? ("withdrawn" as const)
          : ("purged" as const)
        : liveReplacements.has(r.id)
          ? ("replaced" as const)
          : ("current" as const);
      const canWrite = upload && writes[r.sensitivity as DocumentClass] && gate.edit(r.fieldId);
      const field = gate.field(r.fieldId);
      return {
        id: r.id,
        category: r.category,
        /** The file field it was uploaded for, as the configuration in force names it, and the least class of a newer scan. */
        field: field ? { key: field.key, label: field.labelAr, least: highest(CATEGORY_FLOOR[r.category], field.sensitivity) as DocumentClass } : null,
        sensitivity: r.sensitivity as DocumentClass,
        title: r.title,
        originalName: r.originalName,
        mimeType: r.mimeType,
        sizeBytes: r.sizeBytes,
        issuedOn: r.issuedOn ? isoDay(r.issuedOn) : null,
        expiresOn: r.expiresOn ? isoDay(r.expiresOn) : null,
        expired: !!r.expiresOn && isoDay(r.expiresOn) < today,
        reviewStatus: r.reviewStatus,
        reviewNote: r.reviewNote,
        reviewedBy: r.reviewedById ? (names.get(r.reviewedById) ?? "—") : null,
        reviewedAt: r.reviewedAt,
        uploadedBy: names.get(r.uploadedById) ?? "—",
        uploadedAt: r.uploadedAt,
        replacesId: r.replacesId,
        state,
        withdrawReason: r.withdrawReason,
        withdrawnBy: r.withdrawnById ? (names.get(r.withdrawnById) ?? "—") : null,
        withdrawnAt: r.withdrawnAt,
        purgedAt: r.withdrawnAt ? null : r.purgedAt,
        can: {
          open: !r.purgedAt,
          review: verify && !r.purgedAt && r.reviewStatus === "PENDING" && r.uploadedById !== actor.userId,
          reviewBlocked: verify && !r.purgedAt && r.reviewStatus === "PENDING" && r.uploadedById === actor.userId ? ("FOUR_EYES" as const) : null,
          replace: canWrite && state === "current",
          withdraw: canWrite && !r.purgedAt && r.reviewStatus !== "VERIFIED",
        },
      };
    });

    const uploadClasses = upload ? DOCUMENT_CLASSES.filter((c) => writes[c]) : [];
    const inForce = liveFields(gate.config).filter((f) => f.dataType === "FILE" && f.documentCategory);
    // The file fields of the configuration in force the reader may upload to, with the least class of their documents.
    const uploadFields = inForce
      .map((f) => {
        const category = f.documentCategory!;
        const least = highest(CATEGORY_FLOOR[category], f.sensitivity) as DocumentClass;
        const sections = gate.config.sections;
        return { key: f.key, label: f.labelAr, section: sections.find((s) => s.key === f.sectionKey)?.labelAr ?? "", category, least, fieldId: f.id };
      })
      .filter((f) => gate.edit(f.fieldId) && classesOf(f.category).some((c) => RANK[c] >= RANK[f.least] && uploadClasses.includes(c)))
      .map(({ fieldId: _id, ...f }) => f);
    // Identity bundles are the identity PDF's: once that field is in force, they are uploaded through it.
    const identityInForce = inForce.some((f) => f.key === IDENTITY_FIELD_KEY);
    const uploadCategories = DOCUMENT_CATEGORIES.filter(
      (cat) => !(identityInForce && cat === "IDENTITY_BUNDLE") && classesOf(cat).some((c) => uploadClasses.includes(c)),
    );
    return {
      member: head,
      documents,
      can: {
        upload: uploadCategories.length > 0 || uploadFields.length > 0,
        uploadCategories,
        uploadFields,
        uploadClasses,
        viewProfile: readP || readR,
        viewHealth: readH,
      },
      limits: { maxBytes: MAX_DOCUMENT_BYTES, types: Object.keys(DOCUMENT_TYPES) as DocumentMimeType[] },
    };
  });
}

// ------------------------------------------------------------------ review, withdrawal, purge

const reviewSchema = refSchema.extend({
  decision: z.enum(["VERIFIED", "REJECTED"]),
  note: z.string().trim().max(1000).default(""),
});

/** Verifies a document, or rejects it with a reason. Once, by someone other than its uploader. */
export async function reviewDocument(actor: Actor, input: unknown) {
  const data = parseInput(reviewSchema, input);
  if (data.decision === "REJECTED" && !data.note) fail("REJECTION_REASON_REQUIRED");
  return inTransaction(async (tx) => {
    await memberHead(tx, data.memberId);
    const grants = await authorize(tx, actor, "documents.verify", memberTarget(data.memberId));
    const doc = await loadDocument(tx, data.memberId, data.documentId);
    if (!(await permits(tx, grants, data.memberId, CLASS_READ[doc.sensitivity]))) fail("DOCUMENT_NOT_FOUND");
    if (doc.fieldId && !(await documentFieldGate(tx, grants, data.memberId)).view(doc.fieldId)) fail("DOCUMENT_NOT_FOUND");
    if (doc.purgedAt) fail("DOCUMENT_PURGED");
    if (doc.reviewStatus !== "PENDING") fail("DOCUMENT_REVIEWED");
    if (doc.uploadedById === actor.userId) fail("DOCUMENT_FOUR_EYES");
    const updated = await tx.memberDocument.updateMany({
      where: { id: doc.id, reviewStatus: "PENDING", purgedAt: null },
      data: { reviewStatus: data.decision, reviewedById: actor.userId, reviewedAt: new Date(), reviewNote: data.note },
    });
    if (updated.count !== 1) fail("DOCUMENT_REVIEWED");
    // The note may describe the document's content (a medical one): the audit keeps the decision only.
    await auditTx(tx, actor, "member.document.review", { resource: "member", id: data.memberId }, {
      document: doc.id,
      decision: data.decision,
      sensitivity: doc.sensitivity,
    });
  });
}

/**
 * Withdraws a document uploaded by mistake (wrong member, wrong file), before
 * it is verified: the file is deleted from storage, the row stays with who,
 * when and why. The file is deleted inside the transaction, so a failure to
 * delete keeps everything as it was.
 */
export async function withdrawDocument(actor: Actor, input: unknown) {
  const data = parseInput(refSchema.extend({ reason: reasonSchema }), input);
  return inTransaction(async (tx) => {
    await memberHead(tx, data.memberId);
    const doc = await loadDocument(tx, data.memberId, data.documentId);
    const grants = await actorGrants(tx, actor);
    const gate = doc.fieldId ? await documentFieldGate(tx, grants, data.memberId) : null;
    if (!(await permits(tx, grants, data.memberId, CLASS_READ[doc.sensitivity])) || (gate && !gate.view(doc.fieldId))) fail("DOCUMENT_NOT_FOUND");
    if (!(await permits(tx, grants, data.memberId, "documents.upload", CLASS_WRITE[doc.sensitivity])) || (gate && !gate.edit(doc.fieldId))) fail("FORBIDDEN");
    if (doc.purgedAt) fail("DOCUMENT_PURGED");
    if (doc.reviewStatus === "VERIFIED") fail("DOCUMENT_VERIFIED_KEPT");
    const now = new Date();
    await tx.memberDocument.update({
      where: { id: doc.id },
      data: {
        withdrawnAt: now,
        withdrawnById: actor.userId,
        withdrawReason: data.reason,
        purgedAt: now,
        purgedById: actor.userId,
        purgeReason: data.reason,
      },
    });
    await auditTx(tx, actor, "member.document.withdraw", { resource: "member", id: data.memberId }, {
      document: doc.id,
      category: doc.category,
      sensitivity: doc.sensitivity,
      ...(await fieldOf(tx, doc.fieldId)),
    });
    await documentStore().remove(doc.storageKey);
  });
}

/**
 * Purges a medical document whose retention period is over (question 10):
 * the file is deleted, the row stays marked purged, the audit entry names no
 * content.
 */
export async function purgeDocument(actor: Actor, input: unknown) {
  const data = parseInput(refSchema.extend({ reason: reasonSchema }), input);
  return inTransaction(async (tx) => {
    const head = await memberHead(tx, data.memberId);
    const grants = await authorize(tx, actor, "documents.purge", memberTarget(data.memberId));
    const doc = await loadDocument(tx, data.memberId, data.documentId);
    if (!(await permits(tx, grants, data.memberId, CLASS_READ[doc.sensitivity]))) fail("DOCUMENT_NOT_FOUND");
    if (doc.fieldId && !(await documentFieldGate(tx, grants, data.memberId)).view(doc.fieldId)) fail("DOCUMENT_NOT_FOUND");
    if (doc.purgedAt) fail("DOCUMENT_PURGED");
    const endedOn = await membershipEndedOn(tx, head.id, head.membershipStatus);
    if (doc.sensitivity !== "HEALTH" || !retentionOver(endedOn)) fail("DOCUMENT_RETAINED");
    await tx.memberDocument.update({
      where: { id: doc.id },
      data: { purgedAt: new Date(), purgedById: actor.userId, purgeReason: data.reason },
    });
    await auditTx(tx, actor, "member.document.purge", { resource: "member", id: data.memberId }, {
      document: doc.id,
      category: doc.category,
      sensitivity: doc.sensitivity,
    });
    await documentStore().remove(doc.storageKey);
  });
}

/**
 * Medical documents whose retention period is over, among the members the
 * reader may purge and read health data of. Shows no title or file name;
 * listing them is still recorded as a health read when there are any.
 */
export async function getDocumentRetentionScreen(actor: Actor) {
  return inTransaction(async (tx) => {
    const grants = await actorGrants(tx, actor);
    // Anyone holding the purge permission somewhere opens the page; each row is checked on its member.
    if (!grants.grants.some((g) => roleGrants(g, "documents.purge"))) fail("FORBIDDEN");
    const candidates = await tx.memberDocument.findMany({
      where: { sensitivity: "HEALTH", purgedAt: null, member: { membershipStatus: "ENDED" } },
      select: {
        id: true,
        category: true,
        uploadedAt: true,
        member: { select: { id: true, fullName: true, memberCode: true, membershipStatus: true } },
      },
      orderBy: [{ uploadedAt: "asc" }],
      take: 500,
    });
    const rows = [];
    for (const c of candidates) {
      const target = await resolveTarget(tx, memberTarget(c.member.id));
      if (!target || !evaluate(grants, "documents.purge", target) || !evaluate(grants, "members.health.read", target)) continue;
      const endedOn = await membershipEndedOn(tx, c.member.id, c.member.membershipStatus);
      if (!retentionOver(endedOn)) continue;
      rows.push({
        documentId: c.id,
        category: c.category,
        uploadedAt: c.uploadedAt,
        member: { id: c.member.id, fullName: c.member.fullName, memberCode: c.member.memberCode },
        endedOn: endedOn ? isoDay(endedOn) : null,
      });
    }
    if (rows.length) await auditTx(tx, actor, "documents.retention.read", { resource: "documents", id: "retention" }, { count: rows.length });
    return {
      rows,
      retentionYears: HEALTH_RETENTION_YEARS,
      canReadHealth: grants.grants.some((g) => roleGrants(g, "members.health.read")),
    };
  });
}

export { RegistryError };
