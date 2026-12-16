"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Upload } from "lucide-react";
import { useToast } from "../ToastProvider";
import { LETTER_DECISION_LABELS, LETTER_DECISIONS, MAX_FIRST_NUMBER, MAX_LETTER_FILES, type LetterDecisionKey } from "@/modules/registry/letter-rules";
import type { ActionResult } from "../_registry/types";
import { buttonClass } from "../_registry/buttons";
import { fileProblem, NETWORK, sendFile, UPLOAD_ACCEPT } from "../_registry/put-file";
import { Field, FieldGrid, inputClass } from "../_registry/ui";
import { createLetterAction, finishLetterFileAction, receiveLetterAction, startLetterFileAction } from "./actions";

/** The letters' forms (increment 12b1): recording one with its files, and adding files to it later. */

export type ReplyOption = { id: string; number: string; subject: string; party: string };
export type Targets = {
  troop: boolean;
  units: { key: string; title: string }[];
  groups: { unit: string; groups: { key: string; title: string }[] }[];
};

const cut = (s: string, max = 60) => (s.length > max ? `${s.slice(0, max)}…` : s);

/** «جوابًا على»: the letters of the other direction. */
export function ReplyField({ options, value, incoming }: { options: ReplyOption[]; value: string | null; incoming: boolean }) {
  return (
    <Field label={incoming ? "جوابًا على كتاب صادر (اختياري)" : "جوابًا على كتاب وارد (اختياري)"}>
      <select name="replyToId" defaultValue={value ?? ""} className={inputClass}>
        <option value="">ليس جوابًا</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.number}: {cut(o.subject)}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function DecisionFields({ decision = null, note = "" }: { decision?: LetterDecisionKey | null; note?: string }) {
  return (
    <FieldGrid>
      <Field label="القرار">
        <select name="decision" defaultValue={decision ?? ""} className={inputClass}>
          <option value="">لم يُتّخذ بعد</option>
          {LETTER_DECISIONS.map((d) => (
            <option key={d} value={d}>
              {LETTER_DECISION_LABELS[d]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="توضيح القرار (اختياري)">
        <input name="decisionNote" maxLength={1000} defaultValue={note} className={inputClass} />
      </Field>
    </FieldGrid>
  );
}

/** A register's first letter: its numbers may go on from the paper register's. */
export function FirstNumbers({ year, serial = 1, number = 1 }: { year: number; serial?: number; number?: number }) {
  const digits = { type: "number", min: 1, max: MAX_FIRST_NUMBER, required: true, inputMode: "numeric", dir: "ltr", className: inputClass } as const;
  return (
    <div className="rounded-xl bg-amber-50 p-4">
      <p className="mb-3 text-sm leading-6 text-amber-900">
        هذا أوّل كتاب في هذا السجلّ. إن كنتم تسجّلون على الورق هذه السنة، فاكتبوا الرقم الذي يلي آخر رقم في الدفتر. بعده يتسلسل الترقيم وحده.
      </p>
      <FieldGrid>
        <Field label={`رقم الكتاب في سنة ${year}`}>
          <input name="number" defaultValue={number} {...digits} />
        </Field>
        <Field label="المتسلسل (لا يعود إلى الواحد كلّ سنة)">
          <input name="serial" defaultValue={serial} {...digits} />
        </Field>
      </FieldGrid>
    </div>
  );
}

function Progress({ value }: { value: number }) {
  const percent = Math.round(value * 100);
  return (
    <div className="h-2 overflow-hidden rounded-full bg-brand-purple/10" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <div className="h-full bg-brand-purple transition-[width]" style={{ width: `${percent}%` }} />
    </div>
  );
}

const FilesInput = ({ required }: { required?: boolean }) => (
  <Field label={required ? "الملفّات" : "ملفّ الكتاب (اختياري، ويمكن إضافته لاحقًا)"} hint="صورة الكتاب الموقّع أو نسخته: PDF أو JPEG أو PNG أو WebP، حتى 10 ميغابايت لكلّ ملفّ.">
    <input type="file" name="files" accept={UPLOAD_ACCEPT} multiple required={required} className="block w-full text-sm" />
  </Field>
);

const chosenFiles = (form: FormData) => form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);

/** What stops these files before anything is sent. */
function filesProblem(files: File[]): string | null {
  if (files.length > MAX_LETTER_FILES) return `لكلّ كتاب ${MAX_LETTER_FILES} ملفّات على الأكثر.`;
  for (const f of files) {
    const problem = fileProblem(f);
    if (problem) return files.length > 1 ? `${f.name}: ${problem}` : problem;
  }
  return null;
}

/** One after the other; the first refusal stops them. */
async function sendFiles(place: string, letterId: string, files: File[], onProgress: (ratio: number) => void): Promise<string | null> {
  for (const [i, file] of files.entries()) {
    const refused = await sendFile(
      file,
      () => startLetterFileAction(letterId, { fileName: file.name, mimeType: file.type, sizeBytes: file.size }),
      (uploadId) => finishLetterFileAction(place, letterId, uploadId),
      (ratio) => onProgress((i + ratio) / files.length),
    );
    if (refused) return files.length > 1 ? `${file.name}: ${refused}` : refused;
  }
  return null;
}

/**
 * Recording a letter: sent, received from outside the troop, or received
 * from another of its levels (`source`). The entry is saved first and takes
 * its number; its files follow. If one fails, the letter's own page opens
 * with the reason, and the file is added there.
 */
export function LetterForm({
  place,
  direction,
  year,
  today,
  first,
  source,
  sentOn,
  replies,
  reply,
  targets,
}: {
  place: string;
  direction: "OUTGOING" | "INCOMING";
  year: number;
  today: string;
  first: boolean;
  source?: string | null;
  /** The day a letter from inside the troop was sent: it is not received before. */
  sentOn?: string;
  replies: ReplyOption[];
  reply: { id: string; to: string | null; party: string } | null;
  targets: Targets | null;
}) {
  const router = useRouter();
  const { showSuccess, showError } = useToast();
  const incoming = direction === "INCOMING";
  const reachable = (key: string | null | undefined) =>
    !!targets && !!key && ((key === "troop" && targets.troop) || targets.units.some((u) => u.key === key) || targets.groups.some((u) => u.groups.some((g) => g.key === key)));
  const [to, setTo] = useState(reply && reachable(reply.to) ? reply.to! : "");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);

  async function submit(form: FormData) {
    const files = chosenFiles(form);
    const problem = filesProblem(files);
    if (problem) return showError(problem);
    // The files go to storage by themselves, never through the action.
    form.delete("files");
    setBusy(true);
    try {
      let result: ActionResult<{ id: string; number: string }>;
      try {
        result = source ? await receiveLetterAction(place, source, form) : await createLetterAction(place, direction, form);
      } catch {
        return showError(NETWORK);
      }
      if (!result.ok) return showError(result.error);
      const { id, number } = result.data;
      const refused = files.length ? await sendFiles(place, id, files, setProgress) : null;
      if (refused) showError(`سُجّل الكتاب برقم ${number}، ولم يُرفع ملفّه. ${refused} أضِف الملفّ من هذه الصفحة.`);
      else showSuccess(`سُجّل الكتاب برقم ${number}.`);
      router.push(`/admin/letters/${place}/${id}`);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <form
      className="grid grid-cols-1 gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void submit(new FormData(e.currentTarget));
      }}
    >
      <fieldset disabled={busy} className="contents">
        {!source && (
          <>
            {incoming ? (
              <FieldGrid>
                <Field label="المرسِل" hint="الجهة أو الشخص الذي أرسل الكتاب: المفوّضية، مدرسة، بلدية…">
                  <input name="party" required maxLength={200} defaultValue={reply?.party ?? ""} className={inputClass} />
                </Field>
                <Field label="رقم صادرها (اختياري)" hint="الرقم الذي كتبه المرسِل على كتابه.">
                  <input name="senderNumber" maxLength={60} className={inputClass} />
                </Field>
              </FieldGrid>
            ) : (
              targets && (
                <FieldGrid>
                  <Field label="المرسَل إليه" hint={to ? "يظهر الكتاب في وارد هذه الجهة، وينتظر أن يعطيه أمين سرّها رقمًا." : undefined}>
                    <select name="to" value={to} onChange={(e) => setTo(e.target.value)} className={inputClass}>
                      <option value="">جهة خارج الفوج</option>
                      {targets.troop && <option value="troop">الفوج</option>}
                      {targets.units.length > 0 && (
                        <optgroup label="الوحدات">
                          {targets.units.map((u) => (
                            <option key={u.key} value={u.key}>
                              {u.title}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {targets.groups.map((u) => (
                        <optgroup key={u.unit} label={`مجموعات ${u.unit}`}>
                          {u.groups.map((g) => (
                            <option key={g.key} value={g.key}>
                              {g.title}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </Field>
                  {!to && (
                    <Field label="اسم الجهة" hint="المفوّضية، مدرسة، بلدية…">
                      <input name="party" required maxLength={200} defaultValue={reply?.party ?? ""} className={inputClass} />
                    </Field>
                  )}
                </FieldGrid>
              )
            )}
            <Field label="الموضوع">
              <input name="subject" required maxLength={300} className={inputClass} />
            </Field>
          </>
        )}
        <FieldGrid>
          <Field label={incoming ? "تاريخ الوصول" : "تاريخ الإرسال"}>
            <input type="date" name="date" required defaultValue={today} max={today} min={sentOn} className={inputClass} />
          </Field>
          {!source && <ReplyField options={replies} value={reply?.id ?? null} incoming={incoming} />}
        </FieldGrid>
        {incoming && <DecisionFields />}
        <Field label="ملاحظات (اختياري)">
          <textarea name="notes" rows={2} maxLength={2000} className={inputClass} />
        </Field>
        {first && <FirstNumbers year={year} />}
        {!source && <FilesInput />}
        {progress !== null && <Progress value={progress} />}
        <button type="submit" className={`${buttonClass("primary")} justify-self-start`}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {incoming ? "تسجيل في الوارد" : "تسجيل في الصادر"}
        </button>
      </fieldset>
    </form>
  );
}

/** Adds files to a letter already recorded. */
export function AddFiles({ place, letterId }: { place: string; letterId: string }) {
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
      const refused = await sendFiles(place, letterId, files, setProgress);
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
        <FilesInput required />
        {progress !== null && <Progress value={progress} />}
        <button type="submit" className={`${buttonClass("primary")} justify-self-start`}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="h-4 w-4" aria-hidden="true" />}
          رفع
        </button>
      </fieldset>
    </form>
  );
}
