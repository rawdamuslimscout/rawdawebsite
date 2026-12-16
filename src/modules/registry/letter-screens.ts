import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { roleGrants, type Grants } from "@/modules/access";
import { beirutToday } from "@/lib/beirut-day";
import { actorGrants, type Actor } from "./access";
import { idSchema, parseInput, read, textSchema, type Tx } from "./common";
import { fail } from "./errors";
import { LETTER_DIRECTIONS, letterNumber, letterPlaceKey, type LetterDirectionKey } from "./letter-rules";
import {
  groupPlace,
  keepsLetters,
  leadsLetters,
  loadLetterPlace,
  placeColumns,
  readsLetters,
  TROOP_PLACE,
  unitPlace,
  waitingAt,
  type LetterPlace,
} from "./letters";

/** What the letters' pages read (increment 12b1). Who may: letters.ts. */

// ================================================================== places

/** Every level of the troop, in the order of the lists: the troop, the units, their groups. */
async function allPlaces(db: Tx) {
  const units = await db.orgNode.findMany({
    where: { kind: "unit" },
    orderBy: [{ order: "asc" }, { title: "asc" }],
    select: {
      id: true,
      title: true,
      stage: { select: { registryStage: { select: { groupTermAr: true, groupOffices: true, isActive: true } } } },
      scoutGroups: { orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } },
    },
  });
  return units.map((u) => {
    const stage = u.stage?.registryStage?.isActive ? u.stage.registryStage : null;
    return { unit: unitPlace(u), groups: u.scoutGroups.map((g) => ({ ...groupPlace(g, { id: u.id, title: u.title, stage }), name: g.name })) };
  });
}

/** The registers the reader reads. One that takes no letters (an archived group's) only if it has some. */
async function readablePlaces(db: Tx, grants: Grants): Promise<LetterPlace[]> {
  const places = [TROOP_PLACE, ...(await allPlaces(db)).flatMap((u) => [u.unit, ...u.groups])].filter((p) => readsLetters(grants, p));
  const closed = places.filter((p) => !p.open).map((p) => p.groupId!);
  const kept = closed.length
    ? new Set((await db.letter.findMany({ where: { groupId: { in: closed } }, distinct: ["groupId"], select: { groupId: true } })).map((l) => l.groupId))
    : new Set<string | null>();
  return places.filter((p) => p.open || kept.has(p.groupId));
}

const LETTER_PERMISSIONS = ["letters.read", "letters.oversee", "letters.manage"] as const;

/** Whether the menu shows «الصادر والوارد». A cubs' group has no offices, so its leader no register. */
export async function seesLetters(db: Tx, grants: Grants): Promise<boolean> {
  const own = grants.grants.filter((g) => LETTER_PERMISSIONS.some((p) => roleGrants(g, p)));
  if (own.some((g) => g.scope.type !== "GROUP")) return true;
  return own.length > 0 && (await readablePlaces(db, grants)).length > 0;
}

/** The places of the reader's own grants for which `holds` is true. */
async function ownPlaces(db: Tx, grants: Grants, holds: (p: { level: LetterPlace["level"]; unitId: string | null; groupId: string | null }) => boolean) {
  const groupIds = grants.grants.flatMap((g) => (g.scope.type === "GROUP" ? [g.scope.groupId] : []));
  const groups = groupIds.length ? await db.scoutGroup.findMany({ where: { id: { in: groupIds } }, select: { id: true, unitId: true } }) : [];
  const places = new Map<string, { level: LetterPlace["level"]; unitId: string | null; groupId: string | null }>();
  for (const { scope } of grants.grants) {
    const group = scope.type === "GROUP" ? groups.find((g) => g.id === scope.groupId) : null;
    if (scope.type === "GROUP" && !group) continue;
    const place =
      scope.type === "ORGANIZATION"
        ? placeColumns(TROOP_PLACE)
        : scope.type === "UNIT"
          ? { level: "UNIT" as const, unitId: scope.unitId, groupId: null }
          : { level: "GROUP" as const, unitId: group!.unitId, groupId: group!.id };
    if (holds(place)) places.set(letterPlaceKey(place), place);
  }
  return [...places.values()];
}

const undecided = { direction: "INCOMING", cancelledAt: null, decision: null } as const satisfies Prisma.LetterWhereInput;

