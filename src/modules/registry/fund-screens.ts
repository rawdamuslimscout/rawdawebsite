import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { roleGrants, type Grants } from "@/modules/access";
import { beirutToday } from "@/lib/beirut-day";
import { actorGrants, type Actor } from "./access";
import { idSchema, parseInput, read, type Tx } from "./common";
import { fail } from "./errors";
import {
  FUND_CURRENCIES,
  FUND_KINDS,
  monthKey,
  monthRange,
  monthsBetween,
  parseMonth,
  runningBalances,
  toCents,
  totals,
  type Cents,
  type FundCurrencyKey,
  type FundKindKey,
} from "./fund-rules";
import { entryLink, transfersToReceive, waitingTransfers } from "./dues-screens";
import { auditedThrough, auditsFund, keepsFund, readsFund } from "./funds";
import { addDays } from "./meeting-rules";
import { loadRegisterPlace, placeColumns, readablePlaces, type PlaceIds, type RegisterPlace } from "./register-places";
import { registerPlaceKey } from "./register-rules";
import { scoutingYear, scoutingYearLabel, scoutingYearOf } from "./report-rules";

/** What the funds' pages read (increment 12c1). Who may: funds.ts. */

type PerCurrency<T> = Record<FundCurrencyKey, T>;
const zero = (): PerCurrency<Cents> => ({ USD: 0, LBP: 0 });

/** The troop's treasurer audits every three months (the book's task 9): a fund waits once its oldest entry not audited is older. */
export const AUDIT_EVERY_DAYS = 92;

// ================================================================== places

/** The funds the reader reads. One that takes no entries (an archived group's) only if it has some. */
const readableFunds = (db: Tx, grants: Grants) =>
  readablePlaces(
    db,
    (p) => readsFund(grants, p),
    async (groupIds) => (await db.fundEntry.findMany({ where: { groupId: { in: groupIds } }, distinct: ["groupId"], select: { groupId: true } })).map((e) => e.groupId),
  );

const FUND_PERMISSIONS = ["funds.read", "funds.oversee", "funds.manage", "funds.audit"] as const;

/** Whether the menu shows «الصناديق». A cubs' group has no offices, so its leader no fund. */
export async function seesFunds(db: Tx, grants: Grants): Promise<boolean> {
  const own = grants.grants.filter((g) => FUND_PERMISSIONS.some((p) => roleGrants(g, p)));
  if (own.some((g) => g.scope.type !== "GROUP")) return true;
  return own.length > 0 && (await readableFunds(db, grants)).length > 0;
}

/** What each fund holds, per currency, of its entries not cancelled (and that `where` keeps). */
async function balancesOf(db: Tx, places: PlaceIds[], where: Prisma.FundEntryWhereInput = {}) {
  const out = new Map<string, PerCurrency<Cents>>();
  if (!places.length) return out;
  const rows = await db.fundEntry.groupBy({
    by: ["level", "unitId", "groupId", "currency", "direction"],
    where: { ...where, OR: places.map(placeColumns), cancelledAt: null },
    _sum: { amount: true },
  });
  for (const r of rows) {
    const key = registerPlaceKey(r);
    const balance = out.get(key) ?? zero();
    const cents = toCents(r._sum.amount ?? 0);
    balance[r.currency] += r.direction === "IN" ? cents : -cents;
    out.set(key, balance);
  }
  return out;
}

/** The day each fund was last audited up to. */
async function lastAudits(db: Tx, places: PlaceIds[]) {
  const audited = places.filter((p) => p.level !== "TROOP");
  if (!audited.length) return new Map<string, Date>();
  const rows = await db.fundAudit.groupBy({ by: ["unitId", "groupId"], where: { OR: audited.map(placeColumns) }, _max: { throughDate: true } });
  return new Map(rows.map((r) => [registerPlaceKey(r), r._max.throughDate!]));
}

