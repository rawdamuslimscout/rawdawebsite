import type { AttendanceStatus } from "@prisma/client";
import { evaluate, memberScopeWhere, type Grants } from "@/modules/access";
import { actorGrants, type Actor } from "./access";
import { activityScopes, beirutToday, mayReadRow, resolvedMembers } from "./activities";
import { attendanceRates, countStatuses, REPEATED_ABSENCE_MEETINGS, repeatedlyAbsent, summaryPeriod } from "./attendance-stats";
import { read, type Tx } from "./common";
import { fail } from "./errors";

/**
 * The attendance summaries (increment 7b; 07 §7, D102): the units' rates
 * over a period, each unit's table of members, repeated absences, and the
 * member's own attendance in «حسابي». Every figure is counted from the rows
 * the reader may see (07 §5: they read the member, or the unit or group the
 * row was recorded under, or may record it), so a group's leader counts
 * their group's rows only. Removed rows never count.
 */

type Scopes = NonNullable<Awaited<ReturnType<typeof activityScopes>>>;

/** The units whose summary a reader may open: every unit at troop level, else their units and their groups' units. */
async function summaryUnits(db: Tx, scopes: Scopes) {
  return db.orgNode.findMany({
    where: scopes.all ? { kind: "unit" } : { kind: "unit", id: { in: [...new Set([...scopes.unitIds, ...scopes.groupUnitIds])] } },
    orderBy: [{ order: "asc" }, { title: "asc" }],
    select: { id: true, title: true },
  });
}

type Resolved = NonNullable<ReturnType<Awaited<ReturnType<typeof resolvedMembers>>["get"]>>;

const currentUnitOf = (m: Resolved) => (m.target.kind === "member" ? m.target.unitId : null);

const personOf = (grants: Grants, m: Resolved) => ({
  id: m.id,
  fullName: m.fullName,
  memberCode: m.memberCode,
  /** The reader may open the member's page. */
  open: evaluate(grants, "members.read", m.target),
});

/**
 * Repeated absence (question 15) in each unit: the unit's last 3 held weekly
 * meetings whose attendance was taken (a meeting with no row saved says
 * nothing about anyone, to confirm), and the unit's current members whose
 * every row at each of them is «غائب», among the rows the reader may see.
 */
async function repeatedAbsences(db: Tx, grants: Grants, unitIds: readonly string[], today: Date) {
  // One query per unit, all at once (each takes its own last meetings).
  const held = await Promise.all(
    unitIds.map((unitId) =>
      db.scoutingActivity.findMany({
        where: {
          level: "UNIT",
          unitId,
          cancelledAt: null,
          startDate: { lte: today },
          type: { key: "weekly_meeting" },
          attendance: { some: { removedAt: null } },
        },
        orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
        take: REPEATED_ABSENCE_MEETINGS,
        select: { id: true, startDate: true },
      }),
    ),
  );
  const meetings = new Map<string, { id: string; startDate: Date }[]>(unitIds.map((unitId, i) => [unitId, held[i]]));
  const ids = [...meetings.values()].flat().map((m) => m.id);
  const rows = ids.length
    ? await db.attendanceRecord.findMany({
        where: { activityId: { in: ids }, removedAt: null },
        select: { activityId: true, memberId: true, status: true, unitId: true, groupId: true },
      })
    : [];
  const members = await resolvedMembers(db, rows.map((r) => r.memberId));
  const out = new Map<string, { meetings: Date[]; enough: boolean; members: ReturnType<typeof personOf>[] }>();
  for (const unitId of unitIds) {
    const held = meetings.get(unitId) ?? [];
    const heldIds = new Set(held.map((m) => m.id));
    const seen = rows.filter((r) => {
      const m = members.get(r.memberId);
      return heldIds.has(r.activityId) && !!m && mayReadRow(grants, m.target, r);
    });
    const flagged = repeatedlyAbsent(
      held.map((m) => m.id),
      seen,
    )
      .map((id) => members.get(id)!)
      .filter((m) => m.membershipStatus !== "ENDED" && currentUnitOf(m) === unitId)
      .sort((a, b) => a.fullName.localeCompare(b.fullName, "ar"));
    out.set(unitId, {
      meetings: held.map((m) => m.startDate),
      enough: held.length === REPEATED_ABSENCE_MEETINGS,
      members: flagged.map((m) => personOf(grants, m)),
    });
  }
  return out;
}

export type SummaryFilter = { unitId?: string; from?: string; to?: string };

/**
 * «ملخّص الحضور»: without a unit, each unit's two rates over the period and
 * how many of its members missed its last 3 meetings; with one, its table of
 * members (those with rows recorded under it in the period, and its current
 * members the reader may see, recorded or not) and the repeated absences.
 * Rows recorded under no unit (troop-level members at troop activities) are
 * not part of any unit's figures.
 */