/**
 * For the home page: the letters from inside the troop waiting to be recorded
 * in the registers the reader keeps, and those waiting for a decision there
 * and at the levels they lead. Null when there are neither such registers.
 */
export async function countLetters(actor: Actor): Promise<{ toRecord: number; toDecide: number } | null> {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const kept = await ownPlaces(db, grants, (p) => keepsLetters(grants, p));
    const decided = await ownPlaces(db, grants, (p) => keepsLetters(grants, p) || leadsLetters(grants, p));
    if (!decided.length) return null;
    const [toRecord, toDecide] = await Promise.all([
      kept.length ? db.letter.count({ where: { OR: kept.map(waitingAt) } }) : 0,
      db.letter.count({ where: { ...undecided, OR: decided.map(placeColumns) } }),
    ]);
    return { toRecord, toDecide };
  });
}

/** «الصادر والوارد»: the registers the reader reads, with this year's letters and what waits in each. */
export async function getLettersScreen(actor: Actor) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const places = await readablePlaces(db, grants);
    if (!places.length) fail("FORBIDDEN");
    const year = beirutToday().getUTCFullYear();
    const here = { OR: places.map(placeColumns) };
    const by = ["level", "unitId", "groupId", "direction"] as const;
    const [recorded, waiting, open] = await Promise.all([
      db.letter.groupBy({ by: [...by], where: { ...here, year, cancelledAt: null }, _count: { _all: true } }),
      db.letter.groupBy({ by: ["toLevel", "toUnitId", "toGroupId"], where: { OR: places.map(waitingAt) }, _count: { _all: true } }),
      db.letter.groupBy({ by: [...by], where: { ...here, ...undecided }, _count: { _all: true } }),
    ]);
    return {
      year,
      places: places.map((p) => {
        const count = (direction: LetterDirectionKey) =>
          recorded.find((r) => r.direction === direction && letterPlaceKey(r) === p.key)?._count._all ?? 0;
        return {
          key: p.key,
          level: p.level,
          title: p.title,
          open: p.open,
          keeps: keepsLetters(grants, p),
          outgoing: count("OUTGOING"),
          incoming: count("INCOMING"),
          toRecord: waiting.find((w) => letterPlaceKey({ unitId: w.toUnitId, groupId: w.toGroupId }) === p.key)?._count._all ?? 0,
          toDecide: open.find((o) => letterPlaceKey(o) === p.key)?._count._all ?? 0,
        };
      }),
    };
  });
}

// ============================================================== one register

/** More letters than a register has in a year; the list says when it stops there. */
const REGISTER_ROWS = 1000;

const registerInput = z.object({
  place: z.string().trim().max(80),
  direction: z.enum(LETTER_DIRECTIONS).catch("INCOMING"),
  year: z.coerce.number().int().min(1900).max(2200).nullable().catch(null),
  q: textSchema(100).catch(""),
});

const LIVE_FILES = { where: { withdrawnAt: null } } as const;
const NUMBERS = { id: true, direction: true, number: true, year: true } as const;

/** «رقم» or «رقم/سنة» finds a number; anything else the subject, the other side and the sender's number. */
function searchWhere(q: string): Prisma.LetterWhereInput {
  if (!q) return {};
  const number = /^(\d{1,5})(?:\s*\/\s*\d{4})?$/.exec(q);
  const contains = { contains: q, mode: "insensitive" as const };
  return { OR: [...(number ? [{ number: Number(number[1]) }] : []), { subject: contains }, { party: contains }, { senderNumber: contains }] };
}

