import Link from "next/link";
import { MessageCircle, Phone } from "lucide-react";
import { requireActor } from "@/lib/session";
import { getJoinApplication } from "@/modules/registry";
import { ageText, OPEN_STEPS } from "@/modules/registry/join-rules";
import { formatDateTime, formatDay, JOIN_NOTE_KIND_LABELS, JOIN_RELATION_LABELS, JOIN_STATUS_LABELS } from "@/modules/registry/labels";
import { load } from "../../_registry/load";
import { ActionForm, Disclosure } from "../../_registry/forms";
import { Badge, Empty, Facts, Field, FieldGrid, inputClass, PageHeader, Section, todayInBeirut } from "../../_registry/ui";
import {
  addApplicationNoteAction,
  correctApplicationAction,
  correctFamilyAction,
  eraseApplicationAction,
  removeApplicationNoteAction,
  setApplicationStepAction,
  takeApplicationAction,
} from "../actions";
import { STEP_TONE, telHref, whatsappHref } from "../parts";

export const dynamic = "force-dynamic";

/** The age from which the troop places an applicant in the rovers' stage (question 9, D109). */
const ROVERS_FROM = 17;

function PhoneLinks({ typed, e164 }: { typed: string | null; e164: string | null }) {
  if (!typed) return null;
  if (!e164) return <span dir="ltr">{typed}</span>;
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span dir="ltr">{typed}</span>
      <a href={telHref(e164)} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-turquoise-dark hover:underline">
        <Phone className="h-3.5 w-3.5" aria-hidden="true" />
        اتصال
      </a>
      <a
        href={whatsappHref(e164)}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-xs font-semibold text-brand-turquoise-dark hover:underline"
      >
        <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
        واتساب
      </a>
    </span>
  );
}

/**
 * One join application (09 §7): the child, the family's part, the other
 * children of the same form, the follow-up (steps and dated notes) and its
 * history. Those who process applications act on it; readers only read.
 */
