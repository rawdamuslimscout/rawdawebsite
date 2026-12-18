import { Prisma, type EquipmentItem } from "@prisma/client";
import { z } from "zod";
import type { Grants } from "@/modules/access";
import { beirutToday } from "@/lib/beirut-day";
import { actorGrants, type Actor } from "./access";
import { auditTx, changedFields, dateSchema, idSchema, inTransaction, isoDay, parseInput, requiredTextSchema, textSchema, type Tx } from "./common";
import { fail } from "./errors";
import { available, BORROWER_KINDS, EQUIPMENT_CONDITIONS, EQUIPMENT_SOURCES, LEAVE_REASONS, MAX_QUANTITY, type EquipmentConditionKey, type Holding } from "./equipment-rules";
import { centsToDecimal, FUND_CURRENCIES, parseAmount, toCents, type FundCurrencyKey } from "./fund-rules";
import { holdsHere, holdsHereOrAbove, loadRegisterPlace, placeColumns, placeMeta, type PlaceIds, type RegisterPlace } from "./register-places";
import { MAX_FIRST_NUMBER, registerPlaceKey } from "./register-rules";

/**
 * The quartermasters' stores, أمانة التجهيزات (increment 12d; 12-offices.md
 * §8, D115 question 18, D124). The troop, each unit and each group keep a
 * store: its lines (what came in, how many, in what condition), what leaves
 * them, the loans and the stocktakes. A line's quantity and condition never
 * change: what leaves it, moves to another store or changes condition is a
 * movement, and a move or a change of condition makes a new line. Nothing
 * is deleted; what was recorded by mistake is cancelled while nothing
 * happened to it, and nothing is dated before the store's last stocktake.
 * The database checks all of it again (migration 20261219120000_equipment).
 *
 * Who may do what (question 18, as the funds): `equipment.read` opens the
 * store of exactly the level it is granted at (the leader's and the
 * quartermaster's own), `equipment.oversee` that one and every level's
 * below (the troop's leader and quartermaster), and `equipment.manage` keeps
 * the store of exactly its level (its quartermaster).
 */

// ================================================================== places

/** Whether the reader keeps this store (its quartermaster). */
export const keepsStore = (grants: Grants, place: PlaceIds) => holdsHere(grants, "equipment.manage", place);

/** Whether the reader reads this store. */
export const readsStore = (grants: Grants, place: PlaceIds) =>
  keepsStore(grants, place) || holdsHere(grants, "equipment.read", place) || holdsHereOrAbove(grants, "equipment.oversee", place);

/** The store as the database names it: '' for the troop's, else the unit's or the group's id. */
export const storeKey = (p: { unitId: string | null; groupId: string | null }) => p.groupId ?? p.unitId ?? "";

/** The store's last stocktake: nothing is dated before its day, nor cancelled if recorded before it. */
export async function lastStocktake(db: Tx, place: PlaceIds) {
  return db.equipmentStocktake.findFirst({ where: placeColumns(place), orderBy: { date: "desc" }, select: { id: true, date: true, createdAt: true } });
}

/** What lines hold, in the store and out on loan, as the database counts them (its guards count the same). */
export async function holdingsOf(db: Tx, itemIds: string[]): Promise<Map<string, Holding>> {
  if (!itemIds.length) return new Map();
  const rows = await db.$queryRaw<{ id: string; held: number; onLoan: number }[]>`
    SELECT "id", rf_equipment_held("id") AS "held", rf_equipment_on_loan("id") AS "onLoan"
      FROM "EquipmentItem" WHERE "id" IN (${Prisma.join(itemIds)})`;
  return new Map(rows.map((r) => [r.id, { held: Number(r.held), onLoan: Number(r.onLoan) }]));
}

/** The store's lines standing and what each holds. */
export async function storeHoldings(db: Tx, place: PlaceIds): Promise<Map<string, Holding>> {
  const rows = await db.$queryRaw<{ id: string; held: number; onLoan: number }[]>`
    SELECT "id", rf_equipment_held("id") AS "held", rf_equipment_on_loan("id") AS "onLoan"
      FROM "EquipmentItem" WHERE COALESCE("groupId", "unitId", '') = ${storeKey(place)} AND "cancelledAt" IS NULL`;
  return new Map(rows.map((r) => [r.id, { held: Number(r.held), onLoan: Number(r.onLoan) }]));
}

