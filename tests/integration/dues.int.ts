import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { beirutToday } from "@/lib/beirut-day";
import {
  addDuesRate,
  appoint,
  auditFund,
  cancelDuesExemption,
  cancelDuesPayment,
  cancelFundEntry,
  cancelFundTransfer,
  collectDues,
  countFunds,
  createDuesExemption,
  createDuesPlan,
  createGroup,
  createMember,
  getDuesList,
  getDuesMember,
  getDuesPlan,
  getFundBook,
  getFundEntry,
  getMemberProfileScreen,
  getTransferForm,
  joinGroup,
  linkSiblings,
  placeInUnit,
  receiveFundTransfer,
  removeDuesRate,
  sendFundTransfer,
  unlinkSiblings,
  updateDuesExemption,
  updateDuesPlan,
  updateFundEntry,
  type Actor,
} from "@/modules/registry";
import { createOrg, day, linkStagePages, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// The dues and the handovers between funds (increment 12c2;
// docs/platform/12-offices.md §7, §12, §22; D122). Each test makes the plans
// it counts; the troop's fund is shared by the whole database, so what is
// asserted of it is relative.

let org: Org;
let admin: Actor;
let troopLeader: Actor;
let deputy: Actor;
let troopTreasurer: Actor;
let leaderA: Actor;
let treasurerA: Actor;
let secA: Actor;
let treasurerB: Actor;
let groupLeader: Actor;
let groupTreasurer: Actor;
let gA: string; // a patrol of unit A, with its treasurer
let gA2: string; // another patrol of unit A: a book, nobody keeping it
let A: string;
let B: string;
let G: string;
let m1: string; // unit A, patrol gA
let m2: string; // unit A, no patrol
let m3: string; // unit A, patrol gA2
let mB: string; // unit B

const START = "2026-09-01";
const DATE = "2026-11-15";
const monthly = (more: Record<string, unknown> = {}) => ({ start: START, frequency: "MONTHLY" as const, amount: "5", currency: "USD" as const, ...more });
const audits = (action: string, targetId: string) => prisma.auditLog.findMany({ where: { action, targetId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
const iso = (d: Date) => d.toISOString().slice(0, 10);

async function member(name: string, unitId: string, groupId?: string) {
  const m = await createMember(admin, { fullName: name, gender: "MALE" });
  await placeInUnit(admin, { memberId: m.id, unitId, startDate: "2025-09-01" });
  if (groupId) await joinGroup(admin, { memberId: m.id, groupId, startDate: "2025-09-01" });
  return m.id;
}

/** A troop plan of its own, collected by `collector`, concerning `places`. */
async function troopPlan(name: string, collector: "FUND" | "UNIT" | "GROUP", places: string[], rate = monthly()) {
  return (await createDuesPlan(troopTreasurer, { place: "troop", name, collector, places, ...rate })).id;
}

before(async () => {
  org = await createOrg("dues");
  admin = org.actor;
  gA = (await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة الفهد" })).id;
  gA2 = (await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة الذئب" })).id;
  const at = { unitId: org.scoutsA.id };
  troopLeader = (await userWith("du-tl", { role: "troop_leader", org: true })).actor;
  deputy = (await userWith("du-dl", { role: "deputy_troop_leader", org: true })).actor;
  troopTreasurer = (await userWith("du-tt", { role: "troop_treasurer", org: true })).actor;
  leaderA = (await userWith("du-ul", { role: "unit_leader", ...at })).actor;
  treasurerA = (await userWith("du-ut", { role: "unit_treasurer", ...at })).actor;
  secA = (await userWith("du-us", { role: "unit_secretary", ...at })).actor;
  treasurerB = (await userWith("du-ub", { role: "unit_treasurer", unitId: org.scoutsB.id })).actor;
  groupLeader = (await userWith("du-gl", { role: "group_leader", groupId: gA })).actor;
  groupTreasurer = (await userWith("du-gt", { role: "group_treasurer", groupId: gA })).actor;
  A = `unit-${org.scoutsA.id}`;
  B = `unit-${org.scoutsB.id}`;
  G = `group-${gA}`;
  m1 = await member("ماهر دوز", org.scoutsA.id, gA);
  m2 = await member("مازن دوز", org.scoutsA.id);
  m3 = await member("منير دوز", org.scoutsA.id, gA2);
  mB = await member("بشير دوز", org.scoutsB.id);
});
after(async () => {
  await prisma.$disconnect();
});

// =================================================================== plans

test("a fund's treasurer makes its plans, for whom the fund may ask; nobody else", async () => {
  for (const actor of [troopLeader, deputy, treasurerA, leaderA]) {
    await rejectsWith(createDuesPlan(actor, { place: "troop", name: "x", collector: "UNIT", places: [A], ...monthly() }), "FORBIDDEN");
  }
  const id = await troopPlan("اشتراك الفوج", "UNIT", [A, B]);
  const log = await audits("dues.plan.create", id);
  assert.equal(log.length, 1);
  assert.deepEqual([JSON.parse(log[0].meta).collector, JSON.parse(log[0].meta).places, JSON.parse(log[0].meta).amount], ["UNIT", 2, "5.00"]);
  assert.ok(!log[0].meta.includes("اشتراك الفوج"), "no name in the log");

  // A unit's plan: its own unit, or its groups; collected by its treasurer or its groups'.
  await rejectsWith(createDuesPlan(treasurerA, { place: A, name: "x", collector: "FUND", places: [B], ...monthly() }), "DUES_PLACE");
  await rejectsWith(createDuesPlan(treasurerA, { place: A, name: "x", collector: "FUND", places: [], ...monthly() }), "DUES_PLACES_REQUIRED");
  await rejectsWith(createDuesPlan(treasurerA, { place: A, name: "x", collector: "UNIT", places: [A], ...monthly() }), "INVALID_INPUT");
  await rejectsWith(createDuesPlan(treasurerA, { place: A, name: "x", collector: "FUND", places: [A], ...monthly({ start: "2026-09-02" }) }), "DUES_RATE_START");
  await rejectsWith(createDuesPlan(treasurerA, { place: A, name: "x", collector: "FUND", places: [A], ...monthly({ amount: "5.555" }) }), "FUND_AMOUNT");
  // A group's plan concerns the group, whatever is sent.
  const g = await createDuesPlan(groupTreasurer, { place: G, name: "اشتراك الطليعة", collector: "FUND", places: [B], ...monthly() });
  assert.deepEqual(
    (await prisma.duesPlanPlace.findMany({ where: { planId: g.id } })).map((p) => [p.unitId, p.groupId]),
    [[org.scoutsA.id, gA]],
  );
  await rejectsWith(createDuesPlan(groupTreasurer, { place: G, name: "x", collector: "GROUP", ...monthly() }), "INVALID_INPUT");
});

test("the plan's treasurer renames it, changes whom it concerns, who collects (before any payment), and stops it", async () => {
  const id = await troopPlan("رسم التسجيل", "UNIT", [A]);
  assert.deepEqual(await updateDuesPlan(troopTreasurer, { planId: id, name: "رسم التسجيل" }), { changed: false });
  await updateDuesPlan(troopTreasurer, { planId: id, name: "رسم التسجيل السنوي", places: [A, B] });
  await rejectsWith(updateDuesPlan(treasurerA, { planId: id, name: "x" }), "DUES_PLAN_NOT_FOUND");
  await rejectsWith(updateDuesPlan(deputy, { planId: id, name: "x" }), "FORBIDDEN");
  await updateDuesPlan(troopTreasurer, { planId: id, collector: "GROUP" });
  await updateDuesPlan(troopTreasurer, { planId: id, collector: "UNIT" });
  await collectDues(treasurerA, { planId: id, place: A, date: DATE, items: [{ memberId: m2, period: "2026-10-01" }] });
  await rejectsWith(updateDuesPlan(troopTreasurer, { planId: id, collector: "FUND" }), "DUES_COLLECTOR_FIXED");
  // Stopped: not before a paid period, nor before it began.
  await rejectsWith(updateDuesPlan(troopTreasurer, { planId: id, endDate: "2026-10-01" }), "DUES_END");
  await rejectsWith(updateDuesPlan(troopTreasurer, { planId: id, endDate: START }), "DUES_END");
  await updateDuesPlan(troopTreasurer, { planId: id, endDate: "2027-01-01" });
  await rejectsWith(collectDues(treasurerA, { planId: id, place: A, date: DATE, items: [{ memberId: m2, period: "2027-01-01" }] }), "DUES_PERIOD");
  const view = await getDuesPlan(treasurerA, { place: A, planId: id, year: 2026 });
  assert.deepEqual(view.periods.map((p) => iso(p.start)), ["2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01"]);
  await updateDuesPlan(troopTreasurer, { planId: id, endDate: null });
  assert.equal((await getDuesPlan(treasurerA, { place: A, planId: id, year: 2026 })).periods.length, 12);
});

// ============================================================== collecting

test("each unit's treasurer collects from its members; one entry in its book for each collection", async () => {
  const id = await troopPlan("الاشتراك الشهري", "UNIT", [A, B]);
  const grid = (await getDuesPlan(treasurerA, { place: A, planId: id, year: 2026 })).grid!;
  assert.deepEqual(grid.members.map((m) => m.id).sort(), [m1, m2, m3].sort(), "unit A's members, not B's");
  assert.deepEqual(grid.members.find((m) => m.id === m1)!.cells.slice(0, 4).map((c) => c.state), ["due", "due", "due", "due"]);

  const done = await collectDues(treasurerA, {
    planId: id,
    place: A,
    date: DATE,
    items: [
      { memberId: m1, period: "2026-09-01" },
      { memberId: m1, period: "2026-10-01" },
      { memberId: m2, period: "2026-09-01" },
    ],
  });
  assert.equal(done.count, 3);
  assert.equal(done.entries.length, 1);
  const entry = await prisma.fundEntry.findUniqueOrThrow({ where: { id: done.entries[0].id } });
  assert.deepEqual([entry.kind, entry.direction, entry.amount.toString(), entry.currency, iso(entry.date), entry.unitId], ["DUES", "IN", "15", "USD", DATE, org.scoutsA.id]);
  const log = await audits("dues.collect", entry.id);
  assert.deepEqual([JSON.parse(log[0].meta).payments, JSON.parse(log[0].meta).amount], [3, "15.00"]);
  assert.ok(!log[0].meta.includes("دوز"), "no member's name in the log");

  // Once a period, at the place that collects it, a period of the plan, not far ahead, not later than today.
  await rejectsWith(collectDues(treasurerA, { planId: id, place: A, date: DATE, items: [{ memberId: m1, period: "2026-09-01" }] }), "DUES_PAID");
  await rejectsWith(
    collectDues(treasurerA, { planId: id, place: A, date: DATE, items: [{ memberId: m3, period: "2026-09-01" }, { memberId: m3, period: "2026-09-01" }] }),
    "DUES_PAID",
  );
  await rejectsWith(collectDues(treasurerB, { planId: id, place: B, date: DATE, items: [{ memberId: m1, period: "2026-11-01" }] }), "DUES_NOT_CONCERNED");
  await rejectsWith(collectDues(groupTreasurer, { planId: id, place: G, date: DATE, items: [{ memberId: m1, period: "2026-11-01" }] }), "DUES_NOT_CONCERNED");
  await rejectsWith(collectDues(treasurerA, { planId: id, place: A, date: DATE, items: [{ memberId: m1, period: "2026-11-15" }] }), "DUES_PERIOD");
  await rejectsWith(collectDues(treasurerA, { planId: id, place: A, date: DATE, items: [{ memberId: m1, period: "2026-08-01" }] }), "DUES_PERIOD");
  const today = beirutToday();
  const far = iso(new Date(Date.UTC(today.getUTCFullYear() + 1, today.getUTCMonth() + 1, 1)));
  await rejectsWith(collectDues(treasurerA, { planId: id, place: A, date: iso(today), items: [{ memberId: m1, period: far }] }), "DUES_PERIOD_FAR");
  const nextMonth = iso(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1)));
  assert.equal((await collectDues(treasurerA, { planId: id, place: A, date: iso(today), items: [{ memberId: m2, period: nextMonth }] })).count, 1, "paid ahead");
  const tomorrow = iso(new Date(today.getTime() + 86_400_000));
  await rejectsWith(collectDues(treasurerA, { planId: id, place: A, date: tomorrow, items: [{ memberId: m1, period: "2026-11-01" }] }), "FUND_FUTURE");
  await rejectsWith(collectDues(treasurerA, { planId: id, place: A, date: DATE, items: [] }), "DUES_NOTHING");
  for (const actor of [leaderA, secA, troopTreasurer]) {
    await rejectsWith(collectDues(actor, { planId: id, place: A, date: DATE, items: [{ memberId: m1, period: "2026-11-01" }] }), "FORBIDDEN");
  }

  // The grid shows it; unit B's treasurer collects from B.
  const after = (await getDuesPlan(treasurerA, { place: A, planId: id, year: 2026 })).grid!;
  const row = after.members.find((m) => m.id === m1)!;
  assert.deepEqual(row.cells.slice(0, 3).map((c) => c.state), ["paid", "paid", "due"]);
  assert.equal(row.cells[0].entry!.id, entry.id);
  assert.deepEqual([after.totals[0].paid, after.totals[0].due, after.totals[0].collected], [2, 3, 1000]);
  assert.equal((await collectDues(treasurerB, { planId: id, place: B, date: DATE, items: [{ memberId: mB, period: "2026-09-01" }] })).count, 1);
  const linked = await getFundEntry(treasurerA, A, entry.id);
  assert.equal(linked.link?.kind, "dues");
  assert.equal(linked.can.cancel, false, "a collection is corrected through its payments");
});

test("the same period marked twice at once is recorded once", async () => {
  const id = await troopPlan("اشتراك متزامن", "UNIT", [A]);
  const both = await Promise.allSettled([0, 1].map(() => collectDues(treasurerA, { planId: id, place: A, date: DATE, items: [{ memberId: m1, period: "2026-09-01" }] })));
  assert.equal(both.filter((r) => r.status === "fulfilled").length, 1);
  const refused = both.find((r) => r.status === "rejected") as PromiseRejectedResult;
  assert.equal(refused.reason.code, "DUES_PAID");
  assert.equal(await prisma.duesPayment.count({ where: { planId: id } }), 1);
});

test("a group collects from its members, the unit from those in no group with a book", async () => {
  const id = await troopPlan("اشتراك الطلائع", "GROUP", [A]);
  assert.equal((await collectDues(groupTreasurer, { planId: id, place: G, date: DATE, items: [{ memberId: m1, period: START }] })).count, 1);
  await rejectsWith(collectDues(treasurerA, { planId: id, place: A, date: DATE, items: [{ memberId: m1, period: "2026-10-01" }] }), "DUES_NOT_CONCERNED");
  assert.equal((await collectDues(treasurerA, { planId: id, place: A, date: DATE, items: [{ memberId: m2, period: START }] })).count, 1);
  await rejectsWith(collectDues(groupTreasurer, { planId: id, place: G, date: DATE, items: [{ memberId: m2, period: "2026-10-01" }] }), "DUES_NOT_CONCERNED");
  await rejectsWith(collectDues(treasurerA, { planId: id, place: A, date: DATE, items: [{ memberId: m3, period: START }] }), "DUES_NOT_CONCERNED");
  // The unit's grid lists those it collects from, and shows where the others paid.
  const atA = (await getDuesPlan(treasurerA, { place: A, planId: id, year: 2026 })).grid!;
  assert.deepEqual(atA.members.map((m) => m.id), [m2]);
  const atG = (await getDuesPlan(groupTreasurer, { place: G, planId: id, year: 2026 })).grid!;
  assert.deepEqual(atG.members.map((m) => m.id), [m1]);

  // A unit's plan for one of its patrols concerns that patrol's members only.
  const unitPlan = (await createDuesPlan(treasurerA, { place: A, name: "اشتراك طليعة الفهد", collector: "GROUP", places: [G], ...monthly() })).id;
  assert.deepEqual((await getDuesPlan(groupTreasurer, { place: G, planId: unitPlan, year: 2026 })).grid!.members.map((m) => m.id), [m1]);
  await rejectsWith(collectDues(treasurerA, { planId: unitPlan, place: A, date: DATE, items: [{ memberId: m2, period: START }] }), "DUES_NOT_CONCERNED");
});

// ============================================================== exemptions

test("the plan's treasurer exempts a member, wholly or in part; its note is for the treasurers and the leaders over it", async () => {
  const id = await troopPlan("اشتراك مع إعفاء", "UNIT", [A]);
  await rejectsWith(createDuesExemption(treasurerA, { planId: id, memberId: m3, fromDate: "2026-10-01", percent: 50 }), "DUES_PLAN_NOT_FOUND");
  await rejectsWith(createDuesExemption(deputy, { planId: id, memberId: m3, fromDate: "2026-10-01", percent: 50 }), "FORBIDDEN");
  await rejectsWith(createDuesExemption(troopTreasurer, { planId: id, memberId: mB, fromDate: "2026-10-01", percent: 50 }), "MEMBER_NOT_FOUND");
  await rejectsWith(createDuesExemption(troopTreasurer, { planId: id, memberId: m3, fromDate: "2026-10-01", untilDate: "2026-09-01", percent: 50 }), "INVALID_INPUT");
  const half = await createDuesExemption(troopTreasurer, { planId: id, memberId: m3, fromDate: "2026-10-01", untilDate: "2026-11-01", percent: 50, note: "ظروف عائلية" });
  await rejectsWith(createDuesExemption(troopTreasurer, { planId: id, memberId: m3, fromDate: "2026-11-01", percent: 100 }), "DUES_EXEMPTION_OVERLAP");
  const log = await audits("dues.exemption.create", half.id);
  assert.ok(!log[0].meta.includes("ظروف"), "no note in the log");

  const paid = await collectDues(treasurerA, {
    planId: id,
    place: A,
    date: DATE,
    items: ["2026-09-01", "2026-10-01", "2026-11-01"].map((period) => ({ memberId: m3, period })),
  });
  assert.equal((await prisma.fundEntry.findUniqueOrThrow({ where: { id: paid.entries[0].id } })).amount.toString(), "10", "5 + 2.50 + 2.50");

  // Wholly: nothing to collect.
  const whole = await createDuesExemption(troopTreasurer, { planId: id, memberId: m2, fromDate: "2026-12-01", percent: 100, note: "قائد" });
  await rejectsWith(collectDues(treasurerA, { planId: id, place: A, date: DATE, items: [{ memberId: m2, period: "2026-12-01" }] }), "DUES_EXEMPT");
  const row = (await getDuesPlan(treasurerA, { place: A, planId: id, year: 2026 })).grid!.members.find((m) => m.id === m2)!;
  assert.deepEqual(row.cells.slice(2, 5).map((c) => c.state), ["due", "exempt", "exempt"]);

  // Its note: the plan's fund's readers and the collector's treasurer; not unit A's leader.
  const note = async (actor: Actor) => (await getDuesPlan(actor, { place: A, planId: id, year: 2026 })).exemptions.find((e) => e.id === whole.id)?.note;
  assert.equal(await note(treasurerA), "قائد");
  assert.equal(await note(deputy), "قائد");
  assert.equal(await note(leaderA), null);

  // Ending it is setting its last day; cancelling it undoes it.
  await updateDuesExemption(troopTreasurer, { exemptionId: whole.id, untilDate: "2026-12-01" });
  assert.equal((await collectDues(treasurerA, { planId: id, place: A, date: DATE, items: [{ memberId: m2, period: "2027-01-01" }] })).count, 1);
  await cancelDuesExemption(troopTreasurer, { id: whole.id, reason: "سُجّل خطأً" });
  await rejectsWith(cancelDuesExemption(troopTreasurer, { id: whole.id, reason: "x" }), "DUES_EXEMPTION_CANCELLED");
  await rejectsWith(updateDuesExemption(troopTreasurer, { exemptionId: whole.id, percent: 20 }), "DUES_EXEMPTION_CANCELLED");
  assert.equal((await collectDues(treasurerA, { planId: id, place: A, date: DATE, items: [{ memberId: m2, period: "2026-12-01" }] })).count, 1);
  const member = await getDuesMember(troopTreasurer, { place: "troop", planId: id, memberId: m2 });
  assert.equal(member.exemptions[0].cancelledAt !== null, true);
  assert.equal(member.can.exempt, true);
});

// ======================================================= cancelling payments

test("a payment marked by mistake is cancelled; the rest of its collection is recorded again, the same day", async () => {
  const id = await troopPlan("اشتراك يُصحَّح", "UNIT", [A]);
  const done = await collectDues(treasurerA, {
    planId: id,
    place: A,
    date: DATE,
    items: [m1, m2, m3].map((memberId) => ({ memberId, period: START })),
  });
  const first = done.entries[0];
  const payments = await prisma.duesPayment.findMany({ where: { fundEntryId: first.id }, orderBy: { memberId: "asc" } });
  const wrong = payments.find((p) => p.memberId === m2)!;

  // The cash book does not cancel it, nor make it something else.
  await rejectsWith(cancelFundEntry(treasurerA, { entryId: first.id, reason: "x" }), "FUND_ENTRY_LINKED");
  await rejectsWith(updateFundEntry(treasurerA, { entryId: first.id, kind: "DONATION" }), "FUND_ENTRY_LINKED");
  assert.ok((await updateFundEntry(treasurerA, { entryId: first.id, notes: "جُمعت في الاجتماع" })).changed, "its notes may change");

  await rejectsWith(cancelDuesPayment(leaderA, { paymentId: wrong.id, reason: "x" }), "FORBIDDEN");
  await rejectsWith(cancelDuesPayment(troopTreasurer, { paymentId: wrong.id, reason: "x" }), "FORBIDDEN");
  await rejectsWith(cancelDuesPayment(treasurerB, { paymentId: wrong.id, reason: "x" }), "DUES_PAYMENT_NOT_FOUND");
  const res = await cancelDuesPayment(treasurerA, { paymentId: wrong.id, reason: "لم يدفع بعد" });
  const old = await prisma.fundEntry.findUniqueOrThrow({ where: { id: first.id } });
  assert.ok(old.cancelledAt);
  assert.match(old.cancelReason, /^أُلغيت دفعة منه: لم يدفع بعد$/);
  const again = await prisma.fundEntry.findUniqueOrThrow({ where: { id: res.again!.id } });
  assert.deepEqual([again.amount.toString(), iso(again.date), again.kind, again.notes, again.serial > old.serial], ["10", DATE, "DUES", "جُمعت في الاجتماع", true]);
  assert.equal(await prisma.duesPayment.count({ where: { fundEntryId: again.id, cancelledAt: null } }), 2);
  assert.equal((await prisma.duesPayment.findUniqueOrThrow({ where: { id: wrong.id } })).fundEntryId, first.id, "the cancelled one stays with the cancelled entry");
  await rejectsWith(cancelDuesPayment(treasurerA, { paymentId: wrong.id, reason: "x" }), "DUES_PAYMENT_CANCELLED");
  // It may be marked again.
  assert.equal((await collectDues(treasurerA, { planId: id, place: A, date: DATE, items: [{ memberId: m2, period: START }] })).count, 1);

  // The last of a collection: its entry is cancelled, nothing recorded again.
  const rest = await prisma.duesPayment.findMany({ where: { fundEntryId: again.id } });
  await cancelDuesPayment(treasurerA, { paymentId: rest[0].id, reason: "خطأ" });
  const third = await prisma.duesPayment.findUniqueOrThrow({ where: { id: rest[1].id } });
  const last = await cancelDuesPayment(treasurerA, { paymentId: third.id, reason: "خطأ" });
  assert.equal(last.again, null);
  assert.ok((await prisma.fundEntry.findUniqueOrThrow({ where: { id: third.fundEntryId } })).cancelledAt);
  const member = await getDuesMember(treasurerA, { place: A, planId: id, memberId: m2 });
  assert.deepEqual(member.payments.map((p) => [!!p.cancelledAt, p.canCancel]), [
    [false, true],
    [true, false],
  ]);
  assert.equal((await getDuesMember(leaderA, { place: A, planId: id, memberId: m2 })).payments[0].canCancel, false);
});

test("what the troop's treasurer audited is not collected into, nor cancelled", async () => {
  const pages = await linkStagePages();
  const unit = await prisma.orgNode.create({ data: { kind: "unit", title: "dues audited", parentId: org.troop.id, stageId: pages.scouts } });
  const place = `unit-${unit.id}`;
  const treasurer = (await userWith("du-au", { role: "unit_treasurer", unitId: unit.id })).actor;
  const m = await member("مدقّق دوز", unit.id);
  const id = (await createDuesPlan(treasurer, { place, name: "اشتراك الوحدة", collector: "FUND", places: [place], ...monthly() })).id;
  const done = await collectDues(treasurer, { planId: id, place, date: DATE, items: [{ memberId: m, period: START }] });
  await auditFund(troopTreasurer, { place, throughDate: "2026-11-30" });
  const payment = await prisma.duesPayment.findFirstOrThrow({ where: { fundEntryId: done.entries[0].id } });
  await rejectsWith(cancelDuesPayment(treasurer, { paymentId: payment.id, reason: "x" }), "FUND_AUDITED");
  await rejectsWith(collectDues(treasurer, { planId: id, place, date: "2026-11-20", items: [{ memberId: m, period: "2026-10-01" }] }), "FUND_AUDITED");
  assert.equal((await getDuesMember(treasurer, { place, planId: id, memberId: m })).payments[0].canCancel, false);
  await sqlRejects(`UPDATE "DuesPayment" SET "cancelledAt" = now(), "cancelledById" = 'sql', "cancelReason" = 'x' WHERE "id" = $1`, /RF_FUND_AUDITED/, payment.id);
});

// =================================================================== rates

test("a new amount runs from its day, after every paid period; a year is never cut", async () => {
  const id = await troopPlan("اشتراك بمبالغ", "FUND", [B]);
  await collectDues(troopTreasurer, { planId: id, place: "troop", date: DATE, items: ["2026-09-01", "2026-10-01"].map((period) => ({ memberId: mB, period })) });
  await rejectsWith(addDuesRate(troopTreasurer, { planId: id, ...monthly({ start: "2026-10-01", amount: "7" }) }), "DUES_RATE_PAID");
  await rejectsWith(addDuesRate(troopTreasurer, { planId: id, ...monthly({ start: START }) }), "DUES_RATE_TAKEN");
  await rejectsWith(addDuesRate(treasurerB, { planId: id, ...monthly({ start: "2026-11-01" }) }), "DUES_PLAN_NOT_FOUND");
  const seven = await addDuesRate(troopTreasurer, { planId: id, ...monthly({ start: "2026-11-01", amount: "7" }) });
  const view = await getDuesPlan(troopTreasurer, { place: "troop", planId: id, year: 2026 });
  assert.deepEqual(view.periods.slice(0, 3).map((p) => p.amount), [500, 500, 700]);
  assert.equal(day(view.options!.paidUntil), "2026-11-01");
  const paid = await collectDues(troopTreasurer, { planId: id, place: "troop", date: DATE, items: [{ memberId: mB, period: "2026-11-01" }] });
  assert.equal((await prisma.fundEntry.findUniqueOrThrow({ where: { id: paid.entries[0].id } })).amount.toString(), "7");
  await rejectsWith(removeDuesRate(troopTreasurer, { rateId: seven.id }), "DUES_RATE_PAID");
  await cancelDuesPayment(troopTreasurer, { paymentId: (await prisma.duesPayment.findFirstOrThrow({ where: { fundEntryId: paid.entries[0].id } })).id, reason: "خطأ" });
  await removeDuesRate(troopTreasurer, { rateId: seven.id });
  const only = await prisma.duesRate.findFirstOrThrow({ where: { planId: id } });
  await rejectsWith(removeDuesRate(troopTreasurer, { rateId: only.id }), "DUES_RATE_LAST");
  assert.equal((await audits("dues.rate.remove", id)).length, 1);

  // After a yearly amount: where one of its years ends.
  const yearly = await troopPlan("رسم سنوي", "FUND", [B], monthly({ frequency: "YEARLY", amount: "60" }));
  await rejectsWith(addDuesRate(troopTreasurer, { planId: yearly, ...monthly({ start: "2027-01-01" }) }), "DUES_RATE_YEAR");
  await addDuesRate(troopTreasurer, { planId: yearly, ...monthly({ start: "2027-09-01" }) });
  // Nor before one: a year added before a later amount would be cut by it.
  await rejectsWith(addDuesRate(troopTreasurer, { planId: yearly, ...monthly({ start: "2026-10-01", frequency: "YEARLY" }) }), "DUES_RATE_YEAR");
  await sqlRejects(
    `INSERT INTO "DuesRate" ("id", "planId", "startDate", "frequency", "amount", "currency", "createdById") VALUES ($1, $2, '2027-03-01', 'MONTHLY', 5, 'USD', 'sql')`,
    /RF_DUES_RATE_YEAR/,
    randomUUID(),
    yearly,
  );
  await sqlRejects(`UPDATE "DuesRate" SET "amount" = 9 WHERE "planId" = $1`, /RF_DUES_RATE_FIXED/, yearly);

  // A week a change cuts is not a period.
  const weekly = await troopPlan("اشتراك أسبوعي", "FUND", [B], monthly({ start: "2026-09-02", frequency: "WEEKLY", amount: "1" }));
  await addDuesRate(troopTreasurer, { planId: weekly, ...monthly({ start: "2026-11-01" }) });
  await rejectsWith(collectDues(troopTreasurer, { planId: weekly, place: "troop", date: DATE, items: [{ memberId: mB, period: "2026-10-28" }] }), "DUES_PERIOD");
  assert.equal((await collectDues(troopTreasurer, { planId: weekly, place: "troop", date: DATE, items: [{ memberId: mB, period: "2026-10-21" }] })).count, 1);
  const weeks = (await getDuesPlan(troopTreasurer, { place: "troop", planId: weekly, year: 2026 })).periods.map((p) => iso(p.start));
  assert.ok(weeks.includes("2026-10-21") && !weeks.includes("2026-10-28") && weeks.includes("2026-11-01"));
});

// =============================================================== handovers

test("money is handed up or down the branch; the other's treasurer receives it; the giver cancels it until then", async () => {
  const id = await troopPlan("اشتراك يُسلَّم", "GROUP", [A]);
  await collectDues(groupTreasurer, { planId: id, place: G, date: DATE, items: ["2026-09-01", "2026-10-01"].map((period) => ({ memberId: m1, period })) });
  const form = await getTransferForm(groupTreasurer, G);
  assert.deepEqual(form.targets.map((t) => t.key).sort(), [A, "troop"].sort());
  assert.deepEqual(form.plans.find((p) => p.id === id)!.remaining, { USD: 1000, LBP: 0 });
  await rejectsWith(getTransferForm(groupLeader, G), "FORBIDDEN");

  const waitingBefore = (await countFunds(troopTreasurer))!.toReceive;
  const send = (more: Record<string, unknown> = {}) =>
    sendFundTransfer(groupTreasurer, { from: G, to: "troop", date: "2026-11-20", amount: "10", currency: "USD", planId: id, note: "سلّمه أمين الطليعة", ...more });
  await rejectsWith(send({ to: B }), "FUND_TRANSFER_TO");
  await rejectsWith(send({ to: G }), "FUND_TRANSFER_TO");
  await rejectsWith(send({ to: A }), "FUND_TRANSFER_PLAN");
  await rejectsWith(sendFundTransfer(treasurerA, { from: G, to: "troop", date: "2026-11-20", amount: "10", currency: "USD" }), "FORBIDDEN");
  const sent = await send();
  const out = await prisma.fundEntry.findUniqueOrThrow({ where: { id: sent.id } });
  assert.deepEqual([out.kind, out.direction, out.amount.toString(), out.groupId], ["TRANSFER", "OUT", "10", gA]);
  assert.equal((await countFunds(troopTreasurer))!.toReceive, waitingBefore + 1);
  assert.deepEqual((await getDuesPlan(groupTreasurer, { place: G, planId: id, year: 2026 })).handOver!.waiting, { USD: 1000, LBP: 0 });
  await rejectsWith(cancelFundEntry(groupTreasurer, { entryId: out.id, reason: "x" }), "FUND_ENTRY_LINKED");

  // Received by the troop's treasurer, not before it was handed, not by the giver.
  await rejectsWith(receiveFundTransfer(groupTreasurer, { transferId: sent.transferId, date: "2026-11-21" }), "FORBIDDEN");
  await rejectsWith(receiveFundTransfer(treasurerA, { transferId: sent.transferId, date: "2026-11-21" }), "FUND_TRANSFER_NOT_FOUND");
  await rejectsWith(receiveFundTransfer(troopTreasurer, { transferId: sent.transferId, date: "2026-11-19" }), "FUND_TRANSFER_DATE");
  const book = await getFundBook(troopTreasurer, { place: "troop", month: "2026-11" });
  assert.ok(book.transfers.some((t) => t.id === sent.transferId && t.can.receive && !t.can.cancel));
  const got = await receiveFundTransfer(troopTreasurer, { transferId: sent.transferId, date: "2026-11-21" });
  const into = await prisma.fundEntry.findFirstOrThrow({ where: { level: "TROOP", serial: got.serial } });
  assert.deepEqual([into.kind, into.direction, into.amount.toString(), iso(into.date)], ["TRANSFER", "IN", "10", "2026-11-21"]);
  assert.equal((await countFunds(troopTreasurer))!.toReceive, waitingBefore);
  await rejectsWith(cancelFundTransfer(groupTreasurer, { transferId: sent.transferId, reason: "x" }), "FUND_TRANSFER_DONE");
  await rejectsWith(receiveFundTransfer(troopTreasurer, { transferId: sent.transferId, date: "2026-11-21" }), "FUND_TRANSFER_DONE");
  const link = (await getFundEntry(troopTreasurer, "troop", into.id)).link;
  assert.ok(link?.kind === "transfer" && !link.outgoing && link.other?.id === out.id);
  assert.deepEqual((await getDuesPlan(troopTreasurer, { place: "troop", planId: id, year: 2026 })).collectors!.find((c) => c.key === G)!.received, { USD: 1000, LBP: 0 });

  // Taken back before it is received: its entry is cancelled with it.
  const second = await sendFundTransfer(groupTreasurer, { from: G, to: A, date: DATE, amount: "3", currency: "USD", note: "" });
  await rejectsWith(cancelFundTransfer(treasurerA, { transferId: second.transferId, reason: "x" }), "FORBIDDEN");
  await cancelFundTransfer(groupTreasurer, { transferId: second.transferId, reason: "لم يُسلَّم" });
  assert.ok((await prisma.fundEntry.findUniqueOrThrow({ where: { id: second.id } })).cancelledAt);
  await rejectsWith(receiveFundTransfer(treasurerA, { transferId: second.transferId, date: DATE }), "FUND_TRANSFER_DONE");
  assert.ok(!(await getFundBook(treasurerA, { place: A, month: "2026-11" })).transfers.some((t) => t.id === second.transferId));
  const log = await audits("fund.transfer.cancel", second.transferId);
  assert.ok(!log[0].meta.includes("لم يُسلَّم"), "no reason in the log");
});

// ============================================================ who reads what

test("a plan is read where its fund is read, and at each place that collects it where that fund is read", async () => {
  const id = await troopPlan("اشتراك للقراءة", "UNIT", [A]);
  assert.ok((await getDuesList(treasurerA, A)).collected.some((p) => p.id === id));
  assert.ok((await getDuesList(leaderA, A)).collected.some((p) => p.id === id));
  assert.ok(!(await getDuesList(treasurerB, B)).collected.some((p) => p.id === id));
  await rejectsWith(getDuesList(secA, A), "FORBIDDEN");
  assert.ok((await getDuesList(deputy, "troop")).own.some((p) => p.id === id));

  await rejectsWith(getDuesPlan(treasurerB, { place: A, planId: id }), "DUES_PLAN_NOT_FOUND");
  await rejectsWith(getDuesPlan(treasurerB, { place: B, planId: id }), "DUES_PLAN_NOT_FOUND");
  await rejectsWith(getDuesPlan(secA, { place: A, planId: id }), "DUES_PLAN_NOT_FOUND");
  await rejectsWith(getDuesPlan(treasurerA, { place: "troop", planId: id }), "DUES_PLAN_NOT_FOUND");
  const atTroop = await getDuesPlan(troopLeader, { place: "troop", planId: id });
  assert.equal(atTroop.grid, null, "the troop does not collect it");
  assert.ok(atTroop.collectors!.some((c) => c.key === A));
  assert.deepEqual([atTroop.can.manage, atTroop.can.collect], [false, false]);
  const atA = await getDuesPlan(leaderA, { place: A, planId: id });
  assert.deepEqual([atA.can.manage, atA.can.collect, atA.options], [false, false, null]);
  assert.equal((await getDuesPlan(treasurerA, { place: A, planId: id })).can.collect, true);

  await rejectsWith(getDuesMember(treasurerA, { place: A, planId: id, memberId: mB }), "MEMBER_NOT_FOUND");
  await rejectsWith(getDuesMember(treasurerB, { place: A, planId: id, memberId: m1 }), "DUES_PLAN_NOT_FOUND");
  assert.equal((await getDuesMember(treasurerA, { place: A, planId: id, memberId: m1 })).can.exempt, false);
});

// ============================================================ the database

test("the database holds to the dues' rules whatever the code does", async () => {
  const id = await troopPlan("اشتراك في القاعدة", "UNIT", [A]);
  const done = await collectDues(treasurerA, { planId: id, place: A, date: DATE, items: [{ memberId: m1, period: START }] });
  const entryId = done.entries[0].id;
  const insert = `INSERT INTO "DuesPayment" ("id", "planId", "memberId", "periodStart", "amount", "currency", "level", "unitId", "groupId", "fundEntryId", "createdById")
    VALUES ($1, $2, $3, $4::date, $5, 'USD', $6::"PositionLevel", $7, NULL, $8, 'sql')`;
  const row = (memberId: string, period: string, amount: number, level = "UNIT", unitId: string | null = org.scoutsA.id) => [randomUUID(), id, memberId, period, amount, level, unitId, entryId];
  await sqlRejects(insert, /RF_DUES_AMOUNT/, ...row(m2, "2026-10-01", 4));
  await sqlRejects(insert, /RF_DUES_PERIOD/, ...row(m2, "2026-10-02", 5));
  await sqlRejects(insert, /RF_DUES_COLLECTOR/, ...row(m2, "2026-10-01", 5, "TROOP", null));
  await sqlRejects(insert, /RF_DUES_NOT_CONCERNED/, ...row(mB, "2026-10-01", 5));
  await sqlRejects(insert, /RF_DUES_ENTRY_TOTAL/, ...row(m2, "2026-10-01", 5));
  await sqlRejects(insert, /DuesPayment_once|already exists/, ...row(m1, START, 5));
  await sqlRejects(`UPDATE "DuesPayment" SET "amount" = 4 WHERE "fundEntryId" = $1`, /RF_DUES_PAYMENT_FIXED/, entryId);
  await sqlRejects(`DELETE FROM "DuesPayment" WHERE "fundEntryId" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, entryId);
  await sqlRejects(`UPDATE "FundEntry" SET "cancelledAt" = now(), "cancelledById" = 'sql', "cancelReason" = 'x' WHERE "id" = $1`, /RF_DUES_ENTRY_TOTAL/, entryId);
  await sqlRejects(`DELETE FROM "DuesPlan" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, id);
  await sqlRejects(`DELETE FROM "DuesRate" WHERE "planId" = $1`, /RF_DUES_RATE_PAID/, id);

  const t = await sendFundTransfer(treasurerA, { from: A, to: "troop", date: DATE, amount: "5", currency: "USD", note: "" });
  await sqlRejects(`UPDATE "FundTransfer" SET "amount" = 6 WHERE "id" = $1`, /RF_FUND_TRANSFER_FIXED/, t.transferId);
  await sqlRejects(`UPDATE "FundEntry" SET "cancelledAt" = now(), "cancelledById" = 'sql', "cancelReason" = 'x' WHERE "id" = $1`, /RF_FUND_TRANSFER_ENTRY/, t.id);
  await sqlRejects(`DELETE FROM "FundTransfer" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, t.transferId);
  await sqlRejects(
    `INSERT INTO "FundTransfer" ("id", "fromLevel", "fromUnitId", "toLevel", "toUnitId", "amount", "currency", "outEntryId", "createdById")
       VALUES ($1, 'UNIT', $2, 'UNIT', $3, 5, 'USD', $4, 'sql')`,
    /FundTransfer_branch|RF_FUND_TRANSFER/,
    randomUUID(),
    org.scoutsA.id,
    org.scoutsB.id,
    t.id,
  );
});

// ======================================== siblings (the members' files) and the circular 15/2026

test("siblings are linked in the members' files by whoever writes both members' personal data", async () => {
  const troopSec = (await userWith("du-ts", { role: "troop_secretary", org: true })).actor;
  const adminA = (await userWith("du-ua", { role: "unit_admin", unitId: org.scoutsA.id })).actor;
  const s1 = await member("سامي إخوة", org.scoutsA.id);
  const s2 = await member("سليم إخوة", org.scoutsA.id);
  const s3 = await member("سعيد إخوة", org.scoutsB.id);
  for (const actor of [troopTreasurer, treasurerA, secA, leaderA]) await rejectsWith(linkSiblings(actor, { memberId: s1, siblingId: s2 }), "FORBIDDEN");
  await linkSiblings(adminA, { memberId: s1, siblingId: s2 });
  await rejectsWith(linkSiblings(adminA, { memberId: s1, siblingId: s3 }), "FORBIDDEN");
  await linkSiblings(troopSec, { memberId: s3, siblingId: s1 });
  const group = async (id: string) => (await prisma.siblingLink.findFirstOrThrow({ where: { memberId: id, removedAt: null } })).groupId;
  assert.equal(await group(s3), await group(s1), "one joins the other's siblings");
  assert.equal(await group(s2), await group(s1));
  await rejectsWith(linkSiblings(troopSec, { memberId: s2, siblingId: s3 }), "SIBLING_ALREADY");
  await rejectsWith(linkSiblings(troopSec, { memberId: s2, siblingId: s2 }), "SIBLING_SELF");

  // Two families found to be one: the second's links move, the old ones stay, removed.
  const s4 = await member("سهيل إخوة", org.scoutsB.id);
  const s5 = await member("سمير إخوة", org.scoutsB.id);
  await linkSiblings(troopSec, { memberId: s4, siblingId: s5 });
  const before = await group(s4);
  await linkSiblings(troopSec, { memberId: s1, siblingId: s4 });
  assert.equal(await group(s5), await group(s1));
  assert.equal(await prisma.siblingLink.count({ where: { groupId: before, removedAt: { not: null } } }), 2);
  assert.equal(await prisma.siblingLink.count({ where: { groupId: await group(s1), removedAt: null } }), 5);

  // In the member's file: the siblings the reader reads, by name; the others counted.
  const forA = await getMemberProfileScreen(adminA, s1);
  assert.deepEqual(forA.siblings!.siblings.map((s) => s.id), [s2]);
  assert.equal(forA.siblings!.hidden, 3);
  const forTroop = await getMemberProfileScreen(troopSec, s2, { siblingSearch: "إخوة" });
  assert.equal(forTroop.siblings!.siblings.length, 4);
  assert.ok(!forTroop.siblings!.found!.some((f) => [s1, s2, s3, s4, s5].includes(f.id)), "a sibling already linked isn't offered");
  assert.equal((await getMemberProfileScreen(troopLeader, s2)).siblings!.siblings.length, 4);

  // Taking one out; the last two part.
  await rejectsWith(unlinkSiblings(adminA, { memberId: s1, siblingId: s5 }), "FORBIDDEN");
  await unlinkSiblings(troopSec, { memberId: s1, siblingId: s5 });
  assert.equal(await prisma.siblingLink.count({ where: { memberId: s5, removedAt: null } }), 0);
  await rejectsWith(unlinkSiblings(troopSec, { memberId: s1, siblingId: s5 }), "SIBLING_NOT_LINKED");
  const s6 = await member("سالم إخوة", org.scoutsA.id);
  const s7 = await member("ساري إخوة", org.scoutsA.id);
  await linkSiblings(adminA, { memberId: s6, siblingId: s7 });
  await unlinkSiblings(adminA, { memberId: s6, siblingId: s7 });
  assert.equal(await prisma.siblingLink.count({ where: { memberId: { in: [s6, s7] }, removedAt: null } }), 0, "alone, neither stays in the group");

  const log = await audits("member.siblings.link", s1);
  assert.equal(log.length, 2);
  assert.ok(!log.some((l) => l.meta.includes("إخوة")), "no name in the log");
  assert.equal((await audits("member.siblings.unlink", s1)).length, 1);

  // The database: nothing deleted; a removed link changes no more; one group at a time.
  const link = await prisma.siblingLink.findFirstOrThrow({ where: { memberId: s5 } });
  await sqlRejects(`DELETE FROM "SiblingLink" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, link.id);
  await sqlRejects(`UPDATE "SiblingLink" SET "removedById" = 'x' WHERE "id" = $1`, /RF_SIBLING_REMOVED/, link.id);
  await sqlRejects(`INSERT INTO "SiblingLink" ("id", "groupId", "memberId", "createdById") VALUES ($1, $2, $3, 'sql')`, /already exists/, randomUUID(), before, s2);
  await sqlRejects(`DELETE FROM "SiblingGroup" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, before);
  await sqlRejects(`UPDATE "SiblingGroup" SET "createdById" = 'x' WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, before);
});

test("the circular's dues: council members first, then the oldest; the fourth sibling exempt, the third when the first three sit in a council", async () => {
  const troopSec = (await userWith("du-ts2", { role: "troop_secretary", org: true })).actor;
  const born = async (name: string, unitId: string, dateOfBirth: string) => {
    const m = await createMember(admin, { fullName: name, gender: "MALE", dateOfBirth });
    await placeInUnit(admin, { memberId: m.id, unitId, startDate: "2025-09-01" });
    return m.id;
  };
  const mosaed = await prisma.position.findUniqueOrThrow({ where: { key: "assistant_mosaed" } });
  // The circular's first example: two council members and two elements, in two units.
  const c1 = await born("كمال عائلة", org.scoutsA.id, "1998-01-01");
  const c2 = await born("كريم عائلة", org.scoutsB.id, "2000-01-01");
  const e1 = await born("عادل عائلة", org.scoutsA.id, "2010-01-01");
  const e2 = await born("عامر عائلة", org.scoutsB.id, "2008-01-01");
  for (const c of [c1, c2]) await appoint(admin, { memberId: c, positionId: mosaed.id, startDate: "2026-01-01" });
  for (const s of [c2, e1, e2]) await linkSiblings(troopSec, { memberId: c1, siblingId: s });
  const circular = monthly({ amount: "15", siblingAmount: "10", councilAmount: "10", siblingsFreeFrom: 4, councilSiblingsFreeFrom: 3 });
  await rejectsWith(troopPlan("x", "UNIT", [A], { ...circular, councilAmount: "", councilSiblingAmount: "8" } as typeof circular), "DUES_COUNCIL_AMOUNT");
  await rejectsWith(troopPlan("x", "UNIT", [A], { ...circular, siblingsFreeFrom: 1 } as typeof circular), "INVALID_INPUT");
  const id = await troopPlan("اشتراك التعميم", "UNIT", [A, B], circular);
  const meta = JSON.parse((await audits("dues.plan.create", id))[0].meta);
  assert.deepEqual([meta.amount, meta.siblingAmount, meta.councilAmount, meta.siblingsFreeFrom, meta.councilSiblingsFreeFrom], ["15.00", "10.00", "10.00", 4, 3]);

  // The grid: each one's standing, and what is asked of them.
  const at = async (actor: Actor, place: string) => {
    const v = await getDuesPlan(actor, { place, planId: id, year: 2026 });
    const oct = v.periods.findIndex((p) => iso(p.start) === "2026-10-01");
    return (memberId: string) => {
      const row = v.grid!.members.find((m) => m.id === memberId)!;
      return { state: row.cells[oct].state, amount: row.cells[oct].amount, sibling: row.cells[oct].sibling ?? false, standing: row.standing };
    };
  };
  const inA = await at(treasurerA, A);
  assert.deepEqual(inA(c1), { state: "due", amount: 1000, sibling: false, standing: { council: true, rank: 1, councils: 2, siblings: 4 } });
  assert.deepEqual(inA(e1), { state: "exempt", amount: 0, sibling: true, standing: { council: false, rank: 4, councils: 2, siblings: 4 } });
  assert.deepEqual(inA(m2), { state: "due", amount: 1500, sibling: false, standing: { council: false, rank: 1, councils: 0, siblings: 1 } }, "without siblings, the whole");
  const inB = await at(treasurerB, B);
  assert.deepEqual([inB(c2).amount, inB(e2).amount, inB(e2).standing!.rank], [1000, 1000, 3]);

  // Collected, each in their unit: $30 for the four, as the circular's example.
  await collectDues(treasurerA, { planId: id, place: A, date: DATE, items: [{ memberId: c1, period: "2026-10-01" }] });
  await rejectsWith(collectDues(treasurerA, { planId: id, place: A, date: DATE, items: [{ memberId: e1, period: "2026-10-01" }] }), "DUES_EXEMPT");
  await collectDues(treasurerB, {
    planId: id,
    place: B,
    date: DATE,
    items: [
      { memberId: c2, period: "2026-10-01" },
      { memberId: e2, period: "2026-10-01" },
    ],
  });
  const paid = await prisma.duesPayment.findMany({ where: { planId: id }, orderBy: { siblingRank: "asc" } });
  assert.deepEqual(
    paid.map((p) => [p.memberId, p.council, p.siblingRank, p.amount.toString()]),
    [
      [c1, true, 1, "10"],
      [c2, true, 2, "10"],
      [e2, false, 3, "10"],
    ],
  );
  const member1 = await getDuesMember(treasurerA, { place: A, planId: id, memberId: c1 });
  assert.deepEqual([member1.payments[0].council, member1.payments[0].siblingRank], [true, 1]);

  // The database counts the same, and refuses a payment that says otherwise.
  const basis = (memberId: string, from: string, until: string) =>
    prisma.$queryRawUnsafe<{ council: boolean; rank: number; councils: number }[]>(`SELECT * FROM rf_dues_basis($1, $2, $3::date, $4::date)`, id, memberId, from, until);
  assert.deepEqual((await basis(e1, "2026-10-01", "2026-11-01"))[0], { council: false, rank: 4, councils: 2 });
  const entry = paid[0].fundEntryId;
  const insert = `INSERT INTO "DuesPayment" ("id", "planId", "memberId", "periodStart", "amount", "currency", "council", "siblingRank", "level", "unitId", "fundEntryId", "createdById")
                  VALUES ($1, $2, $3, '2026-11-01', $4, 'USD', $5, $6, 'UNIT', $7, $8, 'sql')`;
  await sqlRejects(insert, /RF_DUES_AMOUNT/, randomUUID(), id, c1, 10, true, 2, org.scoutsA.id, entry);
  await sqlRejects(insert, /RF_DUES_AMOUNT/, randomUUID(), id, c1, 15, false, 1, org.scoutsA.id, entry);
  await sqlRejects(insert, /RF_DUES_EXEMPT/, randomUUID(), id, e1, 10, false, 3, org.scoutsA.id, entry);

  // The second example: from November the third sits in a council too, and is exempt with the fourth: $20.
  await appoint(admin, { memberId: e2, positionId: mosaed.id, startDate: "2026-11-01" });
  assert.deepEqual((await basis(e2, "2026-11-01", "2026-12-01"))[0], { council: true, rank: 3, councils: 3 });
  await rejectsWith(collectDues(treasurerB, { planId: id, place: B, date: DATE, items: [{ memberId: e2, period: "2026-11-01" }] }), "DUES_EXEMPT");
  const nov = await collectDues(treasurerB, { planId: id, place: B, date: DATE, items: [{ memberId: c2, period: "2026-11-01" }] });
  assert.equal((await prisma.fundEntry.findUniqueOrThrow({ where: { id: nov.entries[0].id } })).amount.toString(), "10");

  // A sibling exempted otherwise keeps their place (the user, 2026-12-17).
  await createDuesExemption(troopTreasurer, { planId: id, memberId: c1, fromDate: "2026-09-01", untilDate: "2026-09-01", percent: 100 });
  await rejectsWith(collectDues(treasurerA, { planId: id, place: A, date: DATE, items: [{ memberId: e1, period: "2026-09-01" }] }), "DUES_EXEMPT");
  assert.equal((await basis(e1, "2026-09-01", "2026-10-01"))[0].rank, 4);

  // Who sits in a council: in a cubs' unit, not كا (below بالو), as the councils' minutes count them.
  const pages = await linkStagePages();
  const cubs = await prisma.orgNode.create({ data: { kind: "unit", title: "dues cubs", parentId: org.troop.id, stageId: pages.cubs } });
  const kaa = await born("كا الأشبال", cubs.id, "2007-01-01");
  const baloo = await born("بالو الأشبال", cubs.id, "2006-01-01");
  await appoint(admin, { memberId: kaa, positionId: (await prisma.position.findUniqueOrThrow({ where: { key: "senior_patrol_leader" } })).id, startDate: "2026-01-01" });
  await appoint(admin, { memberId: baloo, positionId: (await prisma.position.findUniqueOrThrow({ where: { key: "assistant_moaawen" } })).id, startDate: "2026-01-01" });
  const sits = async (memberId: string) =>
    (await prisma.$queryRawUnsafe<{ sits: boolean }[]>(`SELECT rf_dues_council($1, '2026-10-01'::date, '2026-11-01'::date) AS sits`, memberId))[0].sits;
  assert.deepEqual([await sits(kaa), await sits(baloo), await sits(c1), await sits(m2)], [false, true, true, false]);
});

test("the tables are closed to Supabase's API, and the functions name their schema", async () => {
  const tables = ["DuesExemption", "DuesPayment", "DuesPlan", "DuesPlanPlace", "DuesRate", "FundTransfer", "SiblingGroup", "SiblingLink"];
  const rls = await prisma.$queryRaw<{ relname: string; relrowsecurity: boolean }[]>`
    SELECT relname, relrowsecurity FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname = ANY(${tables}) ORDER BY relname`;
  assert.deepEqual(rls.map((t) => [t.relname, t.relrowsecurity]), tables.map((t) => [t, true]));
  const functions = await prisma.$queryRaw<{ proname: string; proconfig: string[] | null }[]>`
    SELECT proname, proconfig FROM pg_proc WHERE pronamespace = 'public'::regnamespace
       AND (proname LIKE 'rf\\_dues\\_%' OR proname LIKE 'rf\\_fund\\_transfer\\_%' OR proname LIKE 'rf\\_sibling\\_%'
            OR proname IN ('rf_fund_entry_agrees', 'rf_fund_entry_links'))`;
  assert.ok(functions.length >= 17, `${functions.length} functions`);
  for (const f of functions) assert.ok(f.proconfig?.some((c) => c.startsWith("search_path=")), f.proname);
});
