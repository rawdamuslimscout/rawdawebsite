import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { beirutToday } from "@/lib/beirut-day";
import {
  addMeetingItems,
  appoint,
  approveMinutes,
  archiveGroup,
  cancelLetter,
  cancelMeeting,
  closeMinutes,
  countMeetings,
  createGroup,
  createItemActivity,
  createLetter,
  createMember,
  endAssignment,
  finishMeetingFile,
  getFollowUp,
  getMeeting,
  getMeetingForm,
  getMeetingRegister,
  getMeetingsScreen,
  getUnitScreen,
  getWorkspace,
  joinGroup,
  markItemDone,
  openLetterFile,
  openMeetingFile,
  placeInUnit,
  planMeeting,
  recordMinutes,
  removeMeetingItem,
  reopenMinutes,
  saveMeetingAttendance,
  saveMeetingLetters,
  startLetterFile,
  startMeetingFile,
  startMinutes,
  undoItemDone,
  updateMeeting,
  updateMeetingItem,
  withdrawMeetingFile,
  type Actor,
} from "@/modules/registry";
import { ObjectTooLargeError, setDocumentStoreForTests, type DocumentStore } from "@/modules/registry/document-store";
import { createOrg, day, position, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// The councils' meetings and minutes (increment 12b2; docs/platform/12-offices.md
// §6, D115 questions 10 and 12, D119). Storage is a memory stand-in: never R2.
// The troop's council is one for the whole database, so what is asserted of it
// here is relative; each unit's and group's is new.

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
let troopCouncil: Actor;
let unitCouncil: Actor;
let leaderA: Actor;
let secA: Actor;
let keeperA: Actor; // the unit's quartermaster
let leaderB: Actor;
let secB: Actor;
let groupLeader: Actor;
let groupSec: Actor;
let cubsGroupLeader: Actor;
let gA: string; // a patrol of unit A
let gC: string; // a cubs' six: no offices, so no minutes
let A: string;
let B: string;
let G: string;

const DATE = "2026-03-02";
const today = beirutToday();
const iso = (d: Date) => d.toISOString().slice(0, 10);
const shifted = (days: number, from = today) => iso(new Date(from.getTime() + days * 86_400_000));
const row = (id: string) => prisma.meeting.findUniqueOrThrow({ where: { id } });
const lines = (meetingId: string) => prisma.meetingItem.findMany({ where: { meetingId }, orderBy: { order: "asc" } });
const audits = (meetingId: string) => prisma.auditLog.findMany({ where: { resource: "meeting", targetId: meetingId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
const pdf = () => new TextEncoder().encode(`%PDF-1.7\n% ${randomBytes(8).toString("hex")}\n%%EOF\n`);

async function upload(actor: Actor, meetingId: string, bytes = pdf(), { fileName = "محضر الجلسة.pdf", mimeType = "application/pdf", arrive = bytes as Uint8Array | null } = {}) {
  const started = await startMeetingFile(actor, { meetingId, fileName, mimeType, sizeBytes: bytes.byteLength });
  const { incomingKey } = await prisma.registerUpload.findUniqueOrThrow({ where: { id: started.uploadId } });
  if (arrive) store.objects.set(incomingKey, arrive);
  return { ...(await finishMeetingFile(actor, { meetingId, uploadId: started.uploadId })), uploadId: started.uploadId, incomingKey };
}
const draft = (actor = secA, place = A, more: Record<string, unknown> = {}) => recordMinutes(actor, { place, date: DATE, ...more });
/** Minutes closed, with one decision and one task. */
async function closed(actor = secA, place = A, more: Record<string, unknown> = {}) {
  const m = await draft(actor, place, more);
  await addMeetingItems(actor, { meetingId: m.id, kind: "DECISION", items: [{ text: "إقامة المخيم في عكّار" }] });
  await addMeetingItems(actor, { meetingId: m.id, kind: "TASK", items: [{ text: "حجز الحافلة", assignee: "سامر", dueDate: shifted(-1) }] });
  await closeMinutes(actor, { meetingId: m.id });
  return m;
}
const closedAt = async (id: string) => (await row(id)).closedAt!.toISOString();
const approved = async (actor: Actor, id: string) => approveMinutes(actor, { meetingId: id, closedAt: await closedAt(id) });

/** A member of a unit (and group), holding an office there if named. */
async function person(name: string, at: { unitId: string; groupId?: string; office?: string; from?: string }) {
  const m = await createMember(admin, { fullName: name, dateOfBirth: "2009-03-03" });
  await placeInUnit(admin, { memberId: m.id, unitId: at.unitId, startDate: "2025-09-01" });
  if (at.groupId) await joinGroup(admin, { memberId: m.id, groupId: at.groupId, startDate: "2025-09-01" });
  if (at.office) {
    const p = await position(at.office);
    await appoint(admin, { memberId: m.id, positionId: p.id, ...(p.level === "GROUP" ? { groupId: at.groupId } : {}), startDate: at.from ?? "2025-10-01" });
  }
  return m.id;
}

before(async () => {
  setDocumentStoreForTests(store);
  org = await createOrg("meetings");
  admin = org.actor;
  gA = (await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة النمر" })).id;
  gC = (await createGroup(admin, { unitId: org.cubs.id, name: "السداسية الحمراء" })).id;
  const at = { unitId: org.scoutsA.id };
  troopLeader = (await userWith("me-tl", { role: "troop_leader", org: true })).actor;
  deputy = (await userWith("me-dl", { role: "deputy_troop_leader", org: true })).actor;
  troopSec = (await userWith("me-ts", { role: "troop_secretary", org: true })).actor;
  troopTreasurer = (await userWith("me-tt", { role: "troop_treasurer", org: true })).actor;
  troopCouncil = (await userWith("me-tc", { role: "troop_council_member", org: true })).actor;
  unitCouncil = (await userWith("me-uc", { role: "unit_council_member", ...at })).actor;
  leaderA = (await userWith("me-ul", { role: "unit_leader", ...at })).actor;
  secA = (await userWith("me-us", { role: "unit_secretary", ...at })).actor;
  keeperA = (await userWith("me-uq", { role: "unit_quartermaster", ...at })).actor;
  leaderB = (await userWith("me-lb", { role: "unit_leader", unitId: org.scoutsB.id })).actor;
  secB = (await userWith("me-ub", { role: "unit_secretary", unitId: org.scoutsB.id })).actor;
  groupLeader = (await userWith("me-gl", { role: "group_leader", groupId: gA })).actor;
  groupSec = (await userWith("me-gs", { role: "group_secretary", groupId: gA })).actor;
  cubsGroupLeader = (await userWith("me-cl", { role: "group_leader", groupId: gC })).actor;
  A = `unit-${org.scoutsA.id}`;
  B = `unit-${org.scoutsB.id}`;
  G = `group-${gA}`;
});
after(async () => {
  setDocumentStoreForTests(null);
  await prisma.$disconnect();
});

// ================================================================== numbers

test("each body numbers its minutes by the year, from the day the meeting was held", async () => {
  const place = `unit-${org.rovers.id}`;
  const sec = (await userWith("me-rv", { role: "unit_secretary", unitId: org.rovers.id })).actor;
  const number = async (date: string) => {
    const m = await recordMinutes(sec, { place, date });
    return [m.number, m.year];
  };
  assert.deepEqual(await number("2025-12-30"), [1, 2025]);
  assert.deepEqual(await number("2026-01-02"), [1, 2026]);
  assert.deepEqual(await number("2025-12-31"), [2, 2025]);
  const last = await recordMinutes(sec, { place, date: DATE });
  await cancelMeeting(sec, { meetingId: last.id, reason: "سُجّل مرّتين" });
  assert.deepEqual(await number(DATE), [last.number! + 1, 2026], "a cancelled one keeps its number");
  // A planned meeting takes none until it is held.
  const planned = await planMeeting(sec, { place, date: shifted(0) });
  assert.equal((await row(planned.id)).number, null);
  const held = await startMinutes(sec, { meetingId: planned.id, date: DATE });
  assert.equal(held.number, last.number! + 2);
});

test("minutes recorded at the same moment take different numbers, with no gap", async () => {
  const place = `unit-${org.advanced.id}`;
  const sec = (await userWith("me-ad", { role: "unit_secretary", unitId: org.advanced.id })).actor;
  const made = await Promise.all(Array.from({ length: 8 }, () => recordMinutes(sec, { place, date: DATE })));
  assert.deepEqual(made.map((m) => m.number!).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8]);
});

test("only a body's first minutes name their number, and only they correct it", async () => {
  const place = `unit-${org.brownies.id}`;
  const sec = (await userWith("me-br", { role: "unit_secretary", unitId: org.brownies.id })).actor;
  assert.deepEqual([(await getMeetingForm(sec, { place })).first, (await getMeetingForm(sec, { place })).next], [true, {}]);
  const first = await recordMinutes(sec, { place, date: DATE, first: 12 });
  assert.equal(first.number, 12);
  assert.equal((await getMeeting(sec, place, first.id)).can.renumber, true);
  await updateMeeting(sec, { meetingId: first.id, first: 14 });
  const change = JSON.parse((await audits(first.id)).at(-1)!.meta);
  assert.deepEqual([change.fields, change.from, change.to], ["number", "12/2026", "14/2026"]);
  await rejectsWith(recordMinutes(sec, { place, date: DATE, first: 3 }), "MEETING_NUMBER_FIXED");
  assert.deepEqual((await getMeetingForm(sec, { place })).next, { 2026: 15 });
  assert.equal((await recordMinutes(sec, { place, date: DATE })).number, 15);
  await rejectsWith(updateMeeting(sec, { meetingId: first.id, first: 1 }), "MEETING_NUMBER_FIXED");
  assert.equal((await getMeeting(sec, place, first.id)).can.renumber, false);
  for (const bad of [0, -1, 1.5, 100_000]) await rejectsWith(recordMinutes(sec, { place, date: DATE, first: bad }), "INVALID_INPUT");
});

// =============================================================== who may what

test("a body's secretary writes its minutes, and nobody in another's", async () => {
  for (const actor of [troopLeader, deputy, troopTreasurer, troopCouncil, leaderA, secA, groupSec]) await rejectsWith(draft(actor, "troop"), "FORBIDDEN");
  for (const actor of [troopSec, admin, troopLeader, leaderA, keeperA, unitCouncil, secB, groupSec]) {
    await rejectsWith(draft(actor, A), "FORBIDDEN");
    await rejectsWith(planMeeting(actor, { place: A, date: shifted(3) }), "FORBIDDEN");
  }
  for (const actor of [troopSec, secA, leaderA, groupLeader]) await rejectsWith(draft(actor, G), "FORBIDDEN");
  assert.ok((await draft(troopSec, "troop")).id);
  assert.ok((await draft(admin, "troop")).id);
  assert.ok((await draft(groupSec, G)).id);

  const m = await draft();
  const changes = (actor: Actor) => [
    () => updateMeeting(actor, { meetingId: m.id, location: "x" }),
    () => addMeetingItems(actor, { meetingId: m.id, kind: "TOPIC", items: [{ text: "x" }] }),
    () => saveMeetingAttendance(actor, { meetingId: m.id, entries: [] }),
    () => saveMeetingLetters(actor, { meetingId: m.id, letterIds: [] }),
    () => cancelMeeting(actor, { meetingId: m.id, reason: "x" }),
    () => closeMinutes(actor, { meetingId: m.id }),
    () => startMeetingFile(actor, { meetingId: m.id, fileName: "a.pdf", mimeType: "application/pdf", sizeBytes: 10 }),
  ];
  // Refused to its other readers, its leader among them; unknown to anyone else.
  for (const actor of [leaderA, troopLeader, troopSec, keeperA, unitCouncil]) for (const change of changes(actor)) await rejectsWith(change(), "FORBIDDEN");
  for (const actor of [secB, troopTreasurer, troopCouncil, groupSec]) for (const change of changes(actor)) await rejectsWith(change(), "MEETING_NOT_FOUND");
  // A group's, the same for its unit's leader and secretary, who read them (D120).
  const g = await draft(groupSec, G);
  for (const actor of [leaderA, secA]) {
    await rejectsWith(addMeetingItems(actor, { meetingId: g.id, kind: "TOPIC", items: [{ text: "x" }] }), "FORBIDDEN");
    await rejectsWith(closeMinutes(actor, { meetingId: g.id }), "FORBIDDEN");
  }
});

test("the body's own leader approves, or sends back: not the secretary, nor a leader above", async () => {
  const m = await closed();
  const at = await closedAt(m.id);
  for (const actor of [secA, troopLeader, deputy, troopSec, keeperA, unitCouncil]) await rejectsWith(approveMinutes(actor, { meetingId: m.id, closedAt: at }), "FORBIDDEN");
  for (const actor of [leaderB, groupLeader, troopTreasurer]) await rejectsWith(approveMinutes(actor, { meetingId: m.id, closedAt: at }), "MEETING_NOT_FOUND");
  for (const actor of [troopLeader, keeperA]) await rejectsWith(reopenMinutes(actor, { meetingId: m.id, note: "x" }), "FORBIDDEN");
  await approveMinutes(leaderA, { meetingId: m.id, closedAt: at });
  const now = await row(m.id);
  assert.deepEqual([now.state, now.approvedById, now.closedById, now.closedAt!.toISOString()], ["APPROVED", leaderA.userId, secA.userId, at]);
  // The troop's and a patrol's, the same way.
  const troop = await closed(troopSec, "troop");
  await rejectsWith(approved(deputy, troop.id), "FORBIDDEN");
  await approved(troopLeader, troop.id);
  const patrol = await closed(groupSec, G);
  await rejectsWith(approved(leaderA, patrol.id), "FORBIDDEN");
  await approved(groupLeader, patrol.id);
});

test("the minutes of a body are read by those who sit in it, a unit's leader and secretary read its groups' too, and the troop leader, the deputy and the troop's secretary every body's", async () => {
  const reads = async (actor: Actor) => {
    const open: string[] = [];
    for (const place of ["troop", A, B, G]) {
      const ok = await getMeetingRegister(actor, { place }).then(
        () => true,
        (err) => (assert.equal(err.code, "FORBIDDEN"), false),
      );
      assert.equal(await getFollowUp(actor, { place }).then(() => true, () => false), ok);
      if (ok) open.push(place);
    }
    return open;
  };
  for (const actor of [admin, troopLeader, deputy, troopSec]) assert.deepEqual(await reads(actor), ["troop", A, B, G]);
  for (const actor of [troopTreasurer, troopCouncil]) assert.deepEqual(await reads(actor), ["troop"]);
  for (const actor of [leaderA, secA]) assert.deepEqual(await reads(actor), [A, G]);
  for (const actor of [keeperA, unitCouncil]) assert.deepEqual(await reads(actor), [A]);
  assert.deepEqual(await reads(secB), [B]);
  for (const actor of [groupLeader, groupSec]) assert.deepEqual(await reads(actor), [G]);

  const all = (await getMeetingsScreen(troopSec)).places;
  assert.equal(all[0].key, "troop");
  assert.deepEqual(all.filter((p) => p.keeps).map((p) => p.key), ["troop"]);
  assert.ok(!all.some((p) => p.key === `group-${gC}`), "a six has no offices, and no minutes");
  assert.deepEqual((await getMeetingsScreen(leaderA)).places.map((p) => [p.key, p.keeps, p.approves]), [[A, false, true], [G, false, false]]);
  for (const [actor, sees] of [[secA, true], [troopCouncil, true], [unitCouncil, true], [groupLeader, true], [cubsGroupLeader, false]] as const) {
    assert.equal((await getWorkspace(actor)).sections.meetings, sees);
  }
  assert.equal((await getUnitScreen(leaderA, org.scoutsA.id)).can.readMeetings, true);

  const m = await draft();
  await rejectsWith(getMeeting(secB, A, m.id), "FORBIDDEN");
  await rejectsWith(getMeeting(secB, B, m.id), "MEETING_NOT_FOUND");
  await rejectsWith(getMeeting(troopSec, "troop", m.id), "MEETING_NOT_FOUND");
  const nobody = (await userWith("me-no")).actor;
  await rejectsWith(getMeetingsScreen(nobody), "FORBIDDEN");
  await rejectsWith(getMeetingRegister(nobody, { place: A }), "FORBIDDEN");
  assert.equal(await countMeetings(nobody), null);
  await rejectsWith(getMeetingForm(leaderA, { place: A }), "FORBIDDEN");
  for (const bad of ["unit-none", "group-none", "files", "unit-", "x"]) await rejectsWith(getMeetingRegister(troopSec, { place: bad }), "REGISTER_NOT_FOUND");
  await rejectsWith(draft((await userWith("me-cs", { role: "group_secretary", groupId: gC })).actor, `group-${gC}`), "MEETING_BODY_CLOSED");
});

test("what is being written is shown to the secretary and the leader only, until it is closed", async () => {
  const m = await draft(secA, A, { chair: "القائد السرّي", location: "المقرّ" });
  await updateMeeting(secA, { meetingId: m.id, guests: "ضيف سرّي", previousRead: true, previousRemarks: "ملاحظة سرّية" });
  await addMeetingItems(secA, { meetingId: m.id, kind: "DECISION", items: [{ text: "مقرّر سرّي" }] });
  const { fileId } = await upload(secA, m.id, pdf(), { fileName: "سرّي.pdf" });

  for (const actor of [keeperA, unitCouncil, troopLeader, troopSec]) {
    const page = await getMeeting(actor, A, m.id);
    assert.equal(page.shown, false);
    assert.doesNotMatch(JSON.stringify(page), /سرّي/);
    assert.deepEqual([page.meeting.number, page.meeting.location, page.meeting.state], [`${m.number}/2026`, "المقرّ", "DRAFT"]);
    await rejectsWith(openMeetingFile(actor, { fileId }), "REGISTER_FILE_NOT_FOUND");
    // Neither in the list, nor by searching for it.
    const listed = (await getMeetingRegister(actor, { place: A, year: "2026" })).meetings.find((x) => x.id === m.id)!;
    assert.deepEqual([listed.files, listed.decisions], [0, 0]);
    assert.ok(!(await getMeetingRegister(actor, { place: A, year: "2026", q: "سرّي" })).meetings.some((x) => x.id === m.id));
    assert.ok((await getMeetingRegister(actor, { place: A, year: "2026", q: "المقرّ" })).meetings.some((x) => x.id === m.id));
  }
  for (const actor of [secA, leaderA]) {
    const page = await getMeeting(actor, A, m.id);
    assert.deepEqual([page.shown, page.items.length, page.files.length, page.meeting.chair], [true, 1, 1, "القائد السرّي"]);
    assert.ok((await getMeetingRegister(actor, { place: A, year: "2026", q: "سرّي" })).meetings.some((x) => x.id === m.id));
    assert.ok(await openMeetingFile(actor, { fileId }));
  }
  await closeMinutes(secA, { meetingId: m.id });
  const read = await getMeeting(unitCouncil, A, m.id);
  assert.deepEqual([read.shown, read.items[0].text, read.meeting.previousRemarks], [true, "مقرّر سرّي", "ملاحظة سرّية"]);
  assert.ok(await openMeetingFile(unitCouncil, { fileId }));
  assert.ok(Object.values(read.can).every((v) => v === false), "a council's member reads, and no more");
});

// ======================================================= before the meeting

test("a meeting is called with its topics, and they become its minutes'", async () => {
  await rejectsWith(planMeeting(secA, { place: A, date: shifted(-1) }), "MEETING_PLAN_PAST");
  const when = shifted(5);
  const { id } = await planMeeting(secA, { place: A, date: when, startTime: "18:30", location: "مقرّ الفوج", topics: ["المخيم الربيعي", "اللباس"] });
  const page = await getMeeting(secA, A, id);
  assert.deepEqual([page.meeting.state, page.meeting.number, page.items.map((i) => i.text), page.can.start, page.can.write], ["PLANNED", null, ["المخيم الربيعي", "اللباس"], true, false]);
  assert.match(page.invitation!, /الساعة 18:30، في مقرّ الفوج\.[\s\S]*1\. المخيم الربيعي\n2\. اللباس/);
  // The council reads what it is called for; the invitation to copy is the secretary's.
  const council = await getMeeting(unitCouncil, A, id);
  assert.deepEqual([council.shown, council.items.length, council.invitation, council.can.edit], [true, 2, null, false]);
  const upcoming = (await getMeetingRegister(unitCouncil, { place: A })).planned.find((p) => p.id === id)!;
  assert.deepEqual([upcoming.topics, upcoming.passed, day(upcoming.date)], [2, false, when]);

  // Before it is held: topics only.
  await addMeetingItems(secA, { meetingId: id, kind: "TOPIC", items: [{ text: "الرحلة" }] });
  await rejectsWith(addMeetingItems(secA, { meetingId: id, kind: "DECISION", items: [{ text: "x" }] }), "MEETING_NOT_HELD");
  await rejectsWith(saveMeetingAttendance(secA, { meetingId: id, entries: [] }), "MEETING_NOT_HELD");
  await rejectsWith(upload(secA, id), "MEETING_NOT_HELD");
  await rejectsWith(closeMinutes(secA, { meetingId: id }), "MEETING_NOT_HELD");
  await updateMeeting(secA, { meetingId: id, date: shifted(6), startTime: "19:00" });
  await rejectsWith(updateMeeting(secA, { meetingId: id, date: shifted(-2) }), "MEETING_PLAN_PAST");
  await rejectsWith(updateMeeting(secA, { meetingId: id, first: 5 }), "INVALID_INPUT");

  await rejectsWith(startMinutes(secA, { meetingId: id, date: shifted(1) }), "MEETING_FUTURE");
  const held = await startMinutes(secA, { meetingId: id, date: shifted(0), chair: "القائد" });
  assert.ok(held.number! > 0);
  const written = await getMeeting(secA, A, id);
  assert.deepEqual([written.meeting.state, written.items.map((i) => i.text), written.invitation], ["DRAFT", ["المخيم الربيعي", "اللباس", "الرحلة"], null]);
  await rejectsWith(startMinutes(secA, { meetingId: id, date: shifted(0) }), "MEETING_STILL_OPEN");

  // One that won't be held.
  const off = await planMeeting(secA, { place: A, date: when });
  await cancelMeeting(secA, { meetingId: off.id, reason: "تأجيل" });
  await rejectsWith(startMinutes(secA, { meetingId: off.id, date: shifted(0) }), "MEETING_CANCELLED");
  assert.ok(!(await getMeetingRegister(secA, { place: A })).planned.some((p) => p.id === off.id));
  const actions = (await audits(id)).map((e) => e.action);
  assert.deepEqual(actions, ["meeting.plan", "meeting.item.add", "meeting.update", "meeting.start"]);
});

// ============================================================== the minutes

test("the minutes' heading: what is refused, and what the log says of it", async () => {
  await rejectsWith(draft(secA, A, { date: shifted(1) }), "MEETING_FUTURE");
  for (const bad of [{ date: "2026-02-30" }, { startTime: "25:00" }, { endTime: "7:5" }, { chair: "x".repeat(201) }]) await rejectsWith(draft(secA, A, bad), "INVALID_INPUT");
  const m = await draft(secA, A, { startTime: "18:00" });
  await updateMeeting(secA, { meetingId: m.id, endTime: "19:45", chair: "القائد سامر", guests: "مندوب المفوّضية", hijriOffset: 1 });
  assert.deepEqual(await updateMeeting(secA, { meetingId: m.id, endTime: "19:45" }), { changed: false });
  await rejectsWith(updateMeeting(secA, { meetingId: m.id, date: "2025-12-31" }), "MEETING_YEAR_FIXED");
  await rejectsWith(updateMeeting(secA, { meetingId: m.id, previousRemarks: "بلا تلاوة" }), "INVALID_INPUT");
  await updateMeeting(secA, { meetingId: m.id, previousRead: true, previousRemarks: "تصحيح اسم" });
  await updateMeeting(secA, { meetingId: m.id, previousRead: false });
  assert.equal((await row(m.id)).previousRemarks, "", "no remarks on minutes that were not read");
  const page = (await getMeeting(secA, A, m.id)).meeting;
  assert.deepEqual([page.hijri, page.hijriChoices.map((c) => c.offset), page.createdBy, page.updatedBy], ["14 رمضان 1447 هـ", [0, -1, 1], "me-us", "me-us"]);
  const log = await audits(m.id);
  assert.deepEqual(log.map((e) => e.action), ["meeting.record", "meeting.update", "meeting.update", "meeting.update"]);
  assert.deepEqual(JSON.parse(log[1].meta), { fields: "endTime,chair,guests,hijriOffset" });
  assert.doesNotMatch(JSON.stringify(log), /سامر|المفوّضية|تصحيح/, "the log holds nothing the minutes say");
});

test("the previous minutes: the last of the same body, by number, that were not cancelled", async () => {
  const place = `unit-${org.cubs.id}`;
  const sec = (await userWith("me-cb", { role: "unit_secretary", unitId: org.cubs.id })).actor;
  const old = await recordMinutes(sec, { place, date: "2025-11-01" });
  const first = await recordMinutes(sec, { place, date: "2026-01-10" });
  const wrong = await recordMinutes(sec, { place, date: "2026-01-11" });
  const last = await recordMinutes(sec, { place, date: "2026-01-12" });
  await cancelMeeting(sec, { meetingId: wrong.id, reason: "خطأ" });
  const previous = async (id: string) => (await getMeeting(sec, place, id)).meeting.previous;
  assert.deepEqual(await previous(last.id), { id: first.id, number: "1/2026" });
  assert.deepEqual(await previous(first.id), { id: old.id, number: "1/2025" });
  assert.equal(await previous(old.id), null);
});

test("who was there: the holders of the body's offices on that day, the council's members among them", async () => {
  const unitId = org.scoutsB.id;
  const lead = await person("قائد ب", { unitId, office: "unit_leader" });
  const sec = await person("أمين سرّ ب", { unitId, office: "unit_secretary" });
  const member = await person("عضو مجلس ب", { unitId, office: "unit_council_member" });
  const later = await person("معاون لاحق", { unitId, office: "assistant_mosaed", from: "2026-05-01" });
  const scout = await person("كشّاف بلا مهمّة", { unitId });
  const body = async (id: string) => (await getMeeting(secB, B, id)).body;

  const m = await draft(secB, B);
  assert.deepEqual((await body(m.id)).map((b) => b.name), ["قائد ب", "أمين سرّ ب", "عضو مجلس ب"], "in the order of the offices, as they were in March");
  assert.deepEqual((await body((await draft(secB, B, { date: "2026-06-01" })).id)).map((b) => b.memberId), [lead, later, sec, member], "the leader, then their assistants, then the offices");
  // Older than any office recorded: today's, rather than an empty list.
  assert.ok((await body((await draft(secB, B, { date: "2020-01-01" })).id)).some((b) => b.memberId === lead));
  assert.equal((await getMeetingForm(secB, { place: B })).defaults.chair, "قائد ب");

  const save = (entries: { memberId: string; presence: "PRESENT" | "EXCUSED" | "ABSENT" | null }[]) => saveMeetingAttendance(secB, { meetingId: m.id, entries });
  for (const stranger of [scout, later]) await rejectsWith(save([{ memberId: stranger, presence: "PRESENT" }]), "MEETING_NOT_IN_BODY");
  await rejectsWith(save([{ memberId: lead, presence: "PRESENT" }, { memberId: lead, presence: "ABSENT" }]), "INVALID_INPUT");
  await save([{ memberId: lead, presence: "PRESENT" }, { memberId: sec, presence: "PRESENT" }, { memberId: member, presence: "EXCUSED" }]);
  assert.deepEqual(await save([{ memberId: lead, presence: "PRESENT" }]), { changed: false });
  await save([{ memberId: member, presence: "ABSENT" }, { memberId: sec, presence: null }]);
  const listed = (await getMeeting(secB, B, m.id)).attendance.map((a) => [a.name, a.presence, a.office !== ""]);
  assert.deepEqual(listed, [["قائد ب", "PRESENT", true], ["عضو مجلس ب", "ABSENT", true]]);
  // Once recorded, the name stays though the office ended.
  const held = await prisma.officialAssignment.findFirstOrThrow({ where: { memberId: member } });
  await endAssignment(admin, { assignmentId: held.id, date: "2026-02-01" });
  assert.ok(!(await body(m.id)).some((b) => b.memberId === member));
  assert.ok((await getMeeting(secB, B, m.id)).attendance.some((a) => a.memberId === member));
  await save([{ memberId: member, presence: "EXCUSED" }]);
  assert.doesNotMatch(JSON.stringify(await audits(m.id)), /قائد ب|مجلس ب/);

  // A group is its own council (D120): its leader, its offices, then all its other members.
  const at = { unitId: org.scoutsA.id, groupId: gA };
  const gScout = await person("أحمد النمر", at);
  const gSec = await person("أمين سرّ النمر", { ...at, office: "group_secretary" });
  const gLead = await person("عريف النمر", { ...at, office: "group_leader" });
  const g = await draft(groupSec, G);
  const page = await getMeeting(groupSec, G, g.id);
  assert.deepEqual(page.body.map((b) => b.memberId).filter((x) => [gLead, gSec, gScout].includes(x)), [gLead, gSec, gScout]);
  assert.equal(page.body[0].memberId, gLead);
  assert.equal(page.body.find((b) => b.memberId === gScout)!.office, "");
  assert.match(page.place.title, /^طليعة /);
});

test("«مجلس الصخرة», the council of a cubs' unit: its leaders from بالو up, and whoever was named to it (D120)", async () => {
  const unitId = org.brownies.id;
  const place = `unit-${unitId}`;
  const sec = (await userWith("me-br", { role: "unit_secretary", unitId })).actor;
  for (const [name, office] of [["كا", "senior_patrol_leader"], ["أمينة السرّ", "unit_secretary"], ["أمينة الصندوق", "unit_treasurer"]]) await person(`${name} الباقة`, { unitId, office });
  const baloo = await person("بالو الباقة", { unitId, office: "assistant_moaawen" });
  const bagheera = await person("باغيرا الباقة", { unitId, office: "assistant_mosaed" });
  const akela = await person("أكيلا الباقة", { unitId, office: "unit_leader" });
  const named = await person("مدعوّة دائمة", { unitId, office: "unit_council_member" });
  await person("زهرة", { unitId });
  // A leader who also keeps an office is listed once, as a leader.
  await appoint(admin, { memberId: baloo, positionId: (await prisma.position.findUniqueOrThrow({ where: { key: "unit_quartermaster" } })).id, startDate: "2025-10-01" });
  const m = await draft(sec, place);
  const page = await getMeeting(sec, place, m.id);
  assert.deepEqual(page.body.map((b) => b.memberId), [akela, bagheera, baloo, named]);
  assert.deepEqual(page.body.map((b) => b.office), ["أكيلا", "باغيرا", "بالو", "عضو مجلس الصخرة"]);
  assert.match(page.place.title, /^مجلس الصخرة \(/);
  assert.match(page.place.members, /من بالو فما فوق/);
  assert.equal((await getMeetingForm(sec, { place })).defaults.chair, "أكيلا الباقة");
  assert.ok((await getMeetingsScreen(sec)).places[0].title.startsWith("مجلس الصخرة"));
});

test("the letters read: received by the same level, by that day, and read once", async () => {
  const letter = (actor: Actor, place: string, more = {}) =>
    createLetter(actor, { place, direction: "INCOMING", date: "2026-03-01", subject: "دعوة", party: "البلدية", ...more } as Parameters<typeof createLetter>[1]);
  const m = await draft();
  const got = await letter(secA, A);
  const after = await letter(secA, A, { date: "2026-03-05" });
  const sent = await letter(secA, A, { direction: "OUTGOING" });
  const other = await letter(secB, B);
  const gone = await letter(secA, A);
  await cancelLetter(secA, { letterId: gone.id, reason: "خطأ" });
  const options = async (id: string) => (await getMeeting(secA, A, id)).letterOptions.map((l) => l.id);
  const offered = await options(m.id);
  assert.ok(offered.includes(got.id));
  for (const id of [after.id, sent.id, other.id, gone.id]) assert.ok(!offered.includes(id));
  for (const id of [sent.id, other.id, gone.id, randomUUID()]) await rejectsWith(saveMeetingLetters(secA, { meetingId: m.id, letterIds: [got.id, id] }), "MEETING_LETTER");
  await saveMeetingLetters(secA, { meetingId: m.id, letterIds: [got.id, got.id] });
  assert.deepEqual(await saveMeetingLetters(secA, { meetingId: m.id, letterIds: [got.id] }), { changed: false });
  const next = await draft();
  assert.ok(!(await options(next.id)).includes(got.id), "already read");
  assert.ok((await options(m.id)).includes(got.id));
  await addMeetingItems(secA, { meetingId: m.id, kind: "TOPIC", items: [{ text: "x" }] });
  await closeMinutes(secA, { meetingId: m.id });
  // The council's member is told which letters were read, without a way into the register.
  const read = (await getMeeting(unitCouncil, A, m.id)).letters;
  assert.deepEqual(read.map((l) => [l.number, l.subject, l.party, l.href]), [[`${got.number}/2026 و`, "دعوة", "البلدية", null]]);
  assert.equal((await getMeeting(keeperA, A, m.id)).letters[0].href, `/admin/letters/${A}/${got.id}`);
  await saveMeetingLetters(secA, { meetingId: next.id, letterIds: [] });
});

test("the lines: each kind keeps what it has, in order, and changes while the minutes are open", async () => {
  const m = await draft();
  const full = { text: "نصّ", assignee: "سامر", dueDate: "2026-04-01", location: "المقرّ", followUp: true };
  for (const kind of ["TOPIC", "DECISION", "TASK", "ACTIVITY"] as const) await addMeetingItems(secA, { meetingId: m.id, kind, items: [full] });
  await addMeetingItems(secA, { meetingId: m.id, kind: "DECISION", items: [{ text: "أوّل", followUp: false }, { text: "ثانٍ" }] });
  await addMeetingItems(secA, { meetingId: m.id, kind: "TASK", items: [{ text: "ثالث", followUp: false }] });
  assert.deepEqual(
    (await lines(m.id)).map((i) => [i.kind, i.text, i.assignee, day(i.dueDate), i.location, i.followUp]),
    [
      ["TOPIC", "نصّ", "", null, "", false],
      ["DECISION", "نصّ", "سامر", "2026-04-01", "", true],
      ["TASK", "نصّ", "سامر", "2026-04-01", "", true],
      ["ACTIVITY", "نصّ", "", "2026-04-01", "المقرّ", false],
      ["DECISION", "أوّل", "", null, "", false],
      ["DECISION", "ثانٍ", "", null, "", true],
      ["TASK", "ثالث", "", null, "", true],
    ],
  );
  const [topic, decision] = await lines(m.id);
  await updateMeetingItem(secA, { itemId: decision.id, text: "نصّ", assignee: "كريم", dueDate: "", followUp: true });
  assert.deepEqual([(await lines(m.id))[1].assignee, (await lines(m.id))[1].dueDate], ["كريم", null]);
  await removeMeetingItem(secA, { itemId: topic.id });
  assert.equal((await lines(m.id)).length, 6);
  for (const actor of [secB, groupSec]) await rejectsWith(removeMeetingItem(actor, { itemId: decision.id }), "MEETING_NOT_FOUND");
  await rejectsWith(removeMeetingItem(leaderA, { itemId: decision.id }), "FORBIDDEN");
  await rejectsWith(removeMeetingItem(secA, { itemId: topic.id }), "MEETING_ITEM_NOT_FOUND");
  await rejectsWith(addMeetingItems(secA, { meetingId: m.id, kind: "TOPIC", items: [{ text: "  " }] }), "INVALID_INPUT");
  await rejectsWith(addMeetingItems(secA, { meetingId: m.id, kind: "TOPIC", items: Array(51).fill({ text: "x" }) }), "INVALID_INPUT");
  const log = (await audits(m.id)).filter((e) => e.action.startsWith("meeting.item"));
  assert.doesNotMatch(JSON.stringify(log), /نصّ|سامر|كريم/);

  await closeMinutes(secA, { meetingId: m.id });
  await rejectsWith(updateMeetingItem(secA, { itemId: decision.id, text: "غيره" }), "MEETING_CLOSED");
  await rejectsWith(removeMeetingItem(secA, { itemId: decision.id }), "MEETING_CLOSED");
  await rejectsWith(addMeetingItems(secA, { meetingId: m.id, kind: "TOPIC", items: [{ text: "x" }] }), "MEETING_CLOSED");
});

// ======================================================== the two signatures

test("minutes are closed with something in them: a file alone is enough, or a line", async () => {
  const m = await draft();
  await rejectsWith(closeMinutes(secA, { meetingId: m.id }), "MEETING_EMPTY");
  const { fileId } = await upload(secA, m.id);
  await withdrawMeetingFile(secA, { fileId, reason: "غير واضح" });
  await rejectsWith(closeMinutes(secA, { meetingId: m.id }), "MEETING_EMPTY");
  await upload(secA, m.id);
  await closeMinutes(secA, { meetingId: m.id });
  await approved(leaderA, m.id);
  assert.deepEqual(JSON.parse((await audits(m.id)).find((e) => e.action === "meeting.close")!.meta), { number: `${m.number}/2026`, items: 0, files: 1 });
});

test("closed minutes go back: the secretary's own doing, or the leader's, who says why", async () => {
  const before = (await countMeetings(leaderA))!;
  const m = await closed();
  assert.equal((await countMeetings(leaderA))!.toApprove, before.toApprove + 1);
  assert.equal((await countMeetings(secA))!.toApprove, 0);
  assert.equal(await countMeetings(keeperA), null, "a reader is asked for nothing");
  await rejectsWith(reopenMinutes(leaderA, { meetingId: m.id }), "NOTE_REQUIRED");
  await reopenMinutes(leaderA, { meetingId: m.id, note: "ينقص اسم الحاضرين" });
  const back = (await getMeeting(secA, A, m.id)).meeting;
  assert.deepEqual([back.state, back.returned?.by, back.returned?.note, back.closedAt], ["DRAFT", "me-ul", "ينقص اسم الحاضرين", null]);
  assert.equal((await getMeeting(keeperA, A, m.id)).meeting.returned, null, "between the two of them");
  assert.equal((await countMeetings(secA))!.returned, 1);
  assert.equal((await countMeetings(leaderA))!.toApprove, before.toApprove);

  await closeMinutes(secA, { meetingId: m.id });
  assert.deepEqual([(await countMeetings(secA))!.returned, (await row(m.id)).returnNote], [0, ""]);
  // The leader was reading what the secretary then reopened and changed.
  const seen = await closedAt(m.id);
  await reopenMinutes(secA, { meetingId: m.id });
  assert.equal((await row(m.id)).returnedAt, null);
  await addMeetingItems(secA, { meetingId: m.id, kind: "DECISION", items: [{ text: "أُضيف بعد الإقفال" }] });
  await rejectsWith(approveMinutes(leaderA, { meetingId: m.id, closedAt: seen }), "MEETING_STILL_OPEN");
  await closeMinutes(secA, { meetingId: m.id });
  await rejectsWith(approveMinutes(leaderA, { meetingId: m.id, closedAt: seen }), "MEETING_CHANGED");
  await approved(leaderA, m.id);
  const log = await audits(m.id);
  assert.deepEqual(log.slice(3).map((e) => e.action), ["meeting.close", "meeting.return", "meeting.close", "meeting.reopen", "meeting.item.add", "meeting.close", "meeting.approve"]);
  assert.doesNotMatch(JSON.stringify(log), /الحاضرين/);
});

test("approved minutes are frozen; a cancelled one stays with its number and the reason", async () => {
  const m = await closed();
  await rejectsWith(cancelMeeting(secA, { meetingId: m.id, reason: "x" }), "MEETING_CLOSED");
  await approved(leaderA, m.id);
  const [line] = await lines(m.id);
  for (const change of [
    () => updateMeeting(secA, { meetingId: m.id, location: "x" }),
    () => saveMeetingAttendance(secA, { meetingId: m.id, entries: [] }),
    () => saveMeetingLetters(secA, { meetingId: m.id, letterIds: [] }),
    () => addMeetingItems(secA, { meetingId: m.id, kind: "TOPIC", items: [{ text: "x" }] }),
    () => updateMeetingItem(secA, { itemId: line.id, text: "x" }),
    () => removeMeetingItem(secA, { itemId: line.id }),
    () => reopenMinutes(secA, { meetingId: m.id }),
    () => reopenMinutes(leaderA, { meetingId: m.id, note: "x" }),
    () => cancelMeeting(secA, { meetingId: m.id, reason: "x" }),
    () => closeMinutes(secA, { meetingId: m.id }),
  ]) {
    await rejectsWith(change(), "MEETING_APPROVED");
  }

  const wrong = await draft();
  await addMeetingItems(secA, { meetingId: wrong.id, kind: "TASK", items: [{ text: "x" }] });
  await cancelMeeting(secA, { meetingId: wrong.id, reason: "سُجّل مرّتين" });
  const page = await getMeeting(secA, A, wrong.id);
  assert.deepEqual([page.meeting.number, page.meeting.cancelReason, page.meeting.cancelledBy], [`${wrong.number}/2026`, "سُجّل مرّتين", "me-us"]);
  assert.ok(Object.entries(page.can).every(([k, v]) => v === (k === "openWithdrawn")));
  for (const change of [() => closeMinutes(secA, { meetingId: wrong.id }), () => upload(secA, wrong.id), () => updateMeeting(secA, { meetingId: wrong.id, location: "x" })]) {
    await rejectsWith(change(), "MEETING_CANCELLED");
  }
  assert.ok((await getMeetingRegister(keeperA, { place: A, year: "2026" })).meetings.find((x) => x.id === wrong.id)?.cancelledAt);
});

// =============================================================== follow-up

test("tasks and decisions are followed up once the minutes are closed, till they are done", async () => {
  const m = await draft();
  const add = (kind: "DECISION" | "TASK", line: object) => addMeetingItems(secA, { meetingId: m.id, kind, items: [{ text: "x", ...line }] });
  await add("TASK", { text: "متأخّر", dueDate: shifted(-1) });
  await add("TASK", { text: "اليوم", dueDate: shifted(0) });
  await add("DECISION", { text: "يُتابَع" });
  await add("DECISION", { text: "لا يُتابَع", followUp: false });
  const [late, , followed, plain] = await lines(m.id);
  const list = async (actor = secA, done = false) => (await getFollowUp(actor, { place: A, done })).items.filter((i) => i.meeting.id === m.id).map((i) => [i.text, i.state]);
  const count = async () => (await countMeetings(leaderA))!.late;
  const start = await count();
  assert.deepEqual(await list(), [], "not before they are closed");
  await rejectsWith(markItemDone(secA, { itemId: late.id, doneOn: shifted(0) }), "MEETING_STILL_OPEN");
  await closeMinutes(secA, { meetingId: m.id });
  assert.deepEqual(await list(unitCouncil), [["متأخّر", "LATE"], ["اليوم", "OPEN"], ["يُتابَع", "OPEN"]]);
  assert.equal(await count(), start + 1);

  await rejectsWith(markItemDone(leaderA, { itemId: late.id, doneOn: shifted(0) }), "FORBIDDEN");
  await rejectsWith(markItemDone(secB, { itemId: late.id, doneOn: shifted(0) }), "MEETING_NOT_FOUND");
  for (const bad of ["2026-03-01", shifted(1)]) await rejectsWith(markItemDone(secA, { itemId: late.id, doneOn: bad }), "MEETING_DONE_DATE");
  await rejectsWith(markItemDone(secA, { itemId: plain.id, doneOn: shifted(0) }), "INVALID_INPUT");
  await markItemDone(secA, { itemId: late.id, doneOn: shifted(0), doneNote: "حُجزت" });
  await approved(leaderA, m.id);
  await markItemDone(secA, { itemId: followed.id, doneOn: DATE });
  assert.equal(await count(), start);
  assert.deepEqual(await list(), [["اليوم", "OPEN"]]);
  assert.deepEqual((await list(secA, true)).sort(), [["متأخّر", "DONE"], ["يُتابَع", "DONE"]].sort());
  const shown = (await getMeeting(keeperA, A, m.id)).items.find((i) => i.id === late.id)!;
  assert.deepEqual([shown.state, shown.doneNote, shown.doneBy, day(shown.doneOn)], ["DONE", "حُجزت", "me-us", shifted(0)]);
  await undoItemDone(secA, { itemId: late.id });
  assert.deepEqual(await undoItemDone(secA, { itemId: late.id }), { changed: false });
  assert.equal(await count(), start + 1);
  assert.doesNotMatch(JSON.stringify(await audits(m.id)), /حُجزت|متأخّر/);
});

test("what was followed up stays when the minutes are reopened", async () => {
  const m = await closed();
  const [decision] = await lines(m.id);
  await markItemDone(secA, { itemId: decision.id, doneOn: shifted(0) });
  await reopenMinutes(secA, { meetingId: m.id });
  await rejectsWith(removeMeetingItem(secA, { itemId: decision.id }), "MEETING_ITEM_FOLLOWED");
  await rejectsWith(updateMeetingItem(secA, { itemId: decision.id, text: decision.text, followUp: false }), "MEETING_ITEM_FOLLOWED");
  await updateMeetingItem(secA, { itemId: decision.id, text: "إقامة المخيم في الأرز" });
  assert.ok(!(await getFollowUp(secA, { place: A, done: true })).items.some((i) => i.id === decision.id), "not listed while it is rewritten");
});

test("a planned activity is created once, at the meeting's own level", async () => {
  const typeId = (await prisma.scoutingActivityType.findFirstOrThrow({ where: { isActive: true }, orderBy: { order: "asc" } })).id;
  const m = await draft(groupSec, G);
  await addMeetingItems(groupSec, { meetingId: m.id, kind: "ACTIVITY", items: [{ text: "رحلة إلى إهدن", location: "إهدن", dueDate: "2026-05-01" }] });
  await addMeetingItems(groupSec, { meetingId: m.id, kind: "TASK", items: [{ text: "x" }] });
  const [trip, task] = await lines(m.id);
  const create = (actor = groupSec, itemId = trip.id) => createItemActivity(actor, { itemId, typeId, title: "رحلة إلى إهدن", startDate: "2026-05-01", location: "إهدن" });
  await rejectsWith(create(), "MEETING_STILL_OPEN");
  await closeMinutes(groupSec, { meetingId: m.id });
  const page = await getMeeting(groupSec, G, m.id);
  assert.ok(page.can.createActivity && page.activityTypes.some((t) => t.id === typeId));
  assert.equal((await getMeeting(groupLeader, G, m.id)).can.createActivity, false);
  await rejectsWith(create(groupLeader), "FORBIDDEN");
  await rejectsWith(create(secA), "FORBIDDEN");
  await rejectsWith(create(secB), "MEETING_NOT_FOUND");
  await rejectsWith(create(groupSec, task.id), "INVALID_INPUT");
  const results = await Promise.allSettled([create(), create()]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  for (const r of results) if (r.status === "rejected") assert.equal(r.reason.code, "MEETING_ACTIVITY_CREATED");
  const made = await prisma.scoutingActivity.findMany({ where: { groupId: gA, title: "رحلة إلى إهدن" } });
  assert.deepEqual(made.map((a) => [a.level, a.unitId, day(a.startDate)]), [["GROUP", org.scoutsA.id, "2026-05-01"]], "and no second one left behind");
  const after = await getMeeting(groupLeader, G, m.id);
  assert.deepEqual([after.items[0].activity?.id, after.can.createActivity], [made[0].id, false]);
  await reopenMinutes(groupSec, { meetingId: m.id });
  await rejectsWith(removeMeetingItem(groupSec, { itemId: trip.id }), "MEETING_ITEM_FOLLOWED");
});

// =================================================================== files

test("the minutes as a file: private, checked, opened by whoever reads them, every opening logged", async () => {
  const m = await draft();
  const bytes = pdf();
  const up = await upload(secA, m.id, bytes, { fileName: "../محضر سرّي.pdf" });
  const file = await prisma.registerFile.findUniqueOrThrow({ where: { id: up.fileId } });
  assert.match(file.storageKey, new RegExp(`^meetings/${m.id}/[0-9a-f-]{36}\\.pdf$`));
  assert.deepEqual([file.letterId, file.sha256], [null, createHash("sha256").update(bytes).digest("hex")]);
  assert.ok(store.objects.has(file.storageKey) && !store.objects.has(up.incomingKey));

  await rejectsWith(upload(secA, m.id, bytes), "REGISTER_FILE_DUPLICATE");
  await rejectsWith(startMeetingFile(secA, { meetingId: m.id, fileName: "a.docx", mimeType: "application/msword", sizeBytes: 10 }), "FILE_TYPE_NOT_ALLOWED");
  await rejectsWith(startMeetingFile(secA, { meetingId: m.id, fileName: "a.pdf", mimeType: "application/pdf", sizeBytes: 11 * 1024 * 1024 }), "FILE_TOO_LARGE");
  await rejectsWith(upload(secA, m.id, pdf(), { mimeType: "image/png" }), "FILE_CONTENT_MISMATCH");
  await rejectsWith(upload(secA, m.id, pdf(), { arrive: null }), "UPLOAD_MISSING");
  await rejectsWith(finishMeetingFile(secA, { meetingId: m.id, uploadId: up.uploadId }), "UPLOAD_USED");
  // An upload is for the meeting it was asked for, by whoever asked.
  const other = await draft();
  const open = await startMeetingFile(secA, { meetingId: m.id, fileName: "a.pdf", mimeType: "application/pdf", sizeBytes: 20 });
  await rejectsWith(finishMeetingFile(secA, { meetingId: other.id, uploadId: open.uploadId }), "UPLOAD_NOT_FOUND");
  const colleague = (await userWith("me-u2", { role: "unit_secretary", unitId: org.scoutsA.id })).actor;
  await rejectsWith(finishMeetingFile(colleague, { meetingId: m.id, uploadId: open.uploadId }), "UPLOAD_NOT_FOUND");
  // A letter's upload is no meeting's, nor is its file opened as one.
  const letter = await createLetter(secA, { place: A, direction: "INCOMING", date: DATE, subject: "x", party: "y" });
  const letterUpload = await startLetterFile(secA, { letterId: letter.id, fileName: "a.pdf", mimeType: "application/pdf", sizeBytes: 20 });
  await rejectsWith(finishMeetingFile(secA, { meetingId: m.id, uploadId: letterUpload.uploadId }), "UPLOAD_NOT_FOUND");
  await rejectsWith(openLetterFile(secA, { fileId: file.id }), "REGISTER_FILE_NOT_FOUND");

  await closeMinutes(secA, { meetingId: m.id });
  await rejectsWith(upload(secA, m.id), "MEETING_CLOSED");
  await rejectsWith(withdrawMeetingFile(secA, { fileId: file.id, reason: "x" }), "MEETING_CLOSED");
  for (const actor of [secA, leaderA, keeperA, unitCouncil, troopLeader, troopSec]) assert.match(await openMeetingFile(actor, { fileId: file.id }), /inline=false/);
  for (const actor of [secB, troopTreasurer, troopCouncil, groupSec]) await rejectsWith(openMeetingFile(actor, { fileId: file.id, inline: true }), "REGISTER_FILE_NOT_FOUND");
  const log = (await audits(m.id)).filter((e) => e.action.startsWith("meeting.file."));
  assert.deepEqual(log.map((e) => e.action), ["meeting.file.upload", ...Array(6).fill("meeting.file.open")]);
  assert.doesNotMatch(JSON.stringify(log), /سرّي|\.pdf/);
});

test("after the approval the signed copy is added, and what was approved stays", async () => {
  const m = await draft();
  const first = await upload(secA, m.id);
  await closeMinutes(secA, { meetingId: m.id });
  await approved(leaderA, m.id);
  await rejectsWith(withdrawMeetingFile(secA, { fileId: first.fileId, reason: "x" }), "MEETING_APPROVED");
  const signed = await upload(secA, m.id);
  const files = async (actor: Actor) => (await getMeeting(actor, A, m.id)).files.map((f) => [f.id, f.afterApproval, !!f.withdrawnAt]);
  assert.deepEqual(await files(unitCouncil), [[first.fileId, false, false], [signed.fileId, true, false]]);
  await rejectsWith(withdrawMeetingFile(leaderA, { fileId: signed.fileId, reason: "x" }), "FORBIDDEN");
  await rejectsWith(withdrawMeetingFile(secB, { fileId: signed.fileId, reason: "x" }), "REGISTER_FILE_NOT_FOUND");
  await withdrawMeetingFile(secA, { fileId: signed.fileId, reason: "نسخة ناقصة" });
  await rejectsWith(openMeetingFile(unitCouncil, { fileId: signed.fileId }), "REGISTER_FILE_NOT_FOUND");
  assert.ok(await openMeetingFile(secA, { fileId: signed.fileId }));
  await rejectsWith(withdrawMeetingFile(secA, { fileId: signed.fileId, reason: "x" }), "REGISTER_FILE_NOT_FOUND");
});

test("at most ten files in one meeting's minutes", async () => {
  const m = await draft();
  for (let i = 0; i < 10; i++) await upload(secA, m.id);
  await rejectsWith(upload(secA, m.id), "REGISTER_FILES_FULL");
});

// ================================================================ the lists

test("a body's page: the year's minutes, what is planned, and a search; a patrol's is kept once archived", async () => {
  const g = await createGroup(admin, { unitId: org.scoutsB.id, name: "الغزال" });
  const place = `group-${g.id}`;
  const sec = (await userWith("me-gx", { role: "group_secretary", groupId: g.id })).actor;
  await recordMinutes(sec, { place, date: "2025-05-01" });
  const a = await recordMinutes(sec, { place, date: "2026-01-05", location: "الملعب" });
  const b = await recordMinutes(sec, { place, date: "2026-02-05" });
  await addMeetingItems(sec, { meetingId: b.id, kind: "DECISION", items: [{ text: "شراء خيمة" }] });
  await closeMinutes(sec, { meetingId: b.id });
  await planMeeting(sec, { place, date: shifted(2) });
  const find = async (o: object) => (await getMeetingRegister(sec, { place, year: "2026", ...o })).meetings.map((m) => m.id);
  assert.deepEqual(await find({}), [b.id, a.id], "the latest first");
  assert.equal((await find({ year: "2025" })).length, 1);
  assert.deepEqual(await find({ q: "خيمة" }), [b.id]);
  assert.deepEqual(await find({ q: "الملعب" }), [a.id]);
  assert.deepEqual(await find({ q: "1" }), [a.id]);
  assert.deepEqual(await find({ q: "2/2026" }), [b.id]);
  assert.deepEqual(await find({ q: "100%" }), []);
  const page = await getMeetingRegister(sec, { place, year: "1999" });
  assert.deepEqual([page.year, page.alone, page.keeps, page.planned.length, page.toDo], [today.getUTCFullYear(), true, true, 1, 1]);
  const overview = (await getMeetingsScreen(sec)).places[0];
  assert.deepEqual([overview.toApprove, overview.toDo, overview.late, day(overview.next)], [1, 1, 0, shifted(2)]);

  await archiveGroup(admin, { groupId: g.id });
  await rejectsWith(recordMinutes(sec, { place, date: DATE }), "MEETING_BODY_CLOSED");
  assert.equal((await getMeetingRegister(troopSec, { place })).place.open, false);
  assert.ok((await getMeetingsScreen(troopSec)).places.some((p) => p.key === place), "its minutes are still found");
});

// ============================================================ the database

const insert = (table: string, columns: Record<string, string>) =>
  `INSERT INTO "${table}" (${Object.keys(columns).map((k) => `"${k}"`).join(", ")}) VALUES (${Object.values(columns).join(", ")})`;
const insertMeeting = (columns: Record<string, string>) =>
  insert("Meeting", {
    id: `'${randomUUID()}'`,
    level: `'UNIT'`,
    unitId: `'${org.scoutsA.id}'`,
    state: `'DRAFT'`,
    date: `'2026-03-02'`,
    year: "2026",
    createdById: `'sql'`,
    updatedAt: "now()",
    ...columns,
  });
const insertItem = (meetingId: string, columns: Record<string, string> = {}) => insert("MeetingItem", { id: `'${randomUUID()}'`, meetingId: `'${meetingId}'`, kind: `'TOPIC'`, text: `'x'`, ...columns });

test("the database holds to the meetings' rules, whatever the code does", async () => {
  for (const [columns, pattern] of [
    [{ level: `'TROOP'` }, /Meeting_place_shape/],
    [{ level: `'GROUP'` }, /Meeting_place_shape/],
    [{ unitId: `'${org.troop.id}'` }, /Meeting_unitId_unitKind_fkey/],
    [{ level: `'GROUP'`, unitId: `'${org.scoutsB.id}'`, groupId: `'${gA}'` }, /Meeting_groupId_unitId_fkey/],
    [{ state: `'CLOSED'` }, /RF_MEETING_STARTS_OPEN/],
    [{ state: `'APPROVED'` }, /RF_MEETING_STARTS_OPEN/],
    [{ date: `(now() AT TIME ZONE 'Asia/Beirut')::date + 1` }, /RF_MEETING_FUTURE/],
    [{ hijriOffset: "2" }, /Meeting_hijri/],
    [{ startTime: `'24:00'` }, /Meeting_times/],
    [{ previousRemarks: `'x'` }, /Meeting_previous/],
    [{ guests: `repeat('x', 1001)` }, /Meeting_lengths/],
    [{ closedAt: "now()", closedById: `'x'` }, /Meeting_closed/],
    [{ approvedAt: "now()", approvedById: `'x'` }, /Meeting_approved/],
  ] as [Record<string, string>, RegExp][]) {
    await sqlRejects(insertMeeting(columns), pattern);
  }
  const m = await draft();
  const set = (change: string, pattern: RegExp, id = m.id) => sqlRejects(`UPDATE "Meeting" SET ${change} WHERE id = $1`, pattern, id);
  await sqlRejects(`DELETE FROM "Meeting" WHERE id = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, m.id);
  for (const change of [`"unitId" = '${org.scoutsB.id}'`, `"createdById" = 'x'`, `"createdAt" = now()`]) await set(change, /RF_HISTORY_IDENTITY_IMMUTABLE/);
  await set(`"state" = 'APPROVED', "approvedAt" = now(), "approvedById" = 'x'`, /RF_MEETING_STEP/);
  await set(`"state" = 'PLANNED'`, /RF_MEETING_STEP/);
  await set(`"state" = 'CLOSED', "closedById" = 'x'`, /RF_MEETING_EMPTY/);
  await set(`"number" = 999`, /RF_MEETING_NUMBER_FIXED/);
  await set(`"date" = '2025-03-02'`, /RF_MEETING_YEAR_FIXED/);
  await set(`"closedAt" = now()`, /RF_MEETING_STEP/);
  await set(`"returnedAt" = now(), "returnedById" = 'x', "returnNote" = 'x'`, /RF_MEETING_STEP/);
  // A number named where the body has minutes is not taken.
  const id = randomUUID();
  await prisma.$executeRawUnsafe(insertMeeting({ id: `'${id}'`, number: "5000" }));
  assert.equal((await row(id)).number, m.number! + 1);

  // Lines, attendance and letters.
  for (const [columns, pattern] of [
    [{ kind: `'TOPIC'`, assignee: `'x'` }, /MeetingItem_shape/],
    [{ kind: `'TASK'` }, /MeetingItem_shape/],
    [{ kind: `'DECISION'`, location: `'x'` }, /MeetingItem_shape/],
    [{ kind: `'ACTIVITY'`, "followUp": "true" }, /MeetingItem_shape/],
    [{ text: `' '` }, /MeetingItem_text/],
    [{ kind: `'TASK'`, "followUp": "true", "doneOn": `'2026-03-03'`, "doneAt": "now()", "doneById": `'x'` }, /RF_MEETING_STILL_OPEN/],
  ] as [Record<string, string>, RegExp][]) {
    await sqlRejects(insertItem(m.id, columns), pattern);
  }
  await addMeetingItems(secA, { meetingId: m.id, kind: "DECISION", items: [{ text: "أ" }] });
  const [item] = await lines(m.id);
  await sqlRejects(`UPDATE "MeetingItem" SET "order" = 9 WHERE id = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, item.id);
  await sqlRejects(`UPDATE "MeetingItem" SET "doneOn" = '2026-03-03', "doneAt" = now(), "doneById" = 'x' WHERE id = $1`, /RF_MEETING_STILL_OPEN/, item.id);
  const letter = await createLetter(secB, { place: B, direction: "INCOMING", date: DATE, subject: "x", party: "y" });
  await sqlRejects(insert("MeetingLetter", { meetingId: `'${m.id}'`, letterId: `'${letter.id}'` }), /RF_MEETING_LETTER/);

  await closeMinutes(secA, { meetingId: m.id });
  const member = await person("عضو للقاعدة", { unitId: org.scoutsA.id });
  const attendance = insert("MeetingAttendance", { id: `'${randomUUID()}'`, meetingId: `'${m.id}'`, memberId: `'${member}'`, name: `'x'`, presence: `'PRESENT'` });
  for (const [state, pattern] of [["closed", /RF_MEETING_CLOSED/], ["approved", /RF_MEETING_APPROVED/]] as const) {
    if (state === "approved") await approved(leaderA, m.id);
    await sqlRejects(insertItem(m.id), pattern);
    await sqlRejects(attendance, pattern);
    await sqlRejects(`UPDATE "MeetingItem" SET "text" = 'x' WHERE id = $1`, pattern, item.id);
    await sqlRejects(`DELETE FROM "MeetingItem" WHERE id = $1`, pattern, item.id);
    await set(`"chair" = 'x'`, pattern);
  }
  await set(`"state" = 'CLOSED', "approvedAt" = NULL, "approvedById" = NULL`, /RF_MEETING_APPROVED/);
  for (const bad of ["2026-03-01", shifted(1)]) await sqlRejects(`UPDATE "MeetingItem" SET "doneOn" = '${bad}', "doneAt" = now(), "doneById" = 'x' WHERE id = $1`, /RF_MEETING_DONE_DATE/, item.id);

  // A planned meeting has no number, whatever was asked; and no other unit's activity is linked.
  const planned = randomUUID();
  await prisma.$executeRawUnsafe(insertMeeting({ id: `'${planned}'`, state: `'PLANNED'`, number: "3" }));
  assert.equal((await row(planned)).number, null);
  await sqlRejects(insertItem(planned, { kind: `'DECISION'` }), /RF_MEETING_NOT_HELD/);
  const trip = await draft();
  await addMeetingItems(secA, { meetingId: trip.id, kind: "ACTIVITY", items: [{ text: "رحلة" }] });
  await closeMinutes(secA, { meetingId: trip.id });
  const type = await prisma.scoutingActivityType.findFirstOrThrow({ where: { isActive: true } });
  const elsewhere = await prisma.scoutingActivity.create({ data: { level: "UNIT", unitId: org.scoutsB.id, typeId: type.id, title: "x", startDate: today, endDate: today, createdById: "sql" } as never });
  await sqlRejects(`UPDATE "MeetingItem" SET "activityId" = $2 WHERE id = $1`, /RF_MEETING_ACTIVITY_ELSEWHERE/, (await lines(trip.id))[0].id, elsewhere.id);
});

test("a register's file belongs to one letter or one meeting, under its own address", async () => {
  const m = await draft();
  const letter = await createLetter(secA, { place: A, direction: "INCOMING", date: DATE, subject: "x", party: "y" });
  const file = (columns: Record<string, string>) => {
    const id = randomUUID();
    return insert("RegisterFile", {
      id: `'${id}'`,
      storageKey: `'meetings/${id}.pdf'`,
      originalName: `'a.pdf'`,
      mimeType: `'application/pdf'`,
      sizeBytes: "5",
      sha256: `'${createHash("sha256").update(id).digest("hex")}'`,
      uploadedById: `'sql'`,
      ...columns,
    });
  };
  await sqlRejects(file({}), /RegisterFile_owner/);
  await sqlRejects(file({ meetingId: `'${m.id}'`, letterId: `'${letter.id}'` }), /RegisterFile_(owner|file)/);
  await sqlRejects(file({ letterId: `'${letter.id}'` }), /RegisterFile_file/);
  await sqlRejects(file({ meetingId: `'${m.id}'`, storageKey: `'letters/x.pdf'` }), /RegisterFile_file/);
  const { fileId, uploadId } = await upload(secA, m.id);
  await sqlRejects(`UPDATE "RegisterFile" SET "meetingId" = NULL, "letterId" = $2 WHERE id = $1`, /RF_REGISTER_FILE_FIXED/, fileId, letter.id);
  await sqlRejects(`UPDATE "RegisterUpload" SET "meetingId" = NULL, "letterId" = $2 WHERE id = $1`, /RF_UPLOAD_FIXED/, uploadId, letter.id);
  await sqlRejects(`DELETE FROM "RegisterFile" WHERE id = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, fileId);
  await closeMinutes(secA, { meetingId: m.id });
  await sqlRejects(file({ meetingId: `'${m.id}'` }), /RF_MEETING_CLOSED/);
  await approved(leaderA, m.id);
  await sqlRejects(`UPDATE "RegisterFile" SET "withdrawnAt" = now(), "withdrawnById" = 'x', "withdrawReason" = 'x' WHERE id = $1`, /RF_MEETING_APPROVED/, fileId);
});

test("the tables are closed to Supabase's API, and the functions name their schema", async () => {
  const rls = await prisma.$queryRaw<{ relrowsecurity: boolean }[]>`
    SELECT relrowsecurity FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname IN ('Meeting', 'MeetingAttendance', 'MeetingLetter', 'MeetingItem')`;
  assert.deepEqual(rls.map((t) => t.relrowsecurity), [true, true, true, true]);
  const functions = await prisma.$queryRaw<{ proname: string; proconfig: string[] | null }[]>`
    SELECT proname, proconfig FROM pg_proc WHERE pronamespace = 'public'::regnamespace
      AND proname IN ('rf_meeting_guard', 'rf_meeting_part_guard', 'rf_meeting_item_guard', 'rf_register_file_guard', 'rf_register_upload_guard')`;
  assert.equal(functions.length, 5);
  for (const f of functions) assert.ok(f.proconfig?.some((c) => c.startsWith("search_path=")), f.proname);
});
