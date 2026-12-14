import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * A public form's timing token (increment 9a, 09 §8): the page writes the
 * time it was served, signed with the server's secret, and the action refuses
 * a form sent within seconds of that (people take longer to fill a form), or
 * hours later (a stale or copied token). It holds nothing about the person.
 *
 * Without NEXTAUTH_SECRET (a misconfigured server), the check is skipped:
 * it only slows automated sending, and the rate limits still apply.
 */

/** The join form's purpose: a token for one form is never valid for another. */
export const JOIN_FORM_PURPOSE = "join-apply";

const MIN_SECONDS = 4;
const MAX_SECONDS = 12 * 60 * 60;

function secret(): string | null {
  const s = process.env.NEXTAUTH_SECRET;
  return s && s.length >= 32 ? s : null;
}

function sign(purpose: string, issuedAt: number, key: string): string {
  return createHmac("sha256", key).update(`${purpose}:${issuedAt}`).digest("base64url").slice(0, 32);
}

/** The token for a form served now. */
export function issueFormToken(purpose: string, now = Date.now()): string {
  const key = secret();
  const issuedAt = Math.floor(now / 1000);
  return key ? `${issuedAt}.${sign(purpose, issuedAt, key)}` : `${issuedAt}.unsigned`;
}

export type FormTokenCheck = "ok" | "too-fast" | "expired" | "invalid";

/** Whether a form carrying this token may be accepted now. */
export function checkFormToken(purpose: string, token: string, now = Date.now()): FormTokenCheck {
  const key = secret();
  if (!key) return "ok";
  const match = /^(\d{9,11})\.([A-Za-z0-9_-]{32})$/.exec(token.trim());
  if (!match) return "invalid";
  const issuedAt = Number(match[1]);
  const expected = Buffer.from(sign(purpose, issuedAt, key));
  const given = Buffer.from(match[2]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return "invalid";
  const age = Math.floor(now / 1000) - issuedAt;
  if (age < MIN_SECONDS) return "too-fast";
  if (age > MAX_SECONDS) return "expired";
  return "ok";
}
