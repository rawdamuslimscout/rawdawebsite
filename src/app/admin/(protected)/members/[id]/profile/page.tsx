import { Fragment } from "react";
import { requireActor } from "@/lib/session";
import { getFieldResponses, getMemberProfileScreen } from "@/modules/registry";
import { fieldName, formFacts, inFieldOrder, inSectionOrder, isAsked, NOT_ASKED, sectionName } from "@/modules/registry/form-view";
import { ANSWER_LABELS, GRADUATION_STATUS_LABELS, MARITAL_STATUS_LABELS, PHONE_SOURCE_LABELS, RESPONSE_STATE_LABELS, WEEKDAY_LABELS } from "@/modules/registry/labels";
import { load } from "../../../_registry/load";
import { buttonClass } from "../../../_registry/buttons";
import { ActionForm, Disclosure } from "../../../_registry/forms";
import { addressFacts, contactFacts, educationFacts, employmentFacts, personalFacts } from "../../../_registry/profile-facts";
import { Check, DateInput, Entry, EnumSelect, NotesInput, OptionSelect, PhoneField, TextField, type Option } from "../../../_registry/profile-fields";
import { CustomFieldsBlock } from "../../../_registry/custom-fields-block";
import { Badge, Empty, Facts, Field, FieldGrid, MemberTabs, PageHeader, Section, inputClass } from "../../../_registry/ui";
import {
  addAddressAction,
  addContactAction,
  addEducationAction,
  addEmploymentAction,
  clearResponseAction,
  linkSiblingAction,
  removeEntryAction,
  setResponseAction,
  unlinkSiblingAction,
  updateAddressAction,
  updateContactAction,
  updateEducationAction,
  updateEmploymentAction,
  updatePersonalAction,
  updateRestrictedAction,
} from "./actions";

export const dynamic = "force-dynamic";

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

type SiblingsView = NonNullable<Awaited<ReturnType<typeof getMemberProfileScreen>>["siblings"]>;
type Person = SiblingsView["siblings"][number];

function PersonLine({ p, children }: { p: Person; children?: React.ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2">
      <span>
        <a href={`/admin/members/${p.id}/profile`} className="font-semibold text-brand-ink hover:text-brand-purple hover:underline">
          {p.fullName}
        </a>{" "}
        <span className="text-xs text-brand-ink/60">
          <bdi dir="ltr">{p.memberCode}</bdi>
          {p.unit && <> · {p.unit}</>}
        </span>
      </span>
      {children}
    </li>
  );
}

/**
 * The member's brothers and sisters in the troop (12c2, D122): for the dues'
 * siblings' discounts. A writer links them (one found by name or code, or
 * one accepted from the same join form) and takes one out.
 */
