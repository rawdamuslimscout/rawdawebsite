import { randomInt } from "node:crypto";
import { luhnCheckDigit } from "./member-code";

/**
 * Pure rules of the online join applications (increment 9a,
 * docs/platform/09-join-applications.md, D109): the reference a family is
 * given, the steps an application may take, and ages. No database here; the
 * database holds the same steps (migration 20261214220000_join_applications).
 */

export type JoinStatus = "NEW" | "IN_PROGRESS" | "WAITING" | "ACCEPTED" | "DECLINED" | "WITHDRAWN" | "DISCARDED";

/** At most this many children in one form (question 3). */
export const MAX_CHILDREN = 5;

/**
 * The declaration ticked before sending (question 5), and its version: the
 * submission keeps the version, so a later change of the text never changes
 * what a family declared. Worded for anyone filling the form (question 1 (ج)):
 * the guardian knows of the application and agrees.
 */
export const DECLARATION_VERSION = "2026-12-14";
export const DECLARATION_TEXT =
  "أقرّ بأنّ المعلومات صحيحة، وبأنّ وليّ أمر المنتسب (أو المنتسب نفسه إن كان راشدًا) على علم بهذا الطلب وموافق عليه، وأوافق على أن يحتفظ الفوج بهذه المعلومات لدراسة الطلب والتواصل مع العائلة.";

// ------------------------------------------------------------------ reference

function format(digits: string): string {
  return `${digits.slice(0, 4)}-${digits.slice(4)}`;
}

/**
 * A new reference: 7 random digits (the first never 0) and a Luhn check digit,
 * like member codes, but without their «RF-» so the two are never confused.
 * Random, so it says nothing about how many applications the troop receives.
 * Uniqueness is the database's job: retry on conflict.
 */
export function generateJoinReference(): string {
  const body = String(randomInt(1, 10)) + String(randomInt(0, 1_000_000)).padStart(6, "0");
  return format(body + luhnCheckDigit(body));
}

/** A reference as people type it ("1234 5678", "١٢٣٤٥٦٧٨"), or null when it isn't one. */
export function parseJoinReference(input: string): string | null {
  const digits = input
    .normalize("NFKC")
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/[\s\-_.]/g, "");
  if (!/^[1-9]\d{7}$/.test(digits)) return null;
  if (luhnCheckDigit(digits.slice(0, 7)) !== Number(digits[7])) return null;
  return format(digits);
}

// ------------------------------------------------------------------ steps

/** The steps in which the application is still open: its data may be corrected and someone may take it. */
export const OPEN_STEPS: readonly JoinStatus[] = ["NEW", "IN_PROGRESS", "WAITING"];
export const isOpenStep = (status: JoinStatus) => OPEN_STEPS.includes(status);

/** Final in 9a: accepted (9b) and set aside. Declined and withdrawn may be reopened. */
export const isFinalStep = (status: JoinStatus) => status === "ACCEPTED" || status === "DISCARDED";

/** Steps whose data may be erased by hand (question 14 (ج)). */
export const ERASABLE_STEPS: readonly JoinStatus[] = ["DECLINED", "WITHDRAWN", "DISCARDED"];

/**
 * Where an application may go from its step (09 §3). Accepting is left out
 * until increment 9b; the database allows it then.
 */
export function nextSteps(from: JoinStatus): JoinStatus[] {
  switch (from) {
    case "NEW":
      return ["IN_PROGRESS", "WAITING", "DECLINED", "WITHDRAWN", "DISCARDED"];
    case "IN_PROGRESS":
      return ["WAITING", "DECLINED", "WITHDRAWN", "DISCARDED"];
    case "WAITING":
      return ["IN_PROGRESS", "DECLINED", "WITHDRAWN", "DISCARDED"];
    case "DECLINED":
    case "WITHDRAWN":
      return ["IN_PROGRESS"];
    default:
      return [];
  }
}

/** Whether a step needs a reason: declining, setting aside and reopening do; the others take an optional one. */
export function reasonRequired(from: JoinStatus, to: JoinStatus): boolean {
  if (to === "DECLINED" || to === "DISCARDED") return true;
  return (from === "DECLINED" || from === "WITHDRAWN") && to === "IN_PROGRESS";
}

// ------------------------------------------------------------------ ages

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
