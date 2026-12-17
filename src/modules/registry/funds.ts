import { z } from "zod";
import type { Grants } from "@/modules/access";
import { beirutToday } from "@/lib/beirut-day";
import { actorGrants, type Actor } from "./access";
import { auditTx, changedFields, dateSchema, idSchema, inTransaction, isoDay, parseInput, requiredTextSchema, textSchema, type Tx } from "./common";
import { fail } from "./errors";
import { centsToDecimal, FUND_CURRENCIES, FUND_DIRECTIONS, FUND_KINDS, parseAmount, toCents, type FundCurrencyKey } from "./fund-rules";
import { holdsHere, holdsHereOrAbove, loadRegisterPlace, placeColumns, placeMeta, type PlaceIds } from "./register-places";
import { MAX_FIRST_NUMBER } from "./register-rules";

/**
 * The treasury's cash books, سجلّ الصندوق (increment 12c1; 12-offices.md §7,
 * D115 questions 13–17, D121). The troop, each unit and each group keep a
 * fund, in US dollars and in Lebanese pounds, a balance for each and no
 * conversion. Each line is numbered by the database; its balance is computed.
 *
 * Who may do what (question 17): `funds.read` opens the fund of exactly the
 * level it is granted at (the leader's and the treasurer's own),
 * `funds.oversee` that one and every level's below (the troop's leader and
 * treasurer), and `funds.manage` keeps the book of exactly its level (its
 * treasurer). `funds.audit` is the troop treasurer's audit of the units' and
 * the groups' funds: what it covers is locked, by the database.
 */

// ================================================================== places

/** Whether the reader keeps this fund's book (its treasurer). */
export const keepsFund = (grants: Grants, place: PlaceIds) => holdsHere(grants, "funds.manage", place);

/** Whether the reader reads this fund. */
export const readsFund = (grants: Grants, place: PlaceIds) =>
  keepsFund(grants, place) || holdsHere(grants, "funds.read", place) || holdsHereOrAbove(grants, "funds.oversee", place);

/** Whether the reader audits this fund: a unit's or a group's, by the troop's treasurer. */
export const auditsFund = (grants: Grants, place: PlaceIds) =>
  place.level !== "TROOP" && holdsHereOrAbove(grants, "funds.audit", place) && readsFund(grants, place);

/** The day up to which the fund was audited, if it was: nothing dated then or before changes. */
export async function auditedThrough(db: Tx, place: PlaceIds): Promise<Date | null> {
  if (place.level === "TROOP") return null;
  const last = await db.fundAudit.findFirst({ where: placeColumns(place), orderBy: { throughDate: "desc" }, select: { throughDate: true } });
  return last?.throughDate ?? null;
}

/** An activity of the fund's branch of the troop: the troop's, or of the same unit (its own, or one of its groups', or the group's own). */
export const sameBranch = (fund: PlaceIds, activity: { level: string; unitId: string | null; groupId: string | null }) =>
  activity.level === "TROOP" ||
  fund.level === "TROOP" ||
  (activity.unitId === fund.unitId && (activity.level === "UNIT" || fund.level === "UNIT" || activity.groupId === fund.groupId));

// ================================================================= changes

const placeKeySchema = z.string().trim().min(1).max(80);
const amountSchema = z.string().trim().min(1).max(40);
const serialSchema = z.number().int().min(1).max(MAX_FIRST_NUMBER).nullable().default(null);

export const noFuture = (date: Date) => {
  if (date > beirutToday()) fail("FUND_FUTURE", { fields: ["date"] });
};

/** Not in what the troop's treasurer audited. */
export async function notAudited(db: Tx, place: PlaceIds, ...dates: Date[]) {
  const through = await auditedThrough(db, place);
  if (through && dates.some((d) => d <= through)) fail("FUND_AUDITED", { fields: ["date"] });
}

/** The fund, for someone who keeps it and while it takes new entries. */
export async function openFund(tx: Tx, actor: Actor, key: string) {
  const grants = await actorGrants(tx, actor);
  const place = await loadRegisterPlace(tx, key);
  if (!keepsFund(grants, place)) fail("FORBIDDEN");
  if (!place.open) fail("FUND_CLOSED");
  return place;
}

/** The activity it belongs to, of the same branch (the database checks it again). */
async function checkActivity(tx: Tx, place: PlaceIds, activityId: string | null) {
  if (!activityId) return;
  const activity = await tx.scoutingActivity.findUnique({ where: { id: activityId }, select: { level: true, unitId: true, groupId: true } });
  if (!activity || !sameBranch(place, activity)) fail("FUND_ACTIVITY", { fields: ["activityId"] });
}

