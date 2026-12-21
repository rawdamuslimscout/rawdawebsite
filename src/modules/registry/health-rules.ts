import { z } from "zod";
import { nullableText } from "./common";

/**
 * A member's health answers and how they change, on plain values (no
 * database), so the rules are unit-tested: a question answered «نعم» needs
 * its details; any other answer has none. (The units' secretaries'
 * proposals, 12a2, are gone since 14b, D132.)
 */

export const BLOOD_TYPES = ["A_POS", "A_NEG", "B_POS", "B_NEG", "AB_POS", "AB_NEG", "O_POS", "O_NEG", "UNKNOWN"] as const;
export const ANSWERS = ["YES", "NO", "UNKNOWN", "NOT_PROVIDED"] as const;
export const HEALTH_VACCINES = ["tripleVaccine", "polioVaccine", "otherVaccines"] as const;
/** The questions with a details text. */
export const HEALTH_DETAILED = ["chronicDiseases", "medicalGlasses", "surgery", "regularMedication", "medicationAllergies"] as const;
/** Every question, in the form's order. The database knows the same list (HealthChangeRequest_fields). */
export const HEALTH_FIELDS = ["bloodType", ...HEALTH_VACCINES, ...HEALTH_DETAILED] as const;

export type Answer = (typeof ANSWERS)[number];
export type HealthField = (typeof HEALTH_FIELDS)[number];
type Detailed = (typeof HEALTH_DETAILED)[number];
export type HealthAnswers = { bloodType: (typeof BLOOD_TYPES)[number] | null } & Record<(typeof HEALTH_VACCINES)[number] | Detailed, Answer> &
  Record<`${Detailed}Details`, string | null>;

export const answerSchema = z.enum(ANSWERS);
export const bloodTypeSchema = z.enum(BLOOD_TYPES);

/** The form's fields: "" clears the blood type, an absent field leaves its answer unchanged. */
export const healthFields = {
  bloodType: z.union([z.literal(""), bloodTypeSchema]).nullable().optional(),
  tripleVaccine: answerSchema.optional(),
  polioVaccine: answerSchema.optional(),
  otherVaccines: answerSchema.optional(),
  chronicDiseases: answerSchema.optional(),
  chronicDiseasesDetails: nullableText(1000),
  medicalGlasses: answerSchema.optional(),
  medicalGlassesDetails: nullableText(1000),
  surgery: answerSchema.optional(),
  surgeryDetails: nullableText(1000),
  regularMedication: answerSchema.optional(),
  regularMedicationDetails: nullableText(1000),
  medicationAllergies: answerSchema.optional(),
  medicationAllergiesDetails: nullableText(1000),
};
export type HealthInput = z.output<z.ZodObject<typeof healthFields>>;

export const NO_ANSWERS: HealthAnswers = {
  bloodType: null,
  tripleVaccine: "NOT_PROVIDED",
  polioVaccine: "NOT_PROVIDED",
  otherVaccines: "NOT_PROVIDED",
  chronicDiseases: "NOT_PROVIDED",
  chronicDiseasesDetails: null,
  medicalGlasses: "NOT_PROVIDED",
  medicalGlassesDetails: null,
  surgery: "NOT_PROVIDED",
  surgeryDetails: null,
  regularMedication: "NOT_PROVIDED",
  regularMedicationDetails: null,
  medicationAllergies: "NOT_PROVIDED",
  medicationAllergiesDetails: null,
};

const clean = (v: string | null | undefined) => v?.trim() || null;

/** The answers after the form, or the details missing from a «نعم». */
export function mergeAnswers(before: HealthAnswers, input: HealthInput): { next: HealthAnswers; missing: `${Detailed}Details`[] } {
  const next: HealthAnswers = { ...before };
  const missing: `${Detailed}Details`[] = [];
  if (input.bloodType !== undefined) next.bloodType = input.bloodType || null;
  for (const v of HEALTH_VACCINES) next[v] = input[v] ?? before[v];
  for (const q of HEALTH_DETAILED) {
    const typed = input[`${q}Details`];
    next[q] = input[q] ?? before[q];
    next[`${q}Details`] = next[q] === "YES" ? (typed === undefined ? before[`${q}Details`] : clean(typed)) : null;
    if (next[q] === "YES" && !next[`${q}Details`]) missing.push(`${q}Details`);
  }
  return { next, missing };
}
