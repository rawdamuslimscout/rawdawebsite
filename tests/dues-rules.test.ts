import { test } from "node:test";
import assert from "node:assert/strict";
import {
  alone,
  baseCents,
  basisLabel,
  collectorsFor,
  collectorsOf,
  dueCents,
  exemptionLabel,
  exemptionOn,
  mayHandOver,
  paidUntil,
  periodAt,
  periodEnd,
  periodLabel,
  periodOf,
  periodsBetween,
  periodShort,
  optionLines,
  rateFollows,
  siblingBasis,
  siblingOrder,
  sitsInCouncil,
  validRateStart,
  type Appointment,
  type PlaceRef,
  type Rate,
  type UnitStay,
} from "@/modules/registry/dues-rules";
import { monthLabel } from "@/modules/registry/fund-rules";

// The dues' rules (increment 12c2, D122): periods, amounts, collectors and handovers.

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const iso = (x: Date) => x.toISOString().slice(0, 10);
const rate = (start: string, frequency: Rate["frequency"], amount = 500, currency: Rate["currency"] = "USD"): Rate => ({ startDate: d(start), frequency, amount, currency });
const starts = (rates: Rate[], from: string, to: string, end: string | null = null) => periodsBetween(rates, end ? d(end) : null, d(from), d(to)).map((p) => iso(p.start));

test("a period runs a week, a calendar month or twelve months from its first day", () => {
  assert.equal(iso(periodEnd(d("2026-09-02"), "WEEKLY")), "2026-09-09");
  assert.equal(iso(periodEnd(d("2026-12-01"), "MONTHLY")), "2027-01-01");
  assert.equal(iso(periodEnd(d("2027-02-01"), "MONTHLY")), "2027-03-01");
  assert.equal(iso(periodEnd(d("2026-09-01"), "YEARLY")), "2027-09-01");
  assert.ok(validRateStart(d("2026-09-02"), "WEEKLY"));
  assert.ok(validRateStart(d("2026-09-01"), "MONTHLY") && validRateStart(d("2026-09-01"), "YEARLY"));
  assert.ok(!validRateStart(d("2026-09-02"), "MONTHLY") && !validRateStart(d("2026-09-02"), "YEARLY"));
});

test("a plan's periods follow its rates, each from its own day", () => {
  const monthly = [rate("2026-09-01", "MONTHLY")];
  assert.equal(starts(monthly, "2026-09-01", "2027-08-01").length, 12);
  assert.deepEqual(starts(monthly, "2026-07-01", "2026-10-01"), ["2026-09-01", "2026-10-01"], "nothing before the first rate");

  const changed = [rate("2026-09-01", "MONTHLY", 500), rate("2027-01-01", "MONTHLY", 700)];
  const amounts = periodsBetween(changed, null, d("2026-11-01"), d("2027-02-01")).map((p) => [iso(p.start), p.amount]);
  assert.deepEqual(amounts, [
    ["2026-11-01", 500],
    ["2026-12-01", 500],
    ["2027-01-01", 700],
    ["2027-02-01", 700],
  ]);

  // Weeks: counted from the rate's day, the first on or after `from`.
  const weekly = [rate("2026-09-02", "WEEKLY")];
  assert.deepEqual(starts(weekly, "2026-10-01", "2026-10-31"), ["2026-10-07", "2026-10-14", "2026-10-21", "2026-10-28"]);
  // Years: from the rate's month.
  assert.deepEqual(starts([rate("2026-09-01", "YEARLY")], "2026-01-01", "2028-12-31"), ["2026-09-01", "2027-09-01", "2028-09-01"]);
});

