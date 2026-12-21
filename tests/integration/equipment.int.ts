import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { beirutToday } from "@/lib/beirut-day";
import {
  archiveGroup,
  cancelEquipmentItem,
  cancelEquipmentLoan,
  cancelEquipmentMovement,
  countEquipment,
  createEquipmentItem,
  createEquipmentLoan,
  createGroup,
  createMember,
  getEquipmentItem,
  getEquipmentItemForm,
  getLoan,
  getLoanForm,
  getLoans,
  getStocktakeForm,
  getStocktakeReport,
  getStocktakes,
  getStore,
  getStoresScreen,
  getWorkspace,
  placeInUnit,
  recordEquipmentMovement,
  recordStocktake,
  returnEquipment,
  setOfficeOptions,
  updateEquipmentItem,
  updateEquipmentLoan,
  type Actor,
} from "@/modules/registry";
import { createOrg, day, linkStagePages, position, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// The quartermasters' stores (increment 12d; docs/platform/12-offices.md §8,
// D115 question 18, D124). The troop's store is one for the whole database
// and is never stocktaken here; each test that counts serials, holdings or
// stocktakes has a store of its own.

let org: Org;
let admin: Actor;
let troopLeader: Actor;
let deputy: Actor;
let troopSec: Actor;
let troopTreasurer: Actor;
let troopKeeper: Actor;
let council: Actor;
let leaderA: Actor;
let keeperA: Actor;
let treasurerA: Actor;
let keeperB: Actor;
let groupLeader: Actor;
let groupKeeper: Actor;
let cubsGroupLeader: Actor;
let gA: string;
let gC: string; // a cubs' six: no offices, so no store
let A: string;
let B: string;
let G: string;

const iso = (d: Date) => d.toISOString().slice(0, 10);
const plusDays = (n: number) => iso(new Date(beirutToday().getTime() + n * 86_400_000));
const TODAY = () => plusDays(0);

const line = (place: string, more: Record<string, unknown> = {}) => ({
  place,
  date: plusDays(-30),
  name: "خيمة كبيرة",
  quantity: 10,
  condition: "GOOD" as const,
  source: "PURCHASE" as const,
  ...more,
});
const outside = (place: string, itemId: string, quantity: number, more: Record<string, unknown> = {}) => ({
  place,
  borrowerKind: "OUTSIDE" as const,
  borrowerName: "فوج الجيران",
  lentOn: plusDays(-5),
  dueOn: plusDays(5),
  lines: [{ itemId, quantity }],
  ...more,
});
const holding = async (actor: Actor, place: string, itemId: string) => (await getEquipmentItem(actor, place, itemId)).holding;

/** A unit of its own, with its quartermaster: its serials, holdings and stocktakes are this test's alone. */
async function freshStore(name: string) {
  const pages = await linkStagePages();
  const unit = await prisma.orgNode.create({ data: { kind: "unit", title: `equipment ${name}`, parentId: org.troop.id, stageId: pages.scouts } });
  const keeper = (await userWith(`eq-${name}`, { role: "unit_quartermaster", unitId: unit.id })).actor;
  return { unitId: unit.id, place: `unit-${unit.id}`, keeper };
}

async function member(name: string, unitId: string) {
  const m = await createMember(admin, { fullName: name, gender: "MALE" });
  await placeInUnit(admin, { memberId: m.id, unitId, startDate: "2025-09-01" });
  return m.id;
}

before(async () => {
  org = await createOrg("equipment");
  admin = org.actor;
  gA = (await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة الصقر" })).id;
  gC = (await createGroup(admin, { unitId: org.cubs.id, name: "السداسية البيضاء" })).id;
  const at = { unitId: org.scoutsA.id };
  troopLeader = (await userWith("eq-tl", { role: "troop_leader", org: true })).actor;
  deputy = (await userWith("eq-dl", { role: "deputy_troop_leader", org: true })).actor;
  troopSec = (await userWith("eq-ts", { role: "troop_secretary", org: true })).actor;
  troopTreasurer = (await userWith("eq-tt", { role: "troop_treasurer", org: true })).actor;
  troopKeeper = (await userWith("eq-tq", { role: "troop_quartermaster", org: true })).actor;
  council = (await userWith("eq-cm", { role: "troop_council_member", org: true }, { role: "unit_council_member", ...at })).actor;
  leaderA = (await userWith("eq-ul", { role: "unit_leader", ...at })).actor;
  keeperA = (await userWith("eq-uq", { role: "unit_quartermaster", ...at })).actor;
  treasurerA = (await userWith("eq-ut", { role: "unit_treasurer", ...at })).actor;
  keeperB = (await userWith("eq-ub", { role: "unit_quartermaster", unitId: org.scoutsB.id })).actor;
  groupLeader = (await userWith("eq-gl", { role: "group_leader", groupId: gA })).actor;
  groupKeeper = (await userWith("eq-gq", { role: "group_quartermaster", groupId: gA })).actor;
  cubsGroupLeader = (await userWith("eq-cl", { role: "group_leader", groupId: gC })).actor;
  A = `unit-${org.scoutsA.id}`;
  B = `unit-${org.scoutsB.id}`;
  G = `group-${gA}`;
});
after(async () => {
  await prisma.$disconnect();
});

// =============================================================== who may what

test("each level's quartermaster keeps its store, and nobody another's", async () => {
  for (const actor of [troopLeader, deputy, troopSec, troopTreasurer, council, leaderA, keeperA, groupKeeper]) {
    await rejectsWith(createEquipmentItem(actor, line("troop")), "FORBIDDEN");
  }
  for (const actor of [troopKeeper, admin, troopLeader, leaderA, treasurerA, keeperB, groupKeeper]) await rejectsWith(createEquipmentItem(actor, line(A)), "FORBIDDEN");
  for (const actor of [troopKeeper, keeperA, leaderA, groupLeader]) await rejectsWith(createEquipmentItem(actor, line(G)), "FORBIDDEN");
  assert.ok((await createEquipmentItem(troopKeeper, line("troop"))).id);
  assert.ok((await createEquipmentItem(admin, line("troop"))).id, "an «all permissions» role keeps the troop's");
  assert.ok((await createEquipmentItem(groupKeeper, line(G))).id);

  // Changing one: refused to its other readers, unknown to anyone else.
  const a = await createEquipmentItem(keeperA, line(A));
  for (const actor of [troopLeader, deputy, troopKeeper, leaderA, admin]) {
    await rejectsWith(updateEquipmentItem(actor, { itemId: a.id, notes: "x" }), "FORBIDDEN");
    await rejectsWith(cancelEquipmentItem(actor, { id: a.id, reason: "x" }), "FORBIDDEN");
    await rejectsWith(recordEquipmentMovement(actor, { kind: "LEFT", itemId: a.id, quantity: 1, date: TODAY(), reason: "LOST" }), "FORBIDDEN");
  }
  for (const actor of [keeperB, groupKeeper, groupLeader, treasurerA, troopSec, troopTreasurer, council]) {
    await rejectsWith(updateEquipmentItem(actor, { itemId: a.id, notes: "x" }), "EQUIPMENT_ITEM_NOT_FOUND");
    await rejectsWith(cancelEquipmentItem(actor, { id: a.id, reason: "x" }), "EQUIPMENT_ITEM_NOT_FOUND");
  }
  const nobody = (await userWith("eq-no")).actor;
  await rejectsWith(getStoresScreen(nobody), "FORBIDDEN");
  await rejectsWith(getStore(nobody, { place: A }), "FORBIDDEN");
});

test("a store is read by its own level; the troop's leader, deputy and quartermaster read every one; a unit's leader its groups' too (D131)", async () => {
  const reads = async (actor: Actor) => {
    const open: string[] = [];
    for (const place of ["troop", A, B, G]) {
      const ok = await getStore(actor, { place }).then(
        () => true,
        (err) => (assert.equal(err.code, "FORBIDDEN"), false),
      );
      if (ok) open.push(place);
    }
    return open;
  };
  for (const actor of [admin, troopLeader, deputy, troopKeeper]) assert.deepEqual(await reads(actor), ["troop", A, B, G]);
  assert.deepEqual(await reads(leaderA), [A, G]);
  assert.deepEqual(await reads(keeperA), [A]);
  assert.deepEqual(await reads(keeperB), [B]);
  for (const actor of [groupLeader, groupKeeper]) assert.deepEqual(await reads(actor), [G]);
  for (const actor of [troopSec, troopTreasurer, council, treasurerA]) assert.deepEqual(await reads(actor), [], "the other offices read no store");

  const all = await getStoresScreen(troopKeeper);
  const keys = all.places.map((p) => p.key);
  assert.equal(keys[0], "troop");
  for (const key of [A, B, G]) assert.ok(keys.includes(key));
  assert.ok(!keys.includes(`group-${gC}`), "a six has no offices, and no store");
  assert.deepEqual(all.places.filter((p) => p.keeps).map((p) => p.key), ["troop"]);
  assert.deepEqual((await getStoresScreen(keeperA)).places.map((p) => [p.key, p.keeps]), [[A, true]]);
  for (const [actor, sees] of [
    [keeperA, true],
    [leaderA, true],
    [groupLeader, true],
    [deputy, true],
    [troopKeeper, true],
    [troopTreasurer, false],
    [council, false],
    [treasurerA, false],
    [cubsGroupLeader, false],
  ] as const) {
    assert.equal((await getWorkspace(actor)).sections.equipment, sees);
  }
  const a = await createEquipmentItem(keeperA, line(A));
  assert.ok(await getEquipmentItem(leaderA, A, a.id));
  await rejectsWith(getEquipmentItem(keeperB, A, a.id), "FORBIDDEN");
  await rejectsWith(getEquipmentItem(keeperB, B, a.id), "EQUIPMENT_ITEM_NOT_FOUND");
  await rejectsWith(getEquipmentItem(troopKeeper, "troop", a.id), "EQUIPMENT_ITEM_NOT_FOUND");
  for (const bad of ["unit-none", "group-none", "unit-", "x"]) await rejectsWith(getStore(troopKeeper, { place: bad }), "REGISTER_NOT_FOUND");
  // The forms are for whoever keeps it.
  for (const form of [getEquipmentItemForm, getLoanForm, getStocktakeForm]) {
    await rejectsWith(form(leaderA, A), "FORBIDDEN");
    await rejectsWith(form(troopKeeper, A), "FORBIDDEN");
    assert.ok(await form(keeperA, A));
  }
});

test("a unit's leader gives an office the reading of the stores they read, never keeping one (D130)", async () => {
  const leaderB = (await userWith("eq-lb", { role: "unit_leader", unitId: org.scoutsB.id })).actor;
  const treasurer = await position("unit_treasurer");
  const role = ["dashboard.view", "funds.manage", "funds.read", "letters.read", "meetings.read"];
  const set = (on: string[]) => setOfficeOptions(leaderB, { positionId: treasurer.id, unitId: org.scoutsB.id, on: [...role, ...on] });
  await rejectsWith(set(["equipment.manage"]), "OFFICE_OPTION_NOT_YOURS");
  await set(["equipment.oversee"]);
  await set([]);
});

// =================================================================== lines

test("the serials follow one another in each store; the first may go on from the paper register, and only it corrects that", async () => {
  const { place, keeper } = await freshStore("serials");
  const first = await createEquipmentItem(keeper, line(place, { serial: 31 }));
  assert.equal(first.serial, 31);
  assert.equal((await getEquipmentItem(keeper, place, first.id)).can.renumber, true);
  await updateEquipmentItem(keeper, { itemId: first.id, serial: 32 });
  await rejectsWith(createEquipmentItem(keeper, line(place, { serial: 7 })), "EQUIPMENT_NUMBER_FIXED");
  const second = await createEquipmentItem(keeper, line(place));
  assert.equal(second.serial, 33);
  await rejectsWith(updateEquipmentItem(keeper, { itemId: first.id, serial: 1 }), "EQUIPMENT_NUMBER_FIXED");
  assert.equal((await getEquipmentItem(keeper, place, first.id)).can.renumber, false);
  await cancelEquipmentItem(keeper, { id: second.id, reason: "سُجّل مرّتين" });
  assert.equal((await createEquipmentItem(keeper, line(place))).serial, 34, "a cancelled line keeps its serial");

  const race = await freshStore("serials-race");
  const made = await Promise.all(Array.from({ length: 8 }, () => createEquipmentItem(race.keeper, line(race.place))));
  assert.deepEqual(made.map((e) => e.serial).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8]);
  // The loans are numbered per store too.
  const lent = await Promise.all(made.slice(0, 3).map((m) => createEquipmentLoan(race.keeper, outside(race.place, m.id, 1))));
  assert.deepEqual(lent.map((l) => l.serial).sort(), [1, 2, 3]);
});

test("what a line says, its value, and what is refused", async () => {
  const { place, keeper } = await freshStore("line");
  for (const [bad, code] of [
    [{ quantity: 0 }, "INVALID_INPUT"],
    [{ name: "  " }, "INVALID_INPUT"],
    [{ condition: "NEW" }, "INVALID_INPUT"],
    [{ date: plusDays(1) }, "EQUIPMENT_FUTURE"],
    [{ unitValue: "12.5", currency: "LBP" }, "EQUIPMENT_VALUE"],
    [{ unitValue: "0", currency: "USD" }, "EQUIPMENT_VALUE"],
    [{ unitValue: "abc", currency: "USD" }, "EQUIPMENT_VALUE"],
    [{ unitValue: "12", currency: null }, "EQUIPMENT_VALUE"],
  ] as const) {
    await rejectsWith(createEquipmentItem(keeper, line(place, bad)), code);
  }
  const a = await createEquipmentItem(keeper, line(place, { kind: "خيم", unitValue: "1,500,000", currency: "LBP", source: "DONATION", sourceNote: "أهل أحد الكشّافين", notes: "ملاحظة" }));
  const page = await getEquipmentItem(keeper, place, a.id);
  assert.deepEqual(
    [page.item.name, page.item.kind, page.item.unitValue, page.item.currency, page.item.source, page.item.sourceNote, page.item.condition, page.item.quantity, day(page.item.date)],
    ["خيمة كبيرة", "خيم", 150_000_000, "LBP", "DONATION", "أهل أحد الكشّافين", "GOOD", 10, plusDays(-30)],
  );
  assert.deepEqual(page.holding, { held: 10, onLoan: 0, inStore: 10 });
  assert.deepEqual(page.can, { change: true, move: true, cancel: true, renumber: true });

  await updateEquipmentItem(keeper, { itemId: a.id, name: "خيمة كشفية", unitValue: "25", currency: "USD" });
  assert.deepEqual((await updateEquipmentItem(keeper, { itemId: a.id, unitValue: "25.00", currency: "USD" })).changed, false, "the same value");
  const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "equipment.item.update", targetId: a.id } });
  assert.deepEqual(JSON.parse(audit.meta), { fields: "name,unitValue,currency" });
  await updateEquipmentItem(keeper, { itemId: a.id, unitValue: "", currency: null });
  assert.equal((await getEquipmentItem(keeper, place, a.id)).item.unitValue, null);

  // The store's register: totals, and the value of what it holds where known.
  await createEquipmentItem(keeper, line(place, { name: "طنجرة", quantity: 3, unitValue: "12.50", currency: "USD" }));
  const store = await getStore(keeper, { place });
  assert.deepEqual(store.totals, { lines: 2, held: 13, onLoan: 0, value: { USD: 3750, LBP: 0 } });
  assert.deepEqual(store.lines.map((l) => [l.serial, l.name]), [[1, "خيمة كشفية"], [2, "طنجرة"]]);
});

