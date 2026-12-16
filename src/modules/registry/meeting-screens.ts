import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { roleGrants, type Grants } from "@/modules/access";
import { beirutToday } from "@/lib/beirut-day";
import { actorGrants, type Actor } from "./access";
import { canManageActivity } from "./activities";
import { idSchema, parseInput, read, textSchema, type Tx } from "./common";
import { fail } from "./errors";
import { letterNumber } from "./letter-rules";
import { readsLetters } from "./letters";
import { addDays, bodyMembersLabel, bodyTitle, followUpState, hijriDate, invitationText, minutesNumber } from "./meeting-rules";
import { approvesMeetings, bodyLeader, keepsMeetings, meetingBody, readsMeetings, seesContent } from "./meetings";
import { loadRegisterPlace, ownPlaces, placeColumns, readablePlaces, type PlaceIds } from "./register-places";
import { registerPlaceKey } from "./register-rules";

/** What the pages of the councils' minutes read (increment 12b2). Who may: meetings.ts. */

const MEETING_PERMISSIONS = ["meetings.read", "meetings.oversee", "meetings.manage", "meetings.approve"] as const;

/** The bodies whose minutes the reader reads. One that takes no new ones (an archived group's) only if it has some. */
const readableBodies = (db: Tx, grants: Grants) =>
  readablePlaces(
    db,
    (p) => readsMeetings(grants, p),
    async (groupIds) => (await db.meeting.findMany({ where: { groupId: { in: groupIds } }, distinct: ["groupId"], select: { groupId: true } })).map((m) => m.groupId),
  );

/** Whether the menu shows «محاضر الجلسات». A cubs' group has no offices, so its leader no minutes. */
export async function seesMeetings(db: Tx, grants: Grants): Promise<boolean> {
  const own = grants.grants.filter((g) => MEETING_PERMISSIONS.some((p) => roleGrants(g, p)));
  if (own.some((g) => g.scope.type !== "GROUP")) return true;
  return own.length > 0 && (await readableBodies(db, grants)).length > 0;
}

const FOLLOWED = { in: ["CLOSED", "APPROVED"] } as const satisfies Prisma.EnumMeetingStateFilter;
const open = { followUp: true, doneOn: null } as const satisfies Prisma.MeetingItemWhereInput;
const late = (today: Date) => ({ ...open, dueDate: { lt: today } }) satisfies Prisma.MeetingItemWhereInput;

/**
 * For the home page: the minutes waiting for the reader's approval, those
 * sent back to them, and the tasks late in the bodies they write for or lead.
 * Null for anyone who does neither.
 */
export async function countMeetings(actor: Actor): Promise<{ toApprove: number; returned: number; late: number } | null> {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const kept = await ownPlaces(db, grants, (p) => keepsMeetings(grants, p));
    const led = await ownPlaces(db, grants, (p) => approvesMeetings(grants, p));
    if (!kept.length && !led.length) return null;
    const [toApprove, returned, lateItems] = await Promise.all([
      led.length ? db.meeting.count({ where: { state: "CLOSED", OR: led.map(placeColumns) } }) : 0,
      kept.length ? db.meeting.count({ where: { state: "DRAFT", cancelledAt: null, returnedAt: { not: null }, OR: kept.map(placeColumns) } }) : 0,
      db.meetingItem.count({ where: { ...late(beirutToday()), meeting: { state: FOLLOWED, OR: [...kept, ...led].map(placeColumns) } } }),
    ]);
    return { toApprove, returned, late: lateItems };
  });
}

