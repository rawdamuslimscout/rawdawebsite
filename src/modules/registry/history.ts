import { authorize, type Actor } from "./access";
import { idSchema, parseInput, read } from "./common";
import { fail } from "./errors";
import { memberScope } from "./placement";
import { positionTitle } from "./structure";

/**
 * A member's record: identity, current placement and the complete history
 * (every unit and group period, every appointment, every status change), with
 * titles in the terminology of the unit's stage.
 *
 * Read with "members.read" at the member's current unit, or at troop level for
 * members without a current unit (former members). The per-departure
 * "former unit may still see them" flag is honoured by the scope evaluation of
 * the next increment.
 */
export async function getMemberRecord(actor: Actor, memberId: string) {
  const id = parseInput(idSchema, memberId);
  return read(async (db) => {
    const exists = await db.member.findUnique({ where: { id }, select: { id: true } });
    if (!exists) fail("MEMBER_NOT_FOUND");
    await authorize(db, actor, "members.read", await memberScope(db, id));

    const unitInclude = {
      select: {
        id: true,
        title: true,
        stage: { select: { registryStage: { select: { id: true, labelAr: true } } } },
      },
    } as const;
    const member = await db.member.findUniqueOrThrow({
      where: { id },
      include: {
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

    // Stage of each unit the member was in, to title group-level appointments too.
    const stageOfUnit = new Map(member.unitMemberships.map((um) => [um.unitId, um.unit.stage?.registryStage?.id ?? null]));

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
        title: positionTitle(a.position, unitId ? stageOfUnit.get(unitId) : null),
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

    const { unitMemberships, groupMemberships, assignments, membershipChanges, activityChanges, ...identity } = member;
    void unitMemberships;
    void groupMemberships;
    void assignments;
    return {
      member: identity,
      current: {
        unit: unitPeriods.find((p) => p.current) ?? null,
        groups: groupPeriods.filter((p) => p.current),
        appointments: appointments.filter((p) => p.current),
      },
      history: { unitPeriods, groupPeriods, appointments, membershipChanges, activityChanges },
    };
  });
}
