import type { PositionLevel } from "@prisma/client";
import { z } from "zod";
import { evaluate, holdsAt, ORGANIZATION, type Grants, type ScopeRef, type Target } from "@/modules/access";
import { beirutToday } from "@/lib/beirut-day";
import { actorGrants, type Actor } from "./access";
import { auditTx, changedFields, dateSchema, idSchema, inTransaction, isoDay, parseInput, requiredTextSchema, textSchema, type Tx } from "./common";
import { fail } from "./errors";
import { LETTER_DECISIONS, LETTER_DIRECTIONS, letterNumber, letterPlaceKey, MAX_FIRST_NUMBER, parseLetterPlace } from "./letter-rules";
import { loadUnit } from "./structure";

/**
 * The secretariat's letters, الصادر والوارد (increment 12b1; 12-offices.md
 * §5–6, D115 question 11, D118). The troop, each unit and each group keep a
 * register of their own, its two directions numbered apart by the database.
 *
 * Who may do what: `letters.read` opens the register of exactly the level it
 * is granted at (the leader's and the offices' own), `letters.oversee` that
 * one and every level below it (the troop leader, the troop's secretary), and
 * `letters.manage` keeps the register of exactly its level. So the troop's
 * treasurer reads the troop's letters and no unit's, and nobody writes in
 * another level's register.
 *
 * A letter from one level to another is written once, by its sender. It waits
 * at the receiver until their secretary records it there, under their own
 * number: a second entry that names the first (sourceId). Each side keeps its
 * own entry; the letter's text and files are the sender's.
 */

// ================================================================== places

/** A level of the troop with its register, as stored (never from the request). */
export type LetterPlace = {
  level: PositionLevel;
  unitId: string | null;
  groupId: string | null;
  key: string;
  title: string;
  /** New letters are recorded: not in an archived group, nor in one whose stage has no offices (D115). */
  open: boolean;
};

export const TROOP_PLACE: LetterPlace = { level: "TROOP", unitId: null, groupId: null, key: "troop", title: "الفوج", open: true };

export const unitPlace = (u: { id: string; title: string }): LetterPlace => ({
  level: "UNIT",
  unitId: u.id,
  groupId: null,
  key: letterPlaceKey({ unitId: u.id, groupId: null }),
  title: u.title,
  open: true,
});

/** «طليعة النسر (فرقة عمر)»: the stage's word for a group, unless its name starts with it already. */
export function groupPlace(
  g: { id: string; name: string; isActive: boolean },
  unit: { id: string; title: string; stage: { groupTermAr: string; groupOffices: boolean } | null },
): LetterPlace {
  const term = unit.stage?.groupTermAr ?? "مجموعة";
  return {
    level: "GROUP",
    unitId: unit.id,
    groupId: g.id,
    key: letterPlaceKey({ unitId: unit.id, groupId: g.id }),
    title: `${g.name.startsWith(`${term} `) ? "" : `${term} `}${g.name} (${unit.title})`,
    open: g.isActive && unit.stage?.groupOffices !== false,
  };
}

export async function loadLetterPlace(db: Tx, key: string): Promise<LetterPlace> {
  const ref = parseLetterPlace(key);
  if (!ref) fail("LETTER_REGISTER_NOT_FOUND");
  if (ref.level === "TROOP") return TROOP_PLACE;
  if (ref.level === "UNIT") {
    const unit = await db.orgNode.findFirst({ where: { id: ref.unitId, kind: "unit" }, select: { id: true, title: true } });
    if (!unit) fail("LETTER_REGISTER_NOT_FOUND");
    return unitPlace(unit);
  }
  const group = await db.scoutGroup.findUnique({ where: { id: ref.groupId }, select: { id: true, name: true, isActive: true, unitId: true } });
  if (!group) fail("LETTER_REGISTER_NOT_FOUND");
  return groupPlace(group, await loadUnit(db, group.unitId));
}

type PlaceIds = { level: PositionLevel; unitId: string | null; groupId: string | null };

const scopeOf = (p: PlaceIds): ScopeRef =>
  p.groupId ? { type: "GROUP", groupId: p.groupId } : p.unitId ? { type: "UNIT", unitId: p.unitId } : ORGANIZATION;
const targetOf = (p: PlaceIds): Exclude<Target, { kind: "member" }> =>
  p.groupId ? { kind: "group", unitId: p.unitId!, groupId: p.groupId } : p.unitId ? { kind: "unit", unitId: p.unitId } : { kind: "organization" };

/** Whether the reader keeps this register (its secretary). */
export const keepsLetters = (grants: Grants, place: PlaceIds) => holdsAt(grants, "letters.manage", scopeOf(place));

