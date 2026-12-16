import { DOCUMENT_TYPES, MAX_DOCUMENT_BYTES, isDocumentMimeType } from "@/modules/registry/document-rules";
import type { ActionResult } from "./types";

/**
 * Sending a file from the browser to the private bucket (02 §7), for member
 * documents and the registers' files: the server allows it and signs a
 * 5-minute address, the browser sends the bytes straight there, the server
 * checks them and records the file. Every check here is repeated on the server.
 */

export const NETWORK = "تعذّر الاتصال بالخادم. تحقّق من الإنترنت ثم أعد المحاولة.";
// Also what a browser shows when the page's security policy blocked the upload
// (a page reached without reloading, e.g. right after signing in): a reload fixes it.
export const STORAGE = "تعذّر إرسال الملف إلى التخزين. أعد تحميل الصفحة ثم حاول مجددًا، وإن تكرّر ذلك فتحقّق من الاتصال.";
export const UPLOAD_ACCEPT = [...Object.keys(DOCUMENT_TYPES), ".pdf", ".jpg", ".jpeg", ".png", ".webp"].join(",");

/** What is wrong with a chosen file, or null. */
export function fileProblem(file: File): string | null {
  if (file.size === 0) return "الملف فارغ.";
  if (!isDocumentMimeType(file.type)) return "يُقبل ملف PDF أو صورة JPEG أو PNG أو WebP فقط.";
  if (file.size > MAX_DOCUMENT_BYTES) return "حجم الملف يتجاوز 10 ميغابايت.";
  return null;
}

/** Sends the file straight to storage with the signed URL (XHR, for the progress bar). */
export function putFile(url: string, headers: Record<string, string>, file: File, onProgress: (ratio: number) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
    xhr.onerror = () => resolve(false);
    xhr.onabort = () => resolve(false);
    xhr.send(file);
  });
}

type Started = ActionResult<{ uploadId: string; url: string; headers: Record<string, string> }>;

/** The three steps; the reason it failed in Arabic, or null once the file is recorded. */
export async function sendFile(
  file: File,
  start: () => Promise<Started>,
  finish: (uploadId: string) => Promise<ActionResult<unknown>>,
  onProgress: (ratio: number) => void,
): Promise<string | null> {
  const problem = fileProblem(file);
  if (problem) return problem;
  try {
    const started = await start();
    if (!started.ok) return started.error;
    onProgress(0);
    if (!(await putFile(started.data.url, started.data.headers, file, onProgress))) return STORAGE;
    const finished = await finish(started.data.uploadId);
    return finished.ok ? null : finished.error;
  } catch {
    return NETWORK;
  }
}
