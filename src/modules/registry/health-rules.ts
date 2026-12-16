import { z } from "zod";
import { nullableText } from "./common";

/**
 * A member's health answers and how they change, on plain values (no
 * database), so the rules are unit-tested:
 *   - a question answered «نعم» needs its details; any other answer has none;
 *   - an edit is described by the questions it changes, each with its whole
 *     answer (a question with its details), so applying it later to answers
 *     that moved meanwhile can't leave details without their «نعم».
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

const isDetailed = (f: HealthField): f is Detailed => (HEALTH_DETAILED as readonly string[]).includes(f);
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

/** The questions whose answer (or details) differs. */
export function changedQuestions(before: HealthAnswers, after: HealthAnswers): HealthField[] {
  return HEALTH_FIELDS.filter((f) => before[f] !== after[f] || (isDetailed(f) && (before[`${f}Details`] ?? null) !== (after[`${f}Details`] ?? null)));
}

/** A question with details: they go with «نعم», and only with it. */
const withDetails = z
  .strictObject({ answer: answerSchema, details: z.string().min(1).max(1000).nullable() })
  .refine((a) => (a.answer === "YES") === (a.details !== null))
  .optional();

/** What a waiting proposal stores: each changed question with its whole answer. Checked again when it is read. */
export const proposedSchema = z.strictObject({
  bloodType: bloodTypeSchema.nullable().optional(),
  tripleVaccine: answerSchema.optional(),
  polioVaccine: answerSchema.optional(),
  otherVaccines: answerSchema.optional(),
  chronicDiseases: withDetails,
  medicalGlasses: withDetails,
  surgery: withDetails,
  regularMedication: withDetails,
  medicationAllergies: withDetails,
});
export type ProposedAnswers = z.output<typeof proposedSchema>;

export function proposalOf(after: HealthAnswers, fields: readonly HealthField[]): ProposedAnswers {
  return Object.fromEntries(fields.map((f) => [f, isDetailed(f) ? { answer: after[f], details: after[`${f}Details`] } : after[f]])) as ProposedAnswers;
}

/** The answers with a proposal applied: the rest stays as it is now. */
export function applyProposal(now: HealthAnswers, proposed: ProposedAnswers): HealthAnswers {
  const next: HealthAnswers = { ...now };
  if (proposed.bloodType !== undefined) next.bloodType = proposed.bloodType;
  for (const v of HEALTH_VACCINES) next[v] = proposed[v] ?? now[v];
  for (const q of HEALTH_DETAILED) {
    const p = proposed[q];
    if (p) Object.assign(next, { [q]: p.answer, [`${q}Details`]: p.details });
  }
  return next;
}

/** One question's answer as shown beside another: the answer, and its details. */
export function answerTo(answers: HealthAnswers, f: HealthField): { value: string | null; details: string | null } {
  return { value: answers[f], details: isDetailed(f) ? answers[`${f}Details`] : null };
}
