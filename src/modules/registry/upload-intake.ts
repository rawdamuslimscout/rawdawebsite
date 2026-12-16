import { DOCUMENT_TYPES, sha256Hex, sniffDocumentType, type DocumentMimeType } from "./document-files";
import { documentStore, ObjectTooLargeError } from "./document-store";
import { fail } from "./errors";

/**
 * A file the browser sent to the private bucket under incoming/: exactly the
 * size that was allowed, and of the type that was allowed by its own first
 * bytes. A refused file is removed at once (the bucket's lifecycle rule
 * removes what is never finished).
 */
export async function takeUploadedFile(upload: { incomingKey: string; sizeBytes: number; mimeType: string }) {
  const store = documentStore();
  const discard = () => store.remove(upload.incomingKey).catch(() => {});
  let bytes: Uint8Array | null;
  try {
    bytes = await store.read(upload.incomingKey, upload.sizeBytes);
  } catch (err) {
    if (err instanceof ObjectTooLargeError) {
      await discard();
      fail("UPLOAD_SIZE_MISMATCH");
    }
    throw err;
  }
  if (!bytes) fail("UPLOAD_MISSING");
  if (bytes.byteLength !== upload.sizeBytes) {
    await discard();
    fail("UPLOAD_SIZE_MISMATCH");
  }
  const type: DocumentMimeType | null = sniffDocumentType(bytes);
  if (!type || type !== upload.mimeType) {
    await discard();
    fail(type ? "FILE_CONTENT_MISMATCH" : "FILE_TYPE_NOT_ALLOWED");
  }
  return { bytes, type, extension: DOCUMENT_TYPES[type], sha256: sha256Hex(bytes), discard };
}
