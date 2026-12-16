"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Loader2 } from "lucide-react";
import { MEETING_PRESENCE_LABELS, MEETING_PRESENCES, type MeetingPresenceKey } from "@/modules/registry/meeting-rules";
import { MAX_FIRST_NUMBER } from "@/modules/registry/register-rules";
import { useToast } from "../ToastProvider";
import { buttonClass } from "../_registry/buttons";
import { NETWORK } from "../_registry/put-file";
import { chosenFiles, filesProblem, FilesInput, Progress, sendFiles } from "../_registry/register-files";
import type { ActionResult } from "../_registry/types";
import { Field, FieldGrid, inputClass } from "../_registry/ui";
import { closeMinutesAction, finishMeetingFileAction, recordMinutesAction, startMeetingFileAction } from "./actions";

/** The forms of the councils' minutes that need the browser (increment 12b2). */

export const MINUTES_FILE_HINT = "المحضر المكتوب خارج النظام، أو صور صفحاته:";

export type Heading = { date: string; startTime: string; endTime: string; location: string; chair: string };

/**
 * The heading of the minutes: day, times, place and chair, with the number
 * they take. The number follows the day's year; only a body's first minutes
 * name theirs.
 */
export function HeadingFields({ value, today, next, first }: { value: Heading; today: string; next: Record<number, number>; first: boolean }) {
  const [year, setYear] = useState(Number(value.date.slice(0, 4)));
  return (
    <>
      <FieldGrid>
        <Field label="تاريخ الجلسة">
          <input
            type="date"
            name="date"
            required
            defaultValue={value.date}
            max={today}
            onChange={(e) => /^\d{4}/.test(e.target.value) && setYear(Number(e.target.value.slice(0, 4)))}
            className={inputClass}
          />
        </Field>
        <Field label="المكان">
          <input name="location" maxLength={200} defaultValue={value.location} className={inputClass} />
        </Field>
        <Field label="افتُتحت الساعة">
          <input type="time" name="startTime" defaultValue={value.startTime} className={inputClass} />
        </Field>
        <Field label="اختُتمت الساعة">
          <input type="time" name="endTime" defaultValue={value.endTime} className={inputClass} />
        </Field>
        <Field label="رئيس الجلسة">
          <input name="chair" maxLength={200} defaultValue={value.chair} list="body-names" className={inputClass} />
        </Field>
      </FieldGrid>
      {first ? (
        <FirstNumber year={year} />
      ) : (
        <p className="rounded-xl bg-brand-purple-tint/60 px-4 py-3 text-sm leading-6 text-brand-ink">
          يأخذ هذا المحضر الرقم{" "}
          <bdi dir="ltr" className="font-bold">
            {next[year] ?? 1}/{year}
          </bdi>
          . إن كان المحضر مكتوبًا من قبل، فليكن هذا رقمه.
        </p>
      )}
    </>
  );
}

/** A body's first minutes: their number may go on from the paper register's. */
export function FirstNumber({ year, number = 1 }: { year: number; number?: number }) {
  return (
    <div className="rounded-xl bg-amber-50 p-4">
      <p className="mb-3 text-sm leading-6 text-amber-900">
        هذا أوّل محضر هنا. إن كنتم تكتبون المحاضر على الورق هذه السنة، فاكتبوا الرقم الذي يلي آخر محضر. بعده يتسلسل الترقيم وحده.
      </p>
      <Field label={`رقم المحضر في سنة ${year}`}>
        <input name="number" type="number" min={1} max={MAX_FIRST_NUMBER} required inputMode="numeric" dir="ltr" defaultValue={number} className={`${inputClass} sm:max-w-40`} />
      </Field>
    </div>
  );
}

/**
 * «تسجيل محضر»: the heading, and the minutes' file when they were written
 * outside the system. With the file in, the secretary may close them in the
 * same step. If the file fails, the minutes' own page opens with the reason.
 */
