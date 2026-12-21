/**
 * Arabic labels for the registry's stored codes. Pure data: safe in server
 * and client components alike.
 */

export const GENDER_LABELS = { MALE: "ذكر", FEMALE: "أنثى" } as const;

export const MEMBERSHIP_STATUS_LABELS = { ACTIVE: "عضوية فعّالة", SUSPENDED: "عضوية معلّقة", ENDED: "عضوية منتهية" } as const;

export const ACTIVITY_STATUS_LABELS = { ACTIVE: "ناشط", INACTIVE: "غير ناشط", AWAY: "مسافر" } as const;

export const REGISTRY_STATUS_LABELS = {
  DRAFT: "مسودّة",
  PENDING_REVIEW: "بانتظار المراجعة",
  CHANGES_REQUESTED: "مطلوب تعديلات",
  VERIFIED: "موثّق",
  ARCHIVED: "مؤرشف",
} as const;

export const END_REASON_LABELS = {
  WITHDREW: "انسحب",
  TRANSFERRED_TO_ANOTHER_TROOP: "انتقل إلى فوج آخر",
  DECEASED: "متوفّى",
  OTHER: "سبب آخر",
} as const;

/**
 * Why a member left a unit or a group, in words (14b, D133), from the stored
 * reason (placement.ts, members.ts): a transfer, the end of the membership,
 * the text given, or nothing given.
 */
export function departureReasonLabel(reason: string | null, level: "unit" | "group"): string {
  const r = (reason ?? "").trim();
  if (r === "transfer" || r.startsWith("transfer:")) {
    const why = r.slice("transfer".length).replace(/^:\s*/, "");
    return why ? `نقل إلى وحدة أخرى: ${why}` : "نقل إلى وحدة أخرى";
  }
  const ended = /^membership-ended: (\w+)$/.exec(r);
  if (ended) return `انتهاء العضوية (${END_REASON_LABELS[ended[1] as keyof typeof END_REASON_LABELS] ?? END_REASON_LABELS.OTHER})`;
  if (r) return r;
  return level === "unit" ? "ترك الوحدة" : "ترك المجموعة";
}

export const POSITION_LEVEL_LABELS = { GROUP: "المجموعة", UNIT: "الوحدة", TROOP: "الفوج" } as const;

/** Activities and attendance (increment 7a, D99, D101). */
export const ACTIVITY_LEVEL_LABELS = { TROOP: "نشاط للفوج", UNIT: "نشاط لوحدة", GROUP: "نشاط لمجموعة" } as const;
export const ATTENDANCE_STATUS_LABELS = { PRESENT: "حاضر", LATE: "متأخّر", ABSENT: "غائب", EXCUSED: "بعذر" } as const;

/** Online join applications (increment 9a, D109). */
export const JOIN_STATUS_LABELS = {
  NEW: "جديد",
  IN_PROGRESS: "قيد المتابعة",
  WAITING: "قائمة الانتظار",
  ACCEPTED: "مقبول",
  DECLINED: "معتذَر عنه",
  WITHDRAWN: "انسحب",
  DISCARDED: "مُستبعَد",
} as const;
export const JOIN_RELATION_LABELS = {
  FATHER: "الأب",
  MOTHER: "الأمّ",
  GUARDIAN: "الوصيّ",
  SELF: "المنتسب نفسه",
  SIBLING: "أخ أو أخت",
  RELATIVE: "قريب",
  FRIEND: "صديق",
  OTHER: "غير ذلك",
} as const;
export const JOIN_NOTE_KIND_LABELS = { CONTACT: "تواصل مع العائلة", TRIAL: "اجتماع تجريبي", NOTE: "ملاحظة" } as const;

export const POSITION_CATEGORY_LABELS = { LEADERSHIP: "قيادية", ADMINISTRATIVE: "إدارية" } as const;

