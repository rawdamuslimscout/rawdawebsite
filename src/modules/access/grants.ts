import type { Prisma, PrismaClient } from "@prisma/client";
import { beirutToday } from "@/lib/beirut-day";
import { withOfficeOptions } from "./office-options";
import { FORMER_UNIT_READABLE, HEALTH_FOLLOWS, isCheckable, isPermission, type Checkable, type Permission } from "./permissions";
import { isTransactionClient, perRender } from "./request-cache";

/**
 * Authorization evaluation (docs/platform/04-authorization.md §3–4).
 *
 * A user's grants are their active (not revoked) role assignments, loaded
 * from the database; an inactive or unknown user has none. A grant that came
 * from an appointment (12-offices.md §4) applies from the appointment's first
 * day, with what the level's leader changed in that office; the database ends
 * it with the appointment. A permission is
 * allowed when an assignment's role grants it (health: the permission it
 * follows, 06 D132) and the assignment's scope covers the target:
 *
 *   ORGANIZATION covers everything;
 *   UNIT u covers unit u, its groups, and the members CURRENTLY in unit u;
 *   GROUP g covers group g and the members CURRENTLY in group g.
 *
 * Members whose membership ENDED (former members) are covered only at
 * ORGANIZATION scope together with members.former.read (question 13), or, for
 * reading only (general and personal data, never health), by a unit or group
 * they left: a unit when the troop allowed it for that departure
 * (formerUnitMayView), a unit or a group whose members.former.read the reader
 * holds there (its leader, 14b, D133). The same rule applies to any unit or
 * group a member left. Deny by default: anything else is refused.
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

/**
 * A member target resolved from the database: the current placement, the units
 * and groups they left (left*), and among those units the departures the troop
 * opened (formerUnitIds).
 */
export type ResolvedTarget =
  | Exclude<Target, { kind: "member" }>
  | {
      kind: "member";
      ended: boolean;
      unitId: string | null;
      groupIds: readonly string[];
      formerUnitIds: readonly string[];
      leftUnitIds: readonly string[];
      leftGroupIds: readonly string[];
    };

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

/**
 * The active grants of an active user, or null (unknown or deactivated user: no access at all).
 * Read once per server render on the shared client; inside a transaction, always from the database.
 */
export function loadGrants(db: Db, userId: string): Promise<Grants | null> {
  return isTransactionClient(db) ? readGrants(db, userId) : readGrantsOnce(db, userId);
}

const readGrantsOnce = perRender((db: Db, userId: string) => readGrants(db, userId));