// =============================================================== movements

test("what leaves a line: out, moved to another store, or into a line of another condition; only what is in the store", async () => {
  const { place, keeper } = await freshStore("moves");
  const other = await freshStore("moves-to");
  const a = await createEquipmentItem(keeper, line(place, { unitValue: "40", currency: "USD", source: "DONATION", sourceNote: "متبرّع" }));
  const out = (more: Record<string, unknown>) => recordEquipmentMovement(keeper, { kind: "LEFT", itemId: a.id, quantity: 1, date: plusDays(-20), reason: "DAMAGED", ...more } as never);

  await out({ quantity: 2 });
  assert.equal((await holding(keeper, place, a.id)).held, 8);
  for (const [more, code] of [
    [{ quantity: 9 }, "EQUIPMENT_NOT_ENOUGH"],
    [{ reason: "OTHER" }, "INVALID_INPUT"], // «أخرى» says what
    [{ date: plusDays(-31) }, "EQUIPMENT_BEFORE_ITEM"],
    [{ date: plusDays(1) }, "EQUIPMENT_FUTURE"],
    [{ quantity: 0 }, "INVALID_INPUT"],
  ] as const) {
    await rejectsWith(out(more), code);
  }

  // Moved: a new line in the other store, of the same thing and condition, numbered there.
  const moved = await recordEquipmentMovement(keeper, { kind: "MOVED", itemId: a.id, quantity: 3, date: plusDays(-15), to: other.place });
  assert.equal(moved.made!.place, other.place);
  const there = await getEquipmentItem(other.keeper, other.place, moved.made!.id);
  assert.deepEqual(
    [there.item.name, there.item.quantity, there.item.condition, there.item.unitValue, there.item.source, there.item.sourceNote, there.item.serial, day(there.item.date)],
    ["خيمة كبيرة", 3, "GOOD", 4000, "DONATION", "متبرّع", 1, plusDays(-15)],
  );
  assert.deepEqual([there.from?.id, there.from?.kind, there.from?.placeKey], [a.id, "MOVED", place]);
  await rejectsWith(getEquipmentItem(keeper, other.place, moved.made!.id), "FORBIDDEN");
  for (const to of [place, `group-${gC}`, "unit-none", "x"]) {
    await rejectsWith(recordEquipmentMovement(keeper, { kind: "MOVED", itemId: a.id, quantity: 1, date: TODAY(), to }), "EQUIPMENT_MOVE_TO");
  }

  // Another condition: a new line here.
  const worn = await recordEquipmentMovement(keeper, { kind: "CONDITION", itemId: a.id, quantity: 2, date: plusDays(-10), condition: "POOR" });
  assert.equal(worn.made!.place, place);
  const wornPage = await getEquipmentItem(keeper, place, worn.made!.id);
  assert.deepEqual([wornPage.item.condition, wornPage.item.quantity, wornPage.from?.kind], ["POOR", 2, "CONDITION"]);
  await rejectsWith(recordEquipmentMovement(keeper, { kind: "CONDITION", itemId: a.id, quantity: 1, date: TODAY(), condition: "GOOD" }), "EQUIPMENT_SAME_CONDITION");
  assert.deepEqual(await holding(keeper, place, a.id), { held: 3, onLoan: 0, inStore: 3 });

  // A line a movement made goes with it, and only while nothing happened to it.
  await rejectsWith(cancelEquipmentItem(keeper, { id: worn.made!.id, reason: "x" }), "EQUIPMENT_ITEM_MADE");
  await rejectsWith(cancelEquipmentItem(keeper, { id: a.id, reason: "x" }), "EQUIPMENT_ITEM_USED");
  const lend = await createEquipmentLoan(other.keeper, outside(other.place, moved.made!.id, 1, { lentOn: plusDays(-14) }));
  await rejectsWith(cancelEquipmentMovement(keeper, { id: moved.id, reason: "خطأ" }), "EQUIPMENT_ITEM_USED");
  assert.equal((await getEquipmentItem(keeper, place, a.id)).movements.find((m) => m.id === moved.id)?.mayCancel, false);
  await cancelEquipmentLoan(other.keeper, { id: lend.id, reason: "لم تحصل" });
  assert.equal((await getEquipmentItem(keeper, place, a.id)).movements.find((m) => m.id === moved.id)?.mayCancel, true);
  await cancelEquipmentMovement(keeper, { id: moved.id, reason: "نُقلت خطأً" });
  assert.deepEqual(await holding(keeper, place, a.id), { held: 6, onLoan: 0, inStore: 6 });
  assert.ok((await getEquipmentItem(other.keeper, other.place, moved.made!.id)).item.cancelledAt, "the line it made is cancelled with it");
  await rejectsWith(cancelEquipmentMovement(keeper, { id: moved.id, reason: "x" }), "EQUIPMENT_MOVEMENT_FIXED");
  await rejectsWith(cancelEquipmentMovement(other.keeper, { id: worn.id, reason: "x" }), "EQUIPMENT_ITEM_NOT_FOUND");
  // The other store's keeper reads the cancelled line; its quantity is out of every total.
  assert.equal((await getStore(other.keeper, { place: other.place })).totals.held, 0);
});

