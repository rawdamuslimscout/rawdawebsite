import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { roleGrants, type Grants } from "@/modules/access";
import { beirutToday } from "@/lib/beirut-day";
import { actorGrants, type Actor } from "./access";
import { idSchema, parseInput, read, type Tx } from "./common";
import { fail } from "./errors";
import { keepsStore, lastStocktake, lendableMembers, readsStore, storeHoldings, storeKey } from "./equipment";
import { available, loanState, type Holding } from "./equipment-rules";
import { toCents, type Cents, type FundCurrencyKey } from "./fund-rules";
import { allUnitPlaces, loadRegisterPlace, placeColumns, readablePlaces, TROOP_PLACE, type PlaceIds, type RegisterPlace } from "./register-places";
import { MAX_FIRST_NUMBER, registerPlaceKey } from "./register-rules";

/** What the stores' pages read (increment 12d). Who may: equipment.ts. */

const EQUIPMENT_PERMISSIONS = ["equipment.read", "equipment.oversee", "equipment.manage"] as const;
const placeKeySchema = z.string().trim().max(80);
const NONE: Holding = { held: 0, onLoan: 0 };

// ================================================================== places

/** The stores the reader reads. One that takes nothing new (an archived group's) only if it has lines. */
const readableStores = (db: Tx, grants: Grants) =>
  readablePlaces(
    db,
    (p) => readsStore(grants, p),
    async (groupIds) => (await db.equipmentItem.findMany({ where: { groupId: { in: groupIds } }, distinct: ["groupId"], select: { groupId: true } })).map((e) => e.groupId),
  );

/** Whether the menu shows «التجهيزات». A cubs' group has no offices, so its leader no store. */
export async function seesEquipment(db: Tx, grants: Grants): Promise<boolean> {
  const own = grants.grants.filter((g) => EQUIPMENT_PERMISSIONS.some((p) => roleGrants(g, p)));
  if (own.some((g) => g.scope.type !== "GROUP")) return true;
  return own.length > 0 && (await readableStores(db, grants)).length > 0;
}

/** Every level's title, by the database's store key: '' the troop's. */
async function storeTitles(db: Tx) {
  const titles = new Map<string, string>([["", TROOP_PLACE.title]]);
  for (const u of await allUnitPlaces(db)) {
    titles.set(u.unit.unitId!, u.unit.title);
    for (const g of u.groups) titles.set(g.groupId!, g.title);
  }
  return (p: { unitId: string | null; groupId: string | null }) => titles.get(storeKey(p)) ?? "";
}

/** The open stores a line may move to, or a loan go to: every level of the troop but this one. */
async function otherOpenStores(db: Tx, place: PlaceIds) {
  const all = [TROOP_PLACE, ...(await allUnitPlaces(db)).flatMap((u) => [u.unit, ...u.groups])];
  return all.filter((p) => p.open && storeKey(p) !== storeKey(place)).map((p) => ({ key: p.key, title: p.title, level: p.level }));
}

/** Loans of `places` out (some line not returned) and late. */
async function overdueLoans(db: Tx, places: PlaceIds[], today: Date) {
  if (!places.length) return [];
  return db.equipmentLoan.findMany({
    where: { OR: places.map(placeColumns), cancelledAt: null, dueOn: { lt: today }, items: { some: { returnedOn: null } } },
    select: { id: true, level: true, unitId: true, groupId: true },
  });
}

/** For the home page: the loans late in the stores the reader keeps. Null for whoever keeps none. */
export async function countEquipment(actor: Actor): Promise<{ overdue: number } | null> {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    if (!grants.grants.some((g) => roleGrants(g, "equipment.manage"))) return null;
    const kept = (await readableStores(db, grants)).filter((p) => keepsStore(grants, p));
    return { overdue: (await overdueLoans(db, kept, beirutToday())).length };
  });
}

type PerCurrency<T> = Record<FundCurrencyKey, T>;

/** The value of what lines hold, per currency, where it is known. */
function valueOf(lines: { unitValue: Prisma.Decimal | null; currency: FundCurrencyKey | null; held: number }[]): PerCurrency<Cents> {
  const out: PerCurrency<Cents> = { USD: 0, LBP: 0 };
  for (const l of lines) if (l.unitValue && l.currency && l.held > 0) out[l.currency] += toCents(l.unitValue) * l.held;
  return out;
}

