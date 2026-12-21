"use server";

import { getSessionUserId } from "@/lib/session";
import { searchMembersQuick } from "@/modules/registry";

export type QuickMember = { id: string; memberCode: string; fullName: string; ended: boolean; unit: string | null };

/**
 * The page search's members (Ctrl+K): the actor comes from the verified
 * session, never from the browser, and the service finds only the members
 * the member list would show them. Signed out or refused: nothing.
 */
export async function searchMembersAction(search: unknown): Promise<QuickMember[]> {
  if (typeof search !== "string") return [];
  const userId = await getSessionUserId();
  if (!userId) return [];
  try {
    return await searchMembersQuick({ userId }, { search: search.slice(0, 100) });
  } catch {
    return [];
  }
}
