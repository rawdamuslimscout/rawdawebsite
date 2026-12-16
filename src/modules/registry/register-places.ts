import type { PositionLevel } from "@prisma/client";
import { evaluate, holdsAt, ORGANIZATION, type Grants, type Permission, type ScopeRef, type Target } from "@/modules/access";
import type { Tx } from "./common";
import { fail } from "./errors";
import { parseRegisterPlace, registerPlaceKey } from "./register-rules";
import { loadUnit } from "./structure";

/**
 * Whose register: the troop's, a unit's or a group's (12-offices.md §5). The
 * letters (increment 12b1) and the minutes (12b2) are kept so, and what the
 * troop's other offices keep will be. A place always comes from stored data.
 */

/** A level of the troop with its registers, as stored (never from the request). */
export type RegisterPlace = {
  level: PositionLevel;
  unitId: string | null;
  groupId: string | null;
  key: string;
  title: string;
  /** A unit's stage, for what its council is called and who sits in it (meeting-rules.ts). */
  stage: string | null;
  /** New entries are recorded: not in an archived group, nor in one whose stage has no offices (D115). */
  open: boolean;
};

export type PlaceIds = { level: PositionLevel; unitId: string | null; groupId: string | null };

export const TROOP_PLACE: RegisterPlace = { level: "TROOP", unitId: null, groupId: null, key: "troop", title: "الفوج", stage: null, open: true };

export const unitPlace = (u: { id: string; title: string }, stage: { key: string } | null): RegisterPlace => ({
  level: "UNIT",
  unitId: u.id,
  groupId: null,
  key: registerPlaceKey({ unitId: u.id, groupId: null }),
  title: u.title,
  stage: stage?.key ?? null,
  open: true,
});

/** «طليعة النسر (فرقة عمر)»: the stage's word for a group, unless its name starts with it already. */
export function groupPlace(
  g: { id: string; name: string; isActive: boolean },
  unit: { id: string; title: string; stage: { groupTermAr: string; groupOffices: boolean } | null },
): RegisterPlace {
  const term = unit.stage?.groupTermAr ?? "مجموعة";
  return {
    level: "GROUP",
    unitId: unit.id,
    groupId: g.id,
    key: registerPlaceKey({ unitId: unit.id, groupId: g.id }),
    title: `${g.name.startsWith(`${term} `) ? "" : `${term} `}${g.name} (${unit.title})`,
    stage: null,
    open: g.isActive && unit.stage?.groupOffices !== false,
  };
}

export async function loadRegisterPlace(db: Tx, key: string): Promise<RegisterPlace> {
  const ref = parseRegisterPlace(key);
  if (!ref) fail("REGISTER_NOT_FOUND");
  if (ref.level === "TROOP") return TROOP_PLACE;
  if (ref.level === "UNIT") {
    const unit = await db.orgNode.findFirst({
      where: { id: ref.unitId, kind: "unit" },
      select: { id: true, title: true, stage: { select: { registryStage: { select: { key: true, isActive: true } } } } },
    });
    if (!unit) fail("REGISTER_NOT_FOUND");
    const stage = unit.stage?.registryStage;
    return unitPlace(unit, stage?.isActive ? stage : null);
  }
  const group = await db.scoutGroup.findUnique({ where: { id: ref.groupId }, select: { id: true, name: true, isActive: true, unitId: true } });
  if (!group) fail("REGISTER_NOT_FOUND");
  return groupPlace(group, await loadUnit(db, group.unitId));
}

export const placeScope = (p: PlaceIds): ScopeRef =>
  p.groupId ? { type: "GROUP", groupId: p.groupId } : p.unitId ? { type: "UNIT", unitId: p.unitId } : ORGANIZATION;
const placeTarget = (p: PlaceIds): Exclude<Target, { kind: "member" }> =>
  p.groupId ? { kind: "group", unitId: p.unitId!, groupId: p.groupId } : p.unitId ? { kind: "unit", unitId: p.unitId } : { kind: "organization" };

/** Held for exactly this level: the troop's treasurer holds nothing of a unit's register. */
export const holdsHere = (grants: Grants, permission: Permission, place: PlaceIds) => holdsAt(grants, permission, placeScope(place));
/** Held for this level or for one above it. */
export const holdsHereOrAbove = (grants: Grants, permission: Permission, place: PlaceIds) => evaluate(grants, permission, placeTarget(place));

/** The place's own columns in a register's entry. */
export const placeColumns = (p: PlaceIds) => ({ level: p.level, unitId: p.unitId, groupId: p.groupId });
/** The same in the audit log. */
export const placeMeta = (p: PlaceIds) => ({ level: p.level, unitId: p.unitId ?? undefined, groupId: p.groupId ?? undefined });

/** Every level of the troop, in the order of the lists: the troop, the units, their groups. */
export async function allUnitPlaces(db: Tx) {
  const units = await db.orgNode.findMany({
    where: { kind: "unit" },
    orderBy: [{ order: "asc" }, { title: "asc" }],
    select: {
      id: true,
      title: true,
      stage: { select: { registryStage: { select: { key: true, groupTermAr: true, groupOffices: true, isActive: true } } } },
      scoutGroups: { orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } },
    },
  });
  return units.map((u) => {
    const stage = u.stage?.registryStage?.isActive ? u.stage.registryStage : null;
    return { unit: unitPlace(u, stage), groups: u.scoutGroups.map((g) => ({ ...groupPlace(g, { id: u.id, title: u.title, stage }), name: g.name })) };
  });
}

/** The registers the reader reads. One that takes no entries (an archived group's) only if it has some. */
export async function readablePlaces(db: Tx, reads: (p: PlaceIds) => boolean, withEntries: (groupIds: string[]) => Promise<(string | null)[]>): Promise<RegisterPlace[]> {
  const places = [TROOP_PLACE, ...(await allUnitPlaces(db)).flatMap((u) => [u.unit, ...u.groups])].filter(reads);
  const closed = places.filter((p) => !p.open).map((p) => p.groupId!);
  const kept = new Set(closed.length ? await withEntries(closed) : []);
  return places.filter((p) => p.open || kept.has(p.groupId));
}

/** The places of the reader's own grants for which `holds` is true. */
export async function ownPlaces(db: Tx, grants: Grants, holds: (p: PlaceIds) => boolean): Promise<PlaceIds[]> {
  const groupIds = grants.grants.flatMap((g) => (g.scope.type === "GROUP" ? [g.scope.groupId] : []));
  const groups = groupIds.length ? await db.scoutGroup.findMany({ where: { id: { in: groupIds } }, select: { id: true, unitId: true } }) : [];
  const places = new Map<string, PlaceIds>();
  for (const { scope } of grants.grants) {
    const group = scope.type === "GROUP" ? groups.find((g) => g.id === scope.groupId) : null;
    if (scope.type === "GROUP" && !group) continue;
    const place: PlaceIds =
      scope.type === "ORGANIZATION"
        ? placeColumns(TROOP_PLACE)
        : scope.type === "UNIT"
          ? { level: "UNIT", unitId: scope.unitId, groupId: null }
          : { level: "GROUP", unitId: group!.unitId, groupId: group!.id };
    if (holds(place)) places.set(registerPlaceKey(place), place);
  }
  return [...places.values()];
}
