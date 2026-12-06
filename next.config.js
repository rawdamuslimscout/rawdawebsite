/** @type {import('next').NextConfig} */

// Uploaded images are served through the image optimizer (see
// lib/image-url.ts), which only fetches from this site's own public storage:
// the Cloudflare R2 public bucket, plus the legacy Supabase Storage bucket for
// URLs saved before the move (until scripts/migrate-storage-to-r2.ts rewrites them).
function storagePatterns() {
  const patterns = [];
  try {
    const url = new URL(process.env.NEXT_PUBLIC_R2_PUBLIC_URL ?? "");
    if (url.protocol === "https:") {
      const path = url.pathname.replace(/\/+$/, "");
      patterns.push({ protocol: "https", hostname: url.hostname, pathname: `${path}/**` });
    }
  } catch {}
  try {
    const { hostname } = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
    patterns.push({ protocol: "https", hostname, pathname: "/storage/v1/object/public/**" });
  } catch {}
  return patterns;
}

const nextConfig = {
  reactStrictMode: true,
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
  images: {
    remotePatterns: storagePatterns(),
    // Uploads never change once stored (new files get new names), so keep
    // optimized copies for a month even if a file's own cache header is short.
    minimumCacheTTL: 2678400,
  },
};

module.exports = nextConfig;