export function RecordForm({ place, value, today, next, first }: { place: string; value: Heading; today: string; next: Record<number, number>; first: boolean }) {
  const router = useRouter();
  const { showSuccess, showError } = useToast();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [files, setFiles] = useState(0);

  async function submit(form: FormData) {
    const chosen = chosenFiles(form);
    const problem = filesProblem(chosen);
    if (problem) return showError(problem);
    const close = form.has("close") && chosen.length > 0;
    // The files go to storage by themselves, never through the action.
    form.delete("files");
    form.delete("close");
    setBusy(true);
    try {
      let result: ActionResult<{ id: string; number: string }>;
      try {
        result = await recordMinutesAction(place, form);
      } catch {
        return showError(NETWORK);
      }
      if (!result.ok) return showError(result.error);
      const { id, number } = result.data;
      const refused = chosen.length
        ? await sendFiles(chosen, { start: startMeetingFileAction.bind(null, id), finish: finishMeetingFileAction.bind(null, place, id) }, setProgress)
        : null;
      if (refused) showError(`سُجّل المحضر برقم ${number}، ولم يُرفع ملفّه. ${refused} أضِف الملفّ من هذه الصفحة.`);
      else if (close) {
        const closed = await closeMinutesAction(place, id).catch(() => ({ ok: false, error: NETWORK }) as const);
        if (closed.ok) showSuccess(`سُجّل المحضر برقم ${number} وأُقفل. ينتظر الآن اعتماد القائد.`);
        else showError(`سُجّل المحضر برقم ${number} ولم يُقفل. ${closed.error}`);
      } else showSuccess(`سُجّل المحضر برقم ${number}.`);
      router.push(`/admin/meetings/${place}/${id}`);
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
        <HeadingFields value={value} today={today} next={next} first={first} />
        <FilesInput label="ملفّ المحضر (اختياري، ويمكن إضافته لاحقًا)" hint={MINUTES_FILE_HINT} onChange={setFiles} />
        {files > 0 && (
          <label className="flex items-start gap-2 text-sm leading-6 text-brand-ink">
            <input type="checkbox" name="close" className="mt-1.5 h-4 w-4 accent-brand-purple" />
            <span>
              المحضر كامل في الملفّ: أقفِله الآن ليعتمده القائد.
              <span className="block text-xs text-brand-ink/60">اتركها فارغة إن أردت أن تضيف الحضور أو التكليفات أوّلًا.</span>
            </span>
          </label>
        )}
        {progress !== null && <Progress value={progress} />}
        <button type="submit" className={`${buttonClass("primary")} justify-self-start`}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          تسجيل المحضر
        </button>
      </fieldset>
    </form>
  );
}

type Entry = { memberId: string; name: string; office: string; presence: MeetingPresenceKey | null };

const CHIP: Record<MeetingPresenceKey, string> = {
  PRESENT: "border-emerald-600 bg-emerald-600 text-white",
  EXCUSED: "border-amber-500 bg-amber-500 text-white",
  ABSENT: "border-red-600 bg-red-600 text-white",
};

/** The body's list, one tap per name; a second tap clears it. */
export function AttendanceFields({ entries }: { entries: Entry[] }) {
  const [marks, setMarks] = useState<Record<string, MeetingPresenceKey | null>>(() => Object.fromEntries(entries.map((e) => [e.memberId, e.presence])));
  const unmarked = entries.filter((e) => !marks[e.memberId]).length;
  return (
    <div>
      {unmarked > 0 && (
        <button
          type="button"
          className={`${buttonClass("secondary")} mb-3`}
          onClick={() => setMarks((m) => Object.fromEntries(entries.map((e) => [e.memberId, m[e.memberId] ?? "PRESENT"])))}
        >
          {unmarked === entries.length ? "الكلّ حاضر" : "الباقون حاضرون"}
        </button>
      )}
      <ul className="divide-y divide-brand-purple/5">
        {entries.map((e) => (
          <li key={e.memberId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5">
            <span className="min-w-0 text-sm">
              <span className="block font-semibold text-brand-ink">{e.name}</span>
              {e.office && <span className="block text-xs text-brand-ink/60">{e.office}</span>}
            </span>
            <span className="flex gap-1.5" role="group" aria-label={`حضور ${e.name}`}>
              {MEETING_PRESENCES.map((p) => {
                const on = marks[e.memberId] === p;
                return (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setMarks((m) => ({ ...m, [e.memberId]: on ? null : p }))}
                    className={`min-h-[36px] rounded-lg border px-3 text-xs font-semibold ${on ? CHIP[p] : "border-brand-purple/20 bg-white text-brand-ink/70 hover:bg-brand-purple-tint"}`}
                  >
                    {MEETING_PRESENCE_LABELS[p]}
                  </button>
                );
              })}
            </span>
            <input type="hidden" name="entry" value={`${e.memberId}:${marks[e.memberId] ?? ""}`} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The previous minutes, read and approved at this meeting: with remarks, or without. */
export function PreviousFields({ number, read, remarks }: { number: string | null; read: boolean; remarks: string }) {
  const [on, setOn] = useState(read);
  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-sm font-semibold text-brand-ink/80">
        <input type="checkbox" name="previousRead" checked={on} onChange={(e) => setOn(e.target.checked)} className="h-4 w-4 accent-brand-purple" />
        <span>
          تُلي محضر الجلسة السابقة{number && <> (<bdi dir="ltr">{number}</bdi>)</>} واعتُمد
        </span>
      </label>
      {on && (
        <Field label="الملاحظات عليه (اختياري)" hint="تصحيح ما ورد في المحضر السابق يُكتب هنا، لأنّ المحضر المعتمَد لا يتغيّر.">
          <textarea name="previousRemarks" rows={2} maxLength={2000} defaultValue={remarks} className={inputClass} />
        </Field>
      )}
    </div>
  );
}

/** The invitation's text, to change if needed and copy into WhatsApp: nothing is sent from here. */
export function CopyInvitation({ text }: { text: string }) {
  const { showError } = useToast();
  const [value, setValue] = useState(text);
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-3">
      <Field label="نصّ الدعوة" hint="لا يُرسل النظام شيئًا بنفسه: انسخ النصّ والصقه في واتساب. ما تغيّره هنا لا يُحفظ.">
        <textarea
          value={value}
          rows={Math.min(18, value.split("\n").length + 1)}
          onChange={(e) => {
            setValue(e.target.value);
            setCopied(false);
          }}
          className={`${inputClass} leading-7`}
        />
      </Field>
      <button
        type="button"
        className={buttonClass("primary")}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
          } catch {
            showError("تعذّر النسخ تلقائيًا. حدّد النصّ وانسخه يدويًا.");
          }
        }}
      >
        {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
        {copied ? "نُسخ" : "نسخ الدعوة"}
      </button>
    </div>
  );
}
