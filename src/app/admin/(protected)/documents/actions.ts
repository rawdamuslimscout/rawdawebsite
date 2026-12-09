"use server";

import { purgeDocument } from "@/modules/registry";
import { registryAction, text } from "../_registry/action";
import type { ActionResult } from "../_registry/types";

/*
 * Retention page action. The bound ids only name the row the page shows; the
 * service checks the purge and health permissions on that member, and the
 * database checks again that the document is medical and that its member's
 * membership ended at least 2 years ago.
 */

export async function purgeDocumentAction(memberId: string, documentId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await purgeDocument(actor, { memberId, documentId, reason: text(form, "reason") });
    return undefined;
  }, { revalidate: ["/admin/documents", `/admin/members/${memberId}/documents`] });
}
