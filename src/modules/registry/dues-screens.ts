import type { Prisma } from "@prisma/client";
import { z } from "zod";
import type { Grants } from "@/modules/access";
import { beirutToday } from "@/lib/beirut-day";
import { actorGrants, type Actor } from "./access";
import { idSchema, parseInput, read, type Tx } from "./common";
import { currentRate, duesStandings, memberStays, planPlace, readsExemptionNotes, readsPlanAt, toRates, type Standing } from "./dues";
import {
  AHEAD_DAYS,
  baseCents,
  collectorsFor,
  collectorsOf,
  dueCents,
  exemptionOn,
  hasOptions,
  mayHandOver,
  paidUntil,
  periodOf,
  periodsBetween,
  type DuesCollectorKey,
} from "./dues-rules";
import { fail } from "./errors";
import { toCents, type Cents, type FundCurrencyKey } from "./fund-rules";
import { fromPlace, toPlace } from "./fund-transfers";
import { auditedThrough, keepsFund, readsFund } from "./funds";
import { addDays } from "./meeting-rules";
import { allUnitPlaces, loadRegisterPlace, placeColumns, TROOP_PLACE, type PlaceIds, type RegisterPlace } from "./register-places";
import { registerPlaceKey } from "./register-rules";
import { scoutingYear, scoutingYearLabel, scoutingYearOf } from "./report-rules";

/** What the dues' and the handovers' pages read (increment 12c2). Who may: dues.ts, fund-transfers.ts. */

type PerCurrency<T> = Record<FundCurrencyKey, T>;
const zero = (): PerCurrency<Cents> => ({ USD: 0, LBP: 0 });

const placeKeySchema = z.string().trim().min(1).max(80);
const head = (place: RegisterPlace) => ({ key: place.key, title: place.title, level: place.level, open: place.open });
const same = (a: PlaceIds, b: PlaceIds) => registerPlaceKey(a) === registerPlaceKey(b);

/** Every level's title, by its key. */
async function placeTitles(db: Tx) {
  const units = await allUnitPlaces(db);
  const titles = new Map<string, RegisterPlace>([[TROOP_PLACE.key, TROOP_PLACE]]);
  for (const u of units) {
    titles.set(u.unit.key, u.unit);
    for (const g of u.groups) titles.set(g.key, g);
  }
  return titles;
}

const sumByCurrency = (rows: { currency: FundCurrencyKey; amount: { toString(): string } }[]) => {
  const out = zero();
  for (const r of rows) out[r.currency] += toCents(r.amount);
  return out;
};

const planInclude = {
  rates: { orderBy: { startDate: "asc" } },
  places: { include: { unit: { select: { title: true } }, group: { select: { name: true } } } },
} as const satisfies Prisma.DuesPlanInclude;
type PlanRow = Prisma.DuesPlanGetPayload<{ include: typeof planInclude }>;

const centsOrNull = (v: { toString(): string } | null) => (v === null ? null : toCents(v));

const rateView = (r: PlanRow["rates"][number]) => ({
  id: r.id,
  startDate: r.startDate,
  frequency: r.frequency,
  amount: toCents(r.amount),
  currency: r.currency,
  siblingAmount: centsOrNull(r.siblingAmount),
  councilAmount: centsOrNull(r.councilAmount),
  councilSiblingAmount: centsOrNull(r.councilSiblingAmount),
  siblingsFreeFrom: r.siblingsFreeFrom,
  councilSiblingsFreeFrom: r.councilSiblingsFreeFrom,
});

/**
 * The places that may collect a plan: its fund; or each unit it concerns; or
 * each group with a book of a unit it concerns wholly, each group it
 * concerns, and those units for their members in no such group.
 */
