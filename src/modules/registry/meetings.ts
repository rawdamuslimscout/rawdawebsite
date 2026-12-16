import type { MeetingState, PositionCategory } from "@prisma/client";
import { z } from "zod";
import type { Grants } from "@/modules/access";
import { beirutToday } from "@/lib/beirut-day";
import { actorGrants, type Actor } from "./access";
import { createActivityIn } from "./activities";
import { auditTx, changedFields, dateSchema, idSchema, inTransaction, isoDay, parseInput, requiredTextSchema, textSchema, type Tx } from "./common";
import { fail } from "./errors";
import { isRockCouncil, MAX_ITEMS, MAX_ITEMS_AT_ONCE, MEETING_ITEM_KINDS, MEETING_PRESENCES, minutesNumber } from "./meeting-rules";
import { holdsHere, holdsHereOrAbove, loadRegisterPlace, placeColumns, placeMeta, type PlaceIds, type RegisterPlace } from "./register-places";
import { MAX_FIRST_NUMBER } from "./register-rules";
import { loadUnit, positionTitle } from "./structure";

/**
 * The councils' meetings and their minutes, محاضر الجلسات (increment 12b2;
 * 12-offices.md §6, D115 questions 10 and 12, D119): the troop's council,
 * each unit's, and the groups' meetings.
 *
 * A meeting is planned (with its topics and the invitation's text), or its
 * minutes are recorded straight away. Once it was held it takes its number
 * from the database, and the secretary writes the minutes, uploads them as a
 * file, or both. The secretary closes them; the level's leader approves them
 * or sends them back. Approved, they are frozen: a correction goes into the
 * next minutes. Only the follow-up goes on: the tasks and decisions done, and
 * the activities created from them.
 *
 * Who: `meetings.read` reads the minutes of exactly its level, and
 * `meetings.oversee` those of every level below too. `meetings.manage` is the
 * secretary's work and `meetings.approve` the leader's, each in exactly its
 * own level. What is still being written is the secretary's and the leader's:
 * the other readers see only that a meeting was held.
 */

/** Whether the reader writes this body's minutes (its secretary). */
export const keepsMeetings = (grants: Grants, place: PlaceIds) => holdsHere(grants, "meetings.manage", place);

/** Whether the reader approves this body's minutes (its leader). */
export const approvesMeetings = (grants: Grants, place: PlaceIds) => holdsHere(grants, "meetings.approve", place);

/** Whether the reader reads this body's minutes. */
export const readsMeetings = (grants: Grants, place: PlaceIds) =>
  keepsMeetings(grants, place) || approvesMeetings(grants, place) || holdsHere(grants, "meetings.read", place) || holdsHereOrAbove(grants, "meetings.oversee", place);

/** Whether what these minutes say is the reader's to see: while they are written, the secretary's and the leader's only. */
export const seesContent = (grants: Grants, meeting: PlaceIds & { state: MeetingState; cancelledAt: Date | null }) =>
  keepsMeetings(grants, meeting) || approvesMeetings(grants, meeting) || (meeting.state !== "DRAFT" && readsMeetings(grants, meeting));

// =============================================================== the members

const LEADER = { TROOP: "troop_leader", UNIT: "unit_leader", GROUP: "group_leader" } as const;

/** بالو, in a cubs' unit: the first of those who sit in «مجلس الصخرة». */
const ROCK_COUNCIL_FROM = "assistant_moaawen";

/**
 * Who sits in a body on a day: the holders of the troop's or the unit's own
 * positions, council members included; in «مجلس الصخرة», the council of a
 * cubs' unit, its leaders from بالو up, and whoever was named to it; of a
 * group, all its members (D120). The leader first, then those under them down
 * the ranks, then the other offices (the positions are kept from the lowest
 * rank up to the leader), then the rest of a group.
 */
