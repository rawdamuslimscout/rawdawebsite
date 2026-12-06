import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { isOwnStorageUrl, removeFromStorage, storageObjectsToRemove, uploadToStorage } from "@/lib/storage";
import { presignedGetUrl, putObject, resetR2ConfigForTests } from "@/lib/r2";
import { optimizedImageUrl, thumbUrl } from "@/lib/image-url";

// tests/setup.cjs: R2 public domain https://media.example.org, buckets rf-public-test / rf-private-test.
const R2 = "https://media.example.org";
const API = "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com";
const LEGACY = "https://example-project.supabase.co/storage/v1/object/public/uploads";
const UUID = "a8515b4f-1baf-4e57-8ef1-9ce367d05b1e";

type Call = { method: string; url: string; headers: Headers };
const realFetch = globalThis.fetch;
let calls: Call[] = [];

function stubFetch(respond: (call: Call) => Response = () => new Response(null, { status: 200 })) {
  calls = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init);
    const call = { method: req.method, url: req.url, headers: req.headers };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
}
afterEach(() => {
  globalThis.fetch = realFetch;
});

const jpeg = (name: string, size = 64) => {
  const bytes = new Uint8Array(size);
  bytes.set([0xff, 0xd8, 0xff, 0xe0]);
  return new File([bytes], name, { type: "image/jpeg" });
};

test("R2 public URLs of upload shapes are ours; other hosts and the R2 API endpoint are not", () => {
  assert.equal(isOwnStorageUrl(`${R2}/news/${UUID}/full.jpg`), true);
  assert.equal(isOwnStorageUrl(`${R2}/library/${UUID}.pdf`), true);
  assert.equal(isOwnStorageUrl(`${LEGACY}/news/${UUID}/full.jpg`), true, "legacy URLs stay valid until migrated");
  for (const bad of [
    `https://media.example.org.evil.example/news/${UUID}/full.jpg`,
    `${API}/rf-public-test/news/${UUID}/full.jpg`,
    `${R2}/news/../secret.jpg`,
    `${R2}/news/%2e%2e/a.jpg`,
    `${R2}/a.jpg`,
    `${R2}/news/sub/dir/a.jpg`,
    `http://media.example.org/news/${UUID}/full.jpg`,
  ]) {
    assert.equal(isOwnStorageUrl(bad), false, bad);
  }
});

test("thumbnails and the image optimizer work the same on R2 as on the legacy bucket", () => {
  assert.equal(thumbUrl(`${R2}/gallery/${UUID}/full.jpg`), `${R2}/gallery/${UUID}/thumb.jpg`);
  assert.equal(thumbUrl(`${R2}/gallery/x-1.png`), `${R2}/gallery/x-1.thumb.jpg`);
  assert.equal(thumbUrl(`${R2}/library/${UUID}.pdf`), `${R2}/library/${UUID}.pdf`);
  assert.match(optimizedImageUrl(`${R2}/gallery/x-1.png`, 640), /^\/_next\/image\?url=https%3A%2F%2Fmedia\.example\.org/);
  assert.match(optimizedImageUrl(`${LEGACY}/gallery/x-1.png`, 640), /^\/_next\/image\?url=/);
  assert.equal(optimizedImageUrl("https://cdn.example.com/a.jpg", 640), "https://cdn.example.com/a.jpg");
});

test("cleanup lists R2 and legacy objects separately (with their thumbnails)", () => {
  assert.deepEqual(storageObjectsToRemove([`${R2}/gallery/${UUID}/full.jpg`, `${LEGACY}/news/x-1.jpg`]), [
    { provider: "r2", path: `gallery/${UUID}/full.jpg` },
    { provider: "r2", path: `gallery/${UUID}/thumb.jpg` },
    { provider: "supabase-legacy", path: "news/x-1.jpg" },
    { provider: "supabase-legacy", path: "news/x-1.thumb.jpg" },
  ]);
});

test("an image upload sends a signed PUT for the thumbnail, then the original, to the public bucket", async () => {
  stubFetch();
  const url = await uploadToStorage(jpeg("photo.jpg"), "news", jpeg("thumb.jpg", 32));
  assert.equal(calls.length, 2);
  const [thumb, full] = calls;
  for (const call of calls) {
    assert.equal(call.method, "PUT");
    assert.match(call.headers.get("authorization") ?? "", /^AWS4-HMAC-SHA256 Credential=test-access-key\/\d{8}\/auto\/s3\/aws4_request/);
    assert.equal(call.headers.get("cache-control"), "public, max-age=31536000, immutable");
    assert.equal(call.headers.get("content-type"), "image/jpeg");
  }
  const key = /\/rf-public-test\/news\/([0-9a-f-]{36})\/thumb\.jpg$/.exec(thumb.url);
  assert.ok(key, thumb.url);
  assert.ok(thumb.url.startsWith(`${API}/rf-public-test/`));
  assert.equal(full.url, `${API}/rf-public-test/news/${key[1]}/full.jpg`);
  assert.equal(url, `${R2}/news/${key[1]}/full.jpg`);
});

