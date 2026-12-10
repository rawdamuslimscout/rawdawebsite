"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Upload } from "lucide-react";
import { useToast } from "../ToastProvider";
import { DOCUMENT_CATEGORY_LABELS, DOCUMENT_CLASS_LABELS } from "@/modules/registry/labels";
import {
  CATEGORY_FLOOR,
  DOCUMENT_TYPES,
  MAX_DOCUMENT_BYTES,
  RECORD_KIND_LABEL,
  classRank,
  classesOf,
  isDocumentMimeType,
  parseRecordRef,
  type DocumentCategoryKey,
  type DocumentClass,
  type RecordKind,
} from "@/modules/registry/document-rules";
import type { ActionResult } from "./types";
import { buttonClass } from "./buttons";
import { inputClass } from "./ui";

const NETWORK = "تعذّر الاتصال بالخادم. تحقّق من الإنترنت ثم أعد المحاولة.";
// Also what a browser shows when the page's security policy blocked the upload
// (a page reached without reloading, e.g. right after signing in): a reload fixes it.
const STORAGE = "تعذّر إرسال الملف إلى التخزين. أعد تحميل الصفحة ثم حاول مجددًا، وإن تكرّر ذلك فتحقّق من الاتصال.";
const ACCEPT = [...Object.keys(DOCUMENT_TYPES), ".pdf", ".jpg", ".jpeg", ".png", ".webp"].join(",");

export type StartUpload = (input: {
  category: string;
  sensitivity: string;
  title: string;
  issuedOn: string;
  expiresOn: string;
  replacesId: string | null;
  fieldKey: string | null;
  record: { kind: RecordKind; id: string } | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}) => Promise<ActionResult<{ uploadId: string; url: string; headers: Record<string, string> }>>;

/** A file field of the form the reader may upload to (increment 5b), with the least class of its documents. */
export type UploadField = { key: string; label: string; section: string; category: DocumentCategoryKey; least: DocumentClass };
/** A record of the member the reader may add a document to (increment 5c), with the category proposed for it. */
export type UploadRecord = { ref: string; kind: RecordKind; label: string; ended: boolean; defaultCategory: DocumentCategoryKey };
export type FinishUpload = (uploadId: string) => Promise<ActionResult<{ documentId: string }>>;