export async function bodyMembers(db: Tx, place: PlaceIds, day: Date): Promise<{ memberId: string; name: string; office: string }[]> {
  const then = { startDate: { lte: day }, OR: [{ endDate: null }, { endDate: { gt: day } }] };
  const unit = place.unitId ? await loadUnit(db, place.unitId) : null;
  const rock = isRockCouncil({ level: place.level, stage: unit?.stage?.key ?? null });
  const [leader, from, held, group] = await Promise.all([
    db.position.findUnique({ where: { key: LEADER[place.level] }, select: { order: true } }),
    rock ? db.position.findUnique({ where: { key: ROCK_COUNCIL_FROM }, select: { order: true } }) : null,
    db.officialAssignment.findMany({
      where: {
        ...then,
        level: place.level,
        ...(place.level === "UNIT" ? { unitMembership: { unitId: place.unitId! } } : {}),
        ...(place.level === "GROUP" ? { groupMembership: { groupId: place.groupId! } } : {}),
      },
      orderBy: [{ startDate: "asc" }, { id: "asc" }],
      select: {
        memberId: true,
        member: { select: { fullName: true } },
        position: { select: { key: true, category: true, order: true, titleAr: true, titles: { select: { stageId: true, titleAr: true } } } },
      },
    }),
    place.groupId
      ? db.groupMembership.findMany({
          where: { ...then, groupId: place.groupId },
          orderBy: { unitMembership: { member: { fullName: "asc" } } },
          select: { unitMembership: { select: { memberId: true, member: { select: { fullName: true } } } } },
        })
      : [],
  ]);
  const out = new Map<string, { memberId: string; name: string; office: string }>();
  const top = leader?.order ?? 0;
  const rank = (order: number) => (order <= top ? top - order : order);
  const sits = (p: { key: string | null; category: PositionCategory; order: number }) =>
    !rock || p.key === "unit_council_member" || (p.category === "LEADERSHIP" && p.order >= (from?.order ?? 0));
  for (const a of held.filter((h) => sits(h.position)).sort((x, y) => rank(x.position.order) - rank(y.position.order))) {
    const title = positionTitle(a.position, unit);
    const known = out.get(a.memberId);
    if (known) known.office = `${known.office}، ${title}`;
    else out.set(a.memberId, { memberId: a.memberId, name: a.member.fullName, office: title });
  }
  for (const { unitMembership: m } of group) if (!out.has(m.memberId)) out.set(m.memberId, { memberId: m.memberId, name: m.member.fullName, office: "" });
  return [...out.values()];
}

/** The body on the meeting's day or, when nobody's office is recorded for that day (older minutes), today's. */
export async function meetingBody(db: Tx, place: PlaceIds, day: Date) {
  const then = await bodyMembers(db, place, day);
  return then.length ? then : bodyMembers(db, place, beirutToday());
}

/** Who leads the body, as the minutes' chair to begin with: its leader that day. */
export async function bodyLeader(db: Tx, place: PlaceIds, day: Date): Promise<string> {
  const held = await db.officialAssignment.findFirst({
    where: {
      startDate: { lte: day },
      OR: [{ endDate: null }, { endDate: { gt: day } }],
      position: { key: LEADER[place.level] },
      ...(place.level === "UNIT" ? { unitMembership: { unitId: place.unitId! } } : {}),
      ...(place.level === "GROUP" ? { groupMembership: { groupId: place.groupId! } } : {}),
    },
    orderBy: { startDate: "asc" },
    select: { member: { select: { fullName: true } } },
  });
  return held?.member.fullName ?? "";
}

// ================================================================= changes

const placeKeySchema = z.string().trim().min(1).max(80);
const timeSchema = z.union([z.literal(""), z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/)]);
/** A body's first minutes only: where the paper register stopped, plus one. */
const firstSchema = z.number().int().min(1).max(MAX_FIRST_NUMBER).nullable().default(null);
const topicsSchema = z.array(requiredTextSchema(2000)).max(MAX_ITEMS_AT_ONCE).default([]);

const numberMeta = (m: { number: number | null; year: number }) => ({ number: minutesNumber(m) ?? undefined });

