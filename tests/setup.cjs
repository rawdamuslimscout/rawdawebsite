// Test preload. Inside the app, Next resolves "react" to its bundled React
// build, which exports `cache()` for server code. Plain Node loads React 18.3
// from node_modules, which doesn't, so give server modules a pass-through
// `cache` (no per-request memoisation is needed in unit tests).
const React = require("react");
if (typeof React.cache !== "function") React.cache = (fn) => fn;

// Never let a test reach a real database, storage bucket or auth secret.
// Integration tests (pnpm test:integration) may point at a throwaway LOCAL
// database through TEST_DATABASE_URL; anything else is refused.
const DEAD_DB = "postgresql://test:test@127.0.0.1:1/test?connect_timeout=2";
function localTestDatabase(raw) {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
    if (!local || !/_test$/.test(url.pathname.slice(1))) {
      throw new Error("TEST_DATABASE_URL must be a local database whose name ends in _test");
    }
    return raw;
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  }
}
process.env.DATABASE_URL = localTestDatabase(process.env.TEST_DATABASE_URL) || DEAD_DB;
process.env.DIRECT_URL = process.env.DATABASE_URL;

process.env.NEXTAUTH_SECRET = "test-nextauth-secret-test-nextauth-secret-0123";
delete process.env.SESSION_SECRET;

// Public uploads: Cloudflare R2 (fake account) + the legacy Supabase bucket.
process.env.NEXT_PUBLIC_R2_PUBLIC_URL = "https://media.example.org";
process.env.R2_ACCOUNT_ID = "0123456789abcdef0123456789abcdef";
process.env.R2_ACCESS_KEY_ID = "test-access-key";
process.env.R2_SECRET_ACCESS_KEY = "test-secret-key";
process.env.R2_PUBLIC_BUCKET = "rf-public-test";
process.env.R2_PRIVATE_BUCKET = "rf-private-test";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example-project.supabase.co";
process.env.SUPABASE_STORAGE_BUCKET = "uploads";
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
// Set, not deleted: Prisma loads .env on import and fills in any variable left
// unset (the local .env is production's). Empty means the default endpoint;
// a test that wants the EU endpoint or a stand-in server sets it itself.
process.env.R2_JURISDICTION = "";
process.env.R2_ENDPOINT = "";
