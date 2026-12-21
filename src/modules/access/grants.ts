import type { Prisma, PrismaClient } from "@prisma/client";
import { beirutToday } from "@/lib/beirut-day";
import { withOfficeOptions } from "./office-options";
import { FORMER_UNIT_READABLE, isPermission, PROTECTED_PERMISSIONS, type Permission } from "./permissions";

/**
 * Authorization evaluation (docs/platform/04-authorization.md §3–4).
 *
 * A user's grants are their active (not revoked) role assignments, loaded
 * from the database; an inactive or unknown user has none. A grant that came
 * from an appointment (12-offices.md §4) applies from the appointment's first
 * day, with what the level's leader changed in that office; the database ends
 * it with the appointment. A permission is
 * allowed when an assignment's role grants it ("all permissions" never covers
 * the protected ones) and the assignment's scope covers the target:
 *
 *   ORGANIZATION covers everything;
 *   UNIT u covers unit u, its groups, and the members CURRENTLY in unit u;
 *   GROUP g covers group g and the members CURRENTLY in group g.
 *
 * Members whose membership ENDED (former members) are covered only at
 * ORGANIZATION scope together with members.former.read (question 13), or, for
 * reading only, by a unit they left when the troop allowed it for that
 * departure (formerUnitMayView). The same rule applies to any unit a member
 * left. Deny by default: anything else is refused.
 */

type Db = Prisma.TransactionClient | PrismaClient;

export type ScopeRef = { type: "ORGANIZATION" } | { type: "UNIT"; unitId: string } | { type: "GROUP"; groupId: string };

export type Grant = {
  assignmentId: string;
  roleId: string;
  roleKey: string;
  grantsAll: boolean;
  permissions: ReadonlySet<string>;
  scope: ScopeRef;
};

export type Grants = { userId: string; grants: readonly Grant[] };

/** What an action touches. Services build it from stored data, never from the request. */
export type Target =
  | { kind: "organization" }
  | { kind: "unit"; unitId: string }
  | { kind: "group"; unitId: string; groupId: string }
  | { kind: "member"; memberId: string };

/** A member target resolved from the database (current placement, departures the troop opened). */
export type ResolvedTarget =
  | Exclude<Target, { kind: "member" }>
  | { kind: "member"; ended: boolean; unitId: string | null; groupIds: readonly string[]; formerUnitIds: readonly string[] };

export const ORGANIZATION: ScopeRef = { type: "ORGANIZATION" };

/** An office at its place: the troop (neither), a unit, or a group (its unit may be given too: the group names the place). */
type OfficePlace = { positionId: string; unitId: string | null; groupId: string | null };

/** What the leaders changed in these offices, at their places: the choices of each. */
export async function loadOfficeChoices(db: Db, offices: readonly OfficePlace[]) {
  const rows = offices.length
    ? await db.officeOption.findMany({
        where: { OR: offices.map((o) => ({ positionId: o.positionId, groupId: o.groupId, ...(o.groupId ? {} : { unitId: o.unitId }) })) },
        select: { positionId: true, unitId: true, groupId: true, permission: true, allowed: true },
      })
    : [];
  return (o: OfficePlace) => rows.filter((c) => c.positionId === o.positionId && c.groupId === o.groupId && (o.groupId !== null || c.unitId === o.unitId));
}

