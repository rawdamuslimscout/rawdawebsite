import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { prisma } from "@/lib/prisma";
import { DUMMY_HASH, hashPassword, needsRehash, verifyPassword } from "@/lib/password";
import { purgeExpiredRateLimits, rateLimit, resetRateLimit } from "@/lib/rate-limit";
import { audit } from "@/lib/audit";
import { clientIpFromHeaders } from "@/lib/request";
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
 * The accounts currently live in the `Admin` table; the platform design
 * (docs/platform) replaces it with a `User` table linked to member profiles.
 */

export const LOGIN_ERRORS = {
  invalid: "بيانات الدخول غير صحيحة",
  missing: "الرجاء إدخال اسم المستخدم وكلمة المرور",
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
 * user on success, null for wrong credentials, and throws an Arabic message
 * (shown on the login page) when rate limited or the database is unreachable.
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

  // Temporary (self-expiring) limits. The tight limit is per username+IP so a
  // stranger can't lock the real admin out just by knowing the username; the
  // per-IP limit bounds one source, and a much higher per-username backstop
  // keeps distributed (IP-rotating) guessing bounded.
  const user = username.toLowerCase();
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

  let admin: { id: string; username: string; passwordHash: string; sessionVersion: number } | null;
  try {
    admin = await prisma.admin.findUnique({
      where: { username },
      select: { id: true, username: true, passwordHash: true, sessionVersion: true },
    });
  } catch (err) {
    console.error("[login] database error", err instanceof Error ? err.message : err);
    throw new Error(LOGIN_ERRORS.unavailable);
  }

  // Always run one hash comparison so response time doesn't reveal valid usernames.
  const ok = await verifyPassword(password, admin?.passwordHash ?? DUMMY_HASH);
  if (!admin || !ok) {
    await audit({ action: "login.failed", ip });
    return null;
  }

  if (needsRehash(admin.passwordHash)) {
    try {
      await prisma.admin.update({ where: { id: admin.id }, data: { passwordHash: await hashPassword(password) } });
    } catch {}
  }

  await resetRateLimit(pairKey);
  await audit({ action: "login.success", adminId: admin.id, ip });
  return { id: admin.id, name: admin.username, sessionVersion: admin.sessionVersion };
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
        username: { label: "اسم المستخدم", type: "text" },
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
        await prisma.admin.update({ where: { id: uid }, data: { sessionVersion: { increment: 1 } } });
      } catch (err) {
        console.error("[logout] revoke failed", err instanceof Error ? err.message : err);
      }
      await audit({ action: "logout", adminId: uid });
    },
  },
};
