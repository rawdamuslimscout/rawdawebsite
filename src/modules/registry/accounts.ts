import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { ScopeType } from "@prisma/client";
import { hashPassword } from "@/lib/password";
import {
  confersAny,
  holdsAllAtOrganization,
  holdsAt,
  isPermission,
  isProtected,
  loadOfficeChoices,
  neededToGive,
  ORGANIZATION,
  PERMISSIONS,
  type Grants,
} from "@/modules/access";
import { actorGrants, authorize, type Actor } from "./access";
import { auditTx, idSchema, inTransaction, parseInput, read, requiredTextSchema, textSchema, type Tx } from "./common";
import { fail } from "./errors";
import { giveOfficeAccess } from "./offices";
import { parseMemberCode } from "./member-code";
import { loadMember, memberTarget } from "./placement";
import { loadUnit } from "./structure";

/**
 * Accounts (User) and their roles (04-authorization §3–7). A user is a
 * sign-in, not a member: deactivating one never touches the linked member.
 * Roles come from the member's appointments (offices.ts) or are granted here
 * by hand, for what no office covers. Every change is audited in its
 * transaction.
 */

const ORG = { kind: "organization" } as const;

// =============================================== who may confer what

/**
 * The no-escalation rule, applied to granting and revoking a role, changing a
 * role's permissions, and (de)activating an account that holds roles:
 *  - an "all permissions" role: only by someone who holds one for the troop;
 *  - a protected (health) permission: only with roles.grant.health (04 §5);
 *  - any other permission: only by someone who holds it for the whole troop,
 *    or who manages the roles for the whole troop (the troop leader, D126).
 * Nobody else can hand out, or take from others, more than they have themselves.
 */
function assertCanConfer(grants: Grants, role: { grantsAll: boolean }, permissions: Iterable<string>) {
  if (role.grantsAll && !holdsAllAtOrganization(grants)) fail("PRIVILEGE_ESCALATION");
  const list = [...permissions].filter(isPermission);
  if (list.some(isProtected) && !holdsAt(grants, "roles.grant.health", ORGANIZATION)) fail("HEALTH_GRANT_REQUIRED");
  if (!confersAny(grants) && list.some((p) => !isProtected(p) && !holdsAt(grants, p, ORGANIZATION))) fail("PRIVILEGE_ESCALATION");
}

const roleWithPermissions = { include: { permissions: { select: { permission: true } } } } as const;
const permissionsOf = (role: { permissions: { permission: string }[] }) => role.permissions.map((p) => p.permission);

/**
 * Every active role of `userId` must be one the actor could grant, with what
 * a leader turned on in the office it came from (neededToGive).
 */
export async function assertCanManageHolder(tx: Tx, grants: Grants, userId: string) {
  const held = await tx.roleAssignment.findMany({
    where: { userId, revokedAt: null },
    select: {
      unitId: true,
      groupId: true,
      role: roleWithPermissions,
      officialAssignment: { select: { positionId: true, position: { select: { key: true, level: true } } } },
    },
  });
  const offices = held.flatMap(({ officialAssignment: a, role, unitId, groupId }) => (a ? [{ ...a, role, unitId, groupId }] : []));
  const choicesOf = await loadOfficeChoices(tx, offices);
  for (const { role } of held) assertCanConfer(grants, role, permissionsOf(role));
  for (const o of offices) assertCanConfer(grants, o.role, neededToGive(o.position, permissionsOf(o.role), choicesOf(o)));
}

// ================================================================ users

/** What is returned about an account: never the password hash. */
const userSelect = {
  id: true,
  username: true,
  displayName: true,
  email: true,
  isActive: true,
  memberId: true,
  lastLoginAt: true,
  deactivatedAt: true,
  createdAt: true,
} as const;

const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9._-]{2,63}$/)
  // Member codes are kept for signing in with one's code (increment 3).
  .refine((u) => parseMemberCode(u) === null, "looks like a member code");

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(200)
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);

export const passwordSchema = z.string().min(12).max(256);

