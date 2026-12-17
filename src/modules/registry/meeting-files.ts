import { z } from "zod";
import { actorGrants, type Actor } from "./access";
import { idSchema, inTransaction, parseInput, requiredTextSchema, type Tx } from "./common";
import { fail, RegistryError } from "./errors";
import { keepsMeetings, meetingToChange, seesContent } from "./meetings";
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
 * The minutes as a file (increment 12b2, D119): a PDF or pictures of minutes
 * written outside the system, instead of what is written here or beside it;
 * and, once they are closed, the signed copy. The secretary adds and
 * withdraws them while the minutes are open. What was closed stays; a file
 * added after the closing may still be withdrawn. Opened by whoever reads
 * what the minutes say, each opening logged first. (Closed minutes are in the
 * database's APPROVED state, D120: `approvedAt` is when they were closed.)
 */

const mayAdd = (actor: Actor, meetingId: string) => (tx: Tx) => meetingToChange(tx, actor, meetingId, ["DRAFT", "APPROVED"]);

const startInput = fileInput.extend({ meetingId: idSchema });

/** Allows one upload: a 5-minute address for exactly this type and size. */
export async function startMeetingFile(actor: Actor, input: z.input<typeof startInput>) {
  const { meetingId, ...file } = parseInput(startInput, input);
  return startRegisterFile(actor, { meetingId }, file, mayAdd(actor, meetingId));
}

const finishInput = z.object({ meetingId: idSchema, uploadId: idSchema });

/** Checks the bytes that arrived and records the file. */
export async function finishMeetingFile(actor: Actor, input: z.input<typeof finishInput>) {
  const { meetingId, uploadId } = parseInput(finishInput, input);
  return finishRegisterFile(actor, { meetingId }, uploadId, mayAdd(actor, meetingId));
}

const withdrawInput = z.object({ fileId: idSchema, reason: requiredTextSchema(500) });

/** Withdraws a file added by mistake: it stays in the record with the reason, opened only by whoever writes the minutes. */
export async function withdrawMeetingFile(actor: Actor, input: z.input<typeof withdrawInput>) {
  const { fileId, reason } = parseInput(withdrawInput, input);
  return inTransaction(async (tx) => {
    const file = await tx.registerFile.findUnique({ where: { id: fileId }, select: { meetingId: true, uploadedAt: true, withdrawnAt: true } });
    if (!file?.meetingId) fail("REGISTER_FILE_NOT_FOUND");
    const { meeting } = await meetingToChange(tx, actor, file.meetingId, ["DRAFT", "APPROVED"], { evenCancelled: true }).catch((err) => {
      // Someone who can't read the minutes learns nothing about their files.
      if (err instanceof RegistryError && err.code === "MEETING_NOT_FOUND") fail("REGISTER_FILE_NOT_FOUND");
      throw err;
    });
    if (file.withdrawnAt) fail("REGISTER_FILE_NOT_FOUND");
    if (meeting.approvedAt && file.uploadedAt <= meeting.approvedAt) fail("MEETING_APPROVED");
    await withdrawRegisterFile(tx, actor, fileId, { meetingId: file.meetingId }, reason);
    return { changed: true };
  });
}

/** A 60-second link to one file, after the check, with the opening in the audit log first. */
export async function openMeetingFile(actor: Actor, input: z.input<typeof openInput>) {
  const { fileId, inline } = parseInput(openInput, input);
  const file = await inTransaction(async (tx) => {
    const grants = await actorGrants(tx, actor);
    const f = await tx.registerFile.findUnique({
      where: { id: fileId },
      include: { meeting: { select: { id: true, level: true, unitId: true, groupId: true, state: true, cancelledAt: true } } },
    });
    if (!f?.meeting) fail("REGISTER_FILE_NOT_FOUND");
    if (f.withdrawnAt ? !keepsMeetings(grants, f.meeting) : !seesContent(grants, f.meeting)) fail("REGISTER_FILE_NOT_FOUND");
    await logRegisterFileOpened(tx, actor, f.id, { meetingId: f.meeting.id }, inline);
    return f;
  });
  return registerFileLink(file, inline);
}
