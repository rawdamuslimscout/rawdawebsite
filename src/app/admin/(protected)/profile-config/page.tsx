import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getProfileConfigScreen } from "@/modules/registry";
import {
  ANSWER_LABELS,
  DOCUMENT_CATEGORY_LABELS,
  FIELD_TYPE_LABELS,
  GENDER_LABELS,
  MARITAL_STATUS_LABELS,
  OPERATOR_LABELS,
  SCHEMA_STATUS_LABELS,
  SENSITIVITY_LABELS,
  formCategoriesLabel,
  formatDateTime,
} from "@/modules/registry/labels";
import { load } from "../_registry/load";
import { ActionForm, Disclosure } from "../_registry/forms";
import { Check, TextField } from "../_registry/profile-fields";
import { Badge, Empty, Field, FieldGrid, PageHeader, Section, Table, inputClass } from "../_registry/ui";
import { buttonClass } from "../_registry/buttons";
import { FILE_FIELD_CATEGORIES } from "@/modules/registry/document-rules";
import { isConvertible } from "@/modules/registry/field-conversion";
import {
  addMissingCoreFieldsAction,
  addOptionAction,
  createFieldAction,
  createSectionAction,
  discardDraftAction,
  setAccessRulesAction,
  setCategoriesAction,
  setConditionsAction,
  setDraftNotesAction,
  startDraftAction,
  updateFieldAction,
  updateOptionAction,
  updateSectionAction,
} from "./actions";

export const dynamic = "force-dynamic";

type Screen = Awaited<ReturnType<typeof getProfileConfigScreen>>;
type Config = NonNullable<Screen["draft"]>;
type ConfigField = Config["fields"][number];

const CUSTOM_TYPES = Object.keys(FIELD_TYPE_LABELS).filter((t) => t !== "RECORDS") as (keyof typeof FIELD_TYPE_LABELS)[];
const CORE_VALUE_LABELS: Record<string, Record<string, string>> = {
  "member.gender": GENDER_LABELS,
  "member.maritalStatus": MARITAL_STATUS_LABELS,
  "member.isEmployed": ANSWER_LABELS,
};
const TONE = { GENERAL: "gray", PERSONAL: "purple", RESTRICTED: "amber", HEALTH: "red" } as const;

/** The values a condition on this source can compare with. */
function sourceValues(source: ConfigField): { value: string; label: string }[] {
  const core = CORE_VALUE_LABELS[source.key];
  if (core) return Object.entries(core).map(([value, label]) => ({ value, label }));
  if (source.dataType === "ANSWER") return Object.entries(ANSWER_LABELS).map(([value, label]) => ({ value, label }));
  return source.options.map((o) => ({ value: o.key, label: o.labelAr }));
}

/**
 * The form builder (increment 4d, 03-form-builder.md): the configuration in
 * force, and its draft with every editor. Changes are made to the draft only;
 * the "review and publish" page validates it and shows its impact on the
 * members before anyone publishes it.
 */
