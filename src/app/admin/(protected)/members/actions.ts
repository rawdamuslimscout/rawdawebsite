"use server";

import {
  appoint,
  changeActivityStatus,
  changeMembershipStatus,
  createMember,
  createUser,
  endAssignment,
  endMembership,
  joinGroup,
  leaveGroup,
  leaveUnit,
  placeInUnit,
  setFormerUnitVisibility,
  transferToUnit,
  updateMemberBasics,
} from "@/modules/registry";
import { nullableText, registryAction, text } from "../_registry/action";
import type { ActionResult } from "../_registry/types";

/*
 * Member screens' actions. Ids bound by the page only say WHICH record the
 * admin is looking at; whether they may touch it is decided by the service
 * from stored data and the session's account (registryAction), never from
 * anything the browser sends.
 */

const paths = (memberId: string) => ["/admin/members", `/admin/members/${memberId}`];

type Warnings = { warnings: { message: string }[] };

export async function createMemberAction(form: FormData): Promise<ActionResult<{ id: string }>> {
  return registryAction(async (actor) => {
    const member = await createMember(actor, {
      fullName: text(form, "fullName"),
      gender: (nullableText(form, "gender") as "MALE" | "FEMALE" | null) ?? null,
      dateOfBirth: nullableText(form, "dateOfBirth"),
      associationNumber: nullableText(form, "associationNumber"),
      activityStatus: (nullableText(form, "activityStatus") as "ACTIVE" | "INACTIVE" | "AWAY" | null) ?? null,
    });
    return { id: member.id };
  }, { revalidate: ["/admin/members"] });
}

export async function updateMemberAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    const general = form.has("fullName");
    await updateMemberBasics(actor, {
      memberId,
      ...(general
        ? {
            fullName: text(form, "fullName"),
            gender: nullableText(form, "gender") as "MALE" | "FEMALE" | null,
            associationNumber: nullableText(form, "associationNumber"),
          }
        : {}),
      ...(form.has("dateOfBirth") ? { dateOfBirth: nullableText(form, "dateOfBirth") } : {}),
    });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function changeMembershipStatusAction(memberId: string, expectedFrom: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await changeMembershipStatus(actor, {
      memberId,
      toStatus: text(form, "toStatus") as "ACTIVE" | "SUSPENDED",
      effectiveOn: text(form, "effectiveOn"),
      reason: text(form, "reason"),
      expectedFrom: expectedFrom as "ACTIVE" | "SUSPENDED" | "ENDED",
    });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function endMembershipAction(memberId: string, expectedFrom: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await endMembership(actor, {
      memberId,
      effectiveOn: text(form, "effectiveOn"),
      endReason: text(form, "endReason") as "WITHDREW",
      reason: text(form, "reason"),
      expectedFrom: expectedFrom as "ACTIVE" | "SUSPENDED" | "ENDED",
    });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function changeActivityAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await changeActivityStatus(actor, {
      memberId,
      toStatus: text(form, "toStatus") as "ACTIVE" | "INACTIVE" | "AWAY",
      effectiveOn: text(form, "effectiveOn"),
      reason: text(form, "reason"),
    });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function placeInUnitAction(memberId: string, form: FormData): Promise<ActionResult<Warnings>> {
  return registryAction(async (actor) => {
    const { warnings } = await placeInUnit(actor, {
      memberId,
      unitId: text(form, "unitId"),
      startDate: text(form, "startDate"),
      notes: text(form, "notes"),
    });
    return { warnings };
  }, { revalidate: paths(memberId) });
}

export async function transferAction(memberId: string, form: FormData): Promise<ActionResult<Warnings>> {
  return registryAction(async (actor) => {
    const { warnings } = await transferToUnit(actor, {
      memberId,
      toUnitId: text(form, "toUnitId"),
      date: text(form, "date"),
      reason: text(form, "reason"),
    });
    return { warnings };
  }, { revalidate: paths(memberId) });
}

export async function leaveUnitAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await leaveUnit(actor, { memberId, date: text(form, "date"), reason: text(form, "reason") });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function joinGroupAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await joinGroup(actor, { memberId, groupId: text(form, "groupId"), startDate: text(form, "startDate"), notes: text(form, "notes") });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function leaveGroupAction(groupMembershipId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await leaveGroup(actor, { groupMembershipId, date: text(form, "date"), reason: text(form, "reason") });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function appointAction(memberId: string, form: FormData): Promise<ActionResult<{ warnings: { message: string }[] }>> {
  return registryAction(async (actor) => {
    // "positionId|groupId": the group is set for group-level positions only.
    const [positionId, groupId] = text(form, "position").split("|");
    const { access } = await appoint(actor, {
      memberId,
      positionId: positionId ?? "",
      groupId: groupId || undefined,
      startDate: text(form, "startDate"),
      appointingAuthority: text(form, "appointingAuthority"),
      appointmentRef: text(form, "appointmentRef"),
      notes: text(form, "notes"),
    });
    return { warnings: access === "WAITING" ? [{ message: "صلاحيات المهمّة في البوابة بانتظار تأكيد مسؤول الحسابات." }] : [] };
  }, { revalidate: paths(memberId) });
}

export async function endAssignmentAction(assignmentId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await endAssignment(actor, { assignmentId, date: text(form, "date"), reason: text(form, "reason") });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function setFormerVisibilityAction(unitMembershipId: string, memberId: string, visible: boolean): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await setFormerUnitVisibility(actor, { unitMembershipId, visible });
    return undefined;
  }, { revalidate: paths(memberId) });
}

/** Creates the member's account (no password: an activation link is issued from the account's page). */
export async function createAccountForMemberAction(memberId: string, form: FormData): Promise<ActionResult<{ id: string }>> {
  return registryAction(async (actor) => {
    const user = await createUser(actor, {
      username: text(form, "username"),
      displayName: text(form, "displayName"),
      email: nullableText(form, "email"),
      memberId,
    });
    return { id: user.id };
  }, { revalidate: [...paths(memberId), "/admin/users"] });
}
