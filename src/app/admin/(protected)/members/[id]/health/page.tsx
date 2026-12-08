import { ShieldAlert } from "lucide-react";
import { requireActor } from "@/lib/session";
import { getMemberHealthScreen } from "@/modules/registry";
import { ANSWER_LABELS, BLOOD_TYPE_LABELS, HEALTH_QUESTIONS, VACCINES, formatDateTime } from "@/modules/registry/labels";
import { load } from "../../../_registry/load";
import { ActionForm, Disclosure } from "../../../_registry/forms";
import { Badge, Empty, Facts, Field, FieldGrid, MemberTabs, PageHeader, Section, inputClass } from "../../../_registry/ui";
import { CustomFieldsBlock } from "../../../_registry/custom-fields-block";
import { updateHealthAction } from "./actions";

export const dynamic = "force-dynamic";

type AnswerKey = keyof typeof ANSWER_LABELS;

function AnswerSelect({ name, value }: { name: string; value: AnswerKey }) {
  return (
    <select name={name} defaultValue={value} className={inputClass}>
      {(Object.keys(ANSWER_LABELS) as AnswerKey[]).map((k) => (
        <option key={k} value={k}>
          {ANSWER_LABELS[k]}
        </option>
      ))}
    </select>
  );
}

const answerTone = (a: AnswerKey) => (a === "YES" ? "amber" : a === "NO" ? "green" : "gray") as "amber" | "green" | "gray";

/**
 * A member's health profile (protected data). Only roles holding the health
 * permission on the member reach this page, and every opening of it is
 * recorded in the audit log by the service before the data is returned.
 */
export default async function MemberHealthPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  const { member, health, custom, can } = await load(() => getMemberHealthScreen(actor, id));
  const h = health ?? {
    bloodType: null,
    tripleVaccine: "NOT_PROVIDED" as const,
    polioVaccine: "NOT_PROVIDED" as const,
    otherVaccines: "NOT_PROVIDED" as const,
    chronicDiseases: "NOT_PROVIDED" as const,
    chronicDiseasesDetails: null,
    medicalGlasses: "NOT_PROVIDED" as const,
    medicalGlassesDetails: null,
    surgery: "NOT_PROVIDED" as const,
    surgeryDetails: null,
    regularMedication: "NOT_PROVIDED" as const,
    regularMedicationDetails: null,
    medicationAllergies: "NOT_PROVIDED" as const,
    medicationAllergiesDetails: null,
    updatedAt: null,
  };

  return (
    <div>
      <PageHeader
        title={member.fullName}
        back={{ href: "/admin/members", label: "الأعضاء" }}
        subtitle={
          <Badge>
            <span dir="ltr">{member.memberCode}</span>
          </Badge>
        }
      />
      <MemberTabs memberId={member.id} current="health" show={{ profile: can.viewProfile, health: true }} />

      <p className="mb-6 flex items-start gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        بيانات صحية محميّة: لا تُنسخ ولا تُرسل خارج البوابة. كلّ فتح لهذه الصفحة يُسجَّل في سجلّ العمليات باسمك.
      </p>

      <Section title="الوضع الصحي" description={h.updatedAt ? `آخر تعديل: ${formatDateTime(h.updatedAt)}` : undefined}>
        {!health && <Empty>لم تُسجَّل بيانات صحية بعد.</Empty>}
        {health && (
          <>
            <Facts
              items={[
                { label: "فئة الدم", value: h.bloodType ? <span dir="ltr">{BLOOD_TYPE_LABELS[h.bloodType]}</span> : null },
                ...VACCINES.map((v) => ({ label: v.label, value: ANSWER_LABELS[h[v.key]] })),
              ]}
            />
            <ul className="mt-5 space-y-3">
              {HEALTH_QUESTIONS.map((q) => (
                <li key={q.key} className="rounded-xl border border-brand-purple/10 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-brand-ink">{q.label}</span>
                    <Badge tone={answerTone(h[q.key])}>{ANSWER_LABELS[h[q.key]]}</Badge>
                  </div>
                  {h[`${q.key}Details`] && <p className="mt-2 whitespace-pre-line text-sm leading-6 text-brand-ink/80">{h[`${q.key}Details`]}</p>}
                </li>
              ))}
            </ul>
          </>
        )}

        {can.edit && (
          <div className="mt-5">
            <Disclosure label={health ? "تعديل الوضع الصحي" : "تسجيل الوضع الصحي"}>
              <ActionForm action={updateHealthAction.bind(null, member.id)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                <FieldGrid>
                  <Field label="فئة الدم">
                    <select name="bloodType" defaultValue={h.bloodType ?? ""} className={inputClass}>
                      <option value="">لم تُقدَّم</option>
                      {(Object.keys(BLOOD_TYPE_LABELS) as (keyof typeof BLOOD_TYPE_LABELS)[]).map((k) => (
                        <option key={k} value={k}>
                          {BLOOD_TYPE_LABELS[k]}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {VACCINES.map((v) => (
                    <Field key={v.key} label={v.label}>
                      <AnswerSelect name={v.key} value={h[v.key]} />
                    </Field>
                  ))}
                </FieldGrid>
                {HEALTH_QUESTIONS.map((q) => (
                  <FieldGrid key={q.key}>
                    <Field label={q.label}>
                      <AnswerSelect name={q.key} value={h[q.key]} />
                    </Field>
                    <Field label="التفاصيل" hint="مطلوبة عند الإجابة بـ«نعم»، وتُمحى إن تغيّرت الإجابة.">
                      <textarea name={`${q.key}Details`} rows={2} maxLength={1000} defaultValue={h[`${q.key}Details`] ?? ""} className={inputClass} />
                    </Field>
                  </FieldGrid>
                ))}
              </ActionForm>
            </Disclosure>
          </div>
        )}
        <CustomFieldsBlock memberId={member.id} sectionKey="health" fields={custom.fields} />
      </Section>
    </div>
  );
}
