import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Actor } from "./access";
import { auditTx, idSchema, inTransaction, parseInput, read, type Tx } from "./common";
import { downloadName, isDocumentMimeType, MAX_DOCUMENT_BYTES, safeDocumentName, type DocumentMimeType } from "./document-files";
import { documentStore } from "./document-store";
import { fail } from "./errors";
import { MAX_REGISTER_FILES } from "./register-rules";
import { takeUploadedFile } from "./upload-intake";

/**
 * The files of the offices' registers (12-offices.md §5): in the private
 * bucket, sent and opened as member documents are (D71–D72). Whose entry the
 * file is for, and who may add to it, are the register's own: letters
 * (letter-files.ts), minutes (meeting-files.ts) and a cash book's invoices
 * (fund-files.ts).
 */

/** The entry the file belongs to. Its files are stored under its own folder. */
export type FileOwner = { letterId: string } | { meetingId: string } | { fundEntryId: string };

const describe = (owner: FileOwner) =>
  "letterId" in owner
    ? ({ resource: "letter", id: owner.letterId, folder: "letters" } as const)
    : "meetingId" in owner
      ? ({ resource: "meeting", id: owner.meetingId, folder: "meetings" } as const)
      : ({ resource: "fund-entry", id: owner.fundEntryId, folder: "funds" } as const);

export const fileInput = z.object({
  fileName: z.string().max(1000),
  mimeType: z.string().trim().max(100),
  sizeBytes: z.number().int().min(0).max(1_000_000_000),
});

/** Allows one upload: a 5-minute address for exactly this type and size. `mayAdd` refuses whoever may not. */
export async function startRegisterFile(actor: Actor, owner: FileOwner, input: z.input<typeof fileInput>, mayAdd: (tx: Tx) => Promise<unknown>) {
  const data = parseInput(fileInput, input);
  if (!isDocumentMimeType(data.mimeType)) fail("FILE_TYPE_NOT_ALLOWED");
  if (data.sizeBytes < 1) fail("FILE_EMPTY");
  if (data.sizeBytes > MAX_DOCUMENT_BYTES) fail("FILE_TOO_LARGE");
  const upload = await inTransaction(async (tx) => {
    await mayAdd(tx);
    if ((await tx.registerFile.count({ where: { ...owner, withdrawnAt: null } })) >= MAX_REGISTER_FILES) fail("REGISTER_FILES_FULL");
    return tx.registerUpload.create({
      data: {
        ...owner,
        incomingKey: `incoming/${randomUUID()}`,
        originalName: safeDocumentName(data.fileName),
        mimeType: data.mimeType,
        sizeBytes: data.sizeBytes,
        createdById: actor.userId,
        expiresAt: new Date(), // the database sets it: 30 minutes from its own clock
      },
      select: { id: true, incomingKey: true, mimeType: true, sizeBytes: true },
    });
  });
  const signed = await documentStore().presignUpload(upload.incomingKey, { contentType: upload.mimeType, contentLength: upload.sizeBytes });
  return { uploadId: upload.id, url: signed.url, headers: signed.headers };
}

/** Checks the bytes that arrived and records the file. */
export async function finishRegisterFile(actor: Actor, owner: FileOwner, uploadId: string, mayAdd: (tx: Tx) => Promise<unknown>) {
  const id = parseInput(idSchema, uploadId);
  const of = describe(owner);
  const upload = await read(async (db) => {
    const u = await db.registerUpload.findFirst({ where: { id, ...owner } });
    // Only the person who started the upload may finish it.
    if (!u || u.createdById !== actor.userId) fail("UPLOAD_NOT_FOUND");
    if (u.fileId) fail("UPLOAD_USED");
    if (u.expiresAt.getTime() < Date.now()) fail("UPLOAD_EXPIRED");
    await mayAdd(db);
    return u;
  });
  const file = await takeUploadedFile(upload);
  if (await read((db) => db.registerFile.count({ where: { ...owner, sha256: file.sha256, withdrawnAt: null } }))) {
    await file.discard();
    fail("REGISTER_FILE_DUPLICATE");
  }
  const store = documentStore();
  const storageKey = `${of.folder}/${of.id}/${randomUUID()}.${file.extension}`;
  await store.write(storageKey, file.bytes, file.type);
  try {
    const created = await inTransaction(async (tx) => {
      await mayAdd(tx);
      const row = await tx.registerFile.create({
        data: {
          ...owner,
          storageKey,
          originalName: upload.originalName,
          mimeType: file.type,
          sizeBytes: upload.sizeBytes,
          sha256: file.sha256,
          uploadedById: actor.userId,
        },
        select: { id: true },
      });
      const used = await tx.registerUpload.updateMany({ where: { id: upload.id, fileId: null }, data: { fileId: row.id } });
      if (used.count !== 1) fail("UPLOAD_USED");
      await auditTx(tx, actor, `${of.resource}.file.upload`, { resource: of.resource, id: of.id }, { file: row.id, sizeBytes: upload.sizeBytes });
      return row;
    });
    await file.discard();
    return { fileId: created.id };
  } catch (err) {
    // The row was not recorded: the stored copy must not stay behind.
    await store.remove(storageKey).catch(() => {});
    throw err;
  }
}

/** Withdraws a file with its reason, once whoever asks was allowed to: it stays in the record. */
export async function withdrawRegisterFile(tx: Tx, actor: Actor, fileId: string, owner: FileOwner, reason: string) {
  const of = describe(owner);
  await tx.registerFile.update({ where: { id: fileId }, data: { withdrawnAt: new Date(), withdrawnById: actor.userId, withdrawReason: reason } });
  await auditTx(tx, actor, `${of.resource}.file.withdraw`, { resource: of.resource, id: of.id }, { file: fileId });
}

export const openInput = z.object({ fileId: idSchema, inline: z.boolean().default(false) });

/** The opening, in the audit log before the link is made. */
export async function logRegisterFileOpened(tx: Tx, actor: Actor, fileId: string, owner: FileOwner, inline: boolean) {
  const of = describe(owner);
  await auditTx(tx, actor, `${of.resource}.file.open`, { resource: of.resource, id: of.id }, { file: fileId, inline });
}

/** A 60-second link to one file. */
export function registerFileLink(file: { storageKey: string; originalName: string; mimeType: string }, inline: boolean) {
  const mimeType = file.mimeType as DocumentMimeType;
  return documentStore().presignDownload(file.storageKey, { fileName: downloadName(file.originalName, mimeType), contentType: mimeType, inline });
}