// =================================================================== loans

test("a loan: to a member of the level, another level, or someone outside; returned once; what did not come back is lost", async () => {
  const { place, unitId, keeper } = await freshStore("loans");
  const tents = await createEquipmentItem(keeper, line(place, { quantity: 6, condition: "VERY_GOOD" }));
  const pots = await createEquipmentItem(keeper, line(place, { name: "طنجرة", quantity: 3 }));
  const elsewhere = await createEquipmentItem(keeperA, line(A));
  const scout = await member("كشّاف الفرقة", unitId);
  const notHere = await member("كشّاف فرقة أخرى", org.scoutsB.id);
  const loan = (more: Record<string, unknown>) =>
    createEquipmentLoan(keeper, { place, borrowerKind: "MEMBER", memberId: scout, lentOn: plusDays(-6), dueOn: plusDays(-1), lines: [{ itemId: tents.id, quantity: 4 }], ...more } as never);

  assert.deepEqual((await getLoanForm(keeper, place)).members.map((m) => m.id), [scout], "the level's members today");
  for (const [more, code] of [
    [{ memberId: notHere }, "EQUIPMENT_BORROWER"],
    [{ memberId: null }, "EQUIPMENT_BORROWER"],
    [{ borrowerKind: "PLACE", memberId: null, borrowerPlace: place }, "EQUIPMENT_BORROWER"],
    [{ borrowerKind: "PLACE", memberId: null, borrowerPlace: `group-${gC}` }, "EQUIPMENT_BORROWER"],
    [{ borrowerKind: "OUTSIDE", memberId: null, borrowerName: " " }, "EQUIPMENT_BORROWER"],
    [{ dueOn: plusDays(-7) }, "EQUIPMENT_DUE"],
    [{ lentOn: plusDays(1), dueOn: plusDays(2) }, "EQUIPMENT_FUTURE"],
    [{ lentOn: plusDays(-31) }, "EQUIPMENT_BEFORE_ITEM"],
    [{ lines: [{ itemId: tents.id, quantity: 7 }] }, "EQUIPMENT_NOT_ENOUGH"],
    [{ lines: [{ itemId: elsewhere.id, quantity: 1 }] }, "EQUIPMENT_ITEM_NOT_FOUND"],
    [{ lines: [] }, "INVALID_INPUT"],
    [{ lines: [{ itemId: tents.id, quantity: 1 }, { itemId: tents.id, quantity: 1 }] }, "INVALID_INPUT"],
  ] as const) {
    await rejectsWith(loan(more), code);
  }
  const l1 = await loan({ lines: [{ itemId: tents.id, quantity: 4 }, { itemId: pots.id, quantity: 1 }] });
  assert.equal(l1.serial, 1);
  assert.deepEqual(await holding(keeper, place, tents.id), { held: 6, onLoan: 4, inStore: 2 });
  await rejectsWith(recordEquipmentMovement(keeper, { kind: "LEFT", itemId: tents.id, quantity: 3, date: TODAY(), reason: "LOST" }), "EQUIPMENT_NOT_ENOUGH");
  const l2 = await loan({ borrowerKind: "PLACE", memberId: null, borrowerPlace: B, lentOn: plusDays(-2), dueOn: plusDays(5), lines: [{ itemId: tents.id, quantity: 2 }] });
  assert.equal(l2.serial, 2);
  assert.deepEqual((await getLoanForm(keeper, place)).items.map((i) => [i.id, i.inStore]), [[pots.id, 2]], "only what is in the store is lent");

  // Out: the late first; the home page counts them for the keeper.
  const list = await getLoans(keeper, { place });
  assert.deepEqual(list.loans.map((l) => [l.serial, l.state.overdue, l.borrower.kind, l.borrower.name]), [
    [1, true, "MEMBER", "كشّاف الفرقة"],
    [2, false, "PLACE", org.scoutsB.title],
  ]);
  assert.deepEqual(await countEquipment(keeper), { overdue: 1 });
  assert.equal(await countEquipment(leaderA), null, "a leader keeps no store");
  await updateEquipmentLoan(keeper, { loanId: l1.id, dueOn: plusDays(3), notes: "مدّدنا للمخيّم" });
  assert.deepEqual(await countEquipment(keeper), { overdue: 0 });
  await rejectsWith(updateEquipmentLoan(keeper, { loanId: l1.id, dueOn: plusDays(-7) }), "EQUIPMENT_DUE");

  // The return: each line once; what did not come back is lost; another condition makes a line.
  const lines = (await getLoan(keeper, place, l1.id)).lines;
  const t = lines.find((x) => x.item.id === tents.id)!;
  const p = lines.find((x) => x.item.id === pots.id)!;
  assert.deepEqual([t.condition, p.condition], ["VERY_GOOD", "GOOD"], "lent in the condition the line is in");
  const back = (more: Record<string, unknown>, returnedOn = plusDays(-1)) =>
    returnEquipment(keeper, { loanId: l1.id, returnedOn, lines: [{ loanItemId: t.id, returnedQuantity: 4, returnCondition: "VERY_GOOD", ...more }] } as never);
  for (const [more, code] of [
    [{ returnedQuantity: 5 }, "EQUIPMENT_RETURN_COUNT"],
    [{ returnedQuantity: 2, returnCondition: null }, "EQUIPMENT_RETURN_COUNT"],
    [{ returnedQuantity: 0 }, "EQUIPMENT_RETURN_COUNT"],
    [{ loanItemId: "none" }, "EQUIPMENT_LOAN_NOT_FOUND"],
  ] as const) {
    await rejectsWith(back(more), code);
  }
  await rejectsWith(back({}, plusDays(-7)), "EQUIPMENT_RETURN_EARLY");
  await rejectsWith(back({}, plusDays(1)), "EQUIPMENT_FUTURE");
  await rejectsWith(returnEquipment(troopKeeper, { loanId: l1.id, returnedOn: TODAY(), lines: [{ loanItemId: t.id, returnedQuantity: 4, returnCondition: "VERY_GOOD" }] }), "FORBIDDEN");
  await rejectsWith(returnEquipment(keeperB, { loanId: l1.id, returnedOn: TODAY(), lines: [{ loanItemId: t.id, returnedQuantity: 4, returnCondition: "VERY_GOOD" }] }), "EQUIPMENT_LOAN_NOT_FOUND");

  const r = await back({ returnedQuantity: 3, returnCondition: "GOOD", note: "تمزّقت واحدة وضاعت" });
  assert.deepEqual([r.lost, r.conditions], [1, 1]);
  const tentsNow = await getEquipmentItem(keeper, place, tents.id);
  assert.deepEqual(tentsNow.holding, { held: 2, onLoan: 2, inStore: 0 }, "6, less one lost, less three in their new condition; two still lent");
  const worn = tentsNow.movements.find((m) => m.kind === "CONDITION")!;
  assert.deepEqual([worn.quantity, worn.to?.condition, day(worn.date)], [3, "GOOD", plusDays(-1)]);
  assert.equal((await getLoan(keeper, place, l1.id)).state.out, true, "the pot is still out");
  await rejectsWith(back({}), "EQUIPMENT_LOAN_ITEM_FIXED");
  await rejectsWith(cancelEquipmentLoan(keeper, { id: l1.id, reason: "x" }), "EQUIPMENT_LOAN_RETURNED");
  await returnEquipment(keeper, { loanId: l1.id, returnedOn: TODAY(), lines: [{ loanItemId: p.id, returnedQuantity: 1, returnCondition: "GOOD" }] });
  const done = await getLoan(keeper, place, l1.id);
  assert.deepEqual([done.state.returned, done.state.lost, done.can.return, done.can.cancel], [true, 1, false, false]);

  // Cancelled while nothing came back: what it held is back in the store.
  await cancelEquipmentLoan(keeper, { id: l2.id, reason: "سُجّلت خطأً" });
  assert.deepEqual(await holding(keeper, place, tents.id), { held: 2, onLoan: 0, inStore: 2 });
  await rejectsWith(updateEquipmentLoan(keeper, { loanId: l2.id, notes: "x" }), "EQUIPMENT_LOAN_CANCELLED");
  assert.deepEqual((await getLoans(keeper, { place })).loans, [], "none out");
  assert.equal((await getLoans(keeper, { place, all: true })).loans.length, 2);
});

