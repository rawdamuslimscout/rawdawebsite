"use client";

import { useState } from "react";
import {
  CONDITION_LABELS,
  EQUIPMENT_CONDITIONS,
  EQUIPMENT_SOURCES,
  SOURCE_LABELS,
  SOURCE_NOTE_HINTS,
  type EquipmentConditionKey,
  type EquipmentSourceKey,
} from "@/modules/registry/equipment-rules";
import { FUND_CURRENCY_LABELS, type FundCurrencyKey } from "@/modules/registry/fund-rules";
import { MAX_FIRST_NUMBER } from "@/modules/registry/register-rules";
import { Field, FieldGrid, inputClass } from "../_registry/ui";

/** The stores' form fields (increment 12d). */

/** «الحالة»: a select, without `except` (a change of condition is to another one). */
export function ConditionField({ name = "condition", label = "الحالة", value, except, hint }: { name?: string; label?: string; value?: EquipmentConditionKey; except?: EquipmentConditionKey; hint?: string }) {
  return (
    <Field label={label} hint={hint}>
      <select name={name} required defaultValue={value ?? ""} className={inputClass}>
        {!value && (
          <option value="" disabled>
            اختر
          </option>
        )}
        {EQUIPMENT_CONDITIONS.filter((c) => c !== except).map((c) => (
          <option key={c} value={c}>
            {CONDITION_LABELS[c]}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** «المصدر» and from whom or where, whose hint follows the source. */
export function SourceFields({ source, note }: { source?: EquipmentSourceKey; note?: string }) {
  const [chosen, setChosen] = useState<EquipmentSourceKey | "">(source ?? "");
  return (
    <FieldGrid>
      <Field label="المصدر">
        <select name="source" required value={chosen} onChange={(e) => setChosen(e.target.value as EquipmentSourceKey)} className={inputClass}>
          {!source && (
            <option value="" disabled>
              اختر
            </option>
          )}
          {EQUIPMENT_SOURCES.map((s) => (
            <option key={s} value={s}>
              {SOURCE_LABELS[s]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="من أين أو ممّن (اختياري)" hint={chosen ? SOURCE_NOTE_HINTS[chosen] : undefined}>
        <input name="sourceNote" maxLength={200} defaultValue={note ?? ""} className={inputClass} />
      </Field>
    </FieldGrid>
  );
}

/** The value of one piece, with its currency, or nothing. */
export function ValueFields({ value, currency }: { value?: string; currency?: FundCurrencyKey | null }) {
  const [chosen, setChosen] = useState<FundCurrencyKey>(currency ?? "USD");
  return (
    <FieldGrid>
      <Field label="قيمة القطعة الواحدة (اختيارية)" hint={chosen === "USD" ? "مثال: 25 أو 12.50" : "مثال: 1,500,000، بلا كسور"}>
        <input name="unitValue" maxLength={40} inputMode="decimal" autoComplete="off" dir="ltr" defaultValue={value ?? ""} className={inputClass} />
      </Field>
      <Field label="العملة">
        <select name="currency" value={chosen} onChange={(e) => setChosen(e.target.value as FundCurrencyKey)} className={inputClass}>
          {(["USD", "LBP"] as const).map((c) => (
            <option key={c} value={c}>
              {FUND_CURRENCY_LABELS[c]}
            </option>
          ))}
        </select>
      </Field>
    </FieldGrid>
  );
}

/** A store's first line: its serial may go on from the paper register's. */
export function FirstSerial({ serial = 1 }: { serial?: number }) {
  return (
    <div className="rounded-xl bg-amber-50 p-4">
      <p className="mb-3 text-sm leading-6 text-amber-900">هذا أوّل صنف في هذا المخزن. إن كان للمخزن سجلّ ورقي، فاكتبوا الرقم الذي يلي آخر متسلسل فيه. بعده يتسلسل الترقيم وحده.</p>
      <Field label="المتسلسل">
        <input name="serial" type="number" min={1} max={MAX_FIRST_NUMBER} required defaultValue={serial} inputMode="numeric" dir="ltr" className={inputClass} />
      </Field>
    </div>
  );
}
