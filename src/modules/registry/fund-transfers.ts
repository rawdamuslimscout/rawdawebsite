import { z } from "zod";
import { beirutToday } from "@/lib/beirut-day";
import { actorGrants, type Actor } from "./access";
import { auditTx, dateSchema, idSchema, inTransaction, isoDay, parseInput, requiredTextSchema, textSchema, type Tx } from "./common";
import { mayHandOver } from "./dues-rules";
import { fail } from "./errors";
import { centsToDecimal, FUND_CURRENCIES, parseAmount } from "./fund-rules";
import { keepsFund, noFuture, notAudited, openFund, readsFund } from "./funds";
import { loadRegisterPlace, placeColumns, type PlaceIds } from "./register-places";
import { registerPlaceKey } from "./register-rules";

/**
 * Handing money from one fund to another, تسليم (increment 12c2; 12-offices.md
 * §7, §22, D122): what a unit collected for the troop, or what the troop gives
 * a unit for its activity. The giver's treasurer records it, and it leaves
 * their book at once; the receiver's treasurer receives it, and it enters
 * theirs. Each book is written by its own keeper. Until received, the giver
 * may cancel it; once received, a correction is a handover back.
 */

export const fromPlace = (t: { fromLevel: PlaceIds["level"]; fromUnitId: string | null; fromGroupId: string | null }): PlaceIds => ({
  level: t.fromLevel,
  unitId: t.fromUnitId,
  groupId: t.fromGroupId,
});
export const toPlace = (t: { toLevel: PlaceIds["level"]; toUnitId: string | null; toGroupId: string | null }): PlaceIds => ({
  level: t.toLevel,
  unitId: t.toUnitId,
  groupId: t.toGroupId,
});

const transferMeta = (t: { from: PlaceIds; to: PlaceIds; currency: string; amount: { toString(): string } | string }) => ({
  fromLevel: t.from.level,
  fromUnitId: t.from.unitId ?? undefined,
  fromGroupId: t.from.groupId ?? undefined,
  toLevel: t.to.level,
  toUnitId: t.to.unitId ?? undefined,
  toGroupId: t.to.groupId ?? undefined,
  currency: t.currency,
  amount: t.amount.toString(),
});

const sendInput = z.object({
  from: z.string().trim().min(1).max(80),
  to: z.string().trim().min(1).max(80),
  date: dateSchema,
  amount: z.string().trim().min(1).max(40),
  currency: z.enum(FUND_CURRENCIES),
  /** The dues it hands over: a plan of the receiving fund. */
  planId: idSchema.nullable().default(null),
  note: textSchema(500).default(""),
});

/** The giver's treasurer hands money to another fund of the branch: it leaves their book now. */
export async function sendFundTransfer(actor: Actor, input: z.input<typeof sendInput>) {
  const data = parseInput(sendInput, input);
  const cents = parseAmount(data.amount, data.currency);
  if (cents === null) fail("FUND_AMOUNT", { fields: ["amount"] });
  noFuture(data.date);
  return inTransaction(async (tx) => {
    const from = await openFund(tx, actor, data.from);
    const to = await loadRegisterPlace(tx, data.to);
    if (!mayHandOver(from, to)) fail("FUND_TRANSFER_TO", { fields: ["to"] });
    if (!to.open) fail("FUND_CLOSED", { fields: ["to"] });
    await notAudited(tx, from, data.date);
    let planName = "";
    if (data.planId) {
      const plan = await tx.duesPlan.findUnique({ where: { id: data.planId }, select: { name: true, level: true, unitId: true, groupId: true } });
      if (!plan || plan.level !== to.level || plan.unitId !== to.unitId || plan.groupId !== to.groupId) fail("FUND_TRANSFER_PLAN", { fields: ["planId"] });
      planName = plan.name;
    }
    const amount = centsToDecimal(cents);
    const out = await tx.fundEntry.create({
      data: {
        ...placeColumns(from),
        date: data.date,
        direction: "OUT",
        amount,
        currency: data.currency,
        kind: "TRANSFER",
        description: `تسليم إلى صندوق ${to.title}${planName ? `: اشتراكات «${planName}»` : ""}`.slice(0, 300),
        notes: data.note,
        createdById: actor.userId,
      },
      select: { id: true, serial: true },
    });
    const transfer = await tx.fundTransfer.create({
      data: {
        fromLevel: from.level,
        fromUnitId: from.unitId,
        fromGroupId: from.groupId,
        toLevel: to.level,
        toUnitId: to.unitId,
        toGroupId: to.groupId,
        amount,
        currency: data.currency,
        planId: data.planId,
        note: data.note,
        outEntryId: out.id,
        createdById: actor.userId,
      },
      select: { id: true },
    });
    await auditTx(tx, actor, "fund.transfer.send", { resource: "fund-transfer", id: transfer.id }, {
      ...transferMeta({ from, to, currency: data.currency, amount }),
      date: isoDay(data.date),
      plan: data.planId ?? undefined,
      entry: out.id,
      serial: out.serial,
    });
    // The id is the entry's: the form goes on to its page.
    return { id: out.id, transferId: transfer.id, serial: out.serial };
  });
}