// ============================================================== stocktakes

test("a stocktake: every line held, counted; what was not found leaves; another condition makes a line; one a day; nothing before it", async () => {
  const { place, unitId, keeper } = await freshStore("stocktake");
  const ropes = await createEquipmentItem(keeper, line(place, { name: "حبل", quantity: 10, date: plusDays(-40) }));
  const lamps = await createEquipmentItem(keeper, line(place, { name: "فانوس", quantity: 4, condition: "EXCELLENT", date: plusDays(-40) }));
  const stoves = await createEquipmentItem(keeper, line(place, { name: "موقد", quantity: 2, date: plusDays(-40) }));
  const map = await createEquipmentItem(keeper, line(place, { name: "خريطة", quantity: 1, date: plusDays(-40) }));
  const gift = await recordEquipmentMovement(keeper, { kind: "LEFT", itemId: map.id, quantity: 1, date: plusDays(-30), reason: "GIVEN", note: "لفوج صديق" });
  const lent = await createEquipmentLoan(keeper, outside(place, stoves.id, 2));

  const form = await getStocktakeForm(keeper, place);
  assert.deepEqual(form.lines.map((l) => [l.name, l.expected, l.onLoan, l.condition]), [
    ["حبل", 10, 0, "GOOD"],
    ["فانوس", 4, 0, "EXCELLENT"],
    ["موقد", 0, 2, "GOOD"],
  ]);
  const posted = (changes: Record<string, Record<string, unknown>> = {}) =>
    form.lines.map((l) => ({ itemId: l.id, expected: l.expected, onLoan: l.onLoan, condition: l.condition, counted: l.expected, conditionFound: l.condition, ...changes[l.name] }));
  await rejectsWith(recordStocktake(keeper, { place, lines: posted({ حبل: { counted: 11 } }) as never }), "EQUIPMENT_STOCKTAKE_COUNT");
  await rejectsWith(recordStocktake(keeper, { place, lines: posted().slice(1) as never }), "EQUIPMENT_STOCKTAKE_INCOMPLETE");
  await rejectsWith(recordStocktake(keeper, { place, lines: posted({ حبل: { expected: 9, counted: 9 } }) as never }), "EQUIPMENT_STOCKTAKE_CHANGED");
  await rejectsWith(recordStocktake(keeper, { place, lines: posted({ فانوس: { condition: "GOOD" } }) as never }), "EQUIPMENT_STOCKTAKE_CHANGED");
  await rejectsWith(recordStocktake(troopKeeper, { place, lines: posted() as never }), "FORBIDDEN");
  assert.equal(await prisma.equipmentStocktake.count({ where: { unitId } }), 0, "nothing was kept of a refused one");

  const st = await recordStocktake(keeper, {
    place,
    note: "جرد الشهر",
    lines: posted({ حبل: { counted: 8, note: "ضاع اثنان في المخيّم" }, فانوس: { conditionFound: "VERY_GOOD" } }) as never,
  });
  assert.deepEqual(await holding(keeper, place, ropes.id), { held: 8, onLoan: 0, inStore: 8 });
  const lampPage = await getEquipmentItem(keeper, place, lamps.id);
  assert.deepEqual(lampPage.holding, { held: 0, onLoan: 0, inStore: 0 });
  const found = lampPage.movements[0];
  assert.deepEqual([found.kind, found.quantity, found.stocktake, found.mayCancel, found.to?.condition], ["CONDITION", 4, true, false, "VERY_GOOD"]);
  await rejectsWith(cancelEquipmentMovement(keeper, { id: found.id, reason: "x" }), "EQUIPMENT_MOVEMENT_STOCKTAKE");
  assert.deepEqual(await holding(keeper, place, stoves.id), { held: 2, onLoan: 2, inStore: 0 });

  // The report.
  const report = await getStocktakeReport(keeper, place, st.id);
  assert.deepEqual(report.totals, { lines: 3, expected: 14, counted: 12, onLoan: 2, missing: 2, conditions: 1, value: { USD: 0, LBP: 0 } });
  assert.deepEqual(report.lines.map((l) => [l.item.name, l.expected, l.counted, l.missing, l.conditionFound]), [
    ["حبل", 10, 8, 2, "GOOD"],
    ["فانوس", 4, 4, 0, "VERY_GOOD"],
    ["موقد", 0, 0, 0, "GOOD"],
  ]);
  assert.deepEqual(report.entered.map((e) => e.name), ["حبل", "فانوس", "موقد", "خريطة"]);
  assert.deepEqual(report.movements.map((m) => [m.kind, m.item.name, m.reason]), [["LEFT", "خريطة", "GIVEN"]]);
  assert.deepEqual(report.lent.map((l) => [l.serial, l.borrower.name, l.quantity]), [[1, "فوج الجيران", 2]]);
  assert.deepEqual(report.out.map((o) => [o.item.name, o.quantity, o.overdue]), [["موقد", 2, false]]);
  assert.equal(report.previous, null);
  assert.deepEqual((await getStocktakes(keeper, place)).stocktakes.map((s) => [s.lines, s.missing, s.conditions]), [[3, 2, 1]]);

  // One a day.
  assert.equal((await getStocktakeForm(keeper, place)).done, true);
  assert.equal((await getStore(keeper, { place })).stocktakeToday, true);
  await rejectsWith(recordStocktake(keeper, { place, lines: [] }), "EQUIPMENT_STOCKTAKE_ORDER");

  // Nothing dated before it; nothing recorded before it cancelled. Today is after it.
  await rejectsWith(createEquipmentItem(keeper, line(place, { date: plusDays(-1) })), "EQUIPMENT_STOCKTAKEN");
  await rejectsWith(recordEquipmentMovement(keeper, { kind: "LEFT", itemId: ropes.id, quantity: 1, date: plusDays(-1), reason: "LOST" }), "EQUIPMENT_STOCKTAKEN");
  await rejectsWith(cancelEquipmentMovement(keeper, { id: gift.id, reason: "x" }), "EQUIPMENT_STOCKTAKEN");
  await rejectsWith(cancelEquipmentLoan(keeper, { id: lent.id, reason: "x" }), "EQUIPMENT_STOCKTAKEN");
  assert.equal((await getLoan(keeper, place, lent.id)).can.cancel, false);
  const loanLine = (await getLoan(keeper, place, lent.id)).lines[0];
  await rejectsWith(returnEquipment(keeper, { loanId: lent.id, returnedOn: plusDays(-1), lines: [{ loanItemId: loanLine.id, returnedQuantity: 2, returnCondition: "GOOD" }] }), "EQUIPMENT_STOCKTAKEN");
  await returnEquipment(keeper, { loanId: lent.id, returnedOn: TODAY(), lines: [{ loanItemId: loanLine.id, returnedQuantity: 2, returnCondition: "GOOD" }] });
  const later = await createEquipmentItem(keeper, line(place, { name: "مجرفة", date: TODAY() }));
  await recordEquipmentMovement(keeper, { kind: "LEFT", itemId: ropes.id, quantity: 1, date: TODAY(), reason: "DAMAGED" });
  await cancelEquipmentItem(keeper, { id: later.id, reason: "سُجّلت خطأً" });
});

