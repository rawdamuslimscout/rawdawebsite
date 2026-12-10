"use server";

import { finishDocumentUpload, reviewDocument, startDocumentUpload, withdrawDocument } from "@/modules/registry";
import { registryAction, text } from "../../../_registry/action";
import type { ActionResult } from "../../../_registry/types";

/*
 * Documents page actions. The bound member id and document id only name what
 * the page shows; the services check the reader's permissions on that member
 * and the document's class, the four-eyes rule, and what the database allows.
 * The upload's URL is signed for one key, type and length, for 5 minutes.
 */

const paths = (memberId: string) => [`/admin/members/${memberId}/documents`];

type StartInput = {
  category: string;
  sensitivity: string;
  title: string;
  issuedOn: string;
  expiresOn: string;
  replacesId: string | null;
  fieldKey: string | null;
  record: { kind: string; id: string } | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
};

export async function startUploadAction(
  memberId: string,
  input: StartInput,
): Promise<ActionResult<{ uploadId: string; url: string; headers: Record<string, string> }>> {
  return registryAction(async (actor) => {
    const started = await startDocumentUpload(actor, { ...input, memberId });
    return { uploadId: started.uploadId, url: started.url, headers: started.headers };
  });
}

export async function finishUploadAction(memberId: string, uploadId: string): Promise<ActionResult<{ documentId: string }>> {
  return registryAction(async (actor) => finishDocumentUpload(actor, { memberId, uploadId }), { revalidate: paths(memberId) });
}

export async function verifyDocumentAction(memberId: string, documentId: string): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await reviewDocument(actor, { memberId, documentId, decision: "VERIFIED" });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function rejectDocumentAction(memberId: string, documentId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await reviewDocument(actor, { memberId, documentId, decision: "REJECTED", note: text(form, "note") });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function withdrawDocumentAction(memberId: string, documentId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await withdrawDocument(actor, { memberId, documentId, reason: text(form, "reason") });
    return undefined;
  }, { revalidate: paths(memberId) });
}
