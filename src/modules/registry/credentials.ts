import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { AccountLinkPurpose } from "@prisma/client";
import { hashPassword, verifyPassword } from "@/lib/password";
import { allowed, authorize, actorGrants, type Actor } from "./access";
import { assertCanManageHolder, passwordSchema } from "./accounts";
import { auditTx, idSchema, inTransaction, parseInput, read, type Tx } from "./common";
import { fail } from "./errors";
import { memberTarget } from "./placement";

/**
 * Passwords: one-time links issued by an administrator (an invitation for an
 * account without a password, a reset otherwise) and a signed-in user
 * changing their own (04-authorization §7).
 *
 * A link is 32 random bytes (base64url), shown once to the administrator who
 * issued it and shared with the person by hand (no email service yet). Only
 * its SHA-256 is stored. It is valid 24 hours, usable once, and issuing a new
 * one cancels the previous one; the database enforces all three
 * (migration 20261207160000_account_links). Setting a password ends every
 * open session of the account.
 */

const ORG = { kind: "organization" } as const;
export const LINK_LIFETIME_MS = 24 * 60 * 60 * 1000;
const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const hashLinkToken = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");

/**
 * Whoever issues a link for an account can take it over, so: users.manage for
 * the troop, every role the account holds within what the actor could grant
 * (no escalation), and, for an account linked to a member, the right to read
 * that member's personal data (the account shows it to whoever signs in).
 */
async function assertCanSetPasswordOf(tx: Tx, actor: Actor, userId: string) {
  const grants = await authorize(tx, actor, "users.manage", ORG);
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { id: true, isActive: true, passwordHash: true, memberId: true },
  });
  if (!user) fail("USER_NOT_FOUND");
  await assertCanManageHolder(tx, grants, user.id);
  if (user.memberId && !(await allowed(tx, grants, "members.personal.read", memberTarget(user.memberId)))) fail("FORBIDDEN");
  return user;
}

const userIdInput = z.object({ userId: idSchema });

/**
 * Issues a one-time link for an active account and returns its token, the
 * only time it exists in clear. The page builds the address from it
 * (`/activate#<token>`: after the #, so it never reaches server logs).
 */
export async function issueAccountLink(actor: Actor, input: z.input<typeof userIdInput>) {
  const { userId } = parseInput(userIdInput, input);
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + LINK_LIFETIME_MS);
  return inTransaction(async (tx) => {
    const user = await assertCanSetPasswordOf(tx, actor, userId);
    if (!user.isActive) fail("USER_INACTIVE");
    const replaced = await tx.accountLink.updateMany({
      where: { userId: user.id, usedAt: null, revokedAt: null },
      data: { revokedAt: createdAt, revokedById: actor.userId },
    });
    const purpose: AccountLinkPurpose = user.passwordHash ? "RESET" : "INVITE";
    const link = await tx.accountLink.create({
      data: { userId: user.id, purpose, tokenHash: hashLinkToken(token), expiresAt, createdById: actor.userId, createdAt },
      select: { id: true },
    });
    await auditTx(tx, actor, "user.link.issue", { resource: "user", id: user.id }, {
      linkId: link.id,
      purpose,
      expiresAt: expiresAt.toISOString(),
      replaced: replaced.count || undefined,
    });
    return { token, purpose, expiresAt };
  });
}

/** Cancels the account's live link, if any (e.g. it was sent to the wrong person). */
export async function cancelAccountLink(actor: Actor, input: z.input<typeof userIdInput>) {
  const { userId } = parseInput(userIdInput, input);
  return inTransaction(async (tx) => {
    const user = await assertCanSetPasswordOf(tx, actor, userId);
    const live = await tx.accountLink.findFirst({ where: { userId: user.id, usedAt: null, revokedAt: null }, select: { id: true } });
    if (!live) fail("LINK_NONE");
    await tx.accountLink.update({ where: { id: live.id }, data: { revokedAt: new Date(), revokedById: actor.userId } });
    await auditTx(tx, actor, "user.link.cancel", { resource: "user", id: user.id }, { linkId: live.id });
  });
}

/**
 * Sets the password through a link. Public (the person isn't signed in); the
 * caller rate-limits it. Every failure (unknown, used, cancelled, expired
 * link, deactivated account) gives the same answer. Returns what the person
 * signs in with.
 */
export async function redeemAccountLink(input: { token: unknown; password: unknown }) {
  const token = typeof input.token === "string" ? input.token.trim() : "";
  if (!TOKEN_PATTERN.test(token)) fail("LINK_INVALID");
  const password = passwordSchema.safeParse(input.password);
  if (!password.success) fail("PASSWORD_INVALID");
  const passwordHash = await hashPassword(password.data);
  return inTransaction(async (tx) => {
    const now = new Date();
    const link = await tx.accountLink.findUnique({
      where: { tokenHash: hashLinkToken(token) },
      select: {
        id: true,
        userId: true,
        purpose: true,
        user: { select: { isActive: true, username: true, member: { select: { memberCode: true } } } },
      },
    });
    if (!link || !link.user.isActive) fail("LINK_INVALID");
    // Conditional update: of two simultaneous uses, only one wins (and the database refuses an expired link).
    const used = await tx.accountLink.updateMany({
      where: { id: link.id, usedAt: null, revokedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (used.count !== 1) fail("LINK_INVALID");
    await tx.user.update({ where: { id: link.userId }, data: { passwordHash, sessionVersion: { increment: 1 } } });
    await auditTx(tx, { userId: link.userId }, "user.password.set", { resource: "user", id: link.userId }, {
      via: link.purpose,
      linkId: link.id,
    });
    return { username: link.user.username, memberCode: link.user.member?.memberCode ?? null };
  });
}

const changeInput = z.object({ currentPassword: z.string().max(256), newPassword: z.unknown() });

/**
 * A signed-in user changes their own password: the current one is required.
 * Every session of the account ends (this one too: sign in again), and a live
 * link for the account is cancelled.
 */
export async function changeOwnPassword(actor: Actor, input: z.input<typeof changeInput>) {
  const { currentPassword, newPassword } = parseInput(changeInput, input);
  const next = passwordSchema.safeParse(newPassword);
  if (!next.success) fail("PASSWORD_INVALID");
  const current = await read(async (db) => {
    await actorGrants(db, actor);
    return db.user.findUniqueOrThrow({ where: { id: actor.userId }, select: { passwordHash: true } });
  });
  if (!current.passwordHash || !(await verifyPassword(currentPassword, current.passwordHash))) fail("WRONG_PASSWORD");
  const passwordHash = await hashPassword(next.data);
  return inTransaction(async (tx) => {
    // Only if nobody changed it meanwhile (the hash read above is the one verified).
    const changed = await tx.user.updateMany({
      where: { id: actor.userId, isActive: true, passwordHash: current.passwordHash },
      data: { passwordHash, sessionVersion: { increment: 1 } },
    });
    if (changed.count !== 1) fail("WRONG_PASSWORD");
    const now = new Date();
    await tx.accountLink.updateMany({
      where: { userId: actor.userId, usedAt: null, revokedAt: null },
      data: { revokedAt: now, revokedById: actor.userId },
    });
    await auditTx(tx, actor, "user.password.change", { resource: "user", id: actor.userId });
  });
}
