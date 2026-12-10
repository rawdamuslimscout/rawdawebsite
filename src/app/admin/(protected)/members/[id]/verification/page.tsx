import { requireActor } from "@/lib/session";
import { getMemberVerificationScreen } from "@/modules/registry";
import {
  FILE_FIELD_STATE_LABELS,
  REGISTRY_STATUS_LABELS,
  RESPONSE_STATE_LABELS,
  REVIEW_DECISION_LABELS,
  SECTION_STATUS_LABELS,
  formatDateTime,
} from "@/modules/registry/labels";
import { load } from "../../../_registry/load";
import { ActionForm, Disclosure } from "../../../_registry/forms";
import { Badge, Empty, Field, MemberTabs, PageHeader, Section, inputClass } from "../../../_registry/ui";
import { clearResponseAction, requestChangesAction, setResponseAction, submitForReviewAction, verifySectionAction } from "./actions";

export const dynamic = "force-dynamic";

const STATUS_TONE = { PENDING: "amber", VERIFIED: "green", CHANGES_REQUESTED: "red" } as const;
const REGISTRY_TONE = { DRAFT: "gray", PENDING_REVIEW: "amber", CHANGES_REQUESTED: "red", VERIFIED: "green", ARCHIVED: "gray" } as const;
const FIELD_TONE = { value: "green", UNKNOWN: "purple", NOT_APPLICABLE: "purple", missing: "red" } as const;
const FIELD_STATE = { value: "مكتمل", UNKNOWN: RESPONSE_STATE_LABELS.UNKNOWN, NOT_APPLICABLE: RESPONSE_STATE_LABELS.NOT_APPLICABLE, missing: "ناقص" } as const;
const FILE_TONE = { none: "gray", pending: "amber", verified: "green", rejected: "red" } as const;

const BLOCKED = {
  NOT_SUBMITTED: "يُرسل الملف للمراجعة أولًا، ثم يُتحقّق من أقسامه.",
  FOUR_EYES: "أنت آخر من عدّل هذا القسم: يتحقّق منه شخص آخر.",
} as const;

/**
 * Completion and verification of a member's file (02 §9). Each section the
 * reader may see shows its state, its missing required fields, its last
 * edit and its reviews; the forms appear only to those who may use them, and
 * the services check again (four eyes, last edit seen, completeness). A
 * section's documents (increment 5b) are reviewed on the documents page
 * before the section is verified.
 */
