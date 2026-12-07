/**
 * Phone numbers are stored twice (02-member-registry.md §3): as the person
 * typed them (leading zeros kept, shown as is) and normalized to E.164 for
 * matching and duplicate detection. A number that isn't recognisable keeps
 * its typed form and gets no E.164 value; nothing is guessed.
 *
 * Lebanese numbers (country code 961):
 *   - landlines and the older mobiles: 0 + area code + 6 digits ("03 123 456",
 *     "06 123456") → +961 without the leading 0 ("+9613123456");
 *   - the newer mobiles: 8 digits starting 7 or 81 ("70 123 456") → "+96170123456";
 *   - the same written with +961 / 00961 in front.
 * Other countries: only with an explicit "+" or "00" prefix.
 */

const ARABIC_INDIC = /[٠-٩]/g;
const PERSIAN = /[۰-۹]/g;

/** Characters a phone number may be typed with. */
export const PHONE_TYPED = /^[0-9٠-٩۰-۹+()\-\s./]*$/;

function asciiDigits(input: string): string {
  return input
    .normalize("NFKC")
    .replace(ARABIC_INDIC, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(PERSIAN, (c) => String(c.charCodeAt(0) - 0x06f0));
}

function lebaneseNational(n: string): string | null {
  // Landline or older mobile: 0X XXXXXX (8 digits with the 0), or the same without the 0.
  if (/^0[1-9]\d{6}$/.test(n)) return n.slice(1);
  if (/^[1-9]\d{6}$/.test(n)) return n;
  // Newer mobiles: 70, 71, 76, 78, 79, 81… + 6 digits.
  if (/^(7\d|81)\d{6}$/.test(n)) return n;
  return null;
}

/** The E.164 form of a typed number, or null when it isn't recognisable. */
export function toE164(typed: string | null | undefined): string | null {
  if (!typed) return null;
  const ascii = asciiDigits(typed).trim();
  if (!ascii) return null;
  const international = ascii.startsWith("+") || ascii.startsWith("00");
  let digits = ascii.replace(/[^0-9]/g, "");
  if (ascii.startsWith("00")) digits = digits.slice(2);

  if (international) {
    if (digits.startsWith("961")) {
      const national = lebaneseNational(digits.slice(3));
      return national ? `+961${national}` : null;
    }
    return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
  }
  const national = lebaneseNational(digits);
  return national ? `+961${national}` : null;
}
