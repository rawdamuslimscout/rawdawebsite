import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { beirutToday } from "@/lib/beirut-day";
import {
  appoint,
  archiveGroup,
  cancelLetter,
  countLetters,
  createGroup,
  createLetter,
  createMember,
  createUser,
  decideLetter,
  finishLetterFile,
  getLetter,
  getLetterForm,
  getLetterRegister,
  getLettersScreen,
  getWorkspace,
  openLetterFile,
  placeInUnit,
  receiveLetter,
  setOfficeOptions,
  startLetterFile,
  updateLetter,
  withdrawLetterFile,
  type Actor,
} from "@/modules/registry";
import { ObjectTooLargeError, setDocumentStoreForTests, type DocumentStore } from "@/modules/registry/document-store";
import { createOrg, day, position, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// The secretariat's letters (increment 12b1; docs/platform/12-offices.md §5–6,
// D115 question 11, D118). Storage is a memory stand-in: never R2. The troop's
// register is one for the whole database, so what is asserted of it here is
// relative; each unit's and group's is new.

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
let secA: Actor;
let keeperA: Actor; // the unit's quartermaster
let secB: Actor;
let groupLeader: Actor;
let groupSec: Actor;
let cubsGroupLeader: Actor;
let gA: string; // a patrol of unit A
let gC: string; // a cubs' six: no offices, so no register
let A: string;
let B: string;
let G: string;

const DATE = "2026-03-02";
const out = (place: string, more: Record<string, unknown> = {}) => ({
  place,
  direction: "OUTGOING" as const,
  date: DATE,
  subject: "طلب استعمال الملعب",
  party: "بلدية طرابلس",
  ...more,
});
const incoming = (place: string, more: Record<string, unknown> = {}) => ({ ...out(place, more), direction: "INCOMING" as const });
const row = (id: string) => prisma.letter.findUniqueOrThrow({ where: { id } });
const audits = (letterId: string) => prisma.auditLog.findMany({ where: { resource: "letter", targetId: letterId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
const pdf = () => new TextEncoder().encode(`%PDF-1.7\n% ${randomBytes(8).toString("hex")}\n%%EOF\n`);

/** The page's three steps; the browser's PUT is the bytes written to the incoming key. */
async function upload(actor: Actor, letterId: string, bytes = pdf(), { fileName = "كتاب البلدية.pdf", mimeType = "application/pdf", arrive = bytes as Uint8Array | null } = {}) {
  const started = await startLetterFile(actor, { letterId, fileName, mimeType, sizeBytes: bytes.byteLength });
  const { incomingKey } = await prisma.registerUpload.findUniqueOrThrow({ where: { id: started.uploadId } });
  if (arrive) store.objects.set(incomingKey, arrive);
  return { ...(await finishLetterFile(actor, { letterId, uploadId: started.uploadId })), uploadId: started.uploadId, incomingKey };
}

before(async () => {
  setDocumentStoreForTests(store);
  org = await createOrg("letters");
  admin = org.actor;
  gA = (await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة الصقر" })).id;
  gC = (await createGroup(admin, { unitId: org.cubs.id, name: "السداسية البيضاء" })).id;
  const at = { unitId: org.scoutsA.id };
  troopLeader = (await userWith("le-tl", { role: "troop_leader", org: true })).actor;
  deputy = (await userWith("le-dl", { role: "deputy_troop_leader", org: true })).actor;
  troopSec = (await userWith("le-ts", { role: "troop_secretary", org: true })).actor;
  troopTreasurer = (await userWith("le-tt", { role: "troop_treasurer", org: true })).actor;
  council = (await userWith("le-cm", { role: "troop_council_member", org: true }, { role: "unit_council_member", ...at })).actor;
  leaderA = (await userWith("le-ul", { role: "unit_leader", ...at })).actor;
  secA = (await userWith("le-us", { role: "unit_secretary", ...at })).actor;
  keeperA = (await userWith("le-uq", { role: "unit_quartermaster", ...at })).actor;
  secB = (await userWith("le-ub", { role: "unit_secretary", unitId: org.scoutsB.id })).actor;
  groupLeader = (await userWith("le-gl", { role: "group_leader", groupId: gA })).actor;
  groupSec = (await userWith("le-gs", { role: "group_secretary", groupId: gA })).actor;
  cubsGroupLeader = (await userWith("le-cl", { role: "group_leader", groupId: gC })).actor;
  A = `unit-${org.scoutsA.id}`;
  B = `unit-${org.scoutsB.id}`;
  G = `group-${gA}`;
});
after(async () => {
  setDocumentStoreForTests(null);
  await prisma.$disconnect();
});

// ================================================================== numbers

test("the numbers follow one another in each register and direction, and start again every year", async () => {
  const place = `unit-${org.rovers.id}`;
  const sec = (await userWith("le-rv", { role: "unit_secretary", unitId: org.rovers.id })).actor;
  const numbers = async (d: "OUTGOING" | "INCOMING", date: string) => {
    const l = await createLetter(sec, { ...out(place), direction: d, date });
    return [l.serial, l.number, l.year];
  };
  assert.deepEqual(await numbers("OUTGOING", "2025-12-30"), [1, 1, 2025]);
  assert.deepEqual(await numbers("OUTGOING", "2025-12-31"), [2, 2, 2025]);
  assert.deepEqual(await numbers("OUTGOING", "2026-01-02"), [3, 1, 2026], "the year's number starts again, the serial goes on");
  assert.deepEqual(await numbers("OUTGOING", "2025-12-31"), [4, 3, 2025], "one found later takes its own year's next number");
  assert.deepEqual(await numbers("INCOMING", "2026-01-05"), [1, 1, 2026], "received and sent are numbered apart");
  assert.deepEqual(await numbers("OUTGOING", "2026-01-06"), [5, 2, 2026]);

  // A cancelled letter keeps its number.
  const last = await createLetter(sec, out(place));
  await cancelLetter(sec, { letterId: last.id, reason: "سُجّل مرّتين" });
  assert.equal((await createLetter(sec, out(place))).number, last.number + 1);
});

test("letters recorded at the same moment take different numbers, with no gap", async () => {
  const place = `unit-${org.advanced.id}`;
  const sec = (await userWith("le-ad", { role: "unit_secretary", unitId: org.advanced.id })).actor;
  const made = await Promise.all(Array.from({ length: 8 }, () => createLetter(sec, out(place))));
  assert.deepEqual(made.map((l) => l.serial).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(made.map((l) => l.number).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8]);
});

test("only a register's first letter names its numbers (a paper register goes on), and only it corrects them", async () => {
  const place = `unit-${org.brownies.id}`;
  const sec = (await userWith("le-br", { role: "unit_secretary", unitId: org.brownies.id })).actor;
  const first = await createLetter(sec, out(place, { first: { serial: 140, number: 12 } }));
  assert.deepEqual([first.serial, first.number], [140, 12]);
  await updateLetter(sec, { letterId: first.id, first: { serial: 141, number: 13 } });
  const correction = JSON.parse((await audits(first.id)).at(-1)!.meta);
  assert.deepEqual([correction.fields, correction.from, correction.to], ["serial,number", "140: 12/2026", "141: 13/2026"]);
  assert.equal((await getLetter(sec, place, first.id)).can.renumber, true);

  await rejectsWith(createLetter(sec, out(place, { first: { serial: 7, number: 7 } })), "LETTER_NUMBER_FIXED");
  const second = await createLetter(sec, out(place));
  assert.deepEqual([second.serial, second.number], [142, 14]);
  await rejectsWith(updateLetter(sec, { letterId: first.id, first: { serial: 1, number: 1 } }), "LETTER_NUMBER_FIXED");
  assert.equal((await getLetter(sec, place, first.id)).can.renumber, false);
  // The received ones are another register: its first may start elsewhere.
  assert.equal((await createLetter(sec, incoming(place, { first: { serial: 80, number: 5 } }))).number, 5);
  // The number a request names is ignored by the database too, once there are others.
  await rejectsWith(createLetter(sec, out(place, { first: { serial: 0, number: 3 } })), "INVALID_INPUT");
  await rejectsWith(createLetter(sec, out(place, { first: { serial: 1, number: 100_000 } })), "INVALID_INPUT");
});

// =============================================================== who may what

test("each level's secretary records in its register, and nobody in another's", async () => {
  for (const actor of [troopLeader, deputy, troopTreasurer, council, leaderA, secA, groupLeader, groupSec]) {
    await rejectsWith(createLetter(actor, out("troop")), "FORBIDDEN");
  }
  // The troop's secretary reads the units' registers, and writes in none of them; nor does the system administrator.
  for (const actor of [troopSec, admin, troopLeader, leaderA, keeperA, secB, groupSec]) await rejectsWith(createLetter(actor, out(A)), "FORBIDDEN");
  for (const actor of [troopSec, secA, leaderA, groupLeader]) await rejectsWith(createLetter(actor, out(G)), "FORBIDDEN");
  assert.ok((await createLetter(troopSec, out("troop"))).id);
  assert.ok((await createLetter(admin, out("troop"))).id);
  assert.ok((await createLetter(groupSec, out(G))).id);

  // Changing one: refused to its other readers, unknown to anyone else.
  const a = await createLetter(secA, incoming(A));
  for (const actor of [troopLeader, troopSec, leaderA, keeperA]) {
    await rejectsWith(updateLetter(actor, { letterId: a.id, notes: "x" }), "FORBIDDEN");
    await rejectsWith(decideLetter(actor, { letterId: a.id, decision: "NOTED" }), "FORBIDDEN");
    await rejectsWith(cancelLetter(actor, { letterId: a.id, reason: "x" }), "FORBIDDEN");
    await rejectsWith(startLetterFile(actor, { letterId: a.id, fileName: "a.pdf", mimeType: "application/pdf", sizeBytes: 10 }), "FORBIDDEN");
  }
  // A group's letter, the same for its unit's leader and secretary, who read it (D120).
  const g = await createLetter(groupSec, incoming(G));
  for (const actor of [leaderA, secA]) {
    await rejectsWith(updateLetter(actor, { letterId: g.id, notes: "x" }), "FORBIDDEN");
    await rejectsWith(decideLetter(actor, { letterId: g.id, decision: "NOTED" }), "FORBIDDEN");
    await rejectsWith(cancelLetter(actor, { letterId: g.id, reason: "x" }), "FORBIDDEN");
  }
  await rejectsWith(updateLetter(keeperA, { letterId: g.id, notes: "x" }), "LETTER_NOT_FOUND");
  for (const actor of [secB, troopTreasurer, council, groupSec, groupLeader]) {
    await rejectsWith(updateLetter(actor, { letterId: a.id, notes: "x" }), "LETTER_NOT_FOUND");
    await rejectsWith(cancelLetter(actor, { letterId: a.id, reason: "x" }), "LETTER_NOT_FOUND");
  }
  // Someone signed out, or with no role, is nobody.
  const nobody = (await userWith("le-no")).actor;
  await rejectsWith(getLettersScreen(nobody), "FORBIDDEN");
  await rejectsWith(getLetterRegister(nobody, { place: A }), "FORBIDDEN");
});

test("each register is read by its own level, a unit's leader and secretary read its groups' too, and the troop leader, the deputy and the troop's secretary every one", async () => {
  const reads = async (actor: Actor) => {
    const open: string[] = [];
    for (const place of ["troop", A, B, G]) {
      const ok = await getLetterRegister(actor, { place }).then(
        () => true,
        (err) => (assert.equal(err.code, "FORBIDDEN"), false),
      );
      if (ok) open.push(place);
    }
    return open;
  };
  for (const actor of [admin, troopLeader, deputy, troopSec]) assert.deepEqual(await reads(actor), ["troop", A, B, G]);
  assert.deepEqual(await reads(troopTreasurer), ["troop"]);
  for (const actor of [leaderA, secA]) assert.deepEqual(await reads(actor), [A, G]);
  assert.deepEqual(await reads(keeperA), [A], "the unit's other offices: the unit's alone");
  assert.deepEqual(await reads(secB), [B]);
  for (const actor of [groupLeader, groupSec]) assert.deepEqual(await reads(actor), [G]);
  assert.deepEqual(await reads(council), [], "a council's member reads its minutes, not the letters");

  // The page, the menu and the letter itself say the same.
  const own = await getLettersScreen(secA);
  assert.deepEqual(own.places.map((p) => [p.key, p.keeps]), [[A, true], [G, false]]);
  const all = await getLettersScreen(troopSec);
  const keys = all.places.map((p) => p.key);
  assert.equal(keys[0], "troop");
  for (const key of [A, B, G]) assert.ok(keys.includes(key));
  assert.ok(!keys.includes(`group-${gC}`), "a six has no offices, and no letters");
  assert.deepEqual(all.places.filter((p) => p.keeps).map((p) => p.key), ["troop"]);
  for (const [actor, sees] of [[secA, true], [groupLeader, true], [troopTreasurer, true], [council, false], [cubsGroupLeader, false]] as const) {
    assert.equal((await getWorkspace(actor)).sections.letters, sees);
  }
  const a = await createLetter(secA, incoming(A));
  assert.ok(await getLetter(keeperA, A, a.id));
  await rejectsWith(getLetter(secB, A, a.id), "FORBIDDEN");
  await rejectsWith(getLetter(secB, B, a.id), "LETTER_NOT_FOUND");
  await rejectsWith(getLetter(troopSec, "troop", a.id), "LETTER_NOT_FOUND");
  for (const bad of ["unit-none", "group-none", "files", "unit-", "x"]) await rejectsWith(getLetterRegister(troopSec, { place: bad }), "REGISTER_NOT_FOUND");
  // The form is for whoever keeps it.
  await rejectsWith(getLetterForm(leaderA, { place: A }), "FORBIDDEN");
  assert.ok(await getLetterForm(secA, { place: A }));
});

test("the troop leader may hand a unit's register to another office, with «صلاحيات المهامّ»; the unit's leader may not (D130)", async () => {
  const unitId = org.scoutsB.id;
  const leaderB = (await userWith("le-lb", { role: "unit_leader", unitId })).actor;
  const treasurer = await position("unit_treasurer");
  /** Appointed as the unit's treasurer: what the office may do follows the appointment (D115). */
  const appointed = async (name: string, at: string) => {
    const m = await createMember(admin, { fullName: name, dateOfBirth: "2009-03-03" });
    await placeInUnit(admin, { memberId: m.id, unitId: at, startDate: "2026-01-10" });
    const user = await createUser(admin, { username: `letters-${randomUUID().slice(0, 8)}`, displayName: name, memberId: m.id });
    await appoint(admin, { memberId: m.id, positionId: treasurer.id, startDate: "2026-02-01" });
    return { userId: user.id } as Actor;
  };
  const treasurerB = await appointed("أمين صندوق ب", unitId);
  await rejectsWith(createLetter(treasurerB, out(B)), "FORBIDDEN");
  const role = ["dashboard.view", "funds.manage", "funds.read", "letters.read", "meetings.read"];
  const set = (actor: Actor, on: string[]) => setOfficeOptions(actor, { positionId: treasurer.id, unitId, on: [...role, ...on] });
  // The register is the secretary's work: the unit's leader doesn't keep it, so doesn't hand it out.
  await rejectsWith(set(leaderB, ["letters.manage"]), "OFFICE_OPTION_NOT_YOURS");
  // The troop leader does (D126); keeping needs reading.
  await set(troopLeader, ["letters.manage"]);
  assert.ok((await createLetter(treasurerB, out(B))).id);
  // The unit's leader gives what they read: its groups' registers (D120).
  await set(leaderB, ["letters.manage", "letters.oversee"]);
  // And the troop leader takes it all away, the reading too.
  await setOfficeOptions(troopLeader, { positionId: treasurer.id, unitId, on: role.filter((p) => p !== "letters.read") });
  await rejectsWith(getLetterRegister(treasurerB, { place: B }), "FORBIDDEN");
  // Another unit's treasurer keeps what they had.
  const treasurerA = await appointed("أمين صندوق أ", org.scoutsA.id);
  assert.ok(await getLetterRegister(treasurerA, { place: A }));
});

// ================================================================ an entry

test("what a letter sent or received says, and what is refused", async () => {
  for (const [bad, code] of [
    [out(A, { party: "" }), "INVALID_INPUT"],
    [out(A, { to: "troop" }), "INVALID_INPUT"], // both a name and a level
    [out(A, { to: A, party: "" }), "INVALID_INPUT"], // to itself
    [out(A, { to: "unit-none", party: "" }), "REGISTER_NOT_FOUND"],
    [out(A, { to: `group-${gC}`, party: "" }), "LETTER_TO_CLOSED"], // a six has no secretary to receive it
    [out(A, { subject: "  " }), "INVALID_INPUT"],
    [out(A, { decision: "APPROVED" }), "INVALID_INPUT"], // a decision is on a letter received
    [out(A, { senderNumber: "5" }), "INVALID_INPUT"],
    [incoming(A, { to: "troop", party: "" }), "INVALID_INPUT"],
    [incoming(A, { decisionNote: "بلا قرار" }), "INVALID_INPUT"],
    [out(A, { date: new Date(beirutToday().getTime() + 86_400_000).toISOString().slice(0, 10) }), "LETTER_FUTURE"],
    [out(A, { date: "2026-02-30" }), "INVALID_INPUT"],
  ] as const) {
    await rejectsWith(createLetter(secA, bad as Parameters<typeof createLetter>[1]), code);
  }
  await rejectsWith(createLetter((await userWith("le-cs", { role: "group_secretary", groupId: gC })).actor, out(`group-${gC}`)), "LETTER_REGISTER_CLOSED");

  const l = await createLetter(secA, incoming(A, { senderNumber: "77/ب", notes: "سُلّم باليد", decision: "APPROVED", decisionNote: "يُنفَّذ قبل المخيم" }));
  const page = await getLetter(secA, A, l.id);
  assert.deepEqual(
    [page.letter.number, page.letter.senderNumber, page.letter.decision, page.letter.decidedBy, page.letter.createdBy, page.letter.updatedAt],
    [`${l.number}/2026 و`, "77/ب", "APPROVED", "le-us", "le-us", null],
  );
  assert.deepEqual([page.can.change, page.can.changeSent, page.can.addFiles, page.source, page.sentInside], [true, true, true, null, false]);

  // Corrected: only what changed is recorded, by name, never its text.
  assert.deepEqual(await updateLetter(secA, { letterId: l.id, subject: "طلب استعمال الملعب", notes: "سُلّم باليد" }), { changed: false });
  await updateLetter(secA, { letterId: l.id, subject: "طلب القاعة", date: "2026-03-01" });
  await rejectsWith(updateLetter(secA, { letterId: l.id, date: "2025-12-31" }), "LETTER_YEAR_FIXED");
  const entries = await audits(l.id);
  assert.deepEqual(entries.map((e) => e.action), ["letter.create", "letter.update"]);
  assert.deepEqual(JSON.parse(entries[1].meta), { fields: "date,subject" });
  assert.doesNotMatch(JSON.stringify(entries), /الملعب|القاعة|بلدية|باليد|المخيم|77\/ب/, "the log holds no letter's text");
  assert.equal((await getLetter(secA, A, l.id)).letter.updatedBy, "le-us");
});

test("the decision is written by the register's secretary, and may be corrected or taken back", async () => {
  const before = (await countLetters(secA))!.toDecide;
  const l = await createLetter(secA, incoming(A));
  assert.equal((await countLetters(secA))!.toDecide, before + 1);
  assert.equal((await countLetters(leaderA))!.toDecide, before + 1, "the unit's leader sees that one waits");
  assert.equal(await countLetters(keeperA), null, "the quartermaster reads the letters, and decides nothing");
  await rejectsWith(decideLetter(secA, { letterId: l.id, decision: null, decisionNote: "بلا قرار" }), "INVALID_INPUT");
  await decideLetter(secA, { letterId: l.id, decision: "REJECTED", decisionNote: "الملعب محجوز" });
  assert.equal((await countLetters(secA))!.toDecide, before);
  assert.deepEqual(await decideLetter(secA, { letterId: l.id, decision: "REJECTED", decisionNote: "الملعب محجوز" }), { changed: false });
  await decideLetter(secA, { letterId: l.id, decision: null });
  const after = await row(l.id);
  assert.deepEqual([after.decision, after.decisionNote, after.decidedAt, after.decidedById], [null, "", null, null]);
  const decided = (await audits(l.id)).filter((e) => e.action === "letter.decide").map((e) => JSON.parse(e.meta));
  assert.deepEqual(decided, [{ from: null, to: "REJECTED" }, { from: "REJECTED", to: null }]);
  const sent = await createLetter(secA, out(A));
  await rejectsWith(decideLetter(secA, { letterId: sent.id, decision: "NOTED" }), "INVALID_INPUT");
});

test("a cancelled letter stays in the register with its number and the reason, and nothing of it changes", async () => {
  const l = await createLetter(secA, incoming(A));
  await rejectsWith(cancelLetter(secA, { letterId: l.id, reason: " " }), "INVALID_INPUT");
  await cancelLetter(secA, { letterId: l.id, reason: "سُجّل بالخطأ" });
  const page = await getLetter(leaderA, A, l.id);
  assert.deepEqual([page.letter.cancelReason, page.letter.cancelledBy, page.letter.number], ["سُجّل بالخطأ", "le-us", `${l.number}/2026 و`]);
  for (const change of [
    () => updateLetter(secA, { letterId: l.id, notes: "x" }),
    () => decideLetter(secA, { letterId: l.id, decision: "NOTED" }),
    () => cancelLetter(secA, { letterId: l.id, reason: "x" }),
    () => startLetterFile(secA, { letterId: l.id, fileName: "a.pdf", mimeType: "application/pdf", sizeBytes: 10 }),
  ]) {
    await rejectsWith(change(), "LETTER_CANCELLED");
  }
  const can = (await getLetter(secA, A, l.id)).can;
  assert.deepEqual([can.change, can.addFiles, can.reply], [false, false, false]);
  assert.doesNotMatch(JSON.stringify(await audits(l.id)), /بالخطأ/);
});

test("an answer is linked to the letter it answers, of the same register and the other direction", async () => {
  const asked = await createLetter(secA, incoming(A, { party: "المفوّضية العامّة" }));
  const form = await getLetterForm(secA, { place: A, direction: "OUTGOING", replyTo: asked.id });
  assert.deepEqual([form.reply?.id, form.reply?.party, form.reply?.to], [asked.id, "المفوّضية العامّة", null]);
  const answer = await createLetter(secA, out(A, { replyToId: asked.id }));
  assert.equal((await getLetter(secA, A, answer.id)).replyTo?.id, asked.id);
  assert.deepEqual((await getLetter(secA, A, asked.id)).replies.map((r) => r.id), [answer.id]);
  // Not to a letter of the same direction, of another register, or a cancelled one.
  await rejectsWith(createLetter(secA, out(A, { replyToId: answer.id })), "LETTER_REPLY");
  const other = await createLetter(secB, incoming(B));
  await rejectsWith(createLetter(secA, out(A, { replyToId: other.id })), "LETTER_REPLY");
  await rejectsWith(updateLetter(secA, { letterId: answer.id, replyToId: other.id }), "LETTER_REPLY");
  const cancelled = await createLetter(secA, incoming(A));
  await cancelLetter(secA, { letterId: cancelled.id, reason: "خطأ" });
  await rejectsWith(createLetter(secA, out(A, { replyToId: cancelled.id })), "LETTER_REPLY");
  await updateLetter(secA, { letterId: answer.id, replyToId: null });
  assert.equal((await getLetter(secA, A, answer.id)).replyTo, null);
});

// ========================================================= inside the troop

test("a letter to another level waits there until its secretary gives it a number, and each side sees the other's", async () => {
  const start = (await countLetters(secB))!;
  const sent = await createLetter(secA, out(A, { to: B, party: "" }));
  assert.equal((await row(sent.id)).party, "letters فرقة ب", "the level's own name");
  assert.deepEqual(await countLetters(secB), { ...start, toRecord: start.toRecord + 1 });
  const waiting = (await getLetterRegister(secB, { place: B })).waiting.find((w) => w.id === sent.id)!;
  assert.deepEqual([waiting.from, waiting.number, waiting.subject], ["letters فرقة أ", `${sent.number}/2026 ص`, "طلب استعمال الملعب"]);
  const before = await getLetter(secA, A, sent.id);
  assert.deepEqual([before.sentInside, before.received, before.can.changeSent], [true, null, true]);
  // Still the sender's to correct.
  await updateLetter(secA, { letterId: sent.id, subject: "طلب مشاركة في مخيم" });
  await rejectsWith(updateLetter(secA, { letterId: sent.id, party: "جهة أخرى" }), "LETTER_FROM_INSIDE");

  // Only by that level, not before it was sent.
  await rejectsWith(receiveLetter(secA, { place: A, sourceId: sent.id, date: DATE }), "LETTER_NOT_FOUND");
  await rejectsWith(receiveLetter(secA, { place: B, sourceId: sent.id, date: DATE }), "FORBIDDEN");
  await rejectsWith(receiveLetter(troopSec, { place: "troop", sourceId: sent.id, date: DATE }), "LETTER_NOT_FOUND");
  await rejectsWith(receiveLetter(secB, { place: B, sourceId: sent.id, date: "2026-03-01" }), "LETTER_BEFORE_SENT");
  const form = await getLetterForm(secB, { place: B, source: sent.id });
  assert.deepEqual([form.direction, form.source?.subject, form.source?.from], ["INCOMING", "طلب مشاركة في مخيم", "letters فرقة أ"]);
  const got = await receiveLetter(secB, { place: B, sourceId: sent.id, date: "2026-03-04", decision: "APPROVED", decisionNote: "سرّي بيننا" });
  assert.deepEqual(await countLetters(secB), start);
  await rejectsWith(receiveLetter(secB, { place: B, sourceId: sent.id, date: "2026-03-04" }), "LETTER_ALREADY_RECEIVED");
  await rejectsWith(getLetterForm(secB, { place: B, source: sent.id }), "LETTER_NOT_FOUND");

  const theirs = await getLetter(secB, B, got.id);
  assert.deepEqual(
    [theirs.letter.subject, theirs.letter.party, theirs.letter.senderNumber, theirs.source?.number, theirs.source?.href],
    ["طلب مشاركة في مخيم", "letters فرقة أ", `${sent.number}/2026 ص`, `${sent.number}/2026 ص`, null],
  );
  assert.deepEqual([theirs.can.changeSent, theirs.can.change], [false, true]);
  const mine = await getLetter(secA, A, sent.id);
  assert.deepEqual([mine.received?.number, day(mine.received?.date), mine.received?.decision, mine.received?.href], [`${got.number}/2026 و`, "2026-03-04", "APPROVED", null]);
  assert.doesNotMatch(JSON.stringify(mine), /سرّي/, "the decision's note stays with the level that took it");
  // Whoever reads both registers goes from one to the other.
  assert.equal((await getLetter(troopLeader, A, sent.id)).received?.href, `/admin/letters/${B}/${got.id}`);
  assert.equal((await getLetter(troopLeader, B, got.id)).source?.href, `/admin/letters/${A}/${sent.id}`);

  // Received: what was sent is fixed, on both sides; the sender's own notes are not.
  await rejectsWith(updateLetter(secA, { letterId: sent.id, subject: "غيره" }), "LETTER_RECEIVED");
  await rejectsWith(updateLetter(secA, { letterId: sent.id, date: "2026-03-03" }), "LETTER_RECEIVED");
  await rejectsWith(startLetterFile(secA, { letterId: sent.id, fileName: "a.pdf", mimeType: "application/pdf", sizeBytes: 10 }), "LETTER_RECEIVED");
  await updateLetter(secA, { letterId: sent.id, notes: "سُلّم" });
  for (const change of [{ subject: "غيره" }, { party: "غيرها" }, { senderNumber: "9" }]) {
    await rejectsWith(updateLetter(secB, { letterId: got.id, ...change }), "LETTER_FROM_INSIDE");
  }
  await rejectsWith(updateLetter(secB, { letterId: got.id, date: "2026-03-01" }), "LETTER_BEFORE_SENT");
  await updateLetter(secB, { letterId: got.id, date: "2026-03-05", notes: "للمتابعة" });

  // Recorded by mistake there: it waits again, and is recorded under another number.
  await cancelLetter(secB, { letterId: got.id, reason: "رقم خاطئ" });
  assert.equal((await countLetters(secB))!.toRecord, start.toRecord + 1);
  assert.equal((await getLetter(secA, A, sent.id)).received, null);
  const again = await receiveLetter(secB, { place: B, sourceId: sent.id, date: "2026-03-05" });
  assert.equal(again.number, got.number + 1);

  // The sender cancels theirs: the receiver's entry stays, and says so.
  await cancelLetter(secA, { letterId: sent.id, reason: "أُرسل إلى غير جهته" });
  const told = await getLetter(secB, B, again.id);
  assert.deepEqual([told.source?.cancelReason, told.letter.cancelledAt], ["أُرسل إلى غير جهته", null]);
  const line = (await getLetterRegister(secB, { place: B, year: "2026" })).letters.find((l) => l.id === again.id)!;
  assert.equal(line.cancelledBySender, true);
});

test("a letter cancelled before it was recorded no longer waits; the same one is recorded once", async () => {
  const sent = await createLetter(secA, out(A, { to: "troop", party: "" }));
  await cancelLetter(secA, { letterId: sent.id, reason: "خطأ" });
  await rejectsWith(receiveLetter(troopSec, { place: "troop", sourceId: sent.id, date: DATE }), "LETTER_SOURCE_CANCELLED");
  assert.ok(!(await getLetterRegister(troopSec, { place: "troop" })).waiting.some((w) => w.id === sent.id));

  const twice = await createLetter(secA, out(A, { to: B, party: "" }));
  const results = await Promise.allSettled([1, 2, 3].map(() => receiveLetter(secB, { place: B, sourceId: twice.id, date: DATE })));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  for (const r of results) if (r.status === "rejected") assert.equal(r.reason.code, "LETTER_ALREADY_RECEIVED");
});

test("an answer between two levels is linked on both sides", async () => {
  const asked = await createLetter(secA, out(A, { to: B, party: "" }));
  const got = await receiveLetter(secB, { place: B, sourceId: asked.id, date: DATE });
  // B answers: the form proposes A, and A's entry of the answer points at what A had sent.
  const form = await getLetterForm(secB, { place: B, direction: "OUTGOING", replyTo: got.id });
  assert.deepEqual([form.reply?.to, form.reply?.party], [A, ""]);
  const answer = await createLetter(secB, out(B, { to: A, party: "", subject: "موافقة على المشاركة", replyToId: got.id }));
  const back = await receiveLetter(secA, { place: A, sourceId: answer.id, date: DATE });
  assert.equal((await getLetter(secA, A, back.id)).replyTo?.id, asked.id);
  assert.deepEqual((await getLetter(secA, A, asked.id)).replies.map((r) => r.id), [back.id]);
});

test("a patrol and its unit write to each other, and an archived patrol's register is only read", async () => {
  const g = await createGroup(admin, { unitId: org.scoutsB.id, name: "الفهد" });
  const key = `group-${g.id}`;
  const sec = (await userWith("le-gx", { role: "group_secretary", groupId: g.id })).actor;
  const sent = await createLetter(sec, out(key, { to: B, party: "" }));
  const waiting = (await getLetterRegister(secB, { place: B })).waiting.find((w) => w.id === sent.id)!;
  assert.equal(waiting.from, "طليعة الفهد (letters فرقة ب)");
  // Its unit's secretary reads its register (D120), another unit's doesn't.
  assert.deepEqual((await getLettersScreen(secB)).places.filter((p) => p.key === key).map((p) => p.keeps), [false]);
  await rejectsWith(getLetterRegister(secA, { place: key }), "FORBIDDEN");
  const targets = (await getLetterForm(sec, { place: key, direction: "OUTGOING" })).targets!;
  assert.equal(targets.troop, true);
  assert.ok(targets.units.some((u) => u.key === B));
  const groups = targets.groups.flatMap((u) => u.groups.map((x) => x.key));
  assert.ok(groups.includes(G) && !groups.includes(key) && !groups.includes(`group-${gC}`));

  await archiveGroup(admin, { groupId: g.id });
  await rejectsWith(createLetter(sec, out(key)), "LETTER_REGISTER_CLOSED");
  await rejectsWith(createLetter(secB, out(B, { to: key, party: "" })), "LETTER_TO_CLOSED");
  assert.equal((await getLetterRegister(troopSec, { place: key })).place.open, false);
  assert.ok((await getLettersScreen(troopSec)).places.some((p) => p.key === key), "its letters are still found");
});

// =================================================================== files

test("a letter's files: private, checked, opened by whoever reads the letter, every opening logged", async () => {
  const l = await createLetter(secA, incoming(A));
  const bytes = pdf();
  const up = await upload(secA, l.id, bytes, { fileName: "../كتاب سرّي.pdf" });
  const file = await prisma.registerFile.findUniqueOrThrow({ where: { id: up.fileId } });
  assert.match(file.storageKey, new RegExp(`^letters/${l.id}/[0-9a-f-]{36}\\.pdf$`));
  assert.equal(file.sha256, createHash("sha256").update(bytes).digest("hex"));
  assert.ok(store.objects.has(file.storageKey) && !store.objects.has(up.incomingKey));
  assert.deepEqual((await getLetter(leaderA, A, l.id)).files.map((f) => [f.id, f.uploadedBy]), [[file.id, "le-us"]]);

  // Refused: the same file twice, another type, other bytes, nothing, someone else's upload, an upload used twice.
  await rejectsWith(upload(secA, l.id, bytes), "REGISTER_FILE_DUPLICATE");
  await rejectsWith(startLetterFile(secA, { letterId: l.id, fileName: "a.html", mimeType: "text/html", sizeBytes: 10 }), "FILE_TYPE_NOT_ALLOWED");
  await rejectsWith(startLetterFile(secA, { letterId: l.id, fileName: "a.pdf", mimeType: "application/pdf", sizeBytes: 11 * 1024 * 1024 }), "FILE_TOO_LARGE");
  await rejectsWith(upload(secA, l.id, pdf(), { mimeType: "image/png" }), "FILE_CONTENT_MISMATCH");
  await rejectsWith(upload(secA, l.id, pdf(), { arrive: null }), "UPLOAD_MISSING");
  await rejectsWith(finishLetterFile(secA, { letterId: l.id, uploadId: up.uploadId }), "UPLOAD_USED");
  const colleague = (await userWith("le-u2", { role: "unit_secretary", unitId: org.scoutsA.id })).actor;
  const started = await startLetterFile(secA, { letterId: l.id, fileName: "a.pdf", mimeType: "application/pdf", sizeBytes: 20 });
  await rejectsWith(finishLetterFile(colleague, { letterId: l.id, uploadId: started.uploadId }), "UPLOAD_NOT_FOUND");

  // Opening: the register's readers; logged without the file's name.
  for (const actor of [secA, leaderA, keeperA, troopLeader, troopSec]) assert.match(await openLetterFile(actor, { fileId: file.id }), /inline=false/);
  for (const actor of [secB, troopTreasurer, council, groupSec]) await rejectsWith(openLetterFile(actor, { fileId: file.id, inline: true }), "REGISTER_FILE_NOT_FOUND");
  const log = (await audits(l.id)).filter((e) => e.action.startsWith("letter.file."));
  assert.deepEqual(log.map((e) => e.action), ["letter.file.upload", ...Array(5).fill("letter.file.open")]);
  assert.doesNotMatch(JSON.stringify(log), /سرّي|\.pdf/);

  // Withdrawn: it stays with the reason, for whoever keeps the register.
  await rejectsWith(withdrawLetterFile(leaderA, { fileId: file.id, reason: "x" }), "FORBIDDEN");
  await rejectsWith(withdrawLetterFile(secB, { fileId: file.id, reason: "x" }), "REGISTER_FILE_NOT_FOUND");
  await withdrawLetterFile(secA, { fileId: file.id, reason: "نسخة غير واضحة" });
  await rejectsWith(openLetterFile(leaderA, { fileId: file.id }), "REGISTER_FILE_NOT_FOUND");
  assert.ok(await openLetterFile(secA, { fileId: file.id }));
  await rejectsWith(withdrawLetterFile(secA, { fileId: file.id, reason: "x" }), "REGISTER_FILE_NOT_FOUND");
  assert.ok((await upload(secA, l.id, bytes)).fileId, "the same file may come back");
});

test("at most ten files in a letter", async () => {
  const l = await createLetter(secA, incoming(A));
  for (let i = 0; i < 10; i++) await upload(secA, l.id);
  await rejectsWith(upload(secA, l.id), "REGISTER_FILES_FULL");
  await sqlRejects(insertFile(l.id), /RF_REGISTER_FILES_FULL/);
});

test("the files of a letter inside the troop: the receiver opens them, and they are fixed once it is recorded", async () => {
  const sent = await createLetter(secA, out(A, { to: B, party: "" }));
  const { fileId } = await upload(secA, sent.id);
  assert.ok(await openLetterFile(secB, { fileId }), "before recording it: they see what they record");
  await rejectsWith(openLetterFile(groupSec, { fileId }), "REGISTER_FILE_NOT_FOUND");
  const got = await receiveLetter(secB, { place: B, sourceId: sent.id, date: DATE });
  const theirs = await getLetter(secB, B, got.id);
  assert.deepEqual([theirs.files, theirs.source?.files.map((f) => f.id)], [[], [fileId]]);
  assert.equal((await getLetterRegister(secB, { place: B })).letters.find((l) => l.id === got.id)?.files, 1);
  await rejectsWith(withdrawLetterFile(secA, { fileId, reason: "x" }), "LETTER_RECEIVED");
  await rejectsWith(withdrawLetterFile(secB, { fileId, reason: "x" }), "REGISTER_FILE_NOT_FOUND");
  // The receiver's own file, on their own entry: the sender doesn't see it.
  const stamped = await upload(secB, got.id);
  await rejectsWith(openLetterFile(secA, { fileId: stamped.fileId }), "REGISTER_FILE_NOT_FOUND");
  // The sender cancels the letter, and withdraws what was sent by mistake: the receiver can't open it any more.
  await cancelLetter(secA, { letterId: sent.id, reason: "ملفّ خاطئ" });
  assert.ok(await openLetterFile(secB, { fileId }));
  await withdrawLetterFile(secA, { fileId, reason: "ملفّ خاطئ" });
  await rejectsWith(openLetterFile(secB, { fileId }), "REGISTER_FILE_NOT_FOUND");
  assert.equal((await getLetter(secB, B, got.id)).source?.withdrawnFiles, 1);

  // Cancelled before they recorded it: it never reached them.
  const never = await createLetter(secA, out(A, { to: B, party: "" }));
  const lost = await upload(secA, never.id);
  await cancelLetter(secA, { letterId: never.id, reason: "خطأ" });
  await rejectsWith(openLetterFile(secB, { fileId: lost.fileId }), "REGISTER_FILE_NOT_FOUND");
});

// ================================================================ the list

test("the register's page: its year, what waits, and a search", async () => {
  const place = `unit-${org.cubs.id}`;
  const sec = (await userWith("le-cb", { role: "unit_secretary", unitId: org.cubs.id })).actor;
  await createLetter(sec, out(place, { date: "2025-05-01", subject: "كتاب السنة الماضية" }));
  const first = await createLetter(sec, out(place, { subject: "دعوة إلى الحفل", party: "مدرسة المستقبل" }));
  await createLetter(sec, out(place, { subject: "طلب حافلة", party: "شركة النقل" }));
  await createLetter(sec, incoming(place, { subject: "جواب المدرسة", senderNumber: "م/41", party: "مدرسة المستقبل" }));
  const find = async (o: object) => (await getLetterRegister(sec, { place, direction: "OUTGOING", year: "2026", ...o })).letters.map((l) => l.subject);
  assert.deepEqual(await find({}), ["طلب حافلة", "دعوة إلى الحفل"], "the latest first");
  assert.deepEqual(await find({ year: "2025" }), ["كتاب السنة الماضية"]);
  assert.deepEqual(await find({ q: "المستقبل" }), ["دعوة إلى الحفل"]);
  assert.deepEqual(await find({ q: String(first.number) }), ["دعوة إلى الحفل"]);
  assert.deepEqual(await find({ q: `${first.number}/2026` }), ["دعوة إلى الحفل"]);
  assert.deepEqual(await find({ q: "م/41", direction: "INCOMING" }), ["جواب المدرسة"]);
  assert.deepEqual(await find({ q: "100%" }), []);
  const page = await getLetterRegister(sec, { place, direction: "bad", year: "1999" });
  assert.deepEqual([page.direction, page.year, page.alone, page.keeps, page.toDecide], ["INCOMING", beirutToday().getUTCFullYear(), true, true, 1]);
  assert.ok(page.years.includes(2025) && page.years.includes(2026));
  const overview = (await getLettersScreen(sec)).places[0];
  if (beirutToday().getUTCFullYear() === 2026) assert.deepEqual([overview.outgoing, overview.incoming, overview.toDecide, overview.toRecord], [2, 1, 1, 0]);
});

// ============================================================ the database

const insertLetter = (columns: Record<string, string>) => {
  const all: Record<string, string> = {
    id: `'${randomUUID()}'`,
    level: `'UNIT'`,
    unitId: `'${org.scoutsA.id}'`,
    direction: `'OUTGOING'`,
    year: "2026",
    date: `'2026-03-02'`,
    subject: `'x'`,
    party: `'y'`,
    createdById: `'sql'`,
    updatedAt: "now()",
    ...columns,
  };
  return `INSERT INTO "Letter" (${Object.keys(all).map((k) => `"${k}"`).join(", ")}) VALUES (${Object.values(all).join(", ")})`;
};
const insertFile = (letterId: string, columns: Record<string, string> = {}) => {
  const id = randomUUID();
  const all: Record<string, string> = {
    id: `'${id}'`,
    letterId: `'${letterId}'`,
    storageKey: `'letters/${id}.pdf'`,
    originalName: `'a.pdf'`,
    mimeType: `'application/pdf'`,
    sizeBytes: "5",
    sha256: `'${createHash("sha256").update(id).digest("hex")}'`,
    uploadedById: `'sql'`,
    ...columns,
  };
  return `INSERT INTO "RegisterFile" (${Object.keys(all).map((k) => `"${k}"`).join(", ")}) VALUES (${Object.values(all).join(", ")})`;
};

test("the database holds to the register's rules, whatever the code does", async () => {
  const b = `'${org.scoutsB.id}'`;
  for (const [columns, pattern] of [
    [{ level: `'TROOP'` }, /Letter_place_shape/],
    [{ level: `'GROUP'` }, /Letter_place_shape/],
    [{ unitId: `'${org.troop.id}'` }, /Letter_unitId_unitKind_fkey/], // a troop is no unit
    [{ level: `'GROUP'`, unitId: b, groupId: `'${gA}'` }, /Letter_groupId_unitId_fkey/], // another unit's patrol
    [{ toUnitId: b }, /Letter_to_shape/],
    [{ toLevel: `'GROUP'`, toUnitId: b }, /Letter_to_shape/],
    [{ toLevel: `'UNIT'`, toUnitId: `'${org.scoutsA.id}'` }, /Letter_to_itself/],
    [{ direction: `'INCOMING'`, toLevel: `'TROOP'` }, /Letter_direction/],
    [{ decision: `'NOTED'`, decidedAt: "now()", decidedById: `'x'` }, /Letter_direction/],
    [{ direction: `'INCOMING'`, decision: `'NOTED'` }, /Letter_decision/],
    [{ subject: `'  '` }, /Letter_required/],
    [{ date: `(now() AT TIME ZONE 'Asia/Beirut')::date + 1` }, /RF_LETTER_FUTURE/],
    [{ cancelledAt: "now()", cancelledById: `'x'`, cancelReason: `'x'` }, /RF_LETTER_INSERTED_CANCELLED/],
    [{ notes: `repeat('x', 2001)` }, /Letter_lengths/],
  ] as [Record<string, string>, RegExp][]) {
    await sqlRejects(insertLetter(columns), pattern);
  }

  const sent = await createLetter(secA, out(A, { to: B, party: "" }));
  const set = (change: string) => sqlRejects.bind(null, `UPDATE "Letter" SET ${change} WHERE id = $1`);
  await sqlRejects(`DELETE FROM "Letter" WHERE id = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, sent.id);
  for (const change of [`"direction" = 'INCOMING', "toLevel" = NULL, "toUnitId" = NULL`, `"unitId" = ${b}`, `"toUnitId" = '${org.rovers.id}'`, `"year" = 2025`, `"createdById" = 'x'`, `"createdAt" = now()`]) {
    await set(change)(/RF_HISTORY_IDENTITY_IMMUTABLE/, sent.id);
  }
  await set(`"date" = '2025-03-02'`)(/RF_LETTER_YEAR_FIXED/, sent.id);
  await set(`"number" = 999`)(/RF_LETTER_NUMBER_FIXED/, sent.id);
  await set(`"party" = 'x'`)(/RF_LETTER_FROM_INSIDE/, sent.id);

  // Received only where it was sent, with its subject.
  const received = { direction: `'INCOMING'`, sourceId: `'${sent.id}'`, subject: `'طلب استعمال الملعب'` };
  await sqlRejects(insertLetter({ ...received, unitId: `'${org.rovers.id}'` }), /RF_LETTER_NOT_SENT_HERE/);
  await sqlRejects(insertLetter({ ...received, unitId: b, subject: `'غيره'` }), /RF_LETTER_FROM_INSIDE/);
  await sqlRejects(insertLetter({ ...received, unitId: b, date: `'2026-03-01'` }), /RF_LETTER_BEFORE_SENT/);
  const got = await receiveLetter(secB, { place: B, sourceId: sent.id, date: DATE });
  await sqlRejects(insertLetter({ ...received, unitId: b }), /RF_LETTER_ALREADY_RECEIVED/);
  await set(`"subject" = 'x'`)(/RF_LETTER_RECEIVED/, sent.id);
  await set(`"subject" = 'x'`)(/RF_LETTER_FROM_INSIDE/, got.id);
  await set(`"sourceId" = NULL`)(/RF_HISTORY_IDENTITY_IMMUTABLE/, got.id);
  await sqlRejects(insertFile(sent.id), /RF_LETTER_RECEIVED/);

  await cancelLetter(secB, { letterId: got.id, reason: "خطأ" });
  await set(`"notes" = 'x'`)(/RF_LETTER_CANCELLED/, got.id);
  await set(`"cancelledAt" = NULL, "cancelledById" = NULL, "cancelReason" = ''`)(/RF_LETTER_CANCELLED/, got.id);
  await sqlRejects(insertFile(got.id), /RF_LETTER_CANCELLED/);

  // A number named where the register has letters is not taken.
  await prisma.$executeRawUnsafe(insertLetter({ id: `'sql-${sent.id}'`, serial: "5000", number: "5000" }));
  assert.equal((await row(`sql-${sent.id}`)).serial, sent.serial + 1);
});

test("the database holds to the files' rules", async () => {
  const l = await createLetter(secA, out(A));
  const { fileId, uploadId } = await upload(secA, l.id);
  for (const [columns, pattern] of [
    [{ storageKey: `'members/x.pdf'` }, /RegisterFile_file/],
    [{ mimeType: `'text/html'` }, /RegisterFile_file/],
    [{ sizeBytes: "10485761" }, /RegisterFile_file/],
    [{ withdrawnAt: "now()", withdrawnById: `'x'`, withdrawReason: `'x'` }, /RF_REGISTER_FILE_FIXED/],
  ] as [Record<string, string>, RegExp][]) {
    await sqlRejects(insertFile(l.id, columns), pattern);
  }
  await sqlRejects(`DELETE FROM "RegisterFile" WHERE id = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, fileId);
  await sqlRejects(`UPDATE "RegisterFile" SET "storageKey" = 'letters/x.pdf' WHERE id = $1`, /RF_REGISTER_FILE_FIXED/, fileId);
  await sqlRejects(`UPDATE "RegisterFile" SET "withdrawnAt" = now() WHERE id = $1`, /RegisterFile_withdrawn/, fileId);
  await withdrawLetterFile(secA, { fileId, reason: "خطأ" });
  await sqlRejects(`UPDATE "RegisterFile" SET "withdrawnAt" = NULL, "withdrawnById" = NULL, "withdrawReason" = '' WHERE id = $1`, /RF_REGISTER_FILE_FIXED/, fileId);

  await sqlRejects(`DELETE FROM "RegisterUpload" WHERE id = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, uploadId);
  await sqlRejects(`UPDATE "RegisterUpload" SET "fileId" = NULL WHERE id = $1`, /RF_UPLOAD_USED/, uploadId);
  const open = await startLetterFile(secA, { letterId: l.id, fileName: "b.pdf", mimeType: "application/pdf", sizeBytes: 20 });
  await sqlRejects(`UPDATE "RegisterUpload" SET "expiresAt" = now() + interval '1 day' WHERE id = $1`, /RF_UPLOAD_FIXED/, open.uploadId);
  await sqlRejects(`UPDATE "RegisterUpload" SET "fileId" = $2 WHERE id = $1`, /RF_UPLOAD_MISMATCH|RegisterUpload_fileId_key/, open.uploadId, fileId);
});

test("the tables are closed to Supabase's API, and the functions name their schema", async () => {
  const rls = await prisma.$queryRaw<{ relname: string; relrowsecurity: boolean }[]>`
    SELECT relname, relrowsecurity FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname IN ('Letter', 'RegisterFile', 'RegisterUpload') ORDER BY relname`;
  assert.deepEqual(rls.map((t) => t.relrowsecurity), [true, true, true]);
  const functions = await prisma.$queryRaw<{ proname: string; proconfig: string[] | null }[]>`
    SELECT proname, proconfig FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('rf_letter_guard', 'rf_register_file_guard', 'rf_register_upload_guard')`;
  assert.equal(functions.length, 3);
  for (const f of functions) assert.ok(f.proconfig?.some((c) => c.startsWith("search_path=")), f.proname);
});
