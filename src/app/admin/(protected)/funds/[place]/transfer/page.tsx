import { requireActor } from "@/lib/session";
import { getTransferForm } from "@/modules/registry";
import { formatAmount, FUND_CURRENCIES, FUND_CURRENCY_LABELS, type FundCurrencyKey } from "@/modules/registry/fund-rules";
import { ActionForm } from "../../../_registry/forms";
import { load } from "../../../_registry/load";
import { Empty, Field, inputClass, PageHeader, Section } from "../../../_registry/ui";
import { sendTransferAction } from "../../dues-actions";
import { Money } from "../../parts";

export const dynamic = "force-dynamic";

const day = (d: Date) => d.toISOString().slice(0, 10);
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/**
 * A handover (increment 12c2): money that leaves this fund for the fund
 * above or below it in the branch, the dues collected for it most often.
 * It leaves this book now; it enters the other when its treasurer receives it.
 */
export default async function TransferPage({
  params,
  searchParams,
}: {
  params: Promise<{ place: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requireActor();
  const { place: key } = await params;
  const query = await searchParams;
  const form = await load(() => getTransferForm(actor, key));
  const { place } = form;
  const back = `/admin/funds/${place.key}`;

  const wantedPlan = form.plans.find((p) => p.id === one(query.plan));
  const wantedTo = form.targets.find((t) => t.key === (wantedPlan?.to ?? one(query.to)));
  // A plan's remaining dues, in the first currency with some.
  const currency: FundCurrencyKey = (wantedPlan && FUND_CURRENCIES.find((c) => wantedPlan.remaining[c] > 0)) || "USD";
  const amount = wantedPlan && wantedPlan.remaining[currency] > 0 ? formatAmount(wantedPlan.remaining[currency], currency) : "";
  const title = (key: string) => form.targets.find((t) => t.key === key)?.title ?? "";

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="تسليم إلى صندوق آخر"
        back={{ href: back, label: `صندوق ${place.title}` }}
        subtitle="يخرج المبلغ من سجلّ هذا الصندوق الآن، ويدخل سجلّ الصندوق الآخر يوم يستلمه أمينه. يمكنك إلغاؤه ما لم يُستلم."
      />
      {form.targets.length === 0 ? (
        <Empty>لا صندوق مفتوح فوق هذا الصندوق أو تحته في فرعه.</Empty>
      ) : (
        <Section title="بيانات التسليم">
          <ActionForm action={sendTransferAction.bind(null, place.key)} submitLabel="تسجيل التسليم" success="سُجّل التسليم." redirectTo={`${back}/`}>
            <Field label="إلى صندوق">
              <select name="to" required defaultValue={wantedTo?.key ?? ""} className={inputClass}>
                <option value="" disabled>
                  اختر
                </option>
                {form.targets.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.title}
                  </option>
                ))}
              </select>
            </Field>
            {form.plans.length > 0 && (
              <Field label="عن اشتراك (اختياري)" hint="الاشتراك الذي جُمع المبلغ له، من اشتراكات الصندوق المستلِم. يظهر في صفحته ما سُلّم منه.">
                <select name="planId" defaultValue={wantedPlan?.id ?? ""} className={inputClass}>
                  <option value="">لا شيء</option>
                  {form.plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {`«${p.name}» لصندوق ${title(p.to)}`}
                      {FUND_CURRENCIES.some((c) => p.remaining[c] !== 0) &&
                        `، بقي للتسليم ${FUND_CURRENCIES.filter((c) => p.remaining[c] !== 0)
                          .map((c) => `${formatAmount(p.remaining[c], c)} ${c === "USD" ? "$" : "ل.ل."}`)
                          .join(" و")}`}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="المبلغ" hint="مثال: 15 أو 12.50، أو 1,500,000 بالليرة">
                <input name="amount" required maxLength={40} inputMode="decimal" autoComplete="off" dir="ltr" defaultValue={amount} className={inputClass} />
              </Field>
              <Field label="العملة">
                <select name="currency" defaultValue={currency} className={inputClass}>
                  {FUND_CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {FUND_CURRENCY_LABELS[c]}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="التاريخ" hint={form.auditedThrough ? "بعد آخر تدقيق، وليس بعد اليوم." : "ليس بعد اليوم."}>
              <input
                type="date"
                name="date"
                required
                defaultValue={day(form.today)}
                max={day(form.today)}
                min={form.auditedThrough ? day(new Date(form.auditedThrough.getTime() + 86_400_000)) : undefined}
                dir="ltr"
                className={inputClass}
              />
            </Field>
            <Field label="ملاحظة (اختيارية)" hint="من سلّم، ولمن، وأيّ تفصيل.">
              <textarea name="note" rows={2} maxLength={500} className={inputClass} />
            </Field>
          </ActionForm>
          {wantedPlan && FUND_CURRENCIES.filter((c) => c !== currency && wantedPlan.remaining[c] > 0).length > 0 && (
            <p className="mt-4 text-xs text-brand-ink/65">
              بقي أيضًا{" "}
              {FUND_CURRENCIES.filter((c) => c !== currency && wantedPlan.remaining[c] > 0).map((c) => (
                <Money key={c} cents={wantedPlan.remaining[c]} currency={c} />
              ))}
              : سلّمه في تسليم ثانٍ بعملته.
            </p>
          )}
        </Section>
      )}
    </div>
  );
}