/**
 * The members a store lends to: the level's members today. The troop's: every
 * member whose membership did not end; a unit's: its current members; a
 * group's: its current members.
 */
export async function lendableMembers(db: Tx, place: PlaceIds, today = beirutToday()) {
  const current = { startDate: { lte: today }, OR: [{ endDate: null }, { endDate: { gte: today } }] };
  const where: Prisma.MemberWhereInput =
    place.level === "TROOP"
      ? { membershipStatus: { not: "ENDED" } }
      : place.level === "UNIT"
        ? { membershipStatus: { not: "ENDED" }, unitMemberships: { some: { unitId: place.unitId!, ...current } } }
        : { membershipStatus: { not: "ENDED" }, groupMemberships: { some: { groupId: place.groupId!, ...current } } };
  return db.member.findMany({ where, orderBy: [{ fullName: "asc" }, { memberCode: "asc" }], select: { id: true, fullName: true, memberCode: true } });
}

// ================================================================= checks

const placeKeySchema = z.string().trim().min(1).max(80);
const quantitySchema = z.number().int().min(1).max(MAX_QUANTITY);
const serialSchema = z.number().int().min(1).max(MAX_FIRST_NUMBER).nullable().default(null);

const noFuture = (date: Date, field = "date") => {
  if (date > beirutToday()) fail("EQUIPMENT_FUTURE", { fields: [field] });
};

/** Not before the store's last stocktake. */
async function notStocktaken(db: Tx, place: PlaceIds, date: Date, field = "date") {
  const last = await lastStocktake(db, place);
  if (last && date < last.date) fail("EQUIPMENT_STOCKTAKEN", { fields: [field] });
}

/** The store, for someone who keeps it and while it takes new lines. */
export async function openStore(tx: Tx, actor: Actor, key: string): Promise<RegisterPlace> {
  const grants = await actorGrants(tx, actor);
  const place = await loadRegisterPlace(tx, key);
  if (!keepsStore(grants, place)) fail("FORBIDDEN");
  if (!place.open) fail("EQUIPMENT_CLOSED");
  return place;
}

/** A line for someone who keeps its store; another reader is refused, and anyone else learns nothing. */
async function itemToChange(tx: Tx, actor: Actor, itemId: string, { evenCancelled = false } = {}) {
  const grants = await actorGrants(tx, actor);
  const item = await tx.equipmentItem.findUnique({ where: { id: itemId } });
  if (!item) fail("EQUIPMENT_ITEM_NOT_FOUND");
  if (!keepsStore(grants, item)) fail(readsStore(grants, item) ? "FORBIDDEN" : "EQUIPMENT_ITEM_NOT_FOUND");
  if (item.cancelledAt && !evenCancelled) fail("EQUIPMENT_ITEM_CANCELLED");
  return item;
}

/** The value of one, as typed: both or neither. */
function parseValue(raw: string, currency: FundCurrencyKey | null) {
  if (!raw) return { unitValue: null, currency: null };
  if (!currency) fail("EQUIPMENT_VALUE", { fields: ["currency"] });
  const cents = parseAmount(raw, currency);
  if (cents === null) fail("EQUIPMENT_VALUE", { fields: ["unitValue"] });
  return { unitValue: centsToDecimal(cents), currency };
}

const itemMeta = (i: { serial: number; quantity: number; condition: string }) => ({ serial: i.serial, quantity: i.quantity, condition: i.condition });

// =================================================================== lines

const createItemInput = z.object({
  place: placeKeySchema,
  date: dateSchema,
  name: requiredTextSchema(120),
  kind: textSchema(60).default(""),
  quantity: quantitySchema,
  condition: z.enum(EQUIPMENT_CONDITIONS),
  /** The value of one, as typed («25», «1,500,000»); empty when unknown. */
  unitValue: z.string().trim().max(40).default(""),
  currency: z.enum(FUND_CURRENCIES).nullable().default(null),
  source: z.enum(EQUIPMENT_SOURCES),
  sourceNote: textSchema(200).default(""),
  notes: textSchema(2000).default(""),
  /** The store's first line only: where the paper register stopped, plus one. */
  serial: serialSchema,
});