/** «محاضر الجلسات»: the bodies the reader reads, with this year's minutes and what waits in each. */
export async function getMeetingsScreen(actor: Actor) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const places = await readableBodies(db, grants);
    if (!places.length) fail("FORBIDDEN");
    const today = beirutToday();
    const year = today.getUTCFullYear();
    const here = { OR: places.map(placeColumns) };
    const by = ["level", "unitId", "groupId"] as const;
    const [written, planned, waiting, items] = await Promise.all([
      db.meeting.groupBy({ by: [...by], where: { ...here, year, cancelledAt: null, state: { not: "PLANNED" } }, _count: { _all: true } }),
      db.meeting.groupBy({ by: [...by], where: { ...here, cancelledAt: null, state: "PLANNED", date: { gte: today } }, _min: { date: true } }),
      db.meeting.groupBy({ by: [...by], where: { ...here, state: "CLOSED" }, _count: { _all: true } }),
      db.meetingItem.findMany({
        where: { ...open, meeting: { ...here, state: FOLLOWED } },
        select: { dueDate: true, doneOn: true, meeting: { select: { unitId: true, groupId: true } } },
      }),
    ]);
    const at = <T extends { unitId: string | null; groupId: string | null }>(rows: T[], key: string) => rows.find((r) => registerPlaceKey(r) === key);
    return {
      year,
      places: places.map((p) => {
        const own = items.filter((i) => registerPlaceKey(i.meeting) === p.key);
        return {
          key: p.key,
          level: p.level,
          title: bodyTitle(p),
          open: p.open,
          keeps: keepsMeetings(grants, p),
          approves: approvesMeetings(grants, p),
          minutes: at(written, p.key)?._count._all ?? 0,
          next: at(planned, p.key)?._min.date ?? null,
          toApprove: at(waiting, p.key)?._count._all ?? 0,
          toDo: own.length,
          late: own.filter((i) => followUpState(i, today) === "LATE").length,
        };
      }),
    };
  });
}

// ============================================================== one body's minutes

/** More meetings than a body holds in a year; the list says when it stops there. */
const REGISTER_ROWS = 500;

const registerInput = z.object({
  place: z.string().trim().max(80),
  year: z.coerce.number().int().min(1900).max(2200).nullable().catch(null),
  q: textSchema(100).catch(""),
});

const LIVE_FILES = { where: { withdrawnAt: null } } as const;

/** «رقم» or «رقم/سنة» finds a number; anything else what the minutes say, and only where the reader may read that. */
function searchWhere(q: string, all: boolean): Prisma.MeetingWhereInput {
  if (!q) return {};
  const number = /^(\d{1,5})(?:\s*\/\s*\d{4})?$/.exec(q);
  const contains = { contains: q, mode: "insensitive" as const };
  const said = { OR: [{ chair: contains }, { items: { some: { OR: [{ text: contains }, { assignee: contains }, { location: contains }] } } }] };
  return { OR: [...(number ? [{ number: Number(number[1]) }] : []), { location: contains }, all ? said : { AND: [{ state: { not: "DRAFT" as const } }, said] }] };
}

export async function getMeetingRegister(actor: Actor, input: { place: string; year?: string; q?: string }) {
  const wanted = parseInput(registerInput, { year: null, q: "", ...input });
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const place = await loadRegisterPlace(db, wanted.place);
    if (!readsMeetings(grants, place)) fail("FORBIDDEN");
    const here = placeColumns(place);
    const keeps = keepsMeetings(grants, place);
    const approves = approvesMeetings(grants, place);
    const today = beirutToday();
    const thisYear = today.getUTCFullYear();
    const years = [
      ...new Set([
        thisYear,
        ...(await db.meeting.findMany({ where: { ...here, state: { not: "PLANNED" } }, distinct: ["year"], select: { year: true } })).map((m) => m.year),
      ]),
    ].sort((a, b) => b - a);
    const year = wanted.year && years.includes(wanted.year) ? wanted.year : thisYear;
    const [rows, planned, toDo] = await Promise.all([
      db.meeting.findMany({
        where: { ...here, state: { not: "PLANNED" }, year, ...searchWhere(wanted.q, keeps || approves) },
        orderBy: { number: "desc" },
        take: REGISTER_ROWS + 1,
        select: {
          id: true,
          state: true,
          number: true,
          year: true,
          date: true,
          hijriOffset: true,
          location: true,
          cancelledAt: true,
          returnedAt: true,
          _count: { select: { files: LIVE_FILES } },
          items: { select: { kind: true, followUp: true, doneOn: true, dueDate: true } },
        },
      }),
      // Planned and not held yet, with those whose day has passed: their minutes wait to be written.
      db.meeting.findMany({
        where: { ...here, state: "PLANNED", cancelledAt: null },
        orderBy: [{ date: "asc" }, { startTime: "asc" }],
        take: 50,
        select: { id: true, date: true, hijriOffset: true, startTime: true, location: true, _count: { select: { items: true } } },
      }),
      db.meetingItem.count({ where: { ...open, meeting: { ...here, state: FOLLOWED } } }),
    ]);
    return {
      place: { key: place.key, title: bodyTitle(place), level: place.level, open: place.open },
      keeps,
      approves,
      /** The reader's only body: no list to go back to. */
      alone: (await readableBodies(db, grants)).length === 1,
      year,
      years,
      q: wanted.q,
      toDo,
      planned: planned.map(({ _count, hijriOffset, ...m }) => ({ ...m, hijri: hijriDate(m.date, hijriOffset), topics: _count.items, passed: m.date < today })),
      more: rows.length > REGISTER_ROWS,
      meetings: rows.slice(0, REGISTER_ROWS).map(({ items, _count, hijriOffset, ...m }) => {
        const shown = keeps || approves || m.state !== "DRAFT";
        return {
          ...m,
          number: minutesNumber(m)!,
          hijri: hijriDate(m.date, hijriOffset),
          files: shown ? _count.files : 0,
          decisions: shown ? items.filter((i) => i.kind === "DECISION").length : 0,
          tasks: shown ? items.filter((i) => i.kind === "TASK").length : 0,
          toDo: m.state === "CLOSED" || m.state === "APPROVED" ? items.filter((i) => i.followUp && !i.doneOn).length : 0,
        };
      }),
    };
  });
}

