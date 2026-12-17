import type { DuesPlan, DuesPlanPlace, DuesRate, PositionLevel } from "@prisma/client";
import { z } from "zod";
import type { Grants } from "@/modules/access";
import { beirutToday } from "@/lib/beirut-day";
import { actorGrants, type Actor } from "./access";
import { auditTx, changedFields, dateSchema, idSchema, inTransaction, isoDay, parseInput, requiredTextSchema, textSchema, type Tx } from "./common";
import {
  AHEAD_DAYS,
  alone,
  baseCents,
  collectorsFor,
  collectorsOf,
  DUES_COLLECTORS,
  DUES_FREQUENCIES,
  dueCents,
  exemptionOn,
  FREE_FROM_MAX,
  FREE_FROM_MIN,
  MAX_COLLECTION,
  paidUntil,
  periodAt,
  rateFollows,
  siblingBasis,
  sitsInCouncil,
  validRateStart,
  type Appointment,
  type Basis,
  type Rate,
  type UnitStay,
} from "./dues-rules";
import { fail } from "./errors";
import { centsToDecimal, FUND_CURRENCIES, parseAmount, toCents, type FundCurrencyKey } from "./fund-rules";
import { keepsFund, noFuture, notAudited, openFund, readsFund } from "./funds";
import { addDays, ROCK_COUNCIL_FROM } from "./meeting-rules";
import { allUnitPlaces, placeColumns, placeMeta, type PlaceIds } from "./register-places";
import { parseRegisterPlace, registerPlaceKey } from "./register-rules";

/**
 * The dues, الاشتراكات (increment 12c2; 12-offices.md §7, §12, §22; D115
 * question 16, D122). A plan, kept by the treasurer of the fund it is for,
 * says from a date how often, how much and in which currency, who collects
 * and whom it concerns. Its collectors mark who paid; each collection is one
 * entry in the collector's book. The database holds to every rule here again
 * (migration 20261218120000_dues).
 *
 * Who may (no new permission, D122): the fund's keeper (`funds.manage` there)
 * keeps its plans and their exemptions; a collector's keeper records and
 * cancels what was paid there. A plan is read where its fund is read, and its
 * grid at a collector's place where that place's fund is read.
 */

// ================================================================= places

export const planPlace = (plan: { level: PositionLevel; unitId: string | null; groupId: string | null }): PlaceIds => ({
  level: plan.level,
  unitId: plan.unitId,
  groupId: plan.groupId,
});

/** Whether the reader reads the plan's grid at a place: that place's fund, or the plan's own. */
export const readsPlanAt = (grants: Grants, plan: PlaceIds, place: PlaceIds) => readsFund(grants, place) || readsFund(grants, plan);

/** Whether the reader reads the exemptions' notes (§12): the plan's fund's readers, and the collector's keeper. */
export const readsExemptionNotes = (grants: Grants, plan: PlaceIds, place: PlaceIds) => readsFund(grants, plan) || keepsFund(grants, place);

/** A plan, for its fund's keeper; a reader is refused, anyone else learns nothing. */
async function planToKeep(tx: Tx, actor: Actor, planId: string) {
  const grants = await actorGrants(tx, actor);
  const plan = await tx.duesPlan.findUnique({ where: { id: planId }, include: { rates: { orderBy: { startDate: "asc" } }, places: true } });
  if (!plan) fail("DUES_PLAN_NOT_FOUND");
  if (!keepsFund(grants, plan)) fail(readsFund(grants, plan) ? "FORBIDDEN" : "DUES_PLAN_NOT_FOUND");
  return { grants, plan };
}

const centsOrNull = (v: { toString(): string } | null) => (v === null ? null : toCents(v));

export const toRates = (rates: readonly DuesRate[]): Rate[] =>
  rates.map((r) => ({
    startDate: r.startDate,
    frequency: r.frequency,
    amount: toCents(r.amount),
    currency: r.currency,
    siblingAmount: centsOrNull(r.siblingAmount),
    councilAmount: centsOrNull(r.councilAmount),
    councilSiblingAmount: centsOrNull(r.councilSiblingAmount),
    siblingsFreeFrom: r.siblingsFreeFrom,
    councilSiblingsFreeFrom: r.councilSiblingsFreeFrom,
  }));

/**
 * Whom a plan concerns, from the form's keys («unit-…», «group-…»): units or
 * groups under its fund, a group dropped when its whole unit is chosen. A
 * group's plan concerns the group.
 */