function Siblings({ memberId, siblings, edit, search }: { memberId: string; siblings: SiblingsView; edit: boolean; search: string | null }) {
  const add = (p: Person) => (
    <ActionForm
      action={linkSiblingAction.bind(null, memberId, p.id)}
      submitLabel="أخ أو أخت"
      variant="secondary"
      success="سُجّلا أخوين."
      confirm={`يُسجَّل ${p.fullName} أخًا أو أختًا لهذا العضو، ومعه إخوته المسجّلون إن وُجدوا. متابعة؟`}
      className="flex"
    />
  );
  // A search that finds a sibling already linked says so (the service leaves them out of what may be linked).
  const q = search?.trim().toLowerCase() ?? "";
  const listed = q.length >= 2 ? siblings.siblings.filter((s) => s.fullName.toLowerCase().includes(q) || s.memberCode.toLowerCase().includes(q)) : [];
  return (
    <div id="siblings">
      <Section
        title="الإخوة في الفوج"
        description="إخوة العضو وأخواته المنتسبون إلى الفوج، لحسم الإخوة في الاشتراكات. يُرتَّب الإخوة: أعضاء المجالس أوّلًا، ثمّ الأكبر سنًّا."
      >
        {siblings.siblings.length === 0 && siblings.hidden === 0 ? (
          <Empty>لم يُسجَّل له إخوة في الفوج.</Empty>
        ) : (
          <ul className="divide-y divide-brand-purple/5 text-sm">
            {siblings.siblings.map((s) => (
              <PersonLine key={s.id} p={s}>
                {edit && (
                  <ActionForm
                    action={unlinkSiblingAction.bind(null, memberId, s.id)}
                    submitLabel="ليس من إخوته"
                    variant="danger"
                    success="أُزيل من إخوته."
                    confirm={`يُزال ${s.fullName} من إخوة هذا العضو. متابعة؟`}
                    className="flex"
                  />
                )}
              </PersonLine>
            ))}
            {siblings.hidden > 0 && <li className="py-2 text-brand-ink/65">وإخوة آخرون ({siblings.hidden}) في وحدة لا تطّلع على أعضائها.</li>}
          </ul>
        )}
        {edit && siblings.suggestions.length > 0 && (
          <div className="mt-4">
            <p className="text-sm font-semibold text-brand-ink">قُدِّمت طلبات انتسابهم مع هذا العضو في استمارة واحدة:</p>
            <ul className="divide-y divide-brand-purple/5 text-sm">
              {siblings.suggestions.map((p) => (
                <PersonLine key={p.id} p={p}>
                  {add(p)}
                </PersonLine>
              ))}
            </ul>
          </div>
        )}
        {edit && (
          <div className="mt-4">
            <form method="get" action={`/admin/members/${memberId}/profile#siblings`} className="flex flex-wrap items-end gap-2">
              <Field label="إضافة أخ أو أخت" hint="ابحث بالاسم أو برقم العضوية، بين من تعدّل بياناتهم الشخصية.">
                <input name="sibling" defaultValue={search ?? ""} minLength={2} maxLength={80} required className={inputClass} />
              </Field>
              <button type="submit" className={buttonClass("secondary")}>
                بحث
              </button>
            </form>
            {siblings.found &&
              (siblings.found.length || listed.length ? (
                <ul className="mt-2 divide-y divide-brand-purple/5 text-sm">
                  {siblings.found.map((p) => (
                    <PersonLine key={p.id} p={p}>
                      {add(p)}
                    </PersonLine>
                  ))}
                  {listed.map((p) => (
                    <PersonLine key={p.id} p={p}>
                      <span className="text-xs font-semibold text-brand-ink/65">من إخوته</span>
                    </PersonLine>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-brand-ink/65">لا أحد بهذا الاسم أو الرقم ممّن تعدّل بياناتهم.</p>
              ))}
          </div>
        )}
      </Section>
    </div>
  );
}

const PROFILE_SECTIONS = ["personal", "education", "residence", "employment", "emergency"] as const;

/**
 * A member's profile (sections 1–4 of the official form and the emergency
 * contacts). Each section appears only to readers whose roles cover its
 * class of data; the forms only to those who may change it. Health data is
 * on its own page. The sections and their fields are named and ordered as
 * the published form has them (13a); a field it no longer asks leaves the
 * forms, and a value already stored is shown read only.
 */
export default async function MemberProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requireActor();
  const { id } = await params;
  const query = await searchParams;
  const search = typeof query.sibling === "string" ? query.sibling : null;
  const [{ member, form, personal, restricted, custom, options, siblings, can }, unanswered] = await Promise.all([
    load(() => getMemberProfileScreen(actor, id, { siblingSearch: search })),
    load(() => getFieldResponses(actor, id)),
  ]);
  const m = member.id;
  const asked = (key: string) => isAsked(form, key);
  const name = (key: string) => fieldName(form, key);
  const title = (key: string) => sectionName(form, key);
  /** The page's own words on a section, then the form's description of it. */
  const describe = (key: string, text: string) => [text, form.sections[key]?.descriptionAr].filter(Boolean).join(" ");
  /** Inputs in the form's order, without those it no longer asks. */
  const inputs = (items: { key: string; node: React.ReactNode }[]) =>
    inFieldOrder(form, items, (i) => i.key)
      .filter((i) => asked(i.key))
      .map((i) => <Fragment key={i.key}>{i.node}</Fragment>);

  const personalInputs = personal
    ? inputs([
        {
          key: "member.placeOfBirth",
          node: <TextField name="placeOfBirth" label={name("member.placeOfBirth")} value={personal.details.placeOfBirth} max={100} />,
        },
        {
          key: "member.maritalStatus",
          node: (
            <Field label={name("member.maritalStatus")}>
              <EnumSelect name="maritalStatus" labels={MARITAL_STATUS_LABELS} value={personal.details.maritalStatus} />
            </Field>
          ),
        },
        {
          key: "member.personalPhone",
          node: (
            <>
              <PhoneField name="personalPhone" label={name("member.personalPhone")} value={personal.details.personalPhone} />
              <Field label="صاحب الرقم">
                <EnumSelect name="personalPhoneSource" labels={PHONE_SOURCE_LABELS} value={personal.details.personalPhoneSource} />
              </Field>
            </>
          ),
        },
        { key: "member.email", node: <TextField name="email" label={name("member.email")} type="email" value={personal.details.email} max={254} ltr /> },
        {
          key: "member.isEmployed",
          node: (
            <Field label={name("member.isEmployed")}>
              <EnumSelect name="isEmployed" labels={ANSWER_LABELS} value={personal.details.isEmployed} empty={null} />
            </Field>
          ),
        },
        {
          key: "family.motherMaidenName",
          node: <TextField name="motherMaidenName" label={name("family.motherMaidenName")} value={personal.family.motherMaidenName} />,
        },
        { key: "family.fatherPhone", node: <PhoneField name="fatherPhone" label={name("family.fatherPhone")} value={personal.family.fatherPhone} /> },
        { key: "family.motherPhone", node: <PhoneField name="motherPhone" label={name("family.motherPhone")} value={personal.family.motherPhone} /> },
      ])
    : [];

  const restrictedFacts = restricted
    ? formFacts<React.ReactNode>(form, [
        {
          key: "member.nationality",
          value: restricted.nationality
            ? restricted.nationality.isOther && restricted.nationalityOther
              ? restricted.nationalityOther
              : restricted.nationality.labelAr
            : null,
        },
        {
          key: "member.civilRegistryNumber",
          has: !!restricted.civilRegistryNumber,
          value: restricted.civilRegistryNumber && <span dir="ltr">{restricted.civilRegistryNumber}</span>,
        },
        { key: "member.civilRegistryPlace", value: restricted.civilRegistryPlace },
      ])
    : [];
  const restrictedInputs = restricted
    ? inputs([
        {
          key: "member.nationality",
          node: (
            <>
              <Field label={name("member.nationality")}>
                <OptionSelect name="nationalityId" options={options.nationalities} value={restricted.nationalityId} />
              </Field>
              <TextField
                name="nationalityOther"
                label={`اسم ${name("member.nationality")} (عند اختيار «أخرى»)`}
                value={restricted.nationalityOther}
                max={100}
              />
            </>
          ),
        },
        {
          key: "member.civilRegistryNumber",
          node: <TextField name="civilRegistryNumber" label={name("member.civilRegistryNumber")} value={restricted.civilRegistryNumber} max={50} ltr />,
        },
        {
          key: "member.civilRegistryPlace",
          node: <TextField name="civilRegistryPlace" label={name("member.civilRegistryPlace")} value={restricted.civilRegistryPlace} max={100} />,
        },
      ])
    : [];

  const jobAsked = asked("employment.currentJob");
  const employedAsked = asked("member.isEmployed");
  const employment = personal && {
    // A section the form no longer asks anything of shows only what is stored (13 §1.3).
    shown:
      jobAsked || employedAsked || personal.employments.length > 0 || personal.details.isEmployed !== "NOT_PROVIDED" || !!custom?.employment.fields?.length,
    said:
      employedAsked || personal.details.isEmployed !== "NOT_PROVIDED"
        ? `${name("member.isEmployed")} ${ANSWER_LABELS[personal.details.isEmployed]}${employedAsked ? "" : ` (${NOT_ASKED})`}. `
        : "",
  };

  const blocks: Record<(typeof PROFILE_SECTIONS)[number], React.ReactNode> = {
    personal: (
      <Fragment key="personal">
        {personal && (
          <Section title={title("personal")} description={describe("personal", "تاريخ الميلاد يُعدَّل من صفحة السجلّ. رقم الهاتف يُحفظ كما كُتب.")}>
            <Facts items={personalFacts(personal.details, personal.family, form)} />
            <CustomFieldsBlock memberId={m} sectionKey="personal" fields={custom?.personal.fields} form={custom?.personal.form} />
            {can.editPersonal && personalInputs.length > 0 && (
              <div className="mt-4">
                <Disclosure label={`تعديل ${title("personal")}`}>
                  <ActionForm action={updatePersonalAction.bind(null, m)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                    <FieldGrid>{personalInputs}</FieldGrid>
                  </ActionForm>
                </Disclosure>
              </div>
            )}
          </Section>
        )}

        {siblings && <Siblings memberId={m} siblings={siblings} edit={can.editPersonal} search={search} />}

        {restricted && (restrictedFacts.length > 0 || restrictedInputs.length > 0) && (
          <Section title="الجنسية والسجلّ" description="بيانات مقيّدة: تظهر للأدوار المخوّلة فقط. رقم السجلّ لا يُعتبر فريدًا.">
            <Facts items={restrictedFacts} />
            {can.editRestricted && restrictedInputs.length > 0 && (
              <div className="mt-4">
                <Disclosure label="تعديل">
                  <ActionForm action={updateRestrictedAction.bind(null, m)} submitLabel="حفظ" success="تمّ الحفظ." reset={false}>
                    <FieldGrid>{restrictedInputs}</FieldGrid>
                  </ActionForm>
                </Disclosure>
              </div>
            )}
          </Section>
        )}
      </Fragment>
    ),

    education: personal && (
      <Section key="education" title={title("education")} description={describe("education", "بند لكلّ مؤسسة وفترة؛ تُضاف البنود ولا يُكتب فوق السابقة.")}>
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
        <CustomFieldsBlock memberId={m} sectionKey="education" fields={custom?.education.fields} form={custom?.education.form} />
      </Section>
    ),

    residence: personal && (
      <Section
        key="residence"
        title={title("residence")}
        description={describe("residence", "الانتقال إلى سكن جديد يُضاف كعنوان جديد، ويُغلق العنوان السابق في تاريخ بدء الجديد.")}
      >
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
        <CustomFieldsBlock memberId={m} sectionKey="residence" fields={custom?.residence.fields} form={custom?.residence.form} />
      </Section>
    ),

    employment: personal && employment?.shown && (
      <Section
        key="employment"
        title={title("employment")}
        description={describe(
          "employment",
          `${employment.said}${jobAsked ? "بند لكلّ عمل؛ يبقى العمل السابق في الملف." : `${name("employment.currentJob")}: ${NOT_ASKED}، وتبقى البنود المحفوظة للاطّلاع.`}`,
        )}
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
                  can.editPersonal &&
                  jobAsked && (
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
        {can.editPersonal && jobAsked && (
          <div className="mt-4">
            <Disclosure label="إضافة عمل">
              <ActionForm action={addEmploymentAction.bind(null, m)} submitLabel="إضافة" success="أُضيف البند.">
                <EmploymentFields jobTitles={options.jobTitles} />
              </ActionForm>
            </Disclosure>
          </div>
        )}
        <CustomFieldsBlock memberId={m} sectionKey="employment" fields={custom?.employment.fields} form={custom?.employment.form} />
      </Section>
    ),

    emergency: personal && (
      <Section key="emergency" title={title("emergency")} description={describe("emergency", "بيانات شخصية: تظهر لمن يطّلع على البيانات الشخصية للعضو.")}>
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
        <CustomFieldsBlock memberId={m} sectionKey="emergency" fields={custom?.emergency.fields} form={custom?.emergency.form} />
      </Section>
    ),
  };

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

      {unanswered.length > 0 && <Unanswered memberId={m} fields={unanswered} />}

      {inSectionOrder(form, PROFILE_SECTIONS).map((key) => blocks[key])}
    </div>
  );
}

/**
 * The required fields of the whole file (any tab) that the reader may change, have no value, and accept
 * «غير معروف» or «لا ينطبق» (D56): recorded or taken back here since 14b (D134). Entering a value clears it.
 */
function Unanswered({ memberId, fields }: { memberId: string; fields: Awaited<ReturnType<typeof getFieldResponses>> }) {
  return (
    <Section title="حقول مطلوبة بلا قيمة" description="إن لم تُعرف القيمة أو لم تنطبق على العضو، سجّل ذلك هنا. كتابة قيمة لاحقًا تلغيه.">
      <ul className="space-y-2">
        {fields.map((f) => (
          <li key={f.key} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold text-brand-ink/80">{f.label}</span>
            {f.section && <span className="text-xs text-brand-ink/50">({f.section})</span>}
            <Badge tone={f.state === "missing" ? "red" : "purple"}>{f.state === "missing" ? "ناقص" : RESPONSE_STATE_LABELS[f.state]}</Badge>
            {f.originalValue && <span className="text-xs text-brand-ink/55">(الأصل: {f.originalValue})</span>}
            {f.state === "missing" ? (
              <Disclosure label="غير معروف / لا ينطبق">
                <ActionForm action={setResponseAction.bind(null, memberId, f.key)} submitLabel="تسجيل" success="سُجّلت الإجابة.">
                  <Field label="الإجابة">
                    <select name="state" className={inputClass} defaultValue={f.responses[0]}>
                      {f.responses.map((r) => (
                        <option key={r} value={r}>
                          {RESPONSE_STATE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                  </Field>
                </ActionForm>
              </Disclosure>
            ) : (
              <ActionForm
                action={clearResponseAction.bind(null, memberId, f.key)}
                submitLabel="إلغاء الإجابة"
                variant="secondary"
                success="أُلغيت الإجابة."
                className=""
              />
            )}
          </li>
        ))}
      </ul>
    </Section>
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