test("a rate's periods end by the next rate's day: a week a change cuts is not owed, and no two periods overlap", () => {
  const rates = [rate("2026-09-02", "WEEKLY", 100), rate("2026-10-01", "MONTHLY", 500)];
  assert.deepEqual(starts(rates, "2026-09-01", "2026-11-30"), ["2026-09-02", "2026-09-09", "2026-09-16", "2026-09-23", "2026-10-01", "2026-11-01"]);
  assert.equal(periodAt(rates, null, d("2026-09-30")), null, "the week of 30 September would run into October's rate");
  assert.equal(periodOf(rates, null, d("2026-09-30")), null);
  assert.equal(iso(periodOf(rates, null, d("2026-09-29"))!.start), "2026-09-23");
  assert.equal(iso(periodOf(rates, null, d("2026-10-15"))!.start), "2026-10-01");

  // After a year: where one of its years ends.
  const yearly = [rate("2026-09-01", "YEARLY", 6000), rate("2027-09-01", "MONTHLY", 500)];
  assert.deepEqual(starts(yearly, "2026-09-01", "2027-11-01"), ["2026-09-01", "2027-09-01", "2027-10-01", "2027-11-01"]);
  assert.ok(rateFollows({ startDate: d("2026-09-01"), frequency: "YEARLY" }, d("2027-09-01")));
  assert.ok(rateFollows({ startDate: d("2026-09-01"), frequency: "YEARLY" }, d("2028-09-01")));
  assert.ok(!rateFollows({ startDate: d("2026-09-01"), frequency: "YEARLY" }, d("2027-01-01")), "a year cut short");
  assert.ok(!rateFollows({ startDate: d("2026-09-01"), frequency: "YEARLY" }, d("2027-09-02")));
  assert.ok(rateFollows({ startDate: d("2026-09-01"), frequency: "MONTHLY" }, d("2027-01-01")));
  assert.ok(rateFollows({ startDate: d("2026-09-02"), frequency: "WEEKLY" }, d("2026-10-01")));
});

test("a stopped plan starts no period from its end; the one running then is owed whole", () => {
  assert.deepEqual(starts([rate("2026-09-01", "MONTHLY")], "2026-09-01", "2027-08-01", "2027-01-01"), ["2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01"]);
  assert.deepEqual(starts([rate("2026-09-01", "YEARLY")], "2026-09-01", "2028-08-01", "2027-01-01"), ["2026-09-01"]);
  assert.equal(periodAt([rate("2026-09-01", "MONTHLY")], d("2027-01-01"), d("2027-01-01")), null);
  assert.equal(periodOf([rate("2026-09-01", "MONTHLY")], d("2027-01-01"), d("2027-01-15")), null);
});

test("a period is named by its first day, and only a period's first day is one", () => {
  const monthly = [rate("2026-09-01", "MONTHLY")];
  assert.equal(iso(periodAt(monthly, null, d("2026-12-01"))!.end), "2027-01-01");
  assert.equal(periodAt(monthly, null, d("2026-12-02")), null);
  assert.equal(periodAt(monthly, null, d("2026-08-01")), null, "before the plan");
  const yearly = [rate("2026-09-01", "YEARLY")];
  assert.ok(periodAt(yearly, null, d("2027-09-01")));
  assert.equal(periodAt(yearly, null, d("2027-03-01")), null);
  assert.equal(iso(periodOf(yearly, null, d("2027-03-15"))!.start), "2026-09-01");
  assert.equal(iso(periodOf(yearly, null, d("2027-09-01"))!.start), "2027-09-01");
  assert.equal(periodOf(yearly, null, d("2026-08-31")), null);
  const weekly = [rate("2026-09-02", "WEEKLY")];
  assert.ok(periodAt(weekly, null, d("2026-09-16")));
  assert.equal(periodAt(weekly, null, d("2026-09-17")), null);
  assert.equal(iso(periodOf(weekly, null, d("2026-09-21"))!.start), "2026-09-16");
});

test("a new rate starts after the last paid period", () => {
  assert.equal(paidUntil([rate("2026-09-01", "MONTHLY")], null), null);
  assert.equal(iso(paidUntil([rate("2026-09-01", "MONTHLY")], d("2026-12-01"))!), "2027-01-01");
  assert.equal(iso(paidUntil([rate("2026-09-01", "YEARLY")], d("2026-09-01"))!), "2027-09-01");
  assert.equal(iso(paidUntil([rate("2026-09-02", "WEEKLY")], d("2026-09-09"))!), "2026-09-16");
});

test("periods' names", () => {
  assert.equal(periodLabel({ start: d("2026-09-01"), frequency: "MONTHLY" }), monthLabel(2026, 9));
  assert.equal(periodLabel({ start: d("2026-12-06"), frequency: "WEEKLY" }), "أسبوع 6 كانون الأوّل 2026");
  assert.equal(periodLabel({ start: d("2026-09-01"), frequency: "YEARLY" }), "2026–2027");
  assert.equal(periodLabel({ start: d("2027-01-01"), frequency: "YEARLY" }), "2027");
  assert.equal(periodShort({ start: d("2026-09-01"), frequency: "MONTHLY" }), "أيلول");
  assert.equal(periodShort({ start: d("2026-12-06"), frequency: "WEEKLY" }), "6/12");
});