function collectorPlaces(plan: PlanRow, units: Awaited<ReturnType<typeof allUnitPlaces>>): PlaceIds[] {
  if (plan.collector === "FUND") return [planPlace(plan)];
  const out = new Map<string, PlaceIds>();
  const add = (p: PlaceIds) => out.set(registerPlaceKey(p), p);
  for (const row of plan.places) {
    add({ level: "UNIT", unitId: row.unitId, groupId: null });
    if (plan.collector !== "GROUP") continue;
    const unit = units.find((u) => u.unit.unitId === row.unitId);
    for (const g of unit?.groups ?? []) {
      if (g.open && (row.groupId === null || row.groupId === g.groupId)) add({ level: "GROUP", unitId: row.unitId, groupId: g.groupId });
    }
  }
  return [...out.values()];
}

/** Whether a place may collect a plan (the database's rule, before any member). */
const collectsAt = (plan: { collector: DuesCollectorKey } & PlaceIds, place: PlaceIds, places: readonly { unitId: string; groupId: string | null }[]) =>
  plan.collector === "FUND"
    ? same(plan, place)
    : place.level !== "TROOP" &&
      (plan.collector === "GROUP" || place.level === "UNIT") &&
      places.some((p) => p.unitId === place.unitId && (place.level === "UNIT" || p.groupId === null || p.groupId === place.groupId));

/** What a place collected for a plan, and what it handed over (sent, received or waiting), per currency. */
async function handOverState(db: Tx, planId: string, place: PlaceIds) {
  const [payments, transfers] = await Promise.all([
    db.duesPayment.findMany({ where: { planId, cancelledAt: null, ...placeColumns(place) }, select: { currency: true, amount: true } }),
    db.fundTransfer.findMany({
      where: { planId, cancelledAt: null, fromLevel: place.level, fromUnitId: place.unitId, fromGroupId: place.groupId },
      select: { currency: true, amount: true, receivedAt: true },
    }),
  ]);
  const collected = sumByCurrency(payments);
  const received = sumByCurrency(transfers.filter((t) => t.receivedAt));
  const waiting = sumByCurrency(transfers.filter((t) => !t.receivedAt));
  const remaining = { USD: collected.USD - received.USD - waiting.USD, LBP: collected.LBP - received.LBP - waiting.LBP };
  return { collected, received, waiting, remaining };
}

// =================================================================== lists

/** «الاشتراكات» of a fund: the plans it is for, and those it collects for another fund. */
export async function getDuesList(actor: Actor, placeKey: string) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const place = await loadRegisterPlace(db, parseInput(placeKeySchema, placeKey));
    if (!readsFund(grants, place)) fail("FORBIDDEN");
    const own = await db.duesPlan.findMany({ where: placeColumns(place), include: planInclude, orderBy: { createdAt: "asc" } });
    const others =
      place.level === "TROOP"
        ? []
        : (
            await db.duesPlan.findMany({
              where: { collector: { not: "FUND" }, places: { some: { unitId: place.unitId! } } },
              include: planInclude,
              orderBy: { createdAt: "asc" },
            })
          ).filter((p) => !same(p, place) && collectsAt(p, place, p.places));
    const titles = await placeTitles(db);
    const today = beirutToday();
    const line = async (p: PlanRow, collects: boolean) => {
      const rate = currentRate(p, today);
      return {
        id: p.id,
        name: p.name,
        fund: titles.get(registerPlaceKey(p))?.title ?? "",
        collector: p.collector,
        level: p.level,
        rate: rateView(rate),
        endDate: p.endDate,
        stopped: !!p.endDate && p.endDate <= today,
        /** For a plan of another fund collected here: what is still to hand over. */
        handOver: collects ? (await handOverState(db, p.id, place)).remaining : null,
      };
    };
    return {
      place: head(place),
      keeps: keepsFund(grants, place),
      own: await Promise.all(own.map((p) => line(p, p.collector === "FUND"))),
      collected: await Promise.all(others.map((p) => line(p, true))),
    };
  });
}

