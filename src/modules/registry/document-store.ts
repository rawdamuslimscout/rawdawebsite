import { deleteObject, getObjectBytes, ObjectTooLargeError, presignedGetUrl, presignedPutUrl, putObject } from "@/lib/r2";

/**
 * Where member documents are kept: the PRIVATE R2 bucket, never a public URL.
 * Services reach it only through this interface, so tests run on a memory
 * stand-in and never touch a real bucket.
 */
export type DocumentStore = {
  /** A browser upload: a 5-minute URL bound to this key, type and length. */
  presignUpload(key: string, file: { contentType: string; contentLength: number }): Promise<{ url: string; headers: Record<string, string> }>;
  /** The whole object (null when absent); refuses more than maxBytes. */
  read(key: string, maxBytes: number): Promise<Uint8Array | null>;
  write(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** A missing object counts as removed. */
  remove(key: string): Promise<void>;
  /** A 60-second link, served from the storage's own origin. */
  presignDownload(key: string, options: { fileName: string; contentType: string; inline: boolean }): Promise<string>;
};

export { ObjectTooLargeError };

const r2Store: DocumentStore = {
  presignUpload: (key, file) => presignedPutUrl("private", key, { ...file, expiresInSeconds: 300 }),
  read: (key, maxBytes) => getObjectBytes("private", key, { maxBytes }),
  write: (key, bytes, contentType) =>
    putObject("private", key, bytes, { contentType, cacheControl: "private, no-store", contentDisposition: "attachment" }),
  remove: (key) => deleteObject("private", key),
  presignDownload: (key, { fileName, contentType, inline }) =>
    presignedGetUrl("private", key, { expiresInSeconds: 60, downloadName: fileName, inline, contentType }),
};

let override: DocumentStore | null = null;

export function documentStore(): DocumentStore {
  return override ?? r2Store;
}

/** For tests: a stand-in store (null restores R2). */
export function setDocumentStoreForTests(store: DocumentStore | null) {
  override = store;
}
