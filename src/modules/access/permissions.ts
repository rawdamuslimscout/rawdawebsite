/**
 * The permission catalog (docs/platform/04-authorization.md §2). Roles store
 * these strings; a value that isn't listed here grants nothing, and services
 * refuse to store one, so a typo can never become a silent grant.
 */
export const PERMISSIONS = [
  // Dashboard and reports
  "dashboard.view",
  "reports.view",
  "reports.export",
  // Member data, by sensitivity class (02-member-registry.md §6): G, P, R, H
  "members.read",
  "members.write",
  "members.personal.read",
  "members.personal.write",
  "members.restricted.read",
  "members.restricted.write",
  // Health data has no permission of its own since 14b (06 D132): see HEALTH_FOLLOWS below.
  // Member lifecycle
  "members.create",
  "members.status", // suspend, reactivate, end, re-admit; activity status
  "members.archive",
  "members.export",
  "members.former.read", // members who left: at the troop, those whose membership ended (question 13); at a unit or a group, those who left it (14b, D133)
  "members.former.manage", // per departure: may the unit they left still see them
  // Organization
  "placement.manage",
  "groups.manage",
  "positions.manage",
  "appointments.manage",
  "records.write",
  "courses.write", // the lists of courses and studies, and who took part: the training leader's part of records.write (D115)
  "offices.manage", // what the offices of one's level may do (D115, question 9)
  // Documents
  "documents.upload",
  // Applications (Join page)
  "applications.read",
  "applications.process",
  // Activities (later)
  "activities.manage",
  "attendance.record",
  // The secretariat's letters (increment 12b1, D118). letters.read and letters.manage apply to the register of the
  // grant's own level only, not to those of the levels below it (registry/letters.ts).
  "letters.read",
  "letters.oversee", // the registers of every level below too: the troop's leader and secretary, a unit's for its groups
  "letters.manage", // recording letters, their files and decisions, cancelling
  // The councils' meetings and minutes (increment 12b2, D119), as the letters: read and manage apply to the grant's
  // own level only (registry/meetings.ts). The secretary's closing makes them final: no leader's approval (D120).
  "meetings.read",
  "meetings.oversee", // the minutes of every level below too: the troop's leader and secretary, a unit's for its groups
  "meetings.manage", // the secretary: planning, writing or uploading, closing, following up
  // The treasury's funds (increment 12c1, D121), as the letters: read and manage apply to the fund of the grant's own
  // level only (registry/funds.ts).
  "funds.read",
  "funds.oversee", // the funds of every level below too: the troop's leader and treasurer
  "funds.manage", // the treasurer: the cash book's entries, their invoices, cancelling
  "funds.audit", // the troop's treasurer: auditing the units' and the groups' funds, which locks what was audited
  // The quartermasters' stores (increment 12d, D124), as the funds: read and manage apply to the store of the grant's
  // own level only (registry/equipment.ts).
  "equipment.read",
  "equipment.oversee", // the stores of every level below too: the troop's leader and quartermaster
  "equipment.manage", // the quartermaster: the store's items, their movements, loans and stocktakes
  // Members' badges (increment 8b): choosing, requirements passed, earning, presenting, removing
  "badges.manage",
  // Configuration
  "reference-data.manage",
  "profile-config.edit",
  "profile-config.publish",
  "imports.run",
  // Administration
  "users.manage",
  "roles.manage",
  "audit.read",
  // Public website content (the existing admin pages)
  "site.content",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const CATALOG: ReadonlySet<string> = new Set(PERMISSIONS);

export function isPermission(value: unknown): value is Permission {
  return typeof value === "string" && CATALOG.has(value);
}

/**
 * Health data goes with the member's file (14b, 06 D132): whoever may open the
 * file reads it, whoever writes the personal data writes it. These two are
 * checked in code but never granted: a role holds the permission they follow.
 * They are not FORMER_UNIT_READABLE, so a unit or a group a member left never
 * sees their health.
 */
export const HEALTH_FOLLOWS = {
  "members.health.read": "members.read",
  "members.health.write": "members.personal.write",
} as const satisfies Record<string, Permission>;

/** What the code may check: a permission of the catalog, or one that follows another. */
export type Checkable = Permission | keyof typeof HEALTH_FOLLOWS;

export function isCheckable(value: unknown): value is Checkable {
  return isPermission(value) || (typeof value === "string" && Object.hasOwn(HEALTH_FOLLOWS, value));
}

/**
 * What a unit or a group may still do with a member who left it: see them, at
 * the levels it saw them before (general and personal data). Never health,
 * never changes. A unit whose departure the troop opened (formerUnitMayView),
 * or a level holding members.former.read for it (its leader, 14b, D133).
 */
export const FORMER_UNIT_READABLE: ReadonlySet<Checkable> = new Set<Checkable>(["members.read", "members.personal.read"]);