export default async function ProfileConfigPage() {
  const actor = await requireActor();
  const screen = await load(() => getProfileConfigScreen(actor));
  const { published, draft, versions, roles, can } = screen;
  const config: Config = draft ?? published;
  const editing = !!draft && can.edit;
  const sectionOrder = (key: string) => config.sections.find((s) => s.key === key)?.order ?? 0;
  // 13d: a field the troop added may change its type (a new field replaces it), and a published replacement receives its values.
  const labelOf = (key: string) => config.fields.find((x) => x.key === key)?.labelAr ?? published.fields.find((x) => x.key === key)?.labelAr ?? key;
  const replacedBy = (key: string) => config.fields.find((x) => x.convertedFromKey === key);
  const convertible = (f: ConfigField) => f.source === "CUSTOM" && isConvertible(f.dataType) && f.sectionKey !== "health" && f.sensitivity !== "HEALTH";
  const receiving = new Set(published.fields.filter((x) => x.convertedFromKey).map((x) => x.id));
  // The oldest version listed has nothing before it, unless the history is cut (50 shown).
  const firstVersion = versions.length >= 50 ? 0 : Math.min(...versions.map((v) => v.number));

  return (
    <div>
      <PageHeader
        title="استمارة الملف"
        subtitle="ما يُطلب في ملفّ العضو: الحقول المطلوبة، والحقول والأقسام التي يضيفها الفوج، وشروط ظهورها ومن يطّلع عليها. يُعدَّل كلّ ذلك في مسودّة تُراجَع ثم تُنشر؛ القيم المحفوظة لا تتغيّر بتعديل الاستمارة."
      >
        <Link href="/admin/profile-config/preview" className={buttonClass("secondary")}>
          معاينة الاستمارة المنشورة
        </Link>
      </PageHeader>

      <Section
        title={`النسخة المنشورة رقم ${published.number}`}
        description={
          versions.find((v) => v.number === published.number)?.publishedAt
            ? `نُشرت ${formatDateTime(versions.find((v) => v.number === published.number)!.publishedAt)}${versions.find((v) => v.number === published.number)?.publishedBy ? `، ${versions.find((v) => v.number === published.number)!.publishedBy}` : ""}.`
            : undefined
        }
      >
        {!draft && can.edit && (
          <ActionForm action={startDraftAction} submitLabel="بدء مسودّة جديدة" success="أُنشئت المسودّة: عدّل فيها ثم راجعها وانشرها." className="" />
        )}
        {!draft && !can.edit && <Empty>لا توجد مسودّة قيد التعديل.</Empty>}
        {draft && (
          <div className="space-y-4">
            <p className="text-sm text-brand-ink/75">
              <Badge tone="amber">مسودّة رقم {draft.number}</Badge> التعديلات أدناه على المسودّة، ولا تسري قبل نشرها.
            </p>
            <div className="flex flex-wrap items-start gap-3">
              <Link href="/admin/profile-config/preview?which=draft" className={buttonClass("secondary")}>
                معاينة المسودّة
              </Link>
              <Link href="/admin/profile-config/publish" className={buttonClass("primary")}>
                مراجعة المسودّة ونشرها
              </Link>
              {can.edit && (
                <Disclosure label="إلغاء المسودّة" variant="danger">
                  <ActionForm
                    action={discardDraftAction}
                    submitLabel="إلغاء المسودّة"
                    variant="danger"
                    success="أُلغيت المسودّة."
                    confirm="تُحذف المسودّة وكلّ تعديلاتها، وتبقى الاستمارة المنشورة كما هي. متابعة؟"
                  />
                </Disclosure>
              )}
            </div>
            {screen.missingCore.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                <p>
                  أُضيفت إلى الاستمارة الرسمية حقول أساسية بعد إنشاء هذه المسودّة ({screen.missingCore.map((l) => `«${l}»`).join("، ")}): لا تُنشر المسودّة
                  قبل إضافتها.
                </p>
                {can.edit && (
                  <ActionForm
                    action={addMissingCoreFieldsAction}
                    submitLabel="إضافتها إلى المسودّة"
                    success="أُضيفت الحقول الأساسية إلى المسودّة."
                    className="mt-2"
                  />
                )}
              </div>
            )}
            {can.edit && (
              <ActionForm action={setDraftNotesAction} submitLabel="حفظ الملاحظة" success="حُفظت الملاحظة." reset={false}>
                <TextField name="notes" label="ملاحظة على هذه النسخة (تظهر في السجلّ)" value={screen.draftNotes} max={500} />
              </ActionForm>
            )}
          </div>
        )}
      </Section>

      {config.sections.map((section) => {
        const fields = config.fields.filter((f) => f.sectionKey === section.key);
        return (
          <Section
            key={section.key}
            title={section.labelAr}
            description={`${section.isCore ? "قسم من الاستمارة الرسمية" : "قسم أضافه الفوج"} · ${section.key}${section.descriptionAr ? ` · ${section.descriptionAr}` : ""}`}
            actions={
              section.isEnabled && section.categories.length === 0 ? null : (
                <div className="flex flex-wrap gap-1.5">
                  {section.categories.length > 0 && <Badge tone="amber">يُطلب من: {formCategoriesLabel(section.categories, screen.stages)}</Badge>}
                  {!section.isEnabled && <Badge tone="gray">معطّل</Badge>}
                </div>
              )
            }
          >
            {editing && (
              <div className="mb-4">
                <Disclosure label="تعديل القسم">
                  <ActionForm action={updateSectionAction.bind(null, section.id, section.isCore)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                    {section.isCore && (
                      <p className="text-xs leading-5 text-brand-ink/60">
                        قسم من الاستمارة الرسمية: يُغيَّر اسمه ووصفه، وترتيبه بين أقسام صفحته (الملف الشخصي أو الملف الكشفي)، ولا يُعطَّل.
                      </p>
                    )}
                    <FieldGrid>
                      <TextField name="labelAr" label="الاسم بالعربية" value={section.labelAr} required />
                      <TextField name="labelEn" label="الاسم بالإنكليزية" value={section.labelEn} ltr />
                      <TextField name="descriptionAr" label="الوصف" value={section.descriptionAr} max={500} />
                      <TextField name="order" label="الترتيب" type="number" value={String(section.order)} max={6} ltr />
                    </FieldGrid>
                    {!section.isCore && <Check name="isEnabled" label="القسم مفعّل" checked={section.isEnabled} />}
                  </ActionForm>
                </Disclosure>
                {(!section.isCore || screen.limitable.includes(section.key)) && (
                  <div className="mt-2">
                    <Disclosure label="من يُطلب منه">
                      <CategoriesEditor target="section" id={section.id} categories={section.categories} stages={screen.stages} />
                    </Disclosure>
                  </div>
                )}
              </div>
            )}
            {fields.length === 0 ? (
              <Empty>لا حقول في هذا القسم.</Empty>
            ) : (
              <ul className="space-y-2">
                {fields.map((f) => (
                  <li
                    key={f.key}
                    id={`field-${f.id}`}
                    className={`scroll-mt-24 rounded-xl border p-3 ${f.isEnabled ? "border-brand-purple/10" : "border-gray-200 bg-gray-50"}`}
                  >
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-semibold text-brand-ink">{f.labelAr}</span>
                      <span className="text-xs text-brand-ink/50" dir="ltr">
                        {f.key}
                      </span>
                      <Badge tone="gray">{FIELD_TYPE_LABELS[f.dataType]}</Badge>
                      {f.documentCategory && <Badge tone="gray">{DOCUMENT_CATEGORY_LABELS[f.documentCategory]}</Badge>}
                      <Badge tone={TONE[f.sensitivity]}>{SENSITIVITY_LABELS[f.sensitivity]}</Badge>
                      {f.isRequired && f.isEnabled && <Badge tone="green">مطلوب</Badge>}
                      {f.allowUnknown && <Badge tone="gray">يقبل «غير معروف»</Badge>}
                      {f.allowNotApplicable && <Badge tone="gray">يقبل «لا ينطبق»</Badge>}
                      {!f.isEnabled && <Badge tone="gray">{f.source === "CORE" ? "لا يُطلب" : "معطّل"}</Badge>}
                      {f.source === "CORE" && <Badge tone="purple">أساسي</Badge>}
                      {f.conditions.length > 0 && <Badge tone="amber">بشرط</Badge>}
                      {f.defaultValue !== null && <Badge tone="gray">قيمة افتراضية</Badge>}
                      {f.accessRules.length > 0 && <Badge tone="amber">وصول محدود</Badge>}
                      {f.categories.length > 0 && <Badge tone="amber">يُطلب من: {formCategoriesLabel(f.categories, screen.stages)}</Badge>}
                      {f.convertedFromKey && <Badge tone="purple">بدل «{labelOf(f.convertedFromKey)}»</Badge>}
                      {replacedBy(f.key) && <Badge tone="gray">حلّ محلّه «{replacedBy(f.key)!.labelAr}»</Badge>}
                    </div>
                    {can.edit && receiving.has(f.id) && (
                      <p className="mt-1 text-xs">
                        <Link href={`/admin/profile-config/converted/${f.id}`} className="text-brand-purple underline">
                          نقل القيم من «{labelOf(f.convertedFromKey!)}»
                        </Link>
                      </p>
                    )}
                    {f.conditions.length > 0 && (
                      <p className="mt-1 text-xs text-brand-ink/60">
                        يظهر عندما:{" "}
                        {f.conditions
                          .map((c) => {
                            const source = config.fields.find((x) => x.key === c.dependsOnKey);
                            const values = c.values.map((v) => (source ? (sourceValues(source).find((x) => x.value === v)?.label ?? v) : v)).join(" أو ");
                            return `«${source?.labelAr ?? c.dependsOnKey}» ${OPERATOR_LABELS[c.operator]}${values ? ` ${values}` : ""}`;
                          })
                          .join("، و")}
                      </p>
                    )}
                    {editing && (
                      <div className="mt-2 flex flex-wrap items-start gap-2">
                        <Disclosure label="تعديل">
                          <FieldForm field={f} canSensitive={can.sensitive} hideable={screen.hideable.includes(f.key)} />
                        </Disclosure>
                        {f.source === "CUSTOM" && (f.dataType === "SINGLE_SELECT" || f.dataType === "MULTI_SELECT") && (
                          <Disclosure label={`الخيارات (${f.options.length})`}>
                            <OptionsEditor field={f} />
                          </Disclosure>
                        )}
                        {f.source === "CUSTOM" && (
                          <Disclosure label="شروط الظهور">
                            <ConditionsEditor
                              field={f}
                              sources={config.fields.filter(
                                (x) =>
                                  x.key !== f.key &&
                                  x.isEnabled &&
                                  x.dataType !== "FILE" &&
                                  (x.source === "CUSTOM" || CORE_VALUE_LABELS[x.key]) &&
                                  sectionOrder(x.sectionKey) <= sectionOrder(f.sectionKey),
                              )}
                            />
                          </Disclosure>
                        )}
                        {f.source === "CUSTOM" && (
                          <Disclosure label="من يُطلب منه">
                            {(f.sensitivity === "RESTRICTED" || f.sensitivity === "HEALTH") && !can.sensitive ? (
                              <Empty>فئات الحقول المقيّدة والصحية يحدّدها مدير الأدوار.</Empty>
                            ) : (
                              <CategoriesEditor target="field" id={f.id} categories={f.categories} stages={screen.stages} />
                            )}
                          </Disclosure>
                        )}
                        {f.source === "CUSTOM" && (
                          <Disclosure label="من يطّلع ويعدّل">
                            <AccessEditor field={f} roles={roles} canSensitive={can.sensitive} />
                          </Disclosure>
                        )}
                        {convertible(f) && !replacedBy(f.key) && (
                          <Link href={`/admin/profile-config/convert/${f.id}`} className={buttonClass("secondary")}>
                            تغيير النوع
                          </Link>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {editing && (
              <div className="mt-4">
                <Disclosure label="إضافة حقل">
                  <ActionForm action={createFieldAction.bind(null, section.id)} submitLabel="إضافة الحقل" success="أُضيف الحقل إلى المسودّة.">
                    <FieldGrid>
                      <TextField name="labelAr" label="اسم الحقل بالعربية" required />
                      <Field label="نوع الحقل" hint="لا يتغيّر نوع الحقل في مكانه: «تغيير النوع» يُنشئ حقلًا جديدًا يحلّ محلّه وتُنقل إليه قيمه.">
                        <select name="dataType" required defaultValue="TEXT" className={inputClass}>
                          {CUSTOM_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {FIELD_TYPE_LABELS[t]}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="نوع الوثائق (لحقل الملف فقط)" hint="لا يتغيّر بعد إنشاء الحقل. تُرفع وثائقه من صفحة الوثائق، ويتحقّق منها شخص آخر.">
                        <select name="documentCategory" defaultValue="" className={inputClass}>
                          <option value="">—</option>
                          {FILE_FIELD_CATEGORIES.filter((c) => c !== "MEDICAL" || section.key === "health").map((c) => (
                            <option key={c} value={c}>
                              {DOCUMENT_CATEGORY_LABELS[c]}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <TextField name="labelEn" label="الاسم بالإنكليزية (اختياري)" ltr />
                      <TextField name="keyName" label="معرّف ثابت (اختياري)" ltr hint="أحرف إنكليزية صغيرة وأرقام و _ ، مثل tshirt_size. يُستعمل في الاستيراد ولا يتغيّر." />
                      <TextField name="helpAr" label="شرح (اختياري)" max={500} />
                      {section.key !== "health" && (
                        <Field label="الحساسية" hint="لا تقلّ عن حساسية القسم. المقيّدة والصحية لمدير الأدوار.">
                          <select name="sensitivity" defaultValue="" className={inputClass}>
                            <option value="">حساسية القسم</option>
                            {(Object.keys(SENSITIVITY_LABELS) as (keyof typeof SENSITIVITY_LABELS)[])
                              .filter((s) => s !== "HEALTH")
                              .map((s) => (
                                <option key={s} value={s} disabled={(s === "RESTRICTED" && !can.sensitive)}>
                                  {SENSITIVITY_LABELS[s]}
                                </option>
                              ))}
                          </select>
                        </Field>
                      )}
                    </FieldGrid>
                    <Check name="isRequired" label="حقل مطلوب" />
                  </ActionForm>
                </Disclosure>
              </div>
            )}
          </Section>
        );
      })}

      {editing && (
        <Section title="قسم جديد" description="قسم يضيفه الفوج لحقوله الخاصة؛ يظهر في صفحة «معلومات إضافية» لكلّ عضو، ويُتحقّق منه كبقية الأقسام.">
          <Disclosure label="إضافة قسم">
            <ActionForm action={createSectionAction} submitLabel="إضافة القسم" success="أُضيف القسم إلى المسودّة.">
              <FieldGrid>
                <TextField name="labelAr" label="اسم القسم بالعربية" required />
                <TextField name="labelEn" label="الاسم بالإنكليزية (اختياري)" ltr />
                <TextField name="descriptionAr" label="الوصف (اختياري)" max={500} />
              </FieldGrid>
            </ActionForm>
          </Disclosure>
        </Section>
      )}

      <Section title="سجلّ النسخ">
        <Table head={["النسخة", "الحالة", "أُنشئت", "نُشرت", "ملاحظة", ""]}>
          {versions.map((v) => (
            <tr key={v.number}>
              <td className="px-2 py-2">{v.number}</td>
              <td className="px-2 py-2">
                <Badge tone={v.status === "PUBLISHED" ? "green" : v.status === "DRAFT" ? "amber" : "gray"}>{SCHEMA_STATUS_LABELS[v.status]}</Badge>
              </td>
              <td className="px-2 py-2 text-xs">
                {formatDateTime(v.createdAt)}
                {v.createdBy ? `، ${v.createdBy}` : ""}
              </td>
              <td className="px-2 py-2 text-xs">
                {v.publishedAt ? formatDateTime(v.publishedAt) : "—"}
                {v.publishedBy ? `، ${v.publishedBy}` : ""}
              </td>
              <td className="px-2 py-2 text-xs">{v.notes}</td>
              <td className="px-2 py-2 text-xs">
                {v.number > firstVersion && (
                  <Link href={`/admin/profile-config/versions/${v.number}`} className="whitespace-nowrap text-brand-purple underline">
                    ما الذي تغيّر
                  </Link>
                )}
              </td>
            </tr>
          ))}
        </Table>
      </Section>
    </div>
  );
}

function FieldForm({ field: f, canSensitive, hideable }: { field: ConfigField; canSensitive: boolean; hideable: boolean }) {
  const core = f.source === "CORE";
  return (
    <ActionForm action={updateFieldAction.bind(null, f.id, core, hideable)} submitLabel="حفظ" success="تمّ الحفظ في المسودّة." reset={false}>
      {core && (
        <p className="text-xs leading-5 text-brand-ink/60">
          حقل أساسي: يُغيَّر اسمه وشرحه وترتيبه في قسمه وإلزامه، ويظهر باسمه الجديد حيث يُذكر في النظام.{" "}
          {hideable
            ? "لا يقرؤه جزء آخر من النظام، فيمكن ألّا يُطلب: تبقى قيمه المحفوظة ظاهرة للاطّلاع فقط."
            : "تقرؤه أجزاء أخرى من النظام، فيبقى مطلوبًا في الاستمارة."}
        </p>
      )}
      <FieldGrid>
        <TextField name="labelAr" label="الاسم بالعربية" value={f.labelAr} required />
        <TextField name="labelEn" label="الاسم بالإنكليزية" value={f.labelEn} ltr />
        <TextField name="helpAr" label="الشرح" value={f.helpAr} max={500} />
        <TextField name="order" label="الترتيب" type="number" value={String(f.order)} max={6} ltr />
        {!core && (f.dataType === "INTEGER" || f.dataType === "DECIMAL") && (
          <>
            <TextField name="minNumber" label="أصغر قيمة" value={f.minNumber} ltr max={20} />
            <TextField name="maxNumber" label="أكبر قيمة" value={f.maxNumber} ltr max={20} />
          </>
        )}
        {!core && (f.dataType === "TEXT" || f.dataType === "LONG_TEXT") && (
          <>
            <TextField name="minLength" label="أقلّ عدد من الأحرف" type="number" value={f.minLength === null ? "" : String(f.minLength)} ltr max={4} />
            <TextField name="maxLength" label="أكثر عدد من الأحرف" type="number" value={f.maxLength === null ? "" : String(f.maxLength)} ltr max={4} />
          </>
        )}
        {!core && f.dataType === "SINGLE_SELECT" && (
          <Field label="طريقة العرض">
            <select name="displayAs" defaultValue={f.displayAs ?? "select"} className={inputClass}>
              <option value="select">قائمة</option>
              <option value="radio">أزرار اختيار</option>
            </select>
          </Field>
        )}
        {!core && f.sectionKey !== "health" && (
          <Field label="الحساسية" hint="لا تقلّ عن الحدّ الأدنى للحقل. المقيّدة لمدير الأدوار.">
            <select name="sensitivity" defaultValue={f.sensitivity} className={inputClass}>
              {(["GENERAL", "PERSONAL", "RESTRICTED"] as const).slice((["GENERAL", "PERSONAL", "RESTRICTED"] as const).indexOf(f.floor as "GENERAL")).map((s) => (
                <option key={s} value={s} disabled={(s === "RESTRICTED" || f.sensitivity === "RESTRICTED") && !canSensitive && s !== f.sensitivity}>
                  {SENSITIVITY_LABELS[s]}
                </option>
              ))}
            </select>
          </Field>
        )}
      </FieldGrid>
      {!core && f.dataType !== "FILE" && <DefaultInput field={f} />}
      {f.dataType === "FILE" && (
        <p className="text-xs leading-5 text-brand-ink/60">
          حقل ملف: يكتمل بوثيقة حالية (لم تُرفض قبل أن يتوقّف التحقّق من الوثائق). لا يقبل «غير معروف» أو «لا ينطبق»: اجعله اختياريًا أو بشرط إن لم
          يكن مطلوبًا من الجميع.
        </p>
      )}
      <div className="flex flex-wrap gap-4">
        <Check name="isRequired" label={f.lockedRequired ? "مطلوب دائمًا" : "حقل مطلوب"} checked={f.isRequired} />
        {f.dataType !== "FILE" && <Check name="allowUnknown" label="يقبل «غير معروف»" checked={f.allowUnknown} />}
        {f.dataType !== "FILE" && (
          <Check name="allowNotApplicable" label={f.dataType === "RECORDS" ? "يقبل «لا يوجد»" : "يقبل «لا ينطبق»"} checked={f.allowNotApplicable} />
        )}
        {!core && <Check name="isEnabled" label="الحقل مفعّل" checked={f.isEnabled} />}
        {core && hideable && (
          <Check
            name="isEnabled"
            label={f.key === "member.isEmployed" || f.key === "employment.currentJob" ? "يُطلب في الاستمارة (مع «هل يعمل حاليًا؟» والعمل الحالي معًا)" : "يُطلب في الاستمارة"}
            checked={f.isEnabled}
          />
        )}
        {!core && <Check name="isExportable" label="يُصدَّر" checked={f.isExportable} />}
      </div>
    </ActionForm>
  );
}

/**
 * A custom field's default value (13b), in the field's own input: a member's
 * form starts with it when the member has no value nor explicit answer; it is
 * stored only when that form is saved. Empty: no default.
 */
function DefaultInput({ field: f }: { field: ConfigField }) {
  const value = f.defaultValue ?? "";
  const keys = value ? value.split(",") : [];
  const active = f.options.filter((o) => o.isActive);
  const hint = "تبدأ بها استمارة العضو الذي لا قيمة له في الحقل، ولا تُحفظ في ملفّه إلّا بحفظ الاستمارة. اتركها فارغة إن لم تكن.";
  const input = (() => {
    switch (f.dataType) {
      case "LONG_TEXT":
        return <textarea name="defaultValue" defaultValue={value} maxLength={2000} rows={2} className={inputClass} />;
      case "INTEGER":
      case "DECIMAL":
        return <input name="defaultValue" defaultValue={value} maxLength={20} dir="ltr" inputMode="decimal" className={inputClass} />;
      case "DATE":
        return <input name="defaultValue" type="date" defaultValue={value} className={inputClass} />;
      case "DATETIME":
        return <input name="defaultValue" type="datetime-local" defaultValue={value} className={inputClass} />;
      case "ANSWER":
        return (
          <select name="defaultValue" defaultValue={value} className={inputClass}>
            <option value="">— بلا قيمة افتراضية —</option>
            <option value="YES">{ANSWER_LABELS.YES}</option>
            <option value="NO">{ANSWER_LABELS.NO}</option>
          </select>
        );
      case "SINGLE_SELECT":
        return (
          <select name="defaultValue" defaultValue={value} className={inputClass}>
            <option value="">— بلا قيمة افتراضية —</option>
            {active.map((o) => (
              <option key={o.key} value={o.key}>
                {o.labelAr}
              </option>
            ))}
          </select>
        );
      case "MULTI_SELECT":
        return active.length ? (
          <div className="flex flex-wrap gap-4">
            {active.map((o) => (
              <label key={o.key} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="defaultValue" value={o.key} defaultChecked={keys.includes(o.key)} className="h-4 w-4 accent-brand-purple" />
                {o.labelAr}
              </label>
            ))}
          </div>
        ) : (
          <p className="text-xs text-brand-ink/55">أضف خيارات أوّلًا.</p>
        );
      default:
        return (
          <input
            name="defaultValue"
            defaultValue={value}
            maxLength={f.dataType === "URL" ? 500 : f.dataType === "EMAIL" ? 254 : f.dataType === "PHONE" ? 30 : 200}
            dir={f.dataType === "TEXT" ? undefined : "ltr"}
            className={inputClass}
          />
        );
    }
  })();
  return (
    <Field label="القيمة الافتراضية" hint={hint}>
      <input type="hidden" name="defaultValuePresent" value="1" />
      {input}
    </Field>
  );
}

function OptionsEditor({ field: f }: { field: ConfigField }) {
  return (
    <div className="space-y-3">
      {f.options.length === 0 && <Empty>لا خيارات بعد.</Empty>}
      {f.options.map((o) => (
        <ActionForm key={o.key} action={updateOptionAction.bind(null, o.id)} submitLabel="حفظ" success="تمّ الحفظ." reset={false} className="grid grid-cols-1 gap-2 rounded-xl border border-brand-purple/10 p-3">
          <p className="text-xs text-brand-ink/50" dir="ltr">
            {o.key}
          </p>
          <FieldGrid>
            <TextField name="labelAr" label="الاسم بالعربية" value={o.labelAr} required />
            <TextField name="labelEn" label="الاسم بالإنكليزية" value={o.labelEn} ltr />
            <TextField name="order" label="الترتيب" type="number" value={String(o.order)} max={6} ltr />
          </FieldGrid>
          <Check name="isActive" label="الخيار فعّال (المعطّل يبقى للإجابات المحفوظة)" checked={o.isActive} />
        </ActionForm>
      ))}
      <ActionForm action={addOptionAction.bind(null, f.id)} submitLabel="إضافة خيار" success="أُضيف الخيار.">
        <FieldGrid>
          <TextField name="labelAr" label="خيار جديد" required />
          <TextField name="keyName" label="معرّف ثابت (اختياري)" ltr />
        </FieldGrid>
      </ActionForm>
    </div>
  );
}

function ConditionsEditor({ field: f, sources }: { field: ConfigField; sources: ConfigField[] }) {
  if (!sources.length) return <Empty>لا حقول يمكن الاعتماد عليها في هذا القسم أو قبله.</Empty>;
  return (
    <ActionForm action={setConditionsAction.bind(null, f.id)} submitLabel="حفظ الشروط" success="حُفظت الشروط." reset={false}>
      <p className="text-xs leading-5 text-brand-ink/60">
        يظهر الحقل عندما تتحقّق كلّ الشروط. يُعتمد على حقل في القسم نفسه أو قسم سابق، لا يكون أكثر حساسية من هذا الحقل. اترك الصفّ فارغًا لحذف الشرط.
      </p>
      {[0, 1, 2].map((i) => {
        const current = f.conditions[i];
        return (
          <div key={i} className="grid gap-2 sm:grid-cols-3">
            <select name={`source${i}`} defaultValue={current?.dependsOnKey ?? ""} className={inputClass} aria-label="الحقل">
              <option value="">— بلا شرط —</option>
              {sources.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.labelAr}
                </option>
              ))}
            </select>
            <select name={`operator${i}`} defaultValue={current?.operator ?? "EQUALS"} className={inputClass} aria-label="الشرط">
              {(Object.keys(OPERATOR_LABELS) as (keyof typeof OPERATOR_LABELS)[]).map((op) => (
                <option key={op} value={op}>
                  {OPERATOR_LABELS[op]}
                </option>
              ))}
            </select>
            <select name={`values${i}`} multiple defaultValue={(current?.values ?? []).map((v) => `${current!.dependsOnKey}|${v}`)} className={inputClass} aria-label="القيم">
              {sources
                .filter((s) => sourceValues(s).length)
                .map((s) => (
                  <optgroup key={s.key} label={s.labelAr}>
                    {sourceValues(s).map((v) => (
                      <option key={v.value} value={`${s.key}|${v.value}`}>
                        {v.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
            </select>
          </div>
        );
      })}
    </ActionForm>
  );
}

/**
 * The member categories a section or custom field is asked of (13c, 13 §3):
 * the leaders and the stages, combined with "or". Outside them it isn't
 * asked, and what a member already saved stays, read only.
 */
function CategoriesEditor({
  target,
  id,
  categories,
  stages,
}: {
  target: "section" | "field";
  id: string;
  categories: ConfigField["categories"];
  stages: Screen["stages"];
}) {
  const stageChosen = (stageId: string) => categories.some((c) => c.kind === "STAGE" && c.stageId === stageId);
  const retired = stages.filter((s) => !s.isActive && stageChosen(s.id));
  return (
    <ActionForm action={setCategoriesAction.bind(null, target, id)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
      <p className="text-xs leading-5 text-brand-ink/60">
        بلا اختيار: {target === "section" ? "يُطلب القسم" : "يُطلب الحقل"} من كلّ الأعضاء. عند الاختيار: يُطلب ممّن ينتمي إلى إحدى الفئات المختارة فقط: أعضاء وحدات
        المرحلة (بحسب وحدتهم الحالية)، أو القادة (من يشغل اليوم موقعًا قياديًا في الفوج أو في وحدة، غير العريف الأول). عند غيرهم لا يُطلب، ولا يُحسب إن كان مطلوبًا،
        وتبقى قيمه المحفوظة للاطّلاع.
      </p>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        <Check name="leaders" label="القادة" checked={categories.some((c) => c.kind === "LEADERS")} />
        {stages
          .filter((s) => s.isActive)
          .map((s) => (
            <Check key={s.id} name="stageId" value={s.id} label={s.labelAr} checked={stageChosen(s.id)} />
          ))}
      </div>
      {retired.length > 0 && (
        <p className="text-xs leading-5 text-amber-800">
          مرحلة غير فعّالة مختارة: {retired.map((s) => s.labelAr).join("، ")}. يزيلها الحفظ، ولا تُختار من جديد.
        </p>
      )}
    </ActionForm>
  );
}

function AccessEditor({ field: f, roles, canSensitive }: { field: ConfigField; roles: Screen["roles"]; canSensitive: boolean }) {
  if ((f.sensitivity === "RESTRICTED" || f.sensitivity === "HEALTH") && !canSensitive) {
    return <Empty>قيود الوصول إلى الحقول المقيّدة والصحية يعدّلها مدير الأدوار.</Empty>;
  }
  const has = (roleId: string, access: "VIEW" | "EDIT") => f.accessRules.some((r) => r.roleId === roleId && r.access === access);
  return (
    <ActionForm action={setAccessRulesAction.bind(null, f.id)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
      <p className="text-xs leading-5 text-brand-ink/60">
        بلا اختيار: يطّلع على الحقل ويعدّله كلّ من تسمح له أدواره بهذه الحساسية. عند الاختيار: يقتصر ذلك على الأدوار المختارة، ولا يتّسع أبدًا.
      </p>
      <Table head={["الدور", "يطّلع", "يعدّل"]}>
        {roles.map((r) => (
          <tr key={r.id}>
            <td className="px-2 py-1.5 text-sm">{r.nameAr}</td>
            <td className="px-2 py-1.5">
              <input type="checkbox" name="rule" value={`${r.id}|VIEW`} defaultChecked={has(r.id, "VIEW")} className="h-4 w-4 accent-brand-purple" aria-label={`${r.nameAr}: يطّلع`} />
            </td>
            <td className="px-2 py-1.5">
              <input type="checkbox" name="rule" value={`${r.id}|EDIT`} defaultChecked={has(r.id, "EDIT")} className="h-4 w-4 accent-brand-purple" aria-label={`${r.nameAr}: يعدّل`} />
            </td>
          </tr>
        ))}
      </Table>
    </ActionForm>
  );
}