export async function getAttendanceSummaryScreen(actor: Actor, filter: SummaryFilter = {}) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const scopes = await activityScopes(db, grants);
    if (!scopes) fail("FORBIDDEN");
    const today = beirutToday();
    const period = summaryPeriod(filter, today);
    const units = await summaryUnits(db, scopes);
    const chosen = filter.unitId ? units.find((u) => u.id === filter.unitId) : undefined;
    if (filter.unitId && !chosen) fail("FORBIDDEN");
    const unitIds = chosen ? [chosen.id] : units.map((u) => u.id);

    const rows = unitIds.length
      ? await db.attendanceRecord.findMany({
          where: { removedAt: null, day: { gte: period.from, lte: period.to }, unitId: { in: unitIds }, activity: { cancelledAt: null } },
          select: { memberId: true, unitId: true, groupId: true, status: true },
        })
      : [];
    const members = await resolvedMembers(db, rows.map((r) => r.memberId));
    const visible = rows.filter((r) => {
      const m = members.get(r.memberId);
      return !!m && mayReadRow(grants, m.target, r);
    });
    const repeated = await repeatedAbsences(db, grants, unitIds, today);

    if (!chosen) {
      const overview = units.map((u) => {
        const unitRows = visible.filter((r) => r.unitId === u.id);
        const counts = countStatuses(unitRows);
        return {
          id: u.id,
          title: u.title,
          counts,
          rates: attendanceRates(counts),
          members: new Set(unitRows.map((r) => r.memberId)).size,
          repeated: repeated.get(u.id)?.members.length ?? 0,
        };
      });
      const counts = countStatuses(visible);
      return { today, period, units, overview, total: { counts, rates: attendanceRates(counts) }, unit: null };
    }

    // The unit's current members the reader may see, so that a member never recorded shows too.
    const readable = memberScopeWhere(grants, "members.read");
    const current = readable
      ? await db.member.findMany({
          where: { AND: [readable, { membershipStatus: { not: "ENDED" } }, { unitMemberships: { some: { unitId: chosen.id, endDate: null } } }] },
          select: { id: true },
        })
      : [];
    const missing = current.map((m) => m.id).filter((id) => !members.has(id));
    const everyone = new Map([...members, ...(await resolvedMembers(db, missing))]);
    const groups = new Map(
      (await db.scoutGroup.findMany({ where: { unitId: chosen.id }, select: { id: true, name: true } })).map((g) => [g.id, g.name]),
    );
    const byMember = new Map<string, { status: AttendanceStatus }[]>();
    for (const r of visible) byMember.set(r.memberId, [...(byMember.get(r.memberId) ?? []), r]);
    for (const id of missing) byMember.set(id, []);
    const lines = [...byMember]
      .map(([id, memberRows]) => {
        const m = everyone.get(id)!;
        const counts = countStatuses(memberRows);
        const inUnit = currentUnitOf(m) === chosen.id && m.membershipStatus !== "ENDED";
        return {
          ...personOf(grants, m),
          /** Still a member of this unit (else: moved, or membership ended; their rows here stay, question 12). */
          inUnit,
          groups: inUnit && m.target.kind === "member" ? m.target.groupIds.flatMap((g) => (groups.has(g) ? [groups.get(g)!] : [])) : [],
          counts,
          rates: attendanceRates(counts),
        };
      })
      .sort((a, b) => Number(b.inUnit) - Number(a.inUnit) || a.fullName.localeCompare(b.fullName, "ar"));
    const counts = countStatuses(visible);
    return {
      today,
      period,
      units,
      overview: null,
      total: null,
      unit: { id: chosen.id, title: chosen.title, counts, rates: attendanceRates(counts), lines, repeated: repeated.get(chosen.id)! },
    };
  });
}

/** How many members the reader may see missed their unit's last 3 meetings without excuse (the home page). Null: no reader of activities. */
export async function countRepeatedAbsences(actor: Actor) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const scopes = await activityScopes(db, grants);
    if (!scopes) return null;
    const units = await summaryUnits(db, scopes);
    const repeated = await repeatedAbsences(
      db,
      grants,
      units.map((u) => u.id),
      beirutToday(),
    );
    return [...repeated.values()].reduce((n, u) => n + u.members.length, 0);
  });
}

/**
 * «حضوري» in «حسابي» (question 16): the signed-in member's own attendance
 * over a period, activity, day and status only: no note, no unit, no one
 * else's row. Null for an account that is not a member's.
 */
export async function getMyAttendance(actor: Actor, filter: { from?: string; to?: string } = {}) {
  return read(async (db) => {
    await actorGrants(db, actor);
    const { memberId } = await db.user.findUniqueOrThrow({ where: { id: actor.userId }, select: { memberId: true } });
    if (!memberId) return null;
    const today = beirutToday();
    const period = summaryPeriod(filter, today);
    const rows = await db.attendanceRecord.findMany({
      where: { memberId, removedAt: null, day: { gte: period.from, lte: period.to }, activity: { cancelledAt: null } },
      orderBy: [{ day: "desc" }, { createdAt: "desc" }],
      take: 500,
      select: { id: true, day: true, status: true, activity: { select: { title: true, level: true, type: { select: { labelAr: true } } } } },
    });
    const counts = countStatuses(rows);
    return {
      period,
      counts,
      rates: attendanceRates(counts),
      rows: rows.map((r) => ({ id: r.id, day: r.day, status: r.status, activity: { title: r.activity.title, level: r.activity.level, typeLabel: r.activity.type.labelAr } })),
    };
  });
}