/** The form of a new plan: whom it may concern and who may collect. */
export async function getDuesPlanForm(actor: Actor, placeKey: string) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const place = await loadRegisterPlace(db, parseInput(placeKeySchema, placeKey));
    if (!keepsFund(grants, place)) fail(readsFund(grants, place) ? "FORBIDDEN" : "REGISTER_NOT_FOUND");
    if (!place.open) fail("FUND_CLOSED");
    const units = (await allUnitPlaces(db)).filter((u) => place.level === "TROOP" || u.unit.unitId === place.unitId);
    return {
      place: head(place),
      today: beirutToday(),
      collectors: collectorsFor(place.level),
      /** Whom it may concern: a group's plan concerns the group itself. */
      units:
        place.level === "GROUP"
          ? []
          : units.map((u) => ({
              key: u.unit.key,
              title: u.unit.title,
              groups: u.groups.filter((g) => g.open).map((g) => ({ key: g.key, title: g.name })),
            })),
    };
  });
}

// ================================================================ the grid

export type CellState = "paid" | "elsewhere" | "exempt" | "due" | "none";

export type Cell = {
  state: CellState;
  /** What is owed here, after any exemption (due), or what was paid (paid, elsewhere). */
  amount: Cents;
  currency: FundCurrencyKey;
  /** A share taken off (due), when exempted in part. */
  percent: number | null;
  /** Paid here: the collection's entry. */
  entry: { id: string; serial: number; date: Date } | null;
  /** Exempt by the rate's siblings' rule, not by an exemption. */
  sibling?: true;
};

const planInput = z.object({ place: placeKeySchema, planId: idSchema, year: z.coerce.number().int().min(1900).max(2200).nullable().catch(null) });

/** The plan as read at a place, for someone who reads it there; anyone else learns nothing. */
async function planAt(db: Tx, actor: Actor, placeKey: string, planId: string) {
  const grants = await actorGrants(db, actor);
  const place = await loadRegisterPlace(db, parseInput(placeKeySchema, placeKey));
  const plan = await db.duesPlan.findUnique({ where: { id: planId }, include: planInclude });
  if (!plan) fail("DUES_PLAN_NOT_FOUND");
  const home = planPlace(plan);
  const own = same(home, place);
  if (!own && !collectsAt(plan, place, plan.places)) fail("DUES_PLAN_NOT_FOUND");
  if (!readsPlanAt(grants, home, place)) fail(readsFund(grants, place) || readsFund(grants, home) ? "FORBIDDEN" : "DUES_PLAN_NOT_FOUND");
  return { grants, place, plan, home, own };
}

/** The scouting years a plan's grid offers: from its first rate's to the one a year ahead reaches. */
function planYears(plan: PlanRow, today: Date) {
  const first = scoutingYearOf(plan.rates[0]?.startDate ?? today);
  const last = Math.max(first, scoutingYearOf(addDays(today, AHEAD_DAYS)));
  return Array.from({ length: last - first + 1 }, (_, i) => last - i);
}

async function names(db: Tx, ids: (string | null)[]) {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  const users = wanted.length ? await db.user.findMany({ where: { id: { in: wanted } }, select: { id: true, displayName: true } }) : [];
  const map = new Map(users.map((u) => [u.id, u.displayName]));
  return (id: string | null) => (id ? (map.get(id) ?? null) : null);
}

/**
 * A plan at a place, over a scouting year. At a place that collects it, the
 * grid: its members by periods, each cell paid (here or elsewhere), exempted,
 * owed or not collected here; what was collected and what is still to hand
 * over. At the plan's own fund when others collect: what each collected and
 * handed over.
 */
