import { ShieldAlert } from "lucide-react";
import { requireActor } from "@/lib/session";
import { answerTo, applyProposal, getMemberHealthScreen, NO_ANSWERS, type HealthAnswers, type HealthField } from "@/modules/registry";
import {
  ANSWER_LABELS,
  BLOOD_TYPE_LABELS,
  HEALTH_CHANGE_STATUS_LABELS,
  HEALTH_FIELD_LABELS,
  HEALTH_QUESTIONS,
  VACCINES,
  formatDateTime,
} from "@/modules/registry/labels";
import { load } from "../../../_registry/load";
import { ActionForm, Disclosure } from "../../../_registry/forms";
import { Badge, Empty, Facts, Field, MemberTabs, PageHeader, Section, inputClass } from "../../../_registry/ui";
import { CustomFieldsBlock } from "../../../_registry/custom-fields-block";
import { approveHealthAction, proposeHealthAction, refuseHealthAction, updateHealthAction, withdrawHealthAction } from "./actions";
import { HealthForm } from "./health-form";
import { fieldName, inFieldOrder, sectionName } from "@/modules/registry/form-view";

export const dynamic = "force-dynamic";

type AnswerKey = keyof typeof ANSWER_LABELS;
type Screen = Awaited<ReturnType<typeof getMemberHealthScreen>>;

const answerTone = (a: AnswerKey) => (a === "YES" ? "amber" : a === "NO" ? "green" : "gray") as "amber" | "green" | "gray";

const When = ({ at }: { at: Date }) => <span className="whitespace-nowrap">{formatDateTime(at)}</span>;

/** One question's answer, with its details. */
function AnswerText({ answers, field }: { answers: HealthAnswers; field: HealthField }) {
  const { value, details } = answerTo(answers, field);
  if (field === "bloodType") return value ? <bdi dir="ltr">{BLOOD_TYPE_LABELS[value as keyof typeof BLOOD_TYPE_LABELS]}</bdi> : "لم تُقدَّم";
  return (
    <>
      {ANSWER_LABELS[value as AnswerKey]}
      {details && <span className="whitespace-pre-line">: {details}</span>}
    </>
  );
}

/**
 * A change proposed by the unit's secretary that waits for the troop
 * secretary (increment 12a2): shown to every reader of this page, so nobody
 * relies on an answer about to change; decided, or taken back, from here.
 */
function WaitingChange({
  memberId,
  now,
  seen,
  waiting,
  can,
  name,
}: {
  memberId: string;
  now: HealthAnswers;
  seen: string;
  waiting: NonNullable<Screen["waiting"]>;
  can: Screen["can"];
  name: (field: HealthField) => string;
}) {
  const next = applyProposal(now, waiting.proposed);
  return (
    <section className="mb-6 rounded-2xl border border-amber-300 bg-amber-50/60 p-5 shadow-sm">
      <h2 className="font-display text-lg font-bold text-amber-900">تعديل بانتظار الموافقة</h2>
      <p className="mt-1 text-sm leading-6 text-amber-900/90">
        اقترحه {waiting.mine ? "حسابك" : `حساب «${waiting.by}»`} في <When at={waiting.proposedAt} />، ولم يوافق عليه أمين سرّ الفوج بعد. البيانات السارية هي
        الحالية، لا المقترحة.
      </p>
      <ul className="mt-4 space-y-2">
        {waiting.fields.map((f) => (
          <li key={f} className="rounded-xl border border-amber-200 bg-white p-3 text-sm leading-6">
            <span className="block font-semibold text-brand-ink">{name(f)}</span>
            <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
              <dt className="text-brand-ink/55">الحالي</dt>
              <dd className="text-brand-ink/80">
                <AnswerText answers={now} field={f} />
              </dd>
              <dt className="font-semibold text-amber-900">المقترح</dt>
              <dd className="font-semibold text-brand-ink">
                <AnswerText answers={next} field={f} />
              </dd>
            </dl>
          </li>
        ))}
      </ul>
      {can.decide && (
        <div className="mt-4 flex flex-wrap items-start gap-3">
          <ActionForm
            action={approveHealthAction.bind(null, memberId, waiting.id, seen)}
            submitLabel="الموافقة وحفظ التعديل"
            success="سرى التعديل على ملفّ العضو."
            className=""
          />
          <Disclosure label="رفض التعديل">
            <ActionForm
              action={refuseHealthAction.bind(null, memberId, waiting.id)}
              submitLabel="رفض"
              variant="danger"
              success="رُفض التعديل، وبقيت البيانات كما هي."
            >
              <Field label="السبب" hint="يقرؤه من اقترح التعديل، في هذه الصفحة وحدها.">
                <textarea name="reason" rows={2} maxLength={500} required className={inputClass} />
              </Field>
            </ActionForm>
          </Disclosure>
        </div>
      )}
      {can.withdraw && (
        <div className="mt-4">
          <ActionForm
            action={withdrawHealthAction.bind(null, memberId, waiting.id)}
            submitLabel="سحب التعديل"
            variant="secondary"
            confirm="سحب هذا التعديل؟ تُمحى الإجابات المقترحة."
            success="سُحب التعديل، وبقيت البيانات كما هي."
            className=""
          />
        </div>
      )}
    </section>
  );
}