/** The funds among `places` whose oldest entry not audited is more than three months old. */
async function dueForAudit(db: Tx, places: PlaceIds[], audits: Map<string, Date>, today: Date) {
  const limit = addDays(today, -AUDIT_EVERY_DAYS);
  const due = await Promise.all(
    places.map(async (p) => {
      const through = audits.get(registerPlaceKey(p));
      const oldest = await db.fundEntry.findFirst({
        where: { ...placeColumns(p), cancelledAt: null, ...(through ? { date: { gt: through } } : {}) },
        orderBy: { date: "asc" },
        select: { date: true },
      });
      return oldest && oldest.date < limit ? registerPlaceKey(p) : null;
    }),
  );
  return new Set(due.filter((k): k is string => k !== null));
}

/**
 * For the home page: the units' and groups' funds waiting for the reader's
 * audit, and the handovers waiting for them to receive (12c2). Null for
 * whoever keeps and audits none.
 */
export async function countFunds(actor: Actor): Promise<{ toAudit: number; toReceive: number } | null> {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const audits = grants.grants.some((g) => roleGrants(g, "funds.audit"));
    const keeps = grants.grants.some((g) => roleGrants(g, "funds.manage"));
    if (!audits && !keeps) return null;
    const places = audits ? (await readableFunds(db, grants)).filter((p) => auditsFund(grants, p)) : [];
    const toAudit = places.length ? (await dueForAudit(db, places, await lastAudits(db, places), beirutToday())).size : 0;
    const toReceive = keeps ? await transfersToReceive(db, grants) : 0;
    return { toAudit, toReceive };
  });
}

/** «الصناديق»: the funds the reader reads, with what each holds. */
export async function getFundsScreen(actor: Actor) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const places = await readableFunds(db, grants);
    if (!places.length) fail("FORBIDDEN");
    const [balances, audits] = await Promise.all([balancesOf(db, places), lastAudits(db, places)]);
    const due = await dueForAudit(db, places.filter((p) => auditsFund(grants, p)), audits, beirutToday());
    return {
      places: places.map((p) => ({
        key: p.key,
        level: p.level,
        title: p.title,
        open: p.open,
        keeps: keepsFund(grants, p),
        audits: auditsFund(grants, p),
        balance: balances.get(p.key) ?? zero(),
        auditedThrough: audits.get(p.key) ?? null,
        auditDue: due.has(p.key),
      })),
    };
  });
}

// ============================================================ one cash book

/** More entries than a fund has in a month; the book says when it stops there. */
const BOOK_ROWS = 2000;

const placeKeySchema = z.string().trim().max(80);
const LIVE_FILES = { where: { withdrawnAt: null } } as const;

/** What a list says of an activity: «مخيّم الشتاء (فرقة عمر)، 2026-12-20». */
const activitySelect = {
  id: true,
  title: true,
  startDate: true,
  level: true,
  cancelledAt: true,
  unit: { select: { title: true } },
  group: { select: { name: true } },
} as const satisfies Prisma.ScoutingActivitySelect;
type ActivityRow = Prisma.ScoutingActivityGetPayload<{ select: typeof activitySelect }>;
const activityLine = (a: ActivityRow) => ({
  id: a.id,
  title: a.title,
  date: a.startDate,
  where: a.level === "TROOP" ? "الفوج" : a.level === "UNIT" ? (a.unit?.title ?? "") : (a.group?.name ?? ""),
  cancelled: a.cancelledAt !== null,
});

/** The fund, for its readers, with who does what there. */
async function fundFor(db: Tx, actor: Actor, key: string) {
  const grants = await actorGrants(db, actor);
  const place = await loadRegisterPlace(db, parseInput(placeKeySchema, key));
  if (!readsFund(grants, place)) fail("FORBIDDEN");
  return { grants, place, keeps: keepsFund(grants, place), audits: auditsFund(grants, place) };
}

const head = (place: RegisterPlace) => ({ key: place.key, title: place.title, level: place.level, open: place.open });

/** What the fund held before a day, per currency. */
async function balanceBefore(db: Tx, place: PlaceIds, day: Date) {
  return (await balancesOf(db, [place], { date: { lt: day } })).get(registerPlaceKey(place)) ?? zero();
}