const notFuture = (date: Date) => {
  if (date > beirutToday()) fail("MEETING_FUTURE", { fields: ["date"] });
};

/** The body, for its secretary and while it takes new meetings. */
async function openBody(tx: Tx, actor: Actor, key: string): Promise<RegisterPlace> {
  const grants = await actorGrants(tx, actor);
  const place = await loadRegisterPlace(tx, key);
  if (!keepsMeetings(grants, place)) fail("FORBIDDEN");
  if (!place.open) fail("MEETING_BODY_CLOSED");
  return place;
}

/** Naming the first number is for a body with no minutes yet; the database then numbers every next one by itself. */
async function checkFirst(tx: Tx, place: PlaceIds, first: number | null, except?: string) {
  if (first === null) return {};
  if (await tx.meeting.count({ where: { ...placeColumns(place), number: { not: null }, ...(except ? { id: { not: except } } : {}) } })) fail("MEETING_NUMBER_FIXED");
  return { number: first };
}

const addTopics = (tx: Tx, meetingId: string, topics: string[]) => addLines(tx, meetingId, topics.map((text) => ({ kind: "TOPIC" as const, text })));

/** One by one: the database numbers each line after the last. */
async function addLines(tx: Tx, meetingId: string, lines: { kind: (typeof MEETING_ITEM_KINDS)[number]; text: string; assignee?: string; dueDate?: Date | null; location?: string; followUp?: boolean }[]) {
  if ((await tx.meetingItem.count({ where: { meetingId } })) + lines.length > MAX_ITEMS) fail("MEETING_ITEMS_FULL");
  for (const line of lines) await tx.meetingItem.create({ data: { ...line, meetingId } });
}

const planInput = z.object({
  place: placeKeySchema,
  date: dateSchema,
  startTime: timeSchema.default(""),
  location: textSchema(200).default(""),
  topics: topicsSchema,
});

/** Plans a meeting: its day, its place and its topics. It has no number until it is held. */
export async function planMeeting(actor: Actor, input: z.input<typeof planInput>) {
  const { place: key, topics, ...data } = parseInput(planInput, input);
  if (data.date < beirutToday()) fail("MEETING_PLAN_PAST", { fields: ["date"] });
  return inTransaction(async (tx) => {
    const place = await openBody(tx, actor, key);
    const meeting = await tx.meeting.create({
      data: { ...placeColumns(place), ...data, state: "PLANNED", year: data.date.getUTCFullYear(), createdById: actor.userId },
      select: { id: true },
    });
    await addTopics(tx, meeting.id, topics);
    await auditTx(tx, actor, "meeting.plan", { resource: "meeting", id: meeting.id }, { ...placeMeta(place), date: isoDay(data.date), topics: topics.length });
    return { id: meeting.id };
  });
}

const headingFields = {
  date: dateSchema,
  startTime: timeSchema.default(""),
  endTime: timeSchema.default(""),
  location: textSchema(200).default(""),
  chair: textSchema(200).default(""),
};

const recordInput = z.object({ place: placeKeySchema, ...headingFields, first: firstSchema });
const CREATED = { id: true, number: true, year: true } as const;

/** Records the minutes of a meeting already held, not planned here: they take their number at once. */
export async function recordMinutes(actor: Actor, input: z.input<typeof recordInput>) {
  const { place: key, first, ...data } = parseInput(recordInput, input);
  notFuture(data.date);
  return inTransaction(async (tx) => {
    const place = await openBody(tx, actor, key);
    const meeting = await tx.meeting.create({
      data: {
        ...placeColumns(place),
        ...data,
        ...(await checkFirst(tx, place, first)),
        state: "DRAFT",
        year: data.date.getUTCFullYear(),
        createdById: actor.userId,
      },
      select: CREATED,
    });
    await auditTx(tx, actor, "meeting.record", { resource: "meeting", id: meeting.id }, {
      ...placeMeta(place),
      ...numberMeta(meeting),
      date: isoDay(data.date),
      first: first !== null ? true : undefined,
    });
    return meeting;
  });
}

