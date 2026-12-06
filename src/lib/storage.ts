import { legacyThumbPath, locateStorageUrl, r2PublicBase, type StorageLocation } from "@/lib/image-url";
import { deleteObject, putObject } from "@/lib/r2";

/**
 * Validated uploads for the public website media, stored in Cloudflare R2.
 *
 * Layout (unchanged from the Supabase era, so migrated files keep their paths):
 *   <folder>/<uuid>/full.<ext> + <folder>/<uuid>/thumb.jpg   images with a thumbnail
 *   <folder>/<uuid>.<ext>                                      documents / images without one
 *
 * Legacy Supabase Storage URLs saved before the move are still recognised as
 * ours (so existing items can be re-saved), but are never deleted from here:
 * scripts/migrate-storage-to-r2.ts copies them to R2 and rewrites the database,
 * after which the old bucket is retired as a whole.
 */

const legacyBucket = process.env.SUPABASE_STORAGE_BUCKET || "uploads";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_THUMB_BYTES = 400 * 1024;
/** Image types that get a "<uuid>/full.<ext>" + "<uuid>/thumb.jpg" pair (see lib/image-url.ts). */
const THUMB_EXTS = new Set(["jpg", "jpeg", "png", "webp", "avif"]);
/** Uploads never change once stored (new files get new names). */
const IMMUTABLE_CACHE = "public, max-age=31536000, immutable";

// Extension -> the ONLY content type we ever store it with (never trust file.type).
// SVG is intentionally not allowed: it can carry scripts.
export const CONTENT_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

function startsWith(buf: Uint8Array, sig: number[], offset = 0) {
  return sig.every((b, i) => buf[offset + i] === b);
}

/** File-signature (magic byte) check so a renamed .exe/.html can't pass as an image. */
export function signatureMatches(ext: string, b: Uint8Array): boolean {
  switch (ext) {
    case "jpg": case "jpeg": return startsWith(b, [0xff, 0xd8, 0xff]);
    case "png": return startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "gif": return startsWith(b, [0x47, 0x49, 0x46, 0x38]);
    case "webp": return startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8);
    case "avif": return startsWith(b, [0x66, 0x74, 0x79, 0x70], 4);
    case "pdf": return startsWith(b, [0x25, 0x50, 0x44, 0x46]);
    case "docx": return startsWith(b, [0x50, 0x4b, 0x03, 0x04]);
    case "doc": return startsWith(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    default: return false;
  }
}

/** A browser-made thumbnail is only used if it really is a small JPEG. */
async function validThumb(thumb: File | null | undefined): Promise<File | null> {
  if (!thumb || thumb.size === 0 || thumb.size > MAX_THUMB_BYTES) return null;
  const head = new Uint8Array(await thumb.slice(0, 16).arrayBuffer());
  return signatureMatches("jpg", head) ? thumb : null;
}

function publicUrl(key: string): string {
  const base = r2PublicBase();
  if (!base) throw new Error("Storage is not configured (NEXT_PUBLIC_R2_PUBLIC_URL)");
  return `${base}${key}`;
}

export async function uploadToStorage(file: File, folder: string, thumb?: File | null) {
  if (!file || file.size === 0) return null;
  if (file.size > MAX_UPLOAD_BYTES) throw new Error("حجم الملف يتجاوز 10 ميغابايت");

  const ext = (file.name.split(".").pop() || "").toLowerCase();
  const contentType = CONTENT_TYPES[ext];
  if (!contentType) throw new Error("نوع الملف غير مدعوم. استخدم صورة (JPG / PNG / WebP) أو PDF أو Word.");

  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (!signatureMatches(ext, head)) throw new Error("محتوى الملف لا يطابق نوعه. اختر ملفًا سليمًا.");

  // Server-generated name only: no user-controlled path segments, no traversal.
  const safeFolder = folder.replace(/[^a-z0-9-]/gi, "").slice(0, 40) || "misc";
  const id = crypto.randomUUID();
  publicUrl(""); // fail early (before uploading anything) if the public URL is missing

  // Thumbnail first, so a saved ".../full.<ext>" URL always has its thumb.jpg.
  // If the thumbnail is missing or fails, fall back to the single-file layout.
  let key = `${safeFolder}/${id}.${ext}`;
  let thumbKey: string | null = null;
  const thumbFile = THUMB_EXTS.has(ext) ? await validThumb(thumb) : null;
  if (thumbFile) {
    const candidate = `${safeFolder}/${id}/thumb.jpg`;
    try {
      await putObject("public", candidate, thumbFile, { contentType: "image/jpeg", cacheControl: IMMUTABLE_CACHE });
      thumbKey = candidate;
      key = `${safeFolder}/${id}/full.${ext}`;
    } catch (err) {
      console.error("[storage] thumbnail upload failed", err instanceof Error ? err.message : err);
    }
  }

  try {
    await putObject("public", key, file, { contentType, cacheControl: IMMUTABLE_CACHE });
  } catch (err) {
    console.error("[storage] upload failed", err instanceof Error ? err.message : err);
    if (thumbKey) await deleteObject("public", thumbKey).catch(() => {});
    throw new Error("تعذّر رفع الملف. تحقق من اتصالك وأعد المحاولة.");
  }
  return publicUrl(key);
}