test("an archived group's store is read and takes nothing new; a cubs' six has none", async () => {
  const g = await createGroup(admin, { unitId: org.scoutsB.id, name: "طليعة الفهد" });
  const key = `group-${g.id}`;
  const keeper = (await userWith("eq-gf", { role: "group_quartermaster", groupId: g.id })).actor;
  const i = await createEquipmentItem(keeper, line(key));
  await archiveGroup(admin, { groupId: g.id });
  await rejectsWith(createEquipmentItem(keeper, line(key)), "EQUIPMENT_CLOSED");
  for (const form of [getEquipmentItemForm, getLoanForm, getStocktakeForm]) await rejectsWith(form(keeper, key), "EQUIPMENT_CLOSED");
  await rejectsWith(createEquipmentLoan(keeper, outside(key, i.id, 1)), "EQUIPMENT_CLOSED");
  await rejectsWith(recordStocktake(keeper, { place: key, lines: [] }), "EQUIPMENT_CLOSED");
  assert.equal((await getStore(troopKeeper, { place: key })).place.open, false);
  assert.ok((await getStoresScreen(troopKeeper)).places.some((p) => p.key === key), "its register is still found");
  const b = await createEquipmentItem(keeperB, line(B));
  await rejectsWith(recordEquipmentMovement(keeperB, { kind: "MOVED", itemId: b.id, quantity: 1, date: TODAY(), to: key }), "EQUIPMENT_MOVE_TO");
  const sixKeeper = (await userWith("eq-cs", { role: "group_quartermaster", groupId: gC })).actor;
  await rejectsWith(createEquipmentItem(sixKeeper, line(`group-${gC}`)), "EQUIPMENT_CLOSED");
});