async function userNames(db: Tx, ids: (string | null)[]) {
  const wanted = ids.filter((x): x is string => !!x);
  const users = wanted.length ? await db.user.findMany({ where: { id: { in: wanted } }, select: { id: true, displayName: true } }) : [];
  const names = new Map(users.map((u) => [u.id, u.displayName]));
  return (id: string | null) => (id ? (names.get(id) ?? null) : null);
}

const bookInput = z.object({ place: placeKeySchema, month: z.string().trim().max(7).nullable().catch(null) });

/**
 * A fund's cash book for one month (by default this one): the balance before
 * it, each entry with the balance after it in its currency, and what came in
 * and went out. The month's report prints the same. With the fund's audits.
 */
export async function getFundBook(actor: Actor, input: { place: string; month?: string }) {
  const wanted = parseInput(bookInput, { month: null, ...input });
  return read(async (db) => {
    const { grants, place, keeps, audits: mayAudit } = await fundFor(db, actor, wanted.place);
    const here = placeColumns(place);
    const today = beirutToday();
    const first = await db.fundEntry.findFirst({ where: here, orderBy: { date: "asc" }, select: { date: true } });
    const earliest = monthKey(first?.date ?? today);
    const latest = monthKey(today);
    const asked = parseMonth(wanted.month);
    const key = asked && wanted.month! >= earliest && wanted.month! <= latest ? wanted.month! : latest;
    const { year, month } = parseMonth(key)!;
    const { from, to } = monthRange(year, month);

    const [opening, rows, audits, through] = await Promise.all([
      balanceBefore(db, place, from),
      db.fundEntry.findMany({
        where: { ...here, date: { gte: from, lte: to } },
        orderBy: [{ date: "asc" }, { serial: "asc" }],
        take: BOOK_ROWS + 1,
        select: {
          id: true,
          serial: true,
          date: true,
          direction: true,
          amount: true,
          currency: true,
          kind: true,
          description: true,
          cancelledAt: true,
          activity: { select: activitySelect },
          _count: { select: { files: LIVE_FILES } },
        },
      }),
      db.fundAudit.findMany({ where: here, orderBy: { throughDate: "desc" } }),
      auditedThrough(db, place),
    ]);
    const by = await userNames(db, audits.map((a) => a.createdById));
    const lines = runningBalances(
      rows.slice(0, BOOK_ROWS).map(({ amount, cancelledAt, activity, _count, ...e }) => ({
        ...e,
        amount: toCents(amount),
        cancelled: cancelledAt !== null,
        activity: activity && activityLine(activity),
        files: _count.files,
        audited: !!through && e.date <= through,
      })),
      opening,
    );
    const moved = totals(lines);
    return {
      place: head(place),
      keeps,
      mayAudit,
      /** The reader's only fund: no list of funds to go back to. */
      alone: (await readableFunds(db, grants)).length === 1,
      month: { key, year, month, from, to, earliest, latest },
      opening,
      lines,
      more: rows.length > BOOK_ROWS,
      moved,
      closing: { USD: opening.USD + moved.USD.balance, LBP: opening.LBP + moved.LBP.balance },
      auditedThrough: through,
      /** The handovers waiting: given and not yet received, or to receive (12c2). */
      transfers: await waitingTransfers(db, grants, place),
      auditList: audits.map((a) => ({
        id: a.id,
        throughDate: a.throughDate,
        note: a.note,
        balance: { USD: toCents(a.balanceUsd), LBP: toCents(a.balanceLbp) },
        entries: a.entries,
        by: by(a.createdById),
        at: a.createdAt,
      })),
      today,
    };
  });
}

// ================================================================= the forms

/** The activities an entry may name: of the fund's branch, not cancelled, from a year ago to three months ahead; not the weekly meetings. */
async function activityOptions(db: Tx, place: PlaceIds, current: string | null = null) {
  const today = beirutToday();
  const branch: Prisma.ScoutingActivityWhereInput =
    place.level === "TROOP"
      ? {}
      : place.level === "UNIT"
        ? { OR: [{ level: "TROOP" }, { unitId: place.unitId }] }
        : { OR: [{ level: "TROOP" }, { level: "UNIT", unitId: place.unitId }, { groupId: place.groupId }] };
  const rows = await db.scoutingActivity.findMany({
    where: { ...branch, cancelledAt: null, startDate: { gte: addDays(today, -365), lte: addDays(today, 90) }, type: { key: { not: "weekly_meeting" } } },
    orderBy: [{ startDate: "desc" }, { title: "asc" }],
    take: 300,
    select: activitySelect,
  });
  if (current && !rows.some((r) => r.id === current)) {
    const kept = await db.scoutingActivity.findUnique({ where: { id: current }, select: activitySelect });
    if (kept) rows.push(kept);
  }
  return rows.map(activityLine);
}

