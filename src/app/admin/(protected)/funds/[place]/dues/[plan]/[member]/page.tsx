import { requireActor } from "@/lib/session";
import { getDuesMember } from "@/modules/registry";
import { basisLabel, exemptionLabel, ordinal, periodLabel } from "@/modules/registry/dues-rules";
import { formatDateTime } from "@/modules/registry/labels";
import { ActionForm, Disclosure } from "../../../../../_registry/forms";
import { load } from "../../../../../_registry/load";
import { Text } from "../../../../../_registry/ltr-text";
import { Day } from "../../../../../_registry/register-parts";
import { Badge, Empty, Field, inputClass, PageHeader, Section } from "../../../../../_registry/ui";
import { cancelDuesExemptionAction, cancelDuesPaymentAction, createDuesExemptionAction, updateDuesExemptionAction } from "../../../../dues-actions";
import { ShareFields } from "../../../../dues-fields";
import { Money } from "../../../../parts";

export const dynamic = "force-dynamic";

type View = Awaited<ReturnType<typeof getDuesMember>>;

const day = (d: Date) => d.toISOString().slice(0, 10);

/** An exemption's bound: a month (or a day, for weekly dues). */
function Bound({ value, weekly }: { value: Date; weekly: boolean }) {
  return weekly ? <Day value={value} /> : <>{periodLabel({ start: value, frequency: "MONTHLY" })}</>;
}

/**
 * A member in a dues plan (increment 12c2): every payment, standing or
 * cancelled, with the collection it went into; the exemptions. The
 * collector's treasurer cancels a payment marked by mistake; the plan's
 * fund's treasurer records the exemptions.
 */
export default async function DuesMemberPage({ params }: { params: Promise<{ place: string; plan: string; member: string }> }) {
  const actor = await requireActor();
  const { place: key, plan: planId, member: memberId } = await params;
  const view = await load(() => getDuesMember(actor, { place: key, planId, memberId }));
  const { place, plan, member } = view;
  const back = `/admin/funds/${place.key}/dues/${plan.id}`;

  return (
    <div>
      <PageHeader title={member.fullName} back={{ href: back, label: plan.name }} subtitle={`اشتراك «${plan.name}» لصندوق ${plan.fund}.`} />
      {view.standing && <Standing view={view} />}
      <Payments view={view} />
      <Exemptions view={view} />
    </div>
  );
}

/** With the rate's siblings' and councils' options: how the member stands in the current period. */
function Standing({ view }: { view: View }) {
  const s = view.standing!;
  return (
    <Section title="حسم الإخوة والمجالس" description="بحسب الإخوة المسجّلين في ملفّات الأعضاء ومهامّهم، في الفترة الحالية. تُحسب كلّ فترة بحسب حالها.">
      <p className="text-sm leading-7 text-brand-ink">
        {periodLabel(s.period)}: {basisLabel(s, s.siblings > 1)}
        {s.siblings > 1 && <> من {s.siblings} إخوة يشملهم الاشتراك</>}.{" "}
        {s.base > 0 ? (
          <>
            يُطلب منه <Money cents={s.base} currency={s.currency} />، قبل أيّ إعفاء.
          </>
        ) : (
          <>معفى بحسب ترتيبه بين إخوته.</>
        )}
      </p>
    </Section>
  );
}