/** A handover still waiting, for the keeper of one of its sides. */
async function waitingTransfer(tx: Tx, actor: Actor, transferId: string, side: "from" | "to") {
  const grants = await actorGrants(tx, actor);
  const t = await tx.fundTransfer.findUnique({ where: { id: transferId }, include: { outEntry: { select: { date: true, serial: true } } } });
  if (!t) fail("FUND_TRANSFER_NOT_FOUND");
  const mine = side === "from" ? fromPlace(t) : toPlace(t);
  if (!keepsFund(grants, mine)) {
    const seen = readsFund(grants, fromPlace(t)) || readsFund(grants, toPlace(t));
    fail(seen ? "FORBIDDEN" : "FUND_TRANSFER_NOT_FOUND");
  }
  if (t.receivedAt || t.cancelledAt) fail("FUND_TRANSFER_DONE");
  return t;
}

const receiveInput = z.object({ transferId: idSchema, date: dateSchema });

/** The receiver's treasurer counts it and receives it: it enters their book that day. */
export async function receiveFundTransfer(actor: Actor, input: z.input<typeof receiveInput>) {
  const data = parseInput(receiveInput, input);
  return inTransaction(async (tx) => {
    const t = await waitingTransfer(tx, actor, data.transferId, "to");
    const from = await loadRegisterPlace(tx, registerPlaceKey(fromPlace(t)));
    const to = await loadRegisterPlace(tx, registerPlaceKey(toPlace(t)));
    if (!to.open) fail("FUND_CLOSED");
    if (data.date < t.outEntry.date || data.date > beirutToday()) fail("FUND_TRANSFER_DATE", { fields: ["date"] });
    await notAudited(tx, to, data.date);
    const plan = t.planId ? await tx.duesPlan.findUnique({ where: { id: t.planId }, select: { name: true } }) : null;
    const entry = await tx.fundEntry.create({
      data: {
        ...placeColumns(to),
        date: data.date,
        direction: "IN",
        amount: t.amount,
        currency: t.currency,
        kind: "TRANSFER",
        description: `استلام من صندوق ${from.title}${plan ? `: اشتراكات «${plan.name}»` : ""}`.slice(0, 300),
        notes: t.note,
        createdById: actor.userId,
      },
      select: { id: true, serial: true },
    });
    await tx.fundTransfer.update({ where: { id: t.id }, data: { inEntryId: entry.id, receivedById: actor.userId, receivedAt: new Date() } });
    await auditTx(tx, actor, "fund.transfer.receive", { resource: "fund-transfer", id: t.id }, {
      ...transferMeta({ from: fromPlace(t), to: toPlace(t), currency: t.currency, amount: t.amount }),
      date: isoDay(data.date),
      entry: entry.id,
      serial: entry.serial,
    });
    return { serial: entry.serial };
  });
}

const cancelInput = z.object({ transferId: idSchema, reason: requiredTextSchema(500) });

/** The giver's treasurer takes back a handover not yet received: its entry is cancelled with it, both kept. */
export async function cancelFundTransfer(actor: Actor, input: z.input<typeof cancelInput>) {
  const data = parseInput(cancelInput, input);
  return inTransaction(async (tx) => {
    const t = await waitingTransfer(tx, actor, data.transferId, "from");
    await notAudited(tx, fromPlace(t), t.outEntry.date);
    await tx.fundTransfer.update({ where: { id: t.id }, data: { cancelledAt: new Date(), cancelledById: actor.userId, cancelReason: data.reason } });
    await tx.fundEntry.update({
      where: { id: t.outEntryId },
      data: { cancelledAt: new Date(), cancelledById: actor.userId, cancelReason: `أُلغي التسليم: ${data.reason}`.slice(0, 500), updatedById: actor.userId },
    });
    await auditTx(tx, actor, "fund.transfer.cancel", { resource: "fund-transfer", id: t.id }, {
      ...transferMeta({ from: fromPlace(t), to: toPlace(t), currency: t.currency, amount: t.amount }),
      entry: t.outEntryId,
      serial: t.outEntry.serial,
    });
    return { changed: true };
  });
}
