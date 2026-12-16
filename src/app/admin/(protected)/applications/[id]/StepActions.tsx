"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { ActionForm } from "../../_registry/forms";
import { buttonClass, type Variant } from "../../_registry/buttons";
import type { ActionResult } from "../../_registry/types";
import { inputClass } from "../../_registry/ui";

export type StepChoice = {
  step: string;
  /** What the button does, as a verb («الاعتذار عن الطلب»). */
  action: string;
  /** The step's name («معتذَر عنه»). */
  label: string;
  hint: string;
  needsReason: boolean;
  variant: Variant;
};

/**
 * The steps an application may move to, as buttons. Choosing one asks for its
 * reason (required where 09 §3 says so) before anything changes; the server
 * checks the step and the reason again.
 */
export function StepActions({ action, choices }: { action: (form: FormData) => Promise<ActionResult>; choices: StepChoice[] }) {
  const [chosen, setChosen] = useState<StepChoice | null>(null);

  if (chosen) {
    return (
      <div className="rounded-xl border border-brand-purple/15 bg-brand-cream/70 p-3.5">
        <div className="flex items-start justify-between gap-2">
          <p className="text-sm font-bold text-brand-ink">
            نقل الطلب إلى «{chosen.label}»
            <span className="mt-0.5 block text-xs font-normal text-brand-ink/55">{chosen.hint}</span>
          </p>
          <button
            type="button"
            onClick={() => setChosen(null)}
            aria-label="إلغاء"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-brand-ink/50 hover:bg-white hover:text-brand-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <ActionForm action={action} submitLabel="تأكيد" variant={chosen.variant === "danger" ? "danger" : "primary"} success="تغيّرت حالة الطلب." className="mt-3 grid grid-cols-1 gap-3">
          <input type="hidden" name="to" value={chosen.step} />
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-brand-ink/75">{chosen.needsReason ? "السبب (مطلوب)" : "ملاحظة على التغيير (اختيارية)"}</span>
            <textarea name="reason" required={chosen.needsReason} rows={2} maxLength={500} autoFocus className={`${inputClass} resize-y leading-6`} />
            <span className="mt-1 block text-[11px] leading-4 text-brand-ink/50">لا يراه إلّا من يطّلع على الطلبات، ويُحذف مع بيانات الطلب.</span>
          </label>
        </ActionForm>
      </div>
    );
  }

  return (
    <div className="grid gap-2">
      {choices.map((c) => (
        <button key={c.step} type="button" onClick={() => setChosen(c)} className={`${buttonClass(c.variant)} w-full justify-between text-start`}>
          <span>{c.action}</span>
          <span className="text-[11px] font-normal opacity-60">{c.label}</span>
        </button>
      ))}
    </div>
  );
}