/** The currencies whose opening balance stands, but `except`'s. */
async function openingsTaken(db: Tx, place: PlaceIds, except: string | null = null) {
  const rows = await db.fundEntry.findMany({
    where: { ...placeColumns(place), kind: "OPENING", cancelledAt: null, ...(except ? { id: { not: except } } : {}) },
    select: { currency: true },
  });
  return rows.map((r) => r.currency);
}

/** The form of a new entry, for whoever keeps the fund. */
export async function getFundEntryForm(actor: Actor, placeKey: string) {
  return read(async (db) => {
    const { place, keeps } = await fundFor(db, actor, placeKey);
    if (!keeps) fail("FORBIDDEN");
    if (!place.open) fail("FUND_CLOSED");
    return {
      place: head(place),
      today: beirutToday(),
      first: (await db.fundEntry.count({ where: placeColumns(place) })) === 0,
      /** Nothing is recorded on or before it. */
      auditedThrough: await auditedThrough(db, place),
      openingsTaken: await openingsTaken(db, place),
      activities: await activityOptions(db, place),
    };
  });
}

// ================================================================ one entry

const fileSelect = {
  id: true,
  originalName: true,
  mimeType: true,
  sizeBytes: true,
  uploadedAt: true,
  uploadedById: true,
  withdrawnAt: true,
  withdrawnById: true,
  withdrawReason: true,
} as const satisfies Prisma.RegisterFileSelect;

export async function getFundEntry(actor: Actor, placeKey: string, entryId: string) {
  const id = parseInput(idSchema, entryId);
  return read(async (db) => {
    const { grants, place, keeps } = await fundFor(db, actor, placeKey);
    const row = await db.fundEntry.findFirst({
      where: { id, ...placeColumns(place) },
      include: { files: { orderBy: { uploadedAt: "asc" }, select: fileSelect }, activity: { select: activitySelect } },
    });
    if (!row) fail("FUND_ENTRY_NOT_FOUND");
    const { files, activity, ...e } = row;
    const through = await auditedThrough(db, place);
    const audited = !!through && e.date <= through;
    const by = await userNames(db, [e.createdById, e.updatedById, e.cancelledById, ...files.flatMap((f) => [f.uploadedById, f.withdrawnById])]);
    const change = keeps && !e.cancelledAt && !audited;
    const link = await entryLink(db, grants, e.id);
    return {
      place: head(place),
      entry: {
        id: e.id,
        serial: e.serial,
        date: e.date,
        direction: e.direction,
        amount: toCents(e.amount),
        currency: e.currency,
        kind: e.kind,
        description: e.description,
        notes: e.notes,
        activity: activity && activityLine(activity),
        activityId: e.activityId,
        cancelledAt: e.cancelledAt,
        cancelledBy: by(e.cancelledById),
        cancelReason: e.cancelReason,
        createdAt: e.createdAt,
        createdBy: by(e.createdById),
        updatedAt: e.updatedById ? e.updatedAt : null,
        updatedBy: by(e.updatedById),
      },
      files: files.map(({ uploadedById, withdrawnById, ...f }) => ({ ...f, uploadedBy: by(uploadedById), withdrawnBy: by(withdrawnById) })),
      /** Audited: nothing of it changes, its invoices included. */
      auditedThrough: audited ? through : null,
      /** A collection of dues, or a side of a handover (12c2): its amount and standing follow those. */
      link,
      can: {
        change,
        /** Cancelled here, or its kind changed: not when it holds dues or a handover. */
        cancel: change && !link,
        addFiles: change,
        withdrawFiles: keeps && !audited,
        openWithdrawn: keeps,
        /** Where the serials start, while it is the fund's only entry. */
        renumber: change && (await db.fundEntry.count({ where: { ...placeColumns(place), id: { not: e.id } } })) === 0,
      },
      /** For the edit form. */
      activities: change ? await activityOptions(db, place, e.activityId) : [],
      openingsTaken: change ? await openingsTaken(db, place, e.id) : [],
      /** The first day the date may move to. */
      minDate: through ? addDays(through, 1) : null,
    };
  });
}

