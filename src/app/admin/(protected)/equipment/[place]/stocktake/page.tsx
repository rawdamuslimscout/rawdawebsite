import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getStocktakeForm } from "@/modules/registry";
import { ActionForm } from "../../../_registry/forms";
import { load } from "../../../_registry/load";
import { Text } from "../../../_registry/ltr-text";
import { Day } from "../../../_registry/register-parts";
import { Empty, Field, inputClass, PageHeader, Section } from "../../../_registry/ui";
import { recordStocktakeAction } from "../../actions";
import { ConditionField } from "../../fields";
import { Condition } from "../../parts";

export const dynamic = "force-dynamic";

/**
 * The month's stocktake, الجرد (increment 12d): every line the store holds,
 * with what should be in it; the keeper writes what was found and in what
 * condition. Recorded today and never changed: what was not found leaves its
 * line, and what was found in another condition becomes a line of its own.
 */
export default async function StocktakePage({ params }: { params: Promise<{ place: string }> }) {
  const actor = await requireActor();
  const { place: key } = await params;
  const form = await load(() => getStocktakeForm(actor, key));
  const { place, lines } = form;
  const base = `/admin/equipment/${place.key}`;

  return (
    <div className="max-w-4xl">
      <PageHeader
        title="الجرد"
        back={{ href: base, label: `مخزن ${place.title}` }}
        subtitle={
          <>
            جرد اليوم، <Day value={form.today} />. عُدّ ما في المخزن من كلّ صنف وانظر حالته. لا يتغيّر الجرد بعد حفظه.
            {form.last && (
              <>
                {" "}
                آخر جرد:{" "}
                <Link href={`${base}/stocktakes/${form.last.id}`} className="font-semibold hover:underline">
                  <Day value={form.last.date} />
                </Link>
                .
              </>
            )}
          </>
        }
      />
      {form.done ? (
        <Empty>جُرد هذا المخزن اليوم. الجرد التالي من الغد.</Empty>
      ) : (
        <Section title={`أصناف المخزن (${lines.length})`} description="ما ينبغي أن يكون في المخزن: ما دخله، ناقص ما خرج منه وما هو معار الآن. إن وجدت أكثر فسجّل الزائد صنفًا جديدًا بعد الجرد.">
          <ActionForm action={recordStocktakeAction.bind(null, place.key)} submitLabel="حفظ الجرد" success="حُفظ الجرد." redirectTo={`${base}/stocktakes/`} confirm="لا يتغيّر الجرد بعد حفظه. هل تحقّقت من الأعداد؟">
            {lines.length === 0 && <Empty>لا شيء في المخزن: يُسجَّل الجرد فارغًا.</Empty>}
            {lines.map((l) => (
              <fieldset key={l.id} className="grid gap-3 rounded-xl border border-brand-purple/10 bg-surface p-3">
                <legend className="sr-only">
                  {l.serial} {l.name}
                </legend>
                <input type="hidden" name="line" value={l.id} />
                <input type="hidden" name={`expected-${l.id}`} value={l.expected} />
                <input type="hidden" name={`onLoan-${l.id}`} value={l.onLoan} />
                <input type="hidden" name={`condition-${l.id}`} value={l.condition} />
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
                  <Link href={`${base}/${l.id}`} className="font-semibold text-brand-ink hover:underline">
                    <span className="me-1 text-brand-purple">{l.serial}</span> <Text value={l.name} />
                  </Link>
                  <Condition value={l.condition} />
                  <span>ينبغي أن يكون في المخزن: {l.expected}</span>
                  {l.onLoan > 0 && <span className="text-brand-ink/65">ومعار {l.onLoan}</span>}
                </div>
                {l.expected === 0 ? (
                  <>
                    <input type="hidden" name={`counted-${l.id}`} value="0" />
                    <p className="text-xs text-brand-ink/60">كلّه معار: يُذكر في الجرد ولا يُعدّ.</p>
                  </>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="الموجود">
                      <input
                        name={`counted-${l.id}`}
                        required
                        inputMode="numeric"
                        autoComplete="off"
                        dir="ltr"
                        maxLength={7}
                        defaultValue={String(l.expected)}
                        className={inputClass}
                      />
                    </Field>
                    <ConditionField name={`found-${l.id}`} label="حالته" value={l.condition} />
                    <Field label="ملاحظة (اختيارية)">
                      <input name={`note-${l.id}`} maxLength={500} className={inputClass} />
                    </Field>
                  </div>
                )}
              </fieldset>
            ))}
            <Field label="ملاحظات الجرد (اختيارية)">
              <textarea name="note" rows={2} maxLength={2000} className={inputClass} />
            </Field>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
