import Link from "next/link";
import { CalendarCheck, MessageSquareText, Phone, PhoneCall, Trash2, Users } from "lucide-react";
import { FaWhatsapp } from "react-icons/fa";
import { requireActor } from "@/lib/session";
import { getJoinApplication } from "@/modules/registry";
import { ageText, daysSince, daysText, sinceText } from "@/modules/registry/join-age";
import { reasonRequired, type JoinStatus } from "@/modules/registry/join-rules";
import { formatDateTime, formatDay, JOIN_NOTE_KIND_LABELS, JOIN_RELATION_LABELS, JOIN_STATUS_LABELS } from "@/modules/registry/labels";
import { load } from "../../_registry/load";
import { ActionForm, Disclosure } from "../../_registry/forms";
import type { Variant } from "../../_registry/buttons";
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
import { greeting, STEP_TONE, telHref, whatsappHref } from "../parts";
import { StepActions, type StepChoice } from "./StepActions";

export const dynamic = "force-dynamic";

/** The age from which the troop places an applicant in the rovers' stage (question 9, D109). */
const ROVERS_FROM = 17;

/** What each step's button does, and when to use it (09 §3). */
const STEP_ACTIONS: Record<Exclude<JoinStatus, "NEW" | "ACCEPTED">, { action: string; hint: string; variant: Variant }> = {
  IN_PROGRESS: { action: "متابعة الطلب من جديد", hint: "يعود الطلب إلى المتابعة.", variant: "secondary" },
  WAITING: { action: "نقله إلى قائمة الانتظار", hint: "لا مكان له الآن.", variant: "secondary" },
  DECLINED: { action: "الاعتذار عن الطلب", hint: "بسببٍ يبقى للفوج ولا يُرسل إلى العائلة.", variant: "secondary" },
  WITHDRAWN: { action: "انسحبت العائلة", hint: "لم تعد تريده، أو لم تردّ.", variant: "secondary" },
  DISCARDED: { action: "استبعاد الطلب", hint: "مكرّر، أو تجربة، أو غير جادّ. لا رجوع عنه.", variant: "danger" },
};

const NOTE_ICONS = { CONTACT: PhoneCall, TRIAL: CalendarCheck, NOTE: MessageSquareText } as const;

/** Facts without the empty optional ones: what was given, not a column of dashes. */
const given = (items: { label: string; value: React.ReactNode; always?: boolean }[]) => items.filter((i) => i.always || (i.value !== null && i.value !== undefined && i.value !== ""));

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="shrink-0 text-brand-ink/55">{label}</dt>
      <dd className="text-end font-semibold text-brand-ink">{children}</dd>
    </div>
  );
}

function Contact({ label, typed, e164, message }: { label: string; typed: string | null; e164: string | null; message: string }) {
  if (!typed) return null;
  return (
    <li className="flex items-center justify-between gap-3 rounded-xl border border-brand-purple/10 p-3">
      <div className="min-w-0">
        <p className="truncate text-xs text-brand-ink/55">{label}</p>
        <p dir="ltr" className="text-end font-semibold text-brand-ink">
          {typed}
        </p>
      </div>
      {e164 && (
        <div className="flex shrink-0 gap-1.5">
          <a
            href={whatsappHref(e164, message)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`واتساب: ${label}`}
            title="واتساب"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 transition hover:bg-emerald-600 hover:text-white"
          >
            <FaWhatsapp className="h-[18px] w-[18px]" aria-hidden="true" />
          </a>
          <a
            href={telHref(e164)}
            aria-label={`اتصال: ${label}`}
            title="اتصال"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-purple-tint text-brand-purple transition hover:bg-brand-purple hover:text-white"
          >
            <Phone className="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
      )}
    </li>
  );
}

/**
 * One join application (09 §7): beside it, the follow-up (who has it, its
 * step and the buttons that move it) and the family's phones; then the
 * child, the family's part, the other children of the same form, the dated
 * notes and the step history. Those who process applications act on it;
 * readers only read.
 */