/** «التجهيزات»: the stores the reader reads, with what each holds and its late loans. */
export async function getStoresScreen(actor: Actor) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const places = await readableStores(db, grants);
    if (!places.length) fail("FORBIDDEN");
    const today = beirutToday();
    const [items, late, stocktakes] = await Promise.all([
      db.equipmentItem.findMany({ where: { OR: places.map(placeColumns), cancelledAt: null }, select: { id: true, unitId: true, groupId: true } }),
      overdueLoans(db, places, today),
      db.equipmentStocktake.groupBy({ by: ["level", "unitId", "groupId"], where: { OR: places.map(placeColumns) }, _max: { date: true } }),
    ]);
    const holdings = await Promise.all(places.map((p) => storeHoldings(db, p)));
    return {
      places: places.map((p, n) => {
        const h = [...holdings[n].values()].filter((x) => x.held > 0);
        return {
          key: p.key,
          level: p.level,
          title: p.title,
          open: p.open,
          keeps: keepsStore(grants, p),
          lines: h.length,
          held: h.reduce((s, x) => s + x.held, 0),
          onLoan: h.reduce((s, x) => s + x.onLoan, 0),
          overdue: late.filter((l) => storeKey(l) === storeKey(p)).length,
          lastStocktake: stocktakes.find((s) => storeKey(s) === storeKey(p))?._max.date ?? null,
          recorded: items.some((i) => storeKey(i) === storeKey(p)),
        };
      }),
      today,
    };
  });
}

// =============================================================== one store

/** The store, for its readers, with who does what there. */
async function storeFor(db: Tx, actor: Actor, key: string) {
  const grants = await actorGrants(db, actor);
  const place = await loadRegisterPlace(db, parseInput(placeKeySchema, key));
  if (!readsStore(grants, place)) fail("FORBIDDEN");
  return { grants, place, keeps: keepsStore(grants, place) };
}

const head = (place: RegisterPlace) => ({ key: place.key, title: place.title, level: place.level, open: place.open });

async function userNames(db: Tx, ids: (string | null)[]) {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  const users = wanted.length ? await db.user.findMany({ where: { id: { in: wanted } }, select: { id: true, displayName: true } }) : [];
  const names = new Map(users.map((u) => [u.id, u.displayName]));
  return (id: string | null) => (id ? (names.get(id) ?? null) : null);
}

const itemSelect = {
  id: true,
  serial: true,
  date: true,
  name: true,
  kind: true,
  quantity: true,
  condition: true,
  unitValue: true,
  currency: true,
  source: true,
  sourceNote: true,
  fromItemId: true,
  cancelledAt: true,
} as const satisfies Prisma.EquipmentItemSelect;

const storeInput = z.object({ place: placeKeySchema, all: z.boolean().default(false) });

/**
 * A store's register: its lines, each with what it holds now (in the store
 * and lent). By default the lines that hold something; `all` adds those that
 * hold nothing any more and the cancelled ones.
 */
export async function getStore(actor: Actor, input: { place: string; all?: boolean }) {
  const wanted = parseInput(storeInput, input);
  return read(async (db) => {
    const { grants, place, keeps } = await storeFor(db, actor, wanted.place);
    const today = beirutToday();
    const [rows, holdings, last, loans, others] = await Promise.all([
      db.equipmentItem.findMany({ where: placeColumns(place), orderBy: { serial: "asc" }, select: itemSelect }),
      storeHoldings(db, place),
      lastStocktake(db, place),
      db.equipmentLoan.findMany({
        where: { ...placeColumns(place), cancelledAt: null, items: { some: { returnedOn: null } } },
        select: { dueOn: true },
      }),
      readableStores(db, grants),
    ]);
    const lines = rows.map((r) => {
      const h = holdings.get(r.id) ?? NONE;
      return { ...r, unitValue: r.unitValue && toCents(r.unitValue), cancelled: r.cancelledAt !== null, held: h.held, onLoan: h.onLoan, inStore: available(h) };
    });
    const standing = lines.filter((l) => !l.cancelled && l.held > 0);
    return {
      place: head(place),
      keeps,
      alone: others.length === 1,
      all: wanted.all,
      lines: wanted.all ? lines : standing,
      hidden: lines.length - standing.length,
      totals: {
        lines: standing.length,
        held: standing.reduce((s, l) => s + l.held, 0),
        onLoan: standing.reduce((s, l) => s + l.onLoan, 0),
        value: valueOf(rows.map((r) => ({ ...r, held: holdings.get(r.id)?.held ?? 0 }))),
      },
      loans: { out: loans.length, overdue: loans.filter((l) => l.dueOn < today).length },
      lastStocktake: last && { id: last.id, date: last.date },
      stocktakeToday: !!last && last.date >= today,
      first: rows.length === 0,
      today,
    };
  });
}

