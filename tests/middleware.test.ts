import { test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { encode } from "next-auth/jwt";
import { middleware } from "@/middleware";
import { SESSION_COOKIE_NAME, safeCallbackPath } from "@/lib/session-constants";

const SECRET = process.env.NEXTAUTH_SECRET!;

// The system's pages are served on its own host, the public website on www (lib/hosts.ts).
const SYSTEM = "https://mis.rawdamuslimscout.org";
const SITE = "https://www.rawdamuslimscout.org";

const request = (path: string, cookie?: string, origin = SYSTEM, method = "GET") =>
  new NextRequest(`${origin}${path}`, {
    method,
    headers: cookie ? { cookie: `${SESSION_COOKIE_NAME}=${cookie}` } : {},
  });

const loginRedirect = (res: Response) => {
  if (res.status < 300 || res.status >= 400) return null;
  const url = new URL(res.headers.get("location")!);
  return url.pathname === "/login" ? url : null;
};

const sessionToken = (claims: Record<string, unknown>, secret = SECRET, maxAge = 3600) =>
  encode({ token: claims, secret, maxAge });

test("admin pages without a session redirect to /login and remember where to return", async () => {
  const url = loginRedirect(await middleware(request("/admin")));
  assert.ok(url);
  assert.equal(url.searchParams.get("callbackUrl"), "/admin");
  const deep = loginRedirect(await middleware(request("/admin/org-people?q=1")));
  assert.equal(deep?.searchParams.get("callbackUrl"), "/admin/org-people?q=1");
});

test("a forged, foreign-secret or malformed session token does not pass", async () => {
  assert.ok(loginRedirect(await middleware(request("/admin/org-people", "x"))));
  const foreign = await sessionToken({ uid: "clxadmin0000000000000001", sv: 1 }, "another-secret-another-secret-another-0000");
  assert.ok(loginRedirect(await middleware(request("/admin/faqs", foreign))));
  const valid = await sessionToken({ uid: "clxadmin0000000000000001", sv: 1 });
  const tampered = valid.slice(0, -4) + (valid.endsWith("AAAA") ? "BBBB" : "AAAA");
  assert.ok(loginRedirect(await middleware(request("/admin/faqs", tampered))));
});

test("an expired session token or one without a user id does not pass", async () => {
  // NextAuth v4 decodes with a 15 s clock tolerance, so expire it well beyond that.
  const expired = await sessionToken({ uid: "clxadmin0000000000000001", sv: 1 }, SECRET, -3600);
  assert.ok(loginRedirect(await middleware(request("/admin", expired))));
  const anonymous = await sessionToken({ sv: 1 });
  assert.ok(loginRedirect(await middleware(request("/admin", anonymous))));
});

test("a valid NextAuth session token passes; public pages never need one", async () => {
  const token = await sessionToken({ uid: "clxadmin0000000000000001", sv: 1 });
  assert.equal((await middleware(request("/admin/faqs", token))).headers.get("location"), null);
  assert.equal((await middleware(request("/", undefined, SITE))).headers.get("location"), null);
  assert.equal((await middleware(request("/login"))).headers.get("location"), null);
  assert.equal((await middleware(request("/administration-is-not-admin", undefined, SITE))).headers.get("location"), null);
});

test("the old /admin/login address forwards to /login", async () => {
  const res = await middleware(request("/admin/login"));
  assert.equal(new URL(res.headers.get("location")!).pathname, "/login");
});

test("callbackUrl only ever returns to a same-site admin path (no open redirect)", () => {
  assert.equal(safeCallbackPath("/admin/members?q=1"), "/admin/members?q=1");
  assert.equal(safeCallbackPath(null), "/admin");
  const site = "https://www.rawdamuslimscout.org";
  for (const bad of ["https://evil.example/admin", "//evil.example/admin", "/\\evil.example", "/blog", "/admin\\..\\x", "javascript:alert(1)", "/admin@evil.example", " /admin", "/admin/../blog"]) {
    const resolved = new URL(safeCallbackPath(bad), site);
    assert.equal(resolved.origin, site, bad);
    assert.ok(resolved.pathname.startsWith("/admin"), bad);
  }
});

test("security headers are set and remote sources are not wildcarded", async () => {
  const res = await middleware(request("/", undefined, SITE));
  const csp = res.headers.get("content-security-policy") ?? "";
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-ancestors 'self'/);
  for (const directive of ["img-src", "connect-src", "frame-src", "media-src"]) {
    const value = csp.split(";").find((d) => d.trim().startsWith(directive)) ?? "";
    assert.ok(!/\shttps:(\s|$)/.test(value), `${directive} must not allow every https: origin`);
  }
  // OneDrive is allowed as a frame (library previews) and nowhere else.
  const directive = (name: string) => csp.split(";").find((d) => d.trim().startsWith(name)) ?? "";
  assert.match(directive("frame-src"), /https:\/\/onedrive\.live\.com/);
  for (const name of ["script-src", "connect-src", "img-src", "default-src"]) {
    assert.ok(!/onedrive|1drv/.test(directive(name)), `${name} must not allow OneDrive`);
  }
  // Public uploads: the R2 public domain (and the legacy bucket until migrated); never the private R2 API.
  for (const name of ["img-src", "media-src", "frame-src", "connect-src"]) {
    assert.match(directive(name), /https:\/\/media\.example\.org/, name);
    assert.ok(!/r2\.cloudflarestorage\.com/.test(directive(name)), `${name} must not allow the R2 API endpoint`);
  }
  assert.ok(res.headers.get("strict-transport-security"));
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
});

