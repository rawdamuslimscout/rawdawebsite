"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Upload } from "lucide-react";
import { MAX_REGISTER_FILES } from "@/modules/registry/register-rules";
import { useToast } from "../ToastProvider";
import { buttonClass } from "./buttons";
import { fileProblem, sendFile, UPLOAD_ACCEPT } from "./put-file";
import type { ActionResult } from "./types";
import { Field } from "./ui";

/** Adding files to an entry of an office's register: a letter (increment 12b1), a meeting's minutes (12b2). */

export type FileActions = {
  start: (file: { fileName: string; mimeType: string; sizeBytes: number }) => Promise<ActionResult<{ uploadId: string; url: string; headers: Record<string, string> }>>;
  finish: (uploadId: string) => Promise<ActionResult<{ fileId: string }>>;
};

export function Progress({ value }: { value: number }) {
  const percent = Math.round(value * 100);
  return (
    <div className="h-2 overflow-hidden rounded-full bg-brand-purple/10" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <div className="h-full bg-brand-purple transition-[width]" style={{ width: `${percent}%` }} />
    </div>
  );
}

export const FilesInput = ({ label = "الملفّات", hint, required, onChange }: { label?: string; hint: string; required?: boolean; onChange?: (count: number) => void }) => (
  <Field label={label} hint={`${hint} PDF أو JPEG أو PNG أو WebP، حتى 10 ميغابايت لكلّ ملفّ.`}>
    <input
      type="file"
      name="files"
      accept={UPLOAD_ACCEPT}
      multiple
      required={required}
      onChange={onChange && ((e) => onChange(e.target.files?.length ?? 0))}
      className="block w-full text-sm"
    />
  </Field>
);

export const chosenFiles = (form: FormData) => form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);

/** What stops these files before anything is sent. */
export function filesProblem(files: File[]): string | null {
  if (files.length > MAX_REGISTER_FILES) return `${MAX_REGISTER_FILES} ملفّات على الأكثر.`;
  for (const f of files) {
    const problem = fileProblem(f);
    if (problem) return files.length > 1 ? `${f.name}: ${problem}` : problem;
  }
  return null;
}

/** One after the other; the first refusal stops them. */
export async function sendFiles(files: File[], { start, finish }: FileActions, onProgress: (ratio: number) => void): Promise<string | null> {
  for (const [i, file] of files.entries()) {
    const refused = await sendFile(
      file,
      () => start({ fileName: file.name, mimeType: file.type, sizeBytes: file.size }),
      finish,
      (ratio) => onProgress((i + ratio) / files.length),
    );
    if (refused) return files.length > 1 ? `${file.name}: ${refused}` : refused;
  }
  return null;
}

/** Adds files to an entry already recorded. */
export function AddFiles({ start, finish, hint }: FileActions & { hint: string }) {
  const router = useRouter();
  const { showSuccess, showError } = useToast();
  const ref = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);

  async function submit(form: FormData) {
    const files = chosenFiles(form);
    if (!files.length) return showError("اختر ملفًا.");
    const problem = filesProblem(files);
    if (problem) return showError(problem);
    setBusy(true);
    try {
      const refused = await sendFiles(files, { start, finish }, setProgress);
      if (refused) showError(refused);
      else {
        showSuccess(files.length > 1 ? "أُضيفت الملفّات." : "أُضيف الملفّ.");
        ref.current?.reset();
      }
      router.refresh();
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <form
      ref={ref}
      className="grid grid-cols-1 gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void submit(new FormData(e.currentTarget));
      }}
    >
      <fieldset disabled={busy} className="contents">
        <FilesInput hint={hint} required />
        {progress !== null && <Progress value={progress} />}
        <button type="submit" className={`${buttonClass("primary")} justify-self-start`}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="h-4 w-4" aria-hidden="true" />}
          رفع
        </button>
      </fieldset>
    </form>
  );
}