/** The form of a new line, for whoever keeps the store. */
export async function getEquipmentItemForm(actor: Actor, placeKey: string) {
  return read(async (db) => {
    const { place, keeps } = await storeFor(db, actor, placeKey);
    if (!keeps) fail("FORBIDDEN");
    if (!place.open) fail("EQUIPMENT_CLOSED");
    const last = await lastStocktake(db, place);
    return {
      place: head(place),
      today: beirutToday(),
      first: (await db.equipmentItem.count({ where: placeColumns(place) })) === 0,
      maxFirstNumber: MAX_FIRST_NUMBER,
      /** Nothing is dated before it. */
      minDate: last?.date ?? null,
    };
  });
}

// ================================================================ one line

/** What a loan says of its borrower: a member's name, a level's title, a name. */
type BorrowerRow = {
  borrowerKind: "MEMBER" | "PLACE" | "OUTSIDE";
  member: { id: string; fullName: string; memberCode: string } | null;
  borrowerUnitId: string | null;
  borrowerGroupId: string | null;
  borrowerName: string;
};
const borrowerSelect = {
  borrowerKind: true,
  member: { select: { id: true, fullName: true, memberCode: true } },
  borrowerUnitId: true,
  borrowerGroupId: true,
  borrowerName: true,
} as const satisfies Prisma.EquipmentLoanSelect;
const borrowerOf = (l: BorrowerRow, title: (p: { unitId: string | null; groupId: string | null }) => string) =>
  l.borrowerKind === "MEMBER"
    ? { kind: l.borrowerKind, name: l.member?.fullName ?? "", memberId: l.member?.id ?? null, code: l.member?.memberCode ?? null }
    : l.borrowerKind === "PLACE"
      ? { kind: l.borrowerKind, name: title({ unitId: l.borrowerUnitId, groupId: l.borrowerGroupId }), memberId: null, code: null }
      : { kind: l.borrowerKind, name: l.borrowerName, memberId: null, code: null };

