"use server";

import {
  addMeetingItems,
  approveMinutes,
  cancelMeeting,
  closeMinutes,
  createItemActivity,
  finishMeetingFile,
  markItemDone,
  planMeeting,
  recordMinutes,
  removeMeetingItem,
  reopenMinutes,
  saveMeetingAttendance,
  saveMeetingLetters,
  startMeetingFile,
  startMinutes,
  undoItemDone,
  updateMeeting,
  updateMeetingItem,
  withdrawMeetingFile,
} from "@/modules/registry";
import { MEETING_PRESENCES, minutesNumber, splitLines, type MeetingItemKindKey } from "@/modules/registry/meeting-rules";
import { optionalNumber, optionalText, registryAction, text } from "../_registry/action";
import type { ActionResult } from "../_registry/types";

/*
 * The councils' minutes (increment 12b2). The bound place and ids only name
 * what the page shows; the services look them up and check what the reader
 * may do there. The numbers come from the database.
 */

const changed = (place: string, meetingId?: string) => ({
  revalidate: [...(meetingId ? [`/admin/meetings/${place}/${meetingId}`] : []), `/admin/meetings/${place}`, "/admin/meetings", "/admin"],
});

const heading = (form: FormData) => ({
  date: text(form, "date"),
  startTime: text(form, "startTime"),
  endTime: text(form, "endTime"),
  location: text(form, "location"),
  chair: text(form, "chair"),
});

/** Where the numbers start, for a body's first minutes; absent otherwise. */
const first = (form: FormData) => optionalNumber(form, "number");

/** The meeting's id, and its number for the message. */
type Saved = { id: string; number: string };
const saved = (m: { id: string; number: number | null; year: number }): Saved => ({ id: m.id, number: minutesNumber(m) ?? "" });

export async function planMeetingAction(place: string, form: FormData): Promise<ActionResult<{ id: string }>> {
  return registryAction(
    (actor) =>
      planMeeting(actor, {
        place,
        date: text(form, "date"),
        startTime: text(form, "startTime"),
        location: text(form, "location"),
        topics: splitLines(text(form, "topics")),
      }),
    changed(place),
  );
}

export async function recordMinutesAction(place: string, form: FormData): Promise<ActionResult<Saved>> {
  return registryAction(async (actor) => saved(await recordMinutes(actor, { place, ...heading(form), first: first(form) })), changed(place));
}

export async function startMinutesAction(place: string, meetingId: string, form: FormData): Promise<ActionResult<{ number: string }>> {
  return registryAction(async (actor) => ({ number: saved(await startMinutes(actor, { meetingId, ...heading(form), first: first(form) })).number }), changed(place, meetingId));
}

export async function updateMeetingAction(place: string, meetingId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    const minutes = form.has("minutes");
    // A field the form does not show stays as it is.
    await updateMeeting(actor, {
      meetingId,
      date: optionalText(form, "date"),
      startTime: optionalText(form, "startTime"),
      endTime: optionalText(form, "endTime"),
      location: optionalText(form, "location"),
      chair: optionalText(form, "chair"),
      guests: optionalText(form, "guests"),
      hijriOffset: optionalNumber(form, "hijriOffset") ?? undefined,
      ...(minutes ? { previousRead: form.has("previousRead"), previousRemarks: form.has("previousRead") ? text(form, "previousRemarks") : "" } : {}),
      first: first(form),
    });
    return undefined;
  }, changed(place, meetingId));
}

/** The attendance: «member id:presence» per line of the list, nothing after the colon for «not recorded». */
export async function saveAttendanceAction(place: string, meetingId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    const entries = form.getAll("entry").map((v) => {
      const [memberId, presence] = String(v).split(":");
      return { memberId, presence: MEETING_PRESENCES.find((p) => p === presence) ?? null };
    });
    await saveMeetingAttendance(actor, { meetingId, entries });
    return undefined;
  }, changed(place, meetingId));
}

export async function saveLettersAction(place: string, meetingId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await saveMeetingLetters(actor, { meetingId, letterIds: form.getAll("letterId").map(String) });
    return undefined;
  }, changed(place, meetingId));
}

const line = (form: FormData, value: string) => ({
  text: value,
  assignee: text(form, "assignee"),
  dueDate: text(form, "dueDate"),
  location: text(form, "location"),
  followUp: form.has("followUp"),
});

/** Topics, decisions and tasks: one per line of the text. A planned activity: one. */
export async function addItemsAction(place: string, meetingId: string, kind: MeetingItemKindKey, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    const lines = kind === "ACTIVITY" ? [text(form, "text")] : splitLines(text(form, "text"));
    await addMeetingItems(actor, { meetingId, kind, items: lines.map((value) => line(form, value)) });
    return undefined;
  }, changed(place, meetingId));
}

export async function updateItemAction(place: string, meetingId: string, itemId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateMeetingItem(actor, { itemId, ...line(form, text(form, "text")) });
    return undefined;
  }, changed(place, meetingId));
}

export async function removeItemAction(place: string, meetingId: string, itemId: string): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await removeMeetingItem(actor, { itemId });
    return undefined;
  }, changed(place, meetingId));
}

export async function closeMinutesAction(place: string, meetingId: string): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await closeMinutes(actor, { meetingId });
    return undefined;
  }, changed(place, meetingId));
}

export async function reopenMinutesAction(place: string, meetingId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await reopenMinutes(actor, { meetingId, note: text(form, "note") });
    return undefined;
  }, changed(place, meetingId));
}

export async function approveMinutesAction(place: string, meetingId: string, closedAt: string): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await approveMinutes(actor, { meetingId, closedAt });
    return undefined;
  }, changed(place, meetingId));
}

export async function cancelMeetingAction(place: string, meetingId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await cancelMeeting(actor, { meetingId, reason: text(form, "reason") });
    return undefined;
  }, changed(place, meetingId));
}

export async function markDoneAction(place: string, meetingId: string, itemId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await markItemDone(actor, { itemId, doneOn: text(form, "doneOn"), doneNote: text(form, "doneNote") });
    return undefined;
  }, changed(place, meetingId));
}

export async function undoDoneAction(place: string, meetingId: string, itemId: string): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await undoItemDone(actor, { itemId });
    return undefined;
  }, changed(place, meetingId));
}

export async function createActivityFromItemAction(place: string, meetingId: string, itemId: string, form: FormData): Promise<ActionResult> {
  const refresh = changed(place, meetingId);
  return registryAction(
    async (actor) => {
      await createItemActivity(actor, {
        itemId,
        typeId: text(form, "typeId"),
        title: text(form, "title"),
        startDate: text(form, "startDate"),
        location: text(form, "location"),
      });
      return undefined;
    },
    { revalidate: [...refresh.revalidate, "/admin/scouting-activities"] },
  );
}

export async function startMeetingFileAction(
  meetingId: string,
  file: { fileName: string; mimeType: string; sizeBytes: number },
): Promise<ActionResult<{ uploadId: string; url: string; headers: Record<string, string> }>> {
  return registryAction((actor) => startMeetingFile(actor, { meetingId, fileName: file.fileName, mimeType: file.mimeType, sizeBytes: file.sizeBytes }));
}

export async function finishMeetingFileAction(place: string, meetingId: string, uploadId: string): Promise<ActionResult<{ fileId: string }>> {
  return registryAction((actor) => finishMeetingFile(actor, { meetingId, uploadId }), changed(place, meetingId));
}

export async function withdrawMeetingFileAction(place: string, meetingId: string, fileId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await withdrawMeetingFile(actor, { fileId, reason: text(form, "reason") });
    return undefined;
  }, changed(place, meetingId));
}
