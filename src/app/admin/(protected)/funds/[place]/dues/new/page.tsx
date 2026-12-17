import { requireActor } from "@/lib/session";
import { getDuesPlanForm } from "@/modules/registry";
import { collectorLabel } from "@/modules/registry/dues-rules";
import { ActionForm } from "../../../../_registry/forms";
import { load } from "../../../../_registry/load";
import { Field, inputClass, PageHeader, Section } from "../../../../_registry/ui";
import { createDuesPlanAction } from "../../../dues-actions";
import { RateFields } from "../../../dues-fields";
import { PlacesField } from "../places-field";

export const dynamic = "force-dynamic";

/** «اشتراك جديد» (increment 12c2): for the fund the reader keeps. */
export default async function NewDuesPlanPage({ params }: { params: Promise<{ place: string }> }) {
  const actor = await requireActor();
  const { place: key } = await params;
  const form = await load(() => getDuesPlanForm(actor, key));
  const { place } = form;
  const base = `/admin/funds/${place.key}/dues`;
  const today = form.today.toISOString().slice(0, 10);

  return (
    <div>
      <PageHeader title="اشتراك جديد" back={{ href: base, label: `اشتراكات ${place.title}` }} subtitle={`لصندوق ${place.title}. يتغيّر المبلغ لاحقًا بمبلغ جديد من تاريخه، ويبقى ما دُفع قبله كما هو.`} />
      <Section title="الاشتراك">
        <ActionForm action={createDuesPlanAction.bind(null, place.key)} submitLabel="إنشاء الاشتراك" success="أُنشئ الاشتراك." redirectTo={`${base}/`}>
          <Field label="الاسم" hint="مثلًا: اشتراك الفوج الشهري.">
            <input name="name" required maxLength={120} className={inputClass} />
          </Field>
          <RateFields today={today} />
          {form.collectors.length > 1 ? (
            <Field label="من يجمعه">
              <select name="collector" defaultValue={form.collectors.includes("UNIT") ? "UNIT" : "FUND"} className={inputClass}>
                {form.collectors.map((c) => (
                  <option key={c} value={c}>
                    {collectorLabel(c, place.level)}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <input type="hidden" name="collector" value="FUND" />
          )}
          {form.units.length > 0 && <PlacesField units={form.units} chosen={[]} />}
          <Field label="ملاحظات (اختيارية)">
            <textarea name="notes" rows={2} maxLength={1000} className={inputClass} />
          </Field>
        </ActionForm>
      </Section>
    </div>
  );
}
