"use client";

import { useState } from "react";
import { BORROWER_KINDS, BORROWER_LABELS, CONDITION_LABELS, type BorrowerKindKey, type EquipmentConditionKey } from "@/modules/registry/equipment-rules";
import type { ActionResult } from "../_registry/types";
import { ActionForm } from "../_registry/forms";
import { Field, FieldGrid, inputClass } from "../_registry/ui";

type Item = { id: string; serial: number; name: string; kind: string; condition: EquipmentConditionKey; inStore: number };

/**
 * A new loan (increment 12d): to whom (a member of the store's level, another
 * level of the troop, or someone outside it by name), from when until when,
 * and how many of each line. Lent in the condition each line is in.
 */
export function LoanForm({
  action,
  redirectTo,
  items,
  members,
  stores,
  today,
  minDate,
}: {
  action: (form: FormData) => Promise<ActionResult<unknown>>;
  redirectTo: string;
  items: Item[];
  members: { id: string; fullName: string; memberCode: string }[];
  stores: { key: string; title: string }[];
  today: string;
  minDate?: string;
}) {
  const [kind, setKind] = useState<BorrowerKindKey>(members.length ? "MEMBER" : "OUTSIDE");
  const [who, setWho] = useState("");
  const [what, setWhat] = useState("");
  const kinds = BORROWER_KINDS.filter((k) => (k === "MEMBER" ? members.length > 0 : k === "PLACE" ? stores.length > 0 : true));
  const shownMembers = who ? members.filter((m) => m.fullName.includes(who) || m.memberCode.includes(who)) : members;
  const matches = (i: Item) => !what || i.name.includes(what) || i.kind.includes(what) || String(i.serial) === what;

  return (
    <ActionForm action={action} submitLabel="تسجيل الإعارة" success="سُجّلت الإعارة." redirectTo={redirectTo}>
      <fieldset className="grid gap-3">
        <legend className="mb-1.5 text-sm font-semibold text-brand-ink/80">المستعير</legend>
        <div className="flex flex-wrap gap-2">
          {kinds.map((k) => (
            <label
              key={k}
              className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3.5 py-2.5 text-sm font-semibold ${kind === k ? "border-brand-purple bg-brand-purple-tint text-brand-purple" : "border-brand-purple/15 text-brand-ink"}`}
            >
              <input type="radio" name="borrowerKind" value={k} checked={kind === k} onChange={() => setKind(k)} className="accent-brand-purple" />
              {BORROWER_LABELS[k]}
            </label>
          ))}
        </div>
        {kind === "MEMBER" && (
          <FieldGrid>
            <Field label="بحث بالاسم أو الرمز">
              <input type="search" value={who} onChange={(e) => setWho(e.target.value)} autoComplete="off" className={inputClass} />
            </Field>
            <Field label="العضو" hint="من أعضاء هذا المستوى اليوم.">
              <select name="memberId" required defaultValue="" className={inputClass}>
                <option value="" disabled>
                  اختر ({shownMembers.length})
                </option>
                {shownMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.fullName} ({m.memberCode})
                  </option>
                ))}
              </select>
            </Field>
          </FieldGrid>
        )}
        {kind === "PLACE" && (
          <Field label="المستوى">
            <select name="borrowerPlace" required defaultValue="" className={inputClass}>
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
        {kind === "OUTSIDE" && (
          <Field label="الاسم" hint="شخص أو جهة من خارج الفوج، كما يُعرف: فوج كذا، جمعية كذا، فلان.">
            <input name="borrowerName" required maxLength={120} className={inputClass} />
          </Field>
        )}
      </fieldset>

      <FieldGrid>
        <Field label="يوم الإعارة">
          <input type="date" name="lentOn" required defaultValue={today} max={today} min={minDate} className={inputClass} />
        </Field>
        <Field label="موعد الإرجاع">
          <input type="date" name="dueOn" required min={minDate} className={inputClass} />
        </Field>
      </FieldGrid>

      <fieldset className="grid gap-3">
        <legend className="mb-1.5 text-sm font-semibold text-brand-ink/80">ما يُعار</legend>
        <p className="text-xs leading-5 text-brand-ink/60">اكتب كمّية ما يُعار من كلّ صنف، واترك الباقي فارغًا. يُعار ما في المخزن فقط.</p>
        {items.length > 8 && (
          <Field label="بحث في الأصناف">
            <input type="search" value={what} onChange={(e) => setWhat(e.target.value)} autoComplete="off" className={inputClass} />
          </Field>
        )}
        <ul className="divide-y divide-brand-purple/5 rounded-xl border border-brand-purple/10 bg-white">
          {items.map((i) => (
            <li key={i.id} className={`flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 ${matches(i) ? "" : "hidden"}`}>
              <span className="min-w-0 text-sm">
                <span className="me-1 font-semibold text-brand-purple">{i.serial}</span>
                <span className="font-semibold text-brand-ink">{i.name}</span>
                <span className="block text-xs text-brand-ink/60">
                  {CONDITION_LABELS[i.condition]}، في المخزن {i.inStore}
                </span>
              </span>
              <input
                name={`qty-${i.id}`}
                aria-label={`كمّية ${i.name}`}
                inputMode="numeric"
                autoComplete="off"
                dir="ltr"
                maxLength={7}
                placeholder="0"
                className={`${inputClass} w-24`}
              />
            </li>
          ))}
        </ul>
      </fieldset>

      <Field label="ملاحظات (اختيارية)">
        <textarea name="notes" rows={2} maxLength={2000} className={inputClass} />
      </Field>
    </ActionForm>
  );
}
