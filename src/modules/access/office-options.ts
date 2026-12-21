import { isPermission, PERMISSIONS, type Permission } from "./permissions";

/**
 * What a level's leader may turn on or off for the offices of that level
 * (docs/platform/12-offices.md §4 and §10; D115, D130). Each office starts
 * with its role's permissions; the stored choices (OfficeOption) are only the
 * differences. Since increment 14a the leader gives anything they hold there
 * themselves (D130), except what never goes through an office (the database
 * refuses it too): the roles, the offices and appointments, the audit log,
 * and the public site, which is the media officer's (D129). Health has no
 * permission of its own since 14b: it goes with the member's file (D132).
 */
export type OfficeLevel = "TROOP" | "UNIT" | "GROUP";

export type OfficeOptionDef = {
  permission: Permission;
  /** Comes with it: useless, or misleading, without. */
  needs?: Permission;
};

/** Never given through an office (also the OfficeOption_never CHECK). */
export const NEVER_IN_OFFICES: ReadonlySet<Permission> = new Set<Permission>([
  "roles.manage",
  "audit.read",
  "offices.manage",
  "positions.manage",
  "appointments.manage",
  "site.content",
]);

/** Checked for the whole troop only: they would do nothing in a unit's or a group's office. */
const TROOP_ONLY: ReadonlySet<Permission> = new Set<Permission>([
  "users.manage",
  "profile-config.edit",
  "profile-config.publish",
  "imports.run",
  "reference-data.manage",
  "members.former.manage",
]);

const NEEDS: Partial<Record<Permission, Permission>> = {
  "members.write": "members.read",
  "members.personal.read": "members.read",
  "members.personal.write": "members.personal.read",
  "members.restricted.read": "members.read",
  "members.restricted.write": "members.restricted.read",
  "members.former.read": "members.read",
  "members.export": "members.read",
  "reports.view": "members.read",
  "reports.export": "reports.view",
  "placement.manage": "members.read",
  "courses.write": "members.read",
  "letters.oversee": "letters.read",
  "letters.manage": "letters.read",
  "meetings.oversee": "meetings.read",
  "meetings.manage": "meetings.read",
  "funds.oversee": "funds.read",
  "funds.manage": "funds.read",
  "funds.audit": "funds.read",
  "equipment.oversee": "equipment.read",
  "equipment.manage": "equipment.read",
};

const optionsAt = (level: OfficeLevel): readonly OfficeOptionDef[] =>
  PERMISSIONS.filter(
    (p) => !NEVER_IN_OFFICES.has(p) && (level === "TROOP" || !TROOP_ONLY.has(p)) && !(level === "GROUP" && p === "groups.manage"),
  ).map((p) => (NEEDS[p] ? { permission: p, needs: NEEDS[p] } : { permission: p }));

/** Everything an office of each level may be given. Who gives it must hold it there (offices.ts). */
export const OFFICE_OPTIONS: Record<OfficeLevel, readonly OfficeOptionDef[]> = {
  TROOP: optionsAt("TROOP"),
  UNIT: optionsAt("UNIT"),
  GROUP: optionsAt("GROUP"),
};

/** The leaders' own offices keep their role as it is: nobody above them sets them (D130). */
const FIXED_POSITIONS: ReadonlySet<string> = new Set(["troop_leader", "unit_leader", "group_leader"]);

export type OfficePosition = { key: string; level: OfficeLevel };

/** The options of a position: none for the leaders'. */
export const officeOptionsOf = (position: OfficePosition): readonly OfficeOptionDef[] =>
  FIXED_POSITIONS.has(position.key) ? [] : OFFICE_OPTIONS[position.level];

/** The choices with what each needs (reports downloads → reports → general data). */
export function withNeeded(position: OfficePosition, chosen: Iterable<Permission>): Set<Permission> {
  const defs = new Map(officeOptionsOf(position).map((o) => [o.permission, o]));
  const out = new Set<Permission>();
  const add = (p: Permission) => {
    if (out.has(p)) return;
    out.add(p);
    const needs = defs.get(p)?.needs;
    if (needs) add(needs);
  };
  for (const p of chosen) add(p);
  return out;
}

/**
 * What the position's holders may do at a level: the role's permissions with
 * the stored choices of that level. A choice outside the position's options
 * (a permission since withdrawn, a leader's office) changes nothing.
 */
export function withOfficeOptions(
  position: OfficePosition,
  rolePermissions: Iterable<string>,
  choices: Iterable<{ permission: string; allowed: boolean }>,
): Set<Permission> {
  const out = new Set([...rolePermissions].filter(isPermission));
  const options = new Set<string>(officeOptionsOf(position).map((o) => o.permission));
  for (const { permission, allowed } of choices) {
    if (!options.has(permission) || !isPermission(permission) || NEVER_IN_OFFICES.has(permission)) continue;
    if (allowed) out.add(permission);
    else out.delete(permission);
  }
  return out;
}

/**
 * What someone must hold to give this office, or to take over the account of
 * whoever has it: the role, and everything turned on in the office there.
 */
export function neededToGive(
  position: OfficePosition,
  rolePermissions: Iterable<string>,
  choices: Iterable<{ permission: string; allowed: boolean }>,
): Set<Permission> {
  const role = [...rolePermissions].filter(isPermission);
  return new Set([...role, ...withOfficeOptions(position, role, choices)]);
}
