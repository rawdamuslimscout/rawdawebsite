"use server";

import { createCourseType, createStudyType, updateCourseType, updateStudyType } from "@/modules/registry";
import { registryAction, text } from "../_registry/action";
import type { ActionResult } from "../_registry/types";

/*
 * Keeping the lists of courses and studies (increment 4e). The service checks
 * that the actor holds records.write for the whole troop; the bound id only
 * names the entry the page shows.
 */

type Track = "COMMISSIONATE";

const LIST_PATHS = ["/admin/courses"];
const isActive = (form: FormData) => {
  const v = text(form, "isActive");
  return v === "" ? undefined : v === "true";
};

export async function createCourseTypeAction(form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await createCourseType(actor, { name: text(form, "name"), notes: text(form, "notes") });
    return undefined;
  }, { revalidate: LIST_PATHS });
}

export async function updateCourseTypeAction(typeId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateCourseType(actor, { typeId, name: text(form, "name"), isActive: isActive(form), notes: text(form, "notes") });
    return undefined;
  }, { revalidate: [...LIST_PATHS, `/admin/courses/${typeId}`] });
}

export async function createStudyTypeAction(form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await createStudyType(actor, { name: text(form, "name"), track: text(form, "track") as Track, notes: text(form, "notes") });
    return undefined;
  }, { revalidate: LIST_PATHS });
}

export async function updateStudyTypeAction(typeId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateStudyType(actor, { typeId, name: text(form, "name"), isActive: isActive(form), notes: text(form, "notes") });
    return undefined;
  }, { revalidate: [...LIST_PATHS, `/admin/studies/${typeId}`] });
}
