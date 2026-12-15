import type { AttendanceStatus, Prisma, ScoutingActivityLevel } from "@prisma/client";
import { evaluate, holdsAt, memberScopeWhere, ORGANIZATION, roleGrants } from "@/modules/access";
import { actorGrants, authorize, type Actor } from "./access";
import {
  activityScopes,
  activityVisible,
  beirutToday,
  canManageActivity,
  mayManageGuests,
  mayReadNote,
  mayReadRow,
  mayRecordRow,
  placesOnDay,
  resolvedMembers,
  visibleActivityWhere,
} from "./activities";
import { attendanceRates, countStatuses, summaryPeriod } from "./attendance-stats";
import { isoDay, read, type Tx } from "./common";
import { fail } from "./errors";
import { memberTarget } from "./placement";

/**
 * The screens of activities and attendance (increment 7a). Every list is
 * filtered on the server to what the reader may see (07 §5): activities by
 * their place, attendance rows by their member or the unit or group they
 * were recorded under, notes by who may record the row or read the member's
 * personal data.
 */

const DAY_MS = 86_400_000;

const activitySelect = {
  id: true,
  title: true,
  level: true,
  startDate: true,
  endDate: true,
  startTime: true,
  endTime: true,
  location: true,
  cancelledAt: true,
  type: { select: { id: true, labelAr: true } },
  unit: { select: { id: true, title: true } },
  group: { select: { id: true, name: true } },
  units: { select: { unit: { select: { id: true, title: true } } } },
} satisfies Prisma.ScoutingActivitySelect;

type ActivityRow = Prisma.ScoutingActivityGetPayload<{ select: typeof activitySelect }>;

const summary = (a: ActivityRow) => ({
  id: a.id,
  title: a.title,
  level: a.level,
  typeLabel: a.type.labelAr,
  unit: a.unit,
  group: a.group,
  units: a.units.map((u) => u.unit),
  startDate: a.startDate,
  endDate: a.endDate,
  startTime: a.startTime,
  endTime: a.endTime,
  location: a.location,
  cancelled: a.cancelledAt !== null,
});

/** Where the user may create activities: the troop, units, groups (the new activity form offers only these). */
async function creatablePlaces(db: Tx, grants: Awaited<ReturnType<typeof actorGrants>>) {
  const troop = holdsAt(grants, "activities.manage", ORGANIZATION);
  const managing = grants.grants.filter((g) => roleGrants(g, "activities.manage"));
  const unitIds = managing.flatMap((g) => (g.scope.type === "UNIT" ? [g.scope.unitId] : []));
  const groupIds = managing.flatMap((g) => (g.scope.type === "GROUP" ? [g.scope.groupId] : []));
  const units = await db.orgNode.findMany({
    where: troop ? { kind: "unit" } : { kind: "unit", id: { in: unitIds } },
    orderBy: [{ order: "asc" }, { title: "asc" }],
    select: { id: true, title: true },
  });
  const groups = await db.scoutGroup.findMany({
    where: { isActive: true, ...(troop ? {} : { OR: [{ unitId: { in: unitIds } }, { id: { in: groupIds } }] }) },
    orderBy: [{ unit: { order: "asc" } }, { name: "asc" }],
    select: { id: true, name: true, unit: { select: { id: true, title: true } } },
  });
  return { troop, units, groups: groups.map((g) => ({ id: g.id, name: g.name, unitId: g.unit.id, unitTitle: g.unit.title })) };
}

export type ActivitiesFilter = { from?: string; to?: string; unitId?: string; typeId?: string; page?: number };

const parseDay = (s: string | undefined) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) ? new Date(`${s}T00:00:00.000Z`) : null);