export default async function ApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  const screen = await load(() => getJoinApplication(actor, id));
  const { application: a, submission: s, siblings, notes, history, canProcess, lookups, replyDays } = screen;
  const erased = a.erasedAt !== null;
  const familyErased = s.erasedAt !== null || erased;
  const mine = a.assignedToId === actor.userId;
  const today = todayInBeirut();
  const waited = daysSince(a.receivedAt);
  // As in the list: new, and older than the days promised to the family.
  const late = a.status === "NEW" && Date.now() - a.receivedAt.getTime() > replyDays * 86_400_000;
  const message = greeting(a.fullName.split(/\s+/)[0] ?? "", s.reference);
  const relation = s.fillerRelation === "OTHER" ? s.fillerRelationOther || JOIN_RELATION_LABELS.OTHER : JOIN_RELATION_LABELS[s.fillerRelation];
  // Taking a new application moves it to «قيد المتابعة»: the take button does that, not a step button.
  const choices: StepChoice[] = a.nextSteps
    .filter((step): step is keyof typeof STEP_ACTIONS => step !== "ACCEPTED" && step !== "NEW" && !(a.status === "NEW" && step === "IN_PROGRESS"))
    .map((step) => ({
      step,
      label: JOIN_STATUS_LABELS[step],
      ...STEP_ACTIONS[step],
      action: step === "IN_PROGRESS" && a.status !== "WAITING" ? "إعادة فتح الطلب" : STEP_ACTIONS[step].action,
      needsReason: reasonRequired(a.status, step),
    }));

  return (
    <div>
      <PageHeader
        title={erased ? "بيانات محذوفة" : a.fullName}
        back={{ href: "/admin/applications", label: "طلبات الانتساب" }}
        subtitle={
          <>
            الطلب <span dir="ltr">{s.reference}</span>
            {siblings.length > 0 && ` · المنتسب ${a.position} من ${siblings.length + 1}`} · وصل {sinceText(waited)} (
            <span dir="ltr" className="whitespace-nowrap">
              {formatDay(s.receivedAt)}
            </span>
            )
          </>
        }
      >
        <Badge tone={STEP_TONE[a.status]}>{JOIN_STATUS_LABELS[a.status]}</Badge>
        {late && <Badge tone="red">متأخّر</Badge>}
      </PageHeader>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start">
        <aside className="space-y-4 xl:sticky xl:top-6 xl:order-2">
          <section className="rounded-2xl border border-brand-purple/10 bg-white p-5 shadow-sm">
            <h2 className="font-display text-base font-bold text-brand-purple">المتابعة</h2>
            <dl className="mt-3 space-y-2.5 text-sm">
              <Row label="المرحلة">
                <Badge tone={STEP_TONE[a.status]}>{JOIN_STATUS_LABELS[a.status]}</Badge>
              </Row>
              <Row label="يتابعه">{a.assignedTo ?? <span className="font-normal text-brand-ink/45">لم يستلمه أحد</span>}</Row>
              <Row label="وصل">
                <span className={late ? "text-red-700" : undefined}>{sinceText(waited)}</span>
              </Row>
              {a.statusChangedAt && (
                <Row label="آخر تغيير">
                  <span title={formatDateTime(a.statusChangedAt)}>
                    {sinceText(daysSince(a.statusChangedAt))}
                    {a.statusChangedBy && <span className="block text-xs font-normal text-brand-ink/55">{a.statusChangedBy}</span>}
                  </span>
                </Row>
              )}
            </dl>
            {a.statusReason && (
              <div className="mt-3 rounded-xl bg-brand-cream px-3 py-2.5 text-sm">
                <p className="text-xs font-semibold text-brand-ink/55">السبب</p>
                <p className="mt-0.5 whitespace-pre-line leading-6 text-brand-ink">{a.statusReason}</p>
              </div>
            )}
            {late && (
              <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs leading-5 text-red-800">
                تجاوز الطلب {daysText(replyDays)}، المدّة التي وُعدت بها العائلة، ولم يستلمه أحد.
              </p>
            )}

            {canProcess && a.open && !mine && (
              <div className="mt-4">
                <ActionForm
                  action={takeApplicationAction.bind(null, a.id)}
                  submitLabel={a.assignedTo ? "استلام المتابعة منه" : "استلام الطلب"}
                  success="استلمت الطلب."
                  className="[&_button]:w-full"
                />
                <p className="mt-1.5 text-center text-[11px] text-brand-ink/50">
                  {a.status === "NEW" ? "يصبح باسمك، وينتقل إلى «قيد المتابعة»." : "يصبح الطلب باسمك."}
                </p>
              </div>
            )}
            {mine && a.open && <p className="mt-4 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">تتابع أنت هذا الطلب.</p>}

            {canProcess && choices.length > 0 && (
              <div className="mt-4 border-t border-brand-purple/5 pt-4">
                <p className="mb-2 text-xs font-semibold text-brand-ink/55">تغيير المرحلة</p>
                <StepActions key={a.status} action={setApplicationStepAction.bind(null, a.id, a.status)} choices={choices} />
              </div>
            )}
            {a.open && <p className="mt-4 text-[11px] leading-5 text-brand-ink/45">القبول وتسجيل العضو ومتابعة الاشتراك في المرحلة التالية من النظام (9ب).</p>}
          </section>

          {!familyErased && (s.fatherPhone || s.motherPhone || s.fillerPhone) && (
            <section className="rounded-2xl border border-brand-purple/10 bg-white p-5 shadow-sm">
              <h2 className="font-display text-base font-bold text-brand-purple">التواصل مع العائلة</h2>
              <ul className="mt-3 space-y-2">
                <Contact label="الأب" typed={s.fatherPhone} e164={s.fatherPhoneE164} message={message} />
                <Contact label="الأمّ" typed={s.motherPhone} e164={s.motherPhoneE164} message={message} />
                <Contact label={`${s.fillerName} (${relation})`} typed={s.fillerPhone} e164={s.fillerPhoneE164} message={message} />
              </ul>
              <p className="mt-3 text-[11px] leading-5 text-brand-ink/50">تُفتح رسالة الواتساب بتحيّة ورقم الطلب، ويمكن تعديلها قبل الإرسال.</p>
            </section>
          )}
        </aside>

        <div className="min-w-0 xl:order-1">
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
                  items={given([
                    { label: "الاسم الثلاثي", value: a.fullName, always: true },
                    { label: "الجنس", value: a.gender === "MALE" ? "ذكر" : "أنثى", always: true },
                    {
                      label: "تاريخ الميلاد والعمر",
                      always: true,
                      value: (
                        <>
                          <span dir="ltr">{formatDay(a.dateOfBirth)}</span>
                          {a.age != null && <span className="text-brand-ink/60"> · {ageText(a.age)}</span>}
                          {a.age != null && a.age >= ROVERS_FROM && (
                            <span className="mt-1 block w-fit rounded bg-brand-turquoise-tint px-1.5 text-xs font-semibold text-brand-turquoise-dark">مرحلة الجوّالة (17 سنة فما فوق)</span>
                          )}
                        </>
                      ),
                    },
                    { label: "تلميذ في مدرسة روضة الفيحاء", value: a.isRawdaPupil ? "نعم" : "لا", always: true },
                    { label: "المدرسة", value: a.school },
                    { label: "الصفّ", value: a.schoolClass },
                    { label: "أقارب أو أصدقاء في الفوج", value: a.relativesInTroop },
                    // No longer asked (2026-12-14); shown only where an earlier form gave it.
                    {
                      label: "الانتساب السابق إلى الكشافة",
                      value: a.previousTroop
                        ? `${a.previousTroop.isOther ? a.previousTroopOther || a.previousTroop.labelAr : a.previousTroop.labelAr}${a.scoutingSinceYear ? `، منذ ${a.scoutingSinceYear}` : ""}`
                        : null,
                    },
                  ])}
                />
                <p className="mt-4 text-xs leading-5 text-brand-ink/50">لا يقترح النظام وحدةً بعد: أعمار الوحدات لم تُحدَّد. تُختار الوحدة عند القبول (المرحلة التالية من النظام).</p>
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
                    </FieldGrid>
                    <Field label="أقارب أو أصدقاء في الفوج">
                      <input name="relativesInTroop" maxLength={300} defaultValue={a.relativesInTroop} className={inputClass} />
                    </Field>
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
              <>
                <Facts
                  items={given([
                    { label: "ملأ الطلب", value: `${s.fillerName} (${relation})`, always: true },
                    { label: "السكن", value: [s.governorate, s.district].filter(Boolean).join("، ") },
                    { label: "كيف عرفوا بالفوج", value: s.heardFrom },
                    {
                      label: "الإقرار",
                      value: (
                        <>
                          وافقوا عليه (نصّ <span dir="ltr">{s.declarationVersion}</span>)
                        </>
                      ),
                      always: true,
                    },
                  ])}
                />
                {s.notes && (
                  <div className="mt-4 rounded-xl bg-brand-cream px-4 py-3">
                    <p className="text-xs font-semibold text-brand-ink/55">ملاحظات العائلة</p>
                    <p className="mt-1 whitespace-pre-line text-sm leading-7 text-brand-ink">{s.notes}</p>
                  </div>
                )}
              </>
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
                      <Field label="المنطقة">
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
            <Section title="في الطلب نفسه">
              <ul className="grid gap-2 sm:grid-cols-2">
                {siblings.map((sib) => (
                  <li key={sib.id}>
                    <Link
                      href={`/admin/applications/${sib.id}`}
                      className="flex items-center justify-between gap-2 rounded-xl border border-brand-purple/10 px-3.5 py-2.5 text-sm transition hover:border-brand-purple/30 hover:bg-brand-purple-tint/40"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <Users className="h-4 w-4 shrink-0 text-brand-ink/40" aria-hidden="true" />
                        <span className={`truncate font-semibold ${sib.erased ? "text-brand-ink/45" : "text-brand-ink"}`}>{sib.erased ? "بيانات محذوفة" : sib.fullName}</span>
                      </span>
                      <Badge tone={STEP_TONE[sib.status]}>{JOIN_STATUS_LABELS[sib.status]}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="ملاحظات المتابعة" description="ما جرى مع العائلة: اتّصال، اجتماع تجريبي، أو ملاحظة. الأحدث أوّلًا.">
            {canProcess && !erased && (
              <div className="mb-5 rounded-2xl border border-brand-purple/10 bg-brand-cream/60 p-4">
                <ActionForm action={addApplicationNoteAction.bind(null, a.id)} submitLabel="إضافة الملاحظة" success="أُضيفت الملاحظة." className="space-y-3">
                  <fieldset>
                    <legend className="sr-only">النوع</legend>
                    <div className="flex flex-wrap gap-2">
                      {(Object.keys(JOIN_NOTE_KIND_LABELS) as (keyof typeof JOIN_NOTE_KIND_LABELS)[]).map((kind) => {
                        const Icon = NOTE_ICONS[kind];
                        return (
                          <label
                            key={kind}
                            className="flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-full border border-brand-purple/15 bg-white px-3 text-xs font-semibold text-brand-ink/70 has-[:checked]:border-brand-purple has-[:checked]:bg-brand-purple has-[:checked]:text-white has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-purple/30"
                          >
                            <input type="radio" name="kind" value={kind} defaultChecked={kind === "CONTACT"} className="sr-only" />
                            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                            {JOIN_NOTE_KIND_LABELS[kind]}
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                  <label className="block">
                    <span className="sr-only">الملاحظة</span>
                    <textarea
                      name="text"
                      required
                      rows={3}
                      maxLength={1000}
                      placeholder="ماذا جرى؟ مثال: اتّصلت بالأمّ، وسيحضر الاجتماع يوم السبت."
                      className={`${inputClass} resize-y leading-7`}
                    />
                    <span className="mt-1 block text-[11px] text-brand-ink/50">لا تُكتب هنا معلومات صحية.</span>
                  </label>
                  <label className="flex flex-wrap items-center gap-2 text-xs font-semibold text-brand-ink/70">
                    اليوم
                    <input name="day" type="date" required max={today} min={formatDay(s.receivedAt)} defaultValue={today} className={`${inputClass} max-w-[200px] py-1.5`} />
                  </label>
                </ActionForm>
              </div>
            )}
            {notes.length === 0 ? (
              <Empty>لا ملاحظات بعد.</Empty>
            ) : (
              <ol className="relative ms-3 space-y-5 border-s-2 border-brand-purple/10 ps-6">
                {notes.map((n) => {
                  const Icon = NOTE_ICONS[n.kind as keyof typeof NOTE_ICONS] ?? MessageSquareText;
                  return (
                    <li key={n.id} className="relative">
                      <span
                        className={`absolute -start-[38px] top-0 flex h-7 w-7 items-center justify-center rounded-full ring-4 ring-white ${
                          n.removedAt ? "bg-gray-100 text-gray-400" : "bg-brand-purple-tint text-brand-purple"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                        <span className={`font-bold ${n.removedAt ? "text-brand-ink/45" : "text-brand-ink"}`}>{JOIN_NOTE_KIND_LABELS[n.kind as keyof typeof JOIN_NOTE_KIND_LABELS]}</span>
                        <span className="text-brand-ink/50" dir="ltr">
                          {formatDay(n.day)}
                        </span>
                        {n.createdBy && <span className="text-brand-ink/50">· {n.createdBy}</span>}
                        {n.removedAt && <Badge tone="red">أزيلت</Badge>}
                      </div>
                      {n.erased ? (
                        <p className="mt-1 text-sm text-brand-ink/45">حُذف النصّ مع بيانات الطلب.</p>
                      ) : (
                        <p className={`mt-1 whitespace-pre-line text-sm leading-7 ${n.removedAt ? "text-brand-ink/45 line-through" : "text-brand-ink"}`}>{n.text}</p>
                      )}
                      {n.removedAt && !n.erased && (
                        <p className="mt-1 text-xs text-brand-ink/50">
                          أزالها {n.removedBy ?? "—"} في {formatDay(n.removedAt)}: {n.removeReason}
                        </p>
                      )}
                      {canProcess && !n.removedAt && !erased && (
                        <div className="mt-2 [&>div>button]:min-h-[32px] [&>div>button]:px-2.5 [&>div>button]:text-xs">
                          <Disclosure label="إزالة" variant="danger">
                            <ActionForm action={removeApplicationNoteAction.bind(null, a.id, n.id)} submitLabel="إزالة الملاحظة" variant="danger" success="أزيلت الملاحظة.">
                              <Field label="سبب الإزالة" hint="تبقى الملاحظة مشطوبة مع السبب.">
                                <input name="reason" required maxLength={500} className={inputClass} />
                              </Field>
                            </ActionForm>
                          </Disclosure>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </Section>

          <Section title="سجلّ المراحل">
            <ol className="relative ms-3 space-y-4 border-s-2 border-brand-purple/10 ps-6 text-sm">
              {[...history].reverse().map((h) => (
                <li key={h.id} className="relative">
                  <span className="absolute -start-[33px] top-1.5 h-3 w-3 rounded-full bg-brand-purple ring-4 ring-white" />
                  <p className="text-brand-ink">
                    إلى <Badge tone={STEP_TONE[h.to]}>{JOIN_STATUS_LABELS[h.to]}</Badge>
                    <span className="ms-1.5 text-xs text-brand-ink/50">من «{JOIN_STATUS_LABELS[h.from]}»</span>
                  </p>
                  <p className="mt-0.5 text-xs text-brand-ink/50">
                    {formatDateTime(h.at)}
                    {h.by ? ` · ${h.by}` : ""}
                  </p>
                </li>
              ))}
              <li className="relative">
                <span className="absolute -start-[33px] top-1.5 h-3 w-3 rounded-full bg-brand-purple/30 ring-4 ring-white" />
                <p className="text-brand-ink">وصل الطلب من الموقع</p>
                <p className="mt-0.5 text-xs text-brand-ink/50">{formatDateTime(s.receivedAt)}</p>
              </li>
            </ol>
          </Section>

          {canProcess && a.erasable && (
            <section className="mb-6 rounded-2xl border border-red-200 bg-red-50/40 p-5">
              <h2 className="flex items-center gap-2 font-display text-lg font-bold text-red-800">
                <Trash2 className="h-5 w-5" aria-hidden="true" />
                حذف بيانات الطلب
              </h2>
              <p className="mt-1 text-xs leading-5 text-red-900/70">
                يحذف اسم المنتسب وتاريخ ميلاده ومدرسته وسبب المرحلة ونصوص الملاحظات، ثمّ بيانات العائلة حين لا يبقى لأحد في الطلب بيانات. يبقى سطر بلا بيانات
                شخصية للأعداد. لا رجوع عن الحذف.
              </p>
              <div className="mt-4">
                <ActionForm
                  action={eraseApplicationAction.bind(null, a.id)}
                  submitLabel="حذف بيانات الطلب"
                  variant="danger"
                  success="حُذفت بيانات الطلب."
                  confirm="تُحذف بيانات هذا الطلب نهائيًا ولا يمكن استرجاعها. هل تريد المتابعة؟"
                />
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
