"use server";

import {
  cancelLetter,
  createLetter,
  decideLetter,
  finishLetterFile,
  receiveLetter,
  startLetterFile,
  updateLetter,
  withdrawLetterFile,
} from "@/modules/registry";
import { LETTER_DECISIONS } from "@/modules/registry/letter-rules";
import { nullableText, optionalText, optionalNumber, registryAction, text } from "../_registry/action";
import type { ActionResult } from "../_registry/types";

/*
 * The letters' actions (increment 12b1). The bound place and ids only name
 * what the page shows; the services look them up and check that the reader
 * keeps that register. The numbers come from the database.
 */

const decision = (form: FormData) => {
  const value = text(form, "decision");
  return { decision: LETTER_DECISIONS.find((d) => d === value) ?? null, decisionNote: text(form, "decisionNote") };
};

/** Where the numbers start, for a register's first letter; absent otherwise. */
const first = (form: FormData) => {
  const serial = optionalNumber(form, "serial");
  const number = optionalNumber(form, "number");
  return serial === null && number === null ? null : { serial: serial ?? Number.NaN, number: number ?? Number.NaN };
};

const changed = (place: string, letterId?: string) => ({
  revalidate: [...(letterId ? [`/admin/letters/${place}/${letterId}`] : []), `/admin/letters/${place}`, "/admin/letters", "/admin"],
});

/** The new letter's id, and its number for the message. */
type Saved = { id: string; number: string };
const saved = (l: { id: string; number: number; year: number }): Saved => ({ id: l.id, number: `${l.number}/${l.year}` });

export async function createLetterAction(place: string, direction: "OUTGOING" | "INCOMING", form: FormData): Promise<ActionResult<Saved>> {
  return registryAction(async (actor) => {
    const to = nullableText(form, "to");
    return saved(
      await createLetter(actor, {
        place,
        direction,
        date: text(form, "date"),
        subject: text(form, "subject"),
        to,
        party: to ? "" : text(form, "party"),
        senderNumber: text(form, "senderNumber"),
        notes: text(form, "notes"),
        replyToId: nullableText(form, "replyToId"),
        ...(direction === "INCOMING" ? decision(form) : {}),
        first: first(form),
      }),
    );
  }, changed(place));
}

export async function receiveLetterAction(place: string, sourceId: string, form: FormData): Promise<ActionResult<Saved>> {
  return registryAction(
    async (actor) =>
      saved(await receiveLetter(actor, { place, sourceId, date: text(form, "date"), notes: text(form, "notes"), ...decision(form), first: first(form) })),
    changed(place),
  );
}

export async function updateLetterAction(place: string, letterId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    // A field the form does not show stays as it is.
    await updateLetter(actor, {
      letterId,
      date: optionalText(form, "date"),
      subject: optionalText(form, "subject"),
      party: optionalText(form, "party"),
      senderNumber: optionalText(form, "senderNumber"),
      notes: optionalText(form, "notes"),
      replyToId: form.has("replyToId") ? nullableText(form, "replyToId") : undefined,
      first: first(form),
    });
    return undefined;
  }, changed(place, letterId));
}

export async function decideLetterAction(place: string, letterId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await decideLetter(actor, { letterId, ...decision(form) });
    return undefined;
  }, changed(place, letterId));
}

export async function cancelLetterAction(place: string, letterId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await cancelLetter(actor, { letterId, reason: text(form, "reason") });
    return undefined;
  }, changed(place, letterId));
}

export async function startLetterFileAction(
  letterId: string,
  file: { fileName: string; mimeType: string; sizeBytes: number },
): Promise<ActionResult<{ uploadId: string; url: string; headers: Record<string, string> }>> {
  return registryAction(async (actor) =>
    startLetterFile(actor, { letterId, fileName: file.fileName, mimeType: file.mimeType, sizeBytes: file.sizeBytes }),
  );
}

export async function finishLetterFileAction(place: string, letterId: string, uploadId: string): Promise<ActionResult<{ fileId: string }>> {
  return registryAction(async (actor) => finishLetterFile(actor, { letterId, uploadId }), changed(place, letterId));
}

export async function withdrawLetterFileAction(place: string, letterId: string, fileId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await withdrawLetterFile(actor, { fileId, reason: text(form, "reason") });
    return undefined;
  }, changed(place, letterId));
}
