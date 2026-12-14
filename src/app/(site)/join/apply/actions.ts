"use server";

import { headers } from "next/headers";
import { audit } from "@/lib/audit";
import { friendlyMessage } from "@/lib/errors";
import { checkFormToken, issueFormToken, JOIN_FORM_PURPOSE } from "@/lib/form-token";
import { rateLimit } from "@/lib/rate-limit";
import { clientIpFromHeaders } from "@/lib/request";
import { receiveJoinApplication, RegistryError, type JoinFormInput } from "@/modules/registry";
import { toE164 } from "@/modules/registry/phone";
import { MAX_CHILDREN } from "@/modules/registry/join-rules";

/*
 * The website's join form (increment 9a, 09 §7–8). Public: no account. Before
 * anything reaches the database: a hidden field people leave empty, a signed
 * time the page was served (a form sent within seconds is refused), and rate
 * limits per connection and per parent's phone. The connection's limit is
 * generous: mobile carriers and a school's network put many families behind
 * one address; the phone's limit is the one that stops repeats. The
 * connection's address is used for the limits and kept only with blocked
 * attempts, never with an application. The answer is "received" and a reference, or what to correct:
 * never whether a child or a phone is already known.
 */

export type JoinSubmitResult =
  | { ok: true; reference: string; replyDays: number }
  | { ok: false; error: string; fields?: string[]; token?: string };

const FAILED = "تعذّر إرسال الطلب. أعيدوا المحاولة بعد قليل، أو تواصلوا معنا عبر واتساب.";

const LABELS: Record<string, string> = {
  fillerName: "اسمكم",
  fillerRelation: "صلتكم بالمنتسب",
  fillerRelationOther: "صلتكم بالمنتسب",
  fillerPhone: "رقم هاتفكم",
  fatherPhone: "هاتف الأب",
  motherPhone: "هاتف الأمّ",
  governorateId: "المحافظة",
  district: "القضاء أو المنطقة",
  heardFrom: "كيف عرفتم بالفوج",
  notes: "الملاحظات",
  declaration: "الإقرار",
  children: "بيانات المنتسبين",
  fullName: "الاسم الثلاثي",
  gender: "الجنس",
  dateOfBirth: "تاريخ الميلاد",
  isRawdaPupil: "تلميذ في مدرسة روضة الفيحاء",
  school: "المدرسة",
  schoolClass: "الصفّ",
  previousTroopId: "الانتساب السابق إلى الكشافة",
  previousTroopOther: "اسم الفوج السابق",
  scoutingSinceYear: "سنة الانتساب إلى الكشافة",
  relativesInTroop: "الأقارب أو الأصدقاء في الفوج",
};

/** "children.1.dateOfBirth" → «تاريخ الميلاد (المنتسب 2)». */
function fieldLabel(path: string): string | null {
  const child = /^children\.(\d+)\.(\w+)/.exec(path);
  if (child) {
    const label = LABELS[child[2]];
    return label ? `${label} (المنتسب ${Number(child[1]) + 1})` : null;
  }
  return LABELS[path.split(".")[0]] ?? null;
}

const text = (form: FormData, name: string) => {
  const v = form.get(name);
  return typeof v === "string" ? v : "";
};
const optional = (form: FormData, name: string) => text(form, name).trim() || undefined;
const yesNo = (form: FormData, name: string) => (text(form, name) === "yes" ? true : text(form, name) === "no" ? false : undefined);
const number = (form: FormData, name: string) => {
  const v = text(form, name).trim();
  return v ? Number(v) : undefined;
};

