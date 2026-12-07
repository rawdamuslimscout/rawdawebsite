import { requireActor } from "@/lib/session";
import { getMemberProfileScreen } from "@/modules/registry";
import {
  ANSWER_LABELS,
  GRADUATION_STATUS_LABELS,
  MARITAL_STATUS_LABELS,
  PHONE_SOURCE_LABELS,
  WEEKDAY_LABELS,
  formatDay,
} from "@/modules/registry/labels";
import { load } from "../../../_registry/load";
import { ActionForm, Disclosure } from "../../../_registry/forms";
import { addressFacts, contactFacts, educationFacts, employmentFacts, personalFacts, RemovedNote } from "../../../_registry/profile-facts";
import { Badge, Empty, Facts, Field, FieldGrid, MemberTabs, PageHeader, Section, inputClass } from "../../../_registry/ui";
import {
  addAddressAction,
  addContactAction,
  addEducationAction,
  addEmploymentAction,
  removeEntryAction,
  updateAddressAction,
  updateContactAction,
  updateEducationAction,
  updateEmploymentAction,
  updatePersonalAction,
  updateRestrictedAction,
} from "./actions";

export const dynamic = "force-dynamic";

type Option = { id: string; labelAr: string; isActive: boolean; isOther?: boolean };

function OptionSelect({ name, options, value }: { name: string; options: Option[]; value: string | null }) {
  return (
    <select name={name} defaultValue={value ?? ""} className={inputClass}>
      <option value="">غير محدّد</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.labelAr}
          {o.isActive ? "" : " (لم يعد معتمدًا)"}
        </option>
      ))}
    </select>
  );
}

function EnumSelect<K extends string>({ name, labels, value, empty = "غير محدّد" }: { name: string; labels: Record<K, string>; value: K | null; empty?: string | null }) {
  return (
    <select name={name} defaultValue={value ?? ""} className={inputClass}>
      {empty !== null && <option value="">{empty}</option>}
      {(Object.keys(labels) as K[]).map((k) => (
        <option key={k} value={k}>
          {labels[k]}
        </option>
      ))}
    </select>
  );
}

function TextField({ name, label, value, max = 150, required = false, ltr = false, type = "text", hint }: {
  name: string;
  label: string;
  value?: string | null;
  max?: number;
  required?: boolean;
  ltr?: boolean;
  type?: string;
  hint?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      <input name={name} type={type} maxLength={max} required={required} defaultValue={value ?? ""} dir={ltr ? "ltr" : undefined} className={inputClass} />
    </Field>
  );
}

const PhoneField = (p: { name: string; label: string; value?: string | null; required?: boolean }) => (
  <TextField {...p} type="tel" max={30} ltr hint="كما يُكتب، مع الصفر في أوّله." />
);

function DateInput({ name, label, value }: { name: string; label: string; value?: Date | null }) {
  return (
    <Field label={label}>
      <input name={name} type="date" defaultValue={formatDay(value)} className={inputClass} />
    </Field>
  );
}

function Check({ name, label, checked }: { name: string; label: string; checked?: boolean }) {
  return (
    <label className="flex items-center gap-2 text-sm font-semibold text-brand-ink/80">
      <input type="checkbox" name={name} defaultChecked={checked} className="h-4 w-4 accent-brand-purple" />
      {label}
    </label>
  );
}

function NotesInput({ value }: { value?: string }) {
  return <TextField name="notes" label="ملاحظات (اختيارية)" value={value} max={500} />;
}

/** One entry of a multi-row section, with its change and remove forms. */
function Entry({
  title,
  badge,
  facts,
  removed,
  edit,
  remove,
}: {
  title: string;
  badge?: React.ReactNode;
  facts: { label: string; value: React.ReactNode }[];
  removed: { at: Date; by: string | null; reason: string } | null;
  edit?: React.ReactNode;
  remove?: React.ReactNode;
}) {
  return (
    <li className={`rounded-xl border p-4 ${removed ? "border-red-100 bg-red-50/30 opacity-80" : "border-brand-purple/10"}`}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className={`font-semibold text-brand-ink ${removed ? "line-through" : ""}`}>{title}</h3>
        {badge}
      </div>
      <Facts items={facts} />
      {removed && <RemovedNote removed={removed} />}
      {!removed && (edit || remove) && (
        <div className="mt-4 flex flex-wrap items-start gap-3">
          {edit && <Disclosure label="تعديل">{edit}</Disclosure>}
          {remove && (
            <Disclosure label="حذف بند خاطئ" variant="danger">
              {remove}
            </Disclosure>
          )}
        </div>
      )}
    </li>
  );
}