test("only the pages with an upload form, signed in, may send files to R2's API (presigned upload)", async () => {
  const session = await sessionToken({ uid: "clxadmin0000000000000001", sv: 1 });
  const directive = (res: Response, name: string) =>
    (res.headers.get("content-security-policy") ?? "").split(";").find((d) => d.trim().startsWith(name)) ?? "";
  const api = "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com";
  const page = await middleware(request("/admin/members/clxmember000000000000001/documents", session));
  assert.equal(page.status, 200);
  assert.ok(directive(page, "connect-src").split(" ").includes(api), "connect-src allows the account's R2 API");
  for (const name of ["img-src", "media-src", "frame-src", "default-src", "script-src"]) {
    assert.ok(!/r2\.cloudflarestorage\.com/.test(directive(page, name)), `${name} must not allow the R2 API endpoint`);
  }
  // A register's new letter, minutes or cash book entry, and each of them (increments 12b1, 12b2, 12c1).
  for (const path of ["/admin/meetings/troop/new", "/admin/meetings/unit-clxunit01/clxmeeting01", "/admin/meetings/group-clxgroup01/new", "/admin/letters/troop/new", "/admin/letters/unit-clxunit01/new", "/admin/letters/unit-clxunit01/clxletter01", "/admin/letters/group-clxgroup01/clxletter01", "/admin/funds/troop/new", "/admin/funds/unit-clxunit01/clxentry01", "/admin/funds/group-clxgroup01/new"]) {
    const letter = await middleware(request(path, session));
    assert.ok(directive(letter, "connect-src").split(" ").includes(api), path);
    assert.ok(!/r2\.cloudflarestorage\.com/.test(directive(letter, "img-src")), path);
  }
  // Anywhere else, and without a session, the API stays out of the policy.
  for (const res of [
    await middleware(request("/admin/letters", session)),
    await middleware(request("/admin/meetings", session)),
    await middleware(request("/admin/meetings/troop", session)),
    await middleware(request("/admin/meetings/files/clxfile01", session)),
    await middleware(request("/admin/letters/troop", session)),
    await middleware(request("/admin/letters/files/clxfile01", session)),
    await middleware(request("/admin/letters/troop/new")),
    await middleware(request("/admin/funds", session)),
    await middleware(request("/admin/funds/troop", session)),
    await middleware(request("/admin/funds/unit-clxunit01/report", session)),
    await middleware(request("/admin/funds/unit-clxunit01/report/", session)),
    await middleware(request("/admin/funds/group-clxgroup01/year", session)),
    await middleware(request("/admin/funds/troop/dues", session)),
    await middleware(request("/admin/funds/unit-clxunit01/dues/", session)),
    await middleware(request("/admin/funds/unit-clxunit01/dues/new", session)),
    await middleware(request("/admin/funds/troop/dues/clxplan01", session)),
    await middleware(request("/admin/funds/unit-clxunit01/dues/clxplan01/clxmember01", session)),
    await middleware(request("/admin/funds/group-clxgroup01/transfer", session)),
    await middleware(request("/admin/funds/files/clxfile01", session)),
    await middleware(request("/admin/funds/troop/new")),
    await middleware(request("/admin/members/clxmember000000000000001", session)),
    await middleware(request("/admin/members/clxmember000000000000001/documents/clxdoc0000000000000000001", session)),
    await middleware(request("/admin/documents", session)),
    await middleware(request("/admin/members/clxmember000000000000001/documents")),
    await middleware(request("/", undefined, SITE)),
  ]) {
    assert.ok(!/r2\.cloudflarestorage\.com/.test(res.headers.get("content-security-policy") ?? ""));
  }
  // EU-jurisdiction buckets live behind their own endpoint: the policy follows it.
  const saved = process.env.R2_JURISDICTION;
  try {
    process.env.R2_JURISDICTION = "eu";
    const eu = await middleware(request("/admin/members/clxmember000000000000001/documents", session));
    assert.ok(directive(eu, "connect-src").split(" ").includes("https://0123456789abcdef0123456789abcdef.eu.r2.cloudflarestorage.com"));
    process.env.R2_JURISDICTION = "xx"; // misconfigured: no storage origin at all, never a wildcard
    const bad = await middleware(request("/admin/members/clxmember000000000000001/documents", session));
    assert.ok(!/cloudflarestorage|\*/.test(directive(bad, "connect-src")));
  } finally {
    process.env.R2_JURISDICTION = saved;
  }
});

