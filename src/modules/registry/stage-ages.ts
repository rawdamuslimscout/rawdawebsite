/**
 * The stages' ages (D110) and the unit suggested for a new member (9b), as
 * plain functions with no server-only import: the accept panel recomputes
 * the suggestion in the browser when the joining day changes.
 *
 * A stage runs from the birthday of its first age until the birthday of its
 * last: «7–10» holds a child of 7, 8 or 9, and one who turns 10 is in the
 * next stage. A stage without ages holds no one.
 */
import { ageOn } from "./join-age";

export type StageAges = { id: string; labelAr: string; fromAge: number | null; untilAge: number | null };

export function inStage(stage: Pick<StageAges, "fromAge" | "untilAge">, age: number): boolean {
  if (stage.fromAge === null && stage.untilAge === null) return false;
  return (stage.fromAge === null || age >= stage.fromAge) && (stage.untilAge === null || age < stage.untilAge);
}

/** The stage of an age (two active stages never share one: a database rule). */
export function stageForAge<T extends StageAges>(stages: readonly T[], age: number): T | null {
  return stages.find((s) => inStage(s, age)) ?? null;
}

/** «7–10», «17+»، «حتّى 10»: the stage's ages as the registry writes them. */
export function stageAgesText(fromAge: number | null, untilAge: number | null): string {
  if (fromAge !== null && untilAge !== null) return `${fromAge}–${untilAge}`;
  if (fromAge !== null) return `${fromAge}+`;
  if (untilAge !== null) return `حتّى ${untilAge}`;
  return "";
}

const utcDay = (iso: string) => new Date(`${iso}T00:00:00Z`);
const isIsoDay = (value: string | null | undefined): value is string =>
  !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(utcDay(value).getTime());

export type UnitChoice = { id: string; title: string; stageId: string | null; gender: "MALE" | "FEMALE" | null };

export type UnitSuggestion<U extends UnitChoice, S extends StageAges> = {
  /** The age on the joining day, or null without a valid date. */
  age: number | null;
  /** The stage of that age, or null (younger, older, or a stage without ages). */
  stage: S | null;
  /** The stage's units for the child: their gender first, then those without one. */
  matches: U[];
  /** Chosen in advance: the one unit of their gender, else the stage's one unit without a gender; null when there is a choice to make. */
  suggested: U | null;
};

/**
 * The unit for a new member: of the stage of their age on the joining day,
 * for their gender. A unit without a gender set is offered too (mixed, or
 * not set yet: the troop's answer of 2026-12-14); the person accepting
 * decides, and may choose any unit.
 */
export function suggestUnit<U extends UnitChoice, S extends StageAges>(
  stages: readonly S[],
  units: readonly U[],
  child: { gender: "MALE" | "FEMALE"; dateOfBirth: string | null },
  joinedOn: string,
): UnitSuggestion<U, S> {
  const age = isIsoDay(child.dateOfBirth) && isIsoDay(joinedOn) ? ageOn(utcDay(child.dateOfBirth), utcDay(joinedOn)) : null;
  const stage = age === null ? null : stageForAge(stages, age);
  if (!stage) return { age, stage, matches: [], suggested: null };
  const ofStage = units.filter((u) => u.stageId === stage.id);
  const own = ofStage.filter((u) => u.gender === child.gender);
  const open = ofStage.filter((u) => u.gender === null);
  const suggested = own.length === 1 ? own[0] : own.length === 0 && open.length === 1 ? open[0] : null;
  return { age, stage, matches: [...own, ...open], suggested };
}
