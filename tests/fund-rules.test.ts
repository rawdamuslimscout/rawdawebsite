import { test } from "node:test";
import assert from "node:assert/strict";
import {
  amountInWords,
  centsToDecimal,
  formatAmount,
  formatMoney,
  monthLabel,
  monthRange,
  monthsBetween,
  numberWords,
  parseAmount,
  parseMonth,
  runningBalances,
  toCents,
  totals,
  type BookLine,
} from "@/modules/registry/fund-rules";
import { auditsFund, keepsFund, readsFund, sameBranch } from "@/modules/registry/funds";
import type { Grants, ScopeRef } from "@/modules/access";

// The treasury's rules (increment 12c1, D121): amounts in cents, in figures and in words, and the periods.

test("an amount is read as typed: Arabic or Latin digits, thousands set apart or not; dollars to the cent, pounds whole", () => {
  const cases: [string, "USD" | "LBP", number | null][] = [
    ["15", "USD", 1500],
    ["15.5", "USD", 1550],
    ["15.55", "USD", 1555],
    [" 1,234.50 ", "USD", 123450],
    ["٢٥٫٥", "USD", 2550],
    ["999999999999.99", "USD", 99_999_999_999_999],
    ["1,500,000", "LBP", 150_000_000],
    ["1 500 000", "LBP", 150_000_000],
    ["١٬٥٠٠٬٠٠٠", "LBP", 150_000_000],
    ["۹۰۰۰۰", "LBP", 9_000_000],
    ["1500000.00", "LBP", 150_000_000],
    // Refused
    ["15.555", "USD", null],
    ["1500000.5", "LBP", null],
    ["0", "USD", null],
    ["0.00", "USD", null],
    ["-5", "USD", null],
    ["5-", "USD", null],
    ["", "USD", null],
    ["abc", "USD", null],
    ["1e3", "USD", null],
    ["1000000000000", "USD", null],
    ["15.", "USD", null],
    [".5", "USD", null],
  ];
  for (const [input, currency, cents] of cases) assert.equal(parseAmount(input, currency), cents, `${input} ${currency}`);
});

test("amounts go to the database and back without rounding, and are written with their thousands", () => {
  assert.equal(centsToDecimal(1550), "15.50");
  assert.equal(centsToDecimal(5), "0.05");
  assert.equal(centsToDecimal(-300), "-3.00");
  assert.equal(centsToDecimal(99_999_999_999_999), "999999999999.99");
  assert.equal(toCents("15.5"), 1550);
  assert.equal(toCents("15.05"), 1505);
  assert.equal(toCents("-3.00"), -300);
  assert.equal(toCents("1500000"), 150_000_000);
  assert.equal(toCents({ toString: () => "0.1" }), 10);
  assert.equal(toCents(0), 0);
  assert.throws(() => toCents("abc"));
  assert.equal(formatAmount(150_000_000, "LBP"), "1,500,000");
  assert.equal(formatAmount(1550, "USD"), "15.50");
  assert.equal(formatAmount(123_456_789, "USD"), "1,234,567.89");
  assert.equal(formatAmount(-1550, "USD"), "-15.50");
  assert.equal(formatAmount(0, "USD"), "0.00");
  assert.equal(formatMoney(150_000_000, "LBP"), "1,500,000 ل.ل.");
});

