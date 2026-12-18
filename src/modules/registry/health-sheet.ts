import type { Answer, AttendanceStatus } from "@prisma/client";
import { evaluate, roleGrants } from "@/modules/access";
import { actorGrants, type Actor } from "./access";
import { activityScopes, activityVisible, beirutToday, placesOnDay, resolvedMembers } from "./activities";
import { expectedMembers } from "./activity-screens";
import { auditTx, idSchema, inTransaction, isoDay, parseInput } from "./common";
import { liveFields, loadConfig } from "./config";
import { fieldAccess } from "./custom-fields";
import { fail } from "./errors";
import { waitingQuestions } from "./health-edits";
import type { HealthField } from "./health-rules";
import { BLOOD_TYPE_LABELS } from "./labels";
import { formView } from "./form-view";

/**
 * An activity's health sheet (increment 10c; 10 §2 F1; D111 question 7 (أ);
 * D114). For one day of the activity: each member on it with their blood
 * type, chronic diseases, regular medication, medication allergies and
 * glasses, and their emergency contacts. On the screen and printed only:
 * there is no download of it, in any format.
 *
 * Who: those who read health data (members.health.read) and see the
 * activity; each member's line only if the reader reads that member's
 * health data, the others counted. The emergency contacts are personal
 * data (P): shown only to those who also read that member's personal data,
 * «غير متاح» otherwise.
 *
 * Each opening writes `member.health.read` per member shown, in the same
 * transaction and before anything is returned, as the member's health page
 * does (04 §5); a refusal writes nothing.
 */

/** The days of an activity, first to last (its sheet may be opened before it starts). */
export function activityDays(start: Date, end: Date | null): string[] {
  const days: string[] = [];
  for (let t = start.getTime(); t <= (end ?? start).getTime(); t += 86_400_000) days.push(isoDay(new Date(t)));
  return days;
}

/**
 * The day the sheet shows: the day asked for when it is one of the
 * activity's; otherwise today during the activity, its first day before it
 * and its last day after it.
 */
export function sheetDay(days: readonly string[], today: string, asked?: string): string {
  if (asked && days.includes(asked)) return asked;
  if (days.includes(today)) return today;
  return today < days[0] ? days[0] : days[days.length - 1];
}

/**
 * Whether a member is on a day's sheet. Expected that day (the attendance
 * sheet's rule, 07 §2), unless set apart (suspended, inactive, away) or
 * their membership has ended; once attendance is taken, those marked present
 * or late are on it (added by name included) and those marked absent or
 * excused are not.
 */
export function onHealthSheet(m: { expected: boolean; apart: boolean; ended: boolean; status: AttendanceStatus | null }): boolean {
  if (m.status === "PRESENT" || m.status === "LATE") return true;
  if (m.status === "ABSENT" || m.status === "EXCUSED") return false;
  return m.expected && !m.apart && !m.ended;
}

export type HealthAnswer = { text: string; flag: boolean } | null;

/** A yes/no answer with its details, as the sheet shows it; null when nothing was given. */
export function healthAnswer(answer: Answer, details: string | null): HealthAnswer {
  const more = details?.trim();
  switch (answer) {
    case "YES":
      return { text: more ? `نعم: ${more}` : "نعم", flag: true };
    case "NO":
      return { text: "لا", flag: false };
    case "UNKNOWN":
      return { text: "غير معروف", flag: false };
    default:
      return null;
  }
}

export type HealthLine = {
  memberId: string;
  fullName: string;
  memberCode: string;
  unit: string | null;
  group: string | null;
  /** On the day's attendance sheet by name, not expected there. */
  addedByName: boolean;
  /** The member's health section has been filled in at all. */
  filled: boolean;
  bloodType: string | null;
  chronicDiseases: HealthAnswer;
  regularMedication: HealthAnswer;
  medicationAllergies: HealthAnswer;
  medicalGlasses: HealthAnswer;
  /** The questions a proposed change waits for (increment 12a2): the answers above don't have it yet. */
  waiting: HealthField[];
  /** null: the reader may not read this member's personal data («غير متاح»). */
  contacts: string[] | null;
};