test("what a member owes: the rate less the exemption, rounded half up to the cent or the pound", () => {
  assert.equal(dueCents(1550, "USD", null), 1550);
  assert.equal(dueCents(1550, "USD", 50), 775);
  assert.equal(dueCents(1000, "USD", 33), 670);
  assert.equal(dueCents(1, "USD", 50), 1, "half a cent up");
  assert.equal(dueCents(1550, "USD", 100), 0, "wholly exempted");
  assert.equal(dueCents(15_000_000, "LBP", 33), 10_050_000, "150,000 less 33%: 100,500 pounds");
  assert.equal(dueCents(100_100, "LBP", 50), 50_100, "1,001 pounds halved: 501");
  assert.equal(dueCents(15_000_000, "LBP", 100), 0);
});

test("the exemption for a period: the one standing on its first day, its last day included", () => {
  const list = [{ fromDate: d("2026-10-01"), untilDate: d("2026-12-01"), percent: 50 }];
  assert.equal(exemptionOn(list, d("2026-09-01")), null);
  assert.equal(exemptionOn(list, d("2026-10-01"))?.percent, 50);
  assert.equal(exemptionOn(list, d("2026-12-01"))?.percent, 50);
  assert.equal(exemptionOn(list, d("2027-01-01")), null);
  assert.equal(exemptionOn([{ fromDate: d("2026-10-01"), untilDate: null, percent: 100 }], d("2030-01-01"))?.percent, 100, "until further notice");
  assert.equal(exemptionLabel(100), "معفى");
  assert.equal(exemptionLabel(50), "تخفيض 50%");
});

test("who collects a member's period: the fund, their unit, or their groups with a book (their unit when none)", () => {
  const troop = (collector: "FUND" | "UNIT" | "GROUP") => ({ level: "TROOP" as const, unitId: null, groupId: null, collector });
  const places = [
    { unitId: "u1", groupId: null },
    { unitId: "u2", groupId: "g2" },
  ];
  const october = { start: d("2026-10-01"), end: d("2026-11-01") };
  const stay = (unitId: string, groups: UnitStay["groups"] = [], start = "2025-09-01", end: string | null = null): UnitStay => ({ unitId, start: d(start), end: end ? d(end) : null, groups });
  const group = (groupId: string, open = true) => ({ groupId, start: d("2025-09-01"), end: null, open });
  const keys = (refs: PlaceRef[]) => refs.map((r) => `${r.level}:${r.unitId ?? ""}:${r.groupId ?? ""}`).sort();

  const inU1 = [stay("u1", [group("g1")])];
  assert.deepEqual(keys(collectorsOf(troop("FUND"), places, inU1, october)), ["TROOP::"]);
  assert.deepEqual(keys(collectorsOf(troop("UNIT"), places, inU1, october)), ["UNIT:u1:"]);
  assert.deepEqual(keys(collectorsOf(troop("GROUP"), places, inU1, october)), ["GROUP:u1:g1"]);
  assert.deepEqual(keys(collectorsOf(troop("GROUP"), places, [stay("u1", [group("g1", false)])], october)), ["UNIT:u1:"], "a group without a book: the unit");
  assert.deepEqual(keys(collectorsOf(troop("GROUP"), places, [stay("u1")], october)), ["UNIT:u1:"], "in no group");

  // A plan for one group of a unit concerns only its members.
  assert.deepEqual(collectorsOf(troop("UNIT"), places, [stay("u2", [group("g3")])], october), []);
  assert.deepEqual(keys(collectorsOf(troop("GROUP"), places, [stay("u2", [group("g2"), group("g3")])], october)), ["GROUP:u2:g2"]);
  assert.deepEqual(keys(collectorsOf(troop("UNIT"), places, [stay("u2", [group("g2")])], october)), ["UNIT:u2:"]);

  // Any day of the period counts; the day they left does not.
  assert.deepEqual(collectorsOf(troop("UNIT"), places, [stay("u1", [], "2025-09-01", "2026-10-01")], october), []);
  assert.deepEqual(keys(collectorsOf(troop("UNIT"), places, [stay("u1", [], "2025-09-01", "2026-10-02")], october)), ["UNIT:u1:"]);
  assert.deepEqual(collectorsOf(troop("UNIT"), places, [stay("u3")], october), [], "a unit the plan does not concern");
  // Moved during it: each unit may collect it.
  assert.deepEqual(
    keys(collectorsOf(troop("UNIT"), places, [stay("u1", [], "2025-09-01", "2026-10-15"), stay("u2", [{ ...group("g2"), start: d("2026-10-15") }], "2026-10-15")], october)),
    ["UNIT:u1:", "UNIT:u2:"],
  );
});