/** A line's page: its details, what it holds, what left it, its loans and stocktakes, and the line it came from. */
export async function getEquipmentItem(actor: Actor, placeKey: string, itemId: string) {
  const id = parseInput(idSchema, itemId);
  return read(async (db) => {
    const { place, keeps } = await storeFor(db, actor, placeKey);
    const row = await db.equipmentItem.findFirst({
      where: { id, ...placeColumns(place) },
      include: {
        fromItem: { select: { id: true, serial: true, level: true, unitId: true, groupId: true } },
        madeBy: { select: { id: true, kind: true, cancelledAt: true, stocktakeLineId: true } },
        movements: {
          orderBy: [{ date: "asc" }, { createdAt: "asc" }],
          include: { toItem: { select: { id: true, serial: true, level: true, unitId: true, groupId: true, condition: true } } },
        },
        loanItems: {
          orderBy: { loan: { lentOn: "desc" } },
          include: { loan: { select: { id: true, serial: true, lentOn: true, dueOn: true, cancelledAt: true, ...borrowerSelect } } },
        },
        stocktakeLines: { orderBy: { stocktake: { date: "desc" } }, include: { stocktake: { select: { id: true, date: true } } } },
      },
    });
    if (!row) fail("EQUIPMENT_ITEM_NOT_FOUND");
    const { fromItem, madeBy, movements, loanItems, stocktakeLines, ...item } = row;
    const today = beirutToday();
    const [holding, last, title, others] = await Promise.all([
      storeHoldings(db, place).then((h) => h.get(item.id) ?? NONE),
      lastStocktake(db, place),
      storeTitles(db),
      keeps ? otherOpenStores(db, place) : Promise.resolve([]),
    ]);
    const by = await userNames(db, [item.createdById, item.updatedById, item.cancelledById, ...movements.flatMap((m) => [m.createdById, m.cancelledById])]);
    const standing = !item.cancelledAt;
    const afterStocktake = (at: Date) => !last || at >= last.createdAt;
    const used = movements.some((m) => !m.cancelledAt) || loanItems.some((l) => !l.loan.cancelledAt) || stocktakeLines.length > 0;
    const change = keeps && standing;
    // Lines a movement made: their own use decides whether it may be cancelled (the database checks it again).
    const madeIds = movements.flatMap((m) => (m.toItem && !m.cancelledAt ? [m.toItem.id] : []));
    const madeUsed = new Set(
      madeIds.length
        ? [
            ...(await db.equipmentMovement.findMany({ where: { itemId: { in: madeIds }, cancelledAt: null }, select: { itemId: true } })).map((m) => m.itemId),
            ...(await db.equipmentLoanItem.findMany({ where: { itemId: { in: madeIds }, loan: { cancelledAt: null } }, select: { itemId: true } })).map((m) => m.itemId),
            ...(await db.equipmentStocktakeLine.findMany({ where: { itemId: { in: madeIds } }, select: { itemId: true } })).map((m) => m.itemId),
          ]
        : [],
    );
    const targetStocktakes = new Map(
      await Promise.all(
        movements
          .filter((m) => m.kind === "MOVED" && m.toItem && !m.cancelledAt)
          .map(async (m) => [m.id, (await lastStocktake(db, m.toItem!))?.createdAt ?? null] as const),
      ),
    );
    return {
      place: head(place),
      keeps,
      item: {
        ...item,
        unitValue: item.unitValue && toCents(item.unitValue),
        createdBy: by(item.createdById),
        updatedAt: item.updatedById ? item.updatedAt : null,
        updatedBy: by(item.updatedById),
        cancelledBy: by(item.cancelledById),
      },
      holding: { ...holding, inStore: available(holding) },
      /** The line it came from, for one a movement made: where, and how. */
      from: fromItem && madeBy && { id: fromItem.id, serial: fromItem.serial, place: title(fromItem), placeKey: registerPlaceKey(fromItem), kind: madeBy.kind, stocktake: !!madeBy.stocktakeLineId },
      movements: movements.map((m) => ({
        id: m.id,
        kind: m.kind,
        quantity: m.quantity,
        date: m.date,
        reason: m.reason,
        note: m.note,
        to: m.toItem && { id: m.toItem.id, serial: m.toItem.serial, place: title(m.toItem), placeKey: registerPlaceKey(m.toItem), condition: m.toItem.condition },
        stocktake: !!m.stocktakeLineId,
        createdBy: by(m.createdById),
        cancelledAt: m.cancelledAt,
        cancelledBy: by(m.cancelledById),
        cancelReason: m.cancelReason,
        mayCancel:
          keeps &&
          !m.cancelledAt &&
          !m.stocktakeLineId &&
          afterStocktake(m.createdAt) &&
          (!m.toItem || !madeUsed.has(m.toItem.id)) &&
          (!targetStocktakes.get(m.id) || m.createdAt >= targetStocktakes.get(m.id)!),
      })),
      loans: loanItems.map((l) => ({
        id: l.loan.id,
        serial: l.loan.serial,
        lentOn: l.loan.lentOn,
        dueOn: l.loan.dueOn,
        cancelled: l.loan.cancelledAt !== null,
        borrower: borrowerOf(l.loan, title),
        quantity: l.quantity,
        returnedOn: l.returnedOn,
        returnedQuantity: l.returnedQuantity,
        returnCondition: l.returnCondition,
        overdue: !l.loan.cancelledAt && !l.returnedOn && l.loan.dueOn < today,
      })),
      stocktakes: stocktakeLines.map((s) => ({ id: s.stocktake.id, date: s.stocktake.date, expected: s.expected, onLoan: s.onLoan, counted: s.counted, condition: s.condition, conditionFound: s.conditionFound })),
      can: {
        change,
        /** Leave, move, change condition: what is in the store, in an open store. */
        move: change && place.open && available(holding) > 0,
        cancel: change && !used && afterStocktake(item.createdAt) && !(madeBy && !madeBy.cancelledAt),
        renumber: change && (await db.equipmentItem.count({ where: { ...placeColumns(place), id: { not: item.id } } })) === 0,
      },
      /** The stores it may move to. */
      stores: others,
      /** The first day a movement may take. */
      minDate: last && last.date > item.date ? last.date : item.date,
      today,
    };
  });
}

// =================================================================== loans

const loansInput = z.object({ place: placeKeySchema, all: z.boolean().default(false) });