/** Records what entered a store: one line per thing and condition. */
export async function createEquipmentItem(actor: Actor, input: z.input<typeof createItemInput>) {
  const data = parseInput(createItemInput, input);
  const value = parseValue(data.unitValue, data.currency);
  noFuture(data.date);
  return inTransaction(async (tx) => {
    const place = await openStore(tx, actor, data.place);
    await notStocktaken(tx, place, data.date);
    if (data.serial && (await tx.equipmentItem.count({ where: placeColumns(place) }))) fail("EQUIPMENT_NUMBER_FIXED");
    const item = await tx.equipmentItem.create({
      data: {
        ...placeColumns(place),
        ...(data.serial ? { serial: data.serial } : {}),
        date: data.date,
        name: data.name,
        kind: data.kind,
        quantity: data.quantity,
        condition: data.condition,
        ...value,
        source: data.source,
        sourceNote: data.sourceNote,
        notes: data.notes,
        createdById: actor.userId,
      },
      select: { id: true, serial: true, quantity: true, condition: true },
    });
    await auditTx(tx, actor, "equipment.item.create", { resource: "equipment-item", id: item.id }, {
      ...placeMeta(place),
      ...itemMeta(item),
      date: isoDay(data.date),
      source: data.source,
      first: data.serial ? true : undefined,
    });
    return { id: item.id, serial: item.serial };
  });
}

const updateItemInput = z.object({
  itemId: idSchema,
  name: requiredTextSchema(120).optional(),
  kind: textSchema(60).optional(),
  unitValue: z.string().trim().max(40).optional(),
  currency: z.enum(FUND_CURRENCIES).nullable().optional(),
  source: z.enum(EQUIPMENT_SOURCES).optional(),
  sourceNote: textSchema(200).optional(),
  notes: textSchema(2000).optional(),
  /** The store's only line: correcting where its serial starts. */
  serial: serialSchema,
});

/**
 * Corrects a line's details: its name, kind, value, source and notes. What it
 * came with, in what condition and when never change: what leaves is a
 * movement, what was entered wrong is cancelled and entered again.
 */
export async function updateEquipmentItem(actor: Actor, input: z.input<typeof updateItemInput>) {
  const { itemId, serial, unitValue, currency, ...rest } = parseInput(updateItemInput, input);
  return inTransaction(async (tx) => {
    const before = await itemToChange(tx, actor, itemId);
    const value = unitValue !== undefined ? parseValue(unitValue, currency ?? null) : {};
    if (serial !== null && serial !== before.serial && (await tx.equipmentItem.count({ where: { ...placeColumns(before), id: { not: itemId } } }))) {
      fail("EQUIPMENT_NUMBER_FIXED");
    }
    const next = { ...rest, ...value, ...(serial !== null ? { serial } : {}) };
    const compare = (o: Record<string, unknown>) => ({ ...o, unitValue: o.unitValue == null ? null : toCents(o.unitValue as string) });
    const fields = changedFields(compare(before), compare({ ...before, ...next }), Object.keys(next));
    if (!fields.length) return { changed: false };
    await tx.equipmentItem.update({ where: { id: itemId }, data: { ...next, updatedById: actor.userId } });
    await auditTx(tx, actor, "equipment.item.update", { resource: "equipment-item", id: itemId }, {
      fields: fields.join(","),
      ...(fields.includes("serial") ? { from: before.serial, to: serial! } : {}),
    });
    return { changed: true };
  });
}

const cancelInput = z.object({ id: idSchema, reason: requiredTextSchema(500) });

/** Cancels a line entered by mistake, while nothing happened to it and no stocktake saw it. It stays, struck through, with its serial. */
export async function cancelEquipmentItem(actor: Actor, input: z.input<typeof cancelInput>) {
  const { id, reason } = parseInput(cancelInput, input);
  return inTransaction(async (tx) => {
    const item = await itemToChange(tx, actor, id);
    if (await tx.equipmentMovement.count({ where: { toItemId: id, cancelledAt: null } })) fail("EQUIPMENT_ITEM_MADE");
    await tx.equipmentItem.update({
      where: { id },
      data: { cancelledAt: new Date(), cancelledById: actor.userId, cancelReason: reason, updatedById: actor.userId },
    });
    await auditTx(tx, actor, "equipment.item.cancel", { resource: "equipment-item", id }, { ...placeMeta(item), ...itemMeta(item) });
    return { changed: true };
  });
}

