/**
 * Ages and waiting times of the join applications, as plain functions with
 * no server-only import: the public form shows the child's age as it is
 * typed, and the admin screens use the same wording.
 */

/** Whole years of age on a day (both dates at UTC midnight, as Prisma reads @db.Date). */
export function ageOn(dateOfBirth: Date, day: Date): number {
  let years = day.getUTCFullYear() - dateOfBirth.getUTCFullYear();
  const beforeBirthday =
    day.getUTCMonth() < dateOfBirth.getUTCMonth() ||
    (day.getUTCMonth() === dateOfBirth.getUTCMonth() && day.getUTCDate() < dateOfBirth.getUTCDate());
  if (beforeBirthday) years -= 1;
  return Math.max(0, years);
}

/** «9 سنوات»، «سنة واحدة»… for the lists. */
export function ageText(years: number): string {
  if (years === 0) return "أقلّ من سنة";
  if (years === 1) return "سنة واحدة";
  if (years === 2) return "سنتان";
  if (years <= 10) return `${years} سنوات`;
  return `${years} سنة`;
}

/** «7 أيّام», «يومين»… a number of days in words, as it reads after «خلال» or «منذ». */
export function daysText(days: number): string {
  if (days === 1) return "يوم واحد";
  if (days === 2) return "يومين";
  if (days >= 3 && days <= 10) return `${days} أيّام`;
  return `${days} يومًا`;
}

/** Whole days from a moment to now (never negative). */
export function daysSince(at: Date, now: Date = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - at.getTime()) / 86_400_000));
}

/** «اليوم», «أمس», «منذ 3 أيّام»… how long ago something arrived. */
export function sinceText(days: number): string {
  if (days <= 0) return "اليوم";
  if (days === 1) return "أمس";
  return `منذ ${daysText(days)}`;
}