/** «المتابعة»: the decisions and tasks of one body still open, the late ones first, or those carried out. */
export async function getFollowUp(actor: Actor, input: { place: string; done?: boolean }) {
  const key = parseInput(z.string().trim().max(80), input.place);
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const place = await loadRegisterPlace(db, key);
    if (!readsMeetings(grants, place)) fail("FORBIDDEN");
    const today = beirutToday();
    const where = { followUp: true, meeting: { ...placeColumns(place), state: FOLLOWED } } satisfies Prisma.MeetingItemWhereInput;
    const [rows, toDo] = await Promise.all([
      db.meetingItem.findMany({
        where: { ...where, doneOn: input.done ? { not: null } : null },
        orderBy: input.done ? [{ doneOn: "desc" }, { order: "asc" }] : [{ dueDate: { sort: "asc", nulls: "last" } }, { meeting: { date: "asc" } }, { order: "asc" }],
        take: 300,
        select: { ...itemSelect, meeting: { select: { id: true, number: true, year: true, date: true } } },
      }),
      db.meetingItem.count({ where: { ...where, doneOn: null } }),
    ]);
    return {
      place: { key: place.key, title: bodyTitle(place), open: place.open },
      keeps: keepsMeetings(grants, place),
      alone: (await readableBodies(db, grants)).length === 1,
      today,
      toDo,
      done: !!input.done,
      items: rows.map(({ meeting, ...i }) => ({ ...i, state: followUpState(i, today), meeting: { id: meeting.id, number: minutesNumber(meeting)!, date: meeting.date } })),
    };
  });
}

// =================================================================== the forms

const itemSelect = {
  id: true,
  kind: true,
  text: true,
  assignee: true,
  dueDate: true,
  location: true,
  followUp: true,
  doneOn: true,
  doneNote: true,
} as const satisfies Prisma.MeetingItemSelect;

/** The number the next minutes of each year take. A year with none starts at 1. */
async function nextNumbers(db: Tx, place: PlaceIds): Promise<Record<number, number>> {
  const rows = await db.meeting.groupBy({ by: ["year"], where: { ...placeColumns(place), number: { not: null } }, _max: { number: true } });
  return Object.fromEntries(rows.map((r) => [r.year, (r._max.number ?? 0) + 1]));
}

/** The forms «الدعوة إلى جلسة» and «تسجيل محضر», for the body's secretary. */
export async function getMeetingForm(actor: Actor, input: { place: string }) {
  const key = parseInput(z.string().trim().max(80), input.place);
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const place = await loadRegisterPlace(db, key);
    if (!keepsMeetings(grants, place)) fail("FORBIDDEN");
    if (!place.open) fail("REGISTER_NOT_FOUND");
    const today = beirutToday();
    const [next, last, leader, body] = await Promise.all([
      nextNumbers(db, place),
      // Most bodies meet where and when they met last.
      db.meeting.findFirst({ where: { ...placeColumns(place), cancelledAt: null }, orderBy: [{ date: "desc" }, { createdAt: "desc" }], select: { startTime: true, location: true } }),
      bodyLeader(db, place, today),
      meetingBody(db, place, today),
    ]);
    return {
      place: { key: place.key, title: bodyTitle(place) },
      today,
      first: Object.keys(next).length === 0,
      next,
      defaults: { startTime: last?.startTime ?? "", location: last?.location ?? "", chair: leader },
      names: body.map((b) => b.name),
    };
  });
}

