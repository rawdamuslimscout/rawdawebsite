import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { downloadName, safeDocumentName, sha256Hex, sniffDocumentType } from "@/modules/registry/document-files";
import { CATEGORY_FLOOR, DOCUMENT_CATEGORIES, MAX_DOCUMENT_BYTES, classesOf } from "@/modules/registry/document-rules";
import { retentionOver } from "@/modules/registry/documents";
import { getObjectBytes, ObjectTooLargeError, presignedGetUrl, presignedPutUrl, resetR2ConfigForTests } from "@/lib/r2";

// Increment 5a: what a member document may be, and how it reaches the private
// bucket. tests/setup.cjs: fake R2 account, private bucket rf-private-test.

const API = "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com";
const UUID = "a8515b4f-1baf-4e57-8ef1-9ce367d05b1e";
const bytes = (...b: number[]) => new Uint8Array(b);
const text = (s: string) => new TextEncoder().encode(s);

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  process.env.R2_ENDPOINT = "";
  resetR2ConfigForTests();
});

test("a document's type comes from its first bytes, never its name: PDF, JPEG, PNG, WebP only", () => {
  assert.equal(sniffDocumentType(text("%PDF-1.7\n...")), "application/pdf");
  assert.equal(sniffDocumentType(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0)), "image/jpeg");
  assert.equal(sniffDocumentType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0)), "image/png");
  assert.equal(sniffDocumentType(text("RIFF\0\0\0\0WEBPVP8 ")), "image/webp");
  for (const bad of [
    text("<html><script>alert(1)</script>"),
    text("  %PDF-1.7"), // a PDF signature that isn't at the start
    text("GIF89a"),
    text("RIFF\0\0\0\0WAVEfmt "),
    text("PK\u0003\u0004"), // zip / docx
    bytes(0xff, 0xd8), // truncated
    bytes(),
  ]) {
    assert.equal(sniffDocumentType(bad), null, new TextDecoder().decode(bad));
  }
});

test("names: no path, no control or direction-override characters, at most 255 characters", () => {
  assert.equal(safeDocumentName("C:\\\\Users\\\\x\\\\هوية.pdf"), "هوية.pdf");
  assert.equal(safeDocumentName("../../etc/passwd"), "passwd");
  assert.equal(safeDocumentName("invoice\u202Efdp.exe"), "invoicefdp.exe");
  assert.equal(safeDocumentName("a\u0000b\nc.pdf"), "abc.pdf");
  assert.equal(safeDocumentName("   "), "document");
  assert.equal([...safeDocumentName("ش".repeat(400) + ".pdf")].length, 255);
  // The download name carries the real type's extension.
  assert.equal(downloadName("شهادة.pdf", "application/pdf"), "شهادة.pdf");
  assert.equal(downloadName("scan.JPEG", "image/jpeg"), "scan.JPEG");
  assert.equal(downloadName("scan.pdf", "image/png"), "scan.png");
  assert.equal(downloadName("scan", "image/webp"), "scan.webp");
  assert.equal(sha256Hex(text("abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("classes: identity documents at least restricted, medical only health, the others any class but general", () => {
  assert.deepEqual(classesOf("IDENTITY_BUNDLE"), ["RESTRICTED", "HEALTH"]);
  assert.deepEqual(classesOf("MEDICAL"), ["HEALTH"]);
  for (const c of DOCUMENT_CATEGORIES.filter((c) => c !== "IDENTITY_BUNDLE" && c !== "MEDICAL")) {
    assert.deepEqual(classesOf(c), ["PERSONAL", "RESTRICTED", "HEALTH"], c);
    assert.equal(CATEGORY_FLOOR[c], "PERSONAL");
  }
  assert.equal(MAX_DOCUMENT_BYTES, 10 * 1024 * 1024);
  // The same floors as the database's CHECK.
  const sql = readFileSync(join(process.cwd(), "prisma/migrations/20261209180000_member_documents/migration.sql"), "utf8");
  assert.match(sql, /"category" <> 'IDENTITY_BUNDLE' OR "sensitivity" IN \('RESTRICTED', 'HEALTH'\)/);
  assert.match(sql, /"category" <> 'MEDICAL' OR "sensitivity" = 'HEALTH'/);
  assert.match(sql, /"sizeBytes" BETWEEN 1 AND 10485760/);
});

test("retention: medical documents may go 2 years after the membership ended, to the day", () => {
  const today = new Date("2026-12-09T15:00:00Z");
  assert.equal(retentionOver(null, today), false);
  assert.equal(retentionOver(new Date("2024-12-09T00:00:00Z"), today), true);
  assert.equal(retentionOver(new Date("2024-12-10T00:00:00Z"), today), false);
  assert.equal(retentionOver(new Date("2020-01-01T00:00:00Z"), today), true);
});

test("a browser upload URL: private bucket, 5 minutes, its type and length signed", async () => {
  const { url, headers } = await presignedPutUrl("private", `incoming/${UUID}`, { contentType: "application/pdf", contentLength: 1234 });
  const u = new URL(url);
  assert.equal(u.origin, API);
  assert.equal(u.pathname, `/rf-private-test/incoming/${UUID}`);
  assert.equal(u.searchParams.get("X-Amz-Expires"), "300");
  assert.equal(u.searchParams.get("X-Amz-SignedHeaders"), "content-length;content-type;host");
  assert.ok(u.searchParams.get("X-Amz-Signature"));
  assert.deepEqual(headers, { "Content-Type": "application/pdf" }, "the browser sets the length itself");
  await assert.rejects(presignedPutUrl("private", `incoming/${UUID}`, { contentType: "application/pdf", contentLength: 0 }), /Invalid upload length/);
  await assert.rejects(presignedPutUrl("private", "../x", { contentType: "application/pdf", contentLength: 1 }), /Invalid storage key/);

  // Opening in the browser: inline, with the stored type.
  const view = new URL(await presignedGetUrl("private", `members/m1/${UUID}.pdf`, { downloadName: "a.pdf", inline: true, contentType: "application/pdf" }));
  assert.match(view.searchParams.get("response-content-disposition") ?? "", /^inline; filename="a\.pdf"/);
  assert.equal(view.searchParams.get("response-content-type"), "application/pdf");
  assert.equal(view.searchParams.get("X-Amz-Expires"), "60");
});

test("reading an uploaded file back refuses more than allowed, by its declared length or while reading", async () => {
  const calls: string[] = [];
  let body = new Uint8Array(10);
  let declare = true;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init);
    calls.push(`${req.method} ${req.url}`);
    if (req.url.includes("missing")) return new Response(null, { status: 404 });
    return new Response(body, { status: 200, headers: declare ? { "content-length": String(body.byteLength) } : {} });
  }) as typeof fetch;

  assert.equal((await getObjectBytes("private", `incoming/${UUID}`, { maxBytes: 10 }))?.byteLength, 10);
  assert.match(calls[0], new RegExp(`^GET ${API}/rf-private-test/incoming/${UUID}`));
  assert.equal(await getObjectBytes("private", "incoming/missing", { maxBytes: 10 }), null);
  body = new Uint8Array(11);
  await assert.rejects(getObjectBytes("private", `incoming/${UUID}`, { maxBytes: 10 }), ObjectTooLargeError);
  declare = false;
  await assert.rejects(getObjectBytes("private", `incoming/${UUID}`, { maxBytes: 10 }), ObjectTooLargeError);
});