/** Where a role applies (D131: «الفوج», and a group is «مجموعة صغيرة» whatever each unit calls its groups). */
export const SCOPE_TYPE_LABELS = { ORGANIZATION: "الفوج", UNIT: "وحدة", GROUP: "مجموعة صغيرة" } as const;

export const LINK_PURPOSE_LABELS = { INVITE: "رابط تفعيل الحساب", RESET: "رابط تعيين كلمة مرور جديدة" } as const;

/** The official form's words. */
export const MARITAL_STATUS_LABELS = { SINGLE: "أعزب", MARRIED: "متأهّل", DIVORCED: "مطلّق", WIDOWED: "أرمل" } as const;

/** Whose number the "personal phone" is. */
export const PHONE_SOURCE_LABELS = { OWN: "رقمه الخاصّ", FATHER: "رقم الأب", MOTHER: "رقم الأم", NONE: "لا يوجد رقم" } as const;

/** An explicit answer: "not provided" is never shown as "no". */
export const ANSWER_LABELS = { YES: "نعم", NO: "لا", UNKNOWN: "لا أعرف", NOT_PROVIDED: "لم تُقدَّم" } as const;

export const BLOOD_TYPE_LABELS = {
  A_POS: "A+",
  A_NEG: "A−",
  B_POS: "B+",
  B_NEG: "B−",
  AB_POS: "AB+",
  AB_NEG: "AB−",
  O_POS: "O+",
  O_NEG: "O−",
  UNKNOWN: "غير معروفة",
} as const;

export const GRADUATION_STATUS_LABELS = { STUDYING: "يتابع الدراسة", GRADUATED: "متخرّج", DISCONTINUED: "توقّف عن الدراسة" } as const;

/** In the stored order (Monday first). */
export const WEEKDAY_LABELS = {
  MON: "الاثنين",
  TUE: "الثلاثاء",
  WED: "الأربعاء",
  THU: "الخميس",
  FRI: "الجمعة",
  SAT: "السبت",
  SUN: "الأحد",
} as const;

/** The health questions with a "details" text, in the form's order. */
// Sections 6–8 (increment 4b).
export const ORG_LEVEL_LABELS = {
  GROUP: "مجموعة / طليعة",
  UNIT: "وحدة",
  TROOP: "فوج",
  COMMISSIONATE: "مفوضية",
  GENERAL_COMMISSIONATE: "مفوضية عامة",
  ASSOCIATION: "الجمعية",
  FEDERATION: "اتحاد كشاف لبنان",
  OTHER: "غير ذلك",
} as const;

/** The form: «الدورات التي شاركت بها على صعيد فوج - مفوضية - مفوضية عامة». */
export const COURSE_LEVEL_LABELS = {
  TROOP: "فوج",
  COMMISSIONATE: "مفوضية",
  GENERAL_COMMISSIONATE: "مفوضية عامة",
  OTHER: "غير ذلك",
} as const;

export const COMPLETION_LABELS = {
  COMPLETED: "أنهاها",
  IN_PROGRESS: "قيد المتابعة",
  NOT_COMPLETED: "لم يُنهِها",
  UNKNOWN: "غير معروف",
} as const;

export const STUDY_TRACK_LABELS = {
  COMMISSIONATE: "على صعيد مفوضية",
  GENERAL_COMMISSIONATE: "على صعيد مفوضية عامة",
  FEDERATION: "اتحاد كشاف لبنان",
} as const;

// Completion and verification (increment 4c).
export const SECTION_LABELS = {
  personal: "المعلومات الشخصية",
  education: "الوضع العلمي والأكاديمي",
  residence: "بيانات السكن",
  employment: "الوضع المهني",
  health: "الوضع الصحي",
  emergency: "جهات الاتصال في الطوارئ",
  scouting: "المعلومات الكشفية",
  leadership: "معلومات قيادية",
  general: "معلومات عامة",
} as const;

export const SECTION_STATUS_LABELS = { PENDING: "بانتظار التحقّق", VERIFIED: "تمّ التحقّق", CHANGES_REQUESTED: "مطلوب تعديل" } as const;