/** Whether the reader reads this register. */
export const readsLetters = (grants: Grants, place: PlaceIds) =>
  keepsLetters(grants, place) || holdsAt(grants, "letters.read", scopeOf(place)) || evaluate(grants, "letters.oversee", targetOf(place));

/** Whether the reader leads this level: the decisions that wait are theirs to take, the secretary's to write down. */
export const leadsLetters = (grants: Grants, place: PlaceIds) => holdsAt(grants, "offices.manage", scopeOf(place)) && readsLetters(grants, place);

/** The place's columns, and the same of a letter's addressee inside the troop. */
export const placeColumns = (p: PlaceIds) => ({ level: p.level, unitId: p.unitId, groupId: p.groupId });
export const sentToPlace = (p: PlaceIds) => ({ toLevel: p.level, toUnitId: p.unitId, toGroupId: p.groupId });

/** A letter sent to a place that waits there: not cancelled, and without a live entry in the place's incoming register. */
export const waitingAt = (p: PlaceIds) => ({ ...sentToPlace(p), cancelledAt: null, receivedAs: { none: { cancelledAt: null } } });

// ================================================================= changes

const placeKeySchema = z.string().trim().min(1).max(80);
const directionSchema = z.enum(LETTER_DIRECTIONS);
const decisionFields = {
  /** Null: it still waits for one. */
  decision: z.enum(LETTER_DECISIONS).nullable().default(null),
  decisionNote: textSchema(1000).default(""),
};
/** The first letter of a register only: where the paper register stopped, plus one. */
const firstSchema = z
  .object({ serial: z.number().int().min(1).max(MAX_FIRST_NUMBER), number: z.number().int().min(1).max(MAX_FIRST_NUMBER) })
  .nullable()
  .default(null);

const noFuture = (date: Date) => {
  if (date > beirutToday()) fail("LETTER_FUTURE", { fields: ["date"] });
};

const decisionData = (actor: Actor, d: { decision: (typeof LETTER_DECISIONS)[number] | null; decisionNote: string }) => {
  if (!d.decision && d.decisionNote) fail("INVALID_INPUT", { fields: ["decision"] });
  return d.decision
    ? { decision: d.decision, decisionNote: d.decisionNote, decidedAt: new Date(), decidedById: actor.userId }
    : { decision: null, decisionNote: "", decidedAt: null, decidedById: null };
};

/** The register, for someone who keeps it and while it takes new letters. */
async function openRegister(tx: Tx, actor: Actor, key: string) {
  const grants = await actorGrants(tx, actor);
  const place = await loadLetterPlace(tx, key);
  if (!keepsLetters(grants, place)) fail("FORBIDDEN");
  if (!place.open) fail("LETTER_REGISTER_CLOSED");
  return { grants, place };
}

/** Naming the first number is for an empty register; the database then numbers every next letter by itself. */
async function checkFirst(tx: Tx, place: PlaceIds, direction: "OUTGOING" | "INCOMING", first: { serial: number; number: number } | null) {
  if (!first) return {};
  if (await tx.letter.count({ where: { ...placeColumns(place), direction } })) fail("LETTER_NUMBER_FIXED");
  return first;
}

/** The letter it answers: of the same register, in the other direction, not cancelled (the database checks it again). */
async function checkReply(tx: Tx, place: PlaceIds, direction: "OUTGOING" | "INCOMING", replyToId: string | null) {
  if (!replyToId) return;
  const found = await tx.letter.count({
    where: { id: replyToId, ...placeColumns(place), direction: direction === "OUTGOING" ? "INCOMING" : "OUTGOING", cancelledAt: null },
  });
  if (!found) fail("LETTER_REPLY", { fields: ["replyToId"] });
}

const numbersMeta = (l: { direction: "OUTGOING" | "INCOMING"; serial: number; number: number; year: number }) => ({
  direction: l.direction,
  serial: l.serial,
  number: `${l.number}/${l.year}`,
});
const placeMeta = (p: PlaceIds) => ({ level: p.level, unitId: p.unitId ?? undefined, groupId: p.groupId ?? undefined });

const CREATED = { id: true, direction: true, serial: true, number: true, year: true } as const;

const createInput = z.object({
  place: placeKeySchema,
  direction: directionSchema,
  date: dateSchema,
  subject: requiredTextSchema(300),
  /** To whom or from whom, outside the troop. */
  party: textSchema(200).default(""),
  /** OUTGOING: the level of the troop it is sent to, instead of `party`. */
  to: placeKeySchema.nullable().default(null),
  senderNumber: textSchema(60).default(""),
  notes: textSchema(2000).default(""),
  replyToId: idSchema.nullable().default(null),
  ...decisionFields,
  first: firstSchema,
});

