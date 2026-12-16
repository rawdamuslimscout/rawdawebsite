import { z } from "zod";
import { actorGrants, type Actor } from "./access";
import { idSchema, inTransaction, parseInput, requiredTextSchema, type Tx } from "./common";
import { fail, RegistryError } from "./errors";
import { keepsLetters, letterToChange, readsLetters } from "./letters";
import {
  fileInput,
  finishRegisterFile,
  logRegisterFileOpened,
  openInput,
  registerFileLink,
  startRegisterFile,
  withdrawRegisterFile,
} from "./register-files";

/**
 * The letters' files (increment 12b1; 12-offices.md §5). Adding and
 * withdrawing belong to whoever keeps the letter's register. Opening belongs
 * to its readers and, for a letter sent to another level of the troop, to
 * that level's: before it is recorded there, so that they see what they
 * record, and after. Every opening is logged first.
 */

const startInput = fileInput.extend({ letterId: idSchema });

/** Allows one upload: a 5-minute address for exactly this type and size. */
export async function startLetterFile(actor: Actor, input: z.input<typeof startInput>) {
  const { letterId, ...file } = parseInput(startInput, input);
  return startRegisterFile(actor, { letterId }, file, async (tx: Tx) => {
    const letter = await letterToChange(tx, actor, letterId);
    if (letter.toLevel && (await tx.letter.count({ where: { sourceId: letter.id, cancelledAt: null } }))) fail("LETTER_RECEIVED");
  });
}

const finishInput = z.object({ letterId: idSchema, uploadId: idSchema });

/** Checks the bytes that arrived and records the file. */
export async function finishLetterFile(actor: Actor, input: z.input<typeof finishInput>) {
  const { letterId, uploadId } = parseInput(finishInput, input);
  return finishRegisterFile(actor, { letterId }, uploadId, (tx) => letterToChange(tx, actor, letterId));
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
    if (!file?.letterId) fail("REGISTER_FILE_NOT_FOUND");
    await letterToChange(tx, actor, file.letterId, { evenCancelled: true }).catch((err) => {
      // Someone who can't read the letter learns nothing about its files.
      if (err instanceof RegistryError && err.code === "LETTER_NOT_FOUND") fail("REGISTER_FILE_NOT_FOUND");
      throw err;
    });
    if (file.withdrawnAt) fail("REGISTER_FILE_NOT_FOUND");
    await withdrawRegisterFile(tx, actor, fileId, { letterId: file.letterId }, reason);
    return { changed: true };
  });
}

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
            id: true,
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
    const l = f?.letter;
    if (!f || !l) fail("REGISTER_FILE_NOT_FOUND");
    // Sent to their level: while it waits there, and once it was recorded there. One cancelled before that never reached them.
    const reached =
      l.toLevel !== null &&
      readsLetters(grants, { level: l.toLevel, unitId: l.toUnitId, groupId: l.toGroupId }) &&
      (l.cancelledAt === null || l._count.receivedAs > 0);
    if (f.withdrawnAt ? !keepsLetters(grants, l) : !readsLetters(grants, l) && !reached) fail("REGISTER_FILE_NOT_FOUND");
    await logRegisterFileOpened(tx, actor, f.id, { letterId: l.id }, inline);
    return f;
  });
  return registerFileLink(file, inline);
}