const LAST = "￿";

export async function getHealthSheet(actor: Actor, activityId: string, dayParam?: string) {
  const id = parseInput(idSchema, activityId);
  return inTransaction(async (tx) => {
    const grants = await actorGrants(tx, actor);
    if (!grants.grants.some((g) => roleGrants(g, "members.health.read"))) fail("FORBIDDEN");
    const scopes = await activityScopes(tx, grants);
    if (!scopes) fail("FORBIDDEN");
    const activity = await tx.scoutingActivity.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        level: true,
        unitId: true,
        groupId: true,
        startDate: true,
        endDate: true,
        startTime: true,
        endTime: true,
        location: true,
        cancelledAt: true,
        type: { select: { labelAr: true } },
        unit: { select: { id: true, title: true } },
        group: { select: { id: true, name: true } },
        units: { select: { unit: { select: { id: true, title: true } } } },
      },
    });
    if (!activity) fail("ACTIVITY_NOT_FOUND");
    if (!activityVisible(scopes, activity)) fail("FORBIDDEN");
    const user = await tx.user.findUnique({ where: { id: actor.userId }, select: { displayName: true } });
    const head = {
      id: activity.id,
      title: activity.title,
      level: activity.level,
      typeLabel: activity.type.labelAr,
      unit: activity.unit,
      group: activity.group,
      units: activity.units.map((u) => u.unit),
      startDate: activity.startDate,
      endDate: activity.endDate,
      startTime: activity.startTime,
      endTime: activity.endTime,
      location: activity.location,
      cancelled: activity.cancelledAt !== null,
    };
    const base = { activity: head, openedBy: user?.displayName ?? "", openedAt: new Date() };
    const config = await loadConfig(tx, "published");
    if (activity.cancelledAt) return { ...base, form: formView(config), days: [] as string[], day: null, lines: [] as HealthLine[], others: 0, apart: 0 };

    const days = activityDays(activity.startDate, activity.endDate);
    const dayKey = sheetDay(days, isoDay(beirutToday()), dayParam);
    const day = new Date(`${dayKey}T00:00:00.000Z`);
    const unitIds = activity.units.map((u) => u.unit.id);
    const expected = new Set(await expectedMembers(tx, activity, unitIds, day));
    const rows = await tx.attendanceRecord.findMany({
      where: { activityId: id, day, removedAt: null },
      select: { memberId: true, status: true, unitId: true, groupId: true },
    });
    const rowOf = new Map(rows.map((r) => [r.memberId, r]));
    const ids = [...new Set([...expected, ...rowOf.keys()])];
    const members = await resolvedMembers(tx, ids);

    const contactsField = liveFields(config).find((f) => f.key === "emergency.contacts") ?? null;
    const shown: string[] = [];
    let others = 0;
    let apart = 0;
    for (const memberId of ids) {
      const m = members.get(memberId);
      if (!m) continue;
      const row = rowOf.get(memberId);
      const ended = m.membershipStatus === "ENDED";
      const setApart = m.membershipStatus !== "ACTIVE" || m.activityStatus === "INACTIVE" || m.activityStatus === "AWAY";
      if (!onHealthSheet({ expected: expected.has(memberId), apart: setApart, ended, status: row?.status ?? null })) {
        if (!row && expected.has(memberId) && setApart && !ended) apart++;
        continue;
      }
      if (evaluate(grants, "members.health.read", m.target)) shown.push(memberId);
      else others++;
    }

    const places = await placesOnDay(tx, shown.filter((m) => !rowOf.has(m)), day, activity.groupId);
    const atOf = (memberId: string) => rowOf.get(memberId) ?? places.get(memberId) ?? { unitId: null, groupId: null };
    const readContacts = new Set(shown.filter((m) => contactsField !== null && fieldAccess(grants, members.get(m)!.target, contactsField, "VIEW")));
    const [profiles, contacts, unitRows, groupRows, waiting] = await Promise.all([
      tx.memberHealthProfile.findMany({
        where: { memberId: { in: shown } },
        select: {
          memberId: true,
          bloodType: true,
          chronicDiseases: true,
          chronicDiseasesDetails: true,
          regularMedication: true,
          regularMedicationDetails: true,
          medicationAllergies: true,
          medicationAllergiesDetails: true,
          medicalGlasses: true,
          medicalGlassesDetails: true,
        },
      }),
      tx.emergencyContact.findMany({
        where: { memberId: { in: [...readContacts] }, removedAt: null },
        select: { memberId: true, fullName: true, relationship: true, phone: true, altPhone: true },
        orderBy: [{ order: "asc" }, { createdAt: "asc" }],
      }),
      tx.orgNode.findMany({ where: { id: { in: shown.map((m) => atOf(m).unitId).filter((u): u is string => !!u) } }, select: { id: true, title: true } }),
      tx.scoutGroup.findMany({ where: { id: { in: shown.map((m) => atOf(m).groupId).filter((g): g is string => !!g) } }, select: { id: true, name: true } }),
      waitingQuestions(tx, shown),
    ]);
    const profileOf = new Map(profiles.map((p) => [p.memberId, p]));
    const unitTitle = new Map(unitRows.map((u) => [u.id, u.title]));
    const groupName = new Map(groupRows.map((g) => [g.id, g.name]));
    const contactsOf = new Map<string, string[]>();
    for (const c of contacts) {
      const list = contactsOf.get(c.memberId) ?? [];
      list.push(`${c.fullName} (${c.relationship}): ${c.phone}${c.altPhone ? ` / ${c.altPhone}` : ""}`);
      contactsOf.set(c.memberId, list);
    }

    const lines: HealthLine[] = shown.map((memberId) => {
      const m = members.get(memberId)!;
      const p = profileOf.get(memberId);
      const at = atOf(memberId);
      return {
        memberId,
        fullName: m.fullName,
        memberCode: m.memberCode,
        unit: at.unitId ? (unitTitle.get(at.unitId) ?? null) : null,
        group: at.groupId ? (groupName.get(at.groupId) ?? null) : null,
        addedByName: !expected.has(memberId),
        filled: p !== undefined,
        bloodType: p?.bloodType ? BLOOD_TYPE_LABELS[p.bloodType] : null,
        chronicDiseases: p ? healthAnswer(p.chronicDiseases, p.chronicDiseasesDetails) : null,
        regularMedication: p ? healthAnswer(p.regularMedication, p.regularMedicationDetails) : null,
        medicationAllergies: p ? healthAnswer(p.medicationAllergies, p.medicationAllergiesDetails) : null,
        medicalGlasses: p ? healthAnswer(p.medicalGlasses, p.medicalGlassesDetails) : null,
        waiting: waiting.get(memberId) ?? [],
        contacts: readContacts.has(memberId) ? (contactsOf.get(memberId) ?? []) : null,
      };
    });
    lines.sort(
      (a, b) =>
        (a.unit ?? LAST).localeCompare(b.unit ?? LAST, "ar") ||
        (a.group ?? LAST).localeCompare(b.group ?? LAST, "ar") ||
        a.fullName.localeCompare(b.fullName, "ar"),
    );

    // The reading itself, per member, before anything is returned (04 §5).
    for (const line of lines) {
      await auditTx(tx, actor, "member.health.read", { resource: "member", id: line.memberId }, { via: "health_sheet", activity: id, day: dayKey });
    }
    return { ...base, form: formView(config), days, day: dayKey, lines, others, apart };
  });
}