/** Records a letter sent, or one received from outside the troop. */
export async function createLetter(actor: Actor, input: z.input<typeof createInput>) {
  const data = parseInput(createInput, input);
  const incoming = data.direction === "INCOMING";
  if (incoming ? data.to !== null : data.decision !== null || data.senderNumber !== "") fail("INVALID_INPUT");
  // Exactly one of the two.
  if (data.to ? data.party !== "" : data.party === "") fail("INVALID_INPUT", { fields: ["party"] });
  noFuture(data.date);
  return inTransaction(async (tx) => {
    const { place } = await openRegister(tx, actor, data.place);
    const to = data.to ? await loadLetterPlace(tx, data.to) : null;
    if (to?.key === place.key) fail("INVALID_INPUT", { fields: ["party"] });
    if (to && !to.open) fail("LETTER_TO_CLOSED", { fields: ["party"] });
    await checkReply(tx, place, data.direction, data.replyToId);
    const letter = await tx.letter.create({
      data: {
        ...placeColumns(place),
        ...(to ? sentToPlace(to) : {}),
        ...(await checkFirst(tx, place, data.direction, data.first)),
        ...(incoming ? decisionData(actor, data) : {}),
        direction: data.direction,
        year: data.date.getUTCFullYear(),
        date: data.date,
        subject: data.subject,
        party: to?.title ?? data.party,
        senderNumber: data.senderNumber,
        notes: data.notes,
        replyToId: data.replyToId,
        createdById: actor.userId,
      },
      select: CREATED,
    });
    await auditTx(tx, actor, "letter.create", { resource: "letter", id: letter.id }, {
      ...placeMeta(place),
      ...numbersMeta(letter),
      date: isoDay(data.date),
      to: to?.key,
      replyTo: data.replyToId ?? undefined,
      decision: data.decision ?? undefined,
      first: data.first ? true : undefined,
    });
    return letter;
  });
}

const receiveInput = z.object({
  place: placeKeySchema,
  /** The outgoing letter that waits here. */
  sourceId: idSchema,
  /** The day it was received. */
  date: dateSchema,
  notes: textSchema(2000).default(""),
  ...decisionFields,
  first: firstSchema,
});

/** Gives a letter from another level of the troop its number in this one's incoming register. */
export async function receiveLetter(actor: Actor, input: z.input<typeof receiveInput>) {
  const data = parseInput(receiveInput, input);
  noFuture(data.date);
  return inTransaction(async (tx) => {
    const { place } = await openRegister(tx, actor, data.place);
    const source = await tx.letter.findFirst({
      where: { id: data.sourceId, ...sentToPlace(place) },
      select: {
        ...CREATED,
        level: true,
        unitId: true,
        groupId: true,
        date: true,
        subject: true,
        cancelledAt: true,
        receivedAs: { where: { cancelledAt: null }, select: { id: true } },
        // It answers a letter of theirs: the entry there of one this register sent.
        replyTo: { select: { source: { select: { id: true, level: true, unitId: true, groupId: true, cancelledAt: true } } } },
      },
    });
    if (!source) fail("LETTER_NOT_FOUND");
    if (source.cancelledAt) fail("LETTER_SOURCE_CANCELLED");
    if (source.receivedAs.length) fail("LETTER_ALREADY_RECEIVED");
    if (data.date < source.date) fail("LETTER_BEFORE_SENT", { fields: ["date"] });
    const answered = source.replyTo?.source;
    const answersOurs =
      answered && !answered.cancelledAt && letterPlaceKey(answered) === place.key ? answered.id : null;
    const letter = await tx.letter.create({
      data: {
        ...placeColumns(place),
        ...(await checkFirst(tx, place, "INCOMING", data.first)),
        ...decisionData(actor, data),
        direction: "INCOMING",
        year: data.date.getUTCFullYear(),
        date: data.date,
        subject: source.subject,
        party: (await loadLetterPlace(tx, letterPlaceKey(source))).title,
        senderNumber: letterNumber(source),
        notes: data.notes,
        sourceId: source.id,
        replyToId: answersOurs,
        createdById: actor.userId,
      },
      select: CREATED,
    });
    await auditTx(tx, actor, "letter.receive", { resource: "letter", id: letter.id }, {
      ...placeMeta(place),
      ...numbersMeta(letter),
      date: isoDay(data.date),
      source: source.id,
      replyTo: answersOurs ?? undefined,
      decision: data.decision ?? undefined,
      first: data.first ? true : undefined,
    });
    return letter;
  });
}