export async function getLetterRegister(actor: Actor, input: { place: string; direction?: string; year?: string; q?: string }) {
  const wanted = parseInput(registerInput, { direction: "INCOMING", year: null, q: "", ...input });
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const place = await loadLetterPlace(db, wanted.place);
    if (!readsLetters(grants, place)) fail("FORBIDDEN");
    const here = placeColumns(place);
    const thisYear = beirutToday().getUTCFullYear();
    const years = [
      ...new Set([thisYear, ...(await db.letter.findMany({ where: here, distinct: ["year"], select: { year: true } })).map((l) => l.year)]),
    ].sort((a, b) => b - a);
    const year = wanted.year && years.includes(wanted.year) ? wanted.year : thisYear;
    const [rows, waiting, toDecide] = await Promise.all([
      db.letter.findMany({
        where: { ...here, direction: wanted.direction, year, ...searchWhere(wanted.q) },
        orderBy: { serial: "desc" },
        take: REGISTER_ROWS + 1,
        select: {
          ...NUMBERS,
          serial: true,
          date: true,
          subject: true,
          party: true,
          senderNumber: true,
          notes: true,
          toLevel: true,
          decision: true,
          decisionNote: true,
          cancelledAt: true,
          replyTo: { select: NUMBERS },
          source: { select: { cancelledAt: true, _count: { select: { files: LIVE_FILES } } } },
          receivedAs: { where: { cancelledAt: null }, select: { ...NUMBERS, decision: true } },
          _count: { select: { files: LIVE_FILES } },
        },
      }),
      waitingLetters(db, place),
      db.letter.count({ where: { ...here, ...undecided } }),
    ]);
    return {
      place: { key: place.key, title: place.title, level: place.level, open: place.open },
      keeps: keepsLetters(grants, place),
      /** The reader's only register: no list of registers to go back to. */
      alone: (await readablePlaces(db, grants)).length === 1,
      direction: wanted.direction,
      year,
      years,
      q: wanted.q,
      toDecide,
      waiting,
      more: rows.length > REGISTER_ROWS,
      letters: rows.slice(0, REGISTER_ROWS).map(({ source, receivedAs, replyTo, _count, ...l }) => ({
        ...l,
        files: _count.files + (source?._count.files ?? 0),
        inside: l.toLevel !== null || source !== null,
        replyTo: replyTo ? letterNumber(replyTo) : null,
        cancelledBySender: !!source?.cancelledAt,
        /** Sent inside the troop: its number at the receiver, null while it waits there. */
        receivedAs: receivedAs[0] ? { number: letterNumber(receivedAs[0]), decision: receivedAs[0].decision } : null,
      })),
    };
  });
}

/** The letters from other levels that wait for a number here. */
async function waitingLetters(db: Tx, place: LetterPlace) {
  const rows = await db.letter.findMany({
    where: waitingAt(place),
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    take: 200,
    select: { ...NUMBERS, date: true, subject: true, unitId: true, groupId: true, _count: { select: { files: LIVE_FILES } } },
  });
  const titles = new Map<string, string>();
  for (const key of new Set(rows.map(letterPlaceKey))) titles.set(key, (await loadLetterPlace(db, key)).title);
  return rows.map((l) => ({
    id: l.id,
    number: letterNumber(l),
    date: l.date,
    subject: l.subject,
    from: titles.get(letterPlaceKey(l))!,
    files: l._count.files,
  }));
}

// ================================================================= the forms

const fileSelect = {
  id: true,
  originalName: true,
  mimeType: true,
  sizeBytes: true,
  uploadedAt: true,
  withdrawnAt: true,
  withdrawReason: true,
} as const satisfies Prisma.RegisterFileSelect;

/** The letters of the other direction a letter may answer: the latest not cancelled, and the one it answers now. */
async function replyOptions(db: Tx, place: { level: LetterPlace["level"]; unitId: string | null; groupId: string | null }, direction: LetterDirectionKey, current: string | null = null) {
  const select = { ...NUMBERS, subject: true, party: true } as const;
  const other = direction === "OUTGOING" ? "INCOMING" : "OUTGOING";
  const rows = await db.letter.findMany({
    where: { ...placeColumns(place), direction: other, cancelledAt: null },
    orderBy: { serial: "desc" },
    take: 200,
    select,
  });
  if (current && !rows.some((r) => r.id === current)) {
    const kept = await db.letter.findUnique({ where: { id: current }, select });
    if (kept) rows.push(kept);
  }
  return rows.map((r) => ({ id: r.id, number: letterNumber(r), subject: r.subject, party: r.party }));
}

const formInput = z.object({
  place: z.string().trim().max(80),
  direction: z.enum(LETTER_DIRECTIONS).catch("INCOMING"),
  /** The letter it answers. */
  replyTo: idSchema.nullable().catch(null),
  /** A letter from another level of the troop, to record here. */
  source: idSchema.nullable().catch(null),
});

