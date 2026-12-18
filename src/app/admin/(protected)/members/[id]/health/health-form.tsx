import { ANSWER_LABELS, BLOOD_TYPE_LABELS, type HEALTH_QUESTIONS, type VACCINES } from "@/modules/registry/labels";
import type { HealthAnswers } from "@/modules/registry";
import type { ActionResult } from "../../../_registry/types";
import { ActionForm } from "../../../_registry/forms";
import { Field, FieldGrid, inputClass } from "../../../_registry/ui";

function AnswerSelect({ name, value }: { name: string; value: keyof typeof ANSWER_LABELS }) {
  return (
    <select name={name} defaultValue={value} className={inputClass}>
      {(Object.keys(ANSWER_LABELS) as (keyof typeof ANSWER_LABELS)[]).map((k) => (
        <option key={k} value={k}>
          {ANSWER_LABELS[k]}
        </option>
      ))}
    </select>
  );
}

type Named<K> = { key: K; label: string };

/**
 * The health questions as one form: saved at once by the troop secretary, or
 * sent for approval by a unit's secretary. Named and ordered as the
 * published form has them (13a).
 */
export function HealthForm({
  action,
  answers,
  names,
  submitLabel,
  success,
}: {
  action: (form: FormData) => Promise<ActionResult>;
  answers: HealthAnswers;
  names: {
    bloodType: string;
    vaccines: Named<(typeof VACCINES)[number]["key"]>[];
    questions: Named<(typeof HEALTH_QUESTIONS)[number]["key"]>[];
  };
  submitLabel: string;
  success: string;
}) {
  return (
    <ActionForm action={action} submitLabel={submitLabel} success={success} reset={false}>
      <div className="space-y-4">
        <FieldGrid>
          <Field label={names.bloodType}>
            <select name="bloodType" defaultValue={answers.bloodType ?? ""} className={inputClass}>
              <option value="">لم تُقدَّم</option>
              {(Object.keys(BLOOD_TYPE_LABELS) as (keyof typeof BLOOD_TYPE_LABELS)[]).map((k) => (
                <option key={k} value={k}>
                  {/* The mark keeps the sign after the letter (A+) in a right-to-left list. */}
                  {`${BLOOD_TYPE_LABELS[k]}\u200E`}
                </option>
              ))}
            </select>
          </Field>
          {names.vaccines.map((v) => (
            <Field key={v.key} label={v.label}>
              <AnswerSelect name={v.key} value={answers[v.key]} />
            </Field>
          ))}
        </FieldGrid>
        {names.questions.map((q) => (
          <FieldGrid key={q.key}>
            <Field label={q.label}>
              <AnswerSelect name={q.key} value={answers[q.key]} />
            </Field>
            <Field label="التفاصيل" hint="مطلوبة عند الإجابة بـ«نعم»، وتُمحى إن تغيّرت الإجابة.">
              <textarea name={`${q.key}Details`} rows={2} maxLength={1000} defaultValue={answers[`${q.key}Details`] ?? ""} className={inputClass} />
            </Field>
          </FieldGrid>
        ))}
      </div>
    </ActionForm>
  );
}
