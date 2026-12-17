/**
 * The treasury's rules (increment 12c1; 12-offices.md §7, D121): what an
 * entry is, how an amount is read and written, in figures and in words, and
 * the periods of the reports. No I/O, safe in the browser.
 */

export const FUND_DIRECTIONS = ["IN", "OUT"] as const;
export type FundDirectionKey = (typeof FUND_DIRECTIONS)[number];

export const FUND_CURRENCIES = ["USD", "LBP"] as const;
export type FundCurrencyKey = (typeof FUND_CURRENCIES)[number];

/** البيان's kind (12-offices.md §7). OPENING: the balance carried over from the paper book, once per currency. */
export const FUND_KINDS = ["OPENING", "DUES", "ACTIVITY_FEE", "DONATION", "PURCHASE", "TRANSPORT", "FOOD", "TRANSFER", "OTHER"] as const;
export type FundKindKey = (typeof FUND_KINDS)[number];

export const FUND_DIRECTION_LABELS: Record<FundDirectionKey, string> = { IN: "داخل", OUT: "خارج" };
export const FUND_CURRENCY_LABELS: Record<FundCurrencyKey, string> = { USD: "دولار أمريكي", LBP: "ليرة لبنانية" };
export const FUND_CURRENCY_SIGNS: Record<FundCurrencyKey, string> = { USD: "$", LBP: "ل.ل." };
export const FUND_KIND_LABELS: Record<FundKindKey, string> = {
  OPENING: "رصيد منقول",
  DUES: "اشتراكات",
  ACTIVITY_FEE: "رسم نشاط",
  DONATION: "تبرّع",
  PURCHASE: "مشتريات",
  TRANSPORT: "نقل",
  FOOD: "طعام",
  TRANSFER: "تسليم أو استلام بين الصناديق",
  OTHER: "أخرى",
};

// ================================================================= amounts

/** Amounts are counted in cents (pounds: in hundredths, always whole): no rounding anywhere. */
export type Cents = number;

/** numeric(14,2): 999,999,999,999.99 at most. */
export const MAX_AMOUNT_CENTS: Cents = 99_999_999_999_999;

const DIGITS: Record<string, string> = {
  ...Object.fromEntries([..."٠١٢٣٤٥٦٧٨٩"].map((d, i) => [d, String(i)])),
  ...Object.fromEntries([..."۰۱۲۳۴۵۶۷۸۹"].map((d, i) => [d, String(i)])),
};

/**
 * What the treasurer typed, in cents: Arabic or Latin digits, the thousands
 * set apart or not («1,500,000», «1 500 000», «١٬٥٠٠٬٠٠٠»). Dollars take two
 * decimals at most, pounds none. Null when it is no amount above zero.
 */
export function parseAmount(input: string, currency: FundCurrencyKey): Cents | null {
  const text = [...input.trim()]
    .map((c) => DIGITS[c] ?? (c === "٫" ? "." : c))
    .join("")
    .replace(/[,\s  ٬]/g, "");
  const match = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const fraction = Number((match[2] ?? "").padEnd(2, "0"));
  if (currency === "LBP" && fraction !== 0) return null;
  const cents = Number(match[1]) * 100 + fraction;
  return cents > 0 && cents <= MAX_AMOUNT_CENTS ? cents : null;
}

/** A stored amount («1234.5», from the database's numeric) in cents. */
export function toCents(value: { toString(): string } | string | number): Cents {
  const text = typeof value === "number" ? value.toFixed(2) : value.toString();
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) throw new Error(`not an amount: ${text}`);
  const cents = Number(match[2]) * 100 + Number((match[3] ?? "").padEnd(2, "0"));
  return match[1] ? -cents : cents;
}