/** A store's loans: those out (late first), or all of them. */
export async function getLoans(actor: Actor, input: { place: string; all?: boolean }) {
  const wanted = parseInput(loansInput, input);
  return read(async (db) => {
    const { place, keeps } = await storeFor(db, actor, wanted.place);
    const today = beirutToday();
    const rows = await db.equipmentLoan.findMany({
      where: { ...placeColumns(place), ...(wanted.all ? {} : { cancelledAt: null, items: { some: { returnedOn: null } } }) },
      orderBy: [{ lentOn: "desc" }, { serial: "desc" }],
      take: 500,
      select: {
        id: true,
        serial: true,
        lentOn: true,
        dueOn: true,
        cancelledAt: true,
        ...borrowerSelect,
        items: { select: { quantity: true, returnedOn: true, returnedQuantity: true, item: { select: { name: true, serial: true } } } },
      },
    });
    const title = await storeTitles(db);
    const loans = rows.map((l) => {
      const state = loanState(l, today);
      return {
        id: l.id,
        serial: l.serial,
        lentOn: l.lentOn,
        dueOn: l.dueOn,
        cancelled: l.cancelledAt !== null,
        state,
        borrower: borrowerOf(l, title),
        lines: l.items.map((i) => ({ name: i.item.name, serial: i.item.serial, quantity: i.quantity, returned: i.returnedOn !== null })),
      };
    });
    if (!wanted.all) loans.sort((a, b) => Number(b.state.overdue) - Number(a.state.overdue) || a.dueOn.getTime() - b.dueOn.getTime());
    return { place: head(place), keeps, all: wanted.all, loans, more: rows.length === 500, today };
  });
}

/** The form of a new loan: what is in the store to lend, and to whom. */
export async function getLoanForm(actor: Actor, placeKey: string) {
  return read(async (db) => {
    const { place, keeps } = await storeFor(db, actor, placeKey);
    if (!keeps) fail("FORBIDDEN");
    if (!place.open) fail("EQUIPMENT_CLOSED");
    const today = beirutToday();
    const [rows, holdings, last, members, stores] = await Promise.all([
      db.equipmentItem.findMany({ where: { ...placeColumns(place), cancelledAt: null }, orderBy: { serial: "asc" }, select: { id: true, serial: true, name: true, kind: true, condition: true, date: true } }),
      storeHoldings(db, place),
      lastStocktake(db, place),
      lendableMembers(db, place, today),
      otherOpenStores(db, place),
    ]);
    return {
      place: head(place),
      today,
      minDate: last?.date ?? null,
      items: rows.map((r) => ({ ...r, inStore: available(holdings.get(r.id) ?? NONE) })).filter((r) => r.inStore > 0),
      members,
      stores,
    };
  });
}

/** A loan's page: to whom, its lines and what came back of each. */
export async function getLoan(actor: Actor, placeKey: string, loanId: string) {
  const id = parseInput(idSchema, loanId);
  return read(async (db) => {
    const { place, keeps } = await storeFor(db, actor, placeKey);
    const loan = await db.equipmentLoan.findFirst({
      where: { id, ...placeColumns(place) },
      include: {
        member: { select: { id: true, fullName: true, memberCode: true } },
        items: { orderBy: { item: { serial: "asc" } }, include: { item: { select: { id: true, serial: true, name: true, kind: true, cancelledAt: true } } } },
      },
    });
    if (!loan) fail("EQUIPMENT_LOAN_NOT_FOUND");
    const today = beirutToday();
    const [title, last] = await Promise.all([storeTitles(db), lastStocktake(db, place)]);
    const by = await userNames(db, [loan.createdById, loan.updatedById, loan.cancelledById, ...loan.items.map((i) => i.returnedById)]);
    const state = loanState(loan, today);
    const standing = !loan.cancelledAt;
    return {
      place: head(place),
      keeps,
      loan: {
        id: loan.id,
        serial: loan.serial,
        lentOn: loan.lentOn,
        dueOn: loan.dueOn,
        notes: loan.notes,
        borrower: borrowerOf(loan, title),
        createdAt: loan.createdAt,
        createdBy: by(loan.createdById),
        updatedAt: loan.updatedById ? loan.updatedAt : null,
        updatedBy: by(loan.updatedById),
        cancelledAt: loan.cancelledAt,
        cancelledBy: by(loan.cancelledById),
        cancelReason: loan.cancelReason,
      },
      state,
      lines: loan.items.map((i) => ({
        id: i.id,
        item: i.item,
        quantity: i.quantity,
        condition: i.condition,
        returnedOn: i.returnedOn,
        returnedQuantity: i.returnedQuantity,
        returnCondition: i.returnCondition,
        returnNote: i.returnNote,
        returnedBy: by(i.returnedById),
      })),
      can: {
        change: keeps && standing && state.out,
        return: keeps && standing && state.out,
        cancel: keeps && standing && loan.items.every((i) => !i.returnedOn) && (!last || loan.createdAt >= last.createdAt),
      },
      /** The first day a return may take. */
      minReturn: last && last.date > loan.lentOn ? last.date : loan.lentOn,
      today,
    };
  });
}

