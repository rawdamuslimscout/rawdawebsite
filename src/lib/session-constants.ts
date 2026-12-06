// Edge-safe (no Node imports) so middleware and server code share one definition.
const isProd = process.env.NODE_ENV === "production";

/**
 * NextAuth session cookie. The "__Host-" prefix (production) forces Secure +
 * Path=/ + no Domain, blocking cookie injection from subdomains. The name
 * differs from the pre-NextAuth cookie, so old cookies are simply ignored.
 */
export const SESSION_COOKIE_NAME = isProd ? "__Host-rf_session" : "rf_session";
export const SESSION_COOKIE_SECURE = isProd;
/** Absolute session lifetime (no rolling refresh): 8 hours. */
export const SESSION_TTL_SECONDS = 60 * 60 * 8;

export const LOGIN_PATH = "/login";

/**
 * NEXTAUTH_SECRET when it is strong enough to sign sessions, else null. Shared by
 * sign-in and middleware so they can never disagree (NextAuth itself would fall
 * back to a temporary secret in development, and the session would then be
 * rejected on /admin: a silent loop back to /login).
 */
export const MIN_AUTH_SECRET_LENGTH = 32;
export function authSecret(): string | null {
  const secret = process.env.NEXTAUTH_SECRET;
  return secret && secret.length >= MIN_AUTH_SECRET_LENGTH ? secret : null;
}

/**
 * Where to go after signing in. Only same-site admin paths are accepted, so a
 * crafted ?callbackUrl= can't turn the login page into an open redirect.
 */
export function safeCallbackPath(raw: string | null | undefined): string {
  const value = (raw ?? "").trim();
  if (!value.startsWith("/admin") || value.startsWith("//") || /[\\\s]/.test(value)) return "/admin";
  try {
    const url = new URL(value, "https://placeholder.invalid");
    if (url.origin !== "https://placeholder.invalid" || !url.pathname.startsWith("/admin")) return "/admin";
    return `${url.pathname}${url.search}`;
  } catch {
    return "/admin";
  }
}