/** One opening balance per currency, while it stands. */
async function checkOpening(tx: Tx, place: PlaceIds, currency: FundCurrencyKey, except?: string) {
  const taken = await tx.fundEntry.count({ where: { ...placeColumns(place), currency, kind: "OPENING", cancelledAt: null, ...(except ? { id: { not: except } } : {}) } });
  if (taken) fail("FUND_OPENING_TAKEN", { fields: ["kind"] });
}

/**
 * Whether an entry holds a collection of dues or one side of a handover
 * (12c2): its amount, kind and standing follow those, and it is corrected
 * there (the database checks it at commit).
 */
export async function isLinkedEntry(db: Tx, entryId: string): Promise<boolean> {
  const [payments, transfers] = await Promise.all([
    db.duesPayment.count({ where: { fundEntryId: entryId } }),
    db.fundTransfer.count({ where: { OR: [{ outEntryId: entryId }, { inEntryId: entryId }] } }),
  ]);
  return payments + transfers > 0;
}

export const entryMeta = (e: { serial: number; direction: string; currency: string; amount: { toString(): string } }) => ({
  serial: e.serial,
  direction: e.direction,
  currency: e.currency,
  amount: e.amount.toString(),
});

const createInput = z.object({
  place: placeKeySchema,
  date: dateSchema,
  direction: z.enum(FUND_DIRECTIONS),
  /** As typed: «1,500,000», «15.5». */
  amount: amountSchema,
  currency: z.enum(FUND_CURRENCIES),
  kind: z.enum(FUND_KINDS),
  description: requiredTextSchema(300),
  activityId: idSchema.nullable().default(null),
  notes: textSchema(2000).default(""),
  /** The fund's first entry only: where the paper book stopped, plus one. */
  serial: serialSchema,
});

/** Records money in or out of a fund. */
export async function createFundEntry(actor: Actor, input: z.input<typeof createInput>) {
  const data = parseInput(createInput, input);
  const cents = parseAmount(data.amount, data.currency);
  if (cents === null) fail("FUND_AMOUNT", { fields: ["amount"] });
  if (data.kind === "OPENING" && data.direction !== "IN") fail("INVALID_INPUT", { fields: ["kind"] });
  noFuture(data.date);
  return inTransaction(async (tx) => {
    const place = await openFund(tx, actor, data.place);
    await notAudited(tx, place, data.date);
    if (data.serial && (await tx.fundEntry.count({ where: placeColumns(place) }))) fail("FUND_NUMBER_FIXED");
    if (data.kind === "OPENING") await checkOpening(tx, place, data.currency);
    await checkActivity(tx, place, data.activityId);
    const entry = await tx.fundEntry.create({
      data: {
        ...placeColumns(place),
        ...(data.serial ? { serial: data.serial } : {}),
        date: data.date,
        direction: data.direction,
        amount: centsToDecimal(cents),
        currency: data.currency,
        kind: data.kind,
        description: data.description,
        activityId: data.activityId,
        notes: data.notes,
        createdById: actor.userId,
      },
      select: { id: true, serial: true, direction: true, currency: true, amount: true },
    });
    await auditTx(tx, actor, "fund.entry.create", { resource: "fund-entry", id: entry.id }, {
      ...placeMeta(place),
      ...entryMeta(entry),
      date: isoDay(data.date),
      kind: data.kind,
      activity: data.activityId ?? undefined,
      first: data.serial ? true : undefined,
    });
    return { id: entry.id, serial: entry.serial };
  });
}

/** An entry for someone who keeps its fund; another reader is refused, and anyone else learns nothing. */
export async function fundEntryToChange(tx: Tx, actor: Actor, entryId: string, { evenCancelled = false } = {}) {
  const grants = await actorGrants(tx, actor);
  const entry = await tx.fundEntry.findUnique({ where: { id: entryId } });
  if (!entry) fail("FUND_ENTRY_NOT_FOUND");
  if (!keepsFund(grants, entry)) fail(readsFund(grants, entry) ? "FORBIDDEN" : "FUND_ENTRY_NOT_FOUND");
  if (entry.cancelledAt && !evenCancelled) fail("FUND_ENTRY_CANCELLED");
  await notAudited(tx, entry, entry.date);
  return entry;
}

const updateInput = z.object({
  entryId: idSchema,
  date: dateSchema.optional(),
  kind: z.enum(FUND_KINDS).optional(),
  description: requiredTextSchema(300).optional(),
  activityId: idSchema.nullable().optional(),
  notes: textSchema(2000).optional(),
  /** The fund's only entry: correcting where its serial starts. */
  serial: serialSchema,
});