const createUserInput = z.object({
  username: usernameSchema,
  displayName: requiredTextSchema(100),
  email: emailSchema.nullable().default(null),
  /** Optional: without one the account can't sign in until it is activated (increment 3). */
  password: passwordSchema.optional(),
  memberId: idSchema.nullable().default(null),
});

/**
 * Linking an account to a member lets whoever signs in with it see that
 * member's general and personal data (their own profile). So linking needs
 * the right to read that member's personal data: nobody can give an account
 * (their own included) a view they don't have.
 */
async function assertCanLinkMember(tx: Tx, actor: Actor, memberId: string) {
  const member = await loadMember(tx, memberId);
  await authorize(tx, actor, "members.personal.read", memberTarget(member.id));
}

/**
 * Creates an account. It has no roles, except the access of the member's
 * current appointments the actor may give (offices.ts); the rest of it waits
 * for a confirmation.
 */
export async function createUser(actor: Actor, input: z.input<typeof createUserInput>) {
  const data = parseInput(createUserInput, input);
  const passwordHash = data.password ? await hashPassword(data.password) : null;
  return inTransaction(async (tx) => {
    const grants = await authorize(tx, actor, "users.manage", ORG);
    if (data.memberId) await assertCanLinkMember(tx, actor, data.memberId);
    const user = await tx.user.create({
      data: {
        username: data.username,
        displayName: data.displayName,
        email: data.email,
        passwordHash,
        memberId: data.memberId,
        createdById: actor.userId,
      },
      select: userSelect,
    });
    await auditTx(tx, actor, "user.create", { resource: "user", id: user.id }, {
      username: user.username,
      memberId: user.memberId,
      withPassword: passwordHash !== null,
    });
    if (user.memberId) await giveOfficeAccess(tx, actor, grants, { memberId: user.memberId });
    return user;
  });
}

const userStatusInput = z.object({ userId: idSchema, reason: textSchema(300).default("") });

async function setUserActive(actor: Actor, input: z.input<typeof userStatusInput>, active: boolean) {
  const { userId, reason } = parseInput(userStatusInput, input);
  return inTransaction(async (tx) => {
    const grants = await authorize(tx, actor, "users.manage", ORG);
    const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, isActive: true } });
    if (!user) fail("USER_NOT_FOUND");
    if (!active && user.id === actor.userId) fail("CANNOT_DEACTIVATE_SELF");
    if (user.isActive === active) fail("STATUS_UNCHANGED");
    await assertCanManageHolder(tx, grants, user.id);
    // The database bumps the session version on deactivation (signs the user
    // out everywhere) and refuses to leave the troop without a top account (D126).
    const updated = await tx.user.update({
      where: { id: user.id },
      data: active ? { isActive: true } : { isActive: false, deactivatedById: actor.userId },
      select: userSelect,
    });
    await auditTx(tx, actor, active ? "user.reactivate" : "user.deactivate", { resource: "user", id: user.id }, {
      reason: reason || undefined,
    });
    // The appointments given while the account was deactivated.
    if (active && updated.memberId) await giveOfficeAccess(tx, actor, grants, { memberId: updated.memberId });
    return updated;
  });
}

/**
 * Deactivates an account: it can't sign in, every open session ends, its
 * roles stop applying (they are kept, and apply again on reactivation). The
 * linked member, their record and the account's history are untouched.
 */
export const deactivateUser = (actor: Actor, input: z.input<typeof userStatusInput>) => setUserActive(actor, input, false);

/** Reactivates an account; its roles apply again. */
export const reactivateUser = (actor: Actor, input: z.input<typeof userStatusInput>) => setUserActive(actor, input, true);

const linkInput = z.object({ userId: idSchema, memberId: idSchema.nullable() });

/**
 * Links an account to the member it belongs to (or unlinks it with null). The
 * access that came from the previous member's appointments ends (the database
 * makes sure), so whoever changes the link must be able to take it away; the
 * new member's current appointments give theirs, as at an appointment.
 */