const STATE_ERROR = { PLANNED: "MEETING_NOT_HELD", DRAFT: "MEETING_STILL_OPEN", CLOSED: "MEETING_CLOSED", APPROVED: "MEETING_APPROVED" } as const;

type Right = "keep" | "approve";

/**
 * A meeting for someone who writes its minutes, or approves them, in one of
 * the states the change is for. Another reader is refused, and anyone else
 * learns nothing.
 */
export async function meetingToChange(tx: Tx, actor: Actor, meetingId: string, states: readonly MeetingState[], rights: readonly Right[] = ["keep"], { evenCancelled = false } = {}) {
  const grants = await actorGrants(tx, actor);
  const meeting = await tx.meeting.findUnique({ where: { id: meetingId } });
  if (!meeting) fail("MEETING_NOT_FOUND");
  const may = { keep: keepsMeetings(grants, meeting), approve: approvesMeetings(grants, meeting) };
  if (!rights.some((r) => may[r])) fail(readsMeetings(grants, meeting) ? "FORBIDDEN" : "MEETING_NOT_FOUND");
  if (meeting.cancelledAt && !evenCancelled) fail("MEETING_CANCELLED");
  if (!states.includes(meeting.state)) fail(STATE_ERROR[meeting.state]);
  return { meeting, may, grants };
}

/** Something in the minutes was changed: by whom, for the page's last line. */
const touch = (tx: Tx, actor: Actor, meetingId: string) => tx.meeting.update({ where: { id: meetingId }, data: { updatedById: actor.userId } });

const startInput = z.object({ meetingId: idSchema, ...headingFields, first: firstSchema });

/** The planned meeting was held: its minutes are opened, and take their number. */
export async function startMinutes(actor: Actor, input: z.input<typeof startInput>) {
  const { meetingId, first, ...data } = parseInput(startInput, input);
  notFuture(data.date);
  return inTransaction(async (tx) => {
    const { meeting } = await meetingToChange(tx, actor, meetingId, ["PLANNED"]);
    const started = await tx.meeting.update({
      where: { id: meetingId },
      data: { ...data, ...(await checkFirst(tx, meeting, first)), state: "DRAFT", year: data.date.getUTCFullYear(), updatedById: actor.userId },
      select: CREATED,
    });
    await auditTx(tx, actor, "meeting.start", { resource: "meeting", id: meetingId }, {
      ...placeMeta(meeting),
      ...numberMeta(started),
      date: isoDay(data.date),
      first: first !== null ? true : undefined,
    });
    return started;
  });
}

const updateInput = z.object({
  meetingId: idSchema,
  date: dateSchema.optional(),
  startTime: timeSchema.optional(),
  endTime: timeSchema.optional(),
  location: textSchema(200).optional(),
  chair: textSchema(200).optional(),
  guests: textSchema(1000).optional(),
  hijriOffset: z.number().int().min(-1).max(1).optional(),
  previousRead: z.boolean().optional(),
  previousRemarks: textSchema(2000).optional(),
  /** The body's only minutes: correcting where the numbers start. */
  first: firstSchema,
});

