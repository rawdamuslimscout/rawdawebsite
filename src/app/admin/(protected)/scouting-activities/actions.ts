"use server";

import {
  addGuest,
  cancelActivity,
  createActivity,
  createActivityType,
  recordAttendance,
  removeAttendance,
  removeGuest,
  updateActivity,
  updateActivityType,
} from "@/modules/registry";
import { registryAction, text } from "../_registry/action";
import type { ActionResult } from "../_registry/types";

/*
 * Activities and attendance (increment 7a). The services check every
 * permission against stored data: the bound ids only name what the page
 * shows, and the place of a new activity is re-read from the database (a
 * group's unit is the group's).
 */

const LIST = "/admin/scouting-activities";
const page = (id: string) => `${LIST}/${id}`;
type Status = "PRESENT" | "LATE" | "ABSENT" | "EXCUSED";
const STATUSES = new Set<string>(["PRESENT", "LATE", "ABSENT", "EXCUSED"]);

/** The fields shared by the new and edit forms. */
function activityFields(form: FormData) {
  return {
    typeId: text(form, "typeId"),
    title: text(form, "title"),
    startDate: text(form, "startDate"),
    endDate: text(form, "endDate"),
    startTime: text(form, "startTime"),
    endTime: text(form, "endTime"),
    location: text(form, "location"),
    description: text(form, "description"),
    unitIds: form.getAll("unitIds").filter((v): v is string => typeof v === "string" && v !== ""),
  };
}

/** "TROOP", "UNIT:<id>" or "GROUP:<id>": the place chosen in the new activity form. */
function place(form: FormData) {
  const [level, id] = text(form, "place").split(":");
  if (level === "UNIT") return { level: "UNIT" as const, unitId: id ?? "" };
  if (level === "GROUP") return { level: "GROUP" as const, groupId: id ?? "" };
  return { level: "TROOP" as const };
}

export async function createActivityAction(form: FormData): Promise<ActionResult<{ id: string }>> {
  return registryAction(async (actor) => {
    const p = place(form);
    const fields = activityFields(form);
    return createActivity(actor, { ...fields, ...p, unitIds: p.level === "TROOP" ? fields.unitIds : [] });
  }, { revalidate: [LIST] });
}

export async function updateActivityAction(activityId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    const fields = activityFields(form);
    await updateActivity(actor, { activityId, ...fields, unitIds: form.has("unitsShown") ? fields.unitIds : undefined });
    return undefined;
  }, { revalidate: [LIST, page(activityId)] });
}

export async function cancelActivityAction(activityId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await cancelActivity(actor, { activityId, reason: text(form, "reason") });
    return undefined;
  }, { revalidate: [LIST, page(activityId)] });
}

/**
 * A day's sheet: "s:<memberId>" holds a chosen status, "n:<memberId>" the
 * note (sent only where the reader may see and record it). Members left
 * unmarked are not sent.
 */
export async function recordAttendanceAction(activityId: string, day: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    const entries: { memberId: string; status: Status; note?: string }[] = [];
    for (const [key, value] of form.entries()) {
      if (!key.startsWith("s:") || typeof value !== "string" || !STATUSES.has(value)) continue;
      const memberId = key.slice(2);
      const note = form.get(`n:${memberId}`);
      entries.push({ memberId, status: value as Status, ...(typeof note === "string" ? { note } : {}) });
    }
    await recordAttendance(actor, { activityId, day, entries });
    return undefined;
  }, { revalidate: [page(activityId)] });
}

/** «إضافة عضو»: one member, marked at once. */
export async function addMemberAttendanceAction(activityId: string, day: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    const status = text(form, "status");
    await recordAttendance(actor, {
      activityId,
      day,
      entries: [{ memberId: text(form, "memberId"), status: (STATUSES.has(status) ? status : "") as Status, note: text(form, "note") }],
    });
    return undefined;
  }, { revalidate: [page(activityId)] });
}

export async function removeAttendanceAction(activityId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await removeAttendance(actor, { id: text(form, "id"), reason: text(form, "reason") });
    return undefined;
  }, { revalidate: [page(activityId)] });
}

export async function addGuestAction(activityId: string, day: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await addGuest(actor, { activityId, day, fullName: text(form, "fullName"), note: text(form, "note") });
    return undefined;
  }, { revalidate: [page(activityId)] });
}

export async function removeGuestAction(activityId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await removeGuest(actor, { id: text(form, "id"), reason: text(form, "reason") });
    return undefined;
  }, { revalidate: [page(activityId)] });
}

const TYPES = `${LIST}/types`;

export async function createActivityTypeAction(form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await createActivityType(actor, { labelAr: text(form, "labelAr") });
    return undefined;
  }, { revalidate: [TYPES, LIST] });
}

export async function updateActivityTypeAction(typeId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    const order = Number.parseInt(text(form, "order"), 10);
    await updateActivityType(actor, {
      typeId,
      labelAr: text(form, "labelAr"),
      isActive: text(form, "isActive") === "true",
      ...(Number.isFinite(order) ? { order } : {}),
    });
    return undefined;
  }, { revalidate: [TYPES, LIST] });
}