export async function linkUserToMember(actor: Actor, input: z.input<typeof linkInput>) {
  const { userId, memberId } = parseInput(linkInput, input);
  return inTransaction(async (tx) => {
    const grants = await authorize(tx, actor, "users.manage", ORG);
    const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, memberId: true } });
    if (!user) fail("USER_NOT_FOUND");
    if (memberId) await assertCanLinkMember(tx, actor, memberId);
    if (memberId !== user.memberId) {
      const offices = { userId: user.id, officialAssignmentId: { not: null }, revokedAt: null };
      for (const { role } of await tx.roleAssignment.findMany({ where: offices, select: { role: roleWithPermissions } })) {
        assertCanConfer(grants, role, permissionsOf(role));
      }
      await tx.roleAssignment.updateMany({
        where: offices,
        data: { revokedAt: new Date(), revokedById: actor.userId, revokeReason: "تغيّر العضو المرتبط بالحساب" },
      });
    }
    const updated = await tx.user.update({ where: { id: user.id }, data: { memberId }, select: userSelect });
    await auditTx(tx, actor, memberId ? "user.member.link" : "user.member.unlink", { resource: "user", id: user.id }, {
      memberId,
      previousMemberId: user.memberId,
    });
    if (memberId) await giveOfficeAccess(tx, actor, grants, { memberId });
    return updated;
  });
}

// ========================================================= role grants

const grantInput = z.object({
  userId: idSchema,
  roleId: idSchema,
  scopeType: z.enum(["ORGANIZATION", "UNIT", "GROUP"]),
  /** For UNIT scope. */
  unitId: idSchema.optional(),
  /** For GROUP scope. */
  groupId: idSchema.optional(),
  note: textSchema(300).default(""),
});

/**
 * Grants a role to an account by hand, at a scope (the whole troop, a unit, a
 * group): for what no office covers. An office's access comes with its
 * appointment instead, and ends with it (offices.ts). A retired role (D115)
 * isn't granted again.
 */
export async function grantRole(actor: Actor, input: z.input<typeof grantInput>) {
  const data = parseInput(grantInput, input);
  return inTransaction(async (tx) => {
    const grants = await authorize(tx, actor, "users.manage", ORG);
    const user = await tx.user.findUnique({ where: { id: data.userId }, select: { id: true, isActive: true } });
    if (!user) fail("USER_NOT_FOUND");
    if (!user.isActive) fail("USER_INACTIVE");
    const role = await tx.role.findUnique({ where: { id: data.roleId }, ...roleWithPermissions });
    if (!role) fail("ROLE_NOT_FOUND");
    if (role.retiredAt) fail("ROLE_RETIRED");
    if (!role.scopeTypes.includes(data.scopeType as ScopeType)) fail("ROLE_SCOPE_NOT_ALLOWED");

    let unitId: string | null = null;
    let groupId: string | null = null;
    if (data.scopeType === "UNIT") {
      if (!data.unitId || data.groupId) fail("INVALID_INPUT", { fields: ["unitId"] });
      unitId = (await loadUnit(tx, data.unitId)).id;
    } else if (data.scopeType === "GROUP") {
      if (!data.groupId || data.unitId) fail("INVALID_INPUT", { fields: ["groupId"] });
      const group = await tx.scoutGroup.findUnique({ where: { id: data.groupId }, select: { id: true, isActive: true } });
      if (!group) fail("GROUP_NOT_FOUND");
      if (!group.isActive) fail("GROUP_ARCHIVED");
      groupId = group.id;
    } else if (data.unitId || data.groupId) {
      fail("INVALID_INPUT", { fields: ["scopeType"] });
    }

    const permissions = permissionsOf(role);
    assertCanConfer(grants, role, permissions);
    const duplicate = await tx.roleAssignment.findFirst({
      where: { userId: user.id, roleId: role.id, scopeType: data.scopeType as ScopeType, unitId, groupId, revokedAt: null, officialAssignmentId: null },
      select: { id: true },
    });
    if (duplicate) fail("ROLE_ALREADY_GRANTED");

    const assignment = await tx.roleAssignment.create({
      data: {
        userId: user.id,
        roleId: role.id,
        scopeType: data.scopeType as ScopeType,
        unitId,
        groupId,
        note: data.note,
        grantedById: actor.userId,
      },
    });
    await auditTx(tx, actor, "role.grant", { resource: "user", id: user.id }, {
      assignmentId: assignment.id,
      role: role.key,
      scope: data.scopeType,
      unitId,
      groupId,
      protected: permissions.some(isProtected),
    });
    return assignment;
  });
}

