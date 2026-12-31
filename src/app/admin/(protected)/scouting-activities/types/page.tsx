import { requireActor } from "@/lib/session";
import { getActivityTypesScreen } from "@/modules/registry";
import { load } from "../../_registry/load";
import { ActionForm, Disclosure } from "../../_registry/forms";
import { TextField } from "../../_registry/profile-fields";
import { Badge, Empty, Field, FieldGrid, inputClass, PageHeader, Section } from "../../_registry/ui";
import { createActivityTypeAction, updateActivityTypeAction } from "../actions";

export const dynamic = "force-dynamic";

/**
 * «أنواع الأنشطة» (question 1: editable): whoever keeps reference data adds
 * a type, renames it, orders it, or hides it from new activities. A type is
 * never deleted: the activities of a hidden type keep it.
 */
export default async function ActivityTypesPage() {
  const actor = await requireActor();
  const { types } = await load(() => getActivityTypesScreen(actor));

  return (
    <div>
      <PageHeader
        title="أنواع الأنشطة"
        back={{ href: "/admin/scouting-activities", label: "الأنشطة والحضور" }}
        subtitle="يُختار نوع لكلّ نشاط. لا يُحذف نوع: يُخفى عن الأنشطة الجديدة، وتبقى الأنشطة السابقة على نوعها."
      />

      <div className="mb-6">
        <Disclosure label="نوع جديد" variant="primary">
          <ActionForm action={createActivityTypeAction} submitLabel="إضافة" success="أُضيف النوع.">
            <TextField name="labelAr" label="الاسم" max={100} required />
          </ActionForm>
        </Disclosure>
      </div>

      <Section title="الأنواع" description="الترتيب: الأصغر أوّلًا في القوائم.">
        {types.length === 0 ? (
          <Empty>لا أنواع.</Empty>
        ) : (
          <ul className="space-y-3">
            {types.map((t) => (
              <li key={t.id} className={`rounded-xl border p-4 ${t.isActive ? "border-brand-purple/10" : "border-quiet-line bg-quiet-soft/60"}`}>
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-brand-ink">{t.labelAr}</h3>
                  <Badge tone="gray">{t.activities} نشاطًا</Badge>
                  {!t.isActive && <Badge tone="gray">لم يعد يُعرض للأنشطة الجديدة</Badge>}
                </div>
                <Disclosure label="تعديل">
                  <ActionForm action={updateActivityTypeAction.bind(null, t.id)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                    <FieldGrid>
                      <TextField name="labelAr" label="الاسم" value={t.labelAr} max={100} required hint="يتغيّر في كلّ الأنشطة من هذا النوع." />
                      <Field label="الترتيب">
                        <input name="order" type="number" min={0} max={100000} defaultValue={t.order} dir="ltr" className={inputClass} />
                      </Field>
                      <Field label="في القائمة">
                        <select name="isActive" defaultValue={String(t.isActive)} className={inputClass}>
                          <option value="true">يُعرض للأنشطة الجديدة</option>
                          <option value="false">لم يعد يُعرض للأنشطة الجديدة</option>
                        </select>
                      </Field>
                    </FieldGrid>
                  </ActionForm>
                </Disclosure>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