export default async function MemberVerificationPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  const { member, sections, can } = await load(() => getMemberVerificationScreen(actor, id));
  const m = member.id;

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
      <MemberTabs memberId={m} current="verification" show={{ profile: can.viewProfile, health: can.viewHealth }} />

      <Section
        title="حالة الملف"
        description="اكتمال الحقول لا يعني اعتماد الملف: يُتحقّق من كلّ قسم على حدة، ولا يتحقّق من القسم من كان آخر من عدّله. أيّ تعديل لاحق يعيد القسم إلى المراجعة."
      >
        <div className="flex flex-wrap items-center gap-3">
          <Badge tone={REGISTRY_TONE[member.registryStatus]}>{REGISTRY_STATUS_LABELS[member.registryStatus]}</Badge>
          {can.submit && (
            <ActionForm
              action={submitForReviewAction.bind(null, m)}
              submitLabel="إرسال الملف للمراجعة"
              success="أُرسل الملف للمراجعة."
              confirm="يُرسل الملف للمراجعة ليتحقّق من أقسامه شخص آخر. متابعة؟"
              className=""
            />
          )}
        </div>
      </Section>

      {sections.length === 0 && <Empty>لا تظهر أقسام هذا الملف لأدوارك.</Empty>}

      {sections.map((s) => {
        const missing = s.required.filter((f) => f.state === "missing");
        return (
          <Section
            key={s.key}
            title={s.label}
            actions={<Badge tone={STATUS_TONE[s.status]}>{SECTION_STATUS_LABELS[s.status]}</Badge>}
            description={
              s.lastEdit
                ? `آخر تعديل: ${formatDateTime(s.lastEdit.at)}${s.lastEdit.by ? `، ${s.lastEdit.by}` : ""}.`
                : "لم يُعدَّل هذا القسم بعد."
            }
          >
            {s.required.length > 0 ? (
              <ul className="mb-4 space-y-2">
                {s.required.map((f) => (
                  <li key={f.key} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold text-brand-ink/80">{f.label}</span>
                    <Badge tone={FIELD_TONE[f.state]}>{FIELD_STATE[f.state]}</Badge>
                    {f.originalValue && <span className="text-xs text-brand-ink/55">(الأصل: {f.originalValue})</span>}
                    {f.canRespond && f.state === "missing" && (
                      <Disclosure label="غير معروف / لا ينطبق">
                        <ActionForm action={setResponseAction.bind(null, m, f.key)} submitLabel="تسجيل" success="سُجّلت الإجابة.">
                          <Field label="الإجابة">
                            <select name="state" className={inputClass} defaultValue={f.responses[0]}>
                              {f.responses.map((r) => (
                                <option key={r} value={r}>
                                  {RESPONSE_STATE_LABELS[r]}
                                </option>
                              ))}
                            </select>
                          </Field>
                        </ActionForm>
                      </Disclosure>
                    )}
                    {f.canRespond && (f.state === "UNKNOWN" || f.state === "NOT_APPLICABLE") && (
                      <ActionForm
                        action={clearResponseAction.bind(null, m, f.key)}
                        submitLabel="إلغاء الإجابة"
                        variant="secondary"
                        success="أُلغيت الإجابة."
                        className=""
                      />
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mb-4 text-sm text-brand-ink/60">لا حقول مطلوبة في هذا القسم حاليًا.</p>
            )}
            {s.files.length > 0 && (
              <div className="mb-4">
                <p className="mb-2 text-xs font-bold text-brand-purple">الوثائق</p>
                <ul className="space-y-2">
                  {s.files.map((f) => (
                    <li key={f.key} className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-semibold text-brand-ink/80">
                        {f.label}
                        {f.required ? " *" : ""}
                      </span>
                      <Badge tone={FILE_TONE[f.state]}>{FILE_FIELD_STATE_LABELS[f.state]}</Badge>
                      {/* A full page load: only the documents page may send files to storage. */}
                      <a href={`/admin/members/${m}/documents?field=${encodeURIComponent(f.key)}`} className="text-xs font-semibold text-brand-purple underline">
                        الوثائق
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {s.recordDocumentsPending > 0 && (
              <p className="mb-4 text-sm text-amber-800">
                {s.recordDocumentsPending === 1 ? "وثيقة واحدة" : `${s.recordDocumentsPending} وثائق`} لبنود هذا القسم بانتظار التحقّق.{" "}
                {/* A full page load: only the documents page may send files to storage. */}
                <a href={`/admin/members/${m}/documents`} className="text-xs font-semibold text-brand-purple underline">
                  الوثائق
                </a>
              </p>
            )}
            {s.partial && <p className="mb-4 text-xs text-brand-ink/55">الحقول المقيّدة (الجنسية والسجلّ) لا تظهر لأدوارك.</p>}

            {s.can.blocked && <p className="mb-4 text-sm text-amber-800">{BLOCKED[s.can.blocked]}</p>}
            {s.can.review && (
              <div className="mb-4 flex flex-wrap items-start gap-3">
                {s.can.verify ? (
                  <ActionForm
                    action={verifySectionAction.bind(null, m, s.key, s.seenEditAt ? s.seenEditAt.toISOString() : null)}
                    submitLabel="تمّ التحقّق من القسم"
                    success="سُجّل التحقّق."
                    confirm="تؤكّد أنّك راجعت بيانات هذا القسم وأنّها صحيحة؟"
                    className=""
                  />
                ) : s.can.verifyBlocked === "DOCUMENTS" ? (
                  <p className="text-sm text-red-700">لا يُتحقّق من القسم قبل مراجعة وثائقه: توثيق المطلوب منها، والبتّ فيما ينتظر التحقّق.</p>
                ) : (
                  <p className="text-sm text-red-700">لا يُتحقّق من القسم قبل إكمال حقوله المطلوبة ({missing.length}).</p>
                )}
                <Disclosure label="طلب تعديل" variant="danger">
                  <ActionForm
                    action={requestChangesAction.bind(null, m, s.key, s.seenEditAt ? s.seenEditAt.toISOString() : null)}
                    submitLabel="إرسال الطلب"
                    variant="danger"
                    success="أُرسل طلب التعديل."
                  >
                    <Field label="ما الذي يجب تعديله؟">
                      <textarea name="note" required maxLength={1000} rows={3} className={inputClass} />
                    </Field>
                  </ActionForm>
                </Disclosure>
              </div>
            )}

            {s.history.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer font-semibold text-brand-purple">سجلّ المراجعة ({s.history.length})</summary>
                <ul className="mt-2 space-y-1.5">
                  {s.history.map((h) => (
                    <li key={h.id} className="text-brand-ink/80">
                      <Badge tone={h.decision === "VERIFIED" ? "green" : "red"}>{REVIEW_DECISION_LABELS[h.decision]}</Badge>{" "}
                      <span className="text-xs text-brand-ink/55">
                        {h.by ?? "—"}، {formatDateTime(h.at)}
                      </span>
                      {h.note && <span className="ms-2">{h.note}</span>}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </Section>
        );
      })}
    </div>
  );
}