/** Corrects the meeting's heading, while it is planned or its minutes are being written. */
export async function updateMeeting(actor: Actor, input: z.input<typeof updateInput>) {
  const { meetingId, first, ...data } = parseInput(updateInput, input);
  return inTransaction(async (tx) => {
    const { meeting: before } = await meetingToChange(tx, actor, meetingId, ["PLANNED", "DRAFT"]);
    if (data.date && before.state === "DRAFT") {
      notFuture(data.date);
      if (data.date.getUTCFullYear() !== before.year) fail("MEETING_YEAR_FIXED", { fields: ["date"] });
    }
    if (data.date && before.state === "PLANNED" && data.date.getTime() !== before.date.getTime() && data.date < beirutToday()) fail("MEETING_PLAN_PAST", { fields: ["date"] });
    if (first !== null && before.state === "PLANNED") fail("INVALID_INPUT", { fields: ["number"] });
    if (data.previousRead === false) data.previousRemarks = "";
    if (data.previousRemarks && !(data.previousRead ?? before.previousRead)) fail("INVALID_INPUT", { fields: ["previousRemarks"] });
    const next = { ...data, ...(first !== null && first !== before.number ? await checkFirst(tx, before, first, meetingId) : {}) };
    const fields = changedFields(before, { ...before, ...next }, Object.keys(next));
    if (!fields.length) return { changed: false };
    await tx.meeting.update({
      where: { id: meetingId },
      data: { ...next, ...(data.date ? { year: data.date.getUTCFullYear() } : {}), updatedById: actor.userId },
    });
    await auditTx(tx, actor, "meeting.update", { resource: "meeting", id: meetingId }, {
      fields: fields.join(","),
      ...(fields.includes("number") ? { from: `${before.number}/${before.year}`, to: `${first}/${before.year}` } : {}),
    });
    return { changed: true };
  });
}

const attendanceInput = z.object({
  meetingId: idSchema,
  entries: z.array(z.object({ memberId: idSchema, presence: z.enum(MEETING_PRESENCES).nullable() })).max(500),
});

/** Who was there. Only those who sit in the body, or already on the list; their name and office are kept as they are now. */
export async function saveMeetingAttendance(actor: Actor, input: z.input<typeof attendanceInput>) {
  const { meetingId, entries } = parseInput(attendanceInput, input);
  if (new Set(entries.map((e) => e.memberId)).size !== entries.length) fail("INVALID_INPUT", { fields: ["entries"] });
  return inTransaction(async (tx) => {
    const { meeting } = await meetingToChange(tx, actor, meetingId, ["DRAFT"]);
    const [body, kept] = await Promise.all([meetingBody(tx, meeting, meeting.date), tx.meetingAttendance.findMany({ where: { meetingId } })]);
    let changed = 0;
    for (const { memberId, presence } of entries) {
      const row = kept.find((k) => k.memberId === memberId);
      const order = body.findIndex((b) => b.memberId === memberId);
      if (!row && order < 0) fail("MEETING_NOT_IN_BODY");
      if (presence === (row?.presence ?? null)) continue;
      changed += 1;
      if (!presence) await tx.meetingAttendance.delete({ where: { id: row!.id } });
      else if (row) await tx.meetingAttendance.update({ where: { id: row.id }, data: { presence } });
      else await tx.meetingAttendance.create({ data: { meetingId, memberId, name: body[order].name, office: body[order].office, order, presence } });
    }
    if (!changed) return { changed: false };
    await touch(tx, actor, meetingId);
    await auditTx(tx, actor, "meeting.attendance", { resource: "meeting", id: meetingId }, { changed });
    return { changed: true };
  });
}

const lettersInput = z.object({ meetingId: idSchema, letterIds: z.array(idSchema).max(200) });

/** The incoming letters read at the meeting: of the same level's register, not cancelled (the database checks it again). */
export async function saveMeetingLetters(actor: Actor, input: z.input<typeof lettersInput>) {
  const { meetingId, letterIds } = parseInput(lettersInput, input);
  const wanted = [...new Set(letterIds)];
  return inTransaction(async (tx) => {
    const { meeting } = await meetingToChange(tx, actor, meetingId, ["DRAFT"]);
    const now = (await tx.meetingLetter.findMany({ where: { meetingId }, select: { letterId: true } })).map((l) => l.letterId);
    const add = wanted.filter((id) => !now.includes(id));
    const drop = now.filter((id) => !wanted.includes(id));
    if (add.length && (await tx.letter.count({ where: { id: { in: add }, ...placeColumns(meeting), direction: "INCOMING", cancelledAt: null } })) !== add.length) fail("MEETING_LETTER");
    if (!add.length && !drop.length) return { changed: false };
    if (drop.length) await tx.meetingLetter.deleteMany({ where: { meetingId, letterId: { in: drop } } });
    if (add.length) await tx.meetingLetter.createMany({ data: add.map((letterId) => ({ meetingId, letterId })) });
    await touch(tx, actor, meetingId);
    await auditTx(tx, actor, "meeting.letters", { resource: "meeting", id: meetingId }, { added: add.length, removed: drop.length });
    return { changed: true };
  });
}

