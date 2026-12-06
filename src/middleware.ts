import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { LOGIN_PATH, SESSION_COOKIE_NAME, SESSION_COOKIE_SECURE } from "@/lib/session-constants";
import { ONEDRIVE_FRAME_ORIGINS } from "@/lib/onedrive";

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

/**
 * Security headers sent with every page response.
 * Scripts keep 'unsafe-inline': Next.js emits inline bootstrap scripts, and the
 * public pages are statically rendered / ISR, so a per-request nonce would force
 * every page to render dynamically. Remote content is limited to our own origin,
 * our public storage (R2, legacy Supabase) and OpenStreetMap, plus OneDrive's viewer as a frame only
 * (library previews); framing, plugins, base tag and form targets are locked down.
 */
const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'" +
      (process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""),
    "style-src 'self' 'unsafe-inline'",
    `img-src ${src("'self'", "data:", "blob:", ...STORAGE, OSM_TILES)}`,
    "font-src 'self' data:",
    `connect-src ${src("'self'", ...STORAGE, OSM_SEARCH)}`,
    `frame-src ${src("'self'", ...STORAGE, ...ONEDRIVE_FRAME_ORIGINS)}`,
    `media-src ${src("'self'", ...STORAGE)}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
    "upgrade-insecure-requests",
  ].join("; "),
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

function withSecurityHeaders(res: NextResponse) {
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    res.headers.set(key, value);
  }
  return res;
}

/**
 * Edge-side pre-check of the NextAuth session: the JWT must decrypt with
 * NEXTAUTH_SECRET, be unexpired and name a user. Revocation (sessionVersion,
 * deactivated accounts) needs the database, so the authoritative check stays in
 * the admin layout, pages and server actions (lib/session.ts).
 */
async function hasValidSession(req: NextRequest): Promise<boolean> {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret || secret.length < 32) return false;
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

  // The login page moved to /login (NextAuth); keep the old address working.
  if (pathname === "/admin/login") {
    return withSecurityHeaders(NextResponse.redirect(new URL(LOGIN_PATH, req.url)));
  }

  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    if (!(await hasValidSession(req))) {
      const loginUrl = new URL(LOGIN_PATH, req.url);
      loginUrl.searchParams.set("callbackUrl", `${pathname}${req.nextUrl.search}`);
      return withSecurityHeaders(NextResponse.redirect(loginUrl));
    }
  }

  return withSecurityHeaders(NextResponse.next());
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|images/|.*\\.(?:png|jpg|jpeg|webp|avif|svg|ico|gif|woff2?)$).*)",
  ],
};
