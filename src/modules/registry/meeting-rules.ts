/**
 * The councils' meetings and minutes (increment 12b2, D119): the names, the
 * dates and the small rules the forms, the pages and the services share. No
 * I/O, safe in the browser.
 */

export const MEETING_STATES = ["PLANNED", "DRAFT", "CLOSED", "APPROVED"] as const;
export type MeetingStateKey = (typeof MEETING_STATES)[number];
/**
 * APPROVED is the final state: minutes closed by their secretary (D120, no
 * leader's approval). CLOSED alone is left only by minutes closed before D120.
 */
export const MEETING_STATE_LABELS: Record<MeetingStateKey, string> = {
  PLANNED: "لم تُعقد بعد",
  DRAFT: "قيد الكتابة",
  CLOSED: "لم يكتمل إقفاله",
  APPROVED: "مُقفَل",
};

export const MEETING_ITEM_KINDS = ["TOPIC", "DECISION", "TASK", "ACTIVITY"] as const;
export type MeetingItemKindKey = (typeof MEETING_ITEM_KINDS)[number];
/** The book's headings (page 38). */
export const MEETING_ITEM_LABELS: Record<MeetingItemKindKey, string> = {
  TOPIC: "المواضيع المطروحة",
  DECISION: "المقرّرات",
  TASK: "التكليفات",
  ACTIVITY: "نشاطات مقرّرة",
};

export const MEETING_PRESENCES = ["PRESENT", "EXCUSED", "ABSENT"] as const;
export type MeetingPresenceKey = (typeof MEETING_PRESENCES)[number];
export const MEETING_PRESENCE_LABELS: Record<MeetingPresenceKey, string> = { PRESENT: "حاضر", EXCUSED: "معتذر", ABSENT: "غائب بلا عذر" };

/** The minutes' number, «5/2026»; a meeting not held yet has none. */
export const minutesNumber = (m: { number: number | null; year: number }) => (m.number === null ? null : `${m.number}/${m.year}`);

type Body = { level: "TROOP" | "UNIT" | "GROUP"; title: string; stage: string | null };

/** The council of a cubs' unit is «مجلس الصخرة»: its leaders from بالو up, and all its offices; not كا (the user, 2026-12-17; D120). */
export const ROCK_COUNCIL_STAGE = "cubs";
/** بالو, in a cubs' unit: the lowest rank that sits in «مجلس الصخرة» (كا, below it, does not). */
export const ROCK_COUNCIL_FROM = "assistant_moaawen";
export const isRockCouncil = (body: Pick<Body, "level" | "stage">) => body.level === "UNIT" && body.stage === ROCK_COUNCIL_STAGE;

/**
 * Whose meeting it is: «مجلس الفوج», «مجلس فرقة عمر», «مجلس الصخرة (قطيع
 * النمر)», and a group's under its own name: the whole of it is its council.
 */
export const bodyTitle = (body: Body) => (body.level === "GROUP" ? body.title : isRockCouncil(body) ? `مجلس الصخرة (${body.title})` : `مجلس ${body.title}`);

/** Who sits in it, as the pages say it (meetings.ts bodyMembers). */
export const bodyMembersLabel = (body: Body) =>
  body.level === "GROUP" ? "أعضاء المجموعة كلّهم" : isRockCouncil(body) ? "القادة من بالو فما فوق، والأمناء وأعضاء المجلس" : "أصحاب المهامّ وأعضاء المجلس";

/** Lines in one go: each non-empty line is one. */
export const splitLines = (text: string) =>
  text
    .split(/\r?\n/)
    // What people put in front of a list's lines, theirs to number.
    .map((line) => line.replace(/^\s*(?:[-–—•*]|\d{1,2}[.)\-])\s+/, "").trim())
    .filter(Boolean);

export const MAX_ITEMS_AT_ONCE = 50;
export const MAX_ITEMS = 300;

// =================================================================== dates

const gregorian = new Intl.DateTimeFormat("ar-LB-u-nu-latn", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const weekday = new Intl.DateTimeFormat("ar-LB-u-nu-latn", { weekday: "long", timeZone: "UTC" });
const hijri = new Intl.DateTimeFormat("ar-SA-u-ca-islamic-umalqura-nu-latn", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** «الأربعاء» and «16 كانون الأول 2026» of a calendar day (UTC midnight, as a @db.Date is read). */
export const weekdayOf = (day: Date) => weekday.format(day);
export const longDate = (day: Date) => gregorian.format(day);

/**
 * The Hijri date, «7 رجب 1448 هـ»: Umm al-Qura's, moved by a day at most when
 * the month began earlier or later here (D115, question 12).
 */
export function hijriDate(day: Date, offset = 0): string {
  const parts = hijri.formatToParts(new Date(day.getTime() + offset * 86_400_000));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("day")} ${part("month")} ${part("year")} هـ`;
}

export const addDays = (day: Date, days: number) => new Date(day.getTime() + days * 86_400_000);

// =============================================================== invitation

/**
 * The invitation, ready to paste into WhatsApp: the system sends nothing
 * itself (D28). What is missing is left out, never guessed.
 */
export function invitationText(m: {
  body: string;
  group: boolean;
  date: Date;
  hijriOffset: number;
  startTime: string;
  location: string;
  topics: readonly string[];
  invited: readonly string[];
  secretary: string;
}): string {
  const when = `يوم ${weekdayOf(m.date)} ${longDate(m.date)} (${hijriDate(m.date, m.hijriOffset)})${m.startTime ? `، الساعة ${m.startTime}` : ""}`;
  return [
    "السلام عليكم ورحمة الله وبركاته",
    "",
    `${m.group ? `يُدعى أعضاء ${m.body} إلى اجتماع` : `يُدعى أعضاء ${m.body} إلى جلسة`} ${when}${m.location ? `، في ${m.location}` : ""}.`,
    ...(m.topics.length ? ["", "المواضيع:", ...m.topics.map((t, i) => `${i + 1}. ${t.replace(/\s*\n\s*/g, " ")}`)] : []),
    ...(m.invited.length ? ["", "المدعوّون:", ...m.invited.map((name) => `- ${name}`)] : []),
    "",
    "يُرجى تأكيد الحضور أو الاعتذار.",
    ...(m.secretary ? [`أمين السرّ: ${m.secretary}`] : []),
  ].join("\n");
}

// ================================================================ follow-up

export type FollowUpState = "DONE" | "LATE" | "OPEN";

/** Where a line followed up stands today: late only once its day has passed. */
export const followUpState = (item: { dueDate: Date | null; doneOn: Date | null }, today: Date): FollowUpState =>
  item.doneOn ? "DONE" : item.dueDate && item.dueDate < today ? "LATE" : "OPEN";