async function concernedPlaces(tx: Tx, fund: PlaceIds, keys: readonly string[]) {
  if (fund.level === "GROUP") return [{ unitId: fund.unitId!, groupId: fund.groupId }];
  const units = new Set<string>();
  const groups = new Map<string, string>();
  for (const key of new Set(keys)) {
    const ref = parseRegisterPlace(key);
    if (!ref || ref.level === "TROOP") fail("DUES_PLACE", { fields: ["places"] });
    if (ref.level === "UNIT") {
      const unit = await tx.orgNode.findFirst({ where: { id: ref.unitId, kind: "unit" }, select: { id: true } });
      if (!unit || (fund.level === "UNIT" && unit.id !== fund.unitId)) fail("DUES_PLACE", { fields: ["places"] });
      units.add(unit.id);
    } else {
      const group = await tx.scoutGroup.findUnique({ where: { id: ref.groupId }, select: { id: true, unitId: true } });
      if (!group || (fund.level === "UNIT" && group.unitId !== fund.unitId)) fail("DUES_PLACE", { fields: ["places"] });
      groups.set(group.id, group.unitId);
    }
  }
  const out = [
    ...[...units].map((unitId) => ({ unitId, groupId: null as string | null })),
    ...[...groups].filter(([, unitId]) => !units.has(unitId)).map(([groupId, unitId]) => ({ unitId, groupId: groupId as string | null })),
  ];
  if (!out.length) fail("DUES_PLACES_REQUIRED", { fields: ["places"] });
  return out;
}

// ============================================================ a plan's rate

const amountSchema = z.string().trim().min(1).max(40);
/** An option's amount, as typed; empty: none. */
const optionalAmountSchema = z.string().trim().max(40).default("");
const freeFromSchema = z.number().int().min(FREE_FROM_MIN).max(FREE_FROM_MAX).nullable().default(null);

const rateInput = {
  /** Its first day. */
  start: dateSchema,
  frequency: z.enum(DUES_FREQUENCIES),
  /** As typed: «15», «150,000». */
  amount: amountSchema,
  currency: z.enum(FUND_CURRENCIES),
  /** The siblings' and the councils' options (D122), each optional. */
  siblingAmount: optionalAmountSchema,
  councilAmount: optionalAmountSchema,
  councilSiblingAmount: optionalAmountSchema,
  siblingsFreeFrom: freeFromSchema,
  councilSiblingsFreeFrom: freeFromSchema,
};

type RateFields = {
  start: Date;
  frequency: (typeof DUES_FREQUENCIES)[number];
  amount: string;
  currency: FundCurrencyKey;
  siblingAmount: string;
  councilAmount: string;
  councilSiblingAmount: string;
  siblingsFreeFrom: number | null;
  councilSiblingsFreeFrom: number | null;
};

function rateData(data: RateFields) {
  const cents = parseAmount(data.amount, data.currency);
  if (cents === null) fail("FUND_AMOUNT", { fields: ["amount"] });
  if (!validRateStart(data.start, data.frequency)) fail("DUES_RATE_START", { fields: ["start"] });
  const option = (field: "siblingAmount" | "councilAmount" | "councilSiblingAmount") => {
    if (!data[field]) return null;
    const v = parseAmount(data[field], data.currency);
    if (v === null) fail("FUND_AMOUNT", { fields: [field] });
    return centsToDecimal(v);
  };
  const councilAmount = option("councilAmount");
  const councilSiblingAmount = option("councilSiblingAmount");
  if (councilSiblingAmount !== null && councilAmount === null) fail("DUES_COUNCIL_AMOUNT", { fields: ["councilAmount"] });
  return {
    startDate: data.start,
    frequency: data.frequency,
    amount: centsToDecimal(cents),
    currency: data.currency,
    siblingAmount: option("siblingAmount"),
    councilAmount,
    councilSiblingAmount,
    siblingsFreeFrom: data.siblingsFreeFrom,
    councilSiblingsFreeFrom: data.councilSiblingsFreeFrom,
  };
}

type Shown = { toString(): string } | string | null;
const rateMeta = (r: {
  startDate: Date;
  frequency: string;
  amount: Shown;
  currency: string;
  siblingAmount: Shown;
  councilAmount: Shown;
  councilSiblingAmount: Shown;
  siblingsFreeFrom: number | null;
  councilSiblingsFreeFrom: number | null;
}) => ({
  start: isoDay(r.startDate),
  frequency: r.frequency,
  currency: r.currency,
  amount: r.amount?.toString(),
  ...(r.siblingAmount !== null ? { siblingAmount: r.siblingAmount.toString() } : {}),
  ...(r.councilAmount !== null ? { councilAmount: r.councilAmount.toString() } : {}),
  ...(r.councilSiblingAmount !== null ? { councilSiblingAmount: r.councilSiblingAmount.toString() } : {}),
  ...(r.siblingsFreeFrom !== null ? { siblingsFreeFrom: r.siblingsFreeFrom } : {}),
  ...(r.councilSiblingsFreeFrom !== null ? { councilSiblingsFreeFrom: r.councilSiblingsFreeFrom } : {}),
});