// =================================================================== one meeting

export async function getMeeting(actor: Actor, placeKey: string, meetingId: string) {
  const id = parseInput(idSchema, meetingId);
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const place = await loadRegisterPlace(db, parseInput(z.string().trim().max(80), placeKey));
    if (!readsMeetings(grants, place)) fail("FORBIDDEN");
    const row = await db.meeting.findFirst({
      where: { id, ...placeColumns(place) },
      include: {
        attendance: { orderBy: [{ order: "asc" }, { name: "asc" }] },
        letters: { select: { letter: { select: { id: true, direction: true, number: true, year: true, serial: true, subject: true, party: true, cancelledAt: true } } } },
        items: { orderBy: { order: "asc" }, select: { ...itemSelect, doneById: true, activity: { select: { id: true, title: true, startDate: true, cancelledAt: true } } } },
        files: { orderBy: { uploadedAt: "asc" } },
      },
    });
    if (!row) fail("MEETING_NOT_FOUND");
    const { attendance, letters, items, files, ...m } = row;

    const keeps = keepsMeetings(grants, place);
    const approves = approvesMeetings(grants, place);
    const shown = seesContent(grants, m);
    const live = !m.cancelledAt;
    const writing = live && m.state === "DRAFT";
    const today = beirutToday();
    const [body, previous, next, others, types] = await Promise.all([
      live && keeps && (m.state === "PLANNED" || m.state === "DRAFT") ? meetingBody(db, m, m.date) : [],
      m.number === null
        ? null
        : db.meeting.findFirst({
            where: { ...placeColumns(m), cancelledAt: null, number: { not: null }, OR: [{ year: m.year, number: { lt: m.number } }, { year: { lt: m.year } }] },
            orderBy: [{ year: "desc" }, { number: "desc" }],
            select: { id: true, number: true, year: true },
          }),
      keeps && m.state === "PLANNED" ? nextNumbers(db, m) : null,
      keeps && writing ? db.meeting.count({ where: { ...placeColumns(m), number: { not: null }, id: { not: m.id } } }) : 1,
      keeps && live && items.some((i) => i.kind === "ACTIVITY" && !i.activity) && canManageActivity(grants, m)
        ? db.scoutingActivityType.findMany({ where: { isActive: true }, orderBy: [{ order: "asc" }, { labelAr: "asc" }], select: { id: true, labelAr: true } })
        : [],
    ]);
    const userIds = [m.createdById, m.updatedById, m.closedById, m.approvedById, m.returnedById, m.cancelledById, ...files.flatMap((f) => [f.uploadedById, f.withdrawnById]), ...items.map((i) => i.doneById)];
    const names = new Map(
      (await db.user.findMany({ where: { id: { in: userIds.filter((x): x is string => !!x) } }, select: { id: true, displayName: true } })).map((u) => [u.id, u.displayName]),
    );
    const by = (userId: string | null) => (userId ? (names.get(userId) ?? null) : null);
    const readLetter = readsLetters(grants, place);
    const topics = items.filter((i) => i.kind === "TOPIC").map((i) => i.text);

    return {
      place: { key: place.key, title: bodyTitle(place), members: bodyMembersLabel(place), open: place.open },
      today,
      /** False while the minutes are being written, for whoever neither writes nor approves them. */
      shown,
      meeting: {
        id: m.id,
        state: m.state,
        number: minutesNumber(m),
        numbers: { number: m.number, year: m.year },
        date: m.date,
        passed: m.date <= today,
        hijri: hijriDate(m.date, m.hijriOffset),
        hijriOffset: m.hijriOffset,
        /** The three the secretary chooses from: the computed date, and a day either side. */
        hijriChoices: [0, -1, 1].map((offset) => ({ offset, label: hijriDate(m.date, offset) })),
        startTime: m.startTime,
        endTime: shown ? m.endTime : "",
        location: m.location,
        chair: shown ? m.chair : "",
        guests: shown ? m.guests : "",
        previousRead: shown && m.previousRead,
        previousRemarks: shown ? m.previousRemarks : "",
        previous: previous && { id: previous.id, number: minutesNumber(previous)! },
        closedAt: m.closedAt,
        closedBy: by(m.closedById),
        approvedAt: m.approvedAt,
        approvedBy: by(m.approvedById),
        returned: shown && m.returnedAt ? { at: m.returnedAt, by: by(m.returnedById), note: m.returnNote } : null,
        cancelledAt: m.cancelledAt,
        cancelledBy: by(m.cancelledById),
        cancelReason: m.cancelReason,
        createdAt: m.createdAt,
        createdBy: by(m.createdById),
        updatedAt: m.updatedById ? m.updatedAt : null,
        updatedBy: by(m.updatedById),
      },
      attendance: shown ? attendance.map((a) => ({ memberId: a.memberId, name: a.name, office: a.office, presence: a.presence })) : [],
      letters: shown
        ? letters
            .map((l) => l.letter)
            .sort((a, b) => a.serial - b.serial)
            .map((l) => ({
              id: l.id,
              number: letterNumber(l),
              subject: l.subject,
              party: l.party,
              cancelled: l.cancelledAt !== null,
              href: readLetter ? `/admin/letters/${place.key}/${l.id}` : null,
            }))
        : [],
      items: shown
        ? items.map(({ doneById, ...i }) => ({ ...i, state: followUpState(i, today), doneBy: by(doneById) }))
        : [],
      files: shown
        ? files.map((f) => ({
            id: f.id,
            originalName: f.originalName,
            sizeBytes: f.sizeBytes,
            uploadedAt: f.uploadedAt,
            uploadedBy: by(f.uploadedById),
            withdrawnAt: f.withdrawnAt,
            withdrawnBy: by(f.withdrawnById),
            withdrawReason: f.withdrawReason,
            /** Added once the minutes were approved: the signed copy. */
            afterApproval: m.approvedAt !== null && f.uploadedAt > m.approvedAt,
          }))
        : [],
      /** Who sits in the body, for the invitation, the attendance and the tasks' names. */
      body,
      invitation:
        live && keeps && m.state === "PLANNED"
          ? invitationText({
              body: bodyTitle(place),
              group: place.level === "GROUP",
              date: m.date,
              hijriOffset: m.hijriOffset,
              startTime: m.startTime,
              location: m.location,
              topics,
              invited: body.map((b) => b.name),
              secretary: (await db.user.findUnique({ where: { id: actor.userId }, select: { member: { select: { fullName: true } } } }))?.member?.fullName ?? "",
            })
          : null,
      letterOptions: writing && keeps ? await readableInMeeting(db, m, letters.map((l) => l.letter.id)) : [],
      activityTypes: types,
      next,
      defaultChair: keeps && live && m.state === "PLANNED" ? await bodyLeader(db, m, m.date) : "",
      can: {
        edit: keeps && live && (m.state === "PLANNED" || m.state === "DRAFT"),
        start: keeps && live && m.state === "PLANNED",
        write: keeps && writing,
        close: keeps && writing,
        reopen: keeps && m.state === "CLOSED",
        approve: approves && m.state === "CLOSED",
        cancel: keeps && live && (m.state === "PLANNED" || m.state === "DRAFT"),
        renumber: keeps && writing && others === 0,
        addFiles: keeps && live && (m.state === "DRAFT" || m.state === "APPROVED"),
        openWithdrawn: keeps,
        followUp: keeps && (m.state === "CLOSED" || m.state === "APPROVED"),
        createActivity: keeps && (m.state === "CLOSED" || m.state === "APPROVED") && types.length > 0,
      },
    };
  });
}

/** The incoming letters a meeting may have read: those that arrived by its day and were read in no other meeting, and its own. */
async function readableInMeeting(db: Tx, meeting: PlaceIds & { id: string; date: Date }, own: string[]) {
  const rows = await db.letter.findMany({
    where: {
      ...placeColumns(meeting),
      direction: "INCOMING",
      OR: [
        { id: { in: own } },
        { cancelledAt: null, date: { gte: addDays(meeting.date, -366), lte: meeting.date }, readIn: { none: { meeting: { cancelledAt: null } } } },
      ],
    },
    orderBy: { serial: "desc" },
    take: 100,
    select: { id: true, direction: true, number: true, year: true, subject: true, party: true },
  });
  return rows.map((l) => ({ id: l.id, number: letterNumber(l), subject: l.subject, party: l.party }));
}