test("a stand-in storage server is accepted only on this machine", async () => {
  process.env.R2_ENDPOINT = "http://127.0.0.1:54400";
  resetR2ConfigForTests();
  assert.equal(new URL((await presignedPutUrl("private", `incoming/${UUID}`, { contentType: "image/png", contentLength: 1 })).url).origin, "http://127.0.0.1:54400");
  for (const bad of ["https://evil.example", "http://127.0.0.1.evil.example:80", "http://10.0.0.1:9000", "ftp://localhost", "http://localhost:1/path", "not a url"]) {
    process.env.R2_ENDPOINT = bad;
    resetR2ConfigForTests();
    await assert.rejects(presignedGetUrl("private", `members/m/${UUID}.pdf`), /R2_ENDPOINT/, bad);
  }
});

test("documents open through a route that checks the session and lets the service decide", () => {
  const route = readFileSync(join(process.cwd(), "src/app/admin/(protected)/members/[id]/documents/[documentId]/route.ts"), "utf8");
  assert.match(route, /await getSessionUserId\(\)/);
  assert.match(route, /openDocument\(\{ userId \}/);
  assert.doesNotMatch(route, /@\/lib\/prisma|prisma\.|@\/lib\/r2/, "no database or storage access of its own");
  assert.match(route, /"Cache-Control": "no-store"/);
  // The page links to it without prefetching (each opening is an audited access),
  // and without a Referer for the bucket (the middleware owns Referrer-Policy).
  const page = readFileSync(join(process.cwd(), "src/app/admin/(protected)/members/[id]/documents/page.tsx"), "utf8");
  assert.doesNotMatch(page, /<Link[^>]*documents\/\$\{/);
  const links = [...page.matchAll(/<a href=\{`?\$?\{?href[^>]*>/g)].map((m) => m[0]);
  assert.equal(links.length, 2);
  for (const a of links) assert.match(a, /rel="noopener noreferrer"/);
  // The upload form lives on that page only, and the page is always a full load:
  // its security policy alone lets the browser send files to storage (middleware).
  const ui = readFileSync(join(process.cwd(), "src/app/admin/(protected)/_registry/ui.tsx"), "utf8");
  assert.match(ui, /key: "documents"[^\n]*fullLoad: true/);
  assert.match(ui, /"fullLoad" in t \? \(\s*<a /);
  assert.match(page, /<DocumentUploadForm/);
});

test("the documents migration keeps every rule in the database, with fixed search paths and no API access", () => {
  const sql = readFileSync(join(process.cwd(), "prisma/migrations/20261209180000_member_documents/migration.sql"), "utf8");
  const functions = [...sql.matchAll(/CREATE FUNCTION (rf_\w+)\(/g)].map((m) => m[1]);
  assert.deepEqual(functions.sort(), ["rf_document_upload_guard", "rf_member_document_guard"]);
  for (const f of functions) assert.match(sql, new RegExp(`ALTER FUNCTION ${f}\\(\\)\\s+SET search_path = public, pg_temp;`), f);
  for (const table of ["MemberDocument", "DocumentUpload"]) assert.match(sql, new RegExp(`ALTER TABLE public."${table}" ENABLE ROW LEVEL SECURITY;`));
  // Additive only: nothing existing is altered, updated or dropped.
  assert.doesNotMatch(sql, /^\s*(DROP|UPDATE|DELETE|TRUNCATE)\b/im);
  const altered = [...sql.matchAll(/^ALTER TABLE (?:public\.)?"(\w+)"/gm)].map((m) => m[1]);
  assert.deepEqual([...new Set(altered)].sort(), ["DocumentUpload", "MemberDocument"]);
});