/**
 * A member's health profile (protected data). Only roles holding the health
 * permission on the member reach this page, and every opening of it is
 * recorded in the audit log by the service before the data is returned.
 */
export default async function MemberHealthPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  const { member, form, health, seen, custom, waiting, past, can } = await load(() => getMemberHealthScreen(actor, id));
  // The questions as the published form names and orders them (13a).
  const name = (key: HealthField) => fieldName(form, `health.${key}`, HEALTH_FIELD_LABELS[key]);
  const names = {
    bloodType: name("bloodType"),
    vaccines: inFieldOrder(form, VACCINES, (v) => `health.${v.key}`).map((v) => ({ key: v.key, label: name(v.key) })),
    questions: inFieldOrder(form, HEALTH_QUESTIONS, (q) => `health.${q.key}`).map((q) => ({ key: q.key, label: name(q.key) })),
  };
  const h = health ?? { ...NO_ANSWERS, updatedAt: null };
  // Remounted when the answers or the waiting change move, so a form never sends back older answers than the page shows.
  const formKey = `${seen}/${waiting?.id ?? ""}`;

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

      {waiting && <WaitingChange memberId={member.id} now={h} seen={seen} waiting={waiting} can={can} name={name} />}

      <Section title={sectionName(form, "health")} description={h.updatedAt ? `آخر تعديل: ${formatDateTime(h.updatedAt)}` : undefined}>
        {!health && <Empty>لم تُسجَّل بيانات صحية بعد.</Empty>}
        {health && (
          <>
            <Facts
              items={[
                { label: names.bloodType, value: h.bloodType ? <span dir="ltr">{BLOOD_TYPE_LABELS[h.bloodType]}</span> : null },
                ...names.vaccines.map((v) => ({ label: v.label, value: ANSWER_LABELS[h[v.key]] })),
              ]}
            />
            <ul className="mt-5 space-y-3">
              {names.questions.map((q) => (
                <li key={q.key} className="rounded-xl border border-brand-purple/10 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-brand-ink">{q.label}</span>
                    <Badge tone={answerTone(h[q.key])}>{ANSWER_LABELS[h[q.key]]}</Badge>
                    {waiting?.fields.includes(q.key) && <Badge tone="amber">تعديل ينتظر الموافقة</Badge>}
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
              <HealthForm
                key={formKey}
                action={updateHealthAction.bind(null, member.id, seen)}
                answers={h}
                names={names}
                submitLabel="حفظ"
                success="تمّ الحفظ."
              />
            </Disclosure>
          </div>
        )}
        {can.propose && (
          <div className="mt-5">
            <Disclosure label={waiting ? "تغيير التعديل المقترح" : "اقتراح تعديل"}>
              <p className="mb-4 text-sm leading-6 text-brand-ink/70">
                يُرسل التعديل إلى أمين سرّ الفوج، ولا تتغيّر بيانات العضو قبل موافقته.
                {waiting && " يبدأ هذا النموذج من التعديل الذي ينتظر، ويحلّ محلّه عند الإرسال."}
              </p>
              <HealthForm
                key={formKey}
                action={proposeHealthAction.bind(null, member.id, seen, waiting?.id ?? null)}
                answers={waiting ? applyProposal(h, waiting.proposed) : h}
                names={names}
                submitLabel="إرسال للموافقة"
                success="أُرسل التعديل إلى أمين سرّ الفوج."
              />
            </Disclosure>
          </div>
        )}
        <CustomFieldsBlock memberId={member.id} sectionKey="health" fields={custom.fields} form={custom.form} />
      </Section>

      {past.length > 0 && (
        <Section title="آخر التعديلات المقترحة" description="تُمحى الإجابات المقترحة بعد الموافقة أو الرفض، ويبقى هنا ما تناولته، ومن اقترحها، ومن وافق عليها أو رفضها.">
          <ul className="space-y-3">
            {past.map((p) => (
              <li key={p.id} className="rounded-xl border border-brand-purple/10 p-3 text-sm leading-6">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={p.approved ? "green" : "red"}>{HEALTH_CHANGE_STATUS_LABELS[p.approved ? "APPROVED" : "REFUSED"]}</Badge>
                  <span className="font-semibold text-brand-ink">{p.fields.map(name).join("، ")}</span>
                </div>
                <p className="mt-1 text-brand-ink/65">
                  اقترحه حساب «{p.by}» في <When at={p.proposedAt} />
                  {p.closedAt && (
                    <>
                      ، و{p.approved ? "وافق عليه" : "رفضه"} حساب «{p.closedBy}» في <When at={p.closedAt} />
                    </>
                  )}
                  .
                </p>
                {p.note && <p className="mt-1 whitespace-pre-line text-brand-ink">السبب: {p.note}</p>}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