test("the audit log holds what was done, never names, notes or reasons", async () => {
  const { place, unitId, keeper } = await freshStore("audit");
  const scout = await member("اسم كشّاف خاصّ", unitId);
  const a = await createEquipmentItem(keeper, line(place, { name: "اسم صنف خاصّ", sourceNote: "متبرّع خاصّ", notes: "ملاحظة خاصّة" }));
  const m = await recordEquipmentMovement(keeper, { kind: "LEFT", itemId: a.id, quantity: 1, date: TODAY(), reason: "OTHER", note: "سبب خاصّ" });
  await cancelEquipmentMovement(keeper, { id: m.id, reason: "إلغاء خاصّ" });
  const l = await createEquipmentLoan(keeper, { place, borrowerKind: "MEMBER", memberId: scout, lentOn: TODAY(), dueOn: TODAY(), notes: "ملاحظة إعارة خاصّة", lines: [{ itemId: a.id, quantity: 2 }] });
  const o = await createEquipmentLoan(keeper, outside(place, a.id, 1, { borrowerName: "مستعير خاصّ", lentOn: TODAY() }));
  const li = (await getLoan(keeper, place, l.id)).lines[0];
  await returnEquipment(keeper, { loanId: l.id, returnedOn: TODAY(), lines: [{ loanItemId: li.id, returnedQuantity: 2, returnCondition: "POOR", note: "ملاحظة رجوع خاصّة" }] });
  await cancelEquipmentLoan(keeper, { id: o.id, reason: "إلغاء إعارة خاصّ" });
  const logs = await prisma.auditLog.findMany({ where: { adminId: keeper.userId, resource: { startsWith: "equipment" } } });
  assert.deepEqual(
    [...new Set(logs.map((x) => x.action))].sort(),
    ["equipment.item.create", "equipment.loan.cancel", "equipment.loan.create", "equipment.loan.return", "equipment.movement.cancel", "equipment.movement.create"],
  );
  for (const log of logs) assert.doesNotMatch(log.meta, /خاصّ/, log.action);
});

// ================================================================ the database

const insertItem = (unitId: string, columns: Record<string, string> = {}) => {
  const all: Record<string, string> = {
    id: `'${randomUUID()}'`,
    level: `'UNIT'`,
    unitId: `'${unitId}'`,
    date: `(now() AT TIME ZONE 'Asia/Beirut')::date`,
    name: `'حبل'`,
    quantity: "3",
    condition: `'GOOD'`,
    source: `'PURCHASE'`,
    createdById: `'sql'`,
    updatedAt: "now()",
    ...columns,
  };
  return `INSERT INTO "EquipmentItem" (${Object.keys(all).map((k) => `"${k}"`).join(", ")}) VALUES (${Object.values(all).join(", ")})`;
};
const insertMovement = (itemId: string, columns: Record<string, string> = {}) => {
  const all: Record<string, string> = {
    id: `'${randomUUID()}'`,
    itemId: `'${itemId}'`,
    kind: `'LEFT'`,
    quantity: "1",
    date: `(now() AT TIME ZONE 'Asia/Beirut')::date`,
    reason: `'LOST'`,
    createdById: `'sql'`,
    ...columns,
  };
  return `INSERT INTO "EquipmentMovement" (${Object.keys(all).map((k) => `"${k}"`).join(", ")}) VALUES (${Object.values(all).join(", ")})`;
};
const insertLoan = (unitId: string, columns: Record<string, string> = {}) => {
  const all: Record<string, string> = {
    id: `'${randomUUID()}'`,
    level: `'UNIT'`,
    unitId: `'${unitId}'`,
    borrowerKind: `'OUTSIDE'`,
    borrowerName: `'فوج'`,
    lentOn: `(now() AT TIME ZONE 'Asia/Beirut')::date`,
    dueOn: `(now() AT TIME ZONE 'Asia/Beirut')::date`,
    createdById: `'sql'`,
    updatedAt: "now()",
    ...columns,
  };
  return `INSERT INTO "EquipmentLoan" (${Object.keys(all).map((k) => `"${k}"`).join(", ")}) VALUES (${Object.values(all).join(", ")})`;
};
/** Statements in one transaction, refused (at once or at commit). */
async function txRejects(statements: string[], pattern: RegExp) {
  await assert.rejects(prisma.$transaction(statements.map((s) => prisma.$executeRawUnsafe(s))), (err: unknown) => {
    assert.match(err instanceof Error ? err.message : String(err), pattern);
    return true;
  });
}

