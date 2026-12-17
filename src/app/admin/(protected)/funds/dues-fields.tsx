"use client";

import { useEffect, useState } from "react";
import { DUES_FREQUENCIES, DUES_FREQUENCY_LABELS, type DuesFrequencyKey } from "@/modules/registry/dues-rules";
import { formatMoney, FUND_CURRENCIES, FUND_CURRENCY_LABELS, type FundCurrencyKey } from "@/modules/registry/fund-rules";
import { Field, inputClass } from "../_registry/ui";

/** The dues' form pieces (increment 12c2) that change as they are filled in. */

/**
 * How often, how much, in which currency, from when: a week's dues start on
 * any day (the meeting's, as a rule), a month's or a year's on a month.
 */
export function RateFields({
  today,
  frequency: initial = "MONTHLY",
  currency = "USD",
  startLabel = "يبدأ في",
}: {
  /** «2026-12-17». */
  today: string;
  frequency?: DuesFrequencyKey;
  currency?: FundCurrencyKey;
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
        <Field label="المبلغ في كلّ فترة" hint="بالدولار حتى رقمين بعد الفاصلة، وبالليرة بلا كسور.">
          <input name="amount" required inputMode="decimal" autoComplete="off" dir="ltr" className={inputClass} />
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
    </>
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
