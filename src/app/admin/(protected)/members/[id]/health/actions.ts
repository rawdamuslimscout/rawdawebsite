"use server";

import { updateHealthProfile } from "@/modules/registry";
import { registryAction, text } from "../../../_registry/action";
import type { ActionResult } from "../../../_registry/types";

/*
 * The health page's action. Who may save is decided by the service from
 * stored data; what is bound here only names the record shown, and the state
 * of it the page showed (`seen`), so that nobody changes what they didn't see.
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

const changed = (memberId: string) => ({ revalidate: [`/admin/members/${memberId}/health`] });

export async function updateHealthAction(memberId: string, seen: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateHealthProfile(actor, { memberId, seen, ...answersOf(form) });
    return undefined;
  }, changed(memberId));
}
