/**
 * The address of R2's S3 API, shared by the R2 client (src/lib/r2.ts) and the
 * middleware: member documents go from the browser straight to the private
 * bucket (presigned PUT), so the documents page must be allowed to connect to
 * exactly this address (CSP connect-src). No imports, no secrets: the account
 * id is part of every presigned URL anyway.
 */

/** Jurisdictions this app supports (each has its own S3 endpoint). */
const JURISDICTIONS = new Set(["eu"]);

/**
 * R2_ENDPOINT (tests and local smoke runs only): a stand-in S3 server on this
 * machine. Only http(s)://127.0.0.1 or localhost is accepted, so it can never
 * send files, or requests signed with real keys, anywhere else.
 */
function localEndpoint(): string | null {
  const raw = (process.env.R2_ENDPOINT ?? "").trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Storage is not configured (R2_ENDPOINT is not a URL)");
  }
  if (!/^https?:$/.test(url.protocol) || !["127.0.0.1", "localhost"].includes(url.hostname) || url.pathname !== "/") {
    throw new Error("Storage is not configured (R2_ENDPOINT may only point at 127.0.0.1 or localhost)");
  }
  return url.origin;
}

/**
 * <account>.r2.cloudflarestorage.com, or <account>.eu.r2.cloudflarestorage.com
 * for EU-jurisdiction buckets (R2_JURISDICTION=eu; the default endpoint refuses
 * them with 403), or the local stand-in. Throws when misconfigured.
 */
export function r2ApiEndpoint(): string {
  const local = localEndpoint();
  if (local) return local;
  const accountId = (process.env.R2_ACCOUNT_ID ?? "").trim();
  if (!/^[a-f0-9]{32}$/i.test(accountId)) throw new Error("Storage is not configured (R2_ACCOUNT_ID)");
  const jurisdiction = (process.env.R2_JURISDICTION ?? "").trim().toLowerCase();
  if (jurisdiction && !JURISDICTIONS.has(jurisdiction)) {
    throw new Error('Storage is not configured (R2_JURISDICTION must be empty or "eu")');
  }
  return `https://${accountId}.${jurisdiction ? `${jurisdiction}.` : ""}r2.cloudflarestorage.com`;
}
