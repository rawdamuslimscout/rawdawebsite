"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useToast } from "../ToastProvider";
import { FUND_CURRENCY_LABELS, FUND_KIND_LABELS, FUND_KINDS, type FundCurrencyKey, type FundDirectionKey, type FundKindKey } from "@/modules/registry/fund-rules";
import { MAX_FIRST_NUMBER } from "@/modules/registry/register-rules";
import type { ActionResult } from "../_registry/types";
import { buttonClass } from "../_registry/buttons";
import { NETWORK } from "../_registry/put-file";
import { chosenFiles, filesProblem, FilesInput, Progress, sendFiles } from "../_registry/register-files";
import { Field, FieldGrid, inputClass } from "../_registry/ui";
import { createFundEntryAction, finishFundFileAction, startFundFileAction } from "./actions";

/** The cash book's forms (increment 12c1): recording an entry with its invoices. */

export type ActivityOption = { id: string; title: string; date: Date; where: string; cancelled: boolean };

const day = (d: Date) => d.toISOString().slice(0, 10);
const cut = (s: string, max = 50) => (s.length > max ? `${s.slice(0, max)}…` : s);

/** «النشاط»: of the fund's branch of the troop. */
export function ActivityField({ options, value }: { options: ActivityOption[]; value: string | null }) {
  return (
    <Field label="النشاط (اختياري)" hint="إن كان القيد لنشاط: رسمه، أو ما صُرف عليه.">
      <select name="activityId" defaultValue={value ?? ""} className={inputClass}>
        <option value="">ليس لنشاط</option>
        {options.map((a) => (
          <option key={a.id} value={a.id}>
            {cut(a.title)}، {a.where}، {day(a.date)}
            {a.cancelled ? " (ملغى)" : ""}
          </option>
        ))}
      </select>
    </Field>
  );
}

/**
 * The kinds an entry may take: the opening balance only for money in, once
 * per currency. Controlled by the new entry's form (`value`), or not (`current`).
 */
