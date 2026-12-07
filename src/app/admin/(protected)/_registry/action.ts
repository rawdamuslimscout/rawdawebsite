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
  nameAr: "اسم الدور",
  scopeTypes: "النطاقات",
  note: "الملاحظة",
  notes: "الملاحظات",
  appointingAuthority: "الجهة المكلِّفة",
  appointmentRef: "رقم قرار التكليف",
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
