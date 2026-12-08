import type { ResponseState } from "@prisma/client";
import type { Tx } from "./common";
import type { SectionKey } from "./sections";

/**
 * Completion (02 §9): computed, never stored. Built in until the form builder
 * (increment 4d) makes it configurable: the fields the official form marks
 * required (section 1), and, when the member answers that they work, a
 * current job (the form's employment fields, required only then). A required
 * field is complete with a value, or with an explicit answer it allows
 * ("unknown", "not applicable"). Each field belongs to a sensitivity class
 * and is evaluated only for readers of that class.
 */

export type FieldClass = "G" | "P" | "R";
export type FieldState = "value" | ResponseState | "missing";

export type RequiredField = {
  key: string;
  section: SectionKey;
  label: string;
  cls: FieldClass;
  /** The explicit answers this field accepts instead of a value. */
  responses: readonly ResponseState[];
};

const BOTH = ["UNKNOWN", "NOT_APPLICABLE"] as const;

export const REQUIRED_FIELDS: readonly RequiredField[] = [
  { key: "member.fullName", section: "personal", label: "الاسم الكامل", cls: "G", responses: [] },
  { key: "member.gender", section: "personal", label: "الجنس", cls: "G", responses: [] },
  { key: "member.dateOfBirth", section: "personal", label: "تاريخ الميلاد", cls: "P", responses: ["UNKNOWN"] },
  { key: "member.placeOfBirth", section: "personal", label: "مكان الولادة", cls: "P", responses: ["UNKNOWN"] },
  { key: "member.maritalStatus", section: "personal", label: "الوضع العائلي", cls: "P", responses: [] },
  // A number (the member's or a parent's) or «لا يوجد رقم» answers it.
  { key: "member.personalPhone", section: "personal", label: "رقم الهاتف الشخصي", cls: "P", responses: [] },
  { key: "member.email", section: "personal", label: "البريد الإلكتروني", cls: "P", responses: BOTH },
  { key: "family.fatherPhone", section: "personal", label: "رقم هاتف الأب", cls: "P", responses: BOTH },
  { key: "family.motherMaidenName", section: "personal", label: "اسم الأم الثلاثي قبل الزواج", cls: "P", responses: ["UNKNOWN"] },
  { key: "family.motherPhone", section: "personal", label: "رقم هاتف الأم", cls: "P", responses: BOTH },
  // "Other" needs its name.
  { key: "member.nationality", section: "personal", label: "الجنسية", cls: "R", responses: ["UNKNOWN"] },
  { key: "member.civilRegistryNumber", section: "personal", label: "رقم السجل", cls: "R", responses: BOTH },
  { key: "member.civilRegistryPlace", section: "personal", label: "محل السجل", cls: "R", responses: BOTH },
  // Only when «هل يعمل حاليًا؟» is YES.
  { key: "employment.currentJob", section: "employment", label: "العمل الحالي (عند الإجابة «نعم» على «هل يعمل حاليًا؟»)", cls: "P", responses: [] },
];

export const requiredField = (key: string) => REQUIRED_FIELDS.find((f) => f.key === key) ?? null;

export type CompletionItem = RequiredField & { state: FieldState; originalValue: string | null };

/**
 * The required fields of one member that the reader may see (`read.P`,
 * `read.R`; general fields always), with their state. Conditional fields are
 * listed only when their condition holds.
 */
export async function loadCompletion(db: Tx, memberId: string, read: { P: boolean; R: boolean }): Promise<CompletionItem[]> {
  const m = await db.member.findUniqueOrThrow({
    where: { id: memberId },
    select: {
      fullName: true,
      gender: true,
      ...(read.P
        ? {
            dateOfBirth: true,
            placeOfBirth: true,
            maritalStatus: true,
            personalPhone: true,
            personalPhoneSource: true,
            email: true,
            isEmployed: true,
            family: { select: { fatherPhone: true, motherMaidenName: true, motherPhone: true } },
            employments: { where: { isCurrent: true, removedAt: null }, select: { id: true }, take: 1 },
          }
        : {}),
      ...(read.R
        ? {
            nationalityId: true,
            nationality: { select: { isOther: true } },
            nationalityOther: true,
            civilRegistryNumber: true,
            civilRegistryPlace: true,
          }
        : {}),
    },
  });
  const v = m as typeof m & {
    dateOfBirth?: Date | null;
    placeOfBirth?: string | null;
    maritalStatus?: string | null;
    personalPhone?: string | null;
    personalPhoneSource?: string | null;
    email?: string | null;
    isEmployed?: string;
    family?: { fatherPhone: string | null; motherMaidenName: string | null; motherPhone: string | null } | null;
    employments?: { id: string }[];
    nationalityId?: string | null;
    nationality?: { isOther: boolean } | null;
    nationalityOther?: string | null;
    civilRegistryNumber?: string | null;
    civilRegistryPlace?: string | null;
  };
  const has: Record<string, () => boolean> = {
    "member.fullName": () => !!v.fullName,
    "member.gender": () => !!v.gender,
    "member.dateOfBirth": () => !!v.dateOfBirth,
    "member.placeOfBirth": () => !!v.placeOfBirth,
    "member.maritalStatus": () => !!v.maritalStatus,
    "member.personalPhone": () => !!v.personalPhone || v.personalPhoneSource === "NONE",
    "member.email": () => !!v.email,
    "family.fatherPhone": () => !!v.family?.fatherPhone,
    "family.motherMaidenName": () => !!v.family?.motherMaidenName,
    "family.motherPhone": () => !!v.family?.motherPhone,
    "member.nationality": () => !!v.nationalityId && (!v.nationality?.isOther || !!v.nationalityOther),
    "member.civilRegistryNumber": () => !!v.civilRegistryNumber,
    "member.civilRegistryPlace": () => !!v.civilRegistryPlace,
    "employment.currentJob": () => (v.employments?.length ?? 0) > 0,
  };
  const applies = (f: RequiredField) =>
    (f.cls === "G" || (f.cls === "P" && read.P) || (f.cls === "R" && read.R)) && (f.key !== "employment.currentJob" || v.isEmployed === "YES");
  const fields = REQUIRED_FIELDS.filter(applies);
  const responses = await db.memberFieldResponse.findMany({
    where: { memberId, fieldKey: { in: fields.filter((f) => f.responses.length).map((f) => f.key) } },
    select: { fieldKey: true, state: true, originalValue: true },
  });
  return fields.map((f) => {
    const response = responses.find((r) => r.fieldKey === f.key);
    const state: FieldState = has[f.key]() ? "value" : response && f.responses.includes(response.state) ? response.state : "missing";
    return { ...f, state, originalValue: state === "value" ? null : (response?.originalValue ?? null) };
  });
}
