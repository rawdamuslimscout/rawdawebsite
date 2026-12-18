import { revalidatePath } from "next/cache";
import { getSessionUserId } from "@/lib/session";
import { friendlyMessage } from "@/lib/errors";
import { RegistryError, type Actor } from "@/modules/registry";
import type { ActionResult } from "./types";

/**
 * The one way a registry server action runs: the actor comes from the
 * verified session (never from the form), the service decides what is
 * allowed, and any refusal comes back as an Arabic sentence for a toast.
 * Pages are re-rendered (revalidatePath) only after a successful change.
 */

const SESSION_ENDED = "انتهت جلسة الدخول. حدّث الصفحة وسجّل الدخول من جديد.";
const FAILED = "تعذّر حفظ التغيير. حاول مجددًا بعد قليل.";

const FIELD_LABELS: Record<string, string> = {
  fullName: "الاسم الكامل",
  gender: "الجنس",
  dateOfBirth: "تاريخ الميلاد",
  associationNumber: "رقم الجمعية",
  effectiveOn: "تاريخ السريان",
  startDate: "تاريخ البدء",
  date: "التاريخ",
  reason: "السبب",
  endReason: "سبب الانتهاء",
  unitId: "الوحدة",
  toUnitId: "الوحدة",
  // Accepting a join application and its fee (9b); a stage's ages (D110).
  joinedOn: "يوم الانتساب",
  paidOn: "تاريخ الدفع",
  fromAge: "من سنّ",
  untilAge: "حتّى سنّ",
  groupId: "المجموعة",
  positionId: "المهمة",
  name: "الاسم",
  description: "الوصف",
  titleAr: "الاسم",
  maxHolders: "الحدّ الأقصى للمكلّفين",
  order: "الترتيب",
  username: "اسم المستخدم",
  displayName: "الاسم الظاهر",
  email: "البريد الإلكتروني",
  password: "كلمة المرور",
  roleId: "الدور",
  scopeType: "النطاق",
  nameAr: "الاسم",
  scopeTypes: "النطاقات",
  note: "الملاحظة",
  notes: "الملاحظات",
  appointingAuthority: "الجهة المكلِّفة",
  appointmentRef: "رقم قرار التكليف",
  // Profile sections
  placeOfBirth: "مكان الولادة",
  maritalStatus: "الوضع العائلي",
  personalPhone: "رقم الهاتف الشخصي",
  personalPhoneSource: "صاحب الرقم",
  isEmployed: "هل يعمل حاليًا",
  motherMaidenName: "اسم الأم الثلاثي قبل الزواج",
  fatherPhone: "رقم هاتف الأب",
  motherPhone: "رقم هاتف الأم",
  nationalityId: "الجنسية",
  nationalityOther: "اسم الجنسية",
  civilRegistryNumber: "رقم السجل",
  civilRegistryPlace: "محل السجل",
  addressType: "نوع العنوان",
  governorateId: "المحافظة",
  district: "المنطقة / القضاء",
  neighborhood: "الحي",
  street: "الشارع",
  building: "البناية",
  floor: "الطابق",
  landline: "الهاتف الأرضي",
  endDate: "تاريخ الانتهاء",
  institutionName: "اسم المؤسسة التعليمية",
  institutionTypeId: "نوع المؤسسة",
  currentLevel: "المستوى / الصف",
  specialization: "الاختصاص",
  qualificationTypeId: "الشهادة",
  graduationStatus: "حالة التخرّج",
  graduationDate: "تاريخ التخرّج",
  employerName: "اسم المؤسسة",
  employerAddress: "عنوان المؤسسة",
  employerPhone: "هاتف المؤسسة",
  jobTitleId: "المسمّى الوظيفي",
  jobTitleOther: "المسمّى الوظيفي (أخرى)",
  jobCategory: "فئة الوظيفة",
  employmentType: "الوضع الوظيفي",
  scheduleStart: "بداية الدوام",
  scheduleEnd: "نهاية الدوام",
  scheduleNote: "وصف الدوام",
  workdays: "أيام العمل",
  relationship: "صلة القرابة",
  phone: "رقم الهاتف",
  altPhone: "رقم بديل",
  bloodType: "فئة الدم",
  tripleVaccine: "اللقاح الثلاثي",
  polioVaccine: "لقاح شلل الأطفال",
  otherVaccines: "اللقاحات الأخرى",
  chronicDiseases: "الأمراض المزمنة",
  chronicDiseasesDetails: "تفاصيل الأمراض المزمنة",
  medicalGlasses: "النظّارات الطبّية",
  medicalGlassesDetails: "تفاصيل النظّارات الطبّية",
  surgery: "العمليات الجراحية",
  surgeryDetails: "تفاصيل العمليات الجراحية",
  regularMedication: "الأدوية الدائمة",
  regularMedicationDetails: "تفاصيل الأدوية الدائمة",
  medicationAllergies: "الحساسية من الأدوية",
  medicationAllergiesDetails: "تفاصيل الحساسية من الأدوية",
  // Scouting profile (sections 6–8)
  firstScoutingDate: "تاريخ أول انتساب للحركة الكشفية",
  associationJoinDate: "تاريخ الانتساب لجمعية الكشاف المسلم",
  previousTroopId: "الفوج السابق / الأصلي",
  previousTroopOther: "اسم الفوج",
  rankId: "الرتبة",
  stageId: "المرحلة",
  attainedOn: "تاريخ التكريس",
  certificationRef: "مرجع التكريس",
  degreeTypeId: "الدرجة",
  awardedOn: "تاريخ النيل",
  certificateRef: "رقم الشهادة",
  issuingAuthority: "الجهة المانحة",
  courseId: "الدورة",
  course: "بيانات الدورة الجديدة",
  studyId: "الدراسة",
  study: "بيانات الدراسة الجديدة",
  completion: "الإنجاز",
  level: "المستوى",
  track: "المستوى",
  organizerName: "الجهة المنظِّمة",
  leaderName: "القائد",
  location: "المكان",
  trainerQualification: "المؤهّل التدريبي",
  year: "سنة الانعقاد",
  typeId: "الدورة أو الدراسة",
  newName: "الاسم الجديد",
  newTrack: "مستوى الدراسة",
  levelId: "الشارة",
  studyParticipationId: "الدراسة المرتبطة",
  bodyId: "الهيئة",
  scopeName: "النطاق",
  title: "المسمّى",
  relatedActivity: "النشاط المرتبط",
  languageIds: "اللغات",
  others: "الأسماء الأخرى",
  hobbies: "الهوايات",
  // Activities and attendance (increment 7a)
  startTime: "وقت البدء",
  endTime: "وقت الانتهاء",
  day: "اليوم",
  entries: "لائحة الحضور",
  unitIds: "الوحدات المعنية",
  labelAr: "الاسم",
  // The badge catalogue (increment 8a)
  introAr: "المقدّمة",
  notesAr: "الملاحظات",
  passCount: "عدد المتطلبات المطلوب",
  textAr: "نصّ المتطلب",
  items: "البنود",
  // Members' badges (increment 8b)
  badgeId: "الشارة",
  chosenOn: "تاريخ الاختيار",
  earnedOn: "تاريخ الحصول",
  stoppedOn: "تاريخ التوقّف",
  presentedOn: "تاريخ التسليم",
  presentedAt: "مناسبة التسليم",
  passedOn: "تاريخ الاجتياز",
  examiner: "الفاحص",
  simplifiedNote: "كيف بُسِّط",
  requirementIds: "المتطلبات",
  memberBadgeIds: "الشارات",
  // Join applications (increment 9a)
  to: "المرحلة الجديدة",
  kind: "النوع",
  text: "الملاحظة",
  fillerName: "اسم من ملأ الطلب",
  fillerRelation: "صلته بالمنتسب",
  fillerRelationOther: "الصلة",
  fillerPhone: "هاتف من ملأ الطلب",
  heardFrom: "كيف عرفوا بالفوج",
  isRawdaPupil: "تلميذ في مدرسة روضة الفيحاء",
  school: "المدرسة",
  schoolClass: "الصفّ",
  scoutingSinceYear: "منذ سنة",
  relativesInTroop: "الأقارب أو الأصدقاء في الفوج",
  isOpen: "حالة النموذج",
  replyDays: "مدّة الردّ",
  closedMessage: "رسالة النموذج المغلق",
  // The secretariat's letters (increment 12b1)
  subject: "الموضوع",
  party: "المرسِل أو المرسَل إليه",
  senderNumber: "رقم صادرها",
  decision: "القرار",
  decisionNote: "توضيح القرار",
  first: "الرقم الذي يبدأ منه الترقيم",
  // The councils' meetings and minutes (increment 12b2)
  topics: "المواضيع",
  chair: "رئيس الجلسة",
  guests: "حضرها أيضًا",
  number: "رقم المحضر",
  previousRemarks: "الملاحظات على المحضر السابق",
  assignee: "المكلَّف",
  dueDate: "الموعد",
  doneOn: "تاريخ التنفيذ",
  doneNote: "الملاحظة",
  // The treasury's cash books (increment 12c1)
  amount: "المبلغ",
  currency: "العملة",
  direction: "داخل أو خارج",
  activityId: "النشاط",
  throughDate: "تاريخ التدقيق",
  serial: "المتسلسل",
  // The dues and the handovers (increment 12c2)
  start: "تاريخ البداية",
  places: "من يشملهم الاشتراك",
  collector: "من يجمعه",
  frequency: "الدورية",
  percent: "نسبة الإعفاء",
  fromDate: "من",
  untilDate: "حتى",
  period: "الفترة",
  planId: "الاشتراك",
  siblingAmount: "مبلغ العنصر من الأخ الثاني",
  councilAmount: "مبلغ عضو المجلس",
  councilSiblingAmount: "مبلغ عضو المجلس من الأخ الثاني",
  siblingsFreeFrom: "يُعفى من الأخ",
  councilSiblingsFreeFrom: "يُعفى من الأخ إن كانوا من المجالس",
  siblingId: "الأخ أو الأخت",
  // The stores (increment 12d)
  quantity: "الكمّية",
  condition: "الحالة",
  unitValue: "قيمة القطعة",
  source: "المصدر",
  sourceNote: "من أين أو ممّن",
  borrowerKind: "المستعير",
  memberId: "العضو",
  borrowerPlace: "المستوى المستعير",
  borrowerName: "اسم المستعير",
  lentOn: "يوم الإعارة",
  dueOn: "موعد الإرجاع",
  returnedOn: "يوم الرجوع",
  lines: "الأصناف",
};

