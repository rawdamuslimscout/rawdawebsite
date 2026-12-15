"use server";

import {
  archivePosition,
  createPosition,
  deletePosition,
  setUnitGender,
  updatePosition,
  updateStageTerms,
  createGroup,
  renameGroup,
  archiveGroup,
  restoreGroup,
} from "@/modules/registry";
import { nullableText, optionalNumber, registryAction, text } from "../_registry/action";
import type { ActionResult } from "../_registry/types";

/*
 * Structure actions (positions, groups, a unit's gender, stage terms), used by
 * the positions screen and each unit's screen. Who may change what (troop
 * administrators for troop-wide positions, a unit's leadership for its own)
 * is decided by the services from stored data.
 */

const PATHS = ["/admin/positions", "/admin/units"];
const unitPaths = (unitId: string | null) => (unitId ? [...PATHS, `/admin/units/${unitId}`] : PATHS);

/** Stage-specific titles arrive as title_<stageId> fields; an empty one removes that title. */
function stageTitles(form: FormData) {
  const titles: { stageId: string; titleAr: string }[] = [];
  for (const [key, value] of form.entries()) {
    if (key.startsWith("title_") && typeof value === "string") titles.push({ stageId: key.slice(6), titleAr: value });
  }
  return titles;
}

export async function createPositionAction(unitId: string | null, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await createPosition(actor, {
      ...(unitId ? { unitId } : {}),
      titleAr: text(form, "titleAr"),
      category: text(form, "category") as "LEADERSHIP" | "ADMINISTRATIVE",
      level: text(form, "level") as "GROUP" | "UNIT" | "TROOP",
      maxHolders: optionalNumber(form, "maxHolders"),
      order: optionalNumber(form, "order") ?? 500,
      stageTitles: stageTitles(form),
    });
    return undefined;
  }, { revalidate: unitPaths(unitId) });
}

export async function updatePositionAction(positionId: string, unitId: string | null, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updatePosition(actor, {
      positionId,
      titleAr: text(form, "titleAr"),
      category: text(form, "category") as "LEADERSHIP" | "ADMINISTRATIVE",
      maxHolders: optionalNumber(form, "maxHolders"),
      ...(form.has("order") ? { order: optionalNumber(form, "order") ?? 500 } : {}),
      stageTitles: stageTitles(form),
    });
    return undefined;
  }, { revalidate: unitPaths(unitId) });
}

export async function archivePositionAction(positionId: string, unitId: string | null): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await archivePosition(actor, { positionId });
    return undefined;
  }, { revalidate: unitPaths(unitId) });
}

export async function deletePositionAction(positionId: string, unitId: string | null): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await deletePosition(actor, { positionId });
    return undefined;
  }, { revalidate: unitPaths(unitId) });
}

export async function updateStageTermsAction(stageId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateStageTerms(actor, {
      stageId,
      labelAr: text(form, "labelAr"),
      memberTermMaleAr: text(form, "memberTermMaleAr"),
      memberTermFemaleAr: text(form, "memberTermFemaleAr"),
      fromAge: optionalNumber(form, "fromAge"),
      untilAge: optionalNumber(form, "untilAge"),
      unitTermAr: text(form, "unitTermAr"),
      unitTermFemaleAr: nullableText(form, "unitTermFemaleAr"),
      groupTermAr: text(form, "groupTermAr"),
      groupOffices: form.get("groupOffices") === "1",
      unitNamingHint: text(form, "unitNamingHint"),
      groupNamingHint: text(form, "groupNamingHint"),
    });
    return undefined;
  }, { revalidate: PATHS });
}

export async function setUnitGenderAction(unitId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await setUnitGender(actor, { unitId, gender: nullableText(form, "gender") as "MALE" | "FEMALE" | null });
    return undefined;
  }, { revalidate: unitPaths(unitId) });
}

export async function createGroupAction(unitId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await createGroup(actor, { unitId, name: text(form, "name"), description: text(form, "description") });
    return undefined;
  }, { revalidate: unitPaths(unitId) });
}

export async function renameGroupAction(groupId: string, unitId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await renameGroup(actor, { groupId, name: text(form, "name"), description: text(form, "description") });
    return undefined;
  }, { revalidate: unitPaths(unitId) });
}

export async function archiveGroupAction(groupId: string, unitId: string): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await archiveGroup(actor, { groupId });
    return undefined;
  }, { revalidate: unitPaths(unitId) });
}

export async function restoreGroupAction(groupId: string, unitId: string): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await restoreGroup(actor, { groupId });
    return undefined;
  }, { revalidate: unitPaths(unitId) });
}
