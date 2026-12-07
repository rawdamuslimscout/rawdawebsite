"use server";

import {
  cancelAccountLink,
  createRole,
  createUser,
  deactivateUser,
  grantRole,
  issueAccountLink,
  linkUserToMember,
  reactivateUser,
  revokeRole,
  setRolePermissions,
} from "@/modules/registry";
import { nullableText, registryAction, text } from "../_registry/action";
import type { ActionResult } from "../_registry/types";

/*
 * Account and role administration. Every rule (users.manage for the troop,
 * no escalation, never the last system administrator, the member link needs
 * the right to that member's personal data) is enforced by the services and
 * the database; these only translate the forms.
 */

const userPaths = (userId: string) => ["/admin/users", `/admin/users/${userId}`];

export async function createUserAction(form: FormData): Promise<ActionResult<{ id: string }>> {
  return registryAction(async (actor) => {
    const user = await createUser(actor, {
      username: text(form, "username"),
      displayName: text(form, "displayName"),
      email: nullableText(form, "email"),
    });
    return { id: user.id };
  }, { revalidate: ["/admin/users"] });
}

/** Issues a one-time link and returns its token: shown once, never stored in clear. */
export async function issueLinkAction(userId: string): Promise<ActionResult<{ token: string; purpose: "INVITE" | "RESET"; expiresAt: string }>> {
  return registryAction(async (actor) => {
    const link = await issueAccountLink(actor, { userId });
    return { token: link.token, purpose: link.purpose, expiresAt: link.expiresAt.toISOString() };
  }, { revalidate: userPaths(userId) });
}

export async function cancelLinkAction(userId: string): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await cancelAccountLink(actor, { userId });
    return undefined;
  }, { revalidate: userPaths(userId) });
}

export async function deactivateUserAction(userId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await deactivateUser(actor, { userId, reason: text(form, "reason") });
    return undefined;
  }, { revalidate: userPaths(userId) });
}

export async function reactivateUserAction(userId: string): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await reactivateUser(actor, { userId });
    return undefined;
  }, { revalidate: userPaths(userId) });
}

export async function unlinkMemberAction(userId: string): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await linkUserToMember(actor, { userId, memberId: null });
    return undefined;
  }, { revalidate: userPaths(userId) });
}

export async function grantRoleAction(userId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    // "ORGANIZATION" | "UNIT:<id>" | "GROUP:<id>": one choice for the scope.
    const [scopeType, scopeId] = text(form, "scope").split(":");
    await grantRole(actor, {
      userId,
      roleId: text(form, "roleId"),
      scopeType: scopeType as "ORGANIZATION" | "UNIT" | "GROUP",
      ...(scopeType === "UNIT" ? { unitId: scopeId } : {}),
      ...(scopeType === "GROUP" ? { groupId: scopeId } : {}),
      note: text(form, "note"),
    });
    return undefined;
  }, { revalidate: userPaths(userId) });
}

export async function revokeRoleAction(assignmentId: string, userId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await revokeRole(actor, { assignmentId, reason: text(form, "reason") });
    return undefined;
  }, { revalidate: userPaths(userId) });
}

export async function createRoleAction(form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await createRole(actor, {
      nameAr: text(form, "nameAr"),
      description: text(form, "description"),
      scopeTypes: form.getAll("scopeTypes").map(String) as ("ORGANIZATION" | "UNIT" | "GROUP")[],
      permissions: form.getAll("permissions").map(String),
    });
    return undefined;
  }, { revalidate: ["/admin/roles"] });
}

export async function setRolePermissionsAction(roleId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await setRolePermissions(actor, { roleId, permissions: form.getAll("permissions").map(String) });
    return undefined;
  }, { revalidate: ["/admin/roles"] });
}