function invalidMessage(fields: string[]): string {
  const names = [...new Set(fields.map((f) => FIELD_LABELS[f.split(".")[0]] ?? null).filter((x): x is string => !!x))];
  return names.length ? `تحقّق من: ${names.join("، ")}.` : "بعض البيانات المدخلة غير صحيحة.";
}

export async function registryAction<T = undefined>(
  fn: (actor: Actor) => Promise<T>,
  options: { revalidate?: string[] } = {},
): Promise<ActionResult<T>> {
  const userId = await getSessionUserId();
  if (!userId) return { ok: false, error: SESSION_ENDED };
  try {
    const data = await fn({ userId });
    for (const path of options.revalidate ?? []) revalidatePath(path);
    return { ok: true, data };
  } catch (err) {
    if (err instanceof RegistryError) {
      return { ok: false, error: err.code === "INVALID_INPUT" ? invalidMessage(err.fields) : err.message };
    }
    console.error("[registry] action failed", err instanceof Error ? err.message : err);
    return { ok: false, error: friendlyMessage(err, FAILED) };
  }
}

/** Form helpers: every value arrives as text; the services validate it. */
export const text = (form: FormData, name: string): string => {
  const v = form.get(name);
  return typeof v === "string" ? v : "";
};
export const optionalText = (form: FormData, name: string): string | undefined => {
  const v = form.get(name);
  return typeof v === "string" ? v : undefined;
};
export const nullableText = (form: FormData, name: string): string | null => {
  const v = text(form, name).trim();
  return v ? v : null;
};
export const optionalNumber = (form: FormData, name: string): number | null => {
  const v = text(form, name).trim();
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : Number.NaN;
};