// ------------------------------------------------------------------- lines

const kindSchema = z.enum(MEETING_ITEM_KINDS);
const lineFields = {
  text: requiredTextSchema(2000),
  assignee: textSchema(200).default(""),
  dueDate: z.union([z.literal("").transform(() => null), dateSchema]).nullable().default(null),
  location: textSchema(200).default(""),
  followUp: z.boolean().default(true),
};
type Line = { text: string; assignee: string; dueDate: Date | null; location: string; followUp: boolean };

/** What a line of each kind holds: the rest is left out, whatever the form sent. */
const shaped = (kind: (typeof MEETING_ITEM_KINDS)[number], line: Line): Line => ({
  text: line.text,
  assignee: kind === "DECISION" || kind === "TASK" ? line.assignee : "",
  dueDate: kind === "TOPIC" ? null : line.dueDate,
  location: kind === "ACTIVITY" ? line.location : "",
  followUp: kind === "TASK" || (kind === "DECISION" && line.followUp),
});

const addItemsInput = z.object({ meetingId: idSchema, kind: kindSchema, items: z.array(z.object(lineFields)).min(1).max(MAX_ITEMS_AT_ONCE) });

/** Adds lines to the minutes. Before the meeting, topics only: what it is called for. */
export async function addMeetingItems(actor: Actor, input: z.input<typeof addItemsInput>) {
  const { meetingId, kind, items } = parseInput(addItemsInput, input);
  return inTransaction(async (tx) => {
    await meetingToChange(tx, actor, meetingId, kind === "TOPIC" ? ["PLANNED", "DRAFT"] : ["DRAFT"]);
    await addLines(tx, meetingId, items.map((line) => ({ kind, ...shaped(kind, line) })));
    await touch(tx, actor, meetingId);
    await auditTx(tx, actor, "meeting.item.add", { resource: "meeting", id: meetingId }, { kind, count: items.length });
    return { changed: true };
  });
}

/** A line with its meeting. Someone who can't read the minutes learns nothing about their lines. */
async function itemToChange(tx: Tx, actor: Actor, itemId: string, states: readonly MeetingState[]) {
  const item = await tx.meetingItem.findUnique({ where: { id: itemId } });
  if (!item) fail("MEETING_ITEM_NOT_FOUND");
  const { meeting, grants } = await meetingToChange(tx, actor, item.meetingId, states);
  return { item, meeting, grants };
}

const updateItemInput = z.object({ itemId: idSchema, ...lineFields });

export async function updateMeetingItem(actor: Actor, input: z.input<typeof updateItemInput>) {
  const { itemId, ...line } = parseInput(updateItemInput, input);
  return inTransaction(async (tx) => {
    const { item } = await itemToChange(tx, actor, itemId, ["PLANNED", "DRAFT"]);
    const next = shaped(item.kind, line);
    // Closed once, done, then reopened: it goes on being followed up.
    if (item.doneOn && !next.followUp) fail("MEETING_ITEM_FOLLOWED");
    const fields = changedFields(item, { ...item, ...next }, Object.keys(next));
    if (!fields.length) return { changed: false };
    await tx.meetingItem.update({ where: { id: itemId }, data: next });
    await touch(tx, actor, item.meetingId);
    await auditTx(tx, actor, "meeting.item.update", { resource: "meeting", id: item.meetingId }, { item: itemId, kind: item.kind, fields: fields.join(",") });
    return { changed: true };
  });
}

const itemIdInput = z.object({ itemId: idSchema });

