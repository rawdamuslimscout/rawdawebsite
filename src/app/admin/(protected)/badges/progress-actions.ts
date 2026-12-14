"use server";

import {
  awardBadge,
  chooseBadge,
  enterEarlierBadge,
  passRequirements,
  presentBadges,
  presentMedal,
  removeBadgePass,
  removeMedal,
  removeMemberBadge,
  resumeBadge,
  setRolePermission,
  stopBadge,
  undoBadgeAward,
  updateBadgePass,
  updateMedal,
  updateMemberBadge,
} from "@/modules/registry";
import { optionalText, registryAction, text } from "../_registry/action";
import type { ActionResult } from "../_registry/types";

/*
 * Members' badges (increment 8b). Every service checks badges.manage against
 * the member of the stored row: the bound ids only name what the page shows.
 */

const memberPath = (memberId: string) => `/admin/members/${memberId}/badges`;
const FOLLOW_UP = "/admin/badges/follow-up";

/** The pages that show a member's badges. */
const pages = (memberId: string) => [memberPath(memberId), FOLLOW_UP, "/admin", "/admin/me"];

/** Every value of a repeated checkbox. */
const all = (form: FormData, name: string) => form.getAll(name).filter((v): v is string => typeof v === "string" && v !== "");

export async function chooseBadgeAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await chooseBadge(actor, { memberId, badgeId: text(form, "badgeId"), chosenOn: text(form, "chosenOn"), notes: text(form, "notes") });
    return undefined;
  }, { revalidate: pages(memberId) });
}

export async function enterEarlierBadgeAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await enterEarlierBadge(actor, {
      memberId,
      badgeId: text(form, "badgeId"),
      earnedOn: text(form, "earnedOn"),
      presentedOn: text(form, "presentedOn"),
      presentedAt: text(form, "presentedAt"),
      notes: text(form, "notes"),
    });
    return undefined;
  }, { revalidate: pages(memberId) });
}

/** The fields present in the form only: a form shows the ones that apply to the badge's state. */
export async function updateMemberBadgeAction(memberBadgeId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    const chosenOn = optionalText(form, "chosenOn");
    const earnedOn = optionalText(form, "earnedOn");
    await updateMemberBadge(actor, {
      memberBadgeId,
      ...(chosenOn ? { chosenOn } : {}),
      ...(earnedOn ? { earnedOn } : {}),
      presentedOn: optionalText(form, "presentedOn"),
      presentedAt: optionalText(form, "presentedAt"),
      certificateRef: optionalText(form, "certificateRef"),
      notes: optionalText(form, "notes"),
    });
    return undefined;
  }, { revalidate: pages(memberId) });
}

export async function passRequirementsAction(memberBadgeId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    const simplified = text(form, "simplified") === "on";
    await passRequirements(actor, {
      memberBadgeId,
      requirementIds: all(form, "requirementIds"),
      passedOn: text(form, "passedOn"),
      examiner: text(form, "examiner"),
      simplified,
      simplifiedNote: simplified ? text(form, "simplifiedNote") : "",
    });
    return undefined;
  }, { revalidate: pages(memberId) });
}

export async function updateBadgePassAction(passId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    const simplified = text(form, "simplified") === "on";
    await updateBadgePass(actor, {
      passId,
      passedOn: text(form, "passedOn"),
      examiner: text(form, "examiner"),
      simplified,
      simplifiedNote: simplified ? text(form, "simplifiedNote") : "",
    });
    return undefined;
  }, { revalidate: pages(memberId) });
}

export async function removeBadgePassAction(passId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await removeBadgePass(actor, { id: passId, reason: text(form, "reason") });
    return undefined;
  }, { revalidate: pages(memberId) });
}

export async function awardBadgeAction(memberBadgeId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await awardBadge(actor, { memberBadgeId, earnedOn: text(form, "earnedOn") });
    return undefined;
  }, { revalidate: pages(memberId) });
}

export async function undoBadgeAwardAction(memberBadgeId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await undoBadgeAward(actor, { memberBadgeId, reason: text(form, "reason") });
    return undefined;
  }, { revalidate: pages(memberId) });
}

export async function stopBadgeAction(memberBadgeId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await stopBadge(actor, { memberBadgeId, stoppedOn: text(form, "stoppedOn"), reason: text(form, "reason") });
    return undefined;
  }, { revalidate: pages(memberId) });
}

export async function resumeBadgeAction(memberBadgeId: string, memberId: string): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await resumeBadge(actor, { memberBadgeId });
    return undefined;
  }, { revalidate: pages(memberId) });
}

export async function removeMemberBadgeAction(memberBadgeId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await removeMemberBadge(actor, { memberBadgeId, reason: text(form, "reason") });
    return undefined;
  }, { revalidate: pages(memberId) });
}

/** Several earned badges presented at one occasion (the follow-up page, or the unit's record). */
export async function presentBadgesAction(form: FormData): Promise<ActionResult<{ count: number }>> {
  return registryAction(
    (actor) =>
      presentBadges(actor, {
        memberBadgeIds: all(form, "memberBadgeIds"),
        presentedOn: text(form, "presentedOn"),
        presentedAt: text(form, "presentedAt"),
      }),
    { revalidate: [FOLLOW_UP, "/admin"] },
  );
}

export async function presentMedalAction(memberId: string, groupId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await presentMedal(actor, { memberId, groupId, presentedOn: text(form, "presentedOn"), presentedAt: text(form, "presentedAt") });
    return undefined;
  }, { revalidate: pages(memberId) });
}

export async function updateMedalAction(medalId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateMedal(actor, { medalId, presentedOn: text(form, "presentedOn"), presentedAt: text(form, "presentedAt") });
    return undefined;
  }, { revalidate: pages(memberId) });
}

export async function removeMedalAction(medalId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await removeMedal(actor, { id: medalId, reason: text(form, "reason") });
    return undefined;
  }, { revalidate: pages(memberId) });
}

/** «من يمنح الشارات»: lets a role's holders give their unit's members badges, or stops it (D108). */
export async function setBadgeGiverAction(roleId: string, allowed: boolean): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await setRolePermission(actor, { roleId, permission: "badges.manage", allowed });
    return undefined;
  }, { revalidate: ["/admin/badges", "/admin/roles"] });
}