export default async function ApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  const screen = await load(() => getJoinApplication(actor, id));
  const { application: a, submission: s, siblings, notes, history, canProcess, lookups } = screen;
  const erased = a.erasedAt !== null;
  const mine = a.assignedToId === actor.userId;
  const today = todayInBeirut();
  const stepChoices = a.nextSteps.filter((step) => step !== "ACCEPTED");

  return (
    <div>
      <PageHeader
        title={erased ? "بيانات محذوفة" : a.fullName}
        back={{ href: "/admin/applications", label: "طلبات الانتساب" }}
        subtitle={
          <>
            الطلب <span dir="ltr">{s.reference}</span>
            {siblings.length > 0 && ` (المنتسب ${a.position})`}، وصل في {formatDateTime(s.receivedAt)}
          </>
        }
      >
        <Badge tone={STEP_TONE[a.status]}>{JOIN_STATUS_LABELS[a.status]}</Badge>
      </PageHeader>

      {canProcess && a.open && !mine && (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-sm text-amber-900">
            {a.assignedTo ? `يتابع هذا الطلب ${a.assignedTo}.` : "لم يستلم أحد هذا الطلب بعد."}
            {a.status === "NEW" && " عند الاستلام ينتقل إلى «قيد المتابعة»."}
          </p>
          <ActionForm
            action={takeApplicationAction.bind(null, a.id)}
            submitLabel={a.assignedTo ? "استلام المتابعة منه" : "استلام الطلب"}
            success="استلمت الطلب."
            className="contents"
          />
        </div>
      )}

      <Section title="المنتسب">
        {erased ? (
          <Empty>
            حُذفت بيانات هذا الطلب في {formatDay(a.erasedAt)}
            {a.erasedBy ? ` (${a.erasedBy})` : ""}. بقي سطره للأعداد: الجنس ({a.gender === "MALE" ? "ذكر" : "أنثى"})، سنة الميلاد ({a.birthYear})،
            تلميذ في الروضة ({a.isRawdaPupil ? "نعم" : "لا"}).
          </Empty>
        ) : (
          <>
            <Facts
              items={[
                { label: "الاسم الثلاثي", value: a.fullName },
                { label: "الجنس", value: a.gender === "MALE" ? "ذكر" : "أنثى" },
                { label: "تاريخ الميلاد", value: <span dir="ltr">{formatDay(a.dateOfBirth)}</span> },
                {
                  label: "العمر اليوم",
                  value:
                    a.age != null ? (
                      <>
                        {ageText(a.age)}
                        {a.age >= ROVERS_FROM && <span className="block text-xs text-brand-ink/60">مرحلة الجوّالة (17 سنة فما فوق)</span>}
                      </>
                    ) : null,
                },
                { label: "تلميذ في مدرسة روضة الفيحاء", value: a.isRawdaPupil ? "نعم" : "لا" },
                { label: "المدرسة", value: a.school },
                { label: "الصفّ", value: a.schoolClass },
                {
                  label: "الانتساب السابق إلى الكشافة",
                  value: a.previousTroop
                    ? `${a.previousTroop.isOther ? a.previousTroopOther || a.previousTroop.labelAr : a.previousTroop.labelAr}${a.scoutingSinceYear ? `، منذ ${a.scoutingSinceYear}` : ""}`
                    : null,
                },
                { label: "أقارب أو أصدقاء في الفوج", value: a.relativesInTroop },
              ]}
            />
            <p className="mt-3 text-xs leading-5 text-brand-ink/55">
              لا يقترح النظام وحدةً بعد: أعمار الوحدات لم تُحدَّد. تُختار الوحدة عند القبول (المرحلة التالية من النظام).
            </p>
          </>
        )}
        {canProcess && a.open && lookups && (
          <div className="mt-4">
            <Disclosure label="تصحيح بيانات المنتسب">
              <ActionForm action={correctApplicationAction.bind(null, a.id)} submitLabel="حفظ التصحيح" success="صُحّحت البيانات." reset={false}>
                <FieldGrid>
                  <Field label="الاسم الثلاثي">
                    <input name="fullName" required minLength={2} maxLength={150} defaultValue={a.fullName} className={inputClass} />
                  </Field>
                  <Field label="الجنس">
                    <select name="gender" defaultValue={a.gender} className={inputClass}>
                      <option value="MALE">ذكر</option>
                      <option value="FEMALE">أنثى</option>
                    </select>
                  </Field>
                  <Field label="تاريخ الميلاد">
                    <input name="dateOfBirth" type="date" required max={today} defaultValue={formatDay(a.dateOfBirth)} className={inputClass} />
                  </Field>
                  <Field label="تلميذ في مدرسة روضة الفيحاء">
                    <select name="isRawdaPupil" defaultValue={a.isRawdaPupil ? "yes" : "no"} className={inputClass}>
                      <option value="yes">نعم</option>
                      <option value="no">لا</option>
                    </select>
                  </Field>
                  <Field label="المدرسة">
                    <input name="school" maxLength={150} defaultValue={a.school} className={inputClass} />
                  </Field>
                  <Field label="الصفّ">
                    <input name="schoolClass" maxLength={60} defaultValue={a.schoolClass} className={inputClass} />
                  </Field>
                  <Field label="الانتساب السابق إلى الكشافة">
                    <select name="previousTroopId" defaultValue={a.previousTroopId ?? ""} className={inputClass}>
                      <option value="">—</option>
                      {lookups.troops.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.labelAr}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="اسم الفوج (لـ«فوج آخر»)">
                    <input name="previousTroopOther" maxLength={150} defaultValue={a.previousTroopOther} className={inputClass} />
                  </Field>
                  <Field label="منذ سنة">
                    <input name="scoutingSinceYear" type="number" min={1950} max={Number(today.slice(0, 4))} defaultValue={a.scoutingSinceYear ?? ""} dir="ltr" className={`${inputClass} text-end`} />
                  </Field>
                  <Field label="أقارب أو أصدقاء في الفوج">
                    <input name="relativesInTroop" maxLength={300} defaultValue={a.relativesInTroop} className={inputClass} />
                  </Field>
                </FieldGrid>
              </ActionForm>
            </Disclosure>
          </div>
        )}
      </Section>

      <Section title="العائلة ومن ملأ الطلب" description={siblings.length > 0 ? "مشتركة بين المنتسبين في الطلب نفسه." : undefined}>
        {s.erasedAt ? (
          <Empty>حُذفت بيانات العائلة مع آخر منتسب في الطلب.</Empty>
        ) : erased ? (
          <Empty>تبقى بيانات العائلة ما دام لأحد المنتسبين في الطلب نفسه بيانات.</Empty>
        ) : (
          <Facts
            items={[
              {
                label: "ملأ الطلب",
                value: `${s.fillerName} (${s.fillerRelation === "OTHER" ? s.fillerRelationOther || JOIN_RELATION_LABELS.OTHER : JOIN_RELATION_LABELS[s.fillerRelation]})`,
              },
              { label: "هاتف من ملأ الطلب", value: <PhoneLinks typed={s.fillerPhone} e164={s.fillerPhoneE164} /> },
              { label: "هاتف الأب", value: <PhoneLinks typed={s.fatherPhone} e164={s.fatherPhoneE164} /> },
              { label: "هاتف الأمّ", value: <PhoneLinks typed={s.motherPhone} e164={s.motherPhoneE164} /> },
              { label: "المحافظة", value: s.governorate },
              { label: "القضاء أو المنطقة", value: s.district },
              { label: "كيف عرفوا بالفوج", value: s.heardFrom },
              { label: "ملاحظات العائلة", value: s.notes ? <span className="whitespace-pre-line">{s.notes}</span> : null },
              { label: "الإقرار", value: `وافقوا عليه (نصّ ${s.declarationVersion})` },
            ]}
          />
        )}
        {canProcess && s.open && !erased && lookups && (
          <div className="mt-4">
            <Disclosure label="تصحيح بيانات العائلة">
              <ActionForm action={correctFamilyAction.bind(null, a.id)} submitLabel="حفظ التصحيح" success="صُحّحت بيانات العائلة." reset={false}>
                <FieldGrid>
                  <Field label="اسم من ملأ الطلب">
                    <input name="fillerName" required minLength={2} maxLength={150} defaultValue={s.fillerName} className={inputClass} />
                  </Field>
                  <Field label="صلته بالمنتسب">
                    <select name="fillerRelation" defaultValue={s.fillerRelation} className={inputClass}>
                      {Object.entries(JOIN_RELATION_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="الصلة (لـ«غير ذلك»)">
                    <input name="fillerRelationOther" maxLength={60} defaultValue={s.fillerRelationOther} className={inputClass} />
                  </Field>
                  <Field label="هاتف من ملأ الطلب" hint="لا يُحفظ حين يكون الأب أو الأمّ.">
                    <input name="fillerPhone" type="tel" maxLength={40} defaultValue={s.fillerPhone ?? ""} dir="ltr" className={`${inputClass} text-end`} />
                  </Field>
                  <Field label="هاتف الأب">
                    <input name="fatherPhone" type="tel" maxLength={40} defaultValue={s.fatherPhone ?? ""} dir="ltr" className={`${inputClass} text-end`} />
                  </Field>
                  <Field label="هاتف الأمّ">
                    <input name="motherPhone" type="tel" maxLength={40} defaultValue={s.motherPhone ?? ""} dir="ltr" className={`${inputClass} text-end`} />
                  </Field>
                  <Field label="المحافظة">
                    <select name="governorateId" defaultValue={s.governorateId ?? ""} className={inputClass}>
                      <option value="">—</option>
                      {lookups.governorates.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.labelAr}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="القضاء أو المنطقة">
                    <input name="district" maxLength={100} defaultValue={s.district} className={inputClass} />
                  </Field>
                  <Field label="كيف عرفوا بالفوج">
                    <input name="heardFrom" maxLength={200} defaultValue={s.heardFrom} className={inputClass} />
                  </Field>
                </FieldGrid>
                <Field label="ملاحظات العائلة">
                  <textarea name="notes" rows={3} maxLength={1000} defaultValue={s.notes} className={`${inputClass} resize-y leading-7`} />
                </Field>
              </ActionForm>
            </Disclosure>
          </div>
        )}
      </Section>

      {siblings.length > 0 && (
        <Section title="المنتسبون الآخرون في الطلب نفسه">
          <ul className="space-y-2">
            {siblings.map((sib) => (
              <li key={sib.id} className="flex flex-wrap items-center gap-2 text-sm">
                <Link href={`/admin/applications/${sib.id}`} className="font-semibold text-brand-ink hover:text-brand-turquoise-dark hover:underline">
                  {sib.erased ? "بيانات محذوفة" : sib.fullName}
                </Link>
                <span className="text-xs text-brand-ink/50">(المنتسب {sib.position})</span>
                <Badge tone={STEP_TONE[sib.status]}>{JOIN_STATUS_LABELS[sib.status]}</Badge>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="المتابعة">
        <Facts
          items={[
            { label: "المرحلة", value: <Badge tone={STEP_TONE[a.status]}>{JOIN_STATUS_LABELS[a.status]}</Badge> },
            { label: "يتابعه", value: a.assignedTo },
            {
              label: "آخر تغيير للمرحلة",
              value: a.statusChangedAt ? `${formatDateTime(a.statusChangedAt)}${a.statusChangedBy ? `، ${a.statusChangedBy}` : ""}` : null,
            },
            ...(a.statusReason ? [{ label: "السبب", value: <span className="whitespace-pre-line">{a.statusReason}</span> }] : []),
          ]}
        />

        {canProcess && stepChoices.length > 0 && (
          <div className="mt-4">
            <Disclosure label="تغيير المرحلة">
              <ActionForm action={setApplicationStepAction.bind(null, a.id, a.status)} submitLabel="تغيير المرحلة" success="تغيّرت المرحلة.">
                <FieldGrid>
                  <Field label="المرحلة الجديدة">
                    <select name="to" required defaultValue="" className={inputClass}>
                      <option value="" disabled>
                        اختر
                      </option>
                      {stepChoices.map((step) => (
                        <option key={step} value={step}>
                          {JOIN_STATUS_LABELS[step]}
                        </option>
                      ))}
                    </select>
                  </Field>
                </FieldGrid>
                <Field
                  label="السبب"
                  hint={
                    OPEN_STEPS.includes(a.status)
                      ? "مطلوب عند الاعتذار أو الاستبعاد. لا يراه إلّا من يطّلع على الطلبات، ويُحذف مع بيانات الطلب."
                      : "مطلوب عند إعادة فتح الطلب."
                  }
                >
                  <textarea name="reason" rows={2} maxLength={500} className={`${inputClass} resize-y leading-7`} />
                </Field>
              </ActionForm>
            </Disclosure>
          </div>
        )}
        {a.open && (
          <p className="mt-3 text-xs leading-5 text-brand-ink/55">القبول وتسجيل العضو، ومتابعة الاشتراك، في المرحلة التالية من النظام (9ب).</p>
        )}

        <h3 className="mt-6 font-display text-base font-bold text-brand-ink">ملاحظات المتابعة</h3>
        {notes.length === 0 ? (
          <div className="mt-2">
            <Empty>لا ملاحظات بعد.</Empty>
          </div>
        ) : (
          <ul className="mt-2 space-y-3">
            {notes.map((n) => (
              <li key={n.id} className={`rounded-xl border p-3 text-sm ${n.removedAt ? "border-dashed border-gray-300 bg-gray-50 text-brand-ink/50" : "border-brand-purple/10"}`}>
                <div className="flex flex-wrap items-center gap-2 text-xs text-brand-ink/60">
                  <span dir="ltr">{formatDay(n.day)}</span>
                  <Badge tone="gray">{JOIN_NOTE_KIND_LABELS[n.kind]}</Badge>
                  {n.createdBy && <span>{n.createdBy}</span>}
                  {n.removedAt && <Badge tone="red">أزيلت</Badge>}
                </div>
                {n.erased ? (
                  <p className="mt-1.5 text-brand-ink/50">حُذف النصّ مع بيانات الطلب.</p>
                ) : (
                  <p className={`mt-1.5 whitespace-pre-line leading-7 ${n.removedAt ? "line-through" : ""}`}>{n.text}</p>
                )}
                {n.removedAt && !n.erased && (
                  <p className="mt-1 text-xs">
                    أزالها {n.removedBy ?? "—"} في {formatDay(n.removedAt)}: {n.removeReason}
                  </p>
                )}
                {canProcess && !n.removedAt && !erased && (
                  <div className="mt-2">
                    <Disclosure label="إزالة الملاحظة" variant="danger">
                      <ActionForm
                        action={removeApplicationNoteAction.bind(null, a.id, n.id)}
                        submitLabel="إزالة"
                        variant="danger"
                        success="أزيلت الملاحظة."
                      >
                        <Field label="سبب الإزالة" hint="تبقى الملاحظة مشطوبة مع السبب.">
                          <input name="reason" required maxLength={500} className={inputClass} />
                        </Field>
                      </ActionForm>
                    </Disclosure>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {canProcess && !erased && (
          <div className="mt-4">
            <Disclosure label="إضافة ملاحظة">
              <ActionForm action={addApplicationNoteAction.bind(null, a.id)} submitLabel="إضافة" success="أُضيفت الملاحظة.">
                <FieldGrid>
                  <Field label="اليوم">
                    <input name="day" type="date" required max={today} min={formatDay(s.receivedAt)} defaultValue={today} className={inputClass} />
                  </Field>
                  <Field label="النوع">
                    <select name="kind" defaultValue="CONTACT" className={inputClass}>
                      {Object.entries(JOIN_NOTE_KIND_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </Field>
                </FieldGrid>
                <Field label="الملاحظة" hint="لا تُكتب هنا معلومات صحية.">
                  <textarea name="text" required rows={3} maxLength={1000} className={`${inputClass} resize-y leading-7`} />
                </Field>
              </ActionForm>
            </Disclosure>
          </div>
        )}
      </Section>

      <Section title="سجلّ المراحل">
        <ol className="space-y-1.5 text-sm">
          <li className="text-brand-ink/70">
            {formatDateTime(s.receivedAt)}: وصل الطلب من الموقع ({JOIN_STATUS_LABELS.NEW})
          </li>
          {history.map((h) => (
            <li key={h.id} className="text-brand-ink/70">
              {formatDateTime(h.at)}: {JOIN_STATUS_LABELS[h.from]} ← {JOIN_STATUS_LABELS[h.to]}
              {h.by ? `، ${h.by}` : ""}
            </li>
          ))}
        </ol>
      </Section>

      {canProcess && a.erasable && (
        <Section
          title="حذف بيانات الطلب"
          description="لطلب معتذَر عنه أو انسحب صاحبه أو مُستبعَد: يحذف اسم المنتسب وتاريخ ميلاده ومدرسته وسبب المرحلة ونصوص الملاحظات، ثمّ بيانات العائلة حين لا يبقى لأحد في الطلب بيانات. يبقى سطر بلا بيانات شخصية للأعداد. لا رجوع عن الحذف."
        >
          <ActionForm
            action={eraseApplicationAction.bind(null, a.id)}
            submitLabel="حذف بيانات الطلب"
            variant="danger"
            success="حُذفت بيانات الطلب."
            confirm="تُحذف بيانات هذا الطلب نهائيًا ولا يمكن استرجاعها. هل تريد المتابعة؟"
          />
        </Section>
      )}
    </div>
  );
}