// =============================================================== movements

const movementBase = {
  itemId: idSchema,
  quantity: quantitySchema,
  date: dateSchema,
  note: textSchema(1000).default(""),
};
const movementInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("LEFT"), ...movementBase, reason: z.enum(LEAVE_REASONS) }),
  z.object({ kind: z.literal("MOVED"), ...movementBase, to: placeKeySchema }),
  z.object({ kind: z.literal("CONDITION"), ...movementBase, condition: z.enum(EQUIPMENT_CONDITIONS) }),
]);

/** A new line holding what a movement took out of `from`: the same thing, in `place`, of `condition`. */
async function madeLine(tx: Tx, actor: Actor, from: EquipmentItem, place: PlaceIds, quantity: number, date: Date, condition: EquipmentConditionKey) {
  return tx.equipmentItem.create({
    data: {
      ...placeColumns(place),
      date,
      name: from.name,
      kind: from.kind,
      quantity,
      condition,
      unitValue: from.unitValue,
      currency: from.currency,
      source: from.source,
      sourceNote: from.sourceNote,
      fromItemId: from.id,
      createdById: actor.userId,
    },
    select: { id: true, serial: true },
  });
}

/** Checks a movement out of `item` against what it holds in the store now. */
async function checkOut(tx: Tx, item: EquipmentItem, quantity: number, date: Date) {
  if (date < item.date) fail("EQUIPMENT_BEFORE_ITEM", { fields: ["date"] });
  await notStocktaken(tx, item, date);
  const holding = (await holdingsOf(tx, [item.id])).get(item.id);
  if (!holding || quantity > available(holding)) fail("EQUIPMENT_NOT_ENOUGH", { fields: ["quantity"] });
}

/**
 * What leaves a line: out of the troop (تلف، فقدان، إهداء، أخرى), moved to
 * another store of the troop (recorded in both at once), or part of it into
 * a new line of another condition here. Only what is in the store: what is
 * lent comes back first.
 */
export async function recordEquipmentMovement(actor: Actor, input: z.input<typeof movementInput>) {
  const data = parseInput(movementInput, input);
  noFuture(data.date);
  if (data.kind === "LEFT" && data.reason === "OTHER" && !data.note) fail("INVALID_INPUT", { fields: ["note"] });
  return inTransaction(async (tx) => {
    const item = await itemToChange(tx, actor, data.itemId);
    await checkOut(tx, item, data.quantity, data.date);
    let made: { id: string; serial: number } | null = null;
    let to: RegisterPlace | null = null;
    if (data.kind === "MOVED") {
      to = await loadRegisterPlace(tx, data.to).catch(() => fail("EQUIPMENT_MOVE_TO", { fields: ["to"] }));
      if (!to.open || storeKey(to) === storeKey(item)) fail("EQUIPMENT_MOVE_TO", { fields: ["to"] });
      await notStocktaken(tx, to, data.date);
      made = await madeLine(tx, actor, item, to, data.quantity, data.date, item.condition);
    } else if (data.kind === "CONDITION") {
      if (data.condition === item.condition) fail("EQUIPMENT_SAME_CONDITION", { fields: ["condition"] });
      made = await madeLine(tx, actor, item, item, data.quantity, data.date, data.condition);
    }
    const movement = await tx.equipmentMovement.create({
      data: {
        itemId: item.id,
        kind: data.kind,
        quantity: data.quantity,
        date: data.date,
        reason: data.kind === "LEFT" ? data.reason : null,
        toItemId: made?.id ?? null,
        note: data.note,
        createdById: actor.userId,
      },
      select: { id: true },
    });
    await auditTx(tx, actor, "equipment.movement.create", { resource: "equipment-movement", id: movement.id }, {
      ...placeMeta(item),
      item: item.id,
      serial: item.serial,
      kind: data.kind,
      quantity: data.quantity,
      date: isoDay(data.date),
      reason: data.kind === "LEFT" ? data.reason : undefined,
      condition: data.kind === "CONDITION" ? data.condition : undefined,
      toLevel: to?.level,
      toUnitId: to?.unitId ?? undefined,
      toGroupId: to?.groupId ?? undefined,
      made: made?.id,
    });
    return { id: movement.id, made: made && { id: made.id, serial: made.serial, place: to ? to.key : registerPlaceKey(item) } };
  });
}

