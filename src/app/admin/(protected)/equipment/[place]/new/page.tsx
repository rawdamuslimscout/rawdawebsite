import { requireActor } from "@/lib/session";
import { getEquipmentItemForm } from "@/modules/registry";
import { ActionForm } from "../../../_registry/forms";
import { load } from "../../../_registry/load";
import { Field, FieldGrid, inputClass, PageHeader, Section } from "../../../_registry/ui";
import { createEquipmentItemAction } from "../../actions";
import { ConditionField, FirstSerial, SourceFields, ValueFields } from "../../fields";
import { day } from "../../parts";

export const dynamic = "force-dynamic";

/** Recording what entered a store (increment 12d): one line per thing and condition. */
export default async function NewEquipmentItemPage({ params }: { params: Promise<{ place: string }> }) {
  const actor = await requireActor();
  const { place: key } = await params;
  const form = await load(() => getEquipmentItemForm(actor, key));
  const { place } = form;
  const base = `/admin/equipment/${place.key}`;

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="صنف جديد"
        back={{ href: base, label: `مخزن ${place.title}` }}
        subtitle="لكلّ شيء وحالة سطر: عشر خيم، ثماني منها جيّدة واثنتان سيّئتان، سطران. لا تتغيّر الكمّية ولا الحالة بعد الحفظ: ما يخرج أو تتغيّر حالته يُسجَّل من صفحة الصنف."
      />
      <Section title="بيانات الصنف">
        <ActionForm action={createEquipmentItemAction.bind(null, place.key)} submitLabel="تسجيل الصنف" success="سُجّل الصنف." redirectTo={`${base}/`}>
          <FieldGrid>
            <Field label="الاسم" hint="خيمة كبيرة، طنجرة 20 لترًا، حبل 10 أمتار…">
              <input name="name" required maxLength={120} className={inputClass} />
            </Field>
            <Field label="النوع (اختياري)" hint="خيم، أدوات طبخ، حبال…">
              <input name="kind" maxLength={60} className={inputClass} />
            </Field>
          </FieldGrid>
          <FieldGrid>
            <Field label="الكمّية">
              <input name="quantity" required inputMode="numeric" autoComplete="off" dir="ltr" maxLength={7} className={inputClass} />
            </Field>
            <ConditionField />
          </FieldGrid>
          <Field label="تاريخ الدخول إلى المخزن" hint={form.minDate ? "لا يكون قبل آخر جرد." : undefined}>
            <input type="date" name="date" required defaultValue={day(form.today)} max={day(form.today)} min={form.minDate ? day(form.minDate) : undefined} className={inputClass} />
          </Field>
          <SourceFields />
          <ValueFields />
          <Field label="ملاحظات (اختيارية)">
            <textarea name="notes" rows={2} maxLength={2000} className={inputClass} />
          </Field>
          {form.first && <FirstSerial />}
        </ActionForm>
      </Section>
    </div>
  );
}
