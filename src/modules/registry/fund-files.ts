import { z } from "zod";
import { actorGrants, type Actor } from "./access";
import { idSchema, inTransaction, parseInput, requiredTextSchema, type Tx } from "./common";
import { fail, RegistryError } from "./errors";
import { fundEntryToChange, keepsFund, readsFund } from "./funds";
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
 * A cash book's invoices and receipts (increment 12c1; 12-offices.md §5, §7).
 * Its treasurer adds and withdraws them while the entry is not cancelled (a
 * file put there by mistake may still be withdrawn after) and until the troop's
 * treasurer audits it: then they stay as they are, as the entry does
 * (database). Opened by whoever reads the fund, each opening logged first.
 */

const mayAdd = (actor: Actor, fundEntryId: string) => (tx: Tx) => fundEntryToChange(tx, actor, fundEntryId);

const startInput = fileInput.extend({ fundEntryId: idSchema });

/** Allows one upload: a 5-minute address for exactly this type and size. */
export async function startFundFile(actor: Actor, input: z.input<typeof startInput>) {
  const { fundEntryId, ...file } = parseInput(startInput, input);
  return startRegisterFile(actor, { fundEntryId }, file, mayAdd(actor, fundEntryId));
}

const finishInput = z.object({ fundEntryId: idSchema, uploadId: idSchema });

/** Checks the bytes that arrived and records the file. */
export async function finishFundFile(actor: Actor, input: z.input<typeof finishInput>) {
  const { fundEntryId, uploadId } = parseInput(finishInput, input);
  return finishRegisterFile(actor, { fundEntryId }, uploadId, mayAdd(actor, fundEntryId));
}

const withdrawInput = z.object({ fileId: idSchema, reason: requiredTextSchema(500) });

/** Withdraws a file added by mistake: it stays in the record with the reason, opened only by whoever keeps the fund. */
export async function withdrawFundFile(actor: Actor, input: z.input<typeof withdrawInput>) {
  const { fileId, reason } = parseInput(withdrawInput, input);
  return inTransaction(async (tx) => {
    const file = await tx.registerFile.findUnique({ where: { id: fileId }, select: { fundEntryId: true, withdrawnAt: true } });
    if (!file?.fundEntryId) fail("REGISTER_FILE_NOT_FOUND");
    await fundEntryToChange(tx, actor, file.fundEntryId, { evenCancelled: true }).catch((err) => {
      // Someone who can't read the fund learns nothing about its files.
      if (err instanceof RegistryError && err.code === "FUND_ENTRY_NOT_FOUND") fail("REGISTER_FILE_NOT_FOUND");
      throw err;
    });
    if (file.withdrawnAt) fail("REGISTER_FILE_NOT_FOUND");
    await withdrawRegisterFile(tx, actor, fileId, { fundEntryId: file.fundEntryId }, reason);
    return { changed: true };
  });
}

/** A 60-second link to one file, after the check, with the opening in the audit log first. */
export async function openFundFile(actor: Actor, input: z.input<typeof openInput>) {
  const { fileId, inline } = parseInput(openInput, input);
  const file = await inTransaction(async (tx) => {
    const grants = await actorGrants(tx, actor);
    const f = await tx.registerFile.findUnique({
      where: { id: fileId },
      include: { fundEntry: { select: { id: true, level: true, unitId: true, groupId: true } } },
    });
    if (!f?.fundEntry) fail("REGISTER_FILE_NOT_FOUND");
    if (f.withdrawnAt ? !keepsFund(grants, f.fundEntry) : !readsFund(grants, f.fundEntry)) fail("REGISTER_FILE_NOT_FOUND");
    await logRegisterFileOpened(tx, actor, f.id, { fundEntryId: f.fundEntry.id }, inline);
    return f;
  });
  return registerFileLink(file, inline);
}