/** «الأنشطة»: upcoming activities, then past ones (filtered, paged), and what the user may create. */
export async function getActivitiesScreen(actor: Actor, filter: ActivitiesFilter = {}) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const scopes = await activityScopes(db, grants);
    if (!scopes) fail("FORBIDDEN");
    const today = beirutToday();
    const from = parseDay(filter.from);
    const to = parseDay(filter.to);
    const filters: Prisma.ScoutingActivityWhereInput[] = [visibleActivityWhere(scopes)];
    if (filter.unitId) filters.push({ OR: [{ unitId: filter.unitId }, { units: { some: { unitId: filter.unitId } } }] });
    if (filter.typeId) filters.push({ typeId: filter.typeId });
    const upcoming = await db.scoutingActivity.findMany({
      where: { AND: [...filters, { OR: [{ startDate: { gte: today } }, { endDate: { gte: today } }] }] },
      orderBy: [{ startDate: "asc" }, { startTime: "asc" }],
      take: 50,
      select: activitySelect,
    });
    const pastWhere: Prisma.ScoutingActivityWhereInput = {
      AND: [
        ...filters,
        { startDate: { lt: today } },
        { OR: [{ endDate: null }, { endDate: { lt: today } }] },
        ...(from ? [{ startDate: { gte: from } }] : []),
        ...(to ? [{ startDate: { lte: to } }] : []),
      ],
    };
    const pageSize = 30;
    const page = Math.max(1, Math.floor(filter.page ?? 1));
    const [past, total] = await Promise.all([
      db.scoutingActivity.findMany({ where: pastWhere, orderBy: [{ startDate: "desc" }, { startTime: "desc" }], skip: (page - 1) * pageSize, take: pageSize, select: activitySelect }),
      db.scoutingActivity.count({ where: pastWhere }),
    ]);
    const types = await db.scoutingActivityType.findMany({ orderBy: [{ order: "asc" }, { labelAr: "asc" }], select: { id: true, labelAr: true, isActive: true } });
    const filterUnits = await db.orgNode.findMany({
      where: scopes.all ? { kind: "unit" } : { kind: "unit", id: { in: [...scopes.unitIds, ...scopes.groupUnitIds] } },
      orderBy: [{ order: "asc" }, { title: "asc" }],
      select: { id: true, title: true },
    });
    const create = await creatablePlaces(db, grants);
    return {
      today,
      upcoming: upcoming.map(summary),
      past: { rows: past.map(summary), total, page, pageSize },
      types,
      units: filterUnits,
      can: {
        create: create.troop || create.units.length > 0 || create.groups.length > 0 ? create : null,
        manageTypes: holdsAt(grants, "reference-data.manage", ORGANIZATION),
      },
    };
  });
}

type SheetLine = {
  memberId: string;
  fullName: string;
  memberCode: string;
  unit: { id: string; title: string } | null;
  group: { id: string; name: string } | null;
  /** Suspended, inactive or away: listed apart, not expected (question 8). */
  apart: boolean;
  /** On the activity's list that day (else added by name). */
  expected: boolean;
  row: { id: string; status: AttendanceStatus; note: string | null } | null;
  canRecord: boolean;
};

/** The days of an activity that have come, oldest first. */
function heldDays(start: Date, end: Date | null, today: Date) {
  const last = Math.min((end ?? start).getTime(), today.getTime());
  const days: string[] = [];
  for (let t = start.getTime(); t <= last; t += DAY_MS) days.push(isoDay(new Date(t)));
  return days;
}

/** The members expected at an activity on a day: its unit's (or group's, or troop activity's units') members that day. Also the health sheet's (10c). */
export async function expectedMembers(db: Tx, activity: { level: ScoutingActivityLevel; unitId: string | null; groupId: string | null }, unitIds: string[], day: Date) {
  const valid = { startDate: { lte: day }, OR: [{ endDate: null }, { endDate: { gte: day } }] };
  if (activity.level === "GROUP" && activity.groupId) {
    return (await db.groupMembership.findMany({ where: { groupId: activity.groupId, ...valid }, select: { memberId: true } })).map((m) => m.memberId);
  }
  const units = activity.level === "UNIT" && activity.unitId ? [activity.unitId] : unitIds;
  if (!units.length) return [];
  return (await db.unitMembership.findMany({ where: { unitId: { in: units }, ...valid }, select: { memberId: true } })).map((m) => m.memberId);
}

/**
 * An activity's page: its details and the sheet of one day (the given day
 * when it is a held day of the activity, else the latest held day). Lines
 * are the members the reader may see; each says whether the reader may
 * record it. Notes only where the reader may read them.
 */