export async function getDuesPlan(actor: Actor, input: { place: string; planId: string; year?: string | number }) {
  const wanted = parseInput(planInput, { year: null, ...input });
  return read(async (db) => {
    const { grants, place, plan, home, own } = await planAt(db, actor, wanted.place, wanted.planId);
    const today = beirutToday();
    const rates = toRates(plan.rates);
    const years = planYears(plan, today);
    const startYear = wanted.year && years.includes(wanted.year) ? wanted.year : scoutingYearOf(today);
    const window = scoutingYear(startYear);
    const periods = periodsBetween(rates, plan.endDate, window.from, window.to);
    const titles = await placeTitles(db);
    const collectsHere = collectsAt(plan, place, plan.places);
    const keeps = keepsFund(grants, place);
    const notes = readsExemptionNotes(grants, home, place);

    // ------- the grid, where it is collected
    let grid: null | {
      members: {
        id: string;
        fullName: string;
        memberCode: string;
        cells: Cell[];
        owed: Cents;
        currency: FundCurrencyKey | null;
        /** With the rate's options: their standing in the current period (or the year's first). */
        standing: Standing | null;
      }[];
      totals: { due: number; paid: number; collected: Cents; currency: FundCurrencyKey }[];
    } = null;
    let exemptions: {
      id: string;
      member: { id: string; fullName: string };
      fromDate: Date;
      untilDate: Date | null;
      percent: number;
      note: string | null;
    }[] = [];
    if (collectsHere && periods.length) {
      const stays = await memberStays(db, plan, { from: window.from, to: periods.at(-1)!.end });
      const paidHere = await db.duesPayment.findMany({
        where: { planId: plan.id, cancelledAt: null, periodStart: { gte: window.from, lte: window.to }, ...placeColumns(place) },
        select: { memberId: true, member: { select: { id: true, fullName: true, memberCode: true } } },
      });
      const people = new Map([...stays].map(([id, s]) => [id, s.member]));
      for (const p of paidHere) people.set(p.memberId, p.member);
      const ids = [...people.keys()];
      const [payments, standing] = await Promise.all([
        db.duesPayment.findMany({
          where: { planId: plan.id, cancelledAt: null, memberId: { in: ids }, periodStart: { gte: window.from, lte: window.to } },
          select: { memberId: true, periodStart: true, amount: true, currency: true, level: true, unitId: true, groupId: true, fundEntry: { select: { id: true, serial: true, date: true } } },
        }),
        db.duesExemption.findMany({ where: { planId: plan.id, memberId: { in: ids }, cancelledAt: null }, orderBy: { fromDate: "asc" } }),
      ]);
      const standingOf = await duesStandings(db, plan, ids, { from: window.from, to: periods.at(-1)!.end });
      const optioned = rates.some(hasOptions);
      const shown = periods.find((p) => p.start <= today && today < p.end) ?? periods[0];
      const members = ids.flatMap((id) => {
        const mine = stays.get(id)?.stays ?? [];
        const myExemptions = standing.filter((e) => e.memberId === id);
        let listed = false;
        let owed = 0;
        let owedIn: FundCurrencyKey | null = null;
        const cells = periods.map((p): Cell => {
          const paid = payments.find((x) => x.memberId === id && x.periodStart.getTime() === p.start.getTime());
          if (paid) {
            const here = same(paid, place);
            if (here) listed = true;
            return {
              state: here ? "paid" : "elsewhere",
              amount: toCents(paid.amount),
              currency: paid.currency,
              percent: null,
              entry: here ? paid.fundEntry : null,
            };
          }
          const collectors = collectorsOf(plan, plan.places, mine, p);
          if (!collectors.some((c) => same(c, place))) return { state: "none", amount: 0, currency: p.currency, percent: null, entry: null };
          listed = true;
          const base = baseCents(p.rate, standingOf(id, p));
          if (base <= 0) return { state: "exempt", amount: 0, currency: p.currency, percent: 100, entry: null, sibling: true };
          const exemption = exemptionOn(myExemptions, p.start);
          const amount = dueCents(base, p.currency, exemption?.percent ?? null);
          if (amount <= 0) return { state: "exempt", amount: 0, currency: p.currency, percent: 100, entry: null };
          // Owed: the periods begun by today.
          if (p.start <= today && (owedIn === null || owedIn === p.currency)) {
            owed += amount;
            owedIn = p.currency;
          }
          return { state: "due", amount, currency: p.currency, percent: exemption?.percent ?? null, entry: null };
        });
        const person = people.get(id)!;
        const standingNow = optioned ? standingOf(id, shown) : null;
        return listed ? [{ id, fullName: person.fullName, memberCode: person.memberCode, cells, owed, currency: owedIn, standing: standingNow }] : [];
      });
      members.sort((a, b) => a.fullName.localeCompare(b.fullName, "ar"));
      grid = {
        members,
        totals: periods.map((p, i) => {
          const cells = members.map((m) => m.cells[i]);
          return {
            due: cells.filter((c) => c.state === "due" || c.state === "paid").length,
            paid: cells.filter((c) => c.state === "paid").length,
            collected: cells.filter((c) => c.state === "paid").reduce((s, c) => s + c.amount, 0),
            currency: p.currency,
          };
        }),
      };
      const listed = new Set(members.map((m) => m.id));
      exemptions = standing
        .filter((e) => listed.has(e.memberId))
        .map((e) => ({
          id: e.id,
          member: { id: e.memberId, fullName: people.get(e.memberId)!.fullName },
          fromDate: e.fromDate,
          untilDate: e.untilDate,
          percent: e.percent,
          note: notes ? e.note : null,
        }));
    }

    // ------- at the plan's own fund, when others collect: each collector
    let collectors: null | { key: string; title: string; collected: PerCurrency<Cents>; received: PerCurrency<Cents>; waiting: PerCurrency<Cents>; remaining: PerCurrency<Cents> }[] = null;
    if (own && plan.collector !== "FUND") {
      const places = collectorPlaces(plan, await allUnitPlaces(db));
      collectors = await Promise.all(
        places.map(async (p) => ({ key: registerPlaceKey(p), title: titles.get(registerPlaceKey(p))?.title ?? "", ...(await handOverState(db, plan.id, p)) })),
      );
      if (readsFund(grants, home)) {
        const all = await db.duesExemption.findMany({
          where: { planId: plan.id, cancelledAt: null },
          include: { member: { select: { id: true, fullName: true } } },
          orderBy: { fromDate: "asc" },
        });
        exemptions = all
          .map((e) => ({ id: e.id, member: e.member, fromDate: e.fromDate, untilDate: e.untilDate, percent: e.percent, note: e.note }))
          .sort((a, b) => a.member.fullName.localeCompare(b.member.fullName, "ar"));
      }
    }

    const handOver = !own && collectsHere ? await handOverState(db, plan.id, place) : null;
    const through = collectsHere ? await auditedThrough(db, place) : null;
    const current = periodOf(rates, plan.endDate, today);
    const manage = keepsFund(grants, home);
    // For its keeper's forms: whom it may concern, who may collect, and whether that may still change.
    const lastPaid = manage
      ? ((await db.duesPayment.findFirst({ where: { planId: plan.id, cancelledAt: null }, orderBy: { periodStart: "desc" }, select: { periodStart: true } }))?.periodStart ?? null)
      : null;
    const options = manage
      ? {
          units:
            plan.level === "GROUP"
              ? []
              : (await allUnitPlaces(db))
                  .filter((u) => plan.level === "TROOP" || u.unit.unitId === plan.unitId)
                  .map((u) => ({ key: u.unit.key, title: u.unit.title, groups: u.groups.filter((g) => g.open).map((g) => ({ key: g.key, title: g.name })) })),
          collectors: collectorsFor(plan.level),
          collectorFixed: (await db.duesPayment.count({ where: { planId: plan.id } })) > 0,
          lastPaid,
          /** A new rate starts on it or after: the day after the last paid period. */
          paidUntil: paidUntil(rates, lastPaid),
        }
      : null;
    return {
      place: head(place),
      plan: {
        id: plan.id,
        name: plan.name,
        notes: plan.notes,
        collector: plan.collector,
        level: plan.level,
        endDate: plan.endDate,
        fund: { key: registerPlaceKey(home), title: titles.get(registerPlaceKey(home))?.title ?? "" },
        rates: plan.rates.map(rateView),
        places: plan.places.map((p) => ({ key: registerPlaceKey(p), title: p.groupId ? (titles.get(registerPlaceKey(p))?.title ?? p.group?.name ?? "") : (p.unit?.title ?? "") })),
      },
      options,
      own,
      collectsHere,
      year: { startYear, label: scoutingYearLabel(startYear), years, from: window.from, to: window.to },
      periods: periods.map((p) => ({ start: p.start, end: p.end, frequency: p.frequency, amount: p.amount, currency: p.currency, current: !!current && current.start.getTime() === p.start.getTime(), later: p.start > today })),
      grid,
      collectors,
      exemptions,
      readsNotes: notes,
      handOver,
      auditedThrough: through,
      today,
      can: {
        /** The plan's settings and exemptions: its fund's keeper. */
        manage,
        collect: collectsHere && keeps && place.open,
        handOver: !!handOver && keeps && place.open && mayHandOver(place, home),
      },
    };
  });
}

