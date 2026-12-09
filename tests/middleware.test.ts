import { test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { encode } from "next-auth/jwt";
import { middleware } from "@/middleware";
import { SESSION_COOKIE_NAME, safeCallbackPath } from "@/lib/session-constants";

const SECRET = process.env.NEXTAUTH_SECRET!;

const request = (path: string, cookie?: string) =>
  new NextRequest(`https://www.rawdamuslimscout.org${path}`, {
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
  assert.equal((await middleware(request("/"))).headers.get("location"), null);
  assert.equal((await middleware(request("/login"))).headers.get("location"), null);
  assert.equal((await middleware(request("/administration-is-not-admin"))).headers.get("location"), null);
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
  const res = await middleware(request("/"));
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

test("only a member's documents page, signed in, may send files to R2's API (presigned upload)", async () => {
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
  // Anywhere else, and without a session, the API stays out of the policy.
  for (const res of [
    await middleware(request("/admin/members/clxmember000000000000001", session)),
    await middleware(request("/admin/members/clxmember000000000000001/documents/clxdoc0000000000000000001", session)),
    await middleware(request("/admin/documents", session)),
    await middleware(request("/admin/members/clxmember000000000000001/documents")),
    await middleware(request("/")),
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