/** Only the shapes uploads have: "<folder>/<file>" or "<folder>/<uuid>/<file>". */
const OBJECT_PATH = /^[a-z0-9-]+\/(?:[0-9a-f-]{36}\/)?[a-z0-9._-]+$/i;

type OwnObject = { provider: StorageLocation["provider"]; path: string };

/** Provider + validated object path for one of our public URLs, else null. */
function ownObject(url: string): OwnObject | null {
  const location = locateStorageUrl(url);
  if (!location) return null;
  if (location.provider === "supabase-legacy" && location.bucket !== legacyBucket) return null;
  let path: string;
  try {
    path = decodeURIComponent(location.path.split(/[?#]/)[0]);
  } catch {
    return null;
  }
  // File names may contain "_" (early uploads kept the phone's file name, e.g.
  // "..._n.jpg"); folders, slashes and ".." stay forbidden.
  return OBJECT_PATH.test(path) && !path.includes("..") ? { provider: location.provider, path } : null;
}

/** True only for public URLs of files in this site's own storage (R2, or the legacy bucket). */
export function isOwnStorageUrl(url: string): boolean {
  return ownObject(url) !== null;
}

/**
 * The objects to delete for these URLs: each file of ours, plus the thumbnail
 * that belongs to it ("<uuid>/thumb.jpg" next to "<uuid>/full.<ext>", or
 * "<name>.thumb.jpg" next to a legacy "<name>.<ext>"). URLs outside our
 * storage are ignored, and a thumbnail never adds anything else.
 */
export function storageObjectsToRemove(urls: string[]): OwnObject[] {
  const seen = new Map<string, OwnObject>();
  const add = (provider: OwnObject["provider"], path: string) => seen.set(`${provider}:${path}`, { provider, path });
  for (const url of urls) {
    const object = ownObject(url);
    if (!object) continue;
    add(object.provider, object.path);
    if (/\/full\.[a-z]+$/i.test(object.path)) add(object.provider, object.path.replace(/\/full\.[a-z]+$/i, "/thumb.jpg"));
    const sibling = legacyThumbPath(object.path);
    if (sibling) add(object.provider, sibling);
  }
  return [...seen.values()];
}

/** Object paths only (kept for callers and tests that don't care about the provider). */
export function storagePathsToRemove(urls: string[]): string[] {
  return storageObjectsToRemove(urls).map((o) => o.path);
}

/**
 * Best-effort removal of uploaded files (plus their thumbnails) from R2. URLs
 * outside our storage are ignored; legacy Supabase files are left for the
 * storage migration. Never throws: a failed cleanup only leaves an orphan.
 */
export async function removeFromStorage(urls: string[]): Promise<void> {
  const objects = storageObjectsToRemove(urls);
  const legacy = objects.filter((o) => o.provider === "supabase-legacy").length;
  if (legacy) console.log(`[storage] ${legacy} legacy Supabase object(s) left for the R2 migration`);
  for (const object of objects) {
    if (object.provider !== "r2") continue;
    try {
      await deleteObject("public", object.path);
    } catch (err) {
      console.error("[storage] cleanup failed", object.path, err instanceof Error ? err.message : err);
    }
  }
}