// ============================================================== one member

const memberInput = z.object({ place: placeKeySchema, planId: idSchema, memberId: idSchema });

/** A member in a plan, at a place that reads it: every payment, standing or cancelled, and the exemptions. */
export async function getDuesMember(actor: Actor, input: z.input<typeof memberInput>) {
  const wanted = parseInput(memberInput, input);
  return read(async (db) => {
    const { grants, place, plan, home, own } = await planAt(db, actor, wanted.place, wanted.planId);
    const member = await db.member.findUnique({ where: { id: wanted.memberId }, select: { id: true, fullName: true, memberCode: true } });
    if (!member) fail("MEMBER_NOT_FOUND");
    const today = beirutToday();
    const rates = toRates(plan.rates);
    const now = periodOf(rates, plan.endDate, today);
    const [payments, exemptions, stays, standingOf] = await Promise.all([
      db.duesPayment.findMany({
        where: { planId: plan.id, memberId: member.id },
        orderBy: [{ periodStart: "desc" }, { createdAt: "desc" }],
        include: { fundEntry: { select: { id: true, serial: true, date: true } } },
      }),
      db.duesExemption.findMany({ where: { planId: plan.id, memberId: member.id }, orderBy: { fromDate: "desc" } }),
      memberStays(db, plan, { from: new Date(Date.UTC(1900, 0, 1)), to: addDays(today, AHEAD_DAYS) }, [member.id]),
      now && rates.some(hasOptions) ? duesStandings(db, plan, [member.id], { from: now.start, to: now.end }) : null,
    ]);
    const mine = stays.get(member.id)?.stays ?? [];
    // Someone the plan concerns at this place, or who paid here.
    const ever = mine.some((s) =>
      plan.places.some((p) => p.unitId === s.unitId && (p.groupId === null || s.groups.some((g) => g.groupId === p.groupId))) &&
      (own || s.unitId === place.unitId),
    );
    if (!ever && !payments.some((p) => same(p, place))) fail("MEMBER_NOT_FOUND");
    const titles = await placeTitles(db);
    const by = await names(db, [...payments.flatMap((p) => [p.createdById, p.cancelledById]), ...exemptions.flatMap((e) => [e.createdById, e.cancelledById])]);
    const notes = readsExemptionNotes(grants, home, place);
    const audits = new Map<string, Date | null>();
    const auditedAt = async (p: PlaceIds) => {
      const key = registerPlaceKey(p);
      if (!audits.has(key)) audits.set(key, await auditedThrough(db, p));
      return audits.get(key) ?? null;
    };
    return {
      place: head(place),
      plan: { id: plan.id, name: plan.name, fund: titles.get(registerPlaceKey(home))?.title ?? "", rates: plan.rates.map(rateView), endDate: plan.endDate },
      own,
      member,
      /** With the rate's options: their standing in the current period, and what it asks of them. */
      standing: now && standingOf ? { ...standingOf(member.id, now), base: baseCents(now.rate, standingOf(member.id, now)), currency: now.currency, period: now } : null,
      payments: await Promise.all(
        payments.map(async (p) => {
          const through = await auditedAt(p);
          return {
            id: p.id,
            periodStart: p.periodStart,
            frequency: periodFrequency(plan, p.periodStart),
            amount: toCents(p.amount),
            currency: p.currency,
            council: p.council,
            siblingRank: p.siblingRank,
            at: titles.get(registerPlaceKey(p))?.title ?? "",
            entry: same(p, place) || readsFund(grants, p) ? p.fundEntry : null,
            entryPlace: registerPlaceKey(p),
            createdBy: by(p.createdById),
            createdAt: p.createdAt,
            cancelledAt: p.cancelledAt,
            cancelledBy: by(p.cancelledById),
            cancelReason: p.cancelledAt ? p.cancelReason : null,
            /** Its collector's keeper, while not audited. */
            canCancel: !p.cancelledAt && keepsFund(grants, p) && !(through && p.fundEntry.date <= through),
          };
        }),
      ),
      exemptions: exemptions.map((e) => ({
        id: e.id,
        fromDate: e.fromDate,
        untilDate: e.untilDate,
        percent: e.percent,
        note: notes ? e.note : null,
        createdBy: by(e.createdById),
        createdAt: e.createdAt,
        cancelledAt: e.cancelledAt,
        cancelledBy: by(e.cancelledById),
        cancelReason: e.cancelledAt && notes ? e.cancelReason : null,
      })),
      today,
      can: { exempt: keepsFund(grants, home) },
    };
  });
}