// =================================================================== plans

/** The fields a form sent: one it doesn't show stays as it is. */
const defined = <T extends Record<string, unknown>>(data: T) =>
  Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) as { [K in keyof T]?: Exclude<T[K], undefined> };

const placeKeySchema = z.string().trim().min(1).max(80);

const createPlanInput = z.object({
  place: placeKeySchema,
  name: requiredTextSchema(120),
  collector: z.enum(DUES_COLLECTORS),
  notes: textSchema(1000).default(""),
  places: z.array(placeKeySchema).max(200).default([]),
  ...rateInput,
});

/** A new plan for the fund the reader keeps, with its first rate and whom it concerns. */
export async function createDuesPlan(actor: Actor, input: z.input<typeof createPlanInput>) {
  const data = parseInput(createPlanInput, input);
  const rate = rateData(data);
  return inTransaction(async (tx) => {
    const place = await openFund(tx, actor, data.place);
    if (!collectorsFor(place.level).includes(data.collector)) fail("INVALID_INPUT", { fields: ["collector"] });
    const places = await concernedPlaces(tx, place, data.places);
    const plan = await tx.duesPlan.create({
      data: {
        ...placeColumns(place),
        name: data.name,
        collector: data.collector,
        notes: data.notes,
        createdById: actor.userId,
        rates: { create: { ...rate, createdById: actor.userId } },
        places: { create: places.map((p) => ({ ...p, createdById: actor.userId })) },
      },
      select: { id: true },
    });
    await auditTx(tx, actor, "dues.plan.create", { resource: "dues-plan", id: plan.id }, {
      ...placeMeta(place),
      collector: data.collector,
      places: places.length,
      ...rateMeta(rate),
    });
    return { id: plan.id };
  });
}

const updatePlanInput = z.object({
  planId: idSchema,
  name: requiredTextSchema(120).optional(),
  notes: textSchema(1000).optional(),
  collector: z.enum(DUES_COLLECTORS).optional(),
  /** Stopped from that day: no period starts then or after. Null: running again. */
  endDate: dateSchema.nullable().optional(),
  places: z.array(placeKeySchema).max(200).optional(),
});

/** Renames a plan, changes its notes, whom it concerns, who collects (before any payment), or stops it. */
export async function updateDuesPlan(actor: Actor, input: z.input<typeof updatePlanInput>) {
  const { planId, places: placeKeys, ...given } = parseInput(updatePlanInput, input);
  const data = defined(given);
  return inTransaction(async (tx) => {
    const { plan } = await planToKeep(tx, actor, planId);
    const place = planPlace(plan);
    if (data.collector && !collectorsFor(place.level).includes(data.collector)) fail("INVALID_INPUT", { fields: ["collector"] });
    if (data.collector && data.collector !== plan.collector && (await tx.duesPayment.count({ where: { planId } }))) fail("DUES_COLLECTOR_FIXED");
    if (data.endDate) {
      const first = plan.rates.reduce((min, r) => (r.startDate < min ? r.startDate : min), plan.rates[0].startDate);
      const paidAfter = await tx.duesPayment.count({ where: { planId, cancelledAt: null, periodStart: { gte: data.endDate } } });
      if (data.endDate <= first || paidAfter) fail("DUES_END", { fields: ["endDate"] });
    }
    const fields = changedFields(plan, { ...plan, ...data }, Object.keys(data));
    let added = 0;
    let removed = 0;
    if (placeKeys) {
      const wanted = await concernedPlaces(tx, place, placeKeys);
      const same = (a: Pick<DuesPlanPlace, "unitId" | "groupId">, b: Pick<DuesPlanPlace, "unitId" | "groupId">) => a.unitId === b.unitId && a.groupId === b.groupId;
      const gone = plan.places.filter((p) => !wanted.some((w) => same(w, p)));
      const fresh = wanted.filter((w) => !plan.places.some((p) => same(w, p)));
      if (gone.length) await tx.duesPlanPlace.deleteMany({ where: { id: { in: gone.map((p) => p.id) } } });
      if (fresh.length) await tx.duesPlanPlace.createMany({ data: fresh.map((p) => ({ ...p, planId, createdById: actor.userId })) });
      added = fresh.length;
      removed = gone.length;
    }
    if (!fields.length && !added && !removed) return { changed: false };
    if (fields.length) await tx.duesPlan.update({ where: { id: planId }, data: { ...data, updatedById: actor.userId } });
    await auditTx(tx, actor, "dues.plan.update", { resource: "dues-plan", id: planId }, {
      fields: fields.join(",") || undefined,
      end: data.endDate !== undefined && fields.includes("endDate") ? (data.endDate ? isoDay(data.endDate) : null) : undefined,
      placesAdded: added || undefined,
      placesRemoved: removed || undefined,
    });
    return { changed: true };
  });
}

