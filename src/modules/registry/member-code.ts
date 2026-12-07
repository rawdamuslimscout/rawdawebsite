import { randomInt } from "node:crypto";

/**
 * Member codes: `RF-1234-5678`.
 *
 * - 8 digits: 7 random (the first never 0) + 1 Luhn check digit, so a mistyped
 *   digit or two swapped neighbours are caught before any lookup.
 * - Random, not sequential: the code says nothing about join order or troop size.
 * - Digits only: the same on Arabic and Latin keyboards (Arabic-Indic digits are
 *   accepted on input), easy to read aloud, no 0/O or 1/I confusion.
 * - Never changes and is never reused (database: unique + CHECK + trigger).
 *   The association's official number, once it exists, is a separate field.
 */

const PREFIX = "RF";

/** Luhn check digit for a string of digits. */
export function luhnCheckDigit(digits: string): number {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = digits.charCodeAt(digits.length - 1 - i) - 48;
    if (i % 2 === 0) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return (10 - (sum % 10)) % 10;
}

function format(digits: string): string {
  return `${PREFIX}-${digits.slice(0, 4)}-${digits.slice(4)}`;
}

/** A new random code. Uniqueness is the database's job: retry on conflict. */
export function generateMemberCode(): string {
  const body = String(randomInt(1, 10)) + String(randomInt(0, 1_000_000)).padStart(6, "0");
  return format(body + luhnCheckDigit(body));
}

/**
 * Reads a code as people type it ("rf 1234 5678", "12345678", "١٢٣٤٥٦٧٨") and
 * returns the canonical form, or null when it isn't a valid code (wrong length,
 * failed check digit).
 */
export function parseMemberCode(input: string): string | null {
  const ascii = input
    .normalize("NFKC")
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0));
  const digits = ascii.replace(/^\s*rf/i, "").replace(/[\s\-_.]/g, "");
  if (!/^[1-9]\d{7}$/.test(digits)) return null;
  if (luhnCheckDigit(digits.slice(0, 7)) !== Number(digits[7])) return null;
  return format(digits);
}