/**
 * Cancels a movement recorded by mistake, and the line it made with it, while
 * nothing happened to that line and no stocktake came after (in either
 * store). Not one a stocktake found: that is corrected by a new movement.
 */
export async function cancelEquipmentMovement(actor: Actor, input: z.input<typeof cancelInput>) {
  const { id, reason } = parseInput(cancelInput, input);
  return inTransaction(async (tx) => {
    const movement = await tx.equipmentMovement.findUnique({ where: { id } });
    if (!movement) fail("EQUIPMENT_MOVEMENT_NOT_FOUND");
    const item = await itemToChange(tx, actor, movement.itemId, { evenCancelled: true });
    if (movement.cancelledAt) fail("EQUIPMENT_MOVEMENT_FIXED");
    if (movement.stocktakeLineId) fail("EQUIPMENT_MOVEMENT_STOCKTAKE");
    const now = new Date();
    await tx.equipmentMovement.update({ where: { id }, data: { cancelledAt: now, cancelledById: actor.userId, cancelReason: reason } });
    if (movement.toItemId) {
      await tx.equipmentItem.update({
        where: { id: movement.toItemId },
        data: { cancelledAt: now, cancelledById: actor.userId, cancelReason: reason, updatedById: actor.userId },
      });
    }
    await auditTx(tx, actor, "equipment.movement.cancel", { resource: "equipment-movement", id }, {
      ...placeMeta(item),
      item: item.id,
      kind: movement.kind,
      quantity: movement.quantity,
      made: movement.toItemId ?? undefined,
    });
    return { changed: true };
  });
}

// =================================================================== loans

const loanInput = z.object({
  place: placeKeySchema,
  borrowerKind: z.enum(BORROWER_KINDS),
  memberId: idSchema.nullable().default(null),
  borrowerPlace: placeKeySchema.nullable().default(null),
  borrowerName: textSchema(120).default(""),
  lentOn: dateSchema,
  dueOn: dateSchema,
  notes: textSchema(2000).default(""),
  lines: z.array(z.object({ itemId: idSchema, quantity: quantitySchema })).min(1).max(200),
});

/** The borrower's columns, checked: a member of the store's level, another open level of the troop, or a name. */
async function borrowerColumns(tx: Tx, place: RegisterPlace, data: z.output<typeof loanInput>) {
  const none = { memberId: null, borrowerLevel: null, borrowerUnitId: null, borrowerGroupId: null, borrowerName: "" };
  if (data.borrowerKind === "MEMBER") {
    if (!data.memberId) fail("EQUIPMENT_BORROWER", { fields: ["memberId"] });
    const members = await lendableMembers(tx, place, data.lentOn > beirutToday() ? beirutToday() : data.lentOn);
    if (!members.some((m) => m.id === data.memberId)) fail("EQUIPMENT_BORROWER", { fields: ["memberId"] });
    return { ...none, memberId: data.memberId };
  }
  if (data.borrowerKind === "PLACE") {
    if (!data.borrowerPlace) fail("EQUIPMENT_BORROWER", { fields: ["borrowerPlace"] });
    const to = await loadRegisterPlace(tx, data.borrowerPlace).catch(() => fail("EQUIPMENT_BORROWER", { fields: ["borrowerPlace"] }));
    if (!to.open || storeKey(to) === storeKey(place)) fail("EQUIPMENT_BORROWER", { fields: ["borrowerPlace"] });
    return { ...none, borrowerLevel: to.level, borrowerUnitId: to.unitId, borrowerGroupId: to.groupId };
  }
  if (!data.borrowerName) fail("EQUIPMENT_BORROWER", { fields: ["borrowerName"] });
  return { ...none, borrowerName: data.borrowerName };
}

