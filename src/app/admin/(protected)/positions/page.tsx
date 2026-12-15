import { requireActor } from "@/lib/session";
import { getPositionsScreen } from "@/modules/registry";
import { POSITION_CATEGORY_LABELS, POSITION_LEVEL_LABELS } from "@/modules/registry/labels";
import { load } from "../_registry/load";
import { ActionForm, Disclosure } from "../_registry/forms";
import { PositionFields } from "../_registry/PositionFields";
import { Badge, Field, FieldGrid, PageHeader, Section, Table, inputClass } from "../_registry/ui";
import {
  archivePositionAction,
  createPositionAction,
  deletePositionAction,
  updatePositionAction,
  updateStageTermsAction,
} from "./actions";

export const dynamic = "force-dynamic";

/** Troop-wide positions (the principal ones included) and the stages' terminology. */
export default async function PositionsPage() {
  const actor = await requireActor();
  const { positions, stages, can } = await load(() => getPositionsScreen(actor));
  const stageOptions = stages.map((s) => ({ id: s.id, labelAr: s.labelAr }));

  return (
    <div>
      <PageHeader
        title="المهامّ والمراحل"
        subtitle="المهامّ على مستوى الفوج متاحة في كلّ الوحدات، مع اسم خاصّ بكلّ مرحلة إن وُجد؛ وإلّا حلّ اسم المرحلة محلّ «الوحدة» و«المجموعة» («أمين سرّ الفرقة»، «أمين صندوق الطليعة»). مهامّ الوحدة الخاصّة تُدار من صفحة الوحدة."
      />

      <Section
        title="مهامّ الفوج"
        actions={
          can.managePositions && (
            <Disclosure label="إضافة مهمة" variant="primary">
              <ActionForm action={createPositionAction.bind(null, null)} submitLabel="إضافة" success="أُضيفت المهمة.">
                <PositionFields stages={stageOptions} levels={["GROUP", "UNIT", "TROOP"]} />
              </ActionForm>
            </Disclosure>
          )
        }
      >
        <Table head={["المهمة", "المستوى", "النوع", "دورها في البوابة", "الحدّ", "الحالة", ""]}>
          {positions.map((p) => (
            <tr key={p.id} className={p.isActive ? "" : "opacity-60"}>
              <td className="px-2 py-2.5">
                <span className="font-semibold">{p.titleAr}</span>
                {p.titles.length > 0 && (
                  <span className="block text-xs text-brand-ink/55">
                    {p.titles
                      .map((t) => `${stages.find((s) => s.id === t.stageId)?.labelAr ?? ""}: ${t.titleAr}`)
                      .join(" — ")}
                  </span>
                )}
              </td>
              <td className="px-2 py-2.5">{POSITION_LEVEL_LABELS[p.level]}</td>
              <td className="px-2 py-2.5">{POSITION_CATEGORY_LABELS[p.category]}</td>
              <td className="px-2 py-2.5 text-brand-ink/70">{p.role?.nameAr ?? "—"}</td>
              <td className="px-2 py-2.5">{p.maxHolders ?? "—"}</td>
              <td className="px-2 py-2.5">
                {p.isSystem && <Badge>أساسية</Badge>} {!p.isActive && <Badge tone="gray">مؤرشفة</Badge>}
              </td>
              <td className="px-2 py-2.5">
                {can.managePositions && (
                  <div className="flex flex-wrap gap-2">
                    <Disclosure label="تعديل">
                      <ActionForm
                        action={updatePositionAction.bind(null, p.id, null)}
                        submitLabel="حفظ"
                        success="تمّ حفظ المهمة."
                        reset={false}
                      >
                        <PositionFields stages={stageOptions} position={p} />
                      </ActionForm>
                    </Disclosure>
                    {p.isActive && (
                      <ActionForm
                        action={archivePositionAction.bind(null, p.id, null)}
                        submitLabel="أرشفة"
                        variant="secondary"
                        confirm="لن يُكلَّف أحد بهذه المهمة بعد الآن، وتبقى التكليفات الحالية والسابقة. متابعة؟"
                        success="أُرشفت المهمة."
                        className=""
                      />
                    )}
                    {!p.isSystem && !p.used && (
                      <ActionForm
                        action={deletePositionAction.bind(null, p.id, null)}
                        submitLabel="حذف"
                        variant="danger"
                        confirm="تُحذف هذه المهمة نهائيًا (لم يُكلَّف بها أحد). متابعة؟"
                        success="حُذفت المهمة."
                        className=""
                      />
                    )}
                  </div>
                )}
              </td>
            </tr>
          ))}
        </Table>
      </Section>

      <Section
        title="المراحل وأعمارها ومصطلحاتها"
        description="أسماء الوحدات والمجموعات والأعضاء في كلّ مرحلة، كما في جدول الفوج. تبدأ المرحلة في عيد ميلاد سنّها الأولى وتنتهي في عيد ميلاد سنّها الأخيرة، وبها يقترح النظام وحدة المنتسب الجديد."
      >
        <div className="space-y-4">
          {stages.map((s) => (
            <div key={s.id} className="rounded-xl border border-brand-purple/10 p-4">
              <p className="font-semibold text-brand-ink">
                {s.labelAr} {s.ageRange && <span className="text-sm text-brand-ink/55">({s.ageRange})</span>}
              </p>
              <p className="mt-1 text-sm text-brand-ink/70">
                الوحدة: {s.unitTermAr}
                {s.unitTermFemaleAr ? ` / ${s.unitTermFemaleAr}` : ""} — المجموعة: {s.groupTermAr} — العضو: {s.memberTermMaleAr} /{" "}
                {s.memberTermFemaleAr}
                {!s.groupOffices && " — مجموعاتها لها قائدها فقط، بلا أمناء"}
              </p>
              {can.editStages && (
                <div className="mt-3">
                  <Disclosure label="تعديل الأعمار والمصطلحات">
                    <ActionForm action={updateStageTermsAction.bind(null, s.id)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                      <FieldGrid>
                        <Field label="اسم المرحلة">
                          <input name="labelAr" required maxLength={80} defaultValue={s.labelAr} className={inputClass} />
                        </Field>
                        <Field label="من سنّ" hint="من بلغها دخل المرحلة.">
                          <input name="fromAge" type="number" inputMode="numeric" min={3} max={99} defaultValue={s.fromAge ?? ""} className={inputClass} />
                        </Field>
                        <Field label="حتّى سنّ" hint="من بلغها انتقل إلى المرحلة التالية. فارغ: بلا حدّ.">
                          <input name="untilAge" type="number" inputMode="numeric" min={4} max={100} defaultValue={s.untilAge ?? ""} className={inputClass} />
                        </Field>
                        <Field label="العضو (ذكر)">
                          <input name="memberTermMaleAr" required maxLength={40} defaultValue={s.memberTermMaleAr} className={inputClass} />
                        </Field>
                        <Field label="العضو (أنثى)">
                          <input name="memberTermFemaleAr" required maxLength={40} defaultValue={s.memberTermFemaleAr} className={inputClass} />
                        </Field>
                        <Field label="الوحدة">
                          <input name="unitTermAr" required maxLength={40} defaultValue={s.unitTermAr} className={inputClass} />
                        </Field>
                        <Field label="الوحدة (للإناث، اختياري)">
                          <input name="unitTermFemaleAr" maxLength={40} defaultValue={s.unitTermFemaleAr ?? ""} className={inputClass} />
                        </Field>
                        <Field label="المجموعة">
                          <input name="groupTermAr" required maxLength={40} defaultValue={s.groupTermAr} className={inputClass} />
                        </Field>
                        <Field label="تسمية الوحدات">
                          <input name="unitNamingHint" maxLength={120} defaultValue={s.unitNamingHint} className={inputClass} />
                        </Field>
                        <Field label="تسمية المجموعات">
                          <input name="groupNamingHint" maxLength={120} defaultValue={s.groupNamingHint} className={inputClass} />
                        </Field>
                      </FieldGrid>
                      <label className="flex items-start gap-2 text-sm leading-6">
                        <input type="checkbox" name="groupOffices" value="1" defaultChecked={s.groupOffices} className="mt-1.5 accent-brand-purple" />
                        <span>
                          لمجموعاتها أمناء (سرّ، صندوق، تجهيزات)
                          <span className="block text-xs text-brand-ink/55">إن أُزيلت، لا يُكلَّف أحد بهذه المهامّ في مجموعاتها بعد الآن، وتبقى التكليفات الحالية.</span>
                        </span>
                      </label>
                    </ActionForm>
                  </Disclosure>
                </div>
              )}
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}