const revokeInput = z.object({ assignmentId: idSchema, reason: textSchema(300).default("") });

/**
 * Revokes a grant. It stays in the account's history; the rights end with the
 * next request. One that came from an appointment waits again for a
 * confirmation, as long as the appointment lasts.
 */
export async function revokeRole(actor: Actor, input: z.input<typeof revokeInput>) {
  const { assignmentId, reason } = parseInput(revokeInput, input);
  return inTransaction(async (tx) => {
    const grants = await authorize(tx, actor, "users.manage", ORG);
    const assignment = await tx.roleAssignment.findUnique({ where: { id: assignmentId }, include: { role: roleWithPermissions } });
    if (!assignment) fail("ROLE_ASSIGNMENT_NOT_FOUND");
    if (assignment.revokedAt) fail("ROLE_ALREADY_REVOKED");
    const permissions = permissionsOf(assignment.role);
    assertCanConfer(grants, assignment.role, permissions);
    // The database refuses to revoke the last active top account (D126).
    const revoked = await tx.roleAssignment.update({
      where: { id: assignment.id },
      data: { revokedAt: new Date(), revokedById: actor.userId, revokeReason: reason },
    });
    await auditTx(tx, actor, "role.revoke", { resource: "user", id: assignment.userId }, {
      assignmentId: assignment.id,
      role: assignment.role.key,
      scope: assignment.scopeType,
      unitId: assignment.unitId,
      groupId: assignment.groupId,
      protected: permissions.some(isProtected),
      reason: reason || undefined,
    });
    return revoked;
  });
}

// =============================================================== roles

const permissionListSchema = z.array(z.string().trim().max(60)).max(PERMISSIONS.length * 2);

/** Validates against the catalog: an unknown permission is refused, never stored. */
function catalogPermissions(values: string[]): string[] {
  const unknown = values.filter((p) => !isPermission(p));
  if (unknown.length) fail("UNKNOWN_PERMISSION", { fields: unknown.map((p) => `permissions.${p}`) });
  return [...new Set(values)].sort();
}

const createRoleInput = z.object({
  /** Optional technical key (a-z, 0-9, _); generated when absent. */
  key: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9_]{1,62}$/)
    .optional(),
  nameAr: requiredTextSchema(80),
  description: textSchema(500).default(""),
  scopeTypes: z.array(z.enum(["ORGANIZATION", "UNIT", "GROUP"])).min(1).max(3),
  permissions: permissionListSchema,
});

/** Creates a troop-defined role (never "all permissions"). */
export async function createRole(actor: Actor, input: z.input<typeof createRoleInput>) {
  const data = parseInput(createRoleInput, input);
  const permissions = catalogPermissions(data.permissions);
  return inTransaction(async (tx) => {
    const grants = await authorize(tx, actor, "roles.manage", ORG);
    assertCanConfer(grants, { grantsAll: false }, permissions);
    const role = await tx.role.create({
      data: {
        key: data.key ?? `custom_${randomUUID().replace(/-/g, "").slice(0, 12)}`,
        nameAr: data.nameAr,
        description: data.description,
        scopeTypes: [...new Set(data.scopeTypes)] as ScopeType[],
        permissions: { create: permissions.map((permission) => ({ permission })) },
      },
      ...roleWithPermissions,
    });
    await auditTx(tx, actor, "role.create", { resource: "role", id: role.id }, {
      key: role.key,
      scopeTypes: role.scopeTypes.join(","),
      permissions: permissions.join(","),
    });
    return role;
  });
}