test("an amount in words, as a cheque writes it: the count agrees with dollars and with pounds", () => {
  const usd = (dollars: number, cents = 0) => amountInWords(dollars * 100 + cents, "USD");
  const lbp = (pounds: number) => amountInWords(pounds * 100, "LBP");
  const cases: [string, string][] = [
    [usd(1), "فقط دولار أمريكي واحد لا غير"],
    [usd(2), "فقط دولاران أمريكيان لا غير"],
    [usd(3), "فقط ثلاثة دولارات أمريكية لا غير"],
    [usd(10), "فقط عشرة دولارات أمريكية لا غير"],
    [usd(11), "فقط أحد عشر دولارًا أمريكيًّا لا غير"],
    [usd(12), "فقط اثنا عشر دولارًا أمريكيًّا لا غير"],
    [usd(15), "فقط خمسة عشر دولارًا أمريكيًّا لا غير"],
    [usd(21), "فقط واحد وعشرون دولارًا أمريكيًّا لا غير"],
    [usd(100), "فقط مئة دولار أمريكي لا غير"],
    [usd(103), "فقط مئة وثلاثة دولارات أمريكية لا غير"],
    [usd(115), "فقط مئة وخمسة عشر دولارًا أمريكيًّا لا غير"],
    [usd(200), "فقط مئتا دولار أمريكي لا غير"],
    [usd(1000), "فقط ألف دولار أمريكي لا غير"],
    [usd(2000), "فقط ألفا دولار أمريكي لا غير"],
    [usd(3000), "فقط ثلاثة آلاف دولار أمريكي لا غير"],
    [usd(15_000), "فقط خمسة عشر ألف دولار أمريكي لا غير"],
    [usd(1250), "فقط ألف ومئتان وخمسون دولارًا أمريكيًّا لا غير"],
    [usd(15, 50), "فقط خمسة عشر دولارًا أمريكيًّا وخمسون سنتًا لا غير"],
    [usd(1, 1), "فقط دولار أمريكي واحد وسنت واحد لا غير"],
    [usd(0, 50), "فقط خمسون سنتًا لا غير"],
    [usd(0, 5), "فقط خمسة سنتات لا غير"],
    [lbp(1), "فقط ليرة لبنانية واحدة لا غير"],
    [lbp(2), "فقط ليرتان لبنانيتان لا غير"],
    [lbp(3), "فقط ثلاث ليرات لبنانية لا غير"],
    [lbp(15), "فقط خمس عشرة ليرةً لبنانيةً لا غير"],
    [lbp(21), "فقط إحدى وعشرون ليرةً لبنانيةً لا غير"],
    [lbp(11_000), "فقط أحد عشر ألف ليرة لبنانية لا غير"],
    [lbp(90_000), "فقط تسعون ألف ليرة لبنانية لا غير"],
    [lbp(250_000), "فقط مئتان وخمسون ألف ليرة لبنانية لا غير"],
    [lbp(1_500_000), "فقط مليون وخمسمئة ألف ليرة لبنانية لا غير"],
    [lbp(2_000_000), "فقط مليونا ليرة لبنانية لا غير"],
    [lbp(3_000_000), "فقط ثلاثة ملايين ليرة لبنانية لا غير"],
    [lbp(12_500_000), "فقط اثنا عشر مليونًا وخمسمئة ألف ليرة لبنانية لا غير"],
    [lbp(1_000_000_000), "فقط مليار ليرة لبنانية لا غير"],
  ];
  for (const [got, expected] of cases) assert.equal(got, expected);
  // Pounds have no piastres: a fraction is not written.
  assert.equal(amountInWords(150_000_050, "LBP"), "فقط مليون وخمسمئة ألف ليرة لبنانية لا غير");
  assert.equal(amountInWords(0, "USD"), "لا شيء");
  // Of the absolute value: the report says when a balance is below zero.
  assert.equal(amountInWords(-1500, "USD"), usd(15));
  assert.equal(numberWords(999_999_999_999, false).startsWith("تسعمئة وتسعة وتسعون مليارًا"), true);
  assert.throws(() => numberWords(0, false));
});

test("the months of the book and of a scouting year", () => {
  assert.deepEqual(parseMonth("2026-12"), { year: 2026, month: 12 });
  for (const bad of ["2026-13", "2026-1", "26-12", "", null, "2026-12-01"]) assert.equal(parseMonth(bad), null, String(bad));
  const { from, to } = monthRange(2027, 2);
  assert.deepEqual([from.toISOString().slice(0, 10), to.toISOString().slice(0, 10)], ["2027-02-01", "2027-02-28"]);
  assert.equal(monthRange(2028, 2).to.toISOString().slice(0, 10), "2028-02-29");
  assert.equal(monthLabel(2026, 12), "كانون الأوّل 2026");
  const months = monthsBetween(new Date("2026-09-01"), new Date("2027-08-31"));
  assert.equal(months.length, 12);
  assert.deepEqual([months[0], months[3], months[11]], [{ year: 2026, month: 9 }, { year: 2026, month: 12 }, { year: 2027, month: 8 }]);
});

test("totals and balances leave out what was cancelled, and never mix the two currencies", () => {
  const line = (direction: "IN" | "OUT", currency: "USD" | "LBP", amount: number, cancelled = false): BookLine => ({ direction, currency, amount, cancelled });
  const lines = [line("IN", "USD", 1500), line("IN", "LBP", 90_000_000), line("OUT", "USD", 400), line("OUT", "USD", 999, true), line("OUT", "LBP", 10_000_000)];
  assert.deepEqual(totals(lines), { USD: { in: 1500, out: 400, balance: 1100 }, LBP: { in: 90_000_000, out: 10_000_000, balance: 80_000_000 } });
  const running = runningBalances(lines, { USD: 100, LBP: 0 });
  assert.deepEqual(running.map((l) => l.balance), [1600, 90_000_000, 1200, 1200, 80_000_000]);
});

