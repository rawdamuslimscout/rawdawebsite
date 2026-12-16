/** What the offices' registers share (12-offices.md §5). No I/O, safe in the browser. */

/**
 * Whose register: in an address and in a form, «troop», «unit-<id>» or
 * «group-<id>». It only names the place; the services look it up and check
 * what the reader may do there.
 */
export type RegisterPlaceRef = { level: "TROOP" } | { level: "UNIT"; unitId: string } | { level: "GROUP"; groupId: string };

export function parseRegisterPlace(key: string): RegisterPlaceRef | null {
  if (key === "troop") return { level: "TROOP" };
  const match = /^(unit|group)-([A-Za-z0-9_-]{1,64})$/.exec(key);
  if (!match) return null;
  return match[1] === "unit" ? { level: "UNIT", unitId: match[2] } : { level: "GROUP", groupId: match[2] };
}

export const registerPlaceKey = (p: { unitId: string | null; groupId: string | null }) =>
  p.groupId ? `group-${p.groupId}` : p.unitId ? `unit-${p.unitId}` : "troop";

/** A register's first entry may start where the paper register stopped; the next ones follow it. */
export const MAX_FIRST_NUMBER = 99_999;

/** A letter's, or a meeting's minutes'. */
export const MAX_REGISTER_FILES = 10;