const addRateInput = z.object({ planId: idSchema, ...rateInput });

/** A new amount, period or currency from a day: what was paid before stays as it was. */
export async function addDuesRate(actor: Actor, input: z.input<typeof addRateInput>) {
  const data = parseInput(addRateInput, input);
  const rate = rateData(data);
  return inTransaction(async (tx) => {
    const { plan } = await planToKeep(tx, actor, data.planId);
    if (plan.rates.some((r) => r.startDate.getTime() === rate.startDate.getTime())) fail("DUES_RATE_TAKEN", { fields: ["start"] });
    if (plan.endDate && rate.startDate >= plan.endDate) fail("DUES_END", { fields: ["start"] });
    // After every paid period: they don't overlap, so after the latest's end.
    const last = await tx.duesPayment.findFirst({ where: { planId: plan.id, cancelledAt: null }, orderBy: { periodStart: "desc" }, select: { periodStart: true } });
    const until = paidUntil(toRates(plan.rates), last?.periodStart ?? null);
    if (until && rate.startDate < until) fail("DUES_RATE_PAID", { fields: ["start"] });
    // No year cut short, before it or after it.
    const before = plan.rates.filter((r) => r.startDate < rate.startDate).at(-1);
    const after = plan.rates.find((r) => r.startDate > rate.startDate);
    if ((before && !rateFollows(before, rate.startDate)) || (after && !rateFollows(rate, after.startDate))) fail("DUES_RATE_YEAR", { fields: ["start"] });
    const created = await tx.duesRate.create({ data: { ...rate, planId: plan.id, createdById: actor.userId }, select: { id: true } });
    await auditTx(tx, actor, "dues.rate.add", { resource: "dues-plan", id: plan.id }, { rate: created.id, ...rateMeta(rate) });
    return { id: created.id };
  });
}

const removeRateInput = z.object({ rateId: idSchema });

/** Takes back a rate added by mistake, while no period from its day on is paid. */
export async function removeDuesRate(actor: Actor, input: z.input<typeof removeRateInput>) {
  const { rateId } = parseInput(removeRateInput, input);
  return inTransaction(async (tx) => {
    const rate = await tx.duesRate.findUnique({ where: { id: rateId }, select: { planId: true } });
    if (!rate) fail("DUES_RATE_NOT_FOUND");
    const { plan } = await planToKeep(tx, actor, rate.planId);
    const removed = plan.rates.find((r) => r.id === rateId)!;
    if (plan.rates.length === 1) fail("DUES_RATE_LAST");
    if (await tx.duesPayment.count({ where: { planId: plan.id, cancelledAt: null, periodStart: { gte: removed.startDate } } })) fail("DUES_RATE_PAID");
    const before = plan.rates.filter((r) => r.startDate < removed.startDate).at(-1);
    const after = plan.rates.find((r) => r.startDate > removed.startDate);
    if (before && after && !rateFollows(before, after.startDate)) fail("DUES_RATE_YEAR");
    await tx.duesRate.delete({ where: { id: rateId } });
    await auditTx(tx, actor, "dues.rate.remove", { resource: "dues-plan", id: plan.id }, { rate: rateId, ...rateMeta(removed) });
    return { changed: true };
  });
}

// ============================================================== exemptions

const exemptionFields = {
  fromDate: dateSchema,
  untilDate: dateSchema.nullable().default(null),
  /** 100: exempted; less: the share taken off. */
  percent: z.number().int().min(1).max(100),
  note: textSchema(500).default(""),
};

const createExemptionInput = z.object({ planId: idSchema, memberId: idSchema, ...exemptionFields });

const exemptionMeta = (e: { planId: string; fromDate: Date; untilDate: Date | null; percent: number }) => ({
  plan: e.planId,
  from: isoDay(e.fromDate),
  until: e.untilDate ? isoDay(e.untilDate) : null,
  percent: e.percent,
});