export const REVIEW_DECISION_LABELS = { VERIFIED: "تحقّق منه", CHANGES_REQUESTED: "طلب تعديلًا" } as const;

export const RESPONSE_STATE_LABELS = { UNKNOWN: "غير معروف", NOT_APPLICABLE: "لا ينطبق" } as const;

// Configurable profile (increment 4d).
export const FIELD_TYPE_LABELS = {
  TEXT: "نص قصير",
  LONG_TEXT: "نص طويل",
  INTEGER: "عدد صحيح",
  DECIMAL: "عدد عشري",
  DATE: "تاريخ",
  DATETIME: "تاريخ ووقت",
  PHONE: "رقم هاتف",
  EMAIL: "بريد إلكتروني",
  URL: "رابط",
  ANSWER: "نعم / لا",
  SINGLE_SELECT: "اختيار واحد",
  MULTI_SELECT: "اختيار متعدّد",
  RECORDS: "بنود (قسم متعدّد البنود)",
  FILE: "ملف (وثائق تُرفع)",
} as const;

export const SENSITIVITY_LABELS = { GENERAL: "عامة", PERSONAL: "شخصية", RESTRICTED: "مقيّدة", HEALTH: "صحية" } as const;

// ---------------------------------------------------------------- documents (increment 5a)

export const DOCUMENT_CATEGORY_LABELS = {
  IDENTITY_BUNDLE: "الهوية وإخراج القيد والإقامة",
  SCOUTING_DEGREE: "شهادة درجة كشفية",
  LEADERSHIP_DEGREE: "شهادة درجة قيادية",
  TRAINING_CERTIFICATE: "شهادة دورة تدريبية",
  STUDY_CERTIFICATE: "شهادة دراسة",
  APPOINTMENT: "قرار تكليف",
  MEDICAL: "وثيقة طبية",
  OTHER_OFFICIAL: "وثيقة رسمية أخرى",
} as const;

/** Who sees a document: the class of its data (02 §6). */
export const DOCUMENT_CLASS_LABELS = {
  PERSONAL: "شخصية: من يطّلع على البيانات الشخصية",
  RESTRICTED: "مقيّدة: من يطّلع على البيانات المقيّدة",
  HEALTH: "صحية: أصحاب الصلاحيات الصحية فقط",
} as const;

/** PENDING: since 14b every new document stays so (nobody reviews them); only those reviewed before show VERIFIED or REJECTED. */
export const DOCUMENT_STATUS_LABELS = { PENDING: "مرفوعة", VERIFIED: "موثّقة", REJECTED: "مرفوضة" } as const;

/** A file field's state, from its current documents (increment 5b). */
export const FILE_FIELD_STATE_LABELS = {
  none: "لا وثيقة",
  pending: "مرفوعة", // since 14b nobody reviews documents: an uploaded one stays "pending"
  verified: "موثّقة",
  rejected: "مرفوضة: تُرفع نسخة أخرى",
} as const;

export const DOCUMENT_STATE_LABELS = {
  current: "حالية",
  replaced: "استُبدلت بنسخة أحدث",
  withdrawn: "سُحبت",
  purged: "أُتلف ملفّها",
} as const;

export const OPERATOR_LABELS = {
  EQUALS: "يساوي",
  NOT_EQUALS: "لا يساوي",
  IN: "أحد الخيارات",
  IS_ANSWERED: "مُجاب عنه",
  IS_YES: "الإجابة «نعم»",
  IS_NO: "الإجابة «لا»",
} as const;

export const SCHEMA_STATUS_LABELS = { DRAFT: "مسودّة", PUBLISHED: "منشورة", SUPERSEDED: "سابقة" } as const;

export const HEALTH_QUESTIONS = [
  { key: "chronicDiseases", label: "أمراض مزمنة" },
  { key: "medicalGlasses", label: "نظّارات طبّية" },
  { key: "surgery", label: "عمليات جراحية سابقة" },
  { key: "regularMedication", label: "أدوية بشكل دائم" },
  { key: "medicationAllergies", label: "حساسية من أدوية" },
] as const;