/** The frequency of the rate a period began under. */
function periodFrequency(plan: PlanRow, start: Date) {
  let found = plan.rates[0]?.frequency ?? "MONTHLY";
  for (const r of plan.rates) if (r.startDate <= start) found = r.frequency;
  return found;
}

// =============================================================== handovers

/** The funds a fund may hand money to, and the plans of each it collects for, with what is still to hand over. */
export async function getTransferForm(actor: Actor, placeKey: string) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const place = await loadRegisterPlace(db, parseInput(placeKeySchema, placeKey));
    if (!keepsFund(grants, place)) fail(readsFund(grants, place) ? "FORBIDDEN" : "REGISTER_NOT_FOUND");
    if (!place.open) fail("FUND_CLOSED");
    const all = [TROOP_PLACE, ...(await allUnitPlaces(db)).flatMap((u) => [u.unit, ...u.groups])];
    const targets = all.filter((p) => p.open && mayHandOver(place, p));
    const plans = place.level === "TROOP" ? [] : await db.duesPlan.findMany({ where: { collector: { not: "FUND" }, places: { some: { unitId: place.unitId! } } }, include: planInclude });
    const mine = plans.filter((p) => collectsAt(p, place, p.places) && targets.some((t) => same(t, p)));
    return {
      place: head(place),
      today: beirutToday(),
      auditedThrough: await auditedThrough(db, place),
      targets: targets.map((t) => ({ key: t.key, title: t.title, level: t.level })),
      plans: await Promise.all(
        mine.map(async (p) => ({ id: p.id, name: p.name, to: registerPlaceKey(p), remaining: (await handOverState(db, p.id, place)).remaining })),
      ),
    };
  });
}