function Payments({ view }: { view: View }) {
  const { place, plan, payments } = view;
  return (
    <Section title="الدفعات" description="الدفعة الخاطئة تُلغى بسببها: يُلغى قيد جبايتها، ويُسجَّل الباقي منه في قيد جديد بالتاريخ نفسه، ويبقى الاثنان في السجلّ.">
      {payments.length === 0 ? (
        <Empty>لم تُسجَّل له دفعة في هذا الاشتراك.</Empty>
      ) : (
        <ul className="divide-y divide-brand-purple/5 text-sm">
          {payments.map((p) => (
            <li key={p.id} className="py-3">
              <span className="flex flex-wrap items-baseline justify-between gap-2">
                <span className={`font-semibold text-brand-ink ${p.cancelledAt ? "line-through" : ""}`}>
                  {periodLabel({
                    start: p.periodStart,
                    frequency: p.frequency,
                  })}
                  : <Money cents={p.amount} currency={p.currency} />
                </span>
                {p.cancelledAt ? <Badge tone="red">ملغاة</Badge> : <Badge tone="green">مدفوعة</Badge>}
              </span>
              <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-brand-ink/65">
                <span>جمعها صندوق {p.at}</span>
                {(p.council || p.siblingRank > 1) && <span>{p.council ? "عضو مجلس" : "عنصر"}{p.siblingRank > 1 ? `، الأخ ${ordinal(p.siblingRank)}` : ""}</span>}
                {p.entry && (
                  <a href={`/admin/funds/${p.entryPlace}/${p.entry.id}`} className="hover:underline">
                    القيد {p.entry.serial}، <Day value={p.entry.date} />
                  </a>
                )}
                <span>
                  {p.createdBy && `سجّلها حساب «${p.createdBy}» في `}
                  {formatDateTime(p.createdAt)}
                </span>
              </span>
              {p.cancelledAt && (
                <span className="mt-1 block text-xs text-brand-ink/65">
                  أُلغيت {p.cancelledBy && `من حساب «${p.cancelledBy}» `}في {formatDateTime(p.cancelledAt)}
                  {p.cancelReason && (
                    <>
                      : <Text value={p.cancelReason} />
                    </>
                  )}
                </span>
              )}
              {p.canCancel && (
                <div className="mt-2">
                  <Disclosure label="إلغاء الدفعة" variant="danger">
                    <ActionForm
                      action={cancelDuesPaymentAction.bind(null, place.key, plan.id, p.id)}
                      submitLabel="إلغاء الدفعة"
                      variant="danger"
                      success="أُلغيت الدفعة، وسُجّل الباقي من جبايتها في قيد جديد."
                      confirm="تُلغى الدفعة وقيد جبايتها، ويُسجَّل الباقي في قيد جديد. هل تتابع؟"
                    >
                      <Field label="السبب">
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
    </Section>
  );
}

/** A month's or a year's dues: the exemption runs by months; a week's: by days. */
function PeriodInputs({ weekly, from, until }: { weekly: boolean; from?: Date; until?: Date | null }) {
  const type = weekly ? "date" : "month";
  const value = (d?: Date | null) => (d ? (weekly ? day(d) : day(d).slice(0, 7)) : "");
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="من" hint={weekly ? "يشمل كلّ أسبوع يبدأ في هذا اليوم أو بعده." : "يشمل هذا الشهر وما بعده."}>
        <input type={type} name="fromDate" required defaultValue={value(from)} dir="ltr" className={inputClass} />
      </Field>
      <Field label="حتى (اختياري)" hint={weekly ? "يشمل كلّ أسبوع يبدأ حتى هذا اليوم. فارغًا: حتى إشعار آخر." : "يشمل هذا الشهر. فارغًا: حتى إشعار آخر."}>
        <input type={type} name="untilDate" defaultValue={value(until)} dir="ltr" className={inputClass} />
      </Field>
    </div>
  );
}

function Exemptions({ view }: { view: View }) {
  const { place, plan, member, exemptions, can } = view;
  const weekly = plan.rates.some((r) => r.frequency === "WEEKLY");
  return (
    <Section title="الإعفاء" description="كامل أو جزئي، لمدّة. ما دُفع قبل الإعفاء يبقى كما هو. ملاحظته لا يراها إلّا أمناء الصناديق المعنيّون والقادة.">
      {exemptions.length === 0 ? (
        <Empty>لا إعفاء له في هذا الاشتراك.</Empty>
      ) : (
        <ul className="divide-y divide-brand-purple/5 text-sm">
          {exemptions.map((e) => (
            <li key={e.id} className="py-3">
              <span className="flex flex-wrap items-baseline justify-between gap-2">
                <span className={`font-semibold text-brand-ink ${e.cancelledAt ? "line-through" : ""}`}>
                  {exemptionLabel(e.percent)}، من <Bound value={e.fromDate} weekly={weekly} />
                  {e.untilDate ? (
                    <>
                      {" "}
                      حتى <Bound value={e.untilDate} weekly={weekly} />
                    </>
                  ) : (
                    " حتى إشعار آخر"
                  )}
                </span>
                {e.cancelledAt && <Badge tone="red">ملغى</Badge>}
              </span>
              {e.note && (
                <span className="mt-1 block text-brand-ink/75">
                  <Text value={e.note} />
                </span>
              )}
              <span className="mt-1 block text-xs text-brand-ink/60">
                {e.createdBy && `سجّله حساب «${e.createdBy}» في `}
                {formatDateTime(e.createdAt)}
                {e.cancelledAt && (
                  <>
                    {" "}
                    · أُلغي {e.cancelledBy && `من حساب «${e.cancelledBy}» `}في {formatDateTime(e.cancelledAt)}
                    {e.cancelReason && (
                      <>
                        : <Text value={e.cancelReason} />
                      </>
                    )}
                  </>
                )}
              </span>
              {can.exempt && !e.cancelledAt && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Disclosure label="تعديل أو إنهاء">
                    <ActionForm action={updateDuesExemptionAction.bind(null, place.key, plan.id, e.id)} submitLabel="حفظ" success="حُفظ الإعفاء." reset={false}>
                      <PeriodInputs weekly={weekly} from={e.fromDate} until={e.untilDate} />
                      <ShareFields percent={e.percent} />
                      <Field label="ملاحظة">
                        <textarea name="note" rows={2} maxLength={500} defaultValue={e.note ?? ""} className={inputClass} />
                      </Field>
                    </ActionForm>
                  </Disclosure>
                  <Disclosure label="إلغاء الإعفاء" variant="danger">
                    <ActionForm
                      action={cancelDuesExemptionAction.bind(null, place.key, plan.id, e.id)}
                      submitLabel="إلغاء الإعفاء"
                      variant="danger"
                      success="أُلغي الإعفاء."
                      confirm="يُلغى الإعفاء كأنّه لم يكن، ويبقى ظاهرًا مشطوبًا. لإنهائه من تاريخ، عدّل «حتى» بدل إلغائه. هل تتابع؟"
                    >
                      <Field label="السبب">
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
      {can.exempt && (
        <div className="mt-4">
          <Disclosure label="إعفاء جديد">
            <ActionForm action={createDuesExemptionAction.bind(null, place.key, plan.id, member.id)} submitLabel="تسجيل الإعفاء" success="سُجّل الإعفاء.">
              <PeriodInputs weekly={weekly} from={view.today} />
              <ShareFields />
              <Field label="ملاحظة (اختيارية)" hint="سبب الإعفاء، لأمناء الصناديق والقادة وحدهم.">
                <textarea name="note" rows={2} maxLength={500} className={inputClass} />
              </Field>
            </ActionForm>
          </Disclosure>
        </div>
      )}
      {!can.exempt && <p className="mt-4 text-xs text-brand-ink/60">يسجّل الإعفاء أمين صندوق {plan.fund}.</p>}
    </Section>
  );
}