/** The form of a new letter, for whoever keeps the register. */
export async function getLetterForm(actor: Actor, input: { place: string; direction?: string; replyTo?: string; source?: string }) {
  const wanted = parseInput(formInput, { replyTo: null, source: null, direction: "INCOMING", ...input });
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const place = await loadLetterPlace(db, wanted.place);
    if (!keepsLetters(grants, place)) fail("FORBIDDEN");
    if (!place.open) fail("LETTER_REGISTER_NOT_FOUND");
    const head = { place: { key: place.key, title: place.title }, today: beirutToday() };

    if (wanted.source) {
      const source = await db.letter.findFirst({
        where: { id: wanted.source, ...waitingAt(place) },
        select: { ...NUMBERS, date: true, subject: true, unitId: true, groupId: true, files: { ...LIVE_FILES, orderBy: { uploadedAt: "asc" }, select: fileSelect } },
      });
      if (!source) fail("LETTER_NOT_FOUND");
      return {
        ...head,
        direction: "INCOMING" as const,
        first: (await db.letter.count({ where: { ...placeColumns(place), direction: "INCOMING" } })) === 0,
        source: {
          id: source.id,
          number: letterNumber(source),
          date: source.date,
          subject: source.subject,
          from: (await loadLetterPlace(db, letterPlaceKey(source))).title,
          files: source.files,
        },
        replies: [],
        reply: null,
        targets: null,
      };
    }

    const direction = wanted.direction;
    const replies = await replyOptions(db, place, direction);
    const answered = wanted.replyTo
      ? await db.letter.findFirst({
          where: { id: wanted.replyTo, ...placeColumns(place), direction: direction === "OUTGOING" ? "INCOMING" : "OUTGOING", cancelledAt: null },
          select: { id: true, party: true, source: { select: { unitId: true, groupId: true } } },
        })
      : null;
    if (answered && !replies.some((r) => r.id === answered.id)) replies.push(...(await replyOptions(db, place, direction, answered.id)).slice(-1));
    return {
      ...head,
      direction,
      first: (await db.letter.count({ where: { ...placeColumns(place), direction } })) === 0,
      source: null,
      replies,
      /** Opened from the letter it answers: to whoever sent that one. */
      reply: answered && {
        id: answered.id,
        to: direction === "OUTGOING" && answered.source ? letterPlaceKey(answered.source) : null,
        party: answered.source ? "" : answered.party,
      },
      targets: direction === "OUTGOING" ? await letterTargets(db, place) : null,
    };
  });
}

/** The levels a letter may be sent to: every one with a register, but itself. */
async function letterTargets(db: Tx, place: LetterPlace) {
  const units = await allPlaces(db);
  const takes = (p: LetterPlace) => p.open && p.key !== place.key;
  return {
    troop: takes(TROOP_PLACE),
    units: units.filter((u) => takes(u.unit)).map((u) => ({ key: u.unit.key, title: u.unit.title })),
    groups: units.flatMap((u) => {
      const groups = u.groups.filter(takes).map((g) => ({ key: g.key, title: g.name }));
      return groups.length ? [{ unit: u.unit.title, groups }] : [];
    }),
  };
}

// ================================================================ one letter