test("money is handed only up or down a branch; a plan's collector depends on its fund", () => {
  const T: PlaceRef = { level: "TROOP", unitId: null, groupId: null };
  const U1: PlaceRef = { level: "UNIT", unitId: "u1", groupId: null };
  const U2: PlaceRef = { level: "UNIT", unitId: "u2", groupId: null };
  const G1: PlaceRef = { level: "GROUP", unitId: "u1", groupId: "g1" };
  const G1b: PlaceRef = { level: "GROUP", unitId: "u1", groupId: "g1b" };
  const G2: PlaceRef = { level: "GROUP", unitId: "u2", groupId: "g2" };
  for (const [from, to] of [[T, U1], [T, G1], [U1, T], [G1, T], [U1, G1], [G1, U1]]) assert.ok(mayHandOver(from, to));
  for (const [from, to] of [[T, T], [U1, U2], [U1, G2], [G2, U1], [G1, G1b], [U1, U1]]) assert.ok(!mayHandOver(from, to));

  assert.deepEqual(collectorsFor("TROOP"), ["FUND", "UNIT", "GROUP"]);
  assert.deepEqual(collectorsFor("UNIT"), ["FUND", "GROUP"]);
  assert.deepEqual(collectorsFor("GROUP"), ["FUND"]);
});

// ------------------------------------------------ siblings and councils (the troop's circular 15/2026)

/** The circular's rate: an element $15, from the second sibling $10; a council member $10; the fourth sibling exempt, the third when the first three sit in a council. */
const circular: Rate = {
  ...rate("2026-09-01", "MONTHLY", 1500),
  siblingAmount: 1000,
  councilAmount: 1000,
  councilSiblingAmount: null,
  siblingsFreeFrom: 4,
  councilSiblingsFreeFrom: 3,
};

/** What each of a family pays, in their order: «C» sits in a council, «E» is an element. */
const family = (who: string, r: Rate = circular) => {
  const sibs = [...who].map((c, i) => ({ memberId: `m${i}`, council: c === "C", dateOfBirth: d(`200${i}-01-01`), memberCode: `RF-${i}` }));
  return sibs.map((s) => baseCents(r, siblingBasis(sibs, s.memberId)));
};
const total = (cents: number[]) => cents.reduce((a, b) => a + b, 0);

test("the circular's examples: two council members and two elements pay $30; three council members and an element pay $20", () => {
  assert.deepEqual(family("CCEE"), [1000, 1000, 1000, 0], "example 1: the third, an element, pays as a sibling; the fourth is exempt");
  assert.equal(total(family("CCEE")), 3000);
  assert.deepEqual(family("CCCE"), [1000, 1000, 0, 0], "example 2: the first three sit in a council, so the third is exempt, and the fourth");
  assert.equal(total(family("CCCE")), 2000);
});

test("the circular's other cases: elements alone, councils alone, a mixed three", () => {
  assert.deepEqual(family("E"), [1500], "an element alone pays the whole");
  assert.deepEqual(family("C"), [1000], "a council member alone pays the council's");
  assert.deepEqual(family("EE"), [1500, 1000], "the second element pays the siblings'");
  assert.deepEqual(family("EEE"), [1500, 1000, 1000], "three elements: no one is exempt");
  assert.deepEqual(family("EEEEE"), [1500, 1000, 1000, 0, 0], "the fourth element and after are exempt");
  assert.deepEqual(family("CC"), [1000, 1000]);
  assert.deepEqual(family("CCC"), [1000, 1000, 0], "three council members: the third is exempt");
  assert.deepEqual(family("CCE"), [1000, 1000, 1000], "mixed, three: the third is exempt only when the first three sit in a council");
  assert.deepEqual(family("CEE"), [1000, 1000, 1000]);
});

