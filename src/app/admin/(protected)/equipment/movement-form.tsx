"use client";

import { useState } from "react";
import { LEAVE_REASON_LABELS, LEAVE_REASONS, MOVEMENT_KINDS, MOVEMENT_LABELS, type EquipmentConditionKey, type LeaveReasonKey, type MovementKindKey } from "@/modules/registry/equipment-rules";
import type { ActionResult } from "../_registry/types";
import { ActionForm } from "../_registry/forms";
import { Field, FieldGrid, inputClass } from "../_registry/ui";
import { ConditionField } from "./fields";

const HINTS: Record<MovementKindKey, string> = {
  LEFT: "خرج من الفوج: تلف، أو فُقد، أو أُهدي. يبقى في السجلّ بتاريخه وسببه.",
  MOVED: "إلى مخزن مستوى آخر من الفوج: يُسجَّل فيه سطرًا جديدًا بالحالة نفسها، في الوقت نفسه.",
  CONDITION: "بعضه أو كلّه صار في حالة أخرى: يصير سطرًا جديدًا بحالته في هذا المخزن.",
};

/**
 * What leaves a line (increment 12d): out of the troop, to another store, or
 * into a line of another condition. Only what is in the store, not what is lent.
 */
export function MovementForm({
  action,
  inStore,
  condition,
  stores,
  today,
  minDate,
}: {
  action: (form: FormData) => Promise<ActionResult<unknown>>;
  inStore: number;
  condition: EquipmentConditionKey;
  stores: { key: string; title: string }[];
  today: string;
  minDate: string;
}) {
  const [kind, setKind] = useState<MovementKindKey>("LEFT");
  const [reason, setReason] = useState<LeaveReasonKey | "">("");
  const kinds = MOVEMENT_KINDS.filter((k) => k !== "MOVED" || stores.length > 0);
  return (
    <ActionForm action={action} submitLabel="تسجيل" success="سُجّلت الحركة.">
      <div className="flex flex-wrap gap-2">
        {kinds.map((k) => (
          <label
            key={k}
            className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3.5 py-2.5 text-sm font-semibold ${kind === k ? "border-brand-purple bg-brand-purple-tint text-brand-purple" : "border-brand-purple/15 text-brand-ink"}`}
          >
            <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="accent-brand-purple" />
            {MOVEMENT_LABELS[k]}
          </label>
        ))}
      </div>
      <p className="text-sm leading-6 text-brand-ink/70">{HINTS[kind]}</p>
      <FieldGrid>
        <Field label="الكمّية" hint={`في المخزن الآن: ${inStore}`}>
          <input name="quantity" required inputMode="numeric" autoComplete="off" dir="ltr" maxLength={7} defaultValue={inStore === 1 ? "1" : ""} className={inputClass} />
        </Field>
        <Field label="التاريخ">
          <input type="date" name="date" required defaultValue={today} max={today} min={minDate} className={inputClass} />
        </Field>
      </FieldGrid>
      {kind === "LEFT" && (
        <Field label="السبب">
          <select name="reason" required value={reason} onChange={(e) => setReason(e.target.value as LeaveReasonKey)} className={inputClass}>
            <option value="" disabled>
              اختر
            </option>
            {LEAVE_REASONS.map((r) => (
              <option key={r} value={r}>
                {LEAVE_REASON_LABELS[r]}
              </option>
            ))}
          </select>
        </Field>
      )}
      {kind === "MOVED" && (
        <Field label="إلى مخزن">
          <select name="to" required defaultValue="" className={inputClass}>
            <option value="" disabled>
              اختر
            </option>
            {stores.map((s) => (
              <option key={s.key} value={s.key}>
                {s.title}
              </option>
            ))}
          </select>
        </Field>
      )}
      {kind === "CONDITION" && <ConditionField label="الحالة الجديدة" except={condition} />}
      <Field label={kind === "LEFT" && reason === "OTHER" ? "ما حصل" : "ملاحظة (اختيارية)"} hint={kind === "LEFT" && reason === "GIVEN" ? "لمن أُهدي، ومناسبته." : undefined}>
        <input name="note" required={kind === "LEFT" && reason === "OTHER"} maxLength={1000} className={inputClass} />
      </Field>
    </ActionForm>
  );
}
