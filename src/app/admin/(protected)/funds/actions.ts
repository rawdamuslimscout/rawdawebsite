"use server";

import { auditFund, cancelFundEntry, createFundEntry, finishFundFile, startFundFile, updateFundEntry, withdrawFundFile } from "@/modules/registry";
import { FUND_CURRENCIES, FUND_DIRECTIONS, FUND_KINDS } from "@/modules/registry/fund-rules";
import { nullableText, optionalNumber, optionalText, registryAction, text } from "../_registry/action";
import type { ActionResult } from "../_registry/types";

/*
 * The funds' actions (increment 12c1). The bound place and ids only name what
 * the page shows; the services look them up and check that the reader keeps
 * that fund, or audits it. The serials and the audit's balances come from the
 * database.
 */

const changed = (place: string, entryId?: string) => ({
  revalidate: [...(entryId ? [`/admin/funds/${place}/${entryId}`] : []), `/admin/funds/${place}`, "/admin/funds", "/admin"],
});

/** One of the listed values, or a value the service refuses. */
const oneOf = <T extends string>(values: readonly T[], value: string): T => values.find((v) => v === value) ?? (value as T);

/** The new entry's id, and its serial for the message. */
type Saved = { id: string; serial: number };

export async function createFundEntryAction(place: string, form: FormData): Promise<ActionResult<Saved>> {
  return registryAction(
    async (actor) =>
      createFundEntry(actor, {
        place,
        date: text(form, "date"),
        direction: oneOf(FUND_DIRECTIONS, text(form, "direction")),
        amount: text(form, "amount"),
        currency: oneOf(FUND_CURRENCIES, text(form, "currency")),
        kind: oneOf(FUND_KINDS, text(form, "kind")),
        description: text(form, "description"),
        activityId: nullableText(form, "activityId"),
        notes: text(form, "notes"),
        serial: optionalNumber(form, "serial"),
      }),
    changed(place),
  );
}

export async function updateFundEntryAction(place: string, entryId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    // A field the form does not show stays as it is.
    const kind = optionalText(form, "kind");
    await updateFundEntry(actor, {
      entryId,
      date: optionalText(form, "date"),
      kind: kind === undefined ? undefined : oneOf(FUND_KINDS, kind),
      description: optionalText(form, "description"),
      activityId: form.has("activityId") ? nullableText(form, "activityId") : undefined,
      notes: optionalText(form, "notes"),
      serial: optionalNumber(form, "serial"),
    });
    return undefined;
  }, changed(place, entryId));
}

export async function cancelFundEntryAction(place: string, entryId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await cancelFundEntry(actor, { entryId, reason: text(form, "reason") });
    return undefined;
  }, changed(place, entryId));
}

export async function auditFundAction(place: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await auditFund(actor, { place, throughDate: text(form, "throughDate"), note: text(form, "note") });
    return undefined;
  }, changed(place));
}

export async function startFundFileAction(
  fundEntryId: string,
  file: { fileName: string; mimeType: string; sizeBytes: number },
): Promise<ActionResult<{ uploadId: string; url: string; headers: Record<string, string> }>> {
  return registryAction(async (actor) =>
    startFundFile(actor, { fundEntryId, fileName: file.fileName, mimeType: file.mimeType, sizeBytes: file.sizeBytes }),
  );
}

export async function finishFundFileAction(place: string, fundEntryId: string, uploadId: string): Promise<ActionResult<{ fileId: string }>> {
  return registryAction(async (actor) => finishFundFile(actor, { fundEntryId, uploadId }), changed(place, fundEntryId));
}

export async function withdrawFundFileAction(place: string, fundEntryId: string, fileId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await withdrawFundFile(actor, { fileId, reason: text(form, "reason") });
    return undefined;
  }, changed(place, fundEntryId));
}