export async function getActivityScreen(actor: Actor, activityId: string, dayParam?: string) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const scopes = await activityScopes(db, grants);
    if (!scopes) fail("FORBIDDEN");
    const activity = await db.scoutingActivity.findUnique({
      where: { id: activityId },
      select: { ...activitySelect, typeId: true, unitId: true, groupId: true, description: true, cancelReason: true, createdAt: true, updatedAt: true },
    });
    if (!activity) fail("ACTIVITY_NOT_FOUND");
    if (!(await db.scoutingActivity.count({ where: { AND: [{ id: activityId }, visibleActivityWhere(scopes)] } }))) fail("FORBIDDEN");
    const unitIds = activity.units.map((u) => u.unit.id);
    const today = beirutToday();
    const days = activity.cancelledAt ? [] : heldDays(activity.startDate, activity.endDate, today);
    const dayKey = dayParam && days.includes(dayParam) ? dayParam : (days[days.length - 1] ?? null);
    const manage = canManageActivity(grants, activity);
    const guestsAllowed = mayManageGuests(grants, activity, unitIds);

    let lines: SheetLine[] = [];
    let removed: { id: string; fullName: string; status: AttendanceStatus; removedAt: Date; reason: string | null }[] = [];
    let guests: { id: string; fullName: string; note: string; removed: { at: Date; reason: string } | null }[] = [];
    let candidates: { id: string; fullName: string; memberCode: string }[] = [];
    if (dayKey) {
      const day = new Date(`${dayKey}T00:00:00.000Z`);
      const expected = await expectedMembers(db, activity, unitIds, day);
      const rows = await db.attendanceRecord.findMany({ where: { activityId, day }, orderBy: { createdAt: "asc" } });
      const live = new Map(rows.filter((r) => !r.removedAt).map((r) => [r.memberId, r]));
      const ids = [...new Set([...expected, ...rows.map((r) => r.memberId)])];
      const members = await resolvedMembers(db, ids);
      const places = await placesOnDay(db, ids.filter((id) => !live.has(id)), day, activity.groupId);
      const atOf = (id: string) => {
        const row = live.get(id);
        return row ? { unitId: row.unitId, groupId: row.groupId } : (places.get(id) ?? { unitId: null, groupId: null });
      };
      const unitTitles = new Map(
        (await db.orgNode.findMany({ where: { id: { in: ids.map((id) => atOf(id).unitId).filter((u): u is string => !!u) } }, select: { id: true, title: true } })).map((u) => [u.id, u.title]),
      );
      const groupNames = new Map(
        (await db.scoutGroup.findMany({ where: { id: { in: ids.map((id) => atOf(id).groupId).filter((g): g is string => !!g) } }, select: { id: true, name: true } })).map((g) => [g.id, g.name]),
      );
      const expectedSet = new Set(expected);
      for (const id of ids) {
        const m = members.get(id);
        if (!m) continue;
        const at = atOf(id);
        const row = live.get(id);
        if (!row && !expectedSet.has(id)) continue; // only removed rows: listed below
        if (!mayReadRow(grants, m.target, at)) continue;
        const canRecord = mayRecordRow(grants, m.target, at) && (row !== undefined || m.membershipStatus !== "ENDED");
        lines.push({
          memberId: id,
          fullName: m.fullName,
          memberCode: m.memberCode,
          unit: at.unitId ? { id: at.unitId, title: unitTitles.get(at.unitId) ?? "" } : null,
          group: at.groupId ? { id: at.groupId, name: groupNames.get(at.groupId) ?? "" } : null,
          apart: m.membershipStatus !== "ACTIVE" || m.activityStatus === "INACTIVE" || m.activityStatus === "AWAY",
          expected: expectedSet.has(id),
          row: row ? { id: row.id, status: row.status, note: mayReadNote(grants, m.target, at) ? row.note : null } : null,
          canRecord,
        });
      }
      lines = lines.sort(
        (a, b) =>
          (a.unit?.title ?? "￿").localeCompare(b.unit?.title ?? "￿", "ar") ||
          (a.group?.name ?? "￿").localeCompare(b.group?.name ?? "￿", "ar") ||
          a.fullName.localeCompare(b.fullName, "ar"),
      );
      removed = rows
        .filter((r) => r.removedAt)
        .flatMap((r) => {
          const m = members.get(r.memberId);
          if (!m || !mayReadRow(grants, m.target, r)) return [];
          return [{ id: r.id, fullName: m.fullName, status: r.status, removedAt: r.removedAt!, reason: mayRecordRow(grants, m.target, r) ? r.removedReason : null }];
        });
      const sheetVisible = manage || guestsAllowed || lines.length > 0;
      if (sheetVisible) {
        guests = (await db.activityGuest.findMany({ where: { activityId, day }, orderBy: { createdAt: "asc" } })).map((g) => ({
          id: g.id,
          fullName: g.fullName,
          note: g.note,
          removed: g.removedAt ? { at: g.removedAt, reason: g.removedReason } : null,
        }));
      }
      // «إضافة عضو»: members the reader may record who are not on the sheet.
      const recordable = memberScopeWhere(grants, "attendance.record");
      const noUnit = holdsAt(grants, "activities.manage", ORGANIZATION) ? ({ unitMemberships: { none: { endDate: null } } } satisfies Prisma.MemberWhereInput) : null;
      const scope = [recordable, noUnit].filter((w): w is Prisma.MemberWhereInput => w !== null);
      if (scope.length) {
        candidates = await db.member.findMany({
          where: { AND: [{ OR: scope }, { membershipStatus: { not: "ENDED" } }, { id: { notIn: lines.map((l) => l.memberId) } }] },
          orderBy: { fullName: "asc" },
          take: 500,
          select: { id: true, fullName: true, memberCode: true },
        });
      }
    }

    const live = lines.filter((l) => l.row);
    const counts = { PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0 } as Record<AttendanceStatus, number>;
    for (const l of live) counts[l.row!.status]++;
    const hasRecords = manage ? (await db.attendanceRecord.count({ where: { activityId, removedAt: null } })) + (await db.activityGuest.count({ where: { activityId, removedAt: null } })) > 0 : true;
    const types = manage
      ? await db.scoutingActivityType.findMany({ where: { OR: [{ isActive: true }, { id: activity.typeId }] }, orderBy: [{ order: "asc" }], select: { id: true, labelAr: true, isActive: true } })
      : [];
    const allUnits = manage && activity.level === "TROOP" ? await db.orgNode.findMany({ where: { kind: "unit" }, orderBy: [{ order: "asc" }, { title: "asc" }], select: { id: true, title: true } }) : [];

    return {
      activity: { ...summary(activity), typeId: activity.typeId, description: activity.description, cancelReason: activity.cancelReason, cancelledAt: activity.cancelledAt },
      today,
      days,
      day: dayKey,
      lines,
      removed,
      guests,
      candidates,
      counts: { ...counts, guests: guests.filter((g) => !g.removed).length, unmarked: lines.filter((l) => !l.row && !l.apart).length },
      options: { types, units: allUnits },
      can: {
        manage: manage && !activity.cancelledAt,
        cancel: manage && !activity.cancelledAt && !hasRecords,
        record: lines.some((l) => l.canRecord) || candidates.length > 0,
        guests: guestsAllowed && !activity.cancelledAt,
        /** «الورقة الصحية» (10c): for readers of health data; the sheet checks each member again. */
        healthSheet: !activity.cancelledAt && grants.grants.some((g) => roleGrants(g, "members.health.read")),
      },
    };
  });
}