/** Sends the file straight to storage with the signed URL (XHR, for the progress bar). */
function putFile(url: string, headers: Record<string, string>, file: File, onProgress: (ratio: number) => void): Promise<boolean> {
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

/**
 * Uploading a document in three steps: the server authorizes the upload and
 * returns a 5-minute signed URL; the browser sends the file straight to the
 * private bucket (never through the site, never public); the server then
 * checks the bytes and records the document. Every check here is repeated on
 * the server. A document is for a file field of the form (its category and
 * least class come from the field), for a record of the member (a rank, a
 * course, an appointment…, with a category the uploader picks), or of another
 * category.
 */
export function DocumentUploadForm({
  start,
  finish,
  categories,
  fields = [],
  initialField,
  records = [],
  recordCategories = [],
  initialRecord,
  classes,
  replaces,
}: {
  start: StartUpload;
  finish: FinishUpload;
  categories: DocumentCategoryKey[];
  fields?: UploadField[];
  /** The field chosen when the page was opened from it (?field=). */
  initialField?: string | null;
  records?: UploadRecord[];
  /** The categories a record's document may have. */
  recordCategories?: DocumentCategoryKey[];
  /** The record chosen when the page was opened from it (?record=KIND:id). */
  initialRecord?: string | null;
  classes: DocumentClass[];
  /** Replacing a document: its category, field and record are kept, its class can only go up. */
  replaces?: { id: string; category: DocumentCategoryKey; sensitivity: DocumentClass; fieldLabel: string | null; recordLabel?: string | null };
}) {
  const router = useRouter();
  const { showSuccess, showError } = useToast();
  const formRef = useRef<HTMLFormElement>(null);
  // "field:<key>", "record:<KIND:id>" or "category:<category>".
  const [choice, setChoice] = useState<string>(() =>
    replaces
      ? `category:${replaces.category}`
      : initialRecord && records.some((r) => r.ref === initialRecord)
        ? `record:${initialRecord}`
        : initialField && fields.some((f) => f.key === initialField)
          ? `field:${initialField}`
          : fields[0]
            ? `field:${fields[0].key}`
            : categories[0]
              ? `category:${categories[0]}`
              : `record:${records[0]?.ref}`,
  );
  const field = choice.startsWith("field:") ? (fields.find((f) => `field:${f.key}` === choice) ?? null) : null;
  const record = choice.startsWith("record:") ? (records.find((r) => `record:${r.ref}` === choice) ?? null) : null;
  // A record's document: the category proposed for its kind unless the uploader picks another.
  const [recordCategory, setRecordCategory] = useState<DocumentCategoryKey | "">("");
  const recordDefault = record && recordCategories.includes(record.defaultCategory) ? record.defaultCategory : recordCategories[0];
  const category: DocumentCategoryKey =
    replaces?.category ??
    field?.category ??
    (record
      ? recordCategory && recordCategories.includes(recordCategory)
        ? recordCategory
        : recordDefault
      : (choice.slice("category:".length) as DocumentCategoryKey));
  const least = replaces?.sensitivity ?? field?.least ?? null;
  const allowedClasses = classesOf(category).filter((c) => classes.includes(c) && (!least || classRank(c) >= classRank(least)));
  const [sensitivity, setSensitivity] = useState<DocumentClass | "">("");
  const chosenClass = sensitivity && allowedClasses.includes(sensitivity) ? sensitivity : (allowedClasses[0] ?? CATEGORY_FLOOR[category]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);

  async function submit(form: FormData) {
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return showError("اختر ملفًا.");
    if (!isDocumentMimeType(file.type)) return showError("يُقبل ملف PDF أو صورة JPEG أو PNG أو WebP فقط.");
    if (file.size > MAX_DOCUMENT_BYTES) return showError("حجم الملف يتجاوز 10 ميغابايت.");
    const text = (name: string) => {
      const v = form.get(name);
      return typeof v === "string" ? v : "";
    };
    setBusy(true);
    setProgress(null);
    try {
      let started: Awaited<ReturnType<StartUpload>>;
      try {
        started = await start({
          category,
          sensitivity: chosenClass,
          title: text("title"),
          issuedOn: text("issuedOn"),
          expiresOn: text("expiresOn"),
          replacesId: replaces?.id ?? null,
          fieldKey: field?.key ?? null,
          record: record ? parseRecordRef(record.ref) : null,
          fileName: file.name,
          mimeType: file.type,
          sizeBytes: file.size,
        });
      } catch {
        return showError(NETWORK);
      }
      if (!started.ok) return showError(started.error);
      setProgress(0);
      const sent = await putFile(started.data.url, started.data.headers, file, setProgress);
      if (!sent) return showError(STORAGE);
      let finished: Awaited<ReturnType<FinishUpload>>;
      try {
        finished = await finish(started.data.uploadId);
      } catch {
        return showError(NETWORK);
      }
      if (!finished.ok) return showError(finished.error);
      showSuccess(replaces ? "رُفعت النسخة الجديدة، وهي بانتظار التحقّق." : "رُفعت الوثيقة، وهي بانتظار التحقّق.");
      formRef.current?.reset();
      router.refresh();
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <form
      ref={formRef}
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void submit(new FormData(e.currentTarget));
      }}
    >
      <fieldset disabled={busy} className="contents">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="mb-1 block font-semibold text-gray-800">الوثيقة</span>
            {replaces ? (
              <span className="block py-2 text-gray-700">{replaces.fieldLabel ?? replaces.recordLabel ?? DOCUMENT_CATEGORY_LABELS[replaces.category]}</span>
            ) : (
              <select
                className={inputClass}
                value={choice}
                onChange={(e) => {
                  setChoice(e.target.value);
                  setSensitivity("");
                  setRecordCategory("");
                }}
              >
                {fields.length > 0 && (
                  <optgroup label="وثائق تطلبها الاستمارة">
                    {fields.map((f) => (
                      <option key={f.key} value={`field:${f.key}`}>
                        {f.label}
                        {f.section ? ` (${f.section})` : ""}
                      </option>
                    ))}
                  </optgroup>
                )}
                {records.length > 0 && recordCategories.length > 0 && (
                  <optgroup label="وثيقة لسجلّ (الملف الكشفي، التكاليف)">
                    {records.map((r) => (
                      <option key={r.ref} value={`record:${r.ref}`}>
                        {RECORD_KIND_LABEL[r.kind]}: {r.label}
                        {r.ended ? " (منتهٍ)" : ""}
                      </option>
                    ))}
                  </optgroup>
                )}
                {categories.length > 0 && (
                  <optgroup label={fields.length > 0 || records.length > 0 ? "وثائق أخرى" : "نوع الوثيقة"}>
                    {categories.map((c) => (
                      <option key={c} value={`category:${c}`}>
                        {DOCUMENT_CATEGORY_LABELS[c]}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            )}
          </label>
          {record && !replaces && (
            <label className="block text-sm">
              <span className="mb-1 block font-semibold text-gray-800">نوع الوثيقة</span>
              <select
                className={inputClass}
                value={category}
                onChange={(e) => {
                  setRecordCategory(e.target.value as DocumentCategoryKey);
                  setSensitivity("");
                }}
              >
                {recordCategories.map((c) => (
                  <option key={c} value={c}>
                    {DOCUMENT_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block text-sm">
            <span className="mb-1 block font-semibold text-gray-800">من يطّلع عليها</span>
            <select className={inputClass} value={chosenClass} onChange={(e) => setSensitivity(e.target.value as DocumentClass)}>
              {allowedClasses.map((c) => (
                <option key={c} value={c}>
                  {DOCUMENT_CLASS_LABELS[c]}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm sm:col-span-2">
            <span className="mb-1 block font-semibold text-gray-800">وصف الوثيقة (اختياري)</span>
            <input name="title" maxLength={200} className={inputClass} placeholder="مثلًا: شهادة الشارة الخشبية" />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-semibold text-gray-800">تاريخ الإصدار (اختياري)</span>
            <input type="date" name="issuedOn" className={inputClass} />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-semibold text-gray-800">تاريخ انتهاء الصلاحية (اختياري)</span>
            <input type="date" name="expiresOn" className={inputClass} />
          </label>
          <label className="block text-sm sm:col-span-2">
            <span className="mb-1 block font-semibold text-gray-800">الملف</span>
            <input type="file" name="file" accept={ACCEPT} required className="block w-full text-sm" />
            <span className="mt-1 block text-xs text-gray-500">PDF أو JPEG أو PNG أو WebP، حتى 10 ميغابايت.</span>
          </label>
        </div>
        {progress !== null && (
          <div className="h-2 overflow-hidden rounded-full bg-brand-purple/10" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
            <div className="h-full bg-brand-purple transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        )}
        <div>
          <button type="submit" className={buttonClass("primary")}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="h-4 w-4" aria-hidden="true" />}
            {replaces ? "رفع النسخة الجديدة" : "رفع الوثيقة"}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
