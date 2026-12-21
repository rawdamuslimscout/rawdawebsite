import Form from "next/form";
import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getFieldConversionScreen } from "@/modules/registry";
import { FIELD_TYPE_LABELS, SENSITIVITY_LABELS } from "@/modules/registry/labels";
import { load } from "../../../_registry/load";
import { ActionForm } from "../../../_registry/forms";
import { Check, TextField } from "../../../_registry/profile-fields";
import { Badge, Empty, Facts, Field, FieldGrid, PageHeader, Section, Table, inputClass } from "../../../_registry/ui";
import { buttonClass } from "../../../_registry/buttons";
import { convertFieldAction } from "../../actions";

export const dynamic = "force-dynamic";

/**
 * Changing a custom field's type, step 1 (increment 13d, 03 §6): the type
 * chosen, what each content stored would become (only what the reader may
 * read), then a new field of that type made in the draft in the old one's
 * place; the old one is disabled and keeps every value. Values move once the
 * draft is published, from the new field's «نقل القيم» page.
 */
export default async function ConvertFieldPage({ params, searchParams }: { params: Promise<{ fieldId: string }>; searchParams: Promise<{ type?: string }> }) {
  const actor = await requireActor();
  const { fieldId } = await params;
  const { type } = await searchParams;
  const screen = await load(() => getFieldConversionScreen(actor, fieldId, type || null));
  const { source, dataType } = screen;
  const unconvertible = screen.preview.filter((p) => p.to === null).reduce((n, p) => n + p.members, 0);

  return (
    <div>
      <PageHeader
        title={`تغيير نوع «${source.labelAr}»`}
        back={{ href: "/admin/profile-config", label: "استمارة الملف" }}
        subtitle="لا يُغيَّر نوع الحقل في مكانه، ولا تُفسَّر قيمه من جديد دون أن يراها أحد."
      />

      <Section title="كيف يجري التغيير">
        <ol className="list-decimal space-y-1 ps-5 text-sm leading-6 text-brand-ink/85">
          <li>
            يُنشأ في المسودّة حقل جديد بالنوع الجديد في موضع هذا الحقل، بشرحه وإلزامه وحساسيّته ومن يطّلع عليه ومن يُطلب منه وشروط ظهوره، ويُعطَّل هذا الحقل وتبقى فيه
            كلّ القيم المحفوظة كما هي.
          </li>
          <li>تُراجَع المسودّة وتُنشر كأيّ تعديل على الاستمارة.</li>
          <li>
            بعد النشر تُنقل القيم إلى الحقل الجديد من صفحته «نقل القيم»: تُعرض كلّ قيمة وما تصير إليه قبل الحفظ، والقيمة التي لا تتحوّل تُترك لشخص يُدخلها بيده في ملفّ
            العضو. نقل القيمة تعديل لقسم العضو باسم من ينقلها.
          </li>
        </ol>
      </Section>

      <Section title="الحقل الحالي">
        <Facts
          items={[
            { label: "النوع", value: FIELD_TYPE_LABELS[source.dataType] },
            { label: "القسم", value: source.section },
            { label: "الحساسية", value: SENSITIVITY_LABELS[source.sensitivity] },
            { label: "المعرّف", value: <span dir="ltr">{source.key}</span> },
            {
              label: "أعضاء لهم قيمة أو إجابة صريحة فيه",
              value: `${screen.members.total}${screen.members.hidden ? ` (منها ${screen.members.hidden} لا تطّلع عليها)` : ""}`,
            },
            { label: "الحالة في المسودّة", value: source.isEnabled ? "مفعّل" : "معطّل" },
          ]}
        />
      </Section>

      {screen.replacedBy ? (
        <Section title="الحقل الجديد">
          <Empty>
            لهذا الحقل في المسودّة حقل جديد يحلّ محلّه: «{screen.replacedBy.labelAr}» (<span dir="ltr">{screen.replacedBy.key}</span>). عدّله من صفحة الاستمارة، أو ألغِ المسودّة
            للعدول عن التغيير.
          </Empty>
        </Section>
      ) : (
        <Section title="النوع الجديد">
          <Form action="" className="flex flex-wrap items-end gap-3">
            <Field label="النوع">
              <select name="type" defaultValue={dataType ?? ""} required className={inputClass}>
                <option value="" disabled>
                  اختر نوعًا
                </option>
                {screen.types.map((t) => (
                  <option key={t} value={t}>
                    {FIELD_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </Field>
            <button type="submit" className={buttonClass("secondary")}>
              معاينة التحويل
            </button>
          </Form>
        </Section>
      )}

      {dataType && !screen.replacedBy && (
        <>
          <Section
            title={`ما تصير إليه القيم المحفوظة (${FIELD_TYPE_LABELS[dataType]})`}
            description="معاينة على البيانات الحالية، دون أيّ تعديل. تُقرأ التواريخ باليوم أوّلًا (12/3/2015 هو 12 آذار 2015)، والأرقام بالأرقام العربية أو الهندية، والخيارات بأسمائها."
          >
            {screen.members.hidden > 0 && (
              <p className="mb-3 text-xs text-brand-ink/60">قيم {screen.members.hidden} عضوًا لا تطّلع عليها لا تظهر هنا، ولا تُصنع منها خيارات.</p>
            )}
            {screen.preview.length === 0 ? (
              <Empty>لا قيم محفوظة تطّلع عليها في هذا الحقل.</Empty>
            ) : (
              <>
                <p className="mb-2 text-sm">
                  {unconvertible ? (
                    <Badge tone="amber">{unconvertible} عضوًا قيمهم لا تتحوّل: تُترك لشخص يُدخلها بيده</Badge>
                  ) : (
                    <Badge tone="green">كلّ القيم التي تطّلع عليها تتحوّل</Badge>
                  )}
                </p>
                <Table head={["المحفوظ الآن", "يصير", "الأعضاء"]}>
                  {screen.preview.map((p, i) => (
                    <tr key={i} className="border-b border-brand-purple/5">
                      <td className="px-2 py-2">{p.from}</td>
                      <td className="px-2 py-2">{p.to === null ? <Badge tone="red">لا يتحوّل</Badge> : p.to}</td>
                      <td className="px-2 py-2">{p.members}</td>
                    </tr>
                  ))}
                </Table>
                {screen.previewTruncated && <p className="mt-2 text-xs text-brand-ink/60">تظهر أكثر 300 قيمة تكرارًا.</p>}
              </>
            )}
          </Section>

          {(dataType === "SINGLE_SELECT" || dataType === "MULTI_SELECT") && (
            <Section
              title="خيارات الحقل الجديد"
              description={
                screen.optionsFromValues
                  ? "من القيم المحفوظة التي تطّلع عليها، الأكثر تكرارًا أوّلًا (لاختيار متعدّد: كلّ جزء بين فاصلتين). تُعدَّل وتُضاف وتُعطَّل بعد ذلك في المسودّة."
                  : "خيارات الحقل الحالي نفسها. تُعدَّل وتُضاف وتُعطَّل بعد ذلك في المسودّة."
              }
            >
              {screen.tooManyOptions ? (
                <Empty>القيم المحفوظة مختلفة وكثيرة (أكثر من 100)، فلا تصلح خيارات: أنشئ الحقل الجديد بلا خيارات وأضفها بنفسك.</Empty>
              ) : screen.options.length === 0 ? (
                <Empty>لا خيارات: تُضاف في المسودّة بعد إنشاء الحقل.</Empty>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {screen.options.map((o, i) => (
                    <Badge key={i} tone="gray">
                      {o}
                    </Badge>
                  ))}
                </div>
              )}
            </Section>
          )}

          {screen.defaultValue && (
            <Section title="القيمة الافتراضية">
              <p className="text-sm">
                «{screen.defaultValue.from}» ←{" "}
                {screen.defaultValue.to === null ? <Badge tone="amber">لا تتحوّل: يبقى الحقل الجديد بلا قيمة افتراضية</Badge> : `«${screen.defaultValue.to}»`}
              </p>
            </Section>
          )}

          <Section title="إنشاء الحقل الجديد">
            {!screen.can.convert ? (
              <Empty>تغيير نوع الحقول المقيّدة يقوم به من يدير الأدوار (عميد الفوج).</Empty>
            ) : (
              <ActionForm
                action={convertFieldAction.bind(null, source.id, dataType)}
                submitLabel="إنشاء الحقل الجديد وتعطيل الحالي"
                success="أُنشئ الحقل الجديد في المسودّة، وعُطّل الحالي مع كلّ قيمه."
                confirm="يُنشأ الحقل الجديد في المسودّة ويُعطَّل الحالي فيها (تبقى قيمه). لا يسري شيء قبل نشر المسودّة. متابعة؟"
                redirectTo="/admin/profile-config#field-"
              >
                <FieldGrid>
                  <TextField name="labelAr" label="اسم الحقل الجديد بالعربية" value={source.labelAr} required />
                  <TextField
                    name="keyName"
                    label="معرّف ثابت"
                    value={screen.keyName}
                    max={41}
                    ltr
                    hint="أحرف إنكليزية صغيرة وأرقام و _ . معرّف الحقل الحالي يبقى له، ولا يُعاد استعمال أيّ معرّف."
                  />
                </FieldGrid>
                {screen.optionsFromValues && (
                  <>
                    <input type="hidden" name="optionsFromValuesPresent" value="1" />
                    <Check name="optionsFromValues" label="إنشاء الخيارات من القيم المحفوظة" checked={!screen.tooManyOptions} />
                  </>
                )}
              </ActionForm>
            )}
          </Section>
        </>
      )}

      <p className="mt-6 text-sm">
        <Link href="/admin/profile-config" className="text-brand-purple underline">
          العودة إلى الاستمارة
        </Link>
      </p>
    </div>
  );
}