/** Whether a member was ever in a place the plan concerns. */
async function everConcerned(tx: Tx, plan: { id: string; places: readonly { unitId: string; groupId: string | null }[] }, memberId: string) {
  const stays = await tx.unitMembership.findMany({
    where: { memberId, unitId: { in: plan.places.map((p) => p.unitId) } },
    select: { unitId: true, groupMemberships: { select: { groupId: true } } },
  });
  return stays.some((s) =>
    plan.places.some((p) => p.unitId === s.unitId && (p.groupId === null || s.groupMemberships.some((g) => g.groupId === p.groupId))),
  );
}

/** Exempts a member, wholly or in part, for the periods starting from one day to another. */
export async function createDuesExemption(actor: Actor, input: z.input<typeof createExemptionInput>) {
  const data = parseInput(createExemptionInput, input);
  if (data.untilDate && data.untilDate < data.fromDate) fail("INVALID_INPUT", { fields: ["untilDate"] });
  return inTransaction(async (tx) => {
    const { plan } = await planToKeep(tx, actor, data.planId);
    if (!(await everConcerned(tx, plan, data.memberId))) fail("MEMBER_NOT_FOUND");
    const created = await tx.duesExemption.create({ data: { ...data, createdById: actor.userId }, select: { id: true } });
    await auditTx(tx, actor, "dues.exemption.create", { resource: "dues-exemption", id: created.id }, exemptionMeta(data));
    return { id: created.id };
  });
}

/** An exemption for its plan's keeper, standing. */
async function exemptionToChange(tx: Tx, actor: Actor, exemptionId: string) {
  const exemption = await tx.duesExemption.findUnique({ where: { id: exemptionId } });
  if (!exemption) fail("DUES_EXEMPTION_NOT_FOUND");
  await planToKeep(tx, actor, exemption.planId);
  if (exemption.cancelledAt) fail("DUES_EXEMPTION_CANCELLED");
  return exemption;
}

const updateExemptionInput = z.object({
  exemptionId: idSchema,
  fromDate: dateSchema.optional(),
  untilDate: dateSchema.nullable().optional(),
  percent: z.number().int().min(1).max(100).optional(),
  note: textSchema(500).optional(),
});

/** Changes an exemption's period, share or note; ending it is setting its last day. What was paid stays. */
export async function updateDuesExemption(actor: Actor, input: z.input<typeof updateExemptionInput>) {
  const { exemptionId, ...given } = parseInput(updateExemptionInput, input);
  const data = defined(given);
  return inTransaction(async (tx) => {
    const before = await exemptionToChange(tx, actor, exemptionId);
    const after = { ...before, ...data };
    if (after.untilDate && after.untilDate < after.fromDate) fail("INVALID_INPUT", { fields: ["untilDate"] });
    const fields = changedFields(before, after, Object.keys(data));
    if (!fields.length) return { changed: false };
    await tx.duesExemption.update({ where: { id: exemptionId }, data: { ...data, updatedById: actor.userId } });
    await auditTx(tx, actor, "dues.exemption.update", { resource: "dues-exemption", id: exemptionId }, {
      fields: fields.join(","),
      ...exemptionMeta(after),
    });
    return { changed: true };
  });
}

const cancelInput = z.object({ id: idSchema, reason: requiredTextSchema(500) });

/** Cancels an exemption recorded by mistake. It stays, with who cancelled it and why. */
export async function cancelDuesExemption(actor: Actor, input: z.input<typeof cancelInput>) {
  const { id, reason } = parseInput(cancelInput, input);
  return inTransaction(async (tx) => {
    const exemption = await exemptionToChange(tx, actor, id);
    await tx.duesExemption.update({
      where: { id },
      data: { cancelledAt: new Date(), cancelledById: actor.userId, cancelReason: reason, updatedById: actor.userId },
    });
    await auditTx(tx, actor, "dues.exemption.cancel", { resource: "dues-exemption", id }, exemptionMeta(exemption));
    return { changed: true };
  });
}

// ================================================================ who pays

/** The groups that keep a book (D121): active, and of a stage whose groups have offices. */
export async function openGroupIds(db: Tx): Promise<Set<string>> {
  const units = await allUnitPlaces(db);
  return new Set(units.flatMap((u) => u.groups.filter((g) => g.open).map((g) => g.groupId!)));
}

/**
 * The members' stays in the plan's units from one day to another, with their
 * groups there: who the plan may concern then. Only `memberIds` when given.
 */
