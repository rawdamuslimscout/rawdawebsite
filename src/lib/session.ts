import { cache } from "react";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { prisma } from "@/lib/prisma";
import { authOptions } from "@/lib/auth-options";
import { LOGIN_PATH } from "@/lib/session-constants";
import { userCan } from "@/modules/access";

/** Shown to a signed-in user who lacks the permission a page needs. */
export const NO_ACCESS_PATH = "/admin/no-access";

/**
 * Authentication, authoritative on top of NextAuth: a valid, unexpired
 * session token (checked by NextAuth) whose user still exists, is active, and
 * whose session version matches the database (so logout, password changes
 * and deactivation revoke every older token). Cached per request. Says WHO is
 * signed in; what they may do is decided by src/modules/access.
 */
export const getSessionUserId = cache(async (): Promise<string | null> => {
  try {
    const session = await getServerSession(authOptions);
    return await activeSessionUser(session?.user?.id, session?.sv);
  } catch (err) {
    console.error("[session] verification failed", err instanceof Error ? err.message : err);
    return null;
  }
});

/**
 * The database half of the session check: the user id from a (NextAuth
 * verified) token is still valid when the user exists, is active and has
 * the same session version. Null otherwise.
 */
export async function activeSessionUser(id: unknown, sessionVersion: unknown): Promise<string | null> {
  if (typeof id !== "string" || !id || typeof sessionVersion !== "number") return null;
  const user = await prisma.user.findUnique({
    where: { id },
    select: { id: true, isActive: true, sessionVersion: true },
  });
  if (!user || !user.isActive || user.sessionVersion !== sessionVersion) return null;
  return user.id;
}

/**
 * The signed-in user, when they may edit the public website's content
 * (`site.content` for the whole troop); otherwise null. Every content page and
 * server action checks this itself (middleware only keeps anonymous visitors out).
 */
export const getSiteEditorId = cache(async (): Promise<string | null> => {
  const userId = await getSessionUserId();
  if (!userId) return null;
  try {
    return (await userCan(prisma, userId, "site.content", { kind: "organization" })) ? userId : null;
  } catch (err) {
    console.error("[session] permission check failed", err instanceof Error ? err.message : err);
    return null;
  }
});

/**
 * Page-level guard for the website-content admin pages. Layouts don't protect
 * page data loads on their own (pages render in parallel with layouts), so
 * every such page calls this before touching the database. Not signed in:
 * the login page; signed in without the permission: the no-access page.
 */
export async function requireAdminPage(): Promise<string> {
  const userId = await getSessionUserId();
  if (!userId) redirect(LOGIN_PATH);
  const editorId = await getSiteEditorId();
  if (!editorId) redirect(NO_ACCESS_PATH);
  return editorId;
}

/** For pages that show no data and need only a signed-in user (e.g. the no-access page). */
export async function requireSignedInPage(): Promise<string> {
  const userId = await getSessionUserId();
  if (!userId) redirect(LOGIN_PATH);
  return userId;
}

/**
 * Page-level guard for the registry and account pages: the signed-in user as
 * the services' actor. These pages read only through src/modules/registry,
 * whose services decide, from the database, what this user may see (a
 * refusal shows the no-access page); they never query the database directly.
 */
export async function requireActor(): Promise<{ userId: string }> {
  const userId = await getSessionUserId();
  if (!userId) redirect(LOGIN_PATH);
  return { userId };
}

/** Invalidates every session of this user (used by password changes). */
export async function revokeUserSessions(userId: string) {
  await prisma.user.update({
    where: { id: userId },
    data: { sessionVersion: { increment: 1 } },
  });
}