export const VACCINES = [
  { key: "tripleVaccine", label: "اللقاح الثلاثي" },
  { key: "polioVaccine", label: "لقاح شلل الأطفال" },
  { key: "otherVaccines", label: "لقاحات أخرى" },
] as const;

/** Every health question, in the form's order. */
export const HEALTH_FIELD_LABELS = {
  bloodType: "فئة الدم",
  ...(Object.fromEntries([...VACCINES, ...HEALTH_QUESTIONS].map((q) => [q.key, q.label])) as Record<
    (typeof VACCINES)[number]["key"] | (typeof HEALTH_QUESTIONS)[number]["key"],
    string
  >),
} as const;

/** The outcome of a proposed health edit (increment 12a2). */
export const HEALTH_CHANGE_STATUS_LABELS = {
  WAITING: "بانتظار الموافقة",
  APPROVED: "وُوفق عليه",
  REFUSED: "رُفض",
  WITHDRAWN: "سُحب",
  REPLACED: "حلّ محلّه تعديل أحدث",
} as const;

/** The access of a current appointment (12-offices.md §4), beside it. */
export const OFFICE_ACCESS_LABELS = {
  NONE: "بلا صلاحيات في البوابة",
  NO_ACCOUNT: "لا حساب له",
  WAITING: "صلاحياتها بانتظار التأكيد",
  LATER: "تسري صلاحياتها يوم البدء",
  LIVE: "صلاحياتها سارية",
} as const;

