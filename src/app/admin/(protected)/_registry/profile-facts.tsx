import {
  GRADUATION_STATUS_LABELS,
  MARITAL_STATUS_LABELS,
  PHONE_SOURCE_LABELS,
  ANSWER_LABELS,
  WEEKDAY_LABELS,
  formatDateTime,
  formatDay,
} from "@/modules/registry/labels";
import { formFacts, type FormView } from "@/modules/registry/form-view";
import { Badge } from "./ui";

/**
 * How the profile sections read, shared by the member's profile page and
 * the member's own page (حسابي). Server-safe: plain functions and markup.
 */

type Fact = { label: string; value: React.ReactNode };

const Ltr = ({ children }: { children: React.ReactNode }) => (children ? <span dir="ltr">{children}</span> : null);

const period = (start: Date | null, end: Date | null, current: boolean) =>
  start || end ? (
    <span dir="ltr">
      {formatDay(start) || "؟"} → {current ? "الآن" : formatDay(end) || "؟"}
    </span>
  ) : null;

/**
 * The personal facts, named and ordered as the published form has them
 * (13a); a field the form no longer asks shows only a stored value.
 */
export function personalFacts(
  d: {
    dateOfBirth: Date | null;
    placeOfBirth: string | null;
    maritalStatus: keyof typeof MARITAL_STATUS_LABELS | null;
    personalPhone: string | null;
    personalPhoneSource: keyof typeof PHONE_SOURCE_LABELS | null;
    email: string | null;
    isEmployed: keyof typeof ANSWER_LABELS;
  },
  family: { motherMaidenName: string | null; fatherPhone: string | null; motherPhone: string | null },
  form: FormView,
  options: { birthDate?: boolean } = {},
): Fact[] {
  return formFacts<React.ReactNode>(form, [
    ...(options.birthDate === false ? [] : [{ key: "member.dateOfBirth", value: formatDay(d.dateOfBirth) }]),
    { key: "member.placeOfBirth", value: d.placeOfBirth },
    { key: "member.maritalStatus", value: d.maritalStatus ? MARITAL_STATUS_LABELS[d.maritalStatus] : null },
    {
      key: "member.personalPhone",
      has: !!d.personalPhone || !!d.personalPhoneSource,
      value: d.personalPhone ? (
        <>
          <Ltr>{d.personalPhone}</Ltr>
          {d.personalPhoneSource && d.personalPhoneSource !== "OWN" && (
            <span className="ms-2 text-xs text-brand-ink/55">({PHONE_SOURCE_LABELS[d.personalPhoneSource]})</span>
          )}
        </>
      ) : d.personalPhoneSource === "NONE" ? (
        PHONE_SOURCE_LABELS.NONE
      ) : null,
    },
    { key: "member.email", has: !!d.email, value: <Ltr>{d.email}</Ltr> },
    { key: "family.motherMaidenName", value: family.motherMaidenName },
    { key: "family.fatherPhone", has: !!family.fatherPhone, value: <Ltr>{family.fatherPhone}</Ltr> },
    { key: "family.motherPhone", has: !!family.motherPhone, value: <Ltr>{family.motherPhone}</Ltr> },
    { key: "member.isEmployed", has: d.isEmployed !== "NOT_PROVIDED", value: ANSWER_LABELS[d.isEmployed] },
  ]);
}

export function addressFacts(a: {
  addressType: string | null;
  governorate: { labelAr: string } | null;
  district: string | null;
  neighborhood: string | null;
  street: string | null;
  building: string | null;
  floor: string | null;
  landline: string | null;
  isCurrent: boolean;
  startDate: Date | null;
  endDate: Date | null;
  notes: string;
}): Fact[] {
  return [
    { label: "المحافظة", value: a.governorate?.labelAr },
    { label: "المنطقة / القضاء", value: a.district },
    { label: "الحي", value: a.neighborhood },
    { label: "الشارع", value: a.street },
    { label: "البناية والطابق", value: [a.building, a.floor && `الطابق ${a.floor}`].filter(Boolean).join("، ") },
    { label: "الهاتف الأرضي", value: <Ltr>{a.landline}</Ltr> },
    { label: "نوع العنوان", value: a.addressType },
    { label: "الفترة", value: period(a.startDate, a.endDate, a.isCurrent) },
    ...(a.notes ? [{ label: "ملاحظات", value: a.notes }] : []),
  ];
}

