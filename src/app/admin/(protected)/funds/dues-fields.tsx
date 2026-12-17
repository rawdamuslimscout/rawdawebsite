"use client";

import { useEffect, useState } from "react";
import { DUES_FREQUENCIES, DUES_FREQUENCY_LABELS, FREE_FROM_MAX, FREE_FROM_MIN, type DuesFrequencyKey } from "@/modules/registry/dues-rules";
import { formatMoney, FUND_CURRENCIES, FUND_CURRENCY_LABELS, type FundCurrencyKey } from "@/modules/registry/fund-rules";
import { Field, inputClass } from "../_registry/ui";

/** The dues' form pieces (increment 12c2) that change as they are filled in. */

/** A rate's options as the form shows them: amounts as typed, empty when unset. */
export type RateOptionValues = {
  siblingAmount: string;
  councilAmount: string;
  councilSiblingAmount: string;
  siblingsFreeFrom: number | null;
  councilSiblingsFreeFrom: number | null;
};

/**
 * How often, how much, in which currency, from when: a week's dues start on
 * any day (the meeting's, as a rule), a month's or a year's on a month. And,
 * optional, what siblings and council members pay (the troop's circular
 * 15/2026), filled with the current rate's when a new one is added.
 */
export function RateFields({
  today,
  frequency: initial = "MONTHLY",
  currency = "USD",
  amount = "",
  options = null,
  startLabel = "يبدأ في",
}: {
  /** «2026-12-17». */
  today: string;
  frequency?: DuesFrequencyKey;
  currency?: FundCurrencyKey;
  /** The current rate's, as typed. */
  amount?: string;
  options?: RateOptionValues | null;
  startLabel?: string;
}) {
  const [frequency, setFrequency] = useState<DuesFrequencyKey>(initial);
  const weekly = frequency === "WEEKLY";
  return (
    <>
      <Field label="الدورية">
        <select name="frequency" value={frequency} onChange={(e) => setFrequency(e.target.value as DuesFrequencyKey)} className={inputClass}>
          {DUES_FREQUENCIES.map((f) => (
            <option key={f} value={f}>
              {DUES_FREQUENCY_LABELS[f]}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="المبلغ في كلّ فترة" hint="بالدولار حتى رقمين بعد الفاصلة، وبالليرة بلا كسور. مع حسم الإخوة: مبلغ العنصر الأوّل بين إخوته.">
          <input name="amount" required inputMode="decimal" autoComplete="off" dir="ltr" defaultValue={amount} className={inputClass} />
        </Field>
        <Field label="العملة">
          <select name="currency" defaultValue={currency} className={inputClass}>
            {FUND_CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {FUND_CURRENCY_LABELS[c]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field
        label={startLabel}
        hint={
          weekly
            ? "يوم أوّل أسبوع، يوم الاجتماع عادةً: تُعدّ الأسابيع منه."
            : frequency === "MONTHLY"
              ? "الشهر الأوّل: يُدفع عن كلّ شهر من أوّله."
              : "الشهر الذي تبدأ فيه السنة، أيلول للسنة الكشفية: تُعدّ السنوات منه."
        }
      >
        <input
          key={weekly ? "day" : "month"}
          type={weekly ? "date" : "month"}
          name="start"
          required
          defaultValue={weekly ? today : today.slice(0, 7)}
          dir="ltr"
          className={inputClass}
        />
      </Field>
      <SiblingFields options={options} />
    </>
  );
}

const SET = (o: RateOptionValues | null) =>
  !!o && (!!o.siblingAmount || !!o.councilAmount || !!o.councilSiblingAmount || o.siblingsFreeFrom !== null || o.councilSiblingsFreeFrom !== null);

/** The siblings' and the councils' options, each optional (empty: none). */
function SiblingFields({ options }: { options: RateOptionValues | null }) {
  const amountInput = (name: keyof RateOptionValues) => (
    <input name={name} inputMode="decimal" autoComplete="off" dir="ltr" defaultValue={(options?.[name] as string | undefined) ?? ""} className={inputClass} />
  );
  const rankInput = (name: "siblingsFreeFrom" | "councilSiblingsFreeFrom") => (
    <input
      name={name}
      type="number"
      min={FREE_FROM_MIN}
      max={FREE_FROM_MAX}
      step={1}
      dir="ltr"
      defaultValue={options?.[name] ?? ""}
      className={inputClass}
    />
  );
  return (
    <details open={SET(options)} className="rounded-xl border border-brand-purple/10 bg-brand-cream/40 px-4 py-3">
      <summary className="cursor-pointer text-sm font-semibold text-brand-ink">حسم الإخوة والمجالس (اختياري)</summary>
      <p className="mt-2 text-xs leading-6 text-brand-ink/70">
        يُرتَّب الإخوة الذين يشملهم الاشتراك: أعضاء المجالس أوّلًا (من يشغل مهمّة في الفوج أو في وحدة، كما في مجالسها)، ثمّ الأكبر سنًّا. والإخوة
        يُسجَّلون في ملفّات الأعضاء. يبقى الحقل الفارغ بلا حسم.
      </p>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        <Field label="مبلغ العنصر من الأخ الثاني فما فوق" hint="فارغ: كالأوّل.">
          {amountInput("siblingAmount")}
        </Field>
        <Field label="مبلغ عضو المجلس" hint="فارغ: كالعنصر.">
          {amountInput("councilAmount")}
        </Field>
        <Field label="مبلغ عضو المجلس من الأخ الثاني فما فوق" hint="فارغ: كمبلغ عضو المجلس.">
          {amountInput("councilSiblingAmount")}
        </Field>
        <Field label="يُعفى الأخ رقم … فما فوق" hint="مثلًا 4: يُعفى الرابع ومن بعده.">
          {rankInput("siblingsFreeFrom")}
        </Field>
        <Field label="ويُعفى الأخ رقم … فما فوق إن كانوا حتى رقمه كلّهم من المجالس" hint="مثلًا 3: يُعفى الثالث إن كان الثلاثة الأوائل من المجالس.">
          {rankInput("councilSiblingsFreeFrom")}
        </Field>
      </div>
    </details>
  );
}

/** Whole, or a share of each period's amount. */
export function ShareFields({ percent = 100 }: { percent?: number }) {
  const [whole, setWhole] = useState(percent >= 100);
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1.5 text-sm font-semibold text-brand-ink/80">الإعفاء</legend>
      <label className="flex items-center gap-2 text-sm">
        <input type="radio" name="whole" value="1" checked={whole} onChange={() => setWhole(true)} />
        إعفاء كامل
      </label>
      <label className="flex flex-wrap items-center gap-2 text-sm">
        <input type="radio" name="whole" value="0" checked={!whole} onChange={() => setWhole(false)} />
        تخفيض بنسبة
        <input
          name="percent"
          type="number"
          min={1}
          max={99}
          defaultValue={percent < 100 ? percent : 50}
          disabled={whole}
          dir="ltr"
          className={`${inputClass} w-24`}
        />
        ٪ من مبلغ كلّ فترة
      </label>
    </fieldset>
  );
}

/**
 * The total of the boxes ticked on the grid, per currency, read from their
 * data attributes.
 */
export function CollectTotal({ formId }: { formId: string }) {
  const [totals, setTotals] = useState<{ count: number; sums: Record<FundCurrencyKey, number> }>({ count: 0, sums: { USD: 0, LBP: 0 } });
  useEffect(() => {
    const grid = document.getElementById(formId);
    const form = grid?.closest("form") ?? grid;
    if (!grid || !form) return;
    const update = () => {
      const sums = { USD: 0, LBP: 0 };
      const boxes = [...grid.querySelectorAll<HTMLInputElement>('input[name="pay"]:checked')];
      for (const b of boxes) sums[(b.dataset.currency as FundCurrencyKey) ?? "USD"] += Number(b.dataset.cents ?? 0);
      setTotals({ count: boxes.length, sums });
    };
    const later = () => setTimeout(update, 0);
    form.addEventListener("change", update);
    form.addEventListener("reset", later);
    update();
    return () => {
      form.removeEventListener("change", update);
      form.removeEventListener("reset", later);
    };
  }, [formId]);
  const shown = FUND_CURRENCIES.filter((c) => totals.sums[c] > 0);
  return (
    <div aria-live="polite" className="text-sm font-semibold text-brand-ink">
      {totals.count === 0 ? (
        <span className="text-brand-ink/60">لم تُختر دفعة بعد.</span>
      ) : (
        <>
          عدد الدفعات المختارة: {totals.count}، مجموعها {shown.map((c) => formatMoney(totals.sums[c], c)).join(" و")}
        </>
      )}
    </div>
  );
}