/** The permission catalog, grouped and named for the roles screen (04-authorization §2). */
export const PERMISSION_GROUPS: { label: string; permissions: { key: string; label: string }[] }[] = [
  {
    label: "عام",
    permissions: [
      { key: "dashboard.view", label: "عرض لوحة السجلّ" },
      { key: "reports.view", label: "عرض التقارير" },
      { key: "reports.export", label: "تصدير التقارير" },
    ],
  },
  {
    label: "بيانات الأعضاء",
    permissions: [
      { key: "members.read", label: "عرض البيانات العامة للأعضاء" },
      { key: "members.write", label: "تعديل البيانات العامة" },
      { key: "members.personal.read", label: "عرض البيانات الشخصية (تاريخ الميلاد، التواصل)" },
      { key: "members.personal.write", label: "تعديل البيانات الشخصية" },
      { key: "members.restricted.read", label: "عرض البيانات المقيّدة" },
      { key: "members.restricted.write", label: "تعديل البيانات المقيّدة" },
    ],
  },
  {
    label: "إدارة العضوية",
    permissions: [
      { key: "members.create", label: "تسجيل أعضاء جدد" },
      { key: "members.status", label: "تغيير حالة العضوية والنشاط" },
      { key: "members.archive", label: "أرشفة الأعضاء" },
      { key: "members.export", label: "تصدير بيانات الأعضاء" },
      { key: "members.former.read", label: "عرض الأعضاء السابقين (في الفوج: من انتهت عضويتهم؛ في الوحدة أو المجموعة: من تركها)" },
      { key: "members.former.manage", label: "إدارة رؤية الأعضاء السابقين" },
    ],
  },
  {
    label: "الوحدات والمهامّ",
    permissions: [
      { key: "placement.manage", label: "الانتساب إلى الوحدات والمجموعات والنقل" },
      { key: "groups.manage", label: "إنشاء المجموعات وتعديلها وأرشفتها" },
      { key: "positions.manage", label: "إدارة قائمة المهامّ" },
      { key: "appointments.manage", label: "التكليف بالمهامّ وإنهاؤه" },
      { key: "records.write", label: "تسجيل الشارات والدورات" },
      { key: "courses.write", label: "الدورات والدراسات ومن شارك فيها (قائد التدريب)" },
      { key: "offices.manage", label: "ضبط صلاحيات المهامّ في مستواه" },
    ],
  },
  {
    label: "الوثائق والطلبات",
    permissions: [
      { key: "documents.upload", label: "رفع الوثائق" },
      { key: "applications.read", label: "عرض طلبات الانتساب" },
      { key: "applications.process", label: "معالجة طلبات الانتساب" },
    ],
  },
  {
    label: "أمانة السرّ",
    permissions: [
      { key: "letters.read", label: "الاطّلاع على الصادر والوارد في مستواه" },
      { key: "letters.oversee", label: "الاطّلاع على الصادر والوارد في المستويات التي تحته أيضًا" },
      { key: "letters.manage", label: "تسجيل الصادر والوارد في مستواه" },
      { key: "meetings.read", label: "الاطّلاع على محاضر الجلسات في مستواه" },
      { key: "meetings.oversee", label: "الاطّلاع على محاضر الجلسات في المستويات التي تحته أيضًا" },
      { key: "meetings.manage", label: "كتابة محاضر الجلسات ورفع ملفّاتها وإقفالها ومتابعتها في مستواه" },
    ],
  },
  {
    label: "أمانة الصندوق",
    permissions: [
      { key: "funds.read", label: "الاطّلاع على صندوق مستواه" },
      { key: "funds.oversee", label: "الاطّلاع على صناديق المستويات التي تحته أيضًا" },
      { key: "funds.manage", label: "تسجيل قيود صندوق مستواه وفواتيرها" },
      { key: "funds.audit", label: "تدقيق صناديق الوحدات والمجموعات (أمين صندوق الفوج)" },
    ],
  },
  {
    label: "أمانة التجهيزات",
    permissions: [
      { key: "equipment.read", label: "الاطّلاع على مخزن مستواه" },
      { key: "equipment.oversee", label: "الاطّلاع على مخازن المستويات التي تحته أيضًا" },
      { key: "equipment.manage", label: "أغراض مخزن مستواه وإعارتها وجردها" },
    ],
  },
  {
    label: "الأنشطة والشارات",
    permissions: [
      { key: "activities.manage", label: "إدارة الأنشطة" },
      { key: "attendance.record", label: "تسجيل الحضور" },
      { key: "badges.manage", label: "شارات الأعضاء (التسجيل والمنح والتعديل والإزالة)" },
    ],
  },
  {
    label: "الإعدادات",
    permissions: [
      { key: "reference-data.manage", label: "البيانات المرجعية (المراحل، جنس الوحدة)" },
      { key: "profile-config.edit", label: "تعديل استمارة الملف" },
      { key: "profile-config.publish", label: "نشر استمارة الملف" },
      { key: "imports.run", label: "استيراد البيانات" },
    ],
  },
  {
    label: "الحسابات والموقع",
    permissions: [
      { key: "users.manage", label: "إدارة الحسابات ومنح الأدوار" },
      { key: "roles.manage", label: "إدارة الأدوار وصلاحياتها" },
      { key: "audit.read", label: "عرض سجلّ العمليات" },
      { key: "site.content", label: "تعديل محتوى الموقع العامّ" },
    ],
  },
];

export const formatDay = (d: Date | string | null | undefined): string => {
  if (!d) return "";
  const date = typeof d === "string" ? new Date(d) : d;
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
};

export const formatDateTime = (d: Date | string | null | undefined): string => {
  if (!d) return "";
  const date = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ar-LB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Beirut",
    numberingSystem: "latn",
  }).format(date);
};

/**
 * The member categories a section or field is asked of (13c), in words: the
 * leaders, then the stages by their names. Empty: everyone.
 */
export function formCategoriesLabel(categories: { kind: "STAGE" | "LEADERS"; stageId: string | null }[], stages: { id: string; labelAr: string }[]): string {
  return categories.map((c) => (c.kind === "LEADERS" ? "القادة" : (stages.find((s) => s.id === c.stageId)?.labelAr ?? "مرحلة"))).join("، ");
}