/** The active grants of an active user, or null (unknown or deactivated user: no access at all). */
export async function loadGrants(db: Db, userId: string): Promise<Grants | null> {
  if (typeof userId !== "string" || !userId) return null;
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      isActive: true,
      roleAssignments: {
        where: { revokedAt: null },
        select: {
          id: true,
          scopeType: true,
          unitId: true,
          groupId: true,
          role: { select: { id: true, key: true, grantsAll: true, permissions: { select: { permission: true } } } },
          officialAssignment: { select: { startDate: true, endDate: true, positionId: true, position: { select: { key: true, level: true } } } },
        },
      },
    },
  });
  if (!user || !user.isActive) return null;
  const today = beirutToday();
  const officeAt = (ra: (typeof user.roleAssignments)[number]) =>
    ra.officialAssignment && { positionId: ra.officialAssignment.positionId, unitId: ra.unitId, groupId: ra.groupId };
  const choicesOf = await loadOfficeChoices(db, user.roleAssignments.flatMap((ra) => officeAt(ra) ?? []));
  const grants: Grant[] = [];
  for (const ra of user.roleAssignments) {
    const office = ra.officialAssignment;
    if (office && (office.endDate !== null || office.startDate > today)) continue; // ended, or not started yet
    let scope: ScopeRef;
    if (ra.scopeType === "ORGANIZATION") scope = ORGANIZATION;
    else if (ra.scopeType === "UNIT" && ra.unitId) scope = { type: "UNIT", unitId: ra.unitId };
    else if (ra.scopeType === "GROUP" && ra.groupId) scope = { type: "GROUP", groupId: ra.groupId };
    else continue; // malformed (the database CHECK forbids it): grants nothing
    const permissions = ra.role.permissions.map((p) => p.permission);
    grants.push({
      assignmentId: ra.id,
      roleId: ra.role.id,
      roleKey: ra.role.key,
      grantsAll: ra.role.grantsAll,
      permissions: office
        ? withOfficeOptions(office.position, permissions, choicesOf(officeAt(ra)!))
        : new Set(permissions.filter(isPermission)),
      scope,
    });
  }
  return { userId: user.id, grants };
}

/** Whether a role grants a permission: listed explicitly, or "all permissions" (never the protected ones). */
export function roleGrants(role: { grantsAll: boolean; permissions: ReadonlySet<string> }, permission: Permission): boolean {
  if (!isPermission(permission)) return false;
  if (role.permissions.has(permission)) return true;
  return role.grantsAll && !PROTECTED_PERMISSIONS.has(permission);
}

const sameScope = (a: ScopeRef, b: ScopeRef) =>
  a.type === b.type &&
  (a.type === "ORGANIZATION" ||
    (a.type === "UNIT" && b.type === "UNIT" && a.unitId === b.unitId) ||
    (a.type === "GROUP" && b.type === "GROUP" && a.groupId === b.groupId));

/** Whether some grant gives `permission` at exactly this scope. */
export function holdsAt(grants: Grants, permission: Permission, scope: ScopeRef): boolean {
  return grants.grants.some((g) => sameScope(g.scope, scope) && roleGrants(g, permission));
}

/** Whether the user holds an "all permissions" role for the whole troop. */
export const holdsAllAtOrganization = (grants: Grants) =>
  grants.grants.some((g) => g.grantsAll && g.scope.type === "ORGANIZATION");

/**
 * Whether the user may give any permission, health aside, without holding it:
 * whoever manages the roles for the whole troop (the troop leader, D126). The
 * secretariat's, the fund's and the store's work stays out of the troop
 * leader's own role (the leader only reads it), but the top account still
 * appoints those who do it, as the system administrator did. Health keeps
 * its own rule (roles.grant.health).
 */
export const confersAny = (grants: Grants) => holdsAt(grants, "roles.manage", ORGANIZATION);

/** The decision, on an already resolved target. Pure, so it is unit-tested exhaustively. */
export function evaluate(grants: Grants, permission: Permission, target: ResolvedTarget): boolean {
  if (!isPermission(permission)) return false; // unknown permission: fail closed
  const at = (scope: ScopeRef) => holdsAt(grants, permission, scope);
  const org = at(ORGANIZATION);
  switch (target.kind) {
    case "organization":
      return org;
    case "unit":
      return org || at({ type: "UNIT", unitId: target.unitId });
    case "group":
      return org || at({ type: "UNIT", unitId: target.unitId }) || at({ type: "GROUP", groupId: target.groupId });
    case "member": {
      const viaFormerUnit =
        FORMER_UNIT_READABLE.has(permission) && target.formerUnitIds.some((unitId) => at({ type: "UNIT", unitId }));
      if (target.ended) return (org && holdsAt(grants, "members.former.read", ORGANIZATION)) || viaFormerUnit;
      return (
        org ||
        (target.unitId !== null && at({ type: "UNIT", unitId: target.unitId })) ||
        target.groupIds.some((groupId) => at({ type: "GROUP", groupId })) ||
        viaFormerUnit
      );
    }
    default:
      return false;
  }
}