async function readGrants(db: Db, userId: string): Promise<Grants | null> {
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

/** Whether a role grants a permission: listed explicitly, or "all permissions"; health, through the one it follows. */
export function roleGrants(role: { grantsAll: boolean; permissions: ReadonlySet<string> }, permission: Checkable): boolean {
  const own: string = Object.hasOwn(HEALTH_FOLLOWS, permission) ? HEALTH_FOLLOWS[permission as keyof typeof HEALTH_FOLLOWS] : permission;
  if (!isPermission(own)) return false;
  return role.permissions.has(own) || role.grantsAll;
}

const sameScope = (a: ScopeRef, b: ScopeRef) =>
  a.type === b.type &&
  (a.type === "ORGANIZATION" ||
    (a.type === "UNIT" && b.type === "UNIT" && a.unitId === b.unitId) ||
    (a.type === "GROUP" && b.type === "GROUP" && a.groupId === b.groupId));

/** Whether some grant gives `permission` at exactly this scope. */
export function holdsAt(grants: Grants, permission: Checkable, scope: ScopeRef): boolean {
  return grants.grants.some((g) => sameScope(g.scope, scope) && roleGrants(g, permission));
}

/** Whether the user holds an "all permissions" role for the whole troop. */
export const holdsAllAtOrganization = (grants: Grants) =>
  grants.grants.some((g) => g.grantsAll && g.scope.type === "ORGANIZATION");

/**
 * Whether the user may give any permission without holding it: whoever
 * manages the roles for the whole troop (the troop leader, D126). The
 * secretariat's, the fund's and the store's work stays out of the troop
 * leader's own role (the leader only reads it), but the top account still
 * appoints those who do it, as the system administrator did.
 */
export const confersAny = (grants: Grants) => holdsAt(grants, "roles.manage", ORGANIZATION);

/** The decision, on an already resolved target. Pure, so it is unit-tested exhaustively. */
export function evaluate(grants: Grants, permission: Checkable, target: ResolvedTarget): boolean {
  if (!isCheckable(permission)) return false; // unknown permission: fail closed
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
      const formerAt = (scope: ScopeRef) => at(scope) && holdsAt(grants, "members.former.read", scope);
      const viaFormerUnit =
        FORMER_UNIT_READABLE.has(permission) &&
        (target.formerUnitIds.some((unitId) => at({ type: "UNIT", unitId })) ||
          target.leftUnitIds.some((unitId) => formerAt({ type: "UNIT", unitId })) ||
          target.leftGroupIds.some((groupId) => formerAt({ type: "GROUP", groupId })));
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
 * exist. A transfer changes the result at once: inside a transaction it is
 * always read, and outside one it is kept only for the rest of the same page's
 * render, never from one request to the next.
 */
export async function resolveTarget(db: Db, target: Target): Promise<ResolvedTarget | null> {
  if (target.kind !== "member") return target;
  return isTransactionClient(db) ? readMemberTarget(db, target.memberId) : readMemberTargetOnce(db, target.memberId);
}

/** A member's placement, read once per server render on the shared client (as loadGrants). */
const readMemberTargetOnce = perRender((db: Db, memberId: string) => readMemberTarget(db, memberId));

async function readMemberTarget(db: Db, memberId: string): Promise<ResolvedTarget | null> {
  const member = await db.member.findUnique({
    where: { id: memberId },
    select: {
      membershipStatus: true,
      unitMemberships: { select: { unitId: true, endDate: true, formerUnitMayView: true } },
      groupMemberships: { select: { groupId: true, endDate: true } },
    },
  });
  if (!member) return null;
  return memberTargetOf(member);
}

/**
 * A member's target from rows already read (a list of members, one query):
 * the same answer as resolveTarget. Every placement and every group
 * membership, ended ones included (MEMBER_TARGET_SELECT).
 */
export function memberTargetOf(member: {
  membershipStatus: string;
  unitMemberships: readonly { unitId: string; endDate: Date | null; formerUnitMayView: boolean }[];
  groupMemberships: readonly { groupId: string; endDate: Date | null }[];
}): ResolvedTarget {
  const ended = <T extends { endDate: Date | null }>(rows: readonly T[]) => rows.filter((r) => r.endDate !== null);
  return {
    kind: "member",
    ended: member.membershipStatus === "ENDED",
    unitId: member.unitMemberships.find((um) => um.endDate === null)?.unitId ?? null,
    groupIds: member.groupMemberships.filter((gm) => gm.endDate === null).map((gm) => gm.groupId),
    formerUnitIds: ended(member.unitMemberships).filter((um) => um.formerUnitMayView).map((um) => um.unitId),
    leftUnitIds: ended(member.unitMemberships).map((um) => um.unitId),
    leftGroupIds: ended(member.groupMemberships).map((gm) => gm.groupId),
  };
}

/** What memberTargetOf needs, to select with a member. */
export const MEMBER_TARGET_SELECT = {
  membershipStatus: true,
  unitMemberships: { select: { unitId: true, endDate: true, formerUnitMayView: true } },
  groupMemberships: { select: { groupId: true, endDate: true } },
} as const;

/** Loads, resolves and decides. False for unknown users, members or permissions. */
export async function userCan(db: Db, userId: string, permission: Checkable, target: Target): Promise<boolean> {
  const grants = await loadGrants(db, userId);
  if (!grants) return false;
  const resolved = await resolveTarget(db, target);
  return resolved !== null && evaluate(grants, permission, resolved);
}

/**
 * The members a user may see with `permission`, as a Prisma filter, so lists
 * and searches never fetch rows outside the user's scope. Mirrors evaluate()
 * for member targets (an integration test checks they agree). Null = none.
 * With `current`, only the members the user sees as theirs now: not those
 * seen only because they left (the list's «السابقون» are the rest).
 */
export function memberScopeWhere(
  grants: Grants,
  permission: Checkable,
  { current = false }: { current?: boolean } = {},
): Prisma.MemberWhereInput | null {
  if (!isCheckable(permission)) return null;
  const notEnded: Prisma.MemberWhereInput = { membershipStatus: { not: "ENDED" } };
  const visible: Prisma.MemberWhereInput[] = [];
  if (holdsAt(grants, permission, ORGANIZATION)) {
    if (current) return notEnded;
    if (holdsAt(grants, "members.former.read", ORGANIZATION)) return {};
    visible.push(notEnded);
  }
  const unitIds = new Set<string>();
  const groupIds = new Set<string>();
  for (const g of grants.grants) {
    if (!roleGrants(g, permission)) continue;
    if (g.scope.type === "UNIT") unitIds.add(g.scope.unitId);
    if (g.scope.type === "GROUP") groupIds.add(g.scope.groupId);
  }
  const formerAt = (scope: ScopeRef) => holdsAt(grants, "members.former.read", scope);
  const formerUnits = [...unitIds].filter((unitId) => formerAt({ type: "UNIT", unitId }));
  const formerGroups = [...groupIds].filter((groupId) => formerAt({ type: "GROUP", groupId }));
  if (unitIds.size) {
    visible.push({ ...notEnded, unitMemberships: { some: { endDate: null, unitId: { in: [...unitIds] } } } });
  }
  if (groupIds.size) {
    visible.push({ ...notEnded, groupMemberships: { some: { endDate: null, groupId: { in: [...groupIds] } } } });
  }
  if (!current && FORMER_UNIT_READABLE.has(permission)) {
    const ended = { endDate: { not: null } };
    if (unitIds.size) visible.push({ unitMemberships: { some: { ...ended, formerUnitMayView: true, unitId: { in: [...unitIds] } } } });
    if (formerUnits.length) visible.push({ unitMemberships: { some: { ...ended, unitId: { in: formerUnits } } } });
    if (formerGroups.length) visible.push({ groupMemberships: { some: { ...ended, groupId: { in: formerGroups } } } });
  }
  return visible.length > 1 ? { OR: visible } : (visible[0] ?? null);
}