export async function memberStays(
  db: Tx,
  plan: { places: readonly { unitId: string }[] },
  window: { from: Date; to: Date },
  memberIds?: readonly string[],
) {
  const open = await openGroupIds(db);
  const overlapping = { startDate: { lte: window.to }, OR: [{ endDate: null }, { endDate: { gt: window.from } }] };
  const rows = await db.unitMembership.findMany({
    where: { unitId: { in: [...new Set(plan.places.map((p) => p.unitId))] }, ...overlapping, ...(memberIds ? { memberId: { in: [...memberIds] } } : {}) },
    select: {
      memberId: true,
      unitId: true,
      startDate: true,
      endDate: true,
      member: { select: { id: true, fullName: true, memberCode: true } },
      groupMemberships: { where: overlapping, select: { groupId: true, startDate: true, endDate: true } },
    },
  });
  const stays = new Map<string, { member: { id: string; fullName: string; memberCode: string }; stays: UnitStay[] }>();
  for (const r of rows) {
    const entry = stays.get(r.memberId) ?? { member: r.member, stays: [] };
    entry.stays.push({
      unitId: r.unitId,
      start: r.startDate,
      end: r.endDate,
      groups: r.groupMemberships.map((g) => ({ groupId: g.groupId, start: g.startDate, end: g.endDate, open: open.has(g.groupId) })),
    });
    stays.set(r.memberId, entry);
  }
  return stays;
}

/** A member's standing for a period, and how many of their siblings the plan concerns then (them included). */
export type Standing = Basis & { siblings: number };

/**
 * Each member's standing for the periods of a window (the database's
 * rf_dues_basis): whether they sit in a council, and their place among their
 * brothers and sisters the plan concerns then, the council members first,
 * then the oldest. Reads their sibling groups (the members' files), the
 * siblings' stays in the plan's units, everyone's appointments and birth
 * dates. A sibling exempted otherwise keeps their place.
 */
export async function duesStandings(
  db: Tx,
  plan: DuesPlan & { places: readonly DuesPlanPlace[] },
  memberIds: readonly string[],
  window: { from: Date; to: Date },
): Promise<(memberId: string, p: { start: Date; end: Date }) => Standing> {
  const links = memberIds.length
    ? await db.siblingLink.findMany({ where: { memberId: { in: [...memberIds] }, removedAt: null }, select: { memberId: true, groupId: true } })
    : [];
  const groupOf = new Map(links.map((l) => [l.memberId, l.groupId]));
  const family = links.length
    ? await db.siblingLink.findMany({ where: { groupId: { in: [...new Set(links.map((l) => l.groupId))] }, removedAt: null }, select: { memberId: true, groupId: true } })
    : [];
  const inGroup = new Map<string, string[]>();
  for (const f of family) inGroup.set(f.groupId, [...(inGroup.get(f.groupId) ?? []), f.memberId]);
  const everyone = [...new Set([...memberIds, ...family.map((f) => f.memberId)])];
  const siblings = [...new Set(family.map((f) => f.memberId))];
  const overlapping = { startDate: { lt: window.to }, OR: [{ endDate: null }, { endDate: { gt: window.from } }] };
  const [stays, people, held, rock] = await Promise.all([
    siblings.length ? memberStays(db, plan, window, siblings) : new Map<string, { stays: UnitStay[] }>(),
    siblings.length ? db.member.findMany({ where: { id: { in: siblings } }, select: { id: true, dateOfBirth: true, memberCode: true } }) : [],
    everyone.length
      ? db.officialAssignment.findMany({
          where: { memberId: { in: everyone }, level: { in: ["TROOP", "UNIT"] }, ...overlapping },
          select: {
            memberId: true,
            level: true,
            startDate: true,
            endDate: true,
            position: { select: { category: true, order: true } },
            unitMembership: { select: { unit: { select: { stage: { select: { registryStage: { select: { key: true } } } } } } } },
          },
        })
      : [],
    db.position.findUnique({ where: { key: ROCK_COUNCIL_FROM }, select: { order: true } }),
  ]);
  const appointments = new Map<string, Appointment[]>();
  for (const a of held) {
    const list = appointments.get(a.memberId) ?? [];
    list.push({
      level: a.level,
      start: a.startDate,
      end: a.endDate,
      category: a.position.category,
      order: a.position.order,
      stageKey: a.unitMembership?.unit.stage?.registryStage?.key ?? null,
    });
    appointments.set(a.memberId, list);
  }
  const person = new Map(people.map((p) => [p.id, p]));
  const rockFrom = rock?.order ?? 0;
  return (memberId, p) => {
    const council = (id: string) => sitsInCouncil(appointments.get(id) ?? [], p, rockFrom);
    const group = groupOf.get(memberId);
    if (!group) return { ...alone(council(memberId)), siblings: 1 };
    const concerned = (inGroup.get(group) ?? []).filter((id) => id === memberId || collectorsOf(plan, plan.places, stays.get(id)?.stays ?? [], p).length > 0);
    const basis = siblingBasis(
      concerned.map((id) => ({ memberId: id, council: council(id), dateOfBirth: person.get(id)?.dateOfBirth ?? null, memberCode: person.get(id)?.memberCode ?? "" })),
      memberId,
    );
    return { ...basis, siblings: concerned.length };
  };
}