/** A letter for someone who keeps its register; another reader is refused, and anyone else learns nothing. */
export async function letterToChange(tx: Tx, actor: Actor, letterId: string, { evenCancelled = false } = {}) {
  const grants = await actorGrants(tx, actor);
  const letter = await tx.letter.findUnique({ where: { id: letterId } });
  if (!letter) fail("LETTER_NOT_FOUND");
  if (!keepsLetters(grants, letter)) fail(readsLetters(grants, letter) ? "FORBIDDEN" : "LETTER_NOT_FOUND");
  if (letter.cancelledAt && !evenCancelled) fail("LETTER_CANCELLED");
  return letter;
}

const updateInput = z.object({
  letterId: idSchema,
  date: dateSchema.optional(),
  subject: requiredTextSchema(300).optional(),
  party: requiredTextSchema(200).optional(),
  senderNumber: textSchema(60).optional(),
  notes: textSchema(2000).optional(),
  replyToId: idSchema.nullable().optional(),
  /** The register's only letter: correcting where its numbers start. */
  first: firstSchema,
});

/**
 * Corrects a letter's entry. What can't change (its year; the sender, the
 * addressee and the subject of a letter inside the troop once it was
 * received; its number once others follow) is refused by the database.
 */
export async function updateLetter(actor: Actor, input: z.input<typeof updateInput>) {
  const { letterId, first, ...data } = parseInput(updateInput, input);
  if (data.date) noFuture(data.date);
  return inTransaction(async (tx) => {
    const before = await letterToChange(tx, actor, letterId);
    if (data.date && data.date.getUTCFullYear() !== before.year) fail("LETTER_YEAR_FIXED", { fields: ["date"] });
    if (before.direction === "OUTGOING" && data.senderNumber) fail("INVALID_INPUT", { fields: ["senderNumber"] });
    if (data.replyToId !== undefined && data.replyToId !== before.replyToId) await checkReply(tx, before, before.direction, data.replyToId);
    const next = { ...data, ...(first ?? {}) };
    const fields = changedFields(before, { ...before, ...next }, Object.keys(next));
    if (!fields.length) return { changed: false };
    await tx.letter.update({ where: { id: letterId }, data: { ...next, updatedById: actor.userId } });
    await auditTx(tx, actor, "letter.update", { resource: "letter", id: letterId }, {
      fields: fields.join(","),
      // The numbers are no one's data: what they were is worth keeping.
      ...(fields.includes("serial") || fields.includes("number")
        ? { from: `${before.serial}: ${before.number}/${before.year}`, to: `${first!.serial}: ${first!.number}/${before.year}` }
        : {}),
    });
    return { changed: true };
  });
}

const decideInput = z.object({ letterId: idSchema, ...decisionFields });

/** Writes down, or corrects, the decision on a letter received. */
export async function decideLetter(actor: Actor, input: z.input<typeof decideInput>) {
  const { letterId, ...data } = parseInput(decideInput, input);
  return inTransaction(async (tx) => {
    const before = await letterToChange(tx, actor, letterId);
    if (before.direction !== "INCOMING") fail("INVALID_INPUT");
    if (data.decision === before.decision && data.decisionNote === before.decisionNote) return { changed: false };
    await tx.letter.update({ where: { id: letterId }, data: { ...decisionData(actor, data), updatedById: actor.userId } });
    await auditTx(tx, actor, "letter.decide", { resource: "letter", id: letterId }, { from: before.decision, to: data.decision });
    return { changed: true };
  });
}

const cancelInput = z.object({ letterId: idSchema, reason: requiredTextSchema(500) });

/**
 * Cancels an entry recorded by mistake. It stays in the register, struck
 * through, and keeps its number. Of a letter inside the troop: the sender's
 * cancelling shows on the receiver's entry; the receiver's makes the letter
 * wait again.
 */
export async function cancelLetter(actor: Actor, input: z.input<typeof cancelInput>) {
  const { letterId, reason } = parseInput(cancelInput, input);
  return inTransaction(async (tx) => {
    const letter = await letterToChange(tx, actor, letterId);
    await tx.letter.update({
      where: { id: letterId },
      data: { cancelledAt: new Date(), cancelledById: actor.userId, cancelReason: reason, updatedById: actor.userId },
    });
    await auditTx(tx, actor, "letter.cancel", { resource: "letter", id: letterId }, { ...placeMeta(letter), ...numbersMeta(letter) });
    return { changed: true };
  });
}
