import { ShieldAlert } from "lucide-react";
import { requireActor } from "@/lib/session";
import { getMemberHealthScreen, NO_ANSWERS, type HealthField } from "@/modules/registry";
import { ANSWER_LABELS, BLOOD_TYPE_LABELS, HEALTH_FIELD_LABELS, HEALTH_QUESTIONS, VACCINES, formatDateTime } from "@/modules/registry/labels";
import { load } from "../../../_registry/load";
import { Disclosure } from "../../../_registry/forms";
import { Badge, Empty, Facts, MemberTabs, PageHeader, Section } from "../../../_registry/ui";
import { CustomFieldsBlock } from "../../../_registry/custom-fields-block";
import { updateHealthAction } from "./actions";
import { HealthForm } from "./health-form";
import { fieldName, inFieldOrder, sectionName } from "@/modules/registry/form-view";

export const dynamic = "force-dynamic";

type AnswerKey = keyof typeof ANSWER_LABELS;

const answerTone = (a: AnswerKey) => (a === "YES" ? "amber" : a === "NO" ? "green" : "gray") as "amber" | "green" | "gray";

/**
 * A member's health profile. Since 14b whoever may open the member's file
 * reaches this page (not a unit or group the member left), and whoever edits
 * their personal data edits it (06 D132); every opening of it is recorded in
 * the audit log by the service before the data is returned.
 */
export default async function MemberHealthPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  const { member, form, health, seen, custom, can } = await load(() => getMemberHealthScreen(actor, id));
  // The questions as the published form names and orders them (13a).
  const name = (key: HealthField) => fieldName(form, `health.${key}`, HEALTH_FIELD_LABELS[key]);
  const names = {
    bloodType: name("bloodType"),
    vaccines: inFieldOrder(form, VACCINES, (v) => `health.${v.key}`).map((v) => ({ key: v.key, label: name(v.key) })),
    questions: inFieldOrder(form, HEALTH_QUESTIONS, (q) => `health.${q.key}`).map((q) => ({ key: q.key, label: name(q.key) })),
  };
  const h = health ?? { ...NO_ANSWERS, updatedAt: null };
  // Remounted when the answers move, so a form never sends back older answers than the page shows.
  const formKey = seen;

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
        بيانات صحية: لا تُنسخ ولا تُرسل خارج البوابة. كلّ فتح لهذه الصفحة يُسجَّل في سجلّ العمليات باسمك.
      </p>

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
        <CustomFieldsBlock memberId={member.id} sectionKey="health" fields={custom.fields} form={custom.form} />
      </Section>

    </div>
  );
}
