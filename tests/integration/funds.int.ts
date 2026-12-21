import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { beirutToday } from "@/lib/beirut-day";
import {
  archiveGroup,
  auditFund,
  cancelFundEntry,
  countFunds,
  createActivity,
  createFundEntry,
  createGroup,
  finishFundFile,
  getFundBook,
  getFundEntry,
  getFundEntryForm,
  getFundsScreen,
  getFundYear,
  getWorkspace,
  openFundFile,
  setOfficeOptions,
  startFundFile,
  updateFundEntry,
  withdrawFundFile,
  type Actor,
} from "@/modules/registry";
import { ObjectTooLargeError, setDocumentStoreForTests, type DocumentStore } from "@/modules/registry/document-store";
import { createOrg, day, linkStagePages, position, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// The treasury's cash books (increment 12c1; docs/platform/12-offices.md §7,
// D115 questions 13–17, D121). Storage is a memory stand-in: never R2. The
// troop's fund is one for the whole database, so what is asserted of it here
// is relative; each test that counts serials, balances or audits has a fund
// of its own.

class MemoryStore implements DocumentStore {
  objects = new Map<string, Uint8Array>();
  async presignUpload(key: string, file: { contentType: string; contentLength: number }) {
    return { url: `https://storage.invalid/${key}`, headers: { "Content-Type": file.contentType } };
  }
  async read(key: string, maxBytes: number) {
    const bytes = this.objects.get(key);
    if (!bytes) return null;
    if (bytes.byteLength > maxBytes) throw new ObjectTooLargeError();
    return bytes;
  }
  async write(key: string, bytes: Uint8Array) {
    this.objects.set(key, bytes);
  }
  async remove(key: string) {
    this.objects.delete(key);
  }
  async presignDownload(key: string, o: { fileName: string; contentType: string; inline: boolean }) {
    return `https://storage.invalid/${key}?inline=${o.inline}`;
  }
}
const store = new MemoryStore();

let org: Org;
let admin: Actor;
let troopLeader: Actor;
let deputy: Actor;
let troopSec: Actor;
let troopTreasurer: Actor;
let council: Actor;
let leaderA: Actor;
let treasurerA: Actor;
let secA: Actor;
let keeperA: Actor; // the unit's quartermaster
let treasurerB: Actor;
let groupLeader: Actor;
let groupTreasurer: Actor;
let cubsGroupLeader: Actor;
let gA: string; // a patrol of unit A
let gA2: string; // another patrol of unit A
let gC: string; // a cubs' six: no offices, so no fund
let A: string;
let B: string;
let G: string;

const DATE = "2026-03-02";
const entry = (place: string, more: Record<string, unknown> = {}) => ({
  place,
  date: DATE,
  direction: "IN" as const,
  amount: "25",
  currency: "USD" as const,
  kind: "DONATION" as const,
  description: "تبرّع من أهل أحد الكشّافين",
  ...more,
});
const out = (place: string, more: Record<string, unknown> = {}) => entry(place, { direction: "OUT", kind: "PURCHASE", description: "شراء حبال", ...more });
const audits = (resource: string, id: string) =>
  prisma.auditLog.findMany({ where: { resource, targetId: id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
const pdf = () => new TextEncoder().encode(`%PDF-1.7\n% ${randomBytes(8).toString("hex")}\n%%EOF\n`);
const plusDays = (n: number) => new Date(beirutToday().getTime() + n * 86_400_000).toISOString().slice(0, 10);

/** A unit of its own, with its treasurer: its serials, balances and audits are this test's alone. */
async function freshFund(name: string) {
  const pages = await linkStagePages();
  const unit = await prisma.orgNode.create({ data: { kind: "unit", title: `funds ${name}`, parentId: org.troop.id, stageId: pages.scouts } });
  const treasurer = (await userWith(`fu-${name}`, { role: "unit_treasurer", unitId: unit.id })).actor;
  return { unitId: unit.id, place: `unit-${unit.id}`, treasurer };
}

/** The page's three steps; the browser's PUT is the bytes written to the incoming key. */
async function upload(actor: Actor, fundEntryId: string, bytes = pdf(), { fileName = "فاتورة.pdf", mimeType = "application/pdf" } = {}) {
  const started = await startFundFile(actor, { fundEntryId, fileName, mimeType, sizeBytes: bytes.byteLength });
  const { incomingKey } = await prisma.registerUpload.findUniqueOrThrow({ where: { id: started.uploadId } });
  store.objects.set(incomingKey, bytes);
  return { ...(await finishFundFile(actor, { fundEntryId, uploadId: started.uploadId })), uploadId: started.uploadId };
}

before(async () => {
  setDocumentStoreForTests(store);
  org = await createOrg("funds");
  admin = org.actor;
  gA = (await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة الصقر" })).id;
  gA2 = (await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة النمر" })).id;
  gC = (await createGroup(admin, { unitId: org.cubs.id, name: "السداسية البيضاء" })).id;
  const at = { unitId: org.scoutsA.id };
  troopLeader = (await userWith("fu-tl", { role: "troop_leader", org: true })).actor;
  deputy = (await userWith("fu-dl", { role: "deputy_troop_leader", org: true })).actor;
  troopSec = (await userWith("fu-ts", { role: "troop_secretary", org: true })).actor;
  troopTreasurer = (await userWith("fu-tt", { role: "troop_treasurer", org: true })).actor;
  council = (await userWith("fu-cm", { role: "troop_council_member", org: true }, { role: "unit_council_member", ...at })).actor;
  leaderA = (await userWith("fu-ul", { role: "unit_leader", ...at })).actor;
  treasurerA = (await userWith("fu-ut", { role: "unit_treasurer", ...at })).actor;
  secA = (await userWith("fu-us", { role: "unit_secretary", ...at })).actor;
  keeperA = (await userWith("fu-uq", { role: "unit_quartermaster", ...at })).actor;
  treasurerB = (await userWith("fu-ub", { role: "unit_treasurer", unitId: org.scoutsB.id })).actor;
  groupLeader = (await userWith("fu-gl", { role: "group_leader", groupId: gA })).actor;
  groupTreasurer = (await userWith("fu-gt", { role: "group_treasurer", groupId: gA })).actor;
  cubsGroupLeader = (await userWith("fu-cl", { role: "group_leader", groupId: gC })).actor;
  A = `unit-${org.scoutsA.id}`;
  B = `unit-${org.scoutsB.id}`;
  G = `group-${gA}`;
});
after(async () => {
  setDocumentStoreForTests(null);
  await prisma.$disconnect();
});

// ================================================================= serials

test("the serials follow one another in each fund; the first may go on from the paper book, and only it corrects that", async () => {
  const { place, treasurer } = await freshFund("serials");
  const first = await createFundEntry(treasurer, entry(place, { kind: "OPENING", description: "رصيد منقول من الدفتر", serial: 57 }));
  assert.equal(first.serial, 57);
  await updateFundEntry(treasurer, { entryId: first.id, serial: 58 });
  const correction = JSON.parse((await audits("fund-entry", first.id)).at(-1)!.meta);
  assert.deepEqual([correction.fields, correction.from, correction.to], ["serial", 57, 58]);
  assert.equal((await getFundEntry(treasurer, place, first.id)).can.renumber, true);

  await rejectsWith(createFundEntry(treasurer, entry(place, { serial: 7 })), "FUND_NUMBER_FIXED");
  const second = await createFundEntry(treasurer, out(place));
  assert.equal(second.serial, 59);
  await rejectsWith(updateFundEntry(treasurer, { entryId: first.id, serial: 1 }), "FUND_NUMBER_FIXED");
  assert.equal((await getFundEntry(treasurer, place, first.id)).can.renumber, false);
  // A cancelled entry keeps its serial; the next goes on.
  await cancelFundEntry(treasurer, { entryId: second.id, reason: "سُجّل مرّتين" });
  assert.equal((await createFundEntry(treasurer, out(place))).serial, 60);
  // Each fund numbers its own.
  const other = await freshFund("serials-2");
  assert.equal((await createFundEntry(other.treasurer, entry(other.place))).serial, 1);
});

test("entries recorded at the same moment take different serials, with no gap", async () => {
  const { place, treasurer } = await freshFund("race");
  const made = await Promise.all(Array.from({ length: 8 }, () => createFundEntry(treasurer, entry(place))));
  assert.deepEqual(made.map((e) => e.serial).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8]);
});

// =============================================================== who may what

test("each level's treasurer keeps its fund, and nobody another's", async () => {
  for (const actor of [troopLeader, deputy, troopSec, council, leaderA, treasurerA, groupTreasurer]) {
    await rejectsWith(createFundEntry(actor, entry("troop")), "FORBIDDEN");
  }
  for (const actor of [troopTreasurer, admin, troopLeader, leaderA, secA, keeperA, treasurerB, groupTreasurer]) await rejectsWith(createFundEntry(actor, entry(A)), "FORBIDDEN");
  for (const actor of [troopTreasurer, treasurerA, leaderA, groupLeader]) await rejectsWith(createFundEntry(actor, entry(G)), "FORBIDDEN");
  assert.ok((await createFundEntry(troopTreasurer, entry("troop"))).id);
  assert.ok((await createFundEntry(admin, entry("troop"))).id, "an «all permissions» role keeps the troop's");
  assert.ok((await createFundEntry(groupTreasurer, entry(G))).id);

  // Changing one: refused to its other readers, unknown to anyone else.
  const a = await createFundEntry(treasurerA, entry(A));
  for (const actor of [troopLeader, deputy, troopTreasurer, leaderA, admin]) {
    await rejectsWith(updateFundEntry(actor, { entryId: a.id, notes: "x" }), "FORBIDDEN");
    await rejectsWith(cancelFundEntry(actor, { entryId: a.id, reason: "x" }), "FORBIDDEN");
    await rejectsWith(startFundFile(actor, { fundEntryId: a.id, fileName: "a.pdf", mimeType: "application/pdf", sizeBytes: 10 }), "FORBIDDEN");
  }
  for (const actor of [treasurerB, groupTreasurer, groupLeader, keeperA, secA, troopSec, council]) {
    await rejectsWith(updateFundEntry(actor, { entryId: a.id, notes: "x" }), "FUND_ENTRY_NOT_FOUND");
    await rejectsWith(cancelFundEntry(actor, { entryId: a.id, reason: "x" }), "FUND_ENTRY_NOT_FOUND");
  }
  // Someone with no role is nobody.
  const nobody = (await userWith("fu-no")).actor;
  await rejectsWith(getFundsScreen(nobody), "FORBIDDEN");
  await rejectsWith(getFundBook(nobody, { place: A }), "FORBIDDEN");
});

test("a fund is read by its own level; the troop's leader, deputy and treasurer read every one; a unit's leader its groups' too (D131)", async () => {
  const reads = async (actor: Actor) => {
    const open: string[] = [];
    for (const place of ["troop", A, B, G]) {
      const ok = await getFundBook(actor, { place }).then(
        () => true,
        (err) => (assert.equal(err.code, "FORBIDDEN"), false),
      );
      if (ok) open.push(place);
    }
    return open;
  };
  for (const actor of [admin, troopLeader, deputy, troopTreasurer]) assert.deepEqual(await reads(actor), ["troop", A, B, G]);
  assert.deepEqual(await reads(leaderA), [A, G]);
  assert.deepEqual(await reads(treasurerA), [A]);
  assert.deepEqual(await reads(treasurerB), [B]);
  for (const actor of [groupLeader, groupTreasurer]) assert.deepEqual(await reads(actor), [G]);
  for (const actor of [troopSec, council, secA, keeperA]) assert.deepEqual(await reads(actor), [], "the other offices read no fund");

  // The list, the menu and the entry itself say the same.
  const own = await getFundsScreen(treasurerA);
  assert.deepEqual(own.places.map((p) => [p.key, p.keeps, p.audits]), [[A, true, false]]);
  const all = await getFundsScreen(troopTreasurer);
  const keys = all.places.map((p) => p.key);
  assert.equal(keys[0], "troop");
  for (const key of [A, B, G]) assert.ok(keys.includes(key));
  assert.ok(!keys.includes(`group-${gC}`), "a six has no offices, and no fund");
  assert.deepEqual(all.places.filter((p) => p.keeps).map((p) => p.key), ["troop"]);
  assert.ok(all.places.filter((p) => p.audits).every((p) => p.key !== "troop"), "the troop's own fund is not audited here");
  assert.ok(all.places.find((p) => p.key === A)?.audits);
  assert.equal((await getFundsScreen(troopLeader)).places.some((p) => p.audits), false, "the troop's leader reads, and audits nothing");
  for (const [actor, sees] of [[treasurerA, true], [leaderA, true], [groupLeader, true], [deputy, true], [troopSec, false], [council, false], [keeperA, false], [cubsGroupLeader, false]] as const) {
    assert.equal((await getWorkspace(actor)).sections.funds, sees);
  }
  const a = await createFundEntry(treasurerA, entry(A));
  assert.ok(await getFundEntry(leaderA, A, a.id));
  await rejectsWith(getFundEntry(treasurerB, A, a.id), "FORBIDDEN");
  await rejectsWith(getFundEntry(treasurerB, B, a.id), "FUND_ENTRY_NOT_FOUND");
  await rejectsWith(getFundEntry(troopTreasurer, "troop", a.id), "FUND_ENTRY_NOT_FOUND");
  for (const bad of ["unit-none", "group-none", "files", "unit-", "x"]) await rejectsWith(getFundBook(troopTreasurer, { place: bad }), "REGISTER_NOT_FOUND");
  // The form is for whoever keeps it.
  await rejectsWith(getFundEntryForm(leaderA, A), "FORBIDDEN");
  await rejectsWith(getFundEntryForm(troopTreasurer, A), "FORBIDDEN");
  assert.ok(await getFundEntryForm(treasurerA, A));
});

test("a unit's leader gives an office the reading of the funds they read, never the book or the audit (D130)", async () => {
  const leaderB = (await userWith("fu-lb", { role: "unit_leader", unitId: org.scoutsB.id })).actor;
  const quartermaster = await position("unit_quartermaster");
  const role = ["dashboard.view", "equipment.manage", "equipment.read", "letters.read", "meetings.read"];
  const set = (on: string[]) => setOfficeOptions(leaderB, { positionId: quartermaster.id, unitId: org.scoutsB.id, on: [...role, ...on] });
  for (const permission of ["funds.manage", "funds.audit"]) await rejectsWith(set([permission]), "OFFICE_OPTION_NOT_YOURS");
  await set(["funds.oversee"]);
  await set([]);
});

// ================================================================ an entry

test("what an entry says, and what is refused", async () => {
  for (const [bad, code] of [
    [entry(A, { amount: "" }), "INVALID_INPUT"],
    [entry(A, { amount: "abc" }), "FUND_AMOUNT"],
    [entry(A, { amount: "0" }), "FUND_AMOUNT"],
    [entry(A, { amount: "-5" }), "FUND_AMOUNT"],
    [entry(A, { amount: "12.345" }), "FUND_AMOUNT"],
    [entry(A, { amount: "1500.5", currency: "LBP" }), "FUND_AMOUNT"], // the pound is whole
    [entry(A, { currency: "EUR" }), "INVALID_INPUT"],
    [entry(A, { kind: "OPENING", direction: "OUT" }), "INVALID_INPUT"],
    [entry(A, { description: "  " }), "INVALID_INPUT"],
    [entry(A, { date: plusDays(1) }), "FUND_FUTURE"],
    [entry(A, { date: "2026-02-30" }), "INVALID_INPUT"],
    [entry(A, { serial: 0 }), "INVALID_INPUT"],
    [entry(A, { serial: 100_000 }), "INVALID_INPUT"],
  ] as const) {
    await rejectsWith(createFundEntry(treasurerA, bad as Parameters<typeof createFundEntry>[1]), code);
  }

  // Typed as people type: Arabic digits, the thousands set apart.
  const usd = await createFundEntry(treasurerA, entry(A, { amount: "١٬٥٠٠٫٥", notes: "سُلّم نقدًا" }));
  const lbp = await createFundEntry(treasurerA, out(A, { amount: "1,500,000", currency: "LBP" }));
  const page = await getFundEntry(treasurerA, A, usd.id);
  assert.deepEqual(
    [page.entry.amount, page.entry.currency, page.entry.direction, page.entry.createdBy, page.entry.updatedAt, page.entry.notes],
    [150050, "USD", "IN", "fu-ut", null, "سُلّم نقدًا"],
  );
  assert.equal((await getFundEntry(treasurerA, A, lbp.id)).entry.amount, 150_000_000);
  assert.deepEqual([page.can.change, page.can.addFiles, page.can.withdrawFiles, page.auditedThrough], [true, true, true, null]);

  // Corrected: only what changed is recorded, by name; the amount is the log's, the text never.
  assert.deepEqual(await updateFundEntry(treasurerA, { entryId: usd.id, description: "تبرّع من أهل أحد الكشّافين", notes: "سُلّم نقدًا" }), { changed: false });
  await updateFundEntry(treasurerA, { entryId: usd.id, description: "تبرّع للمخيّم", date: "2026-03-01" });
  await rejectsWith(updateFundEntry(treasurerA, { entryId: usd.id, date: plusDays(1) }), "FUND_FUTURE");
  const log = await audits("fund-entry", usd.id);
  assert.deepEqual(log.map((e) => e.action), ["fund.entry.create", "fund.entry.update"]);
  const created = JSON.parse(log[0].meta);
  assert.deepEqual([created.serial, created.direction, created.currency, created.amount, created.kind, created.date], [usd.serial, "IN", "USD", "1500.5", "DONATION", DATE]);
  assert.deepEqual(JSON.parse(log[1].meta), { fields: "date,description" });
  assert.doesNotMatch(JSON.stringify(log), /تبرّع|نقدًا|الكشّافين|المخيّم/, "the log holds no entry's text");
  assert.equal((await getFundEntry(treasurerA, A, usd.id)).entry.updatedBy, "fu-ut");
  // The amount itself is not a field to correct: the request's is ignored.
  await updateFundEntry(treasurerA, { entryId: usd.id, notes: "x", amount: "1" } as Parameters<typeof updateFundEntry>[1]);
  assert.equal((await getFundEntry(treasurerA, A, usd.id)).entry.amount, 150050);
});

test("the opening balance: once in each currency, while it stands", async () => {
  const { place, treasurer } = await freshFund("opening");
  const opening = { kind: "OPENING", description: "رصيد منقول" } as const;
  const usd = await createFundEntry(treasurer, entry(place, opening));
  await rejectsWith(createFundEntry(treasurer, entry(place, opening)), "FUND_OPENING_TAKEN");
  assert.ok(await createFundEntry(treasurer, entry(place, { ...opening, currency: "LBP", amount: "2000000" })));
  const donation = await createFundEntry(treasurer, entry(place));
  await rejectsWith(updateFundEntry(treasurer, { entryId: donation.id, kind: "OPENING" }), "FUND_OPENING_TAKEN");
  const spent = await createFundEntry(treasurer, out(place));
  await rejectsWith(updateFundEntry(treasurer, { entryId: spent.id, kind: "OPENING" }), "INVALID_INPUT");
  assert.deepEqual((await getFundEntryForm(treasurer, place)).openingsTaken.sort(), ["LBP", "USD"]);
  // Cancelled, it may be recorded again.
  await cancelFundEntry(treasurer, { entryId: usd.id, reason: "مبلغ خاطئ" });
  await updateFundEntry(treasurer, { entryId: donation.id, kind: "OPENING" });
  assert.deepEqual((await getFundEntry(treasurer, place, donation.id)).entry.kind, "OPENING");

  // Two at once: one is recorded, the other told why.
  const other = await freshFund("opening-race");
  const results = await Promise.allSettled([1, 2, 3].map(() => createFundEntry(other.treasurer, entry(other.place, opening))));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  for (const r of results) if (r.status === "rejected") assert.equal(r.reason.code, "FUND_OPENING_TAKEN");
});

test("an entry's activity is of the fund's branch of the troop", async () => {
  const outing = (await prisma.scoutingActivityType.findUniqueOrThrow({ where: { key: "outing" } })).id;
  const weekly = (await prisma.scoutingActivityType.findUniqueOrThrow({ where: { key: "weekly_meeting" } })).id;
  const at = (level: "TROOP" | "UNIT" | "GROUP", where: object, title: string, typeId = outing) =>
    createActivity(admin, { typeId, level, ...where, title, startDate: plusDays(-10) });
  const troopCamp = await at("TROOP", {}, "مخيّم الفوج");
  const unitHike = await at("UNIT", { unitId: org.scoutsA.id }, "مسير الفرقة");
  const patrolDay = await at("GROUP", { groupId: gA }, "يوم الطليعة");
  const sisterDay = await at("GROUP", { groupId: gA2 }, "يوم الطليعة الأخرى");
  const otherUnit = await at("UNIT", { unitId: org.scoutsB.id }, "رحلة فرقة ب");
  const meeting = await at("UNIT", { unitId: org.scoutsA.id }, "اجتماع أسبوعي", weekly);

  for (const ok of [troopCamp, unitHike, patrolDay, sisterDay]) assert.ok(await createFundEntry(treasurerA, out(A, { activityId: ok.id })), "the unit's, its groups' and the troop's");
  await rejectsWith(createFundEntry(treasurerA, out(A, { activityId: otherUnit.id })), "FUND_ACTIVITY");
  for (const ok of [troopCamp, unitHike, patrolDay]) assert.ok(await createFundEntry(groupTreasurer, out(G, { activityId: ok.id })), "the group's, its unit's and the troop's");
  for (const bad of [sisterDay, otherUnit]) await rejectsWith(createFundEntry(groupTreasurer, out(G, { activityId: bad.id })), "FUND_ACTIVITY");
  await rejectsWith(createFundEntry(groupTreasurer, out(G, { activityId: "no-such-activity" })), "FUND_ACTIVITY");
  assert.ok(await createFundEntry(troopTreasurer, out("troop", { activityId: otherUnit.id })), "the troop's fund pays for any");

  // The form offers the branch's, not the weekly meetings.
  const offered = (await getFundEntryForm(groupTreasurer, G)).activities.map((a) => a.id);
  for (const id of [troopCamp.id, unitHike.id, patrolDay.id]) assert.ok(offered.includes(id));
  for (const id of [sisterDay.id, otherUnit.id, meeting.id]) assert.ok(!offered.includes(id));
  // Changed to another's: refused the same way; the book names it.
  const e = await createFundEntry(groupTreasurer, out(G, { activityId: patrolDay.id, date: plusDays(0) }));
  await rejectsWith(updateFundEntry(groupTreasurer, { entryId: e.id, activityId: otherUnit.id }), "FUND_ACTIVITY");
  await updateFundEntry(groupTreasurer, { entryId: e.id, activityId: null });
  await updateFundEntry(groupTreasurer, { entryId: e.id, activityId: troopCamp.id });
  const line = (await getFundBook(groupLeader, { place: G })).lines.find((l) => l.id === e.id)!;
  assert.deepEqual([line.activity?.title, line.activity?.where], ["مخيّم الفوج", "الفوج"]);
});

test("a cancelled entry stays in the book with its serial and the reason, out of every total, and nothing of it changes", async () => {
  const { place, treasurer } = await freshFund("cancel");
  const kept = await createFundEntry(treasurer, entry(place, { amount: "40" }));
  const e = await createFundEntry(treasurer, out(place, { amount: "15" }));
  await rejectsWith(cancelFundEntry(treasurer, { entryId: e.id, reason: " " }), "INVALID_INPUT");
  await cancelFundEntry(treasurer, { entryId: e.id, reason: "سُجّل بالخطأ" });
  const page = await getFundEntry(treasurer, place, e.id);
  assert.deepEqual([page.entry.cancelReason, page.entry.cancelledBy, page.entry.serial], ["سُجّل بالخطأ", "fu-cancel", 2]);
  for (const change of [
    () => updateFundEntry(treasurer, { entryId: e.id, notes: "x" }),
    () => cancelFundEntry(treasurer, { entryId: e.id, reason: "x" }),
    () => startFundFile(treasurer, { fundEntryId: e.id, fileName: "a.pdf", mimeType: "application/pdf", sizeBytes: 10 }),
  ]) {
    await rejectsWith(change(), "FUND_ENTRY_CANCELLED");
  }
  assert.deepEqual([page.can.change, page.can.addFiles], [false, false]);
  const book = await getFundBook(treasurer, { place, month: "2026-03" });
  assert.deepEqual(book.lines.map((l) => [l.serial, l.cancelled, l.balance]), [[kept.serial, false, 4000], [2, true, 4000]]);
  assert.deepEqual([book.moved.USD.out, book.closing.USD], [0, 4000]);
  const cancelled = (await audits("fund-entry", e.id)).at(-1)!;
  assert.equal(cancelled.action, "fund.entry.cancel");
  assert.doesNotMatch(cancelled.meta, /بالخطأ/);
});

// ================================================================ the book

test("the book, a month at a time: the balance carried over, each line's balance, each currency apart", async () => {
  const { place, treasurer } = await freshFund("book");
  await createFundEntry(treasurer, entry(place, { date: "2026-09-05", kind: "OPENING", amount: "100" }));
  await createFundEntry(treasurer, entry(place, { date: "2026-09-10", kind: "OPENING", amount: "1,000,000", currency: "LBP" }));
  await createFundEntry(treasurer, out(place, { date: "2026-10-03", amount: "30.25" }));
  await createFundEntry(treasurer, entry(place, { date: "2026-10-02", kind: "DUES", amount: "500000", currency: "LBP" }));
  const mistake = await createFundEntry(treasurer, out(place, { date: "2026-10-04", amount: "10" }));
  await cancelFundEntry(treasurer, { entryId: mistake.id, reason: "خطأ" });
  await createFundEntry(treasurer, entry(place, { date: "2026-11-01", amount: "5" }));

  const october = await getFundBook(treasurer, { place, month: "2026-10" });
  assert.deepEqual([october.month.key, october.month.earliest, october.keeps, october.mayAudit, october.alone], ["2026-10", "2026-09", true, false, true]);
  assert.deepEqual(october.opening, { USD: 10000, LBP: 100_000_000 });
  assert.deepEqual(
    october.lines.map((l) => [day(l.date), l.currency, l.direction, l.amount, l.balance]),
    [
      ["2026-10-02", "LBP", "IN", 50_000_000, 150_000_000],
      ["2026-10-03", "USD", "OUT", 3025, 6975],
      ["2026-10-04", "USD", "OUT", 1000, 6975],
    ],
    "by date, the cancelled one changing nothing",
  );
  assert.deepEqual(october.moved, { USD: { in: 0, out: 3025, balance: -3025 }, LBP: { in: 50_000_000, out: 0, balance: 50_000_000 } });
  assert.deepEqual(october.closing, { USD: 6975, LBP: 150_000_000 });
  // A month outside the book, or no month, is this one.
  for (const month of ["2026-08", "2099-01", "garbage", undefined]) {
    assert.equal((await getFundBook(treasurer, { place, month })).month.key, october.month.latest);
  }
  assert.equal((await getFundBook(troopTreasurer, { place, month: "2026-10" })).alone, false);

  // The year's statement: September to August.
  const year = await getFundYear(treasurer, { place, year: 2026 });
  assert.deepEqual([year.startYear, year.months.length, year.months[0].key, year.months.at(-1)!.key], [2026, 12, "2026-09", "2027-08"]);
  assert.deepEqual(year.opening, { USD: 0, LBP: 0 });
  assert.deepEqual(year.months[1].flows, { USD: { in: 0, out: 3025 }, LBP: { in: 50_000_000, out: 0 } });
  assert.deepEqual(year.months[1].balance, { USD: 6975, LBP: 150_000_000 });
  assert.deepEqual(year.kinds.map((k) => k.kind), ["OPENING", "DUES", "DONATION", "PURCHASE"]);
  assert.deepEqual(year.total, { USD: { in: 10500, out: 3025 }, LBP: { in: 150_000_000, out: 0 } });
  assert.deepEqual(year.closing, { USD: 7475, LBP: 150_000_000 });
  assert.deepEqual((await getFundYear(treasurer, { place, year: 1990 })).startYear, year.years[0], "a year outside the book is this one");
  // And the list.
  assert.deepEqual((await getFundsScreen(treasurer)).places[0].balance, { USD: 7475, LBP: 150_000_000 });
});

// ================================================================ the audit

test("the troop's treasurer audits a unit's fund up to a day: the balances counted, never changed, and what it covers locked", async () => {
  const { place, treasurer, unitId } = await freshFund("audit");
  const leader = (await userWith("fu-al", { role: "unit_leader", unitId })).actor;
  const april = await createFundEntry(treasurer, entry(place, { date: "2026-04-01", amount: "50" }));
  const may = await createFundEntry(treasurer, out(place, { date: "2026-05-01", amount: "20" }));
  const june = await createFundEntry(treasurer, entry(place, { date: "2026-06-01", amount: "300000", currency: "LBP" }));
  const before = (await countFunds(troopTreasurer))!.toAudit;
  assert.ok(before >= 1);
  for (const actor of [treasurer, leader, troopLeader, deputy, treasurerB]) {
    await rejectsWith(auditFund(actor, { place, throughDate: "2026-05-15" }), "FORBIDDEN");
  }
  await rejectsWith(auditFund(troopTreasurer, { place: "troop", throughDate: "2026-05-15" }), "FORBIDDEN");
  for (const actor of [leader, troopLeader]) assert.equal(await countFunds(actor), null, "only whoever audits or keeps a fund is asked to");
  assert.deepEqual(await countFunds(treasurer), { toAudit: 0, toReceive: 0 }, "a keeper is asked only for the handovers to receive (12c2)");

  const first = await auditFund(troopTreasurer, { place, throughDate: "2026-05-15", note: "دُقّق مع الإيصالات" });
  assert.deepEqual([first.entries, first.balance], [2, { USD: 3000, LBP: 0 }]);
  await rejectsWith(auditFund(troopTreasurer, { place, throughDate: "2026-05-15" }), "FUND_AUDIT_ORDER");
  await rejectsWith(auditFund(troopTreasurer, { place, throughDate: "2026-05-01" }), "FUND_AUDIT_ORDER");
  await rejectsWith(auditFund(troopTreasurer, { place, throughDate: plusDays(1) }), "FUND_FUTURE");

  // What it covers does not change, nor take a new entry.
  for (const e of [april, may]) {
    await rejectsWith(updateFundEntry(treasurer, { entryId: e.id, notes: "x" }), "FUND_AUDITED");
    await rejectsWith(cancelFundEntry(treasurer, { entryId: e.id, reason: "x" }), "FUND_AUDITED");
    await rejectsWith(startFundFile(treasurer, { fundEntryId: e.id, fileName: "a.pdf", mimeType: "application/pdf", sizeBytes: 10 }), "FUND_AUDITED");
  }
  await rejectsWith(createFundEntry(treasurer, entry(place, { date: "2026-05-10" })), "FUND_AUDITED");
  await rejectsWith(updateFundEntry(treasurer, { entryId: june.id, date: "2026-05-15" }), "FUND_AUDITED");
  await updateFundEntry(treasurer, { entryId: june.id, date: "2026-05-16" });
  const locked = await getFundEntry(treasurer, place, april.id);
  assert.deepEqual([locked.can.change, locked.can.addFiles, locked.can.withdrawFiles, day(locked.auditedThrough)], [false, false, false, "2026-05-15"]);
  assert.equal(day((await getFundEntryForm(treasurer, place)).auditedThrough), "2026-05-15");
  const may2026 = await getFundBook(leader, { place, month: "2026-05" });
  assert.deepEqual(may2026.lines.map((l) => [l.serial, l.audited]), [[may.serial, true], [june.serial, false]]);
  assert.deepEqual(
    may2026.auditList.map((a) => [day(a.throughDate), a.note, a.balance, a.entries, a.by]),
    [["2026-05-15", "دُقّق مع الإيصالات", { USD: 3000, LBP: 0 }, 2, "fu-tt"]],
  );

  // Audited up to the last entry: no longer waiting.
  const second = await auditFund(troopTreasurer, { place, throughDate: "2026-06-30" });
  assert.deepEqual([second.entries, second.balance], [3, { USD: 3000, LBP: 30_000_000 }]);
  assert.equal((await countFunds(troopTreasurer))!.toAudit, before - 1);
  const listed = (await getFundsScreen(troopTreasurer)).places.find((p) => p.key === place)!;
  assert.deepEqual([day(listed.auditedThrough), listed.auditDue, listed.audits], ["2026-06-30", false, true]);
  const log = await audits("fund-audit", second.id);
  assert.deepEqual([log[0].action, JSON.parse(log[0].meta).usd, JSON.parse(log[0].meta).lbp, JSON.parse(log[0].meta).through], ["fund.audit", "30", "300000", "2026-06-30"]);
  // A later correction is a new entry.
  assert.ok(await createFundEntry(treasurer, out(place, { date: "2026-07-01", amount: "1", description: "تصحيح بعد التدقيق" })));
});

test("a group's fund is audited the same way", async () => {
  const g = await createGroup(admin, { unitId: org.scoutsB.id, name: "طليعة الذئب" });
  const key = `group-${g.id}`;
  const treasurer = (await userWith("fu-gx", { role: "group_treasurer", groupId: g.id })).actor;
  await createFundEntry(treasurer, entry(key, { date: "2026-02-01" }));
  await rejectsWith(auditFund(treasurerB, { place: key, throughDate: "2026-02-01" }), "FORBIDDEN");
  assert.deepEqual((await auditFund(troopTreasurer, { place: key, throughDate: "2026-02-01" })).balance, { USD: 2500, LBP: 0 });
});

test("an archived group's fund is read and audited, and takes no new entry", async () => {
  const g = await createGroup(admin, { unitId: org.scoutsB.id, name: "طليعة الفهد" });
  const key = `group-${g.id}`;
  const treasurer = (await userWith("fu-gf", { role: "group_treasurer", groupId: g.id })).actor;
  const e = await createFundEntry(treasurer, entry(key));
  await archiveGroup(admin, { groupId: g.id });
  await rejectsWith(createFundEntry(treasurer, entry(key)), "FUND_CLOSED");
  await rejectsWith(getFundEntryForm(treasurer, key), "FUND_CLOSED");
  await updateFundEntry(treasurer, { entryId: e.id, notes: "سُلّم للفرقة" });
  assert.equal((await getFundBook(troopTreasurer, { place: key, month: "2026-03" })).place.open, false);
  assert.ok((await getFundsScreen(troopTreasurer)).places.some((p) => p.key === key), "its book is still found");
  assert.ok(await auditFund(troopTreasurer, { place: key, throughDate: DATE }));
  // A cubs' six has no offices: no fund.
  const sixTreasurer = (await userWith("fu-cs", { role: "group_treasurer", groupId: gC })).actor;
  await rejectsWith(createFundEntry(sixTreasurer, entry(`group-${gC}`)), "FUND_CLOSED");
});

// =================================================================== files

test("an entry's invoices: private, checked, opened by whoever reads the fund, every opening logged", async () => {
  const e = await createFundEntry(treasurerA, out(A));
  const bytes = pdf();
  const up = await upload(treasurerA, e.id, bytes, { fileName: "../فاتورة الحبال.pdf" });
  const file = await prisma.registerFile.findUniqueOrThrow({ where: { id: up.fileId } });
  assert.match(file.storageKey, new RegExp(`^funds/${e.id}/[0-9a-f-]{36}\\.pdf$`));
  assert.equal(file.sha256, createHash("sha256").update(bytes).digest("hex"));
  assert.deepEqual((await getFundEntry(leaderA, A, e.id)).files.map((f) => [f.id, f.uploadedBy]), [[file.id, "fu-ut"]]);
  assert.equal((await getFundBook(treasurerA, { place: A, month: "2026-03" })).lines.find((l) => l.id === e.id)?.files, 1);
  await rejectsWith(upload(treasurerA, e.id, bytes), "REGISTER_FILE_DUPLICATE");
  await rejectsWith(startFundFile(treasurerA, { fundEntryId: e.id, fileName: "a.html", mimeType: "text/html", sizeBytes: 10 }), "FILE_TYPE_NOT_ALLOWED");

  for (const actor of [treasurerA, leaderA, troopLeader, deputy, troopTreasurer]) assert.match(await openFundFile(actor, { fileId: file.id }), /inline=false/);
  for (const actor of [treasurerB, groupTreasurer, groupLeader, keeperA, secA, troopSec, council]) await rejectsWith(openFundFile(actor, { fileId: file.id, inline: true }), "REGISTER_FILE_NOT_FOUND");
  const log = (await audits("fund-entry", e.id)).filter((x) => x.action.startsWith("fund-entry.file."));
  assert.deepEqual(log.map((x) => x.action), ["fund-entry.file.upload", ...Array(5).fill("fund-entry.file.open")]);
  assert.doesNotMatch(JSON.stringify(log), /الحبال|\.pdf/);

  // Withdrawn: it stays with the reason, for whoever keeps the fund.
  await rejectsWith(withdrawFundFile(leaderA, { fileId: file.id, reason: "x" }), "FORBIDDEN");
  await rejectsWith(withdrawFundFile(treasurerB, { fileId: file.id, reason: "x" }), "REGISTER_FILE_NOT_FOUND");
  await withdrawFundFile(treasurerA, { fileId: file.id, reason: "فاتورة غير واضحة" });
  await rejectsWith(openFundFile(leaderA, { fileId: file.id }), "REGISTER_FILE_NOT_FOUND");
  assert.ok(await openFundFile(treasurerA, { fileId: file.id }));
  await rejectsWith(withdrawFundFile(treasurerA, { fileId: file.id, reason: "x" }), "REGISTER_FILE_NOT_FOUND");
  assert.ok((await upload(treasurerA, e.id, bytes)).fileId, "the same file may come back");

  // A cancelled entry takes none, but one put there by mistake may still be withdrawn.
  const wrong = await upload(treasurerA, e.id);
  await cancelFundEntry(treasurerA, { entryId: e.id, reason: "خطأ" });
  await rejectsWith(upload(treasurerA, e.id), "FUND_ENTRY_CANCELLED");
  await withdrawFundFile(treasurerA, { fileId: wrong.fileId, reason: "ليست لهذا القيد" });
});

test("at most ten files in an entry; and the audit locks them as it locks the entry", async () => {
  const { place, treasurer } = await freshFund("files");
  const e = await createFundEntry(treasurer, out(place, { date: "2026-01-15" }));
  const kept = await upload(treasurer, e.id);
  for (let i = 0; i < 9; i++) await upload(treasurer, e.id);
  await rejectsWith(upload(treasurer, e.id), "REGISTER_FILES_FULL");
  await sqlRejects(insertFile(e.id), /RF_REGISTER_FILES_FULL/);
  await withdrawFundFile(treasurer, { fileId: kept.fileId, reason: "نسخة مكرّرة" });

  await auditFund(troopTreasurer, { place, throughDate: "2026-01-31" });
  const other = (await prisma.registerFile.findFirstOrThrow({ where: { fundEntryId: e.id, withdrawnAt: null } })).id;
  await rejectsWith(withdrawFundFile(treasurer, { fileId: other, reason: "x" }), "FUND_AUDITED");
  await rejectsWith(upload(treasurer, e.id), "FUND_AUDITED");
  await sqlRejects(insertFile(e.id), /RF_FUND_AUDITED/);
  await sqlRejects(`UPDATE "RegisterFile" SET "withdrawnAt" = now(), "withdrawnById" = 'x', "withdrawReason" = 'x' WHERE id = $1`, /RF_FUND_AUDITED/, other);
  assert.ok(await openFundFile(troopTreasurer, { fileId: other }), "still opened");
});

// ============================================================ the database

const insertEntry = (columns: Record<string, string>) => {
  const all: Record<string, string> = {
    id: `'${randomUUID()}'`,
    level: `'UNIT'`,
    unitId: `'${org.scoutsA.id}'`,
    date: `'2026-03-02'`,
    direction: `'IN'`,
    amount: "10",
    currency: `'USD'`,
    kind: `'DONATION'`,
    description: `'x'`,
    createdById: `'sql'`,
    updatedAt: "now()",
    ...columns,
  };
  return `INSERT INTO "FundEntry" (${Object.keys(all).map((k) => `"${k}"`).join(", ")}) VALUES (${Object.values(all).join(", ")})`;
};
const insertAudit = (columns: Record<string, string>) => {
  const all: Record<string, string> = { id: `'${randomUUID()}'`, level: `'UNIT'`, unitId: `'${org.scoutsA.id}'`, throughDate: `'2026-01-01'`, createdById: `'sql'`, ...columns };
  return `INSERT INTO "FundAudit" (${Object.keys(all).map((k) => `"${k}"`).join(", ")}) VALUES (${Object.values(all).join(", ")})`;
};
function insertFile(fundEntryId: string, columns: Record<string, string> = {}) {
  const id = randomUUID();
  const all: Record<string, string> = {
    id: `'${id}'`,
    fundEntryId: `'${fundEntryId}'`,
    storageKey: `'funds/${id}.pdf'`,
    originalName: `'a.pdf'`,
    mimeType: `'application/pdf'`,
    sizeBytes: "5",
    sha256: `'${createHash("sha256").update(id).digest("hex")}'`,
    uploadedById: `'sql'`,
    ...columns,
  };
  return `INSERT INTO "RegisterFile" (${Object.keys(all).map((k) => `"${k}"`).join(", ")}) VALUES (${Object.values(all).join(", ")})`;
}

test("the database holds to the book's rules, whatever the code does", async () => {
  const b = `'${org.scoutsB.id}'`;
  const otherUnit = await createActivity(admin, {
    typeId: (await prisma.scoutingActivityType.findUniqueOrThrow({ where: { key: "outing" } })).id,
    level: "UNIT",
    unitId: org.scoutsB.id,
    startDate: plusDays(-3),
  });
  for (const [columns, pattern] of [
    [{ level: `'TROOP'` }, /FundEntry_place_shape/],
    [{ level: `'GROUP'` }, /FundEntry_place_shape/],
    [{ unitId: `'${org.troop.id}'` }, /FundEntry_unitId_unitKind_fkey/], // a troop is no unit
    [{ level: `'GROUP'`, unitId: b, groupId: `'${gA}'` }, /FundEntry_groupId_unitId_fkey/], // another unit's patrol
    [{ amount: "0" }, /FundEntry_amount/],
    [{ amount: "-5" }, /FundEntry_amount/],
    [{ amount: "10.5", currency: `'LBP'` }, /FundEntry_amount/],
    [{ kind: `'OPENING'`, direction: `'OUT'` }, /FundEntry_opening/],
    [{ description: `'  '` }, /FundEntry_required/],
    [{ notes: `repeat('x', 2001)` }, /FundEntry_lengths/],
    [{ date: `(now() AT TIME ZONE 'Asia/Beirut')::date + 1` }, /RF_FUND_FUTURE/],
    [{ cancelledAt: "now()", cancelledById: `'x'`, cancelReason: `'x'` }, /RF_FUND_ENTRY_INSERTED_CANCELLED/],
    [{ activityId: `'${otherUnit.id}'` }, /RF_FUND_ACTIVITY/],
  ] as [Record<string, string>, RegExp][]) {
    await sqlRejects(insertEntry(columns), pattern);
  }

  const e = await createFundEntry(treasurerA, entry(A));
  const set = (change: string) => sqlRejects.bind(null, `UPDATE "FundEntry" SET ${change} WHERE id = $1`);
  await sqlRejects(`DELETE FROM "FundEntry" WHERE id = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, e.id);
  for (const change of [`"unitId" = ${b}`, `"level" = 'TROOP', "unitId" = NULL`, `"createdById" = 'x'`, `"createdAt" = now()`]) {
    await set(change)(/RF_HISTORY_IDENTITY_IMMUTABLE/, e.id);
  }
  for (const change of [`"amount" = 1`, `"currency" = 'LBP'`, `"direction" = 'OUT'`]) await set(change)(/RF_FUND_AMOUNT_FIXED/, e.id);
  await set(`"serial" = 99999`)(/RF_FUND_NUMBER_FIXED/, e.id);
  await set(`"date" = (now() AT TIME ZONE 'Asia/Beirut')::date + 1`)(/RF_FUND_FUTURE/, e.id);
  await set(`"activityId" = '${otherUnit.id}'`)(/RF_FUND_ACTIVITY/, e.id);
  await cancelFundEntry(treasurerA, { entryId: e.id, reason: "خطأ" });
  await set(`"notes" = 'x'`)(/RF_FUND_ENTRY_CANCELLED/, e.id);
  await set(`"cancelledAt" = NULL, "cancelledById" = NULL, "cancelReason" = ''`)(/RF_FUND_ENTRY_CANCELLED/, e.id);
  await sqlRejects(insertFile(e.id), /RF_FUND_ENTRY_CANCELLED/);

  // A serial named where the fund has entries is not taken; the opening twice is refused.
  const named = randomUUID();
  await prisma.$executeRawUnsafe(insertEntry({ id: `'${named}'`, serial: "5000" }));
  const last = await prisma.fundEntry.aggregate({ where: { unitId: org.scoutsA.id, groupId: null }, _max: { serial: true } });
  assert.equal((await prisma.fundEntry.findUniqueOrThrow({ where: { id: named } })).serial, last._max.serial);
  assert.notEqual(last._max.serial, 5000);
  const { place, unitId, treasurer } = await freshFund("sql");
  await createFundEntry(treasurer, entry(place, { kind: "OPENING" }));
  await sqlRejects(insertEntry({ unitId: `'${unitId}'`, kind: `'OPENING'` }), /Key \(COALESCE\("groupId", "unitId", ''::text\), currency\)=\(\w+, USD\) already exists/);
});

test("the database holds to the audits' rules, and counts their balances itself", async () => {
  const { place, unitId, treasurer } = await freshFund("sql-audit");
  const u = `'${unitId}'`;
  await createFundEntry(treasurer, entry(place, { date: "2026-02-01", amount: "12.5" }));
  await createFundEntry(treasurer, entry(place, { date: "2026-02-02", amount: "700000", currency: "LBP" }));
  for (const [columns, pattern] of [
    [{ level: `'TROOP'`, unitId: "NULL" }, /FundAudit_place_shape/],
    [{ unitId: u, throughDate: `(now() AT TIME ZONE 'Asia/Beirut')::date + 1` }, /RF_FUND_FUTURE/],
    [{ unitId: u, note: `repeat('x', 1001)` }, /FundAudit_lengths/],
  ] as [Record<string, string>, RegExp][]) {
    await sqlRejects(insertAudit(columns), pattern);
  }
  // Whatever the request says it held, the database counts it.
  const id = randomUUID();
  await prisma.$executeRawUnsafe(insertAudit({ id: `'${id}'`, unitId: u, throughDate: `'2026-02-01'`, balanceUsd: "999999", balanceLbp: "1", entries: "40" }));
  const counted = await prisma.fundAudit.findUniqueOrThrow({ where: { id } });
  assert.deepEqual([counted.balanceUsd.toString(), counted.balanceLbp.toString(), counted.entries], ["12.5", "0", 1]);
  await sqlRejects(insertAudit({ unitId: u, throughDate: `'2026-01-31'` }), /RF_FUND_AUDIT_ORDER/);
  await sqlRejects(`UPDATE "FundAudit" SET "note" = 'x' WHERE id = $1`, /RF_FUND_AUDIT_FIXED/, id);
  await sqlRejects(`DELETE FROM "FundAudit" WHERE id = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, id);
  await sqlRejects(insertEntry({ unitId: u, date: `'2026-02-01'` }), /RF_FUND_AUDITED/);
  const locked = (await prisma.fundEntry.findFirstOrThrow({ where: { unitId, date: new Date("2026-02-01") } })).id;
  await sqlRejects(`UPDATE "FundEntry" SET "notes" = 'x' WHERE id = $1`, /RF_FUND_AUDITED/, locked);
  const open = (await prisma.fundEntry.findFirstOrThrow({ where: { unitId, date: new Date("2026-02-02") } })).id;
  await sqlRejects(`UPDATE "FundEntry" SET "date" = '2026-02-01' WHERE id = $1`, /RF_FUND_AUDITED/, open);
});

test("a file and an upload belong to one thing only", async () => {
  const e = await createFundEntry(treasurerA, entry(A));
  // An invoice is stored in the funds' folder, and belongs to its entry alone.
  for (const key of ["members/x.pdf", "letters/x.pdf", "meetings/x.pdf"]) await sqlRejects(insertFile(e.id, { storageKey: `'${key}'` }), /RegisterFile_file/);
  await sqlRejects(insertFile(e.id, { letterId: `'no-such-letter'`, storageKey: `'letters/x.pdf'` }), /RegisterFile_owner/);
  const upload = `INSERT INTO "RegisterUpload" ("id", "fundEntryId", "letterId", "incomingKey", "originalName", "mimeType", "sizeBytes", "createdById", "expiresAt")
    VALUES ($1, $2, $3, $4, 'a.pdf', 'application/pdf', 5, 'sql', now() + interval '5 minutes')`;
  await sqlRejects(upload, /RegisterUpload_owner/, randomUUID(), e.id, "no-such-letter", `incoming/${randomUUID()}`);
  await sqlRejects(upload, /RegisterUpload_owner/, randomUUID(), null, null, `incoming/${randomUUID()}`);
});

test("the tables are closed to Supabase's API, and the functions name their schema", async () => {
  const rls = await prisma.$queryRaw<{ relname: string; relrowsecurity: boolean }[]>`
    SELECT relname, relrowsecurity FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname IN ('FundEntry', 'FundAudit') ORDER BY relname`;
  assert.deepEqual(rls.map((t) => t.relrowsecurity), [true, true]);
  const functions = await prisma.$queryRaw<{ proname: string; proconfig: string[] | null }[]>`
    SELECT proname, proconfig FROM pg_proc WHERE pronamespace = 'public'::regnamespace
       AND proname IN ('rf_fund_entry_guard', 'rf_fund_audit_guard', 'rf_register_file_guard', 'rf_register_upload_guard')`;
  assert.equal(functions.length, 4);
  for (const f of functions) assert.ok(f.proconfig?.some((c) => c.startsWith("search_path=")), f.proname);
});