/** The handovers waiting at a fund: those it gave, not yet received, and those to receive. */
export async function waitingTransfers(db: Tx, grants: Grants, place: PlaceIds) {
  const rows = await db.fundTransfer.findMany({
    where: {
      receivedAt: null,
      cancelledAt: null,
      OR: [
        { fromLevel: place.level, fromUnitId: place.unitId, fromGroupId: place.groupId },
        { toLevel: place.level, toUnitId: place.unitId, toGroupId: place.groupId },
      ],
    },
    orderBy: { createdAt: "asc" },
    include: { outEntry: { select: { id: true, serial: true, date: true } }, plan: { select: { name: true } } },
  });
  const titles = await placeTitles(db);
  const keeps = keepsFund(grants, place);
  return rows.map((t) => {
    const outgoing = same(fromPlace(t), place);
    return {
      id: t.id,
      outgoing,
      other: titles.get(registerPlaceKey(outgoing ? toPlace(t) : fromPlace(t)))?.title ?? "",
      amount: toCents(t.amount),
      currency: t.currency,
      date: t.outEntry.date,
      serial: t.outEntry.serial,
      entryId: t.outEntry.id,
      plan: t.plan?.name ?? null,
      note: t.note,
      can: { receive: !outgoing && keeps, cancel: outgoing && keeps },
    };
  });
}

