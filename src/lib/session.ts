import { cache } from "react";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { prisma } from "@/lib/prisma";
import { authOptions } from "@/lib/auth-options";
import { LOGIN_PATH } from "@/lib/session-constants";

/**
 * Authoritative session check on top of NextAuth: a valid, unexpired session
 * token (checked by NextAuth) whose account still exists and whose session
 * version matches the database (so logout and password resets revoke every
 * older token). Cached per request.
 */
export const getSessionAdminId = cache(async (): Promise<string | null> => {
  try {
    const session = await getServerSession(authOptions);
    const id = session?.user?.id;
    if (!id || typeof session.sv !== "number") return null;
    const admin = await prisma.admin.findUnique({
      where: { id },
      select: { id: true, sessionVersion: true },
    });
    if (!admin || admin.sessionVersion !== session.sv) return null;
    return admin.id;
  } catch (err) {
    console.error("[session] verification failed", err instanceof Error ? err.message : err);
    return null;
  }
});

/**
 * Page-level guard for admin server components. Layouts don't protect page
 * data loads on their own (pages render in parallel with layouts), so every
 * admin page calls this before touching the database.
 */
export async function requireAdminPage(): Promise<string> {
  const adminId = await getSessionAdminId();
  if (!adminId) redirect(LOGIN_PATH);
  return adminId;
}

/** Invalidates every session of this admin (used by password changes). */
export async function revokeAdminSessions(adminId: string) {
  await prisma.admin.update({
    where: { id: adminId },
    data: { sessionVersion: { increment: 1 } },
  });
}
