// Edge-safe (no Node imports): used by the middleware.
import { SITE_HOST, SITE_URL, SYSTEM_HOST, SYSTEM_URL } from "@/lib/site";

/**
 * One application, two addresses (D84): the public website on www (and on the
 * apex, which Vercel forwards to www), and the troop's system on mis: the admin
 * area (registry, accounts, editing the site's content), sign-in, account
 * activation and NextAuth's endpoints. Each host serves its own pages and sends
 * a request for the other's to the right host. Any other host (local
 * development, Vercel previews) serves everything, as before.
 *
 * This is routing, not authorization: every system page, layout and action
 * still checks the session and the user's roles itself (lib/session.ts).
 */

const PUBLIC_HOSTS = new Set([SITE_HOST, "rawdamuslimscout.org"]);

/** The system's pages: everything else belongs to the public website. */
const SYSTEM_PATHS = ["/admin", "/login", "/activate", "/api/auth"];

/** The system is never indexed: robots.txt on its host disallows everything. */
export const SYSTEM_ROBOTS_TXT = "User-agent: *\nDisallow: /\n";

export type HostKind = "public" | "system" | "other";

/** Which address a request came in on (`host` header; port and trailing dot ignored). */
export function hostKind(host: string | null | undefined): HostKind {
  const name = (host ?? "").trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  if (name === SYSTEM_HOST) return "system";
  if (PUBLIC_HOSTS.has(name)) return "public";
  return "other";
}

export function isSystemPath(pathname: string): boolean {
  return SYSTEM_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

export type HostRoute =
  | { action: "serve" }
  | { action: "redirect"; location: string }
  | { action: "robots" }
  | { action: "not-found" };

const READS = new Set(["GET", "HEAD"]);

/**
 * Where a request belongs. A page asked for on the wrong host is redirected
 * (307, temporary: no browser keeps it, so a rollback is never stuck behind a
 * cached redirect), with its path and query. A form or action sent to the wrong
 * host is refused, never forwarded: a sign-in or a member's data is only ever
 * sent to the system's own address.
 *
 * The location is the fixed origin followed by the request's own path, never a
 * URL resolved from it, so a path like `//elsewhere.example` stays on our host.
 */
export function routeByHost(request: {
  host: string | null | undefined;
  pathname: string;
  search: string;
  method: string;
}): HostRoute {
  const kind = hostKind(request.host);
  if (kind === "other") return { action: "serve" };
  const { pathname, search } = request;
  const read = READS.has(request.method.toUpperCase());

  if (kind === "public") {
    if (!isSystemPath(pathname)) return { action: "serve" };
    return read ? { action: "redirect", location: `${SYSTEM_URL}${pathname}${search}` } : { action: "not-found" };
  }

  // The system's host: its pages, and the application's own assets.
  if (isSystemPath(pathname) || pathname.startsWith("/_next/")) return { action: "serve" };
  if (pathname === "/robots.txt") return { action: "robots" };
  if (!read) return { action: "not-found" };
  if (pathname === "/") return { action: "redirect", location: `${SYSTEM_URL}/admin` };
  return { action: "redirect", location: `${SITE_URL}${pathname}${search}` };
}