export function KindField({
  current,
  value,
  onChange,
  direction,
  openingAllowed,
}: {
  current?: FundKindKey;
  value?: FundKindKey | "";
  onChange?: (kind: FundKindKey) => void;
  direction: FundDirectionKey | null;
  openingAllowed: boolean;
}) {
  const kinds = FUND_KINDS.filter((k) => k !== "OPENING" || (direction === "IN" && openingAllowed) || current === "OPENING");
  const chosen = onChange ? { value: value ?? "", onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onChange(e.target.value as FundKindKey) } : { defaultValue: current ?? "" };
  return (
    <Field label="النوع">
      <select name="kind" required {...chosen} className={inputClass}>
        {!current && (
          <option value="" disabled>
            اختر
          </option>
        )}
        {kinds.map((k) => (
          <option key={k} value={k}>
            {FUND_KIND_LABELS[k]}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** A fund's first entry: its serial may go on from the paper book's. */
export function FirstSerial({ serial = 1 }: { serial?: number }) {
  return (
    <div className="rounded-xl bg-amber-50 p-4">
      <p className="mb-3 text-sm leading-6 text-amber-900">
        هذا أوّل قيد في هذا الصندوق. إن كان للصندوق دفتر ورقي، فاكتبوا الرقم الذي يلي آخر متسلسل فيه، وسجّلوا رصيده المنقول قيدًا من نوع «رصيد منقول». بعده يتسلسل الترقيم وحده.
      </p>
      <Field label="المتسلسل">
        <input name="serial" type="number" min={1} max={MAX_FIRST_NUMBER} required defaultValue={serial} inputMode="numeric" dir="ltr" className={inputClass} />
      </Field>
    </div>
  );
}

function Choice<T extends string>({ name, values, labels, value, onChange }: { name: string; values: readonly T[]; labels: Record<T, string>; value: T | null; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {values.map((v) => (
        <label
          key={v}
          className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3.5 py-2.5 text-sm font-semibold ${value === v ? "border-brand-purple bg-brand-purple-tint text-brand-purple" : "border-brand-purple/15 text-brand-ink"}`}
        >
          <input type="radio" name={name} value={v} required checked={value === v} onChange={() => onChange(v)} className="accent-brand-purple" />
          {labels[v]}
        </label>
      ))}
    </div>
  );
}

const DIRECTION_LABELS: Record<FundDirectionKey, string> = { IN: "داخل: قبضٌ في الصندوق", OUT: "خارج: صرفٌ من الصندوق" };

/**
 * Recording an entry. The entry is saved first and takes its serial; its
 * invoices follow. If one fails, the entry's own page opens with the reason,
 * and the file is added there.
 */
export function FundEntryForm({
  place,
  today,
  minDate,
  first,
  openingsTaken,
  activities,
}: {
  place: string;
  today: string;
  /** The day after the last audit: nothing is recorded on or before it. */
  minDate?: string;
  first: boolean;
  openingsTaken: FundCurrencyKey[];
  activities: ActivityOption[];
}) {
  const router = useRouter();
  const { showSuccess, showError } = useToast();
  const [direction, setDirection] = useState<FundDirectionKey | null>(null);
  const [currency, setCurrency] = useState<FundCurrencyKey>("USD");
  const [kind, setKind] = useState<FundKindKey | "">("");
  const openingAllowed = !openingsTaken.includes(currency);
  // An opening balance chosen, then money out or a currency that has one: choose again.
  const shownKind = kind === "OPENING" && !(direction === "IN" && openingAllowed) ? "" : kind;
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
      let result: ActionResult<{ id: string; serial: number }>;
      try {
        result = await createFundEntryAction(place, form);
      } catch {
        return showError(NETWORK);
      }
      if (!result.ok) return showError(result.error);
      const { id, serial } = result.data;
      const refused = files.length ? await sendFiles(files, { start: startFundFileAction.bind(null, id), finish: finishFundFileAction.bind(null, place, id) }, setProgress) : null;
      if (refused) showError(`سُجّل القيد بالمتسلسل ${serial}، ولم تُرفع فاتورته. ${refused} أضِفها من هذه الصفحة.`);
      else showSuccess(`سُجّل القيد بالمتسلسل ${serial}.`);
      router.push(`/admin/funds/${place}/${id}`);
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
        <Choice name="direction" values={["IN", "OUT"] as const} labels={DIRECTION_LABELS} value={direction} onChange={setDirection} />
        <FieldGrid>
          <Field label="المبلغ" hint={currency === "USD" ? "مثال: 15 أو 12.50" : "مثال: 1,500,000، بلا كسور"}>
            <input name="amount" required maxLength={40} inputMode="decimal" autoComplete="off" dir="ltr" className={inputClass} />
          </Field>
          <Field label="العملة">
            <Choice name="currency" values={["USD", "LBP"] as const} labels={FUND_CURRENCY_LABELS} value={currency} onChange={setCurrency} />
          </Field>
        </FieldGrid>
        <FieldGrid>
          <KindField value={shownKind} onChange={setKind} direction={direction} openingAllowed={openingAllowed} />
          <Field label="التاريخ" hint={minDate ? "دُقّق الصندوق حتى ما قبل أوّل يوم يُسمح به هنا." : undefined}>
            <input type="date" name="date" required defaultValue={today} max={today} min={minDate} className={inputClass} />
          </Field>
        </FieldGrid>
        <Field label="البيان" hint="ما قُبض أو صُرف، وممّن أو لمن: اشتراكات كانون الأوّل من الوحدة، حبال من محلّ…">
          <input name="description" required maxLength={300} className={inputClass} />
        </Field>
        <ActivityField options={activities} value={null} />
        <Field label="ملاحظات (اختيارية)">
          <textarea name="notes" rows={2} maxLength={2000} className={inputClass} />
        </Field>
        {first && <FirstSerial />}
        <FilesInput label="الفاتورة أو الإيصال (اختياري، ويمكن إضافته لاحقًا)" hint="صورة الفاتورة أو الإيصال:" />
        {progress !== null && <Progress value={progress} />}
        <button type="submit" className={`${buttonClass("primary")} justify-self-start`}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          تسجيل القيد
        </button>
      </fieldset>
    </form>
  );
}