export async function getLetter(actor: Actor, placeKey: string, letterId: string) {
  const id = parseInput(idSchema, letterId);
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const place = await loadLetterPlace(db, parseInput(z.string().trim().max(80), placeKey));
    if (!readsLetters(grants, place)) fail("FORBIDDEN");
    const files = { orderBy: { uploadedAt: "asc" }, select: { ...fileSelect, uploadedById: true, withdrawnById: true } } as const;
    const row = await db.letter.findFirst({
      where: { id, ...placeColumns(place) },
      include: {
        files,
        source: { select: { ...NUMBERS, unitId: true, groupId: true, date: true, cancelledAt: true, cancelReason: true, files } },
        receivedAs: {
          orderBy: { createdAt: "desc" },
          select: { ...NUMBERS, date: true, decision: true, cancelledAt: true },
        },
        replyTo: { select: { ...NUMBERS, subject: true, cancelledAt: true } },
        replies: { orderBy: { serial: "asc" }, select: { ...NUMBERS, subject: true, cancelledAt: true } },
      },
    });
    if (!row) fail("LETTER_NOT_FOUND");
    const { source, receivedAs, replyTo, replies, ...letter } = row;

    const keeps = keepsLetters(grants, place);
    const userIds = [
      letter.createdById,
      letter.updatedById,
      letter.decidedById,
      letter.cancelledById,
      ...letter.files.flatMap((f) => [f.uploadedById, f.withdrawnById]),
    ].filter((x): x is string => !!x);
    const names = new Map((await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, displayName: true } })).map((u) => [u.id, u.displayName]));
    const by = (userId: string | null) => (userId ? (names.get(userId) ?? null) : null);
    const line = (l: { id: string; direction: LetterDirectionKey; number: number; year: number; subject: string; cancelledAt: Date | null }) => ({
      id: l.id,
      number: letterNumber(l),
      subject: l.subject,
      cancelled: l.cancelledAt !== null,
    });

    const to = letter.toLevel && { level: letter.toLevel, unitId: letter.toUnitId, groupId: letter.toGroupId };
    const from = source && { level: source.groupId ? ("GROUP" as const) : source.unitId ? ("UNIT" as const) : ("TROOP" as const), unitId: source.unitId, groupId: source.groupId };
    const received = receivedAs.find((r) => !r.cancelledAt) ?? null;
    return {
      place: { key: place.key, title: place.title, open: place.open },
      letter: {
        id: letter.id,
        direction: letter.direction,
        number: letterNumber(letter),
        serial: letter.serial,
        date: letter.date,
        subject: letter.subject,
        party: letter.party,
        senderNumber: letter.senderNumber,
        notes: letter.notes,
        decision: letter.decision,
        decisionNote: letter.decisionNote,
        decidedAt: letter.decidedAt,
        decidedBy: by(letter.decidedById),
        cancelledAt: letter.cancelledAt,
        cancelledBy: by(letter.cancelledById),
        cancelReason: letter.cancelReason,
        createdAt: letter.createdAt,
        createdBy: by(letter.createdById),
        updatedAt: letter.updatedById ? letter.updatedAt : null,
        updatedBy: by(letter.updatedById),
      },
      files: letter.files.map(({ uploadedById, withdrawnById, ...f }) => ({ ...f, uploadedBy: by(uploadedById), withdrawnBy: by(withdrawnById) })),
      /** INCOMING from inside the troop: the sender's entry, with its files. The link is for those who read their register. */
      source: source && {
        number: letterNumber(source),
        date: source.date,
        cancelledAt: source.cancelledAt,
        cancelReason: source.cancelReason,
        files: source.files.filter((f) => !f.withdrawnAt).map(({ uploadedById: _u, withdrawnById: _w, ...f }) => f),
        withdrawnFiles: source.files.filter((f) => f.withdrawnAt).length,
        href: readsLetters(grants, from!) ? `/admin/letters/${letterPlaceKey(from!)}/${source.id}` : null,
      },
      /** OUTGOING inside the troop: how the receiver recorded it, or null while it waits there. */
      sentInside: !!to,
      received: received && {
        number: letterNumber(received),
        date: received.date,
        decision: received.decision,
        href: readsLetters(grants, to!) ? `/admin/letters/${letterPlaceKey(to!)}/${received.id}` : null,
      },
      replyTo: replyTo && line(replyTo),
      replies: replies.map(line),
      can: {
        change: keeps && !letter.cancelledAt,
        /** What the sender sent is fixed once the receiver recorded it. */
        changeSent: keeps && !letter.cancelledAt && !received && !source,
        addFiles: keeps && !letter.cancelledAt && !received,
        withdrawFiles: keeps && (!!letter.cancelledAt || !received),
        openWithdrawn: keeps,
        /** Where its numbers start, while it is the register's only letter. */
        renumber:
          keeps &&
          !letter.cancelledAt &&
          !received &&
          (await db.letter.count({ where: { ...placeColumns(place), direction: letter.direction, id: { not: letter.id } } })) === 0,
        reply: keeps && !letter.cancelledAt && place.open,
      },
      replyOptions: keeps && !letter.cancelledAt ? await replyOptions(db, place, letter.direction, letter.replyToId) : [],
      numbers: { serial: letter.serial, number: letter.number, year: letter.year },
      replyToId: letter.replyToId,
    };
  });
}