// ============================================================== stocktakes

/** The stocktake's form: every line the store holds, with what should be in the store, what is lent, and its condition. */
export async function getStocktakeForm(actor: Actor, placeKey: string) {
  return read(async (db) => {
    const { place, keeps } = await storeFor(db, actor, placeKey);
    if (!keeps) fail("FORBIDDEN");
    if (!place.open) fail("EQUIPMENT_CLOSED");
    const today = beirutToday();
    const [rows, holdings, last] = await Promise.all([
      db.equipmentItem.findMany({ where: { ...placeColumns(place), cancelledAt: null }, orderBy: { serial: "asc" }, select: { id: true, serial: true, name: true, kind: true, condition: true } }),
      storeHoldings(db, place),
      lastStocktake(db, place),
    ]);
    return {
      place: head(place),
      today,
      last: last && { id: last.id, date: last.date },
      /** One a day: a second today waits for tomorrow. */
      done: !!last && last.date >= today,
      lines: rows
        .map((r) => {
          const h = holdings.get(r.id) ?? NONE;
          return { ...r, expected: available(h), onLoan: h.onLoan, held: h.held };
        })
        .filter((r) => r.held > 0),
    };
  });
}

/** A store's stocktakes, the latest first. */
export async function getStocktakes(actor: Actor, placeKey: string) {
  return read(async (db) => {
    const { place, keeps } = await storeFor(db, actor, placeKey);
    const rows = await db.equipmentStocktake.findMany({
      where: placeColumns(place),
      orderBy: { date: "desc" },
      select: { id: true, date: true, createdById: true, lines: { select: { expected: true, counted: true, condition: true, conditionFound: true } } },
    });
    const by = await userNames(db, rows.map((r) => r.createdById));
    return {
      place: head(place),
      keeps,
      stocktakes: rows.map((r) => ({
        id: r.id,
        date: r.date,
        by: by(r.createdById),
        lines: r.lines.length,
        missing: r.lines.reduce((s, l) => s + l.expected - l.counted, 0),
        conditions: r.lines.filter((l) => l.counted > 0 && l.conditionFound !== l.condition).length,
      })),
    };
  });
}

/**
 * The month's report (تقرير الشهر): a stocktake as it was recorded, with what
 * changed since the previous one (lines that entered, what left, moved or
 * changed condition, loans lent and returned) and what was out on loan.
 */
