"use server";

import { approveHealthChange, proposeHealthChange, refuseHealthChange, updateHealthProfile, withdrawHealthChange } from "@/modules/registry";
import { registryAction, text } from "../../../_registry/action";
import type { ActionResult } from "../../../_registry/types";

/*
 * The health page's actions. Who may save, propose, approve, refuse or take
 * back is decided by the services from stored data; what is bound here only
 * names the record shown, and the state of it the page showed (`seen`), so
 * that nobody changes or approves what they didn't see.
 */

type Answer = "YES" | "NO" | "UNKNOWN" | "NOT_PROVIDED";
const answer = (form: FormData, name: string) => (text(form, name) || "NOT_PROVIDED") as Answer;

const answersOf = (form: FormData) => ({
  bloodType: (text(form, "bloodType") || null) as "UNKNOWN" | null,
  tripleVaccine: answer(form, "tripleVaccine"),
  polioVaccine: answer(form, "polioVaccine"),
  otherVaccines: answer(form, "otherVaccines"),
  chronicDiseases: answer(form, "chronicDiseases"),
  chronicDiseasesDetails: text(form, "chronicDiseasesDetails"),
  medicalGlasses: answer(form, "medicalGlasses"),
  medicalGlassesDetails: text(form, "medicalGlassesDetails"),
  surgery: answer(form, "surgery"),
  surgeryDetails: text(form, "surgeryDetails"),
  regularMedication: answer(form, "regularMedication"),
  regularMedicationDetails: text(form, "regularMedicationDetails"),
  medicationAllergies: answer(form, "medicationAllergies"),
  medicationAllergiesDetails: text(form, "medicationAllergiesDetails"),
});

const changed = (memberId: string) => ({ revalidate: [`/admin/members/${memberId}/health`, "/admin/health-edits", "/admin"] });

export async function updateHealthAction(memberId: string, seen: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateHealthProfile(actor, { memberId, seen, ...answersOf(form) });
    return undefined;
  }, changed(memberId));
}

/** A unit's secretary sends a change; `replaces` is the waiting one the form started from. */
export async function proposeHealthAction(memberId: string, seen: string, replaces: string | null, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await proposeHealthChange(actor, { memberId, seen, replaces, ...answersOf(form) });
    return undefined;
  }, changed(memberId));
}

export async function withdrawHealthAction(memberId: string, requestId: string): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await withdrawHealthChange(actor, { requestId });
    return undefined;
  }, changed(memberId));
}

export async function approveHealthAction(memberId: string, requestId: string, seen: string): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await approveHealthChange(actor, { requestId, seen });
    return undefined;
  }, changed(memberId));
}

export async function refuseHealthAction(memberId: string, requestId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await refuseHealthChange(actor, { requestId, reason: text(form, "reason") });
    return undefined;
  }, changed(memberId));
}