export function educationFacts(e: {
  institutionType: { labelAr: string } | null;
  currentLevel: string | null;
  specialization: string | null;
  qualificationType: { labelAr: string } | null;
  graduationStatus: keyof typeof GRADUATION_STATUS_LABELS | null;
  startDate: Date | null;
  graduationDate: Date | null;
  notes: string;
}): Fact[] {
  return [
    { label: "نوع المؤسسة", value: e.institutionType?.labelAr },
    { label: "المستوى / الصف", value: e.currentLevel },
    { label: "الاختصاص", value: e.specialization },
    { label: "الشهادة", value: e.qualificationType?.labelAr },
    { label: "حالة التخرّج", value: e.graduationStatus ? GRADUATION_STATUS_LABELS[e.graduationStatus] : null },
    { label: "تاريخ البدء", value: <Ltr>{formatDay(e.startDate)}</Ltr> },
    { label: "تاريخ التخرّج", value: <Ltr>{formatDay(e.graduationDate)}</Ltr> },
    ...(e.notes ? [{ label: "ملاحظات", value: e.notes }] : []),
  ];
}

export function employmentFacts(e: {
  employerAddress: string | null;
  employerPhone: string | null;
  jobTitle: { labelAr: string; isOther: boolean } | null;
  jobTitleOther: string | null;
  jobCategory: string | null;
  employmentType: string | null;
  isCurrent: boolean;
  startDate: Date | null;
  endDate: Date | null;
  scheduleStart: string | null;
  scheduleEnd: string | null;
  scheduleNote: string | null;
  workdays: (keyof typeof WEEKDAY_LABELS)[];
  notes: string;
}): Fact[] {
  const title = e.jobTitle ? (e.jobTitle.isOther && e.jobTitleOther ? e.jobTitleOther : e.jobTitle.labelAr) : e.jobTitleOther;
  const hours = e.scheduleStart || e.scheduleEnd ? <Ltr>{`${e.scheduleStart ?? "؟"} – ${e.scheduleEnd ?? "؟"}`}</Ltr> : null;
  return [
    { label: "المسمّى الوظيفي", value: title },
    { label: "فئة الوظيفة", value: e.jobCategory },
    { label: "الوضع الوظيفي", value: e.employmentType },
    { label: "عنوان المؤسسة", value: e.employerAddress },
    { label: "هاتف المؤسسة", value: <Ltr>{e.employerPhone}</Ltr> },
    { label: "الفترة", value: period(e.startDate, e.endDate, e.isCurrent) },
    {
      label: "الدوام",
      value:
        hours || e.scheduleNote ? (
          <>
            {hours}
            {hours && e.scheduleNote ? " — " : null}
            {e.scheduleNote}
          </>
        ) : null,
    },
    { label: "أيام العمل", value: e.workdays.map((d) => WEEKDAY_LABELS[d]).join("، ") },
    ...(e.notes ? [{ label: "ملاحظات", value: e.notes }] : []),
  ];
}

export function contactFacts(c: { relationship: string; phone: string; altPhone: string | null; notes: string }): Fact[] {
  return [
    { label: "صلة القرابة", value: c.relationship },
    { label: "رقم الهاتف", value: <Ltr>{c.phone}</Ltr> },
    { label: "رقم بديل", value: <Ltr>{c.altPhone}</Ltr> },
    ...(c.notes ? [{ label: "ملاحظات", value: c.notes }] : []),
  ];
}

/** The line shown on an entry removed as wrong (registry view only). */
export function RemovedNote({ removed }: { removed: { at: Date; by: string | null; reason: string } }) {
  return (
    <p className="mt-2 text-xs leading-5 text-red-700">
      <Badge tone="red">محذوف</Badge> <span className="ms-1">{removed.reason}</span>
      <span className="ms-2 text-brand-ink/50">
        {removed.by ? `${removed.by}، ` : ""}
        {formatDateTime(removed.at)}
      </span>
    </p>
  );
}