test("uploads are validated by content, not by name, before anything is sent", async () => {
  stubFetch();
  const fakeImage = new File([new TextEncoder().encode("<html>not an image</html>")], "x.jpg", { type: "image/jpeg" });
  await assert.rejects(uploadToStorage(fakeImage, "news"), /لا يطابق نوعه/);
  await assert.rejects(uploadToStorage(new File(["<svg/>"], "x.svg"), "news"), /غير مدعوم/);
  assert.equal(calls.length, 0);
  // Folder names are sanitised: no traversal or odd characters reach the key.
  stubFetch();
  await uploadToStorage(jpeg("a.jpg"), "../../etc");
  assert.match(calls[0].url, /\/rf-public-test\/etc\/[0-9a-f-]{36}\.jpg$/);
});

test("if the original fails to upload, its thumbnail is removed again and the admin gets a clear message", async () => {
  stubFetch((call) => new Response(null, { status: call.url.endsWith("/full.jpg") ? 500 : 200 }));
  await assert.rejects(uploadToStorage(jpeg("photo.jpg"), "news", jpeg("thumb.jpg", 32)), /تعذّر رفع الملف/);
  // thumbnail PUT, the original tried 3 times (2 bounded retries), then the thumbnail is deleted.
  assert.deepEqual(calls.map((c) => `${c.method} ${c.url.split("/").pop()}`), [
    "PUT thumb.jpg", "PUT full.jpg", "PUT full.jpg", "PUT full.jpg", "DELETE thumb.jpg",
  ]);
});

test("removal deletes R2 objects (with thumbnails) and leaves legacy files to the migration", async () => {
  stubFetch(() => new Response(null, { status: 204 }));
  await removeFromStorage([`${R2}/gallery/${UUID}/full.jpg`, `${LEGACY}/news/x-1.jpg`, "https://evil.example/x.jpg"]);
  assert.deepEqual(
    calls.map((c) => `${c.method} ${c.url}`),
    [`DELETE ${API}/rf-public-test/gallery/${UUID}/full.jpg`, `DELETE ${API}/rf-public-test/gallery/${UUID}/thumb.jpg`],
  );
});

test("private documents are read through short-lived presigned URLs from the private bucket", async () => {
  const url = new URL(await presignedGetUrl("private", `members/${UUID}.pdf`, { downloadName: "هوية.pdf" }));
  assert.equal(url.origin, API);
  assert.equal(url.pathname, `/rf-private-test/members/${UUID}.pdf`);
  assert.equal(url.searchParams.get("X-Amz-Expires"), "60");
  assert.ok(url.searchParams.get("X-Amz-Signature"));
  assert.match(url.searchParams.get("response-content-disposition") ?? "", /^attachment; filename="____\.pdf"; filename\*=UTF-8''/);
  const capped = new URL(await presignedGetUrl("private", `members/${UUID}.pdf`, { expiresInSeconds: 999999 }));
  assert.equal(capped.searchParams.get("X-Amz-Expires"), "3600");
  await assert.rejects(presignedGetUrl("private", "../x.pdf"), /Invalid storage key/);
});

test("buckets in the EU jurisdiction are reached through the EU endpoint", async (t) => {
  const saved = process.env.R2_JURISDICTION;
  t.after(() => {
    if (saved === undefined) delete process.env.R2_JURISDICTION;
    else process.env.R2_JURISDICTION = saved;
    resetR2ConfigForTests();
  });
  const EU_API = "https://0123456789abcdef0123456789abcdef.eu.r2.cloudflarestorage.com";

  process.env.R2_JURISDICTION = "eu";
  resetR2ConfigForTests();
  stubFetch();
  await putObject("public", "news/x.txt", new Uint8Array([1]), { contentType: "text/plain" });
  assert.equal(calls[0].url, `${EU_API}/rf-public-test/news/x.txt`);
  assert.equal(new URL(await presignedGetUrl("private", `members/${UUID}.pdf`)).origin, EU_API);

  process.env.R2_JURISDICTION = "mars";
  resetR2ConfigForTests();
  await assert.rejects(putObject("public", "news/x.txt", new Uint8Array([1]), { contentType: "text/plain" }), /R2_JURISDICTION/);
});

test("uploads are sent as bytes with a length, even when the file object comes from another realm", async () => {
  // On Vercel, server-action files are Next's own File class: not `instanceof Blob`
  // here. Sent as-is they had no Content-Length and R2 answered 411.
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const foreignFile = { name: "photo.jpg", type: "image/jpeg", size: bytes.length, arrayBuffer: async () => bytes.slice().buffer };
  assert.equal(foreignFile instanceof Blob, false);
  let sent: Uint8Array | null = null;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init);
    sent = new Uint8Array(await req.arrayBuffer());
    return new Response(null, { status: 200 });
  }) as typeof fetch;
  await putObject("public", "gallery/x.jpg", foreignFile as unknown as Blob, { contentType: "image/jpeg" });
  assert.deepEqual(sent, bytes);
});

test("uploads keep their length under Next.js's patched fetch, which rebuilds Request objects from their body stream", async () => {
  // What next/dist/server/lib/patch-fetch.js does with fetch(request): it builds a
  // new Request from request.body (a stream, no length). R2 answers 411 to that.
  const seen: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = input instanceof Request ? input.body : init?.body;
    const hasLength = body instanceof Uint8Array || body instanceof ArrayBuffer || typeof body === "string";
    seen.push(hasLength ? "sent with length" : "streamed without length");
    return new Response(null, { status: hasLength ? 200 : 411 });
  }) as typeof fetch;
  await putObject("public", "gallery/y.jpg", new Uint8Array([1, 2, 3]), { contentType: "image/jpeg" });
  assert.deepEqual(seen, ["sent with length"]);
});
