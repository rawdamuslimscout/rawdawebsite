"use server";

import { addBadgeRequirement, createTroopBadge, setUnitBadgeGuide, updateBadge, updateBadgeRequirement } from "@/modules/registry";
import { nullableText, registryAction, text } from "../_registry/action";
import type { ActionResult } from "../_registry/types";

/*
 * The badge catalogue (increment 8a). The services check the permission
 * (reference-data.manage) against stored data: the bound ids only name what
 * the page shows.
 */

const LIST = "/admin/badges";
const guidePath = (guideKey: string) => `${LIST}/${guideKey}`;
const badgePath = (guideKey: string, slug: string) => `${LIST}/${guideKey}/${slug}`;

/** A textarea's lines, one sub-point each. */
const lines = (form: FormData, name: string) =>
  text(form, name)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

/** "" or "all": every requirement; otherwise a number (NaN is refused by the service). */
const passCount = (form: FormData): number | null => {
  const value = text(form, "passCount").trim();
  return value === "" || value === "all" ? null : Number.parseInt(value, 10);
};

export async function createTroopBadgeAction(guideKey: string, guideId: string, form: FormData): Promise<ActionResult<{ id: string }>> {
  return registryAction(async (actor) => {
    const badge = await createTroopBadge(actor, {
      guideId,
      groupId: nullableText(form, "groupId"),
      nameAr: text(form, "nameAr"),
      introAr: text(form, "introAr"),
    });
    // The form moves to the new badge's page: /admin/badges/<guide>/<slug>.
    return { id: badge.slug };
  }, { revalidate: [LIST, guidePath(guideKey)] });
}

export async function updateBadgeAction(badgeId: string, guideKey: string, slug: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    const order = Number.parseInt(text(form, "order"), 10);
    await updateBadge(actor, {
      badgeId,
      nameAr: text(form, "nameAr"),
      introAr: text(form, "introAr"),
      notesAr: text(form, "notesAr"),
      groupId: nullableText(form, "groupId"),
      passCount: passCount(form),
      isActive: text(form, "isActive") === "true",
      ...(Number.isFinite(order) ? { order } : {}),
    });
    return undefined;
  }, { revalidate: [LIST, guidePath(guideKey), badgePath(guideKey, slug)] });
}

export async function addBadgeRequirementAction(badgeId: string, guideKey: string, slug: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await addBadgeRequirement(actor, {
      badgeId,
      textAr: text(form, "textAr"),
      items: lines(form, "items"),
      isCompulsory: text(form, "isCompulsory") === "on",
      requiresBadgeId: nullableText(form, "requiresBadgeId"),
    });
    return undefined;
  }, { revalidate: [guidePath(guideKey), badgePath(guideKey, slug)] });
}

export async function updateBadgeRequirementAction(requirementId: string, guideKey: string, slug: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateBadgeRequirement(actor, {
      requirementId,
      textAr: text(form, "textAr"),
      items: lines(form, "items"),
      isCompulsory: text(form, "isCompulsory") === "on",
      requiresBadgeId: nullableText(form, "requiresBadgeId"),
      isActive: text(form, "isActive") === "true",
    });
    return undefined;
  }, { revalidate: [guidePath(guideKey), badgePath(guideKey, slug)] });
}

export async function setUnitBadgeGuideAction(unitId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await setUnitBadgeGuide(actor, { unitId, guideId: nullableText(form, "guideId") });
    return undefined;
  }, { revalidate: [`/admin/units/${unitId}`, LIST] });
}