/** Takes a line out of minutes still being written. */
export async function removeMeetingItem(actor: Actor, input: z.input<typeof itemIdInput>) {
  const { itemId } = parseInput(itemIdInput, input);
  return inTransaction(async (tx) => {
    const { item } = await itemToChange(tx, actor, itemId, ["PLANNED", "DRAFT"]);
    if (item.doneOn || item.activityId) fail("MEETING_ITEM_FOLLOWED");
    await tx.meetingItem.delete({ where: { id: itemId } });
    await touch(tx, actor, item.meetingId);
    await auditTx(tx, actor, "meeting.item.remove", { resource: "meeting", id: item.meetingId }, { item: itemId, kind: item.kind });
    return { changed: true };
  });
}

// --------------------------------------------------------- the two signatures

const meetingIdInput = z.object({ meetingId: idSchema });

/** The secretary's signature: the minutes are complete, written here, uploaded as a file, or both. */
export async function closeMinutes(actor: Actor, input: z.input<typeof meetingIdInput>) {
  const { meetingId } = parseInput(meetingIdInput, input);
  return inTransaction(async (tx) => {
    const { meeting } = await meetingToChange(tx, actor, meetingId, ["DRAFT"]);
    const [items, files] = await Promise.all([
      tx.meetingItem.count({ where: { meetingId } }),
      tx.registerFile.count({ where: { meetingId, withdrawnAt: null } }),
    ]);
    if (!items && !files) fail("MEETING_EMPTY");
    await tx.meeting.update({ where: { id: meetingId }, data: { state: "CLOSED", closedById: actor.userId, closedAt: new Date(), updatedById: actor.userId } });
    await auditTx(tx, actor, "meeting.close", { resource: "meeting", id: meetingId }, { ...numberMeta(meeting), items, files });
    return { changed: true };
  });
}

const reopenInput = z.object({ meetingId: idSchema, note: textSchema(1000).default("") });

/** Minutes closed and not yet approved go back to be corrected: by their secretary, or by the leader, who says why. */
export async function reopenMinutes(actor: Actor, input: z.input<typeof reopenInput>) {
  const { meetingId, note } = parseInput(reopenInput, input);
  return inTransaction(async (tx) => {
    const { meeting, may } = await meetingToChange(tx, actor, meetingId, ["CLOSED"], ["keep", "approve"]);
    const returned = may.approve && note !== "";
    if (!returned && !may.keep) fail("NOTE_REQUIRED", { fields: ["note"] });
    await tx.meeting.update({
      where: { id: meetingId },
      data: { state: "DRAFT", updatedById: actor.userId, ...(returned ? { returnedById: actor.userId, returnNote: note } : {}) },
    });
    await auditTx(tx, actor, returned ? "meeting.return" : "meeting.reopen", { resource: "meeting", id: meetingId }, numberMeta(meeting));
    return { changed: true };
  });
}

const approveInput = z.object({
  meetingId: idSchema,
  /** When the minutes the leader is looking at were closed: if they were reopened since, the leader reads them again. */
  closedAt: z.string().datetime(),
});

/** The leader's signature. The minutes are then frozen. */
export async function approveMinutes(actor: Actor, input: z.input<typeof approveInput>) {
  const { meetingId, closedAt } = parseInput(approveInput, input);
  return inTransaction(async (tx) => {
    const { meeting } = await meetingToChange(tx, actor, meetingId, ["CLOSED"], ["approve"]);
    const seen = await tx.meeting.updateMany({
      where: { id: meetingId, state: "CLOSED", closedAt: new Date(closedAt) },
      data: { state: "APPROVED", approvedById: actor.userId, approvedAt: new Date(), updatedById: actor.userId },
    });
    if (seen.count !== 1) fail("MEETING_CHANGED");
    await auditTx(tx, actor, "meeting.approve", { resource: "meeting", id: meetingId }, numberMeta(meeting));
    return { changed: true };
  });
}

const cancelInput = z.object({ meetingId: idSchema, reason: requiredTextSchema(500) });

/**
 * A planned meeting that won't be held, or minutes recorded by mistake. They
 * stay, struck through, and a number given stays taken.
 */