/** Lends some of a store's lines, in the condition they are in, until a day. */
export async function createEquipmentLoan(actor: Actor, input: z.input<typeof loanInput>) {
  const data = parseInput(loanInput, input);
  noFuture(data.lentOn, "lentOn");
  if (data.dueOn < data.lentOn) fail("EQUIPMENT_DUE", { fields: ["dueOn"] });
  if (new Set(data.lines.map((l) => l.itemId)).size !== data.lines.length) fail("INVALID_INPUT", { fields: ["lines"] });
  return inTransaction(async (tx) => {
    const place = await openStore(tx, actor, data.place);
    await notStocktaken(tx, place, data.lentOn, "lentOn");
    const borrower = await borrowerColumns(tx, place, data);
    const items = await tx.equipmentItem.findMany({ where: { id: { in: data.lines.map((l) => l.itemId) }, ...placeColumns(place), cancelledAt: null } });
    if (items.length !== data.lines.length) fail("EQUIPMENT_ITEM_NOT_FOUND");
    if (items.some((i) => i.date > data.lentOn)) fail("EQUIPMENT_BEFORE_ITEM", { fields: ["lentOn"] });
    const holdings = await holdingsOf(tx, items.map((i) => i.id));
    data.lines.forEach((l, n) => {
      const h = holdings.get(l.itemId);
      if (!h || l.quantity > available(h)) fail("EQUIPMENT_NOT_ENOUGH", { fields: [`lines.${n}.quantity`] });
    });
    const loan = await tx.equipmentLoan.create({
      data: { ...placeColumns(place), borrowerKind: data.borrowerKind, ...borrower, lentOn: data.lentOn, dueOn: data.dueOn, notes: data.notes, createdById: actor.userId },
      select: { id: true, serial: true },
    });
    for (const l of data.lines) {
      const item = items.find((i) => i.id === l.itemId)!;
      await tx.equipmentLoanItem.create({ data: { loanId: loan.id, itemId: l.itemId, quantity: l.quantity, condition: item.condition } });
    }
    await auditTx(tx, actor, "equipment.loan.create", { resource: "equipment-loan", id: loan.id }, {
      ...placeMeta(place),
      serial: loan.serial,
      borrower: data.borrowerKind,
      member: borrower.memberId ?? undefined,
      lentOn: isoDay(data.lentOn),
      dueOn: isoDay(data.dueOn),
      lines: data.lines.length,
      quantity: data.lines.reduce((s, l) => s + l.quantity, 0),
    });
    return { id: loan.id, serial: loan.serial };
  });
}

/** A loan for someone who keeps its store. */
async function loanToChange(tx: Tx, actor: Actor, loanId: string) {
  const grants = await actorGrants(tx, actor);
  const loan = await tx.equipmentLoan.findUnique({ where: { id: loanId }, include: { items: true } });
  if (!loan) fail("EQUIPMENT_LOAN_NOT_FOUND");
  if (!keepsStore(grants, loan)) fail(readsStore(grants, loan) ? "FORBIDDEN" : "EQUIPMENT_LOAN_NOT_FOUND");
  if (loan.cancelledAt) fail("EQUIPMENT_LOAN_CANCELLED");
  return loan;
}

const updateLoanInput = z.object({ loanId: idSchema, dueOn: dateSchema.optional(), notes: textSchema(2000).optional() });

/** Extends when a loan should come back, or corrects its notes. To whom and from when stay. */
export async function updateEquipmentLoan(actor: Actor, input: z.input<typeof updateLoanInput>) {
  const { loanId, ...next } = parseInput(updateLoanInput, input);
  return inTransaction(async (tx) => {
    const before = await loanToChange(tx, actor, loanId);
    if (next.dueOn && next.dueOn < before.lentOn) fail("EQUIPMENT_DUE", { fields: ["dueOn"] });
    const fields = changedFields(before, { ...before, ...next }, Object.keys(next));
    if (!fields.length) return { changed: false };
    await tx.equipmentLoan.update({ where: { id: loanId }, data: { ...next, updatedById: actor.userId } });
    await auditTx(tx, actor, "equipment.loan.update", { resource: "equipment-loan", id: loanId }, {
      fields: fields.join(","),
      ...(next.dueOn ? { dueOn: isoDay(next.dueOn) } : {}),
    });
    return { changed: true };
  });
}

