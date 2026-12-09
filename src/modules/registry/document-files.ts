import { createHash } from "node:crypto";
import { DOCUMENT_TYPES, type DocumentMimeType } from "./document-rules";

/**
 * What a member document may be (question 16): PDF, JPEG, PNG or WebP, at
 * most 10 MB, recognised by its first bytes (its signature), never by its
 * name or by what the browser says. Pure functions, no I/O.
 */

export { MAX_DOCUMENT_BYTES, DOCUMENT_TYPES, isDocumentMimeType, type DocumentMimeType } from "./document-rules";

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  bytes.length >= offset + signature.length && signature.every((b, i) => bytes[offset + i] === b);
const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));

/** The type the bytes really are, or null when they are none of the accepted ones. */
export function sniffDocumentType(bytes: Uint8Array): DocumentMimeType | null {
  if (startsWith(bytes, ascii("%PDF-"))) return "application/pdf";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, ascii("RIFF")) && startsWith(bytes, ascii("WEBP"), 8)) return "image/webp";
  return null;
}

export const sha256Hex = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/**
 * The name shown and offered on download: the last path segment, NFC, without
 * control or bidirectional-override characters, at most 255 characters.
 */
export function safeDocumentName(name: string): string {
  const base = name.normalize("NFC").split(/[\\/]/).pop() ?? "";
  const clean = base
    .replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return [...clean].slice(0, 255).join("") || "document";
}

/** The download name: the stored name, with the extension of the real type. */
export function downloadName(originalName: string, mimeType: DocumentMimeType): string {
  const ext = DOCUMENT_TYPES[mimeType];
  const stem = originalName.replace(/\.[A-Za-z0-9]{1,5}$/, "");
  const extOk = ext === "jpg" ? /\.(jpe?g)$/i.test(originalName) : new RegExp(`\\.${ext}$`, "i").test(originalName);
  return extOk ? originalName : `${stem || "document"}.${ext}`;
}
