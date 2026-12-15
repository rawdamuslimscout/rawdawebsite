import { allowed, authorize, type Actor } from "./access";
import { idSchema, parseInput, read, type Tx } from "./common";
import { fail } from "./errors";
import { memberTarget } from "./placement";
import { positionTitle, TITLE_STAGE_SELECT, TITLE_UNIT_SELECT, titleUnit } from "./structure";
import { readMemberView } from "./views";

/**
 * A member's record: identity, current placement and the complete history
 * (every unit and group period, every appointment, every status change), with
 * titles in the terminology of the unit's stage.
 *
 * Needs "members.read" on the member: their current unit or group, the troop
 * (former members: with members.former.read), or a unit they left that the
 * troop allowed to keep seeing them. Personal columns (date of birth) are
 * fetched only with members.personal.read; `access` tells the page which
 * column groups it received.
 */
export async function getMemberRecord(actor: Actor, memberId: string) {
  const id = parseInput(idSchema, memberId);
  return read(async (db) => {
    const exists = await db.member.findUnique({ where: { id }, select: { id: true } });
    if (!exists) fail("MEMBER_NOT_FOUND");
    const grants = await authorize(db, actor, "members.read", memberTarget(id));
    const personal = await allowed(db, grants, "members.personal.read", memberTarget(id));
    return loadMemberRecord(db, id, personal);
  });
}

/** The record itself, for a caller that has already decided who may see it and whether with personal data. */
export async function loadMemberRecord(db: Tx, id: string, personal: boolean) {
  const unitInclude = {
    select: {
      id: true,
      title: true,
      ...TITLE_UNIT_SELECT,
      stage: { select: { registryStage: { select: { ...TITLE_STAGE_SELECT, labelAr: true } } } },
    },
  } as const;
  const member = await db.member.findUniqueOrThrow({
    where: { id },
    select: {
      id: true,
      unitMemberships: { include: { unit: unitInclude }, orderBy: [{ startDate: "asc" }, { createdAt: "asc" }] },
      groupMemberships: {
        include: { group: { select: { id: true, name: true, unitId: true, isActive: true } } },
        orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
      },
      assignments: {
        include: {
          position: { include: { titles: { select: { stageId: true, titleAr: true } } } },
          groupMembership: { select: { groupId: true, unitId: true, group: { select: { name: true } } } },
          unitMembership: { select: { unit: unitInclude } },
        },
        orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
      },
      membershipChanges: { orderBy: { changedAt: "asc" } },
      activityChanges: { orderBy: { changedAt: "asc" } },
    },
  });

  // The stage's terms of each unit the member was in, to title group-level appointments too.
  const titleOfUnit = new Map(member.unitMemberships.map((um) => [um.unitId, titleUnit(um.unit)]));

  const unitPeriods = member.unitMemberships.map((um) => ({
    id: um.id,
    unitId: um.unitId,
    unitTitle: um.unit.title,
    stage: um.unit.stage?.registryStage?.labelAr ?? null,
    startDate: um.startDate,
    endDate: um.endDate,
    endReason: um.endReason,
    formerUnitMayView: um.formerUnitMayView,
    current: um.endDate === null,
  }));
  const groupPeriods = member.groupMemberships.map((gm) => ({
    id: gm.id,
    groupId: gm.groupId,
    groupName: gm.group.name,
    unitId: gm.unitId,
    unitMembershipId: gm.unitMembershipId,
    startDate: gm.startDate,
    endDate: gm.endDate,
    endReason: gm.endReason,
    current: gm.endDate === null,
  }));
  const appointments = member.assignments.map((a) => {
    const unitId = a.groupMembership?.unitId ?? a.unitMembership?.unit.id ?? null;
    return {
      id: a.id,
      positionId: a.positionId,
      level: a.level,
      /** Leadership (المهمة الكشفية القيادية) or administrative (مهمة إدارية). */
      category: a.position.category,
      title: positionTitle(a.position, unitId ? titleOfUnit.get(unitId) : null),
      groupName: a.groupMembership?.group.name ?? null,
      unitId,
      startDate: a.startDate,
      endDate: a.endDate,
      endReason: a.endReason,
      appointingAuthority: a.appointingAuthority,
      appointmentRef: a.appointmentRef,
      current: a.endDate === null,
    };
  });

  const { membershipChanges, activityChanges } = member;
  return {
    member: await readMemberView(db, id, personal),
    access: { personal },
    current: {
      unit: unitPeriods.find((p) => p.current) ?? null,
      groups: groupPeriods.filter((p) => p.current),
      appointments: appointments.filter((p) => p.current),
    },
    history: { unitPeriods, groupPeriods, appointments, membershipChanges, activityChanges },
  };
}

export type MemberRecord = Awaited<ReturnType<typeof loadMemberRecord>>;