/** Cancels a loan recorded by mistake, while nothing came back and no stocktake came after. */
export async function cancelEquipmentLoan(actor: Actor, input: z.input<typeof cancelInput>) {
  const { id, reason } = parseInput(cancelInput, input);
  return inTransaction(async (tx) => {
    const loan = await loanToChange(tx, actor, id);
    if (loan.items.some((i) => i.returnedOn)) fail("EQUIPMENT_LOAN_RETURNED");
    await tx.equipmentLoan.update({ where: { id }, data: { cancelledAt: new Date(), cancelledById: actor.userId, cancelReason: reason, updatedById: actor.userId } });
    await auditTx(tx, actor, "equipment.loan.cancel", { resource: "equipment-loan", id }, { ...placeMeta(loan), serial: loan.serial });
    return { changed: true };
  });
}

const returnInput = z.object({
  loanId: idSchema,
  returnedOn: dateSchema,
  lines: z
    .array(
      z.object({
        loanItemId: idSchema,
        returnedQuantity: z.number().int().min(0).max(MAX_QUANTITY),
        returnCondition: z.enum(EQUIPMENT_CONDITIONS).nullable().default(null),
        note: textSchema(1000).default(""),
      }),
    )
    .min(1)
    .max(200),
});

/**
 * Records what came back of a loan's lines, each once: how many (the rest is
 * lost through the loan) and in what condition. What came back in another
 * condition becomes a line of that condition, as a change of condition.
 */
export async function returnEquipment(actor: Actor, input: z.input<typeof returnInput>) {
  const data = parseInput(returnInput, input);
  noFuture(data.returnedOn, "returnedOn");
  if (new Set(data.lines.map((l) => l.loanItemId)).size !== data.lines.length) fail("INVALID_INPUT", { fields: ["lines"] });
  return inTransaction(async (tx) => {
    const loan = await loanToChange(tx, actor, data.loanId);
    if (data.returnedOn < loan.lentOn) fail("EQUIPMENT_RETURN_EARLY", { fields: ["returnedOn"] });
    await notStocktaken(tx, loan, data.returnedOn, "returnedOn");
    const now = new Date();
    let lost = 0;
    const changed: { line: (typeof loan.items)[number]; condition: EquipmentConditionKey; quantity: number }[] = [];
    for (const [n, l] of data.lines.entries()) {
      const line = loan.items.find((i) => i.id === l.loanItemId);
      if (!line) fail("EQUIPMENT_LOAN_NOT_FOUND");
      if (line.returnedOn) fail("EQUIPMENT_LOAN_ITEM_FIXED");
      if (l.returnedQuantity > line.quantity || (l.returnedQuantity > 0) !== (l.returnCondition !== null)) {
        fail("EQUIPMENT_RETURN_COUNT", { fields: [`lines.${n}.returnedQuantity`] });
      }
      await tx.equipmentLoanItem.update({
        where: { id: line.id },
        data: {
          returnedOn: data.returnedOn,
          returnedQuantity: l.returnedQuantity,
          returnCondition: l.returnCondition,
          returnNote: l.note,
          returnedById: actor.userId,
          returnedAt: now,
        },
      });
      lost += line.quantity - l.returnedQuantity;
      if (l.returnCondition && l.returnCondition !== line.condition) changed.push({ line, condition: l.returnCondition, quantity: l.returnedQuantity });
    }
    for (const c of changed) {
      const item = await tx.equipmentItem.findUniqueOrThrow({ where: { id: c.line.itemId } });
      const made = await madeLine(tx, actor, item, item, c.quantity, data.returnedOn, c.condition);
      await tx.equipmentMovement.create({
        data: {
          itemId: item.id,
          kind: "CONDITION",
          quantity: c.quantity,
          date: data.returnedOn,
          toItemId: made.id,
          note: `رجع من الإعارة ${loan.serial}`,
          createdById: actor.userId,
        },
      });
    }
    await auditTx(tx, actor, "equipment.loan.return", { resource: "equipment-loan", id: loan.id }, {
      ...placeMeta(loan),
      serial: loan.serial,
      returnedOn: isoDay(data.returnedOn),
      lines: data.lines.length,
      lost: lost || undefined,
      conditions: changed.length || undefined,
    });
    return { changed: true, lost, conditions: changed.length };
  });
}

