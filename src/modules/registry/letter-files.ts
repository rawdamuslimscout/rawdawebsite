import { randomUUID } from "node:crypto";
import { z } from "zod";
import { actorGrants, type Actor } from "./access";
import { auditTx, idSchema, inTransaction, parseInput, read, requiredTextSchema } from "./common";
import { downloadName, isDocumentMimeType, MAX_DOCUMENT_BYTES, safeDocumentName, type DocumentMimeType } from "./document-files";
import { documentStore } from "./document-store";
import { fail, RegistryError } from "./errors";
import { MAX_LETTER_FILES } from "./letter-rules";
import { keepsLetters, letterToChange, readsLetters } from "./letters";
import { takeUploadedFile } from "./upload-intake";

/**
 * The letters' files (increment 12b1; 12-offices.md §5): in the private
 * bucket, sent and opened as member documents are (D71–D72). Adding and
 * withdrawing belong to whoever keeps the letter's register. Opening belongs
 * to its readers and, for a letter sent to another level of the troop, to
 * that level's: before it is recorded there, so that they see what they
 * record, and after. Every opening is logged first.
 */

const startInput = z.object({
  letterId: idSchema,
  fileName: z.string().max(1000),
  mimeType: z.string().trim().max(100),
  sizeBytes: z.number().int().min(0).max(1_000_000_000),
});

/** Allows one upload: a 5-minute address for exactly this type and size. */
export async function startLetterFile(actor: Actor, input: z.input<typeof startInput>) {
  const data = parseInput(startInput, input);
  if (!isDocumentMimeType(data.mimeType)) fail("FILE_TYPE_NOT_ALLOWED");
  if (data.sizeBytes < 1) fail("FILE_EMPTY");
  if (data.sizeBytes > MAX_DOCUMENT_BYTES) fail("FILE_TOO_LARGE");
  const upload = await inTransaction(async (tx) => {
    const letter = await letterToChange(tx, actor, data.letterId);
    if (letter.toLevel && (await tx.letter.count({ where: { sourceId: letter.id, cancelledAt: null } }))) fail("LETTER_RECEIVED");
    if ((await tx.registerFile.count({ where: { letterId: letter.id, withdrawnAt: null } })) >= MAX_LETTER_FILES) fail("LETTER_FILES_FULL");
    return tx.registerUpload.create({
      data: {
        letterId: letter.id,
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

const finishInput = z.object({ letterId: idSchema, uploadId: idSchema });

/** Checks the bytes that arrived and records the file. */
export async function finishLetterFile(actor: Actor, input: z.input<typeof finishInput>) {
  const { letterId, uploadId } = parseInput(finishInput, input);
  const upload = await read(async (db) => {
    const u = await db.registerUpload.findFirst({ where: { id: uploadId, letterId } });
    // Only the person who started the upload may finish it.
    if (!u || u.createdById !== actor.userId) fail("UPLOAD_NOT_FOUND");
    if (u.fileId) fail("UPLOAD_USED");
    if (u.expiresAt.getTime() < Date.now()) fail("UPLOAD_EXPIRED");
    await letterToChange(db, actor, letterId);
    return u;
  });
  const file = await takeUploadedFile(upload);
  if (await read((db) => db.registerFile.count({ where: { letterId, sha256: file.sha256, withdrawnAt: null } }))) {
    await file.discard();
    fail("LETTER_FILE_DUPLICATE");
  }
  const store = documentStore();
  const storageKey = `letters/${letterId}/${randomUUID()}.${file.extension}`;
  await store.write(storageKey, file.bytes, file.type);
  try {
    const created = await inTransaction(async (tx) => {
      await letterToChange(tx, actor, letterId);
      const row = await tx.registerFile.create({
        data: {
          letterId,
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
      await auditTx(tx, actor, "letter.file.upload", { resource: "letter", id: letterId }, { file: row.id, sizeBytes: upload.sizeBytes });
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

const withdrawInput = z.object({ fileId: idSchema, reason: requiredTextSchema(500) });

/**
 * Withdraws a file added by mistake: it stays in the record with the reason,
 * opened only by whoever keeps the register. Not from a letter another level
 * has recorded: the sender cancels that letter first, which they see.
 */
export async function withdrawLetterFile(actor: Actor, input: z.input<typeof withdrawInput>) {
  const { fileId, reason } = parseInput(withdrawInput, input);
  return inTransaction(async (tx) => {
    const file = await tx.registerFile.findUnique({ where: { id: fileId }, select: { letterId: true, withdrawnAt: true } });
    if (!file) fail("LETTER_FILE_NOT_FOUND");
    await letterToChange(tx, actor, file.letterId, { evenCancelled: true }).catch((err) => {
      // Someone who can't read the letter learns nothing about its files.
      if (err instanceof RegistryError && err.code === "LETTER_NOT_FOUND") fail("LETTER_FILE_NOT_FOUND");
      throw err;
    });
    if (file.withdrawnAt) fail("LETTER_FILE_NOT_FOUND");
    await tx.registerFile.update({ where: { id: fileId }, data: { withdrawnAt: new Date(), withdrawnById: actor.userId, withdrawReason: reason } });
    await auditTx(tx, actor, "letter.file.withdraw", { resource: "letter", id: file.letterId }, { file: fileId });
    return { changed: true };
  });
}

const openInput = z.object({ fileId: idSchema, inline: z.boolean().default(false) });

/** A 60-second link to one file, after the check, with the opening in the audit log first. */
export async function openLetterFile(actor: Actor, input: z.input<typeof openInput>) {
  const { fileId, inline } = parseInput(openInput, input);
  const file = await inTransaction(async (tx) => {
    const grants = await actorGrants(tx, actor);
    const f = await tx.registerFile.findUnique({
      where: { id: fileId },
      include: {
        letter: {
          select: {
            level: true,
            unitId: true,
            groupId: true,
            toLevel: true,
            toUnitId: true,
            toGroupId: true,
            cancelledAt: true,
            _count: { select: { receivedAs: true } },
          },
        },
      },
    });
    if (!f) fail("LETTER_FILE_NOT_FOUND");
    const l = f.letter;
    // Sent to their level: while it waits there, and once it was recorded there. One cancelled before that never reached them.
    const reached =
      l.toLevel !== null &&
      readsLetters(grants, { level: l.toLevel, unitId: l.toUnitId, groupId: l.toGroupId }) &&
      (l.cancelledAt === null || l._count.receivedAs > 0);
    if (f.withdrawnAt ? !keepsLetters(grants, l) : !readsLetters(grants, l) && !reached) fail("LETTER_FILE_NOT_FOUND");
    await auditTx(tx, actor, "letter.file.open", { resource: "letter", id: f.letterId }, { file: f.id, inline });
    return f;
  });
  const mimeType = file.mimeType as DocumentMimeType;
  return documentStore().presignDownload(file.storageKey, { fileName: downloadName(file.originalName, mimeType), contentType: mimeType, inline });
}
