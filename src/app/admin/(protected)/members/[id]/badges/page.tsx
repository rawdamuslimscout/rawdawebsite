import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getMemberBadgesScreen } from "@/modules/registry";
import { formatDay } from "@/modules/registry/labels";
import { load } from "../../../_registry/load";
import { ActionForm, Disclosure } from "../../../_registry/forms";
import { Check } from "../../../_registry/profile-fields";
import { Badge, Empty, Facts, Field, FieldGrid, inputClass, MemberTabs, PageHeader, Section, todayInBeirut } from "../../../_registry/ui";
import { BadgePicture } from "../../../badges/parts";
import {
  awardBadgeAction,
  chooseBadgeAction,
  enterEarlierBadgeAction,
  passRequirementsAction,
  presentMedalAction,
  removeBadgePassAction,
  removeMedalAction,
  removeMemberBadgeAction,
  resumeBadgeAction,
  stopBadgeAction,
  undoBadgeAwardAction,
  updateBadgePassAction,
  updateMedalAction,
  updateMemberBadgeAction,
} from "../../../badges/progress-actions";

export const dynamic = "force-dynamic";

type Screen = Awaited<ReturnType<typeof getMemberBadgesScreen>>;
type MemberBadge = Screen["badges"][number];

const STATUS: Record<MemberBadge["status"], { label: string; tone: "purple" | "green" | "gray" }> = {
  IN_PROGRESS: { label: "قيد العمل", tone: "purple" },
  EARNED: { label: "مكتسبة", tone: "green" },
  STOPPED: { label: "متوقّفة", tone: "gray" },
};

/** A required day, no later than today (Beirut). */
function DayField({ name, label, value, required = true }: { name: string; label: string; value?: Date | string | null; required?: boolean }) {
  const today = todayInBeirut();
  return (
    <Field label={label}>
      <input name={name} type="date" required={required} max={today} defaultValue={value === undefined ? today : formatDay(value)} className={inputClass} />
    </Field>
  );
}

function ReasonField({ label = "السبب" }: { label?: string }) {
  return (
    <Field label={label}>
      <input name="reason" required maxLength={300} className={inputClass} />
    </Field>
  );
}