export async function cancelMeeting(actor: Actor, input: z.input<typeof cancelInput>) {
  const { meetingId, reason } = parseInput(cancelInput, input);
  return inTransaction(async (tx) => {
    const { meeting } = await meetingToChange(tx, actor, meetingId, ["PLANNED", "DRAFT"]);
    await tx.meeting.update({ where: { id: meetingId }, data: { cancelledAt: new Date(), cancelledById: actor.userId, cancelReason: reason, updatedById: actor.userId } });
    await auditTx(tx, actor, "meeting.cancel", { resource: "meeting", id: meetingId }, { ...placeMeta(meeting), ...numberMeta(meeting) });
    return { changed: true };
  });
}

// ---------------------------------------------------------------- follow-up

const CLOSED_STATES = ["CLOSED", "APPROVED"] as const satisfies readonly MeetingState[];

const doneInput = z.object({ itemId: idSchema, doneOn: dateSchema, doneNote: textSchema(1000).default("") });

/** A task or a decision carried out: the day and, if it helps, how. Saved again, it is corrected. */
export async function markItemDone(actor: Actor, input: z.input<typeof doneInput>) {
  const { itemId, doneOn, doneNote } = parseInput(doneInput, input);
  return inTransaction(async (tx) => {
    const { item, meeting } = await itemToChange(tx, actor, itemId, CLOSED_STATES);
    if (!item.followUp) fail("INVALID_INPUT");
    if (doneOn < meeting.date || doneOn > beirutToday()) fail("MEETING_DONE_DATE", { fields: ["doneOn"] });
    await tx.meetingItem.update({ where: { id: itemId }, data: { doneOn, doneNote, doneAt: new Date(), doneById: actor.userId } });
    await auditTx(tx, actor, "meeting.item.done", { resource: "meeting", id: item.meetingId }, { item: itemId, kind: item.kind, on: isoDay(doneOn) });
    return { changed: true };
  });
}

/** Marked done by mistake. */
export async function undoItemDone(actor: Actor, input: z.input<typeof itemIdInput>) {
  const { itemId } = parseInput(itemIdInput, input);
  return inTransaction(async (tx) => {
    const { item } = await itemToChange(tx, actor, itemId, CLOSED_STATES);
    if (!item.doneOn) return { changed: false };
    await tx.meetingItem.update({ where: { id: itemId }, data: { doneOn: null, doneNote: "", doneAt: null, doneById: null } });
    await auditTx(tx, actor, "meeting.item.undone", { resource: "meeting", id: item.meetingId }, { item: itemId, kind: item.kind });
    return { changed: true };
  });
}

const activityInput = z.object({
  itemId: idSchema,
  typeId: idSchema,
  title: requiredTextSchema(200),
  startDate: dateSchema,
  location: textSchema(200).default(""),
});

/**
 * Creates the planned activity in «الأنشطة» (increment 7a), at the meeting's
 * own level, for whoever creates that level's activities. Once per line.
 */
export async function createItemActivity(actor: Actor, input: z.input<typeof activityInput>) {
  const { itemId, startDate, ...activity } = parseInput(activityInput, input);
  return inTransaction(async (tx) => {
    const { item, meeting } = await itemToChange(tx, actor, itemId, CLOSED_STATES);
    if (item.kind !== "ACTIVITY") fail("INVALID_INPUT");
    if (item.activityId) fail("MEETING_ACTIVITY_CREATED");
    const created = await createActivityIn(tx, actor, { ...activity, startDate: isoDay(startDate), ...placeColumns(meeting) });
    const linked = await tx.meetingItem.updateMany({ where: { id: itemId, activityId: null }, data: { activityId: created.id } });
    if (linked.count !== 1) fail("MEETING_ACTIVITY_CREATED");
    await auditTx(tx, actor, "meeting.item.activity", { resource: "meeting", id: item.meetingId }, { item: itemId, activity: created.id });
    return { id: created.id };
  });
}