test("the database holds to a line's and a movement's rules, whatever the code does", async () => {
  const { unitId, place, keeper } = await freshStore("sql-lines");
  const other = await freshStore("sql-lines-to");
  for (const [columns, pattern] of [
    [{ level: `'TROOP'` }, /EquipmentItem_place_shape/],
    [{ unitId: `'${org.troop.id}'` }, /EquipmentItem_unitId_unitKind_fkey/], // a troop is no unit
    [{ level: `'GROUP'`, groupId: `'${gA}'` }, /EquipmentItem_groupId_unitId_fkey/], // another unit's patrol
    [{ quantity: "0" }, /EquipmentItem_quantity/],
    [{ unitValue: "10.5", currency: `'LBP'` }, /EquipmentItem_value/],
    [{ unitValue: "10" }, /EquipmentItem_value/],
    [{ unitValue: "0", currency: `'USD'` }, /EquipmentItem_value/],
    [{ name: `'  '` }, /EquipmentItem_required/],
    [{ notes: `repeat('x', 2001)` }, /EquipmentItem_lengths/],
    [{ date: `(now() AT TIME ZONE 'Asia/Beirut')::date + 1` }, /RF_EQUIPMENT_FUTURE/],
    [{ cancelledAt: "now()", cancelledById: `'x'`, cancelReason: `'x'` }, /RF_EQUIPMENT_INSERTED_CANCELLED/],
  ] as [Record<string, string>, RegExp][]) {
    await sqlRejects(insertItem(unitId, columns), pattern);
  }

  const i = await createEquipmentItem(keeper, line(place, { quantity: 5 }));
  const set = (change: string) => sqlRejects.bind(null, `UPDATE "EquipmentItem" SET ${change} WHERE id = $1`);
  await sqlRejects(`DELETE FROM "EquipmentItem" WHERE id = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, i.id);
  for (const change of [`"unitId" = '${org.scoutsB.id}'`, `"createdById" = 'x'`, `"createdAt" = now()`, `"fromItemId" = '${i.id}'`]) await set(change)(/RF_HISTORY_IDENTITY_IMMUTABLE/, i.id);
  for (const change of [`"quantity" = 6`, `"condition" = 'POOR'`, `"date" = "date" - 1`]) await set(change)(/RF_EQUIPMENT_QUANTITY_FIXED/, i.id);
  // The store's only line may be renumbered; once it has another, it may not.
  await createEquipmentItem(keeper, line(place));
  await set(`"serial" = 99999`)(/RF_EQUIPMENT_NUMBER_FIXED/, i.id);
  // A serial named where the store has lines is not taken.
  const named = randomUUID();
  await prisma.$executeRawUnsafe(insertItem(unitId, { id: `'${named}'`, serial: "5000" }));
  assert.notEqual((await prisma.equipmentItem.findUniqueOrThrow({ where: { id: named } })).serial, 5000);

  // Movements.
  for (const [columns, pattern] of [
    [{ quantity: "6" }, /RF_EQUIPMENT_NOT_ENOUGH/],
    [{ quantity: "0" }, /EquipmentMovement_quantity/],
    [{ reason: `'OTHER'` }, /EquipmentMovement_note/],
    [{ kind: `'MOVED'` }, /EquipmentMovement_shape/],
    [{ date: `'2000-01-01'` }, /RF_EQUIPMENT_BEFORE_ITEM/],
    [{ date: `(now() AT TIME ZONE 'Asia/Beirut')::date + 1` }, /RF_EQUIPMENT_FUTURE/],
    [{ cancelledAt: "now()", cancelledById: `'x'`, cancelReason: `'x'` }, /RF_EQUIPMENT_INSERTED_CANCELLED/],
  ] as [Record<string, string>, RegExp][]) {
    await sqlRejects(insertMovement(i.id, columns), pattern);
  }
  // A line that says it was made by a movement, without one; or one not like what the movement took.
  await sqlRejects(insertItem(unitId, { fromItemId: `'${i.id}'` }), /RF_EQUIPMENT_MADE_LINE/);
  const made = (store: string, columns: Record<string, string>, movement: Record<string, string>) => {
    const id = randomUUID();
    return [insertItem(store, { id: `'${id}'`, fromItemId: `'${i.id}'`, quantity: "2", ...columns }), insertMovement(i.id, { quantity: "2", reason: "NULL", toItemId: `'${id}'`, ...movement })];
  };
  await txRejects(made(other.unitId, { quantity: "3" }, { kind: `'MOVED'` }), /RF_EQUIPMENT_MADE_LINE/);
  await txRejects(made(other.unitId, { condition: `'POOR'` }, { kind: `'MOVED'` }), /RF_EQUIPMENT_MADE_LINE/);
  await txRejects(made(unitId, {}, { kind: `'MOVED'` }), /RF_EQUIPMENT_MADE_LINE/);
  await txRejects(made(unitId, {}, { kind: `'CONDITION'` }), /RF_EQUIPMENT_MADE_LINE/);
  await txRejects(made(other.unitId, { date: `(now() AT TIME ZONE 'Asia/Beirut')::date - 1` }, { kind: `'MOVED'` }), /RF_EQUIPMENT_MADE_LINE/);
  // A made line copies what it holds from the original, whatever the request said.
  const ok = made(other.unitId, { name: `'شيء آخر'`, source: `'OTHER'` }, { kind: `'MOVED'` });
  await prisma.$transaction(ok.map((s) => prisma.$executeRawUnsafe(s)));
  const copied = await prisma.equipmentItem.findFirstOrThrow({ where: { fromItemId: i.id, unitId: other.unitId } });
  assert.deepEqual([copied.name, copied.source], ["خيمة كبيرة", "PURCHASE"]);

  const m = await recordEquipmentMovement(keeper, { kind: "LEFT", itemId: i.id, quantity: 1, date: TODAY(), reason: "LOST" });
  const setM = (change: string) => sqlRejects.bind(null, `UPDATE "EquipmentMovement" SET ${change} WHERE id = $1`);
  await sqlRejects(`DELETE FROM "EquipmentMovement" WHERE id = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, m.id);
  for (const change of [`"quantity" = 2`, `"note" = 'x'`, `"reason" = 'DAMAGED'`]) await setM(change)(/RF_EQUIPMENT_MOVEMENT_FIXED/, m.id);
  // A made line is cancelled with its movement, not alone, and a movement's line not left standing.
  const mv = await recordEquipmentMovement(keeper, { kind: "MOVED", itemId: i.id, quantity: 1, date: TODAY(), to: other.place });
  await sqlRejects(`UPDATE "EquipmentItem" SET "cancelledAt" = now(), "cancelledById" = 'x', "cancelReason" = 'x' WHERE id = $1`, /RF_EQUIPMENT_ITEM_MADE/, mv.made!.id);
  await sqlRejects(`UPDATE "EquipmentMovement" SET "cancelledAt" = now(), "cancelledById" = 'x', "cancelReason" = 'x' WHERE id = $1`, /RF_EQUIPMENT_MADE_LINE/, mv.id);
});