/** For an entry's page: the collection or the handover it belongs to. */
export async function entryLink(db: Tx, grants: Grants, entryId: string) {
  const [payments, transfer] = await Promise.all([
    db.duesPayment.findMany({
      where: { fundEntryId: entryId },
      orderBy: [{ member: { fullName: "asc" } }, { periodStart: "asc" }],
      include: { member: { select: { id: true, fullName: true } }, plan: { select: { id: true, name: true, rates: true } } },
    }),
    db.fundTransfer.findFirst({ where: { OR: [{ outEntryId: entryId }, { inEntryId: entryId }] }, include: { plan: { select: { name: true } } } }),
  ]);
  if (payments.length) {
    const plan = payments[0].plan;
    return {
      kind: "dues" as const,
      plan: { id: plan.id, name: plan.name },
      payments: payments.map((p) => {
        let frequency = plan.rates[0]?.frequency ?? "MONTHLY";
        for (const r of [...plan.rates].sort((a, b) => a.startDate.getTime() - b.startDate.getTime())) if (r.startDate <= p.periodStart) frequency = r.frequency;
        return { id: p.id, member: p.member, periodStart: p.periodStart, frequency, amount: toCents(p.amount), cancelled: !!p.cancelledAt };
      }),
    };
  }
  if (transfer) {
    const titles = await placeTitles(db);
    return {
      kind: "transfer" as const,
      outgoing: transfer.outEntryId === entryId,
      from: titles.get(registerPlaceKey(fromPlace(transfer)))?.title ?? "",
      to: titles.get(registerPlaceKey(toPlace(transfer)))?.title ?? "",
      plan: transfer.plan?.name ?? null,
      receivedAt: transfer.receivedAt,
      cancelledAt: transfer.cancelledAt,
      /** The other side's entry, for whoever reads that fund. */
      other:
        transfer.outEntryId === entryId
          ? transfer.inEntryId && readsFund(grants, toPlace(transfer))
            ? { place: registerPlaceKey(toPlace(transfer)), id: transfer.inEntryId }
            : null
          : readsFund(grants, fromPlace(transfer))
            ? { place: registerPlaceKey(fromPlace(transfer)), id: transfer.outEntryId }
            : null,
    };
  }
  return null;
}

/** For the home page: the handovers waiting for the reader to receive them. */
export async function transfersToReceive(db: Tx, grants: Grants): Promise<number> {
  const rows = await db.fundTransfer.findMany({
    where: { receivedAt: null, cancelledAt: null },
    select: { toLevel: true, toUnitId: true, toGroupId: true },
  });
  return rows.filter((t) => keepsFund(grants, toPlace(t))).length;
}