export async function getStocktakeReport(actor: Actor, placeKey: string, stocktakeId: string) {
  const id = parseInput(idSchema, stocktakeId);
  return read(async (db) => {
    const { place } = await storeFor(db, actor, placeKey);
    const st = await db.equipmentStocktake.findFirst({
      where: { id, ...placeColumns(place) },
      include: { lines: { orderBy: { item: { serial: "asc" } }, include: { item: { select: { id: true, serial: true, name: true, kind: true, unitValue: true, currency: true } } } } },
    });
    if (!st) fail("EQUIPMENT_STOCKTAKE_NOT_FOUND");
    const previous = await db.equipmentStocktake.findFirst({ where: { ...placeColumns(place), date: { lt: st.date } }, orderBy: { date: "desc" }, select: { id: true, date: true, createdAt: true } });
    const since: Prisma.DateTimeFilter = { lte: st.createdAt, ...(previous ? { gt: previous.createdAt } : {}) };
    const here = placeColumns(place);
    const [entered, movements, lent, returned, out, title, by] = await Promise.all([
      db.equipmentItem.findMany({
        where: { ...here, createdAt: since, cancelledAt: null },
        orderBy: { serial: "asc" },
        select: { id: true, serial: true, name: true, quantity: true, condition: true, date: true, source: true, fromItem: { select: { serial: true, level: true, unitId: true, groupId: true } }, madeBy: { select: { kind: true, stocktakeLineId: true } } },
      }),
      db.equipmentMovement.findMany({
        where: { item: here, createdAt: since, cancelledAt: null },
        orderBy: [{ date: "asc" }, { createdAt: "asc" }],
        select: { id: true, kind: true, quantity: true, date: true, reason: true, stocktakeLineId: true, item: { select: { id: true, serial: true, name: true, condition: true } }, toItem: { select: { serial: true, level: true, unitId: true, groupId: true, condition: true } } },
      }),
      db.equipmentLoan.findMany({ where: { ...here, createdAt: since, cancelledAt: null }, orderBy: { serial: "asc" }, select: { id: true, serial: true, lentOn: true, dueOn: true, ...borrowerSelect, items: { select: { quantity: true } } } }),
      db.equipmentLoanItem.findMany({
        where: { loan: { ...here, cancelledAt: null }, returnedAt: since },
        orderBy: { returnedOn: "asc" },
        select: { quantity: true, returnedOn: true, returnedQuantity: true, returnCondition: true, condition: true, item: { select: { serial: true, name: true } }, loan: { select: { id: true, serial: true } } },
      }),
      db.equipmentLoanItem.findMany({
        where: { loan: { ...here, cancelledAt: null, createdAt: { lt: st.createdAt } }, OR: [{ returnedAt: null }, { returnedAt: { gt: st.createdAt } }] },
        orderBy: { loan: { dueOn: "asc" } },
        select: { quantity: true, item: { select: { serial: true, name: true } }, loan: { select: { id: true, serial: true, lentOn: true, dueOn: true, ...borrowerSelect } } },
      }),
      storeTitles(db),
      userNames(db, [st.createdById]),
    ]);
    const lines = st.lines.map((l) => ({
      id: l.id,
      item: { id: l.item.id, serial: l.item.serial, name: l.item.name, kind: l.item.kind },
      expected: l.expected,
      onLoan: l.onLoan,
      counted: l.counted,
      missing: l.expected - l.counted,
      condition: l.condition,
      conditionFound: l.conditionFound,
      note: l.note,
      unitValue: l.item.unitValue && toCents(l.item.unitValue),
      currency: l.item.currency,
    }));
    return {
      place: head(place),
      stocktake: { id: st.id, date: st.date, note: st.note, by: by(st.createdById), createdAt: st.createdAt },
      previous: previous && { id: previous.id, date: previous.date },
      lines,
      totals: {
        lines: lines.length,
        expected: lines.reduce((s, l) => s + l.expected, 0),
        counted: lines.reduce((s, l) => s + l.counted, 0),
        onLoan: lines.reduce((s, l) => s + l.onLoan, 0),
        missing: lines.reduce((s, l) => s + l.missing, 0),
        conditions: lines.filter((l) => l.counted > 0 && l.conditionFound !== l.condition).length,
        /** What the store held after it (counted and lent), where the value is known. */
        value: valueOf(st.lines.map((l) => ({ unitValue: l.item.unitValue, currency: l.item.currency, held: l.counted + l.onLoan }))),
      },
      // What a stocktake found shows in its own report: not again in the next one's.
      entered: entered
        .filter((e) => !e.madeBy?.stocktakeLineId)
        .map(({ fromItem, madeBy, ...e }) => ({ ...e, from: fromItem && { serial: fromItem.serial, place: title(fromItem), kind: madeBy?.kind ?? null } })),
      movements: movements
        .filter((m) => !m.stocktakeLineId)
        .map((m) => ({ ...m, to: m.toItem && { serial: m.toItem.serial, place: title(m.toItem), condition: m.toItem.condition } })),
      lent: lent.map((l) => ({ id: l.id, serial: l.serial, lentOn: l.lentOn, dueOn: l.dueOn, borrower: borrowerOf(l, title), quantity: l.items.reduce((s, i) => s + i.quantity, 0) })),
      returned: returned.map((r) => ({ ...r, lost: r.quantity - (r.returnedQuantity ?? 0) })),
      out: out.map((o) => ({
        loan: { id: o.loan.id, serial: o.loan.serial, lentOn: o.loan.lentOn, dueOn: o.loan.dueOn, borrower: borrowerOf(o.loan, title) },
        item: o.item,
        quantity: o.quantity,
        overdue: o.loan.dueOn < st.date,
      })),
    };
  });
}