test("the database holds to the loans' and the stocktakes' rules, whatever the code does", async () => {
  const { unitId, place, keeper } = await freshStore("sql-loans");
  const i = await createEquipmentItem(keeper, line(place, { quantity: 4, condition: "VERY_GOOD" }));
  const elsewhere = await createEquipmentItem(keeperA, line(A));
  const u = `'${unitId}'`;
  for (const [columns, pattern] of [
    [{ borrowerKind: `'PLACE'`, borrowerName: "''", borrowerLevel: `'UNIT'`, borrowerUnitId: u }, /EquipmentLoan_borrower/], // the lending store itself
    [{ borrowerName: "' '" }, /EquipmentLoan_borrower/],
    [{ borrowerKind: `'MEMBER'`, borrowerName: "''" }, /EquipmentLoan_borrower/],
    [{ dueOn: `(now() AT TIME ZONE 'Asia/Beirut')::date - 1` }, /EquipmentLoan_due/],
    [{ lentOn: `(now() AT TIME ZONE 'Asia/Beirut')::date + 1`, dueOn: `(now() AT TIME ZONE 'Asia/Beirut')::date + 2` }, /RF_EQUIPMENT_FUTURE/],
  ] as [Record<string, string>, RegExp][]) {
    await sqlRejects(insertLoan(unitId, columns), pattern);
  }
  // The serial is the database's.
  const loanId = randomUUID();
  await prisma.$executeRawUnsafe(insertLoan(unitId, { id: `'${loanId}'`, serial: "77" }));
  assert.equal((await prisma.equipmentLoan.findUniqueOrThrow({ where: { id: loanId } })).serial, 1);
  const insertLine = (itemId: string, columns: Record<string, string> = {}) => {
    const all: Record<string, string> = { id: `'${randomUUID()}'`, loanId: `'${loanId}'`, itemId: `'${itemId}'`, quantity: "1", condition: `'POOR'`, ...columns };
    return `INSERT INTO "EquipmentLoanItem" (${Object.keys(all).map((k) => `"${k}"`).join(", ")}) VALUES (${Object.values(all).join(", ")})`;
  };
  await sqlRejects(insertLine(elsewhere.id), /RF_EQUIPMENT_LOAN_STORE/);
  await sqlRejects(insertLine(i.id, { quantity: "5" }), /RF_EQUIPMENT_NOT_ENOUGH/);
  await sqlRejects(insertLine(i.id, { returnedOn: "now()", returnedQuantity: "1", returnCondition: `'GOOD'`, returnedById: `'x'`, returnedAt: "now()" }), /RF_EQUIPMENT_LOAN_ITEM_FIXED/);
  const lineId = randomUUID();
  await prisma.$executeRawUnsafe(insertLine(i.id, { id: `'${lineId}'`, quantity: "2" }));
  assert.equal((await prisma.equipmentLoanItem.findUniqueOrThrow({ where: { id: lineId } })).condition, "VERY_GOOD", "lent in the line's condition");
  const setL = (change: string) => sqlRejects.bind(null, `UPDATE "EquipmentLoanItem" SET ${change} WHERE id = $1`);
  await setL(`"quantity" = 1`)(/RF_EQUIPMENT_LOAN_ITEM_FIXED/, lineId);
  const ret = (q: string, c: string) => `"returnedOn" = (now() AT TIME ZONE 'Asia/Beirut')::date, "returnedQuantity" = ${q}, "returnCondition" = ${c}, "returnedById" = 'x', "returnedAt" = now()`;
  await setL(ret("3", `'GOOD'`))(/EquipmentLoanItem_return/, lineId);
  await setL(ret("1", "NULL"))(/EquipmentLoanItem_return/, lineId);
  await setL(ret("0", `'GOOD'`))(/EquipmentLoanItem_return/, lineId);
  await prisma.$executeRawUnsafe(`UPDATE "EquipmentLoanItem" SET ${ret("1", `'GOOD'`)} WHERE id = $1`, lineId);
  await setL(ret("2", `'GOOD'`))(/RF_EQUIPMENT_LOAN_ITEM_FIXED/, lineId);
  const setLoan = (change: string) => sqlRejects.bind(null, `UPDATE "EquipmentLoan" SET ${change} WHERE id = $1`);
  for (const change of [`"borrowerName" = 'x'`, `"lentOn" = "lentOn" - 1`, `"serial" = 9`]) await setLoan(change)(/RF_EQUIPMENT_LOAN_FIXED/, loanId);
  await setLoan(`"cancelledAt" = now(), "cancelledById" = 'x', "cancelReason" = 'x'`)(/RF_EQUIPMENT_LOAN_RETURNED/, loanId);
  await sqlRejects(`DELETE FROM "EquipmentLoan" WHERE id = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, loanId);
  assert.deepEqual(await holding(keeper, place, i.id), { held: 3, onLoan: 0, inStore: 3 }, "one came back of two: one lost");

  // Stocktakes: on their day, whole, never changed, never added to later.
  const insertStocktake = (id: string, store = unitId) =>
    `INSERT INTO "EquipmentStocktake" ("id", "level", "unitId", "date", "createdById") VALUES ('${id}', 'UNIT', '${store}', '2000-01-01', 'sql')`;
  await sqlRejects(insertStocktake(randomUUID()), /RF_EQUIPMENT_STOCKTAKE_INCOMPLETE/);
  const sid = randomUUID();
  const stLine = (columns: Record<string, string>) => {
    const all: Record<string, string> = { id: `'${randomUUID()}'`, stocktakeId: `'${sid}'`, itemId: `'${i.id}'`, expected: "3", onLoan: "0", condition: `'VERY_GOOD'`, counted: "3", conditionFound: `'VERY_GOOD'`, ...columns };
    return `INSERT INTO "EquipmentStocktakeLine" (${Object.keys(all).map((k) => `"${k}"`).join(", ")}) VALUES (${Object.values(all).join(", ")})`;
  };
  await txRejects([insertStocktake(sid), stLine({ expected: "4", counted: "4" })], /RF_EQUIPMENT_STOCKTAKE_CHANGED/);
  await txRejects([insertStocktake(sid), stLine({ condition: `'GOOD'` })], /RF_EQUIPMENT_STOCKTAKE_CHANGED/);
  await txRejects([insertStocktake(sid), stLine({ counted: "4" })], /EquipmentStocktakeLine_counts/);
  await txRejects([insertStocktake(sid), stLine({ itemId: `'${elsewhere.id}'` })], /RF_EQUIPMENT_STOCKTAKE_LINE/);
  // A change of condition found makes its line: not a line that says so without one.
  await txRejects([insertStocktake(sid), stLine({ counted: "2", conditionFound: `'POOR'` })], /RF_EQUIPMENT_STOCKTAKE_CONDITION/);
  await prisma.$transaction([insertStocktake(sid), stLine({ counted: "2" })].map((s) => prisma.$executeRawUnsafe(s)));
  const st = await prisma.equipmentStocktake.findUniqueOrThrow({ where: { id: sid } });
  assert.equal(iso(st.date), TODAY(), "on its day, whatever the request said");
  assert.deepEqual(await holding(keeper, place, i.id), { held: 2, onLoan: 0, inStore: 2 }, "what was not found left");
  const fresh = await createEquipmentItem(keeper, line(place, { date: TODAY() }));
  await sqlRejects(stLine({ itemId: `'${fresh.id}'`, expected: "10", counted: "10", condition: `'GOOD'`, conditionFound: `'GOOD'` }), /RF_EQUIPMENT_STOCKTAKE_FIXED/);
  await sqlRejects(`UPDATE "EquipmentStocktake" SET "note" = 'x' WHERE id = $1`, /RF_EQUIPMENT_STOCKTAKE_FIXED/, sid);
  await sqlRejects(`UPDATE "EquipmentStocktakeLine" SET "note" = 'x' WHERE "stocktakeId" = $1`, /RF_EQUIPMENT_STOCKTAKE_FIXED/, sid);
  await sqlRejects(`DELETE FROM "EquipmentStocktake" WHERE id = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, sid);
  await sqlRejects(insertStocktake(randomUUID()), /RF_EQUIPMENT_STOCKTAKE_ORDER/);
  // Before it: nothing dated, nothing cancelled that was recorded before it.
  await sqlRejects(insertItem(unitId, { date: `(now() AT TIME ZONE 'Asia/Beirut')::date - 1` }), /RF_EQUIPMENT_STOCKTAKEN/);
  await sqlRejects(insertLoan(unitId, { lentOn: `(now() AT TIME ZONE 'Asia/Beirut')::date - 1` }), /RF_EQUIPMENT_STOCKTAKEN/);
});

test("the tables are closed to Supabase's API, and the functions name their schema", async () => {
  const tables = ["EquipmentItem", "EquipmentLoan", "EquipmentLoanItem", "EquipmentMovement", "EquipmentStocktake", "EquipmentStocktakeLine"];
  const rls = await prisma.$queryRaw<{ relname: string; relrowsecurity: boolean }[]>`
    SELECT relname, relrowsecurity FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname = ANY(${tables}) ORDER BY relname`;
  assert.deepEqual(rls.map((t) => [t.relname, t.relrowsecurity]), tables.map((t) => [t, true]));
  const functions = await prisma.$queryRaw<{ proname: string; proconfig: string[] | null }[]>`
    SELECT proname, proconfig FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'rf\\_equipment\\_%'`;
  assert.equal(functions.length, 12);
  for (const f of functions) assert.ok(f.proconfig?.some((c) => c.startsWith("search_path=")), f.proname);
});