/** The form's values as the service reads them; the service validates every one. */
function readForm(form: FormData): JoinFormInput {
  const count = Math.min(MAX_CHILDREN, Math.max(1, Number(text(form, "childCount")) || 1));
  const children = Array.from({ length: count }, (_, i) => ({
    fullName: text(form, `c${i}_fullName`),
    gender: text(form, `c${i}_gender`),
    dateOfBirth: text(form, `c${i}_dateOfBirth`),
    isRawdaPupil: yesNo(form, `c${i}_isRawdaPupil`),
    school: optional(form, `c${i}_school`),
    schoolClass: optional(form, `c${i}_schoolClass`),
    previousTroopId: optional(form, `c${i}_previousTroopId`),
    previousTroopOther: optional(form, `c${i}_previousTroopOther`),
    scoutingSinceYear: number(form, `c${i}_scoutingSinceYear`),
    relativesInTroop: optional(form, `c${i}_relativesInTroop`),
  }));
  const relation = text(form, "fillerRelation");
  return {
    fillerName: text(form, "fillerName"),
    fillerRelation: relation,
    fillerRelationOther: optional(form, "fillerRelationOther"),
    // The father or mother filling it gives their number as the parent's.
    fillerPhone: relation === "FATHER" || relation === "MOTHER" ? undefined : optional(form, "fillerPhone"),
    fatherPhone: optional(form, "fatherPhone"),
    motherPhone: optional(form, "motherPhone"),
    governorateId: optional(form, "governorateId"),
    district: optional(form, "district"),
    heardFrom: optional(form, "heardFrom"),
    notes: optional(form, "notes"),
    declaration: text(form, "declaration") === "on",
    children,
  } as unknown as JoinFormInput;
}

export async function submitJoinAction(form: FormData): Promise<JoinSubmitResult> {
  const h = await headers();
  const ip = clientIpFromHeaders((name) => h.get(name) ?? undefined);

  // A field people never see: only automated senders fill it.
  if (text(form, "website").trim()) {
    await audit({ action: "application.blocked", ip, meta: { reason: "hidden_field" } });
    return { ok: false, error: FAILED };
  }
  const timing = checkFormToken(JOIN_FORM_PURPOSE, text(form, "t"));
  if (timing === "too-fast") {
    return { ok: false, error: "أُرسل النموذج بسرعة كبيرة. راجعوا البيانات، ثمّ أرسلوه من جديد بعد ثوانٍ." };
  }
  if (timing !== "ok") {
    // A page left open for hours, or a copied form: a fresh token, nothing typed is lost.
    return { ok: false, error: "مرّ وقت طويل على فتح الصفحة. اضغطوا «إرسال الطلب» مرّة أخرى.", token: issueFormToken(JOIN_FORM_PURPOSE) };
  }

  const fromConnection = await rateLimit(`join:ip:${ip}`, 20, 60 * 60);
  if (!fromConnection.allowed) {
    await audit({ action: "application.blocked", ip, meta: { reason: "rate_limit" } });
    return { ok: false, error: "أُرسلت طلبات كثيرة من هذا الاتصال. أعيدوا المحاولة بعد ساعة، أو تواصلوا معنا عبر واتساب." };
  }
  const input = readForm(form);
  for (const phone of [input.fatherPhone, input.motherPhone]) {
    const e164 = phone ? toE164(phone) : null;
    if (!e164) continue;
    const perPhone = await rateLimit(`join:phone:${e164}`, 5, 24 * 60 * 60);
    if (!perPhone.allowed) {
      await audit({ action: "application.blocked", ip, meta: { reason: "phone_limit" } });
      return { ok: false, error: "وصلتنا طلبات كثيرة بهذا الرقم اليوم. سنتواصل معكم، أو راسلونا عبر واتساب." };
    }
  }

  try {
    const result = await receiveJoinApplication(input);
    return { ok: true, ...result };
  } catch (err) {
    if (err instanceof RegistryError) {
      if (err.code === "INVALID_INPUT") {
        const names = [...new Set(err.fields.map(fieldLabel).filter((x): x is string => !!x))];
        return { ok: false, fields: err.fields, error: names.length ? `تحقّقوا من: ${names.join("، ")}.` : "بعض البيانات غير صحيحة." };
      }
      return { ok: false, fields: err.fields, error: err.message };
    }
    console.error("[join] failed", err instanceof Error ? err.message : err);
    return { ok: false, error: friendlyMessage(err, FAILED) };
  }
}
