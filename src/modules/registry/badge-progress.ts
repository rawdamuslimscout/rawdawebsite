/**
 * The rules of a member's badge (08 §2, §4, §7), pure, so the screens, the
 * services and the tests share them. The database checks the same rule when a
 * badge is earned (rf_member_badge_rule); these functions only explain it.
 */

export type BadgeStatus = "IN_PROGRESS" | "EARNED" | "STOPPED";

/** The guides: presented no later than a month after it was earned (rule 6). */
export const PRESENTATION_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from `from` to `to` (both dates at UTC midnight). */
export const daysBetween = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / DAY_MS);

export function badgeStatus(row: { earnedOn: Date | null; stoppedOn: Date | null }): BadgeStatus {
  if (row.earnedOn) return "EARNED";
  if (row.stoppedOn) return "STOPPED";
  return "IN_PROGRESS";
}

export type RuleRequirement = { id: string; number: number; isActive: boolean; isCompulsory: boolean };

export type RuleCheck = {
  /** How many requirements earn the badge: its number, or all its active requirements. */
  needed: number;
  /** Active requirements passed. */
  passed: number;
  /** The numbers of the active compulsory requirements not passed yet. */
  compulsoryMissing: number[];
  met: boolean;
};

/**
 * Whether a badge can be earned with the requirements passed: at least the
 * badge's number of its active requirements (all of them when it has none),
 * with every active compulsory one among them. A passed requirement withdrawn
 * from the catalogue since no longer counts.
 */
export function checkRule(passCount: number | null, requirements: readonly RuleRequirement[], passedIds: ReadonlySet<string>): RuleCheck {
  const active = requirements.filter((r) => r.isActive);
  const passed = active.filter((r) => passedIds.has(r.id)).length;
  const needed = passCount ?? active.length;
  const compulsoryMissing = active
    .filter((r) => r.isCompulsory && !passedIds.has(r.id))
    .map((r) => r.number)
    .sort((a, b) => a - b);
  return { needed, passed, compulsoryMissing, met: passed > 0 && passed >= needed && compulsoryMissing.length === 0 };
}

/** What is still missing, in a sentence: "بقي متطلبان، ومنها الإلزامي رقم 3." Empty when the rule is met. */
export function missingText(check: RuleCheck): string {
  if (check.met) return "";
  const left = Math.max(check.needed - check.passed, check.compulsoryMissing.length, check.passed === 0 ? 1 : 0);
  const count = left === 1 ? "متطلب واحد" : left === 2 ? "متطلبان" : `${left} متطلبات`;
  const compulsory = check.compulsoryMissing.length
    ? `، ومنها الإلزامي ${check.compulsoryMissing.map((n) => `رقم ${n}`).join(" و")}`
    : "";
  return `بقي ${count}${compulsory}.`;
}

/** In progress for longer than the guide's delay: the leader steps in (rule 7, question 8). */
export function isOverdue(row: { chosenOn: Date | null; earnedOn: Date | null; stoppedOn: Date | null }, reminderDays: number, today: Date) {
  return badgeStatus(row) === "IN_PROGRESS" && row.chosenOn !== null && daysBetween(row.chosenOn, today) > reminderDays;
}

/** Earned and not presented: late after a month (rule 6, question 10). */
export function presentationState(row: { earnedOn: Date | null; presentedOn: Date | null; enteredLater: boolean }, today: Date) {
  if (!row.earnedOn || row.presentedOn || row.enteredLater) return null;
  return { late: daysBetween(row.earnedOn, today) > PRESENTATION_DAYS };
}

export type MedalGroup = { id: string; medalBadgeCount: number | null };

/**
 * A group's medal (question 11): earned with the group's number of earned
 * badges, on the day of the badge that completed the number.
 */
export function medalEarnedOn(group: MedalGroup, earnedDays: readonly Date[]): Date | null {
  const needed = group.medalBadgeCount;
  if (!needed || earnedDays.length < needed) return null;
  return [...earnedDays].sort((a, b) => a.getTime() - b.getTime())[needed - 1];
}
