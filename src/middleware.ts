import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { authSecret, LOGIN_PATH, SESSION_COOKIE_NAME, SESSION_COOKIE_SECURE } from "@/lib/session-constants";
import { ONEDRIVE_FRAME_ORIGINS } from "@/lib/onedrive";
import { r2ApiEndpoint } from "@/lib/r2-endpoint";
import { hostKind, routeByHost, SYSTEM_ROBOTS_TXT } from "@/lib/hosts";

const originOf = (value: string | undefined) => {
  try {
    const url = new URL(value || "");
    return url.protocol === "https:" ? url.origin : "";
  } catch {
    return "";
  }
};
// Uploaded images/files are served from the Cloudflare R2 public bucket, plus
// the legacy Supabase Storage bucket until its files are migrated to R2.
const R2_PUBLIC_ORIGIN = originOf(process.env.NEXT_PUBLIC_R2_PUBLIC_URL);
const SUPABASE_ORIGIN = originOf(process.env.NEXT_PUBLIC_SUPABASE_URL);
const STORAGE = [R2_PUBLIC_ORIGIN, SUPABASE_ORIGIN];
// Map tiles (LeafletMap / LocationPickerMap) and place search (LocationPicker).
const OSM_TILES = "https://tile.openstreetmap.org";
const OSM_SEARCH = "https://nominatim.openstreetmap.org";

const src = (...hosts: string[]) => hosts.filter(Boolean).join(" ");

// Member documents go from the browser straight to the private bucket with a
// presigned PUT (02 §7): the pages with an upload form may connect to R2's
// API, for a signed-in user only. Nowhere else, and never as an image, frame
// or media source. They are a member's documents and (increments 12b1, 12b2,
// 12c1) a register's new letter, minutes or cash book entry and each of them,
// never the lists, nor a fund's report or statement, its dues or a handover
// (12c2).
const UPLOAD_PAGES = [
  /^\/admin\/members\/[^/]+\/documents\/?$/,
  /^\/admin\/(?:letters|meetings)\/(?:troop|unit-[^/]+|group-[^/]+)\/[^/]+\/?$/,
  /^\/admin\/funds\/(?:troop|unit-[^/]+|group-[^/]+)\/(?!(?:report|year|dues|transfer)\/?$)[^/]+\/?$/,
];
const r2UploadOrigin = () => {
  try {
    return r2ApiEndpoint();
  } catch {
    return ""; // storage not configured: uploads fail on the server with their own message
  }
};

/**
 * Security headers sent with every page response.
 * Scripts keep 'unsafe-inline': Next.js emits inline bootstrap scripts, and the
 * public pages are statically rendered / ISR, so a per-request nonce would force
 * every page to render dynamically. Remote content is limited to our own origin,
 * our public storage (R2, legacy Supabase) and OpenStreetMap, plus OneDrive's viewer as a frame only
 * (library previews); framing, plugins, base tag and form targets are locked down.
 */
const contentSecurityPolicy = (...uploadOrigins: string[]) =>
  [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'" +
      (process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""),
    "style-src 'self' 'unsafe-inline'",
    `img-src ${src("'self'", "data:", "blob:", ...STORAGE, OSM_TILES)}`,
    "font-src 'self' data:",
    `connect-src ${src("'self'", ...STORAGE, OSM_SEARCH, ...uploadOrigins)}`,
    `frame-src ${src("'self'", ...STORAGE, ...ONEDRIVE_FRAME_ORIGINS)}`,
    `media-src ${src("'self'", ...STORAGE)}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
    "upgrade-insecure-requests",
  ].join("; ");

const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy": contentSecurityPolicy(),
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy":
    "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-site",
  "X-DNS-Prefetch-Control": "on",
};

function withSecurityHeaders(res: NextResponse, { documentUploads = false, noindex = false } = {}) {
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    res.headers.set(key, value);
  }
  if (documentUploads) res.headers.set("Content-Security-Policy", contentSecurityPolicy(r2UploadOrigin()));
  // Every response of the system's host, whatever the page's own metadata says.
  if (noindex) res.headers.set("X-Robots-Tag", "noindex, nofollow");
  return res;
}

/**
 * Edge-side pre-check of the NextAuth session: the JWT must decrypt with
 * NEXTAUTH_SECRET, be unexpired and name a user. Revocation (sessionVersion,
 * deactivated accounts) needs the database, so the authoritative check stays in
 * the admin layout, pages and server actions (lib/session.ts).
 */
async function hasValidSession(req: NextRequest): Promise<boolean> {
  const secret = authSecret();
  if (!secret) return false;
  try {
    const token = await getToken({
      req,
      secret,
      cookieName: SESSION_COOKIE_NAME,
      secureCookie: SESSION_COOKIE_SECURE,
    });
    return typeof token?.uid === "string" && token.uid.length > 0;
  } catch {
    return false;
  }
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // The public website and the system each have their own host (lib/hosts.ts).
  const host = req.headers.get("host") || req.nextUrl.host;
  const noindex = hostKind(host) === "system";
  const route = routeByHost({ host, pathname, search: req.nextUrl.search, method: req.method });
  if (route.action === "redirect") {
    return withSecurityHeaders(NextResponse.redirect(route.location, 307), { noindex });
  }
  if (route.action === "not-found") {
    return withSecurityHeaders(new NextResponse(null, { status: 404 }), { noindex });
  }
  if (route.action === "robots") {
    const robots = new NextResponse(SYSTEM_ROBOTS_TXT, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
    return withSecurityHeaders(robots, { noindex });
  }

  // The login page moved to /login (NextAuth); keep the old address working.
  if (pathname === "/admin/login") {
    return withSecurityHeaders(NextResponse.redirect(new URL(LOGIN_PATH, req.url)), { noindex });
  }

  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    if (!(await hasValidSession(req))) {
      const loginUrl = new URL(LOGIN_PATH, req.url);
      loginUrl.searchParams.set("callbackUrl", `${pathname}${req.nextUrl.search}`);
      return withSecurityHeaders(NextResponse.redirect(loginUrl), { noindex });
    }
    // Signed in (the page itself still checks who may upload what).
    return withSecurityHeaders(NextResponse.next(), { documentUploads: UPLOAD_PAGES.some((page) => page.test(pathname)), noindex });
  }

  return withSecurityHeaders(NextResponse.next(), { noindex });
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|images/|.*\\.(?:png|jpg|jpeg|webp|avif|svg|ico|gif|woff2?)$).*)",
  ],
};