/**
 * Resolves a member target from current data. Null when the member doesn't
 * exist. A transfer changes the result immediately: scope is never cached.
 */
export async function resolveTarget(db: Db, target: Target): Promise<ResolvedTarget | null> {
  if (target.kind !== "member") return target;
  const member = await db.member.findUnique({
    where: { id: target.memberId },
    select: {
      membershipStatus: true,
      unitMemberships: {
        where: { OR: [{ endDate: null }, { formerUnitMayView: true }] },
        select: { unitId: true, endDate: true },
      },
      groupMemberships: { where: { endDate: null }, select: { groupId: true } },
    },
  });
  if (!member) return null;
  return memberTargetOf({ ...member, unitMemberships: member.unitMemberships.map((um) => ({ ...um, formerUnitMayView: true })) });
}

/**
 * A member's target from rows already read (a list of members, one query):
 * the same answer as resolveTarget. Placements: every one, or at least the
 * current one and those ended with formerUnitMayView; groups: the current ones.
 */
export function memberTargetOf(member: {
  membershipStatus: string;
  unitMemberships: readonly { unitId: string; endDate: Date | null; formerUnitMayView: boolean }[];
  groupMemberships: readonly { groupId: string }[];
}): ResolvedTarget {
  return {
    kind: "member",
    ended: member.membershipStatus === "ENDED",
    unitId: member.unitMemberships.find((um) => um.endDate === null)?.unitId ?? null,
    groupIds: member.groupMemberships.map((gm) => gm.groupId),
    formerUnitIds: member.unitMemberships.filter((um) => um.endDate !== null && um.formerUnitMayView).map((um) => um.unitId),
  };
}

/** Loads, resolves and decides. False for unknown users, members or permissions. */
export async function userCan(db: Db, userId: string, permission: Permission, target: Target): Promise<boolean> {
  const grants = await loadGrants(db, userId);
  if (!grants) return false;
  const resolved = await resolveTarget(db, target);
  return resolved !== null && evaluate(grants, permission, resolved);
}

/**
 * The members a user may see with `permission`, as a Prisma filter, so lists
 * and searches never fetch rows outside the user's scope. Mirrors evaluate()
 * for member targets (an integration test checks they agree). Null = none.
 */
export function memberScopeWhere(grants: Grants, permission: Permission): Prisma.MemberWhereInput | null {
  if (!isPermission(permission)) return null;
  if (holdsAt(grants, permission, ORGANIZATION)) {
    return holdsAt(grants, "members.former.read", ORGANIZATION) ? {} : { membershipStatus: { not: "ENDED" } };
  }
  const unitIds = new Set<string>();
  const groupIds = new Set<string>();
  for (const g of grants.grants) {
    if (!roleGrants(g, permission)) continue;
    if (g.scope.type === "UNIT") unitIds.add(g.scope.unitId);
    if (g.scope.type === "GROUP") groupIds.add(g.scope.groupId);
  }
  const visible: Prisma.MemberWhereInput[] = [];
  if (unitIds.size) {
    visible.push({ membershipStatus: { not: "ENDED" }, unitMemberships: { some: { endDate: null, unitId: { in: [...unitIds] } } } });
    if (FORMER_UNIT_READABLE.has(permission)) {
      visible.push({ unitMemberships: { some: { endDate: { not: null }, formerUnitMayView: true, unitId: { in: [...unitIds] } } } });
    }
  }
  if (groupIds.size) {
    visible.push({ membershipStatus: { not: "ENDED" }, groupMemberships: { some: { endDate: null, groupId: { in: [...groupIds] } } } });
  }
  return visible.length ? { OR: visible } : null;
}
