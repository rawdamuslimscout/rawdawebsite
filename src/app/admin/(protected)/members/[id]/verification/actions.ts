"use server";

import { clearFieldResponse, reviewSection, setFieldResponse, submitForReview, type SectionKey } from "@/modules/registry";
import { registryAction, text } from "../../../_registry/action";
import type { ActionResult } from "../../../_registry/types";

/*
 * Verification page actions. The bound section key and field key only name
 * what the page shows; the services check the reader's permission on the
 * member, the four-eyes rule and the section's last edit (`seenEditAt`, the
 * time the page showed: a change made since refuses the review).
 */

const paths = (memberId: string) => [`/admin/members/${memberId}`, `/admin/members/${memberId}/verification`, "/admin/members"];

export async function submitForReviewAction(memberId: string): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await submitForReview(actor, { memberId });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function verifySectionAction(memberId: string, sectionKey: SectionKey, seenEditAt: string | null): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await reviewSection(actor, { memberId, sectionKey, decision: "VERIFIED", seenEditAt });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function requestChangesAction(memberId: string, sectionKey: SectionKey, seenEditAt: string | null, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await reviewSection(actor, { memberId, sectionKey, decision: "CHANGES_REQUESTED", note: text(form, "note"), seenEditAt });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function setResponseAction(memberId: string, fieldKey: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await setFieldResponse(actor, { memberId, fieldKey, state: text(form, "state") as "UNKNOWN", originalValue: text(form, "originalValue") });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function clearResponseAction(memberId: string, fieldKey: string): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await clearFieldResponse(actor, { memberId, fieldKey });
    return undefined;
  }, { revalidate: paths(memberId) });
}