test("middleware and sign-in use the same secret rule: a weak NEXTAUTH_SECRET admits no one", async () => {
  const token = await sessionToken({ uid: "clxadmin0000000000000001", sv: 1 });
  const saved = process.env.NEXTAUTH_SECRET;
  try {
    process.env.NEXTAUTH_SECRET = "too-short-secret";
    assert.ok(loginRedirect(await middleware(request("/admin", token))));
  } finally {
    process.env.NEXTAUTH_SECRET = saved;
  }
});

test("the public website sends the system's pages to its own host, path and query kept", async () => {
  for (const origin of [SITE, "https://rawdamuslimscout.org"]) {
    for (const path of ["/admin", "/admin/members?q=1&unit=x", "/login?callbackUrl=%2Fadmin%2Fme", "/activate", "/api/auth/session", "/admin/login"]) {
      for (const method of ["GET", "HEAD"]) {
        const res = await middleware(request(path, undefined, origin, method));
        assert.equal(res.status, 307, `${method} ${origin}${path}`);
        assert.equal(res.headers.get("location"), `${SYSTEM}${path}`);
      }
    }
  }
  // Even with a valid session: the cookie belongs to the system's host, never to www.
  const token = await sessionToken({ uid: "clxadmin0000000000000001", sv: 1 });
  assert.equal((await middleware(request("/admin/members", token, SITE))).headers.get("location"), `${SYSTEM}/admin/members`);
  // Its own pages stay, and aren't marked noindex.
  for (const path of ["/", "/about", "/news/abc?type=1", "/api/news", "/administration-is-not-admin", "/sitemap.xml", "/robots.txt"]) {
    const res = await middleware(request(path, undefined, SITE));
    assert.equal(res.headers.get("location"), null, path);
    assert.equal(res.headers.get("x-robots-tag"), null, path);
  }
});

test("the system's host serves only the system: its home is the admin area, the website's pages go to www", async () => {
  const home = await middleware(request("/"));
  assert.equal(home.status, 307);
  assert.equal(home.headers.get("location"), `${SYSTEM}/admin`);
  for (const path of ["/about", "/news/abc?type=1", "/api/news", "/sitemap.xml", "/administration-is-not-admin", "/scout-letters/scout-letters.zip"]) {
    const res = await middleware(request(path));
    assert.equal(res.status, 307, path);
    assert.equal(res.headers.get("location"), `${SITE}${path}`);
  }
  // Its pages are served here: sign-in, activation, NextAuth, and the admin area (behind the session check).
  for (const path of ["/login", "/activate", "/api/auth/csrf"]) {
    assert.equal((await middleware(request(path))).headers.get("location"), null, path);
  }
  const signIn = loginRedirect(await middleware(request("/admin/members")));
  assert.equal(signIn?.origin, SYSTEM);
});

test("the system is never indexed: robots.txt disallows everything and every response says noindex", async () => {
  const robots = await middleware(request("/robots.txt"));
  assert.equal(robots.status, 200);
  assert.equal(await robots.text(), "User-agent: *\nDisallow: /\n");
  assert.match(robots.headers.get("content-type") ?? "", /^text\/plain/);
  const token = await sessionToken({ uid: "clxadmin0000000000000001", sv: 1 });
  for (const res of [
    robots,
    await middleware(request("/login")),
    await middleware(request("/admin")),
    await middleware(request("/admin/members", token)),
    await middleware(request("/about")),
    await middleware(request("/contact", undefined, SYSTEM, "POST")),
  ]) {
    assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow");
    assert.ok(res.headers.get("content-security-policy"), "security headers on every response");
  }
});

test("a form or action sent to the wrong host is refused, never forwarded", async () => {
  for (const [origin, path] of [
    [SITE, "/api/auth/callback/credentials"],
    [SITE, "/api/auth/signout"],
    [SITE, "/admin/members/clxmember000000000000001"],
    [SITE, "/activate"],
    [SYSTEM, "/contact"],
    [SYSTEM, "/join"],
  ]) {
    const res = await middleware(request(path, undefined, origin, "POST"));
    assert.equal(res.status, 404, `${origin}${path}`);
    assert.equal(res.headers.get("location"), null);
  }
  // On the right host they go through.
  assert.equal((await middleware(request("/contact", undefined, SITE, "POST"))).status, 200);
  assert.equal((await middleware(request("/api/auth/callback/credentials", undefined, SYSTEM, "POST"))).status, 200);
});

test("any other host serves everything as before (local development, Vercel previews)", async () => {
  for (const origin of ["http://localhost:3000", "https://rawdawebsite-git-feature-x.vercel.app"]) {
    const signIn = loginRedirect(await middleware(request("/admin/members", undefined, origin)));
    assert.equal(signIn?.origin, origin);
    for (const path of ["/", "/about", "/login", "/robots.txt"]) {
      const res = await middleware(request(path, undefined, origin));
      assert.equal(res.headers.get("location"), null, `${origin}${path}`);
      assert.equal(res.headers.get("x-robots-tag"), null);
    }
  }
});
