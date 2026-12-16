import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { downloadName, safeDocumentName, sha256Hex, sniffDocumentType } from "@/modules/registry/document-files";
import {
  CATEGORY_FLOOR,
  DOCUMENT_CATEGORIES,
  FILE_FIELD_CATEGORIES,
  MAX_DOCUMENT_BYTES,
  RECORD_DEFAULT_CATEGORY,
  RECORD_DOCUMENT_CATEGORIES,
  RECORD_KINDS,
  RECORD_SECTION,
  classesOf,
  currentDocuments,
  fileFieldState,
  parseRecordRef,
  recordRef,
} from "@/modules/registry/document-rules";
import { retentionOver } from "@/modules/registry/documents";
import { recordDocumentStates, sectionRecordPending, type RecordDocument } from "@/modules/registry/record-documents";
import { sectionsOfChange } from "@/modules/registry/sections";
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
  const source = (path: string) => readFileSync(join(process.cwd(), "src/app/admin/(protected)", path), "utf8");
  const shared = source("_registry/open-file.ts");
  assert.match(shared, /await getSessionUserId\(\)/);
  assert.match(shared, /await open\(\{ userId \}/);
  assert.match(shared, /"Cache-Control": "no-store"/);
  // The letters' files and the minutes' open the same way (increments 12b1, 12b2).
  for (const [path, service] of [
    ["members/[id]/documents/[documentId]/route.ts", "openDocument"],
    ["letters/files/[fileId]/route.ts", "openLetterFile"],
    ["meetings/files/[fileId]/route.ts", "openMeetingFile"],
  ]) {
    const route = source(path);
    assert.match(route, new RegExp(`return openFile\\(req, [^\\n]*\\(actor, inline\\) =>\\s*${service}\\(actor, `), path);
    assert.doesNotMatch(route + shared, /@\/lib\/prisma|prisma\.|@\/lib\/r2/, "no database or storage access of its own");
  }
  // Every link to a register's file is a plain one: opened in a new tab, no prefetching, no Referer.
  const parts = source("_registry/register-parts.tsx");
  assert.equal([...parts.matchAll(/<a href=\{[^>]*rel="noopener noreferrer"/g)].length, 2);
  assert.doesNotMatch(parts, /next\/link/);
  for (const page of ["letters/[place]/[id]/page.tsx", "letters/[place]/new/page.tsx", "letters/letter-form.tsx", "meetings/[place]/[id]/page.tsx"]) {
    assert.doesNotMatch(source(page), /<(?:a|Link)\b[^>]*\/files\//, `${page} links to a file only through FileLinks`);
  }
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

test("current documents: not withdrawn, not purged, not replaced by a live newer scan", () => {
  const at = new Date("2026-12-01T10:00:00Z");
  const row = (id: string, replacesId: string | null = null, o: { withdrawn?: boolean; purged?: boolean } = {}) => ({
    id,
    replacesId,
    withdrawnAt: o.withdrawn ? at : null,
    purgedAt: o.purged ? at : null,
  });
  const ids = (rows: ReturnType<typeof row>[]) => currentDocuments(rows).map((r) => r.id);
  assert.deepEqual(ids([row("a"), row("b", "a")]), ["b"], "replaced");
  assert.deepEqual(ids([row("a"), row("b", "a", { withdrawn: true })]), ["a"], "a withdrawn replacement makes the older one current again");
  assert.deepEqual(ids([row("a", null, { purged: true }), row("c", null, { withdrawn: true }), row("d")]), ["d"]);
  assert.deepEqual(ids([row("a"), row("b", "a"), row("c", "b")]), ["c"], "a chain of newer scans");
});

test("a file field's state: a value unless all were rejected; verified once none is pending", () => {
  const of = (...statuses: ("PENDING" | "VERIFIED" | "REJECTED")[]) => fileFieldState(statuses.map((reviewStatus) => ({ reviewStatus })));
  assert.deepEqual(of(), { state: "none", hasValue: false });
  assert.deepEqual(of("PENDING"), { state: "pending", hasValue: true });
  assert.deepEqual(of("VERIFIED", "PENDING"), { state: "pending", hasValue: true });
  assert.deepEqual(of("VERIFIED", "REJECTED"), { state: "verified", hasValue: true });
  assert.deepEqual(of("REJECTED", "REJECTED"), { state: "rejected", hasValue: false });
  // The identity bundle is the core field's alone: the troop's file fields take any other category.
  assert.deepEqual([...FILE_FIELD_CATEGORIES].sort(), DOCUMENT_CATEGORIES.filter((c) => c !== "IDENTITY_BUNDLE").sort());
});

test("a file field's documents are linked from its section and the verification page with full page loads", () => {
  // The documents page's security policy is set on a full load only (middleware): never a client-side <Link>.
  for (const file of ["src/app/admin/(protected)/_registry/custom-fields-block.tsx", "src/app/admin/(protected)/members/[id]/verification/page.tsx"]) {
    const src = readFileSync(join(process.cwd(), file), "utf8");
    assert.match(src, /<a href=\{`\/admin\/members\/\$\{\w+\}\/documents\?field=\$\{encodeURIComponent\(/, file);
    assert.doesNotMatch(src, /<Link[^>]*documents/, file);
  }
  // The section block shows a document's state and dates, never its title or file name.
  const block = readFileSync(join(process.cwd(), "src/app/admin/(protected)/_registry/custom-fields-block.tsx"), "utf8");
  assert.doesNotMatch(block, /originalName|\.title\b/);
});

test("the file fields migrations: the enum value alone first, then rules in the database with fixed search paths", () => {
  const dir = (name: string) => readFileSync(join(process.cwd(), `prisma/migrations/${name}/migration.sql`), "utf8");
  const a = dir("20261209210000_field_type_file");
  // A new enum value can't be used in the transaction that adds it.
  assert.deepEqual(a.split("\n").filter((l) => l.trim() && !l.trim().startsWith("--")), [`ALTER TYPE "FieldDataType" ADD VALUE 'FILE';`]);
  const b = dir("20261209210100_file_fields");
  const replaced = [...b.matchAll(/CREATE (?:OR REPLACE )?FUNCTION (rf_\w+)\(/g)].map((m) => m[1]);
  assert.deepEqual(replaced.sort(), [
    "rf_document_floor",
    "rf_document_upload_guard",
    "rf_field_definition_guard",
    "rf_field_version_guard",
    "rf_member_document_guard",
    "rf_section_review_guard",
  ]);
  // CREATE OR REPLACE resets a function's settings: every one is pinned again.
  for (const f of replaced) assert.match(b, new RegExp(`ALTER FUNCTION ${f}\\([^)]*\\)\\s+SET search_path = public, pg_temp;`), f);
  // Nothing is dropped or deleted; the only updates link the identity bundles to the identity PDF.
  assert.doesNotMatch(b, /^\s*(DROP|DELETE|TRUNCATE)\b/im);
  const updates = [...b.matchAll(/^UPDATE "(\w+)" SET ([^\n]+)/gm)].map((m) => [m[1], m[2]]);
  assert.deepEqual(updates.map(([t]) => t).sort(), ["DocumentUpload", "MemberDocument"]);
  for (const [, set] of updates) assert.match(set, /^"fieldId" = 'fd_member_identityDocument' WHERE "category" = 'IDENTITY_BUNDLE'/);
  // Both document a rollback.
  for (const sql of [a, b]) assert.match(sql, /[Rr]ollback/);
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

// ---------------------------------------------------------------- records (5c)

const migration5c = () => readFileSync(join(process.cwd(), "prisma/migrations/20261210120000_record_documents/migration.sql"), "utf8");

test("a record's document: any category but identity and medical; each kind's section is the one its record's edits change", () => {
  assert.deepEqual([...RECORD_DOCUMENT_CATEGORIES].sort(), DOCUMENT_CATEGORIES.filter((c) => c !== "IDENTITY_BUNDLE" && c !== "MEDICAL").sort());
  for (const kind of RECORD_KINDS) {
    assert.ok((RECORD_DOCUMENT_CATEGORIES as readonly string[]).includes(RECORD_DEFAULT_CATEGORY[kind]), kind);
    // At least personal, as every category the record's document may have.
    assert.equal(CATEGORY_FLOOR[RECORD_DEFAULT_CATEGORY[kind]], "PERSONAL", kind);
  }
  // The same section as the record's own audited changes (sections.ts); an appointment's: none.
  const audited: Record<string, string> = {
    RANK: "member.rank",
    DEGREE: "member.degree",
    COURSE: "member.course",
    STUDY: "member.study",
    WOOD_BADGE: "member.wood_badge",
    LEADERSHIP_BODY: "member.leadership_body",
    EXTERNAL_POSITION: "member.external_position",
    TASK: "member.task",
    APPOINTMENT: "appointment",
  };
  for (const kind of RECORD_KINDS) {
    const section = RECORD_SECTION[kind];
    assert.deepEqual(sectionsOfChange(`${audited[kind]}.${kind === "APPOINTMENT" ? "create" : "add"}`, {}), section ? [section] : [], kind);
  }
  // The database: the same kinds (the enum) and the same sections (rf_record_section()).
  const sql = migration5c();
  const values = /CREATE TYPE "DocumentRecordKind" AS ENUM \(([^)]*)\)/.exec(sql)![1].match(/'(\w+)'/g)!.map((v) => v.slice(1, -1));
  assert.deepEqual(values, [...RECORD_KINDS]);
  const body = /FUNCTION rf_record_section[\s\S]*?\$\$([\s\S]*?)\$\$/.exec(sql)![1];
  const inDb = Object.fromEntries([...body.matchAll(/WHEN '(\w+)' THEN '(\w+)'/g)].map((m) => [m[1], m[2]]));
  assert.deepEqual(inDb, Object.fromEntries(RECORD_KINDS.filter((k) => RECORD_SECTION[k]).map((k) => [k, RECORD_SECTION[k]])));
  assert.match(readFileSync(join(process.cwd(), "prisma/schema.prisma"), "utf8"), new RegExp(`enum DocumentRecordKind \\{\\s*${RECORD_KINDS.join("\\s+")}\\s*\\}`));
});

test("a record named in a link: KIND:id, nothing else", () => {
  assert.deepEqual(parseRecordRef(recordRef("WOOD_BADGE", "cmabc123")), { kind: "WOOD_BADGE", id: "cmabc123" });
  assert.deepEqual(parseRecordRef("APPOINTMENT:a_b-1"), { kind: "APPOINTMENT", id: "a_b-1" });
  for (const bad of ["RANK", "RANK:", ":x", "rank:x", "FIELD:x", "RANK:a b", "RANK:a:b", "RANK:x/../y", `RANK:${"x".repeat(65)}`, ["RANK:x"], null, undefined, 7]) {
    assert.equal(parseRecordRef(bad), null, String(bad));
  }
});

test("each record's documents: their state among those the reader may see; a section waits for its open records' pending ones", () => {
  const d = (id: string, kind: RecordDocument["kind"], recordId: string, reviewStatus: RecordDocument["reviewStatus"], sensitivity: RecordDocument["sensitivity"] = "PERSONAL"): RecordDocument => ({
    id,
    kind,
    recordId,
    ref: recordRef(kind, recordId),
    sensitivity,
    reviewStatus,
  });
  const docs = [
    d("1", "RANK", "r1", "VERIFIED"),
    d("2", "RANK", "r1", "PENDING"),
    d("3", "WOOD_BADGE", "w1", "REJECTED"),
    d("4", "TASK", "t1", "PENDING", "RESTRICTED"),
    d("5", "APPOINTMENT", "a1", "PENDING"),
    d("6", "COURSE", "c1", "PENDING"),
  ];
  const states = recordDocumentStates(docs, (s) => s === "PERSONAL");
  assert.deepEqual(states.get("RANK:r1"), { state: "pending", count: 2 });
  assert.deepEqual(states.get("WOOD_BADGE:w1"), { state: "rejected", count: 1 });
  assert.equal(states.get("TASK:t1"), undefined, "a restricted scan, for a reader of personal data only");
  // c1 was removed: its pending document doesn't hold the section back; appointments belong to none.
  const open = new Set(["RANK:r1", "WOOD_BADGE:w1", "TASK:t1", "APPOINTMENT:a1"]);
  assert.deepEqual(sectionRecordPending(docs, open, "scouting").map((x) => x.id), ["2", "4"]);
  assert.deepEqual(sectionRecordPending(docs, open, "leadership"), []);
  assert.deepEqual(sectionRecordPending(docs, open, "personal"), []);
});

test("the record documents migration: additive, its rules in the database with fixed search paths, every earlier rule kept", () => {
  const sql = migration5c();
  const functions = [...sql.matchAll(/CREATE (?:OR REPLACE )?FUNCTION (rf_\w+)\(/g)].map((m) => m[1]);
  assert.deepEqual(functions.sort(), ["rf_document_record_open", "rf_document_upload_guard", "rf_member_document_guard", "rf_record_section", "rf_section_review_guard"]);
  for (const f of functions) assert.match(sql, new RegExp(`ALTER FUNCTION ${f}\\([^)]*\\)\\s+SET search_path = public, pg_temp;`), f);
  // Nothing is dropped, updated or deleted; only the two document tables change.
  assert.doesNotMatch(sql, /^\s*(DROP|UPDATE|DELETE|TRUNCATE|INSERT)\b/im);
  const altered = [...sql.matchAll(/^ALTER TABLE (?:public\.)?"(\w+)"/gm)].map((m) => m[1]);
  assert.deepEqual([...new Set(altered)].sort(), ["DocumentUpload", "MemberDocument"]);
  // The replaced guards still raise everything 5b's did (and the record rule).
  const before = readFileSync(join(process.cwd(), "prisma/migrations/20261209210100_file_fields/migration.sql"), "utf8");
  const bodyOf = (text: string, f: string) => new RegExp(`CREATE OR REPLACE FUNCTION ${f}\\(\\)[\\s\\S]*?END \\$\\$;`).exec(text)![0];
  const codes = (text: string) => new Set([...text.matchAll(/'(RF_[A-Z_]+)/g)].map((m) => m[1]));
  for (const f of ["rf_member_document_guard", "rf_document_upload_guard", "rf_section_review_guard"]) {
    const now = codes(bodyOf(sql, f));
    for (const code of codes(bodyOf(before, f))) assert.ok(now.has(code), `${f} still raises ${code}`);
  }
  assert.ok(codes(bodyOf(sql, "rf_member_document_guard")).has("RF_DOCUMENT_RECORD"));
  assert.ok(codes(bodyOf(sql, "rf_document_upload_guard")).has("RF_DOCUMENT_RECORD"));
  // The link is part of what never changes, on documents and uploads alike.
  for (const f of ["rf_member_document_guard", "rf_document_upload_guard"]) {
    assert.match(bodyOf(sql, f), /OLD\."recordKind", OLD\."recordId"\)/, f);
  }
  assert.match(sql, /[Rr]ollback/);
});

test("a record's documents are linked from the scouting and member pages with full page loads, never on the member's own page", () => {
  const src = (file: string) => readFileSync(join(process.cwd(), file), "utf8");
  const component = src("src/app/admin/(protected)/_registry/record-documents.tsx");
  assert.match(component, /<a href=\{href\}/);
  assert.match(component, /documents\?record=\$\{encodeURIComponent\(/);
  assert.doesNotMatch(component, /<Link|originalName|\.title\b/);
  for (const page of ["src/app/admin/(protected)/members/[id]/scouting/page.tsx", "src/app/admin/(protected)/members/[id]/page.tsx"]) {
    assert.match(src(page), /<RecordDocuments/, page);
    assert.doesNotMatch(src(page), /<Link[^>]*documents/, page);
  }
  // حسابي: the member's own pages show no documents (D91).
  const myAccount = src("src/modules/registry/screens.ts").split("export async function getMyAccount")[1].split("\nexport ")[0];
  assert.match(myAccount, /loadScoutingSections\(db, user\.memberId, false\)/);
  assert.doesNotMatch(myAccount, /RecordDocument|recordDocument|memberDocument/);
  assert.doesNotMatch(src("src/modules/registry/scouting-screens.ts").split("export async function loadScoutingSections")[1].split("\nexport ")[0], /ocument/);
});