/**
 * A member's attendance over a period (by default the last 12 months, 7b):
 * the rows of their file, newest first, and the two rates of question 14
 * over the rows not removed (the member's readers; notes as for the sheet).
 */
export async function getMemberAttendanceScreen(actor: Actor, memberId: string, filter: { from?: string; to?: string } = {}) {
  return read(async (db) => {
    const grants = await authorize(db, actor, "members.read", memberTarget(memberId));
    const scopes = await activityScopes(db, grants);
    const member = (await resolvedMembers(db, [memberId])).get(memberId);
    if (!member) fail("MEMBER_NOT_FOUND");
    const period = summaryPeriod(filter, beirutToday());
    const rows = await db.attendanceRecord.findMany({
      where: { memberId, day: { gte: period.from, lte: period.to } },
      orderBy: [{ day: "desc" }, { createdAt: "desc" }],
      take: 500,
      select: {
        id: true,
        day: true,
        status: true,
        note: true,
        unitId: true,
        groupId: true,
        removedAt: true,
        unit: { select: { title: true } },
        group: { select: { name: true } },
        activity: { select: { id: true, title: true, level: true, unitId: true, groupId: true, type: { select: { labelAr: true } } } },
      },
    });
    const counts = countStatuses(rows.filter((r) => !r.removedAt));
    return {
      member: { id: member.id, fullName: member.fullName, memberCode: member.memberCode },
      period,
      counts,
      rates: attendanceRates(counts),
      rows: rows.map((r) => ({
        id: r.id,
        day: r.day,
        status: r.status,
        note: mayReadNote(grants, member.target, r) ? r.note : null,
        removed: r.removedAt !== null,
        unitTitle: r.unit?.title ?? null,
        groupName: r.group?.name ?? null,
        activity: {
          id: r.activity.id,
          title: r.activity.title,
          level: r.activity.level,
          typeLabel: r.activity.type.labelAr,
          /** The reader may open the activity's page (a visit to another unit's activity may not be). */
          open: scopes !== null && activityVisible(scopes, r.activity),
        },
      })),
      can: {
        viewProfile: evaluate(grants, "members.personal.read", member.target) || evaluate(grants, "members.restricted.read", member.target),
        viewHealth: evaluate(grants, "members.health.read", member.target),
      },
    };
  });
}

/** The types of activity, for whoever keeps reference data. */
export async function getActivityTypesScreen(actor: Actor) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    if (!holdsAt(grants, "reference-data.manage", ORGANIZATION)) fail("FORBIDDEN");
    const types = await db.scoutingActivityType.findMany({
      orderBy: [{ order: "asc" }, { labelAr: "asc" }],
      select: { id: true, key: true, labelAr: true, order: true, isActive: true, _count: { select: { activities: true } } },
    });
    return { types: types.map((t) => ({ id: t.id, labelAr: t.labelAr, order: t.order, isActive: t.isActive, activities: t._count.activities })) };
  });
}
