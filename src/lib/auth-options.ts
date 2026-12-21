import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { prisma } from "@/lib/prisma";
import { DUMMY_HASH, hashPassword, needsRehash, verifyPassword } from "@/lib/password";
import { purgeExpiredRateLimits, rateLimit, resetRateLimit } from "@/lib/rate-limit";
import { audit } from "@/lib/audit";
import { clientIpFromHeaders } from "@/lib/request";
import { parseMemberCode } from "@/modules/registry/member-code";
import { authSecret, LOGIN_PATH, SESSION_COOKIE_NAME, SESSION_COOKIE_SECURE, SESSION_TTL_SECONDS } from "@/lib/session-constants";

/**
 * NextAuth.js (v4) configuration.
 *
 * - Credentials provider (username + password, scrypt hashes from lib/password).
 * - JWT session strategy: Credentials sign-ins can't use database sessions in
 *   NextAuth, so no database adapter is used. Revocation is kept anyway: the
 *   token carries the account's `sessionVersion`, and lib/session.ts compares it
 *   with the database on every admin page, layout and server action. Logout and
 *   password resets bump the version, so every older token stops working.
 * - Absolute 8-hour lifetime (the session is never silently extended).
 *
 * Accounts live in the `User` table (docs/platform/04-authorization.md): a
 * deactivated user, or one without a password yet, can't sign in, and a failed
 * sign-in says which of these it was (D128, the troop's choice). Signing in
 * only says who the user is; what they may do comes from their roles
 * (src/modules/access), checked on every request.
 */

export const LOGIN_ERRORS = {
  invalid: "بيانات الدخول غير صحيحة",
  noAccount: "لا يوجد حساب بهذا الاسم أو برقم العضوية هذا.",
  wrongPassword: "كلمة المرور غير صحيحة.",
  inactive: "هذا الحساب موقوف. راجع أمين سرّ الفوج.",
  noPassword: "لم تُعيَّن كلمة مرور لهذا الحساب بعد. اطلب من أمين سرّ الفوج رابطًا لتعيينها.",
  missing: "الرجاء إدخال اسم المستخدم (أو رقم العضوية) وكلمة المرور",
  unavailable: "تعذّر الاتصال بالخدمة حاليًا. حاول بعد قليل.",
  misconfigured: "تسجيل الدخول غير مُعدّ على الخادم بعد (NEXTAUTH_SECRET مفقود).",
} as const;

type HeaderBag = Record<string, string | string[] | undefined> | undefined;

function headerGetter(headers: HeaderBag) {
  return (name: string) => {
    const value = headers?.[name] ?? headers?.[name.toLowerCase()];
    return Array.isArray(value) ? value[0] : value;
  };
}

export type AuthorizedUser = { id: string; name: string; sessionVersion: number };

/**
 * The sign-in decision, separate from NextAuth so it can be tested. Returns the
 * user on success, and otherwise throws an Arabic message shown on the login
 * page: what was wrong (no such account, a wrong password, a deactivated
 * account, no password yet), a rate limit, or the database unreachable.
 */