/** One requirement of the badge, with the member's pass and, for whoever gives badges, its correction. */
function RequirementLine({ q, memberId, editable }: { q: MemberBadge["requirements"][number]; memberId: string; editable: boolean }) {
  const pass = q.pass;
  return (
    <li className={`rounded-xl border px-3 py-2.5 ${pass ? "border-emerald-200 bg-emerald-50/60" : "border-brand-purple/10 bg-white"}`}>
      <div className="flex items-start gap-3">
        <span
          className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${pass ? "bg-emerald-600 text-white" : "bg-brand-purple-tint text-brand-purple"}`}
        >
          {q.printed || q.number}
        </span>
        <div className="min-w-0 flex-1 text-sm leading-6">
          <p className={q.isActive ? "text-brand-ink" : "text-brand-ink/50 line-through"}>{q.textAr}</p>
          {q.items.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pe-1 ps-5 text-brand-ink/70">
              {q.items.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          )}
          <div className="mt-1 flex flex-wrap gap-1.5">
            {q.isCompulsory && <Badge tone="amber">إلزامي</Badge>}
            {!q.isActive && <Badge tone="gray">مخفيّ من الدليل: لا يُحتسب</Badge>}
            {q.requiresBadge && (
              <Badge tone={q.requiresBadge.held ? "green" : "gray"}>
                يطلب شارة {q.requiresBadge.nameAr}: {q.requiresBadge.held ? "حصل عليها" : "لم يحصل عليها بعد"}
              </Badge>
            )}
          </div>
          {pass && (
            <p className="mt-1 text-xs text-emerald-800">
              اجتازه في <span dir="ltr">{formatDay(pass.passedOn)}</span>
              {pass.examiner && <> · الفاحص: {pass.examiner}</>}
              {pass.simplified && <> · بُسِّط{pass.simplifiedNote ? `: ${pass.simplifiedNote}` : ""}</>}
            </p>
          )}
          {pass && editable && (
            <div className="mt-2 flex flex-wrap gap-2">
              <Disclosure label="تعديل">
                <ActionForm action={updateBadgePassAction.bind(null, pass.id, memberId)} submitLabel="حفظ" success="حُفظ." reset={false}>
                  <FieldGrid>
                    <DayField name="passedOn" label="تاريخ الاجتياز" value={pass.passedOn} />
                    <Field label="الفاحص (اختياري)">
                      <input name="examiner" maxLength={150} defaultValue={pass.examiner} className={inputClass} />
                    </Field>
                  </FieldGrid>
                  <Check name="simplified" label="بُسِّط هذا المتطلب" checked={pass.simplified} />
                  <Field label="كيف بُسِّط (اختياري)">
                    <input name="simplifiedNote" maxLength={300} defaultValue={pass.simplifiedNote} className={inputClass} />
                  </Field>
                </ActionForm>
              </Disclosure>
              <Disclosure label="حذف">
                <ActionForm
                  action={removeBadgePassAction.bind(null, pass.id, memberId)}
                  submitLabel="حذف الاجتياز"
                  variant="danger"
                  success="حُذف، ويبقى في السجلّ."
                  confirm="حذف اجتياز هذا المتطلب؟"
                >
                  <ReasonField label="سبب الحذف" />
                </ActionForm>
              </Disclosure>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

/** One badge of the member: its state, rule, requirements and, for whoever gives badges, every change. */
function BadgeCard({ b, memberId, manage }: { b: MemberBadge; memberId: string; manage: boolean }) {
  const editable = manage && !b.removed;
  const inProgress = b.status === "IN_PROGRESS" && !b.enteredLater && !b.removed;
  const open = b.requirements.filter((q) => q.isActive && !q.pass);
  return (
    <article className={`rounded-2xl border bg-white p-4 shadow-sm ${b.removed ? "border-red-200 opacity-70" : "border-brand-purple/10"}`}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <BadgePicture src={b.badge.picture} alt={b.badge.nameAr} size="md" />
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/admin/badges/${b.badge.guideKey}/${b.badge.slug}`}
              className={`font-display text-lg font-bold text-brand-ink hover:text-brand-turquoise-dark hover:underline ${b.removed ? "line-through" : ""}`}
            >
              {b.badge.nameAr}
            </Link>
            {b.removed ? <Badge tone="red">محذوفة</Badge> : <Badge tone={STATUS[b.status].tone}>{STATUS[b.status].label}</Badge>}
            {b.enteredLater && <Badge tone="gray">أُدخلت لاحقًا</Badge>}
            {b.overdue && <Badge tone="amber">تجاوزت مدّة الدليل</Badge>}
            {b.presentation && <Badge tone={b.presentation.late ? "red" : "amber"}>{b.presentation.late ? "تأخّر تسليمها" : "بانتظار التسليم"}</Badge>}
          </div>
          <Facts
            items={[
              { label: "الدليل", value: [b.badge.guideTitle, b.badge.groupLabel].filter(Boolean).join(" · ") },
              { label: "اختارها في", value: b.chosenOn ? <span dir="ltr">{formatDay(b.chosenOn)}</span> : null },
              { label: "الوحدة يومها", value: b.unitTitle },
              { label: "حصل عليها في", value: b.earnedOn ? <span dir="ltr">{formatDay(b.earnedOn)}</span> : null },
              {
                label: "سُلّمت في",
                value: b.presentedOn ? (
                  <>
                    <span dir="ltr">{formatDay(b.presentedOn)}</span>
                    {b.presentedAt && ` · ${b.presentedAt}`}
                  </>
                ) : null,
              },
              { label: "مرجع الشهادة", value: b.certificateRef || null },
              {
                label: "توقّف في",
                value: b.stoppedOn ? (
                  <>
                    <span dir="ltr">{formatDay(b.stoppedOn)}</span>
                    {b.stopReason && ` · ${b.stopReason}`}
                  </>
                ) : null,
              },
              { label: "ملاحظات", value: b.notes || null },
              ...(b.removed ? [{ label: "سبب الحذف", value: b.removed.reason }] : []),
            ].filter((item) => item.value !== null)}
          />
          {!b.enteredLater && (
            <p className={`text-sm font-semibold ${b.rule.met ? "text-emerald-700" : "text-brand-ink/70"}`}>
              اجتاز {b.rule.passed} من {b.rule.needed} {b.badge.passCount === null ? "(كلّ المتطلبات)" : "مطلوبة"}
              {b.rule.met ? (b.status === "EARNED" ? "." : ": اكتملت القاعدة، ويمكن منح الشارة.") : `. ${b.rule.text}`}
            </p>
          )}
          {!b.enteredLater && b.requirements.length > 0 && (
            <details open={inProgress} className="group">
              <summary className="cursor-pointer text-sm font-semibold text-brand-purple">المتطلبات ({b.requirements.length})</summary>
              <ol className="mt-2 space-y-2">
                {b.requirements.map((q) => (
                  <RequirementLine key={q.id} q={q} memberId={memberId} editable={editable && inProgress} />
                ))}
              </ol>
            </details>
          )}

          {editable && (
            <div className="flex flex-wrap gap-2 border-t border-brand-purple/10 pt-3">
              {inProgress && open.length > 0 && (
                <Disclosure label="تسجيل اجتياز متطلبات" variant="primary">
                  <ActionForm action={passRequirementsAction.bind(null, b.id, memberId)} submitLabel="تسجيل" success="سُجّل الاجتياز.">
                    <fieldset>
                      <legend className="mb-1.5 text-sm font-semibold text-brand-ink/80">المتطلبات التي اجتازها (في اليوم نفسه ومع الفاحص نفسه)</legend>
                      <div className="space-y-1.5">
                        {open.map((q) => (
                          <label key={q.id} className="flex items-start gap-2 text-sm">
                            <input type="checkbox" name="requirementIds" value={q.id} className="mt-1 h-4 w-4 accent-brand-purple" />
                            <span>
                              <span className="font-bold">{q.printed || q.number}.</span> {q.textAr}
                              {q.isCompulsory && <span className="ms-1 text-xs text-amber-700">(إلزامي)</span>}
                            </span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    <FieldGrid>
                      <DayField name="passedOn" label="تاريخ الاجتياز" />
                      <Field label="الفاحص (اختياري)" hint="اسم فقط، وقد يكون من خارج الفوج.">
                        <input name="examiner" maxLength={150} className={inputClass} />
                      </Field>
                    </FieldGrid>
                    <Check name="simplified" label="بُسِّط (بعد تأخّر طويل، كما يسمح الدليل)" />
                    <Field label="كيف بُسِّط (اختياري)">
                      <input name="simplifiedNote" maxLength={300} className={inputClass} />
                    </Field>
                  </ActionForm>
                </Disclosure>
              )}
              {inProgress && (
                <Disclosure label="منح الشارة" variant={b.rule.met ? "primary" : "secondary"}>
                  {b.rule.met ? (
                    <ActionForm action={awardBadgeAction.bind(null, b.id, memberId)} submitLabel="منح الشارة" success="مُنحت الشارة.">
                      <DayField name="earnedOn" label="تاريخ الحصول" />
                    </ActionForm>
                  ) : (
                    <p className="text-sm text-brand-ink/70">لا تُمنح بعد: {b.rule.text}</p>
                  )}
                </Disclosure>
              )}
              {inProgress && (
                <Disclosure label="إيقاف">
                  <ActionForm action={stopBadgeAction.bind(null, b.id, memberId)} submitLabel="إيقاف الشارة" success="أُوقفت الشارة.">
                    <FieldGrid>
                      <DayField name="stoppedOn" label="تاريخ التوقّف" />
                      <Field label="السبب (اختياري)">
                        <input name="reason" maxLength={300} className={inputClass} />
                      </Field>
                    </FieldGrid>
                  </ActionForm>
                </Disclosure>
              )}
              {b.status === "STOPPED" && (
                <ActionForm action={resumeBadgeAction.bind(null, b.id, memberId)} submitLabel="استئناف الشارة" variant="secondary" success="استُؤنفت الشارة." />
              )}
              {b.status === "EARNED" && !b.presentedOn && (
                <Disclosure label="تسجيل التسليم" variant="primary">
                  <ActionForm action={updateMemberBadgeAction.bind(null, b.id, memberId)} submitLabel="حفظ التسليم" success="سُجّل التسليم.">
                    <FieldGrid>
                      <DayField name="presentedOn" label="تاريخ التسليم" />
                      <Field label="المناسبة (اختيارية)">
                        <input name="presentedAt" maxLength={200} className={inputClass} />
                      </Field>
                      <Field label="مرجع الشهادة (اختياري)">
                        <input name="certificateRef" maxLength={150} defaultValue={b.certificateRef} className={inputClass} />
                      </Field>
                    </FieldGrid>
                  </ActionForm>
                </Disclosure>
              )}
              {b.status === "EARNED" && !b.enteredLater && !b.presentedOn && (
                <Disclosure label="إلغاء المنح">
                  <ActionForm
                    action={undoBadgeAwardAction.bind(null, b.id, memberId)}
                    submitLabel="إلغاء المنح"
                    variant="danger"
                    success="أُلغي المنح، والشارة قيد العمل من جديد."
                    confirm="إلغاء منح هذه الشارة؟ تعود قيد العمل بمتطلباتها."
                  >
                    <ReasonField />
                  </ActionForm>
                </Disclosure>
              )}
              <Disclosure label="تعديل">
                <ActionForm action={updateMemberBadgeAction.bind(null, b.id, memberId)} submitLabel="حفظ" success="حُفظ." reset={false}>
                  <FieldGrid>
                    {!b.enteredLater && <DayField name="chosenOn" label="تاريخ الاختيار" value={b.chosenOn} />}
                    {b.earnedOn && <DayField name="earnedOn" label="تاريخ الحصول" value={b.earnedOn} />}
                    {b.earnedOn && <DayField name="presentedOn" label="تاريخ التسليم (فارغ: لم تُسلَّم)" value={b.presentedOn} required={false} />}
                    {b.earnedOn && (
                      <Field label="مناسبة التسليم">
                        <input name="presentedAt" maxLength={200} defaultValue={b.presentedAt} className={inputClass} />
                      </Field>
                    )}
                    {b.earnedOn && (
                      <Field label="مرجع الشهادة">
                        <input name="certificateRef" maxLength={150} defaultValue={b.certificateRef} className={inputClass} />
                      </Field>
                    )}
                  </FieldGrid>
                  <Field label="ملاحظات">
                    <textarea name="notes" maxLength={1000} rows={2} defaultValue={b.notes} className={inputClass} />
                  </Field>
                </ActionForm>
              </Disclosure>
              <Disclosure label="حذف الشارة">
                <ActionForm
                  action={removeMemberBadgeAction.bind(null, b.id, memberId)}
                  submitLabel="حذف من ملف العضو"
                  variant="danger"
                  success="حُذفت الشارة، وتبقى في السجلّ."
                  confirm="حذف هذه الشارة من ملف العضو؟ تبقى في السجلّ مع السبب."
                >
                  <p className="text-sm text-brand-ink/70">لشارة سُجّلت خطأً (عضو آخر، تكرار…). لا تُحتسب بعد حذفها، وتبقى ظاهرة لمن يمنح الشارات.</p>
                  <ReasonField label="سبب الحذف" />
                </ActionForm>
              </Disclosure>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

/**
 * A member's badges (increment 8b): in progress, earned, stopped, and the
 * medals. Whoever gives the member badges (badges.manage: the troop
 * secretary, and the unit leaders or secretaries the administrator allowed)
 * chooses, ticks, awards, presents, corrects and removes here; the others read.
 */
export default async function MemberBadgesPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  const { member, badges, medals, options, can } = await load(() => getMemberBadgesScreen(actor, id));
  const live = badges.filter((b) => !b.removed);
  const groups = [
    { key: "IN_PROGRESS", title: "قيد العمل", empty: "لا شارات قيد العمل." },
    { key: "EARNED", title: "المكتسبة", empty: "لم يحصل العضو على شارة بعد." },
    { key: "STOPPED", title: "المتوقّفة", empty: null },
  ] as const;
  const removed = badges.filter((b) => b.removed);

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
      <MemberTabs memberId={member.id} current="badges" show={{ profile: can.viewProfile, health: can.viewHealth }} />

      {options && !member.ended && (
        <Section
          title="إضافة شارة"
          description={
            options.guide
              ? `يختار العضو شارته من دليل وحدته: ${options.guide.titleAr}${options.unit ? ` (${options.unit.title})` : ""}.`
              : options.unit
                ? `لا دليل شارات لوحدة العضو (${options.unit.title}): حدّده في صفحة الوحدة.`
                : "العضو ليس في وحدة: تُختار الشارة من دليل وحدته. يمكن إدخال الشارات السابقة."
          }
        >
          <div className="flex flex-wrap gap-2">
            {options.choose.length > 0 && (
              <Disclosure label="اختيار شارة" variant="primary">
                <ActionForm action={chooseBadgeAction.bind(null, member.id)} submitLabel="تسجيل الاختيار" success="سُجّلت الشارة قيد العمل.">
                  <FieldGrid>
                    <Field label="الشارة">
                      <select name="badgeId" required className={inputClass} defaultValue="">
                        <option value="" disabled>
                          اختر…
                        </option>
                        {options.choose.map((g, i) => (
                          <optgroup key={i} label={g.groupLabel ?? "شارات الدليل"}>
                            {g.badges.map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.nameAr}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </Field>
                    <DayField name="chosenOn" label="تاريخ الاختيار" />
                  </FieldGrid>
                  <Field label="ملاحظات (اختيارية)">
                    <input name="notes" maxLength={1000} className={inputClass} />
                  </Field>
                </ActionForm>
              </Disclosure>
            )}
            <Disclosure label="إدخال شارة سابقة">
              <ActionForm action={enterEarlierBadgeAction.bind(null, member.id)} submitLabel="إدخال الشارة" success="أُدخلت الشارة.">
                <p className="text-sm text-brand-ink/70">شارة حصل عليها العضو قبل النظام: تُدخَل بتاريخ الحصول وحده، دون متطلبات، وتُعلَّم «أُدخلت لاحقًا».</p>
                <FieldGrid>
                  <Field label="الشارة">
                    <select name="badgeId" required className={inputClass} defaultValue="">
                      <option value="" disabled>
                        اختر…
                      </option>
                      {options.earlier.map((g) => (
                        <optgroup key={g.guideTitle} label={g.guideTitle}>
                          {g.badges.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.nameAr}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </Field>
                  <DayField name="earnedOn" label="تاريخ الحصول" />
                  <DayField name="presentedOn" label="تاريخ التسليم (اختياري)" value={null} required={false} />
                  <Field label="مناسبة التسليم (اختيارية)">
                    <input name="presentedAt" maxLength={200} className={inputClass} />
                  </Field>
                </FieldGrid>
                <Field label="ملاحظات (اختيارية)">
                  <input name="notes" maxLength={1000} className={inputClass} />
                </Field>
              </ActionForm>
            </Disclosure>
          </div>
        </Section>
      )}

      {groups.map((g) => {
        const list = live.filter((b) => b.status === g.key);
        if (!list.length && !g.empty) return null;
        return (
          <Section key={g.key} title={`${g.title} (${list.length})`}>
            {list.length === 0 ? (
              <Empty>{g.empty}</Empty>
            ) : (
              <div className="space-y-4">
                {list.map((b) => (
                  <BadgeCard key={b.id} b={b} memberId={member.id} manage={can.manage} />
                ))}
              </div>
            )}
          </Section>
        );
      })}

      {medals.length > 0 && (
        <Section title="الأوسمة" description="وسام المجموعة بعد عدد معيّن من شاراتها (دليل الكشافة: 4 شارات).">
          <ul className="grid gap-3 sm:grid-cols-2">
            {medals.map((m) => (
              <li key={m.groupId} className="flex items-start gap-3 rounded-2xl border border-brand-purple/10 bg-white p-3">
                <BadgePicture src={m.picture} alt={m.medalNameAr ?? m.groupLabel} size="sm" />
                <div className="min-w-0 flex-1 space-y-1.5 text-sm">
                  <p className="font-bold text-brand-ink">{m.medalNameAr ?? m.groupLabel}</p>
                  <p className="text-brand-ink/70">
                    {m.earnedCount} من {m.needed} شارات من {m.groupLabel}
                    {m.earnedOn ? (
                      <>
                        {" "}
                        · حصل عليه في <span dir="ltr">{formatDay(m.earnedOn)}</span>
                      </>
                    ) : null}
                  </p>
                  {m.presentation ? (
                    <p className="text-emerald-800">
                      سُلّم في <span dir="ltr">{formatDay(m.presentation.presentedOn)}</span>
                      {m.presentation.presentedAt && ` · ${m.presentation.presentedAt}`}
                    </p>
                  ) : m.earnedOn ? (
                    <Badge tone="amber">بانتظار التسليم</Badge>
                  ) : null}
                  {m.presentation && !m.earnedOn && <Badge tone="red">سُلّم، ولم يعد العضو يستوفي عدد الشارات</Badge>}
                  {can.manage && m.earnedOn && !m.presentation && !member.ended && (
                    <Disclosure label="تسجيل تسليم الوسام">
                      <ActionForm action={presentMedalAction.bind(null, member.id, m.groupId)} submitLabel="حفظ" success="سُجّل تسليم الوسام.">
                        <DayField name="presentedOn" label="تاريخ التسليم" />
                        <Field label="المناسبة (اختيارية)">
                          <input name="presentedAt" maxLength={200} className={inputClass} />
                        </Field>
                      </ActionForm>
                    </Disclosure>
                  )}
                  {can.manage && m.presentation && (
                    <div className="flex flex-wrap gap-2">
                      <Disclosure label="تعديل">
                        <ActionForm action={updateMedalAction.bind(null, m.presentation.id, member.id)} submitLabel="حفظ" success="حُفظ." reset={false}>
                          <DayField name="presentedOn" label="تاريخ التسليم" value={m.presentation.presentedOn} />
                          <Field label="المناسبة">
                            <input name="presentedAt" maxLength={200} defaultValue={m.presentation.presentedAt} className={inputClass} />
                          </Field>
                        </ActionForm>
                      </Disclosure>
                      <Disclosure label="حذف">
                        <ActionForm
                          action={removeMedalAction.bind(null, m.presentation.id, member.id)}
                          submitLabel="حذف التسليم"
                          variant="danger"
                          success="حُذف، ويبقى في السجلّ."
                          confirm="حذف تسجيل تسليم الوسام؟"
                        >
                          <ReasonField label="سبب الحذف" />
                        </ActionForm>
                      </Disclosure>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {removed.length > 0 && (
        <Section title={`محذوفة (${removed.length})`} description="شارات حُذفت من ملف العضو: لا تُحتسب، وتبقى هنا مع السبب لمن يمنح الشارات.">
          <div className="space-y-4">
            {removed.map((b) => (
              <BadgeCard key={b.id} b={b} memberId={member.id} manage={can.manage} />
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}