// ============================================================== collecting

const collectInput = z.object({
  planId: idSchema,
  /** The collector's fund. */
  place: placeKeySchema,
  /** The day the money was taken. */
  date: dateSchema,
  items: z
    .array(z.object({ memberId: idSchema, period: dateSchema }))
    .max(MAX_COLLECTION + 1),
});

const SERIAL_SELECT = { id: true, serial: true } as const;

/** «اشتراكات «…» (عدد الدفعات: 3)». */
const collectionText = (name: string, count: number) => `اشتراكات «${name}» (عدد الدفعات: ${count})`.slice(0, 300);

/**
 * Records what members paid, as the collector marked it on the grid: each a
 * period of the plan, its amount the rate's less any exemption. One entry
 * per currency goes into the collector's book, of their sum.
 */
export async function collectDues(actor: Actor, input: z.input<typeof collectInput>) {
  const data = parseInput(collectInput, input);
  if (!data.items.length) fail("DUES_NOTHING");
  if (data.items.length > MAX_COLLECTION) fail("DUES_TOO_MANY");
  noFuture(data.date);
  return inTransaction(async (tx) => {
    const place = await openFund(tx, actor, data.place);
    const plan = await tx.duesPlan.findUnique({ where: { id: data.planId }, include: { rates: { orderBy: { startDate: "asc" } }, places: true } });
    if (!plan) fail("DUES_PLAN_NOT_FOUND");
    await notAudited(tx, place, data.date);
    const rates = toRates(plan.rates);
    const ahead = addDays(beirutToday(), AHEAD_DAYS);
    const memberIds = [...new Set(data.items.map((i) => i.memberId))];
    const periods = data.items.map((i) => periodAt(rates, plan.endDate, i.period) ?? fail("DUES_PERIOD"));
    const starts = periods.map((p) => p.start.getTime());
    const window = { from: new Date(Math.min(...starts)), to: new Date(Math.max(...periods.map((p) => p.end.getTime()))) };
    const [stays, exemptions, paid, standing] = await Promise.all([
      memberStays(tx, plan, window, memberIds),
      tx.duesExemption.findMany({ where: { planId: plan.id, memberId: { in: memberIds }, cancelledAt: null } }),
      tx.duesPayment.findMany({
        where: { planId: plan.id, memberId: { in: memberIds }, cancelledAt: null, periodStart: { in: data.items.map((i) => i.period) } },
        select: { memberId: true, periodStart: true },
      }),
      duesStandings(tx, plan, memberIds, window),
    ]);
    const here = registerPlaceKey(place);
    const seen = new Set<string>();
    const lines = data.items.map((item, i) => {
      const period = periods[i];
      if (period.start > ahead) fail("DUES_PERIOD_FAR");
      const key = `${item.memberId}|${period.start.getTime()}`;
      if (seen.has(key) || paid.some((p) => p.memberId === item.memberId && p.periodStart.getTime() === period.start.getTime())) fail("DUES_PAID");
      seen.add(key);
      const collectors = collectorsOf(plan, plan.places, stays.get(item.memberId)?.stays ?? [], period);
      if (!collectors.some((c) => registerPlaceKey(c) === here)) fail("DUES_NOT_CONCERNED");
      const exemption = exemptionOn(
        exemptions.filter((e) => e.memberId === item.memberId),
        period.start,
      );
      const basis = standing(item.memberId, period);
      const amount = dueCents(baseCents(period.rate, basis), period.currency, exemption?.percent ?? null);
      if (amount <= 0) fail("DUES_EXEMPT");
      return { memberId: item.memberId, periodStart: period.start, amount, currency: period.currency, council: basis.council, siblingRank: basis.rank };
    });

    const entries: { id: string; serial: number; currency: FundCurrencyKey; count: number }[] = [];
    for (const currency of FUND_CURRENCIES) {
      const mine = lines.filter((l) => l.currency === currency);
      if (!mine.length) continue;
      const total = mine.reduce((s, l) => s + l.amount, 0);
      const entry = await tx.fundEntry.create({
        data: {
          ...placeColumns(place),
          date: data.date,
          direction: "IN",
          amount: centsToDecimal(total),
          currency,
          kind: "DUES",
          description: collectionText(plan.name, mine.length),
          createdById: actor.userId,
        },
        select: SERIAL_SELECT,
      });
      await tx.duesPayment.createMany({
        data: mine.map((l) => ({
          planId: plan.id,
          memberId: l.memberId,
          periodStart: l.periodStart,
          amount: centsToDecimal(l.amount),
          currency,
          council: l.council,
          siblingRank: l.siblingRank,
          ...placeColumns(place),
          fundEntryId: entry.id,
          createdById: actor.userId,
        })),
      });
      await auditTx(tx, actor, "dues.collect", { resource: "fund-entry", id: entry.id }, {
        plan: plan.id,
        ...placeMeta(place),
        serial: entry.serial,
        payments: mine.length,
        currency,
        amount: centsToDecimal(total),
        date: isoDay(data.date),
      });
      entries.push({ ...entry, currency, count: mine.length });
    }
    return { entries, count: lines.length };
  });
}