test("a rate without options asks the same of everyone; each option is the treasurer's to set", () => {
  const plain = rate("2026-09-01", "MONTHLY", 1500);
  assert.deepEqual(family("CCEE", plain), [1500, 1500, 1500, 1500]);
  assert.equal(baseCents(plain, alone(true)), 1500);
  // A council member's sibling amount, the fifth exempt, the third only when all of the first three sit in a council.
  const other: Rate = { ...plain, councilAmount: 1200, councilSiblingAmount: 800, siblingsFreeFrom: 5, councilSiblingsFreeFrom: null };
  assert.deepEqual(family("CCEEE", other), [1200, 800, 1500, 1500, 0], "no siblings' amount for elements: they pay the whole; the fifth is exempt");
  assert.equal(dueCents(baseCents(circular, { council: false, rank: 2, councils: 0 }), "USD", 50), 500, "the member's own exemption comes after");
});

test("siblings in order: those sitting in a council first, then the oldest, without a birth date last, then by member code", () => {
  const sibs = [
    { memberId: "a", council: false, dateOfBirth: d("2012-05-01"), memberCode: "RF-3" },
    { memberId: "b", council: false, dateOfBirth: null, memberCode: "RF-1" },
    { memberId: "c", council: true, dateOfBirth: d("2005-01-01"), memberCode: "RF-9" },
    { memberId: "d", council: false, dateOfBirth: d("2010-02-01"), memberCode: "RF-7" },
    { memberId: "e", council: false, dateOfBirth: d("2010-02-01"), memberCode: "RF-2" },
  ];
  assert.deepEqual(siblingOrder(sibs).map((s) => s.memberId), ["c", "e", "d", "a", "b"]);
  assert.deepEqual(siblingBasis(sibs, "a"), { council: false, rank: 4, councils: 1 });
  assert.deepEqual(siblingBasis(sibs, "c"), { council: true, rank: 1, councils: 1 });
  assert.deepEqual(alone(false), { council: false, rank: 1, councils: 0 });
  assert.throws(() => siblingBasis(sibs, "z"));
});

test("who sits in a council: a troop's or a unit's position, not a cubs' leader below بالو, not a group's", () => {
  const p = { start: d("2026-10-01"), end: d("2026-11-01") };
  const at = (over: Partial<Appointment>): Appointment => ({
    level: "UNIT",
    start: d("2026-01-01"),
    end: null,
    category: "LEADERSHIP",
    order: 40,
    stageKey: "scouts",
    ...over,
  });
  const rock = 30;
  assert.equal(sitsInCouncil([at({})], p, rock), true, "a unit's leader");
  assert.equal(sitsInCouncil([at({ level: "TROOP", stageKey: null })], p, rock), true, "a troop's position");
  assert.equal(sitsInCouncil([at({ level: "GROUP" })], p, rock), false, "a group's position is not a council's");
  assert.equal(sitsInCouncil([at({ stageKey: "cubs", order: 20 })], p, rock), false, "كا, below بالو");
  assert.equal(sitsInCouncil([at({ stageKey: "cubs", order: 30 })], p, rock), true, "بالو");
  assert.equal(sitsInCouncil([at({ stageKey: "cubs", order: 10, category: "ADMINISTRATIVE" })], p, rock), true, "a cubs' unit's office");
  assert.equal(sitsInCouncil([at({ end: d("2026-10-01") })], p, rock), false, "ended before the period");
  assert.equal(sitsInCouncil([at({ start: d("2026-10-31") })], p, rock), true, "any day of the period");
  assert.equal(sitsInCouncil([at({ start: d("2026-11-01") })], p, rock), false, "begun after it");
  assert.equal(sitsInCouncil([], p, rock), false);
});

test("the options and a standing, in words", () => {
  assert.deepEqual(optionLines(circular), [
    "العنصر من الأخ الثاني فما فوق: 10.00 $",
    "عضو المجلس: 10.00 $",
    "يُعفى الأخ الرابع فما فوق",
    "ويُعفى الأخ الثالث فما فوق إن كان الإخوة حتى الثالث كلّهم من المجالس",
  ]);
  assert.deepEqual(optionLines(rate("2026-09-01", "MONTHLY")), []);
  assert.equal(basisLabel({ council: true, rank: 2 }, true), "عضو مجلس، الأخ الثاني");
  assert.equal(basisLabel({ council: false, rank: 1 }, true), "عنصر، أوّل الإخوة");
  assert.equal(basisLabel({ council: false, rank: 1 }, false), "عنصر");
});