// ============================================================== stocktakes

const stocktakeInput = z.object({
  place: placeKeySchema,
  note: textSchema(2000).default(""),
  lines: z
    .array(
      z.object({
        itemId: idSchema,
        /** What the page showed: in the store, out on loan, the condition. The database compares them with now. */
        expected: z.number().int().min(0).max(MAX_QUANTITY),
        onLoan: z.number().int().min(0).max(MAX_QUANTITY),
        condition: z.enum(EQUIPMENT_CONDITIONS),
        counted: z.number().int().min(0).max(MAX_QUANTITY),
        conditionFound: z.enum(EQUIPMENT_CONDITIONS),
        note: textSchema(500).default(""),
      }),
    )
    .max(5000),
});

/**
 * The month's report, a stocktake (الجرد), recorded on its day and never
 * changed: every line the store holds, counted. What was not found leaves
 * its line; what was found in another condition becomes a line of that
 * condition. Lent items are listed, not counted.
 */
export async function recordStocktake(actor: Actor, input: z.input<typeof stocktakeInput>) {
  const data = parseInput(stocktakeInput, input);
  if (new Set(data.lines.map((l) => l.itemId)).size !== data.lines.length) fail("INVALID_INPUT", { fields: ["lines"] });
  data.lines.forEach((l, n) => {
    if (l.counted > l.expected) fail("EQUIPMENT_STOCKTAKE_COUNT", { fields: [`lines.${n}.counted`] });
  });
  return inTransaction(async (tx) => {
    const place = await openStore(tx, actor, data.place);
    const today = beirutToday();
    const last = await lastStocktake(tx, place);
    if (last && last.date >= today) fail("EQUIPMENT_STOCKTAKE_ORDER");
    const held = [...(await storeHoldings(tx, place)).entries()].filter(([, h]) => h.held > 0).map(([id]) => id);
    const posted = new Set(data.lines.map((l) => l.itemId));
    if (held.some((id) => !posted.has(id))) fail("EQUIPMENT_STOCKTAKE_INCOMPLETE");
    const stocktake = await tx.equipmentStocktake.create({
      data: { ...placeColumns(place), date: today, note: data.note, createdById: actor.userId },
      select: { id: true, date: true },
    });
    if (data.lines.length) {
      await tx.equipmentStocktakeLine.createMany({
        data: data.lines.map((l) => ({
          stocktakeId: stocktake.id,
          itemId: l.itemId,
          expected: l.expected,
          onLoan: l.onLoan,
          condition: l.condition,
          counted: l.counted,
          conditionFound: l.counted > 0 ? l.conditionFound : l.condition,
          note: l.note,
        })),
      });
    }
    const changed = data.lines.filter((l) => l.counted > 0 && l.conditionFound !== l.condition);
    if (changed.length) {
      const [lines, items] = await Promise.all([
        tx.equipmentStocktakeLine.findMany({ where: { stocktakeId: stocktake.id, itemId: { in: changed.map((c) => c.itemId) } }, select: { id: true, itemId: true } }),
        tx.equipmentItem.findMany({ where: { id: { in: changed.map((c) => c.itemId) } } }),
      ]);
      for (const c of changed) {
        const item = items.find((i) => i.id === c.itemId)!;
        const made = await madeLine(tx, actor, item, item, c.counted, stocktake.date, c.conditionFound);
        await tx.equipmentMovement.create({
          data: {
            itemId: item.id,
            kind: "CONDITION",
            quantity: c.counted,
            date: stocktake.date,
            toItemId: made.id,
            stocktakeLineId: lines.find((l) => l.itemId === c.itemId)!.id,
            note: "",
            createdById: actor.userId,
          },
        });
      }
    }
    await auditTx(tx, actor, "equipment.stocktake", { resource: "equipment-stocktake", id: stocktake.id }, {
      ...placeMeta(place),
      date: isoDay(stocktake.date),
      lines: data.lines.length,
      missing: data.lines.reduce((s, l) => s + (l.expected - l.counted), 0) || undefined,
      conditions: changed.length || undefined,
    });
    return { id: stocktake.id };
  });
}
