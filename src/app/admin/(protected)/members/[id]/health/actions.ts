"use server";

import { updateHealthProfile } from "@/modules/registry";
import { registryAction, text } from "../../../_registry/action";
import type { ActionResult } from "../../../_registry/types";

/*
 * The health page's action. Only roles holding members.health.write on the
 * member get past the service; the bound memberId names the record shown.
 */

type Answer = "YES" | "NO" | "UNKNOWN" | "NOT_PROVIDED";
const answer = (form: FormData, name: string) => (text(form, name) || "NOT_PROVIDED") as Answer;

export async function updateHealthAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateHealthProfile(actor, {
      memberId,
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
    return undefined;
  }, { revalidate: [`/admin/members/${memberId}/health`] });
}