const setPermissionsInput = z.object({ roleId: idSchema, permissions: permissionListSchema });

/**
 * Replaces a role's permissions; everyone holding the role gets the change on
 * their next request. Adding or removing a protected (health) permission needs
 * roles.grant.health; adding or removing any other needs holding it yourself.
 */
export async function setRolePermissions(actor: Actor, input: z.input<typeof setPermissionsInput>) {
  const { roleId, permissions: requested } = parseInput(setPermissionsInput, input);
  const next = catalogPermissions(requested);
  return inTransaction(async (tx) => {
    const grants = await authorize(tx, actor, "roles.manage", ORG);
    const role = await tx.role.findUnique({ where: { id: roleId }, ...roleWithPermissions });
    if (!role) fail("ROLE_NOT_FOUND");
    const current = new Set(permissionsOf(role));
    const added = next.filter((p) => !current.has(p));
    const removed = [...current].filter((p) => !next.includes(p)).sort();
    assertCanConfer(grants, { grantsAll: false }, [...added, ...removed]);
    if (removed.length) await tx.rolePermission.deleteMany({ where: { roleId: role.id, permission: { in: removed } } });
    if (added.length) await tx.rolePermission.createMany({ data: added.map((permission) => ({ roleId: role.id, permission })) });
    await auditTx(tx, actor, "role.permissions", { resource: "role", id: role.id }, {
      key: role.key,
      added: added.join(",") || undefined,
      removed: removed.join(",") || undefined,
      protected: [...added, ...removed].some(isProtected),
    });
    return tx.role.findUniqueOrThrow({ where: { id: role.id }, ...roleWithPermissions });
  });
}

const togglePermissionInput = z.object({ roleId: idSchema, permission: z.string().trim().max(60), allowed: z.boolean() });

/**
 * Adds or removes one permission of a role, with the rules and the audit
 * entry of setRolePermissions: roles.manage, and holding the permission
 * yourself for the whole troop (or roles.grant.health for a protected one).
 * The badge settings use it (D108: the unit leaders and secretaries may give
 * their unit's members badges).
 */
export async function setRolePermission(actor: Actor, input: z.input<typeof togglePermissionInput>) {
  const { roleId, permission, allowed } = parseInput(togglePermissionInput, input);
  const [p] = catalogPermissions([permission]);
  return inTransaction(async (tx) => {
    const grants = await authorize(tx, actor, "roles.manage", ORG);
    const role = await tx.role.findUnique({ where: { id: roleId }, ...roleWithPermissions });
    if (!role) fail("ROLE_NOT_FOUND");
    assertCanConfer(grants, { grantsAll: false }, [p]);
    if (permissionsOf(role).includes(p) === allowed) return { changed: false };
    if (allowed) await tx.rolePermission.create({ data: { roleId: role.id, permission: p } });
    else await tx.rolePermission.deleteMany({ where: { roleId: role.id, permission: p } });
    await auditTx(tx, actor, "role.permissions", { resource: "role", id: role.id }, {
      key: role.key,
      added: allowed ? p : undefined,
      removed: allowed ? undefined : p,
      protected: isProtected(p),
    });
    return { changed: true };
  });
}

/** Roles with their permissions and how many active grants each has (for the administration screens). */
export async function listRoles(actor: Actor) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    if (!holdsAt(grants, "users.manage", ORGANIZATION) && !holdsAt(grants, "roles.manage", ORGANIZATION)) fail("FORBIDDEN");
    const roles = await db.role.findMany({
      include: {
        permissions: { select: { permission: true }, orderBy: { permission: "asc" } },
        _count: { select: { assignments: { where: { revokedAt: null } } } },
      },
      orderBy: [{ isSystem: "desc" }, { createdAt: "asc" }],
    });
    return roles.map(({ permissions, _count, ...role }) => ({
      ...role,
      permissions: permissions.map((p) => p.permission),
      activeGrants: _count.assignments,
    }));
  });
}
