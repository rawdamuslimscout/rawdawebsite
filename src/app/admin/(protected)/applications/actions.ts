"use server";

import {
  addJoinNote,
  correctJoinApplication,
  correctJoinFamily,
  eraseJoinApplication,
  removeJoinNote,
  setJoinApplicationStep,
  takeJoinApplication,
  updateJoinSettings,
} from "@/modules/registry";
import { nullableText, optionalNumber, registryAction, text } from "../_registry/action";
import type { ActionResult } from "../_registry/types";

/*
 * Following up join applications (increment 9a). The services check
 * applications.process against stored data: the bound ids only name what
 * the page shows, and the step the reader saw («from») makes a change by
 * someone else meanwhile a refusal, not an overwrite.
 */

const LIST = "/admin/applications";
const detail = (id: string) => `${LIST}/${id}`;
// The home card counts new applications; the website shows the form only while open.
const paths = (id: string) => [LIST, detail(id), "/admin"];

export async function takeApplicationAction(id: string): Promise<ActionResult> {
  return registryAction((actor) => takeJoinApplication(actor, { id }), { revalidate: paths(id) });
}

export async function setApplicationStepAction(id: string, from: string, form: FormData): Promise<ActionResult> {
  return registryAction(
    (actor) =>
      setJoinApplicationStep(actor, {
        id,
        from: from as never,
        to: text(form, "to") as never,
        reason: text(form, "reason"),
      }),
    { revalidate: paths(id) },
  );
}

export async function addApplicationNoteAction(id: string, form: FormData): Promise<ActionResult> {
  return registryAction(
    async (actor) => {
      await addJoinNote(actor, { applicationId: id, day: text(form, "day"), kind: text(form, "kind") as never, text: text(form, "text") });
      return undefined;
    },
    { revalidate: [detail(id)] },
  );
}

export async function removeApplicationNoteAction(id: string, noteId: string, form: FormData): Promise<ActionResult> {
  return registryAction((actor) => removeJoinNote(actor, { noteId, reason: text(form, "reason") }), { revalidate: [detail(id)] });
}

/** The child's data, as the correction form sends it: every field, "" for an empty optional one. */
export async function correctApplicationAction(id: string, form: FormData): Promise<ActionResult> {
  return registryAction(
    (actor) =>
      correctJoinApplication(actor, {
        id,
        fullName: text(form, "fullName"),
        gender: text(form, "gender") as never,
        dateOfBirth: text(form, "dateOfBirth"),
        isRawdaPupil: text(form, "isRawdaPupil") === "yes",
        school: text(form, "school"),
        schoolClass: text(form, "schoolClass"),
        previousTroopId: nullableText(form, "previousTroopId"),
        previousTroopOther: text(form, "previousTroopOther"),
        scoutingSinceYear: optionalNumber(form, "scoutingSinceYear"),
        relativesInTroop: text(form, "relativesInTroop"),
      }),
    { revalidate: paths(id) },
  );
}

/** The family's part (who filled the form, the phones, where they live). */
export async function correctFamilyAction(id: string, form: FormData): Promise<ActionResult> {
  return registryAction(
    (actor) =>
      correctJoinFamily(actor, {
        applicationId: id,
        fillerName: text(form, "fillerName"),
        fillerRelation: text(form, "fillerRelation") as never,
        fillerRelationOther: text(form, "fillerRelationOther"),
        fillerPhone: text(form, "fillerPhone"),
        fatherPhone: text(form, "fatherPhone"),
        motherPhone: text(form, "motherPhone"),
        governorateId: nullableText(form, "governorateId"),
        district: text(form, "district"),
        heardFrom: text(form, "heardFrom"),
        notes: text(form, "notes"),
      }),
    { revalidate: paths(id) },
  );
}

export async function eraseApplicationAction(id: string): Promise<ActionResult> {
  return registryAction((actor) => eraseJoinApplication(actor, { id }), { revalidate: paths(id) });
}

/** Opens or closes the website's form; the join pages follow at once. */
export async function updateJoinSettingsAction(form: FormData): Promise<ActionResult> {
  return registryAction(
    (actor) =>
      updateJoinSettings(actor, {
        isOpen: text(form, "isOpen") === "true",
        closedMessage: text(form, "closedMessage"),
        replyDays: Number.parseInt(text(form, "replyDays"), 10),
      }),
    { revalidate: [LIST, "/join", "/join/apply"] },
  );
}
