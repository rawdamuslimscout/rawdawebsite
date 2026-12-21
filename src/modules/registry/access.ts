import type { Prisma } from "@prisma/client";
import {
  evaluate,
  loadGrants,
  resolveTarget,
  type Checkable,
  type Grants,
  type Target,
} from "@/modules/access";
import { fail } from "./errors";

export type { Checkable, Permission, Target } from "@/modules/access";

/**
 * Who is acting: the signed-in user's id, built on the server from the
 * verified session (lib/session.ts), never from anything the browser sends.
 */
export type Actor = { userId: string };

/** @deprecated Increment 1 name of Target. */
export type Scope = Target;

type Db = Prisma.TransactionClient;

/** The actor's grants, or FORBIDDEN for a missing, unknown or deactivated user. */
export async function actorGrants(db: Db, actor: Actor): Promise<Grants> {
  if (!actor || typeof actor.userId !== "string" || !actor.userId) fail("FORBIDDEN");
  const grants = await loadGrants(db, actor.userId);
  if (!grants) fail("FORBIDDEN");
  return grants;
}

/**
 * Every registry service calls this before reading or changing anything, with
 * the target derived from stored data (the member's current unit, the group's
 * unit…). Grants and the member's placement are read inside the caller's
 * transaction, so a revoked role or a transfer takes effect at once.
 */
export async function authorize(db: Db, actor: Actor, permission: Checkable, target: Target): Promise<Grants> {
  const grants = await actorGrants(db, actor);
  const resolved = await resolveTarget(db, target);
  if (!resolved || !evaluate(grants, permission, resolved)) fail("FORBIDDEN");
  return grants;
}

/** The same decision without throwing (e.g. whether to include a column group). */
export async function allowed(db: Db, grants: Grants, permission: Checkable, target: Target): Promise<boolean> {
  const resolved = await resolveTarget(db, target);
  return resolved !== null && evaluate(grants, permission, resolved);
}
