import type { Prisma } from "@prisma/client";
import { fail } from "./errors";

/**
 * Who is acting. Built on the server from the verified session
 * (getSessionAdminId), never from anything the browser sends.
 */
export type Actor = { adminId: string };

/** Registry permissions (the full catalog is in docs/platform/04-authorization.md). */
export type Permission =
  | "members.read"
  | "members.create"
  | "members.write"
  | "members.status"
  | "members.former.manage" // who may still see a member after they left a unit
  | "placement.manage"
  | "groups.manage"
  | "positions.manage"
  | "appointments.manage"
  | "reference-data.manage";

/**
 * What the action touches, derived by the service from stored data (the
 * member's current unit, the group's unit…), never taken from the request.
 */
export type Scope =
  | { kind: "organization" }
  | { kind: "unit"; unitId: string }
  | { kind: "group"; unitId: string; groupId: string };

type Db = Prisma.TransactionClient;

/**
 * Every registry service calls this before reading or changing anything.
 *
 * Today (Phase 4a) every signed-in account is an Admin, and 04-authorization §6
 * makes today's admins system administrators: an existing admin may do
 * everything. The next increment (users, roles, scopes) replaces this body with
 * the role and scope evaluation; the call sites already pass the permission
 * and the scope derived from the database.
 */
export async function authorize(db: Db, actor: Actor, permission: Permission, scope: Scope): Promise<void> {
  void permission;
  void scope;
  if (!actor?.adminId || typeof actor.adminId !== "string") fail("FORBIDDEN");
  const admin = await db.admin.findUnique({ where: { id: actor.adminId }, select: { id: true } });
  if (!admin) fail("FORBIDDEN");
}