const TROOP = { level: "TROOP", unitId: null, groupId: null } as const;
const U1 = { level: "UNIT", unitId: "u1", groupId: null } as const;
const U2 = { level: "UNIT", unitId: "u2", groupId: null } as const;
const G1 = { level: "GROUP", unitId: "u1", groupId: "g1" } as const;
const G2 = { level: "GROUP", unitId: "u1", groupId: "g2" } as const;
const PLACES = [TROOP, U1, U2, G1, G2];

const grants = (scope: ScopeRef, ...permissions: string[]): Grants => ({
  userId: "x",
  grants: [{ assignmentId: "a", roleId: "r", roleKey: "k", grantsAll: false, permissions: new Set(permissions), scope }],
});
const name = (p: (typeof PLACES)[number]) => p.groupId ?? p.unitId ?? "troop";
const reads = (g: Grants) => PLACES.filter((p) => readsFund(g, p)).map(name);
const keeps = (g: Grants) => PLACES.filter((p) => keepsFund(g, p)).map(name);
const audits = (g: Grants) => PLACES.filter((p) => auditsFund(g, p)).map(name);

test("a fund is read at its own level, overseen from above, kept by its own treasurer, audited by the troop's", () => {
  // The troop's leader: every fund, keeping none.
  assert.deepEqual(reads(grants({ type: "ORGANIZATION" }, "funds.read", "funds.oversee")), ["troop", "u1", "u2", "g1", "g2"]);
  assert.deepEqual(keeps(grants({ type: "ORGANIZATION" }, "funds.read", "funds.oversee")), []);
  // The troop's treasurer keeps the troop's and audits the others.
  const troopTreasurer = grants({ type: "ORGANIZATION" }, "funds.read", "funds.oversee", "funds.manage", "funds.audit");
  assert.deepEqual(keeps(troopTreasurer), ["troop"]);
  assert.deepEqual(audits(troopTreasurer), ["u1", "u2", "g1", "g2"]);
  // A unit's leader reads the unit's fund, not its groups'; its treasurer keeps it.
  assert.deepEqual(reads(grants({ type: "UNIT", unitId: "u1" }, "funds.read")), ["u1"]);
  assert.deepEqual(keeps(grants({ type: "UNIT", unitId: "u1" }, "funds.read", "funds.manage")), ["u1"]);
  assert.deepEqual(reads(grants({ type: "UNIT", unitId: "u1" }, "funds.manage")), ["u1"]);
  assert.deepEqual(reads(grants({ type: "GROUP", groupId: "g1" }, "funds.read", "funds.manage")), ["g1"]);
  // Auditing is the troop's: granted at a unit, it audits nothing it does not read, and never the troop's own fund.
  assert.deepEqual(audits(grants({ type: "UNIT", unitId: "u1" }, "funds.audit")), []);
  assert.deepEqual(audits(grants({ type: "ORGANIZATION" }, "funds.audit")), []);
  assert.deepEqual(reads(grants({ type: "ORGANIZATION" }, "members.read", "letters.oversee")), []);
  const admin: Grants = { userId: "x", grants: [{ ...grants({ type: "ORGANIZATION" }).grants[0], grantsAll: true }] };
  assert.deepEqual(reads(admin), ["troop", "u1", "u2", "g1", "g2"]);
  assert.deepEqual(keeps(admin), ["troop"]);
});

test("an activity of the fund's branch of the troop", () => {
  const act = (level: string, unitId: string | null, groupId: string | null) => ({ level, unitId, groupId });
  assert.equal(sameBranch(TROOP, act("GROUP", "u2", "g9")), true, "the troop's fund, any activity");
  assert.equal(sameBranch(G1, act("TROOP", null, null)), true, "a troop's activity, any fund");
  assert.equal(sameBranch(U1, act("GROUP", "u1", "g2")), true, "a unit's fund, one of its groups'");
  assert.equal(sameBranch(G1, act("UNIT", "u1", null)), true, "a group's fund, its unit's activity");
  assert.equal(sameBranch(G1, act("GROUP", "u1", "g1")), true);
  assert.equal(sameBranch(G1, act("GROUP", "u1", "g2")), false, "a sister group's");
  assert.equal(sameBranch(U1, act("UNIT", "u2", null)), false, "another unit's");
  assert.equal(sameBranch(G1, act("GROUP", "u2", "g9")), false);
});