/** Cents as the database's numeric: «1234.50». */
export const centsToDecimal = (cents: Cents) => {
  const abs = Math.abs(cents);
  return `${cents < 0 ? "-" : ""}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
};

const grouped = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** «1,234.50» for dollars, «1,500,000» for pounds; a minus sign when below zero. */
export function formatAmount(cents: Cents, currency: FundCurrencyKey): string {
  const abs = Math.abs(cents);
  const whole = grouped(Math.floor(abs / 100));
  const text = currency === "USD" ? `${whole}.${String(abs % 100).padStart(2, "0")}` : whole;
  return cents < 0 ? `-${text}` : text;
}

/** «1,234.50 $», «1,500,000 ل.ل.». */
export const formatMoney = (cents: Cents, currency: FundCurrencyKey) => `${formatAmount(cents, currency)} ${FUND_CURRENCY_SIGNS[currency]}`;

// ================================================================ in words

type Noun = {
  feminine: boolean;
  /** After 1, or a hundred, a thousand…: «دولار», «ليرة». */
  one: string;
  /** Two: «دولاران». */
  two: string;
  /** 3 to 10: «دولارات». */
  few: string;
  /** 11 to 99: «دولارًا». */
  many: string;
  /** «واحد» or «واحدة», after the noun. */
  single: string;
};

const NOUNS: Record<FundCurrencyKey | "CENT", Noun> = {
  USD: { feminine: false, one: "دولار أمريكي", two: "دولاران أمريكيان", few: "دولارات أمريكية", many: "دولارًا أمريكيًّا", single: "دولار أمريكي واحد" },
  LBP: { feminine: true, one: "ليرة لبنانية", two: "ليرتان لبنانيتان", few: "ليرات لبنانية", many: "ليرةً لبنانيةً", single: "ليرة لبنانية واحدة" },
  CENT: { feminine: false, one: "سنت", two: "سنتان", few: "سنتات", many: "سنتًا", single: "سنت واحد" },
};

/** 3 to 9: the number takes the other gender than the noun («ثلاثة دولارات»، «ثلاث ليرات»). */
const ONES_FOR_MASCULINE = ["", "واحد", "اثنان", "ثلاثة", "أربعة", "خمسة", "ستة", "سبعة", "ثمانية", "تسعة"];
const ONES_FOR_FEMININE = ["", "واحدة", "اثنتان", "ثلاث", "أربع", "خمس", "ست", "سبع", "ثماني", "تسع"];
const TENS = ["", "عشرة", "عشرون", "ثلاثون", "أربعون", "خمسون", "ستون", "سبعون", "ثمانون", "تسعون"];
const HUNDREDS = ["", "مئة", "مئتان", "ثلاثمئة", "أربعمئة", "خمسمئة", "ستمئة", "سبعمئة", "ثمانمئة", "تسعمئة"];

/** 1 to 99, for a noun of this gender. */
function belowHundred(n: number, feminine: boolean): string {
  const ones = feminine ? ONES_FOR_FEMININE : ONES_FOR_MASCULINE;
  if (n < 10) return ones[n];
  if (n === 10) return feminine ? "عشر" : "عشرة";
  if (n === 11) return feminine ? "إحدى عشرة" : "أحد عشر";
  if (n === 12) return feminine ? "اثنتا عشرة" : "اثنا عشر";
  if (n < 20) return `${ones[n % 10]} ${feminine ? "عشرة" : "عشر"}`;
  const unit = n % 10;
  if (!unit) return TENS[n / 10];
  const first = unit === 1 ? (feminine ? "إحدى" : "واحد") : ones[unit];
  return `${first} و${TENS[Math.floor(n / 10)]}`;
}

/** 1 to 999. */
function belowThousand(n: number, feminine: boolean): string {
  const hundreds = HUNDREDS[Math.floor(n / 100)];
  const rest = n % 100 ? belowHundred(n % 100, feminine) : "";
  return [hundreds, rest].filter(Boolean).join(" و");
}

/** «مئتان» before its noun is «مئتا»: «مئتا دولار»، «ألفا ليرة». */
const construct = (words: string) => words.replace(/(مئت|ألف|مليون|مليار)ان$/, "$1ا");

/**
 * A count with its noun, as a cheque writes it: «خمسة عشر دولارًا أمريكيًّا»,
 * «ثلاثة آلاف ليرة لبنانية», «مليون وخمسمئة ألف ليرة لبنانية». `construct`
 * when the noun follows at once (a thousand's own noun after its count).
 */
function counted(n: number, noun: Noun): string {
  if (n === 1) return noun.single;
  if (n === 2) return noun.two;
  const words = numberWords(n, noun.feminine);
  const last = n % 100;
  // 3 to 10 take the plural; 11 to 99 the singular, in the accusative; a round hundred, thousand… the singular.
  if (n % 1000 === 0 || last === 0) return `${construct(words)} ${noun.one}`;
  if (last >= 3 && last <= 10) return `${words} ${noun.few}`;
  if (last >= 11) return `${words} ${noun.many}`;
  return `${words} ${noun.one}`;
}

const SCALES: { value: number; noun: Noun }[] = [
  { value: 1e9, noun: { feminine: false, one: "مليار", two: "ملياران", few: "مليارات", many: "مليارًا", single: "مليار" } },
  { value: 1e6, noun: { feminine: false, one: "مليون", two: "مليونان", few: "ملايين", many: "مليونًا", single: "مليون" } },
  { value: 1e3, noun: { feminine: false, one: "ألف", two: "ألفان", few: "آلاف", many: "ألفًا", single: "ألف" } },
];

/** The words of a whole number above zero, for a noun of this gender. */
export function numberWords(n: number, feminine: boolean): string {
  if (!Number.isSafeInteger(n) || n < 1 || n >= 1e12) throw new Error(`no words for ${n}`);
  const parts: string[] = [];
  let rest = n;
  for (const scale of SCALES) {
    const count = Math.floor(rest / scale.value);
    rest %= scale.value;
    if (!count) continue;
    // Directly before the amount's noun («ألف دولار»), not «ألفًا دولار».
    const before = rest === 0;
    const words = counted(count, scale.noun);
    parts.push(before && count % 100 >= 11 ? words.replace(scale.noun.many, scale.noun.one) : words);
  }
  if (rest) parts.push(belowThousand(rest, feminine));
  return parts.join(" و");
}

/**
 * An amount in words, as the month's report writes it: «فقط خمسة عشر دولارًا
 * أمريكيًّا وخمسون سنتًا لا غير». Of its absolute value: the report says
 * itself when a balance is below zero. Zero is «لا شيء».
 */
export function amountInWords(cents: Cents, currency: FundCurrencyKey): string {
  const abs = Math.abs(cents);
  if (abs === 0) return "لا شيء";
  const whole = Math.floor(abs / 100);
  const fraction = currency === "USD" ? abs % 100 : 0;
  const parts = [whole ? counted(whole, NOUNS[currency]) : "", fraction ? counted(fraction, NOUNS.CENT) : ""].filter(Boolean);
  return `فقط ${parts.join(" و")} لا غير`;
}

// ================================================================= periods

const MONTHS = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيّار", "حزيران", "تمّوز", "آب", "أيلول", "تشرين الأوّل", "تشرين الثاني", "كانون الأوّل"];

/** «2026-12»: a month of the cash book, in an address. */
export type MonthKey = string;

export const monthKey = (day: Date): MonthKey => day.toISOString().slice(0, 7);

export function parseMonth(key: string | null | undefined): { year: number; month: number } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(key ?? "");
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return year >= 1900 && year <= 2200 && month >= 1 && month <= 12 ? { year, month } : null;
}

/** The first and the last day of a month (UTC midnight, as a @db.Date is read). */
export function monthRange(year: number, month: number): { from: Date; to: Date } {
  return { from: new Date(Date.UTC(year, month - 1, 1)), to: new Date(Date.UTC(year, month, 0)) };
}

/** «كانون الأوّل 2026». */
export const monthLabel = (year: number, month: number) => `${MONTHS[month - 1]} ${year}`;

/** The months from one day to another, the first first: «2026-09» … «2027-08». */
export function monthsBetween(from: Date, to: Date): { year: number; month: number }[] {
  const out: { year: number; month: number }[] = [];
  for (let y = from.getUTCFullYear(), m = from.getUTCMonth() + 1; y < to.getUTCFullYear() || (y === to.getUTCFullYear() && m <= to.getUTCMonth() + 1); ) {
    out.push({ year: y, month: m });
    if (++m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

// ================================================================ balances

export type BookLine = { direction: FundDirectionKey; currency: FundCurrencyKey; amount: Cents; cancelled: boolean };

/** In, out and what remains, per currency, of the lines not cancelled. */
export function totals(lines: Iterable<BookLine>): Record<FundCurrencyKey, { in: Cents; out: Cents; balance: Cents }> {
  const out = { USD: { in: 0, out: 0, balance: 0 }, LBP: { in: 0, out: 0, balance: 0 } };
  for (const l of lines) {
    if (l.cancelled) continue;
    const t = out[l.currency];
    if (l.direction === "IN") t.in += l.amount;
    else t.out += l.amount;
    t.balance = t.in - t.out;
  }
  return out;
}

/** Each line's balance in its currency after it, in the book's order (date, then serial); a cancelled line changes none. */
export function runningBalances<T extends BookLine>(lines: readonly T[], opening: Record<FundCurrencyKey, Cents>): (T & { balance: Cents })[] {
  const balance = { ...opening };
  return lines.map((l) => {
    if (!l.cancelled) balance[l.currency] += l.direction === "IN" ? l.amount : -l.amount;
    return { ...l, balance: balance[l.currency] };
  });
}