function RemoveForm({ kind, id, memberId }: { kind: "address" | "education" | "employment" | "emergencyContact"; id: string; memberId: string }) {
  return (
    <ActionForm
      action={removeEntryAction.bind(null, kind, id, memberId)}
      submitLabel="حذف البند"
      variant="danger"
      success="حُذف البند، ويبقى ظاهرًا لأمناء السجلّ مع السبب."
      confirm="يُحذف البند من الملف ويبقى محفوظًا مع السبب، ولا يمكن تعديله بعد ذلك. متابعة؟"
    >
      <Field label="السبب" hint="مثلًا: أُدخل لعضو آخر، أو مكرّر.">
        <input name="reason" required maxLength={300} className={inputClass} />
      </Field>
    </ActionForm>
  );
}

/**
 * A member's profile (sections 1–4 of the official form and the emergency
 * contacts). Each section appears only to readers whose roles cover its
 * class of data; the forms only to those who may change it. Health data is
 * on its own page.
 */
export default async function MemberProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  const { member, personal, restricted, options, can } = await load(() => getMemberProfileScreen(actor, id));
  const m = member.id;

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
      <MemberTabs memberId={m} current="profile" show={{ profile: true, health: can.viewHealth }} />

      {!personal && !restricted && <Empty>بيانات الملف الشخصي لا تظهر لأدوارك.</Empty>}

      {personal && (
        <Section title="المعلومات الشخصية" description="تاريخ الميلاد يُعدَّل من صفحة السجلّ. رقم الهاتف يُحفظ كما كُتب.">
          <Facts items={personalFacts(personal.details, personal.family)} />
          {can.editPersonal && (
            <div className="mt-4">
              <Disclosure label="تعديل المعلومات الشخصية">
                <ActionForm action={updatePersonalAction.bind(null, m)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                  <FieldGrid>
                    <TextField name="placeOfBirth" label="مكان الولادة" value={personal.details.placeOfBirth} max={100} />
                    <Field label="الوضع العائلي">
                      <EnumSelect name="maritalStatus" labels={MARITAL_STATUS_LABELS} value={personal.details.maritalStatus} />
                    </Field>
                    <PhoneField name="personalPhone" label="رقم الهاتف الشخصي" value={personal.details.personalPhone} />
                    <Field label="صاحب الرقم">
                      <EnumSelect name="personalPhoneSource" labels={PHONE_SOURCE_LABELS} value={personal.details.personalPhoneSource} />
                    </Field>
                    <TextField name="email" label="البريد الإلكتروني" type="email" value={personal.details.email} max={254} ltr />
                    <Field label="هل يعمل حاليًا؟">
                      <EnumSelect name="isEmployed" labels={ANSWER_LABELS} value={personal.details.isEmployed} empty={null} />
                    </Field>
                    <TextField name="motherMaidenName" label="اسم الأم الثلاثي قبل الزواج" value={personal.family.motherMaidenName} />
                    <PhoneField name="fatherPhone" label="رقم هاتف الأب" value={personal.family.fatherPhone} />
                    <PhoneField name="motherPhone" label="رقم هاتف الأم" value={personal.family.motherPhone} />
                  </FieldGrid>
                </ActionForm>
              </Disclosure>
            </div>
          )}
        </Section>
      )}

      {restricted && (
        <Section title="الجنسية والسجلّ" description="بيانات مقيّدة: تظهر للأدوار المخوّلة فقط. رقم السجلّ لا يُعتبر فريدًا.">
          <Facts
            items={[
              {
                label: "الجنسية",
                value: restricted.nationality
                  ? restricted.nationality.isOther && restricted.nationalityOther
                    ? restricted.nationalityOther
                    : restricted.nationality.labelAr
                  : null,
              },
              { label: "رقم السجل", value: restricted.civilRegistryNumber && <span dir="ltr">{restricted.civilRegistryNumber}</span> },
              { label: "محل السجل", value: restricted.civilRegistryPlace },
            ]}
          />
          {can.editRestricted && (
            <div className="mt-4">
              <Disclosure label="تعديل">
                <ActionForm action={updateRestrictedAction.bind(null, m)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                  <FieldGrid>
                    <Field label="الجنسية">
                      <OptionSelect name="nationalityId" options={options.nationalities} value={restricted.nationalityId} />
                    </Field>
                    <TextField name="nationalityOther" label="اسم الجنسية (عند اختيار «أخرى»)" value={restricted.nationalityOther} max={100} />
                    <TextField name="civilRegistryNumber" label="رقم السجل" value={restricted.civilRegistryNumber} max={50} ltr />
                    <TextField name="civilRegistryPlace" label="محل السجل" value={restricted.civilRegistryPlace} max={100} />
                  </FieldGrid>
                </ActionForm>
              </Disclosure>
            </div>
          )}
        </Section>
      )}

      {personal && (
        <>
          <Section title="الوضع العلمي والأكاديمي" description="بند لكلّ مؤسسة وفترة؛ تُضاف البنود ولا يُكتب فوق السابقة.">
            {personal.education.length === 0 ? (
              <Empty>لا توجد بيانات.</Empty>
            ) : (
              <ul className="space-y-3">
                {personal.education.map((e) => (
                  <Entry
                    key={e.id}
                    title={e.institutionName}
                    badge={e.isCurrent ? <Badge tone="green">حالي</Badge> : null}
                    facts={educationFacts(e)}
                    removed={e.removed}
                    edit={
                      can.editPersonal && (
                        <ActionForm action={updateEducationAction.bind(null, e.id, m)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                          <EducationFields e={e} options={options} />
                        </ActionForm>
                      )
                    }
                    remove={can.removeEntries && <RemoveForm kind="education" id={e.id} memberId={m} />}
                  />
                ))}
              </ul>
            )}
            {can.editPersonal && (
              <div className="mt-4">
                <Disclosure label="إضافة مؤسسة تعليمية">
                  <ActionForm action={addEducationAction.bind(null, m)} submitLabel="إضافة" success="أُضيف البند.">
                    <EducationFields options={options} />
                  </ActionForm>
                </Disclosure>
              </div>
            )}
          </Section>

          <Section title="بيانات السكن" description="الانتقال إلى سكن جديد يُضاف كعنوان جديد، ويُغلق العنوان السابق في تاريخ بدء الجديد.">
            {personal.addresses.length === 0 ? (
              <Empty>لا يوجد عنوان.</Empty>
            ) : (
              <ul className="space-y-3">
                {personal.addresses.map((a) => (
                  <Entry
                    key={a.id}
                    title={[a.governorate?.labelAr, a.district, a.neighborhood].filter(Boolean).join("، ") || "عنوان"}
                    badge={a.isCurrent ? <Badge tone="green">العنوان الحالي</Badge> : <Badge tone="gray">سابق</Badge>}
                    facts={addressFacts(a)}
                    removed={a.removed}
                    edit={
                      can.editPersonal && (
                        <ActionForm action={updateAddressAction.bind(null, a.id, m)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                          <AddressFields a={a} governorates={options.governorates} />
                          <FieldGrid>
                            {a.isCurrent && <Check name="ended" label="لم يعد هذا العنوان الحالي" />}
                            <DateInput name="endDate" label="تاريخ الانتهاء" value={a.endDate} />
                          </FieldGrid>
                        </ActionForm>
                      )
                    }
                    remove={can.removeEntries && <RemoveForm kind="address" id={a.id} memberId={m} />}
                  />
                ))}
              </ul>
            )}
            {can.editPersonal && (
              <div className="mt-4">
                <Disclosure label="إضافة عنوان جديد">
                  <ActionForm action={addAddressAction.bind(null, m)} submitLabel="إضافة" success="أُضيف العنوان.">
                    <AddressFields governorates={options.governorates} />
                  </ActionForm>
                </Disclosure>
              </div>
            )}
          </Section>

          <Section
            title="الوضع المهني"
            description={`هل يعمل حاليًا؟ ${ANSWER_LABELS[personal.details.isEmployed]}. بند لكلّ عمل؛ يبقى العمل السابق في الملف.`}
          >
            {personal.employments.length === 0 ? (
              <Empty>لا توجد بيانات.</Empty>
            ) : (
              <ul className="space-y-3">
                {personal.employments.map((e) => (
                  <Entry
                    key={e.id}
                    title={e.employerName}
                    badge={e.isCurrent ? <Badge tone="green">حالي</Badge> : <Badge tone="gray">سابق</Badge>}
                    facts={employmentFacts(e)}
                    removed={e.removed}
                    edit={
                      can.editPersonal && (
                        <ActionForm action={updateEmploymentAction.bind(null, e.id, m)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                          <EmploymentFields e={e} jobTitles={options.jobTitles} />
                        </ActionForm>
                      )
                    }
                    remove={can.removeEntries && <RemoveForm kind="employment" id={e.id} memberId={m} />}
                  />
                ))}
              </ul>
            )}
            {can.editPersonal && (
              <div className="mt-4">
                <Disclosure label="إضافة عمل">
                  <ActionForm action={addEmploymentAction.bind(null, m)} submitLabel="إضافة" success="أُضيف البند.">
                    <EmploymentFields jobTitles={options.jobTitles} />
                  </ActionForm>
                </Disclosure>
              </div>
            )}
          </Section>

          <Section title="جهات الاتصال في حالات الطوارئ" description="بيانات شخصية: تظهر لمن يطّلع على البيانات الشخصية للعضو.">
            {personal.emergencyContacts.length === 0 ? (
              <Empty>لا توجد جهة اتصال.</Empty>
            ) : (
              <ul className="space-y-3">
                {personal.emergencyContacts.map((c) => (
                  <Entry
                    key={c.id}
                    title={c.fullName}
                    facts={contactFacts(c)}
                    removed={c.removed}
                    edit={
                      can.editPersonal && (
                        <ActionForm action={updateContactAction.bind(null, c.id, m)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                          <ContactFields c={c} />
                        </ActionForm>
                      )
                    }
                    remove={can.removeEntries && <RemoveForm kind="emergencyContact" id={c.id} memberId={m} />}
                  />
                ))}
              </ul>
            )}
            {can.editPersonal && (
              <div className="mt-4">
                <Disclosure label="إضافة جهة اتصال">
                  <ActionForm action={addContactAction.bind(null, m)} submitLabel="إضافة" success="أُضيفت جهة الاتصال.">
                    <ContactFields />
                  </ActionForm>
                </Disclosure>
              </div>
            )}
          </Section>
        </>
      )}
    </div>
  );
}

function EducationFields({
  e,
  options,
}: {
  e?: {
    institutionName: string;
    institutionTypeId: string | null;
    currentLevel: string | null;
    specialization: string | null;
    qualificationTypeId: string | null;
    graduationStatus: keyof typeof GRADUATION_STATUS_LABELS | null;
    startDate: Date | null;
    graduationDate: Date | null;
    isCurrent: boolean;
    notes: string;
  };
  options: { institutionTypes: Option[]; qualificationTypes: Option[] };
}) {
  return (
    <>
      <FieldGrid>
        <TextField name="institutionName" label="اسم المؤسسة التعليمية" value={e?.institutionName} required />
        <Field label="نوع المؤسسة">
          <OptionSelect name="institutionTypeId" options={options.institutionTypes} value={e?.institutionTypeId ?? null} />
        </Field>
        <TextField name="currentLevel" label="المستوى / الصف" value={e?.currentLevel} max={100} />
        <TextField name="specialization" label="الاختصاص" value={e?.specialization} />
        <Field label="الشهادة">
          <OptionSelect name="qualificationTypeId" options={options.qualificationTypes} value={e?.qualificationTypeId ?? null} />
        </Field>
        <Field label="حالة التخرّج">
          <EnumSelect name="graduationStatus" labels={GRADUATION_STATUS_LABELS} value={e?.graduationStatus ?? null} />
        </Field>
        <DateInput name="startDate" label="تاريخ البدء" value={e?.startDate} />
        <DateInput name="graduationDate" label="تاريخ التخرّج" value={e?.graduationDate} />
        <NotesInput value={e?.notes} />
      </FieldGrid>
      <Check name="isCurrent" label="المؤسسة الحالية" checked={e?.isCurrent} />
    </>
  );
}

function AddressFields({
  a,
  governorates,
}: {
  a?: {
    addressType: string | null;
    governorateId: string | null;
    district: string | null;
    neighborhood: string | null;
    street: string | null;
    building: string | null;
    floor: string | null;
    landline: string | null;
    startDate: Date | null;
    notes: string;
  };
  governorates: Option[];
}) {
  return (
    <FieldGrid>
      <Field label="المحافظة">
        <OptionSelect name="governorateId" options={governorates} value={a?.governorateId ?? null} />
      </Field>
      <TextField name="district" label="المنطقة / القضاء" value={a?.district} max={100} />
      <TextField name="neighborhood" label="الحي" value={a?.neighborhood} max={100} />
      <TextField name="street" label="الشارع" value={a?.street} />
      <TextField name="building" label="البناية" value={a?.building} max={100} />
      <TextField name="floor" label="الطابق" value={a?.floor} max={30} />
      <PhoneField name="landline" label="هاتف المنزل الأرضي" value={a?.landline} />
      <TextField name="addressType" label="نوع العنوان" value={a?.addressType} max={60} />
      <DateInput name="startDate" label="تاريخ بدء السكن" value={a?.startDate} />
      <NotesInput value={a?.notes} />
    </FieldGrid>
  );
}

function EmploymentFields({
  e,
  jobTitles,
}: {
  e?: {
    employerName: string;
    employerAddress: string | null;
    employerPhone: string | null;
    jobTitleId: string | null;
    jobTitleOther: string | null;
    jobCategory: string | null;
    employmentType: string | null;
    startDate: Date | null;
    endDate: Date | null;
    isCurrent: boolean;
    scheduleStart: string | null;
    scheduleEnd: string | null;
    scheduleNote: string | null;
    workdays: string[];
    notes: string;
  };
  jobTitles: Option[];
}) {
  return (
    <>
      <FieldGrid>
        <TextField name="employerName" label="اسم المؤسسة" value={e?.employerName} required />
        <TextField name="employerAddress" label="عنوان المؤسسة" value={e?.employerAddress} max={200} />
        <PhoneField name="employerPhone" label="هاتف المؤسسة" value={e?.employerPhone} />
        <Field label="المسمّى الوظيفي">
          <OptionSelect name="jobTitleId" options={jobTitles} value={e?.jobTitleId ?? null} />
        </Field>
        <TextField name="jobTitleOther" label="المسمّى (عند اختيار «أخرى»)" value={e?.jobTitleOther} max={100} />
        <TextField name="jobCategory" label="فئة الوظيفة" value={e?.jobCategory} max={100} />
        <TextField name="employmentType" label="الوضع الوظيفي" value={e?.employmentType} max={100} />
        <DateInput name="startDate" label="تاريخ بدء العمل" value={e?.startDate} />
        <DateInput name="endDate" label="تاريخ انتهاء العمل" value={e?.endDate} />
        <TextField name="scheduleStart" label="بداية الدوام" type="time" value={e?.scheduleStart} max={5} ltr />
        <TextField name="scheduleEnd" label="نهاية الدوام" type="time" value={e?.scheduleEnd} max={5} ltr />
        <TextField name="scheduleNote" label="وصف الدوام" value={e?.scheduleNote} max={200} />
        <NotesInput value={e?.notes} />
      </FieldGrid>
      <fieldset>
        <legend className="mb-1.5 text-sm font-semibold text-brand-ink/80">أيام العمل</legend>
        <div className="flex flex-wrap gap-4">
          {(Object.keys(WEEKDAY_LABELS) as (keyof typeof WEEKDAY_LABELS)[]).map((d) => (
            <Check key={d} name="workdays" label={WEEKDAY_LABELS[d]} checked={e?.workdays.includes(d)} />
          ))}
        </div>
      </fieldset>
      <Check name="isCurrent" label="العمل الحالي (يُلغى عند تحديد تاريخ الانتهاء)" checked={e ? e.isCurrent : true} />
    </>
  );
}

function ContactFields({ c }: { c?: { fullName: string; relationship: string; phone: string; altPhone: string | null; notes: string; order: number } }) {
  return (
    <FieldGrid>
      <TextField name="fullName" label="الاسم الكامل" value={c?.fullName} required />
      <TextField name="relationship" label="صلة القرابة" value={c?.relationship} max={60} required />
      <PhoneField name="phone" label="رقم الهاتف" value={c?.phone} required />
      <PhoneField name="altPhone" label="رقم بديل" value={c?.altPhone} />
      <TextField name="notes" label="ملاحظات (اختيارية)" value={c?.notes} max={300} />
      <TextField name="order" label="الترتيب" type="number" value={String(c?.order ?? 0)} max={2} ltr />
    </FieldGrid>
  );
}