/**
 * Corrects an entry's date, kind, description, activity or notes. Its
 * direction, amount and currency never change: it is cancelled and recorded
 * again, both kept. Nothing changes once the troop's treasurer audited it.
 */
export async function updateFundEntry(actor: Actor, input: z.input<typeof updateInput>) {
  const { entryId, serial, ...data } = parseInput(updateInput, input);
  if (data.date) noFuture(data.date);
  return inTransaction(async (tx) => {
    const before = await fundEntryToChange(tx, actor, entryId);
    if (data.kind && data.kind !== before.kind && (await isLinkedEntry(tx, entryId))) fail("FUND_ENTRY_LINKED", { fields: ["kind"] });
    if (data.date) await notAudited(tx, before, data.date);
    if (data.kind === "OPENING" && before.kind !== "OPENING") {
      if (before.direction !== "IN") fail("INVALID_INPUT", { fields: ["kind"] });
      await checkOpening(tx, before, before.currency, before.id);
    }
    if (data.activityId !== undefined && data.activityId !== before.activityId) await checkActivity(tx, before, data.activityId);
    if (serial !== null && serial !== before.serial && (await tx.fundEntry.count({ where: { ...placeColumns(before), id: { not: entryId } } }))) {
      fail("FUND_NUMBER_FIXED");
    }
    const next = { ...data, ...(serial !== null ? { serial } : {}) };
    const fields = changedFields(before, { ...before, ...next }, Object.keys(next));
    if (!fields.length) return { changed: false };
    await tx.fundEntry.update({ where: { id: entryId }, data: { ...next, updatedById: actor.userId } });
    await auditTx(tx, actor, "fund.entry.update", { resource: "fund-entry", id: entryId }, {
      fields: fields.join(","),
      ...(fields.includes("serial") ? { from: before.serial, to: serial! } : {}),
    });
    return { changed: true };
  });
}

const cancelInput = z.object({ entryId: idSchema, reason: requiredTextSchema(500) });

/** Cancels an entry recorded by mistake. It stays in the book, struck through, out of every total, with its serial. */
export async function cancelFundEntry(actor: Actor, input: z.input<typeof cancelInput>) {
  const { entryId, reason } = parseInput(cancelInput, input);
  return inTransaction(async (tx) => {
    const entry = await fundEntryToChange(tx, actor, entryId);
    if (await isLinkedEntry(tx, entryId)) fail("FUND_ENTRY_LINKED");
    await tx.fundEntry.update({
      where: { id: entryId },
      data: { cancelledAt: new Date(), cancelledById: actor.userId, cancelReason: reason, updatedById: actor.userId },
    });
    await auditTx(tx, actor, "fund.entry.cancel", { resource: "fund-entry", id: entryId }, { ...placeMeta(entry), ...entryMeta(entry) });
    return { changed: true };
  });
}

// =================================================================== audits

const auditInput = z.object({
  place: placeKeySchema,
  throughDate: dateSchema,
  note: textSchema(1000).default(""),
});

/**
 * The troop treasurer's audit of a unit's or a group's fund, «دُقِّق حتى …»
 * (the book's task 9): never changed. The database counts the balances that
 * day and locks every entry dated then or before, and its invoices; a later
 * correction is a new entry.
 */
export async function auditFund(actor: Actor, input: z.input<typeof auditInput>) {
  const data = parseInput(auditInput, input);
  if (data.throughDate > beirutToday()) fail("FUND_FUTURE", { fields: ["throughDate"] });
  return inTransaction(async (tx) => {
    const grants = await actorGrants(tx, actor);
    const place = await loadRegisterPlace(tx, data.place);
    if (!auditsFund(grants, place)) fail("FORBIDDEN");
    const previous = await auditedThrough(tx, place);
    if (previous && data.throughDate <= previous) fail("FUND_AUDIT_ORDER", { fields: ["throughDate"] });
    const audit = await tx.fundAudit.create({
      data: { ...placeColumns(place), throughDate: data.throughDate, note: data.note, createdById: actor.userId },
      select: { id: true, balanceUsd: true, balanceLbp: true, entries: true },
    });
    await auditTx(tx, actor, "fund.audit", { resource: "fund-audit", id: audit.id }, {
      ...placeMeta(place),
      through: isoDay(data.throughDate),
      entries: audit.entries,
      usd: audit.balanceUsd.toString(),
      lbp: audit.balanceLbp.toString(),
    });
    return { id: audit.id, entries: audit.entries, balance: { USD: toCents(audit.balanceUsd), LBP: toCents(audit.balanceLbp) } };
  });
}
