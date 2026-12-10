import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { hostKind, isSystemPath, routeByHost } from "@/lib/hosts";
import { absoluteUrl, SITE_URL, SYSTEM_URL } from "@/lib/site";

const route = (host: string, path: string, method = "GET") => {
  const url = new URL(path, "https://placeholder.invalid");
  return routeByHost({ host, pathname: url.pathname, search: url.search, method });
};

test("hosts: the system's address, the website's two, and everything else", () => {
  for (const host of ["mis.rawdamuslimscout.org", "MIS.RawdaMuslimScout.org", "mis.rawdamuslimscout.org:443", "mis.rawdamuslimscout.org."]) {
    assert.equal(hostKind(host), "system", host);
  }
  for (const host of ["www.rawdamuslimscout.org", "rawdamuslimscout.org", "WWW.rawdamuslimscout.org:443"]) {
    assert.equal(hostKind(host), "public", host);
  }
  for (const host of ["localhost:3000", "rawdawebsite.vercel.app", "mis.rawdamuslimscout.org.evil.example", "evil-mis.rawdamuslimscout.org", "media.rawdamuslimscout.org", "", null, undefined]) {
    assert.equal(hostKind(host), "other", String(host));
  }
});

test("hosts: the system's paths are whole path segments", () => {
  for (const path of ["/admin", "/admin/", "/admin/members/x", "/login", "/login/", "/activate", "/api/auth", "/api/auth/callback/credentials"]) {
    assert.ok(isSystemPath(path), path);
  }
  for (const path of ["/", "/administration", "/admins", "/loginx", "/activated", "/api/authors", "/api/news", "/about/admin"]) {
    assert.ok(!isSystemPath(path), path);
  }
});

test("hosts: a redirect never leaves our two origins, whatever the path looks like", () => {
  for (const path of ["//evil.example", "//evil.example/admin", "/\\evil.example", "/%2F%2Fevil.example", "/@evil.example"]) {
    const result = routeByHost({ host: "mis.rawdamuslimscout.org", pathname: path, search: "", method: "GET" });
    assert.equal(result.action, "redirect", path);
    if (result.action === "redirect") assert.equal(new URL(result.location).origin, SITE_URL, path);
  }
  for (const path of ["/admin//evil.example", "/login/\\evil.example"]) {
    const result = routeByHost({ host: "www.rawdamuslimscout.org", pathname: path, search: "", method: "GET" });
    assert.equal(result.action, "redirect", path);
    if (result.action === "redirect") assert.equal(new URL(result.location).origin, SYSTEM_URL, path);
  }
});

test("hosts: the application's own assets load on both hosts; only reads are redirected", () => {
  assert.deepEqual(route("mis.rawdamuslimscout.org", "/_next/static/chunks/app.js"), { action: "serve" });
  assert.deepEqual(route("www.rawdamuslimscout.org", "/_next/static/chunks/app.js"), { action: "serve" });
  assert.deepEqual(route("mis.rawdamuslimscout.org", "/robots.txt"), { action: "robots" });
  for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
    assert.deepEqual(route("mis.rawdamuslimscout.org", "/about", method), { action: "not-found" }, method);
    assert.deepEqual(route("www.rawdamuslimscout.org", "/admin", method), { action: "not-found" }, method);
    assert.deepEqual(route("mis.rawdamuslimscout.org", "/admin", method), { action: "serve" }, method);
  }
  assert.deepEqual(route("mis.rawdamuslimscout.org", "/about", "head"), { action: "redirect", location: `${SITE_URL}/about` });
});

// Served on the system's host, "/" is the admin area: a link back to the website
// has to name it in full.
test("pages of the system link to the public website by its full address", () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.tsx?$/.test(name)) files.push(path);
    }
  };
  walk(join("src", "app", "admin"));
  walk(join("src", "app", "(auth)"));
  assert.ok(files.length > 20);
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    assert.ok(!/href=(\{\s*)?["'`]\/(#[^"'`]*)?["'`]/.test(source), `${file} links to "/"`);
    assert.ok(!/href=\{\s*config\.siteHref\s*\}/.test(source), `${file} links to a site page by a relative path`);
  }
  assert.equal(absoluteUrl("/#sections"), `${SITE_URL}/#sections`);
});