// ========================================================= the year's statement

const yearInput = z.object({ place: placeKeySchema, year: z.coerce.number().int().min(1900).max(2200).nullable().catch(null) });

type Flow = { in: Cents; out: Cents };

/**
 * البيان السنوي over a scouting year (1 September to 31 August, D111): the
 * balance it began with, each month's in and out and the balance after it,
 * what came in and went out by kind, and the balance it ended with.
 */
export async function getFundYear(actor: Actor, input: { place: string; year?: string | number }) {
  const wanted = parseInput(yearInput, { year: null, ...input });
  return read(async (db) => {
    const { place } = await fundFor(db, actor, wanted.place);
    const here = placeColumns(place);
    const today = beirutToday();
    const first = await db.fundEntry.findFirst({ where: here, orderBy: { date: "asc" }, select: { date: true } });
    const current = scoutingYearOf(today);
    const oldest = scoutingYearOf(first?.date ?? today);
    const years = Array.from({ length: current - oldest + 1 }, (_, i) => current - i);
    const startYear = wanted.year && years.includes(wanted.year) ? wanted.year : current;
    const { from, to } = scoutingYear(startYear);

    const [opening, rows, audits] = await Promise.all([
      balanceBefore(db, place, from),
      db.fundEntry.findMany({
        where: { ...here, cancelledAt: null, date: { gte: from, lte: to } },
        select: { date: true, direction: true, currency: true, amount: true, kind: true },
      }),
      db.fundAudit.findMany({ where: { ...here, throughDate: { gte: from, lte: to } }, orderBy: { throughDate: "asc" } }),
    ]);

    const flows = () => ({ USD: { in: 0, out: 0 }, LBP: { in: 0, out: 0 } }) as PerCurrency<Flow>;
    const byMonth = new Map<string, PerCurrency<Flow>>();
    const byKind = new Map<FundKindKey, PerCurrency<Flow>>();
    for (const r of rows) {
      const cents = toCents(r.amount);
      for (const [map, key] of [
        [byMonth, monthKey(r.date)],
        [byKind, r.kind],
      ] as [Map<string, PerCurrency<Flow>>, string][]) {
        const f = map.get(key) ?? flows();
        f[r.currency][r.direction === "IN" ? "in" : "out"] += cents;
        map.set(key, f);
      }
    }
    const balance = { ...opening };
    const months = monthsBetween(from, to).map(({ year, month }) => {
      const key = `${year}-${String(month).padStart(2, "0")}`;
      const f = byMonth.get(key) ?? flows();
      for (const c of FUND_CURRENCIES) balance[c] += f[c].in - f[c].out;
      return { key, year, month, flows: f, balance: { ...balance }, later: monthRange(year, month).from > today };
    });
    const sum = (c: FundCurrencyKey, d: keyof Flow) => months.reduce((s, m) => s + m.flows[c][d], 0);
    return {
      place: head(place),
      startYear,
      label: scoutingYearLabel(startYear),
      years,
      from,
      to,
      opening,
      months,
      kinds: FUND_KINDS.filter((k) => byKind.has(k)).map((kind) => ({ kind, flows: byKind.get(kind)! })),
      total: { USD: { in: sum("USD", "in"), out: sum("USD", "out") }, LBP: { in: sum("LBP", "in"), out: sum("LBP", "out") } } as PerCurrency<Flow>,
      closing: balance,
      audits: audits.map((a) => ({ id: a.id, throughDate: a.throughDate, balance: { USD: toCents(a.balanceUsd), LBP: toCents(a.balanceLbp) } })),
    };
  });
}