export async function authorizeCredentials(
  credentials: Record<string, unknown> | undefined,
  headers: HeaderBag,
): Promise<AuthorizedUser | null> {
  if (!authSecret()) {
    console.error(`[login] NEXTAUTH_SECRET is missing or shorter than 32 characters: set it (see .env.example) and restart.`);
    throw new Error(LOGIN_ERRORS.misconfigured);
  }
  const ip = clientIpFromHeaders(headerGetter(headers));
  const username = typeof credentials?.username === "string" ? credentials.username.trim() : "";
  const password = typeof credentials?.password === "string" ? credentials.password : "";
  if (!username || !password || username.length > 64 || password.length > 256) {
    throw new Error(LOGIN_ERRORS.missing);
  }

  // Members may sign in with their member code instead of their username
  // (however they type it: "rf 1234 5678", Arabic-Indic digits…). Usernames
  // can't look like a member code (accounts.ts), so the two never collide.
  const memberCode = parseMemberCode(username);

  // Temporary (self-expiring) limits. The tight limit is per username+IP so a
  // stranger can't lock the real admin out just by knowing the username; the
  // per-IP limit bounds one source, and a much higher per-username backstop
  // keeps distributed (IP-rotating) guessing bounded.
  const user = memberCode ?? username.toLowerCase();
  const pairKey = `login:pair:${user}:${ip}`;
  const [byIp, byPair, byUser] = await Promise.all([
    rateLimit(`login:ip:${ip}`, 20, 15 * 60),
    rateLimit(pairKey, 8, 15 * 60),
    rateLimit(`login:user:${user}`, 50, 60 * 60),
  ]);
  if (!byIp.allowed || !byPair.allowed || !byUser.allowed) {
    const wait = Math.max(
      byIp.allowed ? 0 : byIp.retryAfterSeconds,
      byPair.allowed ? 0 : byPair.retryAfterSeconds,
      byUser.allowed ? 0 : byUser.retryAfterSeconds,
    );
    await audit({
      action: "login.blocked",
      ip,
      meta: { reason: "rate_limit", scope: !byUser.allowed ? "user" : !byIp.allowed ? "ip" : "pair" },
    });
    throw new Error(`محاولات كثيرة. انتظر ${Math.ceil(wait / 60)} دقيقة ثم حاول مجددًا.`);
  }

  // Keep the RateLimit table small: clean expired windows now and then.
  if (Math.random() < 0.05) await purgeExpiredRateLimits();

  let account: {
    id: string;
    displayName: string;
    passwordHash: string | null;
    isActive: boolean;
    sessionVersion: number;
  } | null;
  try {
    // Usernames are stored lower-case: sign-in is case-insensitive. A member
    // code finds the account linked to that member.
    const select = { id: true, displayName: true, passwordHash: true, isActive: true, sessionVersion: true } as const;
    account = memberCode
      ? await prisma.user.findFirst({ where: { member: { memberCode } }, select })
      : await prisma.user.findUnique({ where: { username: user }, select });
  } catch (err) {
    console.error("[login] database error", err instanceof Error ? err.message : err);
    throw new Error(LOGIN_ERRORS.unavailable);
  }

  // Always run one hash comparison, so every answer takes the same time. The
  // answer then says what was wrong (D128): the troop chose clear messages
  // over hiding which accounts exist; the rate limits above still apply.
  const hash = account?.isActive ? account.passwordHash : null;
  const ok = await verifyPassword(password, hash ?? DUMMY_HASH);
  if (!account || !hash || !ok) {
    const reason = !account ? "no_account" : !account.isActive ? "inactive" : !account.passwordHash ? "no_password" : "wrong_password";
    await audit({ action: "login.failed", ip, meta: { reason } });
    throw new Error(
      reason === "no_account"
        ? LOGIN_ERRORS.noAccount
        : reason === "inactive"
          ? LOGIN_ERRORS.inactive
          : reason === "no_password"
            ? LOGIN_ERRORS.noPassword
            : LOGIN_ERRORS.wrongPassword,
    );
  }

  try {
    await prisma.user.update({
      where: { id: account.id },
      data: {
        lastLoginAt: new Date(),
        ...(needsRehash(hash) ? { passwordHash: await hashPassword(password) } : {}),
      },
    });
  } catch {}

  await resetRateLimit(pairKey);
  await audit({ action: "login.success", adminId: account.id, ip });
  return { id: account.id, name: account.displayName, sessionVersion: account.sessionVersion };
}

export const authOptions: NextAuthOptions = {
  secret: process.env.NEXTAUTH_SECRET,
  session: { strategy: "jwt", maxAge: SESSION_TTL_SECONDS, updateAge: SESSION_TTL_SECONDS },
  jwt: { maxAge: SESSION_TTL_SECONDS },
  pages: { signIn: LOGIN_PATH, error: LOGIN_PATH },
  cookies: {
    sessionToken: {
      name: SESSION_COOKIE_NAME,
      options: { httpOnly: true, sameSite: "strict", path: "/", secure: SESSION_COOKIE_SECURE },
    },
  },
  providers: [
    CredentialsProvider({
      id: "credentials",
      name: "اسم المستخدم وكلمة المرور",
      credentials: {
        username: { label: "اسم المستخدم أو رقم العضوية", type: "text" },
        password: { label: "كلمة المرور", type: "password" },
      },
      authorize: (credentials, req) => authorizeCredentials(credentials, req?.headers),
    }),
  ],
  callbacks: {
    // Only the account id, display name and session version go into the token.
    jwt({ token, user }) {
      if (user) {
        const u = user as unknown as AuthorizedUser;
        return { uid: u.id, name: u.name, sv: u.sessionVersion };
      }
      return token;
    },
    session({ session, token }) {
      return {
        expires: session.expires,
        user: { id: String(token.uid ?? ""), name: typeof token.name === "string" ? token.name : null },
        sv: typeof token.sv === "number" ? token.sv : -1,
      };
    },
  },
  events: {
    // Server-side logout: every token of this account stops working, not just this browser's.
    async signOut({ token }) {
      const uid = typeof token?.uid === "string" ? token.uid : "";
      if (!uid) return;
      try {
        await prisma.user.update({ where: { id: uid }, data: { sessionVersion: { increment: 1 } } });
      } catch (err) {
        console.error("[logout] revoke failed", err instanceof Error ? err.message : err);
      }
      await audit({ action: "logout", adminId: uid });
    },
  },
};