const cancelPaymentInput = z.object({ paymentId: idSchema, reason: requiredTextSchema(500) });

/**
 * Cancels a payment marked by mistake. Its collection's entry is cancelled
 * with it, and the rest of that collection recorded again, the same day, in
 * a new entry: the book stays the sum of what was paid, and keeps both.
 */
export async function cancelDuesPayment(actor: Actor, input: z.input<typeof cancelPaymentInput>) {
  const { paymentId, reason } = parseInput(cancelPaymentInput, input);
  return inTransaction(async (tx) => {
    const grants = await actorGrants(tx, actor);
    const payment = await tx.duesPayment.findUnique({ where: { id: paymentId }, include: { fundEntry: true, plan: { select: { name: true, level: true, unitId: true, groupId: true } } } });
    if (!payment) fail("DUES_PAYMENT_NOT_FOUND");
    if (!keepsFund(grants, payment)) fail(readsPlanAt(grants, planPlace(payment.plan), payment) ? "FORBIDDEN" : "DUES_PAYMENT_NOT_FOUND");
    if (payment.cancelledAt) fail("DUES_PAYMENT_CANCELLED");
    const entry = payment.fundEntry;
    await notAudited(tx, payment, entry.date);
    const rest = await tx.duesPayment.findMany({ where: { fundEntryId: entry.id, cancelledAt: null, id: { not: paymentId } }, select: { id: true, amount: true } });

    await tx.duesPayment.update({ where: { id: paymentId }, data: { cancelledAt: new Date(), cancelledById: actor.userId, cancelReason: reason } });
    await tx.fundEntry.update({
      where: { id: entry.id },
      data: { cancelledAt: new Date(), cancelledById: actor.userId, cancelReason: `أُلغيت دفعة منه: ${reason}`.slice(0, 500), updatedById: actor.userId },
    });
    let again: { id: string; serial: number } | null = null;
    if (rest.length) {
      const total = rest.reduce((s, p) => s + toCents(p.amount), 0);
      again = await tx.fundEntry.create({
        data: {
          ...placeColumns(payment),
          date: entry.date,
          direction: "IN",
          amount: centsToDecimal(total),
          currency: entry.currency,
          kind: "DUES",
          description: collectionText(payment.plan.name, rest.length),
          notes: entry.notes,
          createdById: actor.userId,
        },
        select: SERIAL_SELECT,
      });
      await tx.duesPayment.updateMany({ where: { id: { in: rest.map((p) => p.id) } }, data: { fundEntryId: again.id } });
    }
    await auditTx(tx, actor, "dues.payment.cancel", { resource: "dues-payment", id: paymentId }, {
      plan: payment.planId,
      ...placeMeta(payment),
      entry: entry.id,
      serial: entry.serial,
      again: again?.id,
      againSerial: again?.serial,
    });
    return { changed: true, again };
  });
}

// ================================================================== others

/** A plan's rates, newest last; the one in force today. */
export function currentRate(plan: DuesPlan & { rates: DuesRate[] }, today = beirutToday()) {
  const sorted = [...plan.rates].sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
  return sorted.filter((r) => r.startDate <= today).at(-1) ?? sorted[0];
}
