import { isPermission, PROTECTED_PERMISSIONS, type Permission } from "./permissions";

/**
 * What a level's leader may turn on or off for the offices of that level
 * (docs/platform/12-offices.md §4 and §10; D115, question 9). Each office
 * starts with its role's permissions; the stored choices (OfficeOption) are
 * only the differences. The list is closed: health, accounts, roles,
 * appointments and these options themselves are never in it (the database
 * refuses them too), so no stored row can give them.
 */
export type OfficeLevel = "TROOP" | "UNIT" | "GROUP";

export type OfficeOptionDef = {
  permission: Permission;
  label: string;
  /**
   * Work the level's leader hands out, whether or not they do it themselves
   * (the secretariat's and the training leader's). Anything else is given
   * only by someone who holds it there.
   */
  handedOut?: true;
  /** Comes with it: useless, or misleading, without. */
  needs?: Permission;
};

const GENERAL: OfficeOptionDef = { permission: "members.read", label: "البيانات العامة للأعضاء" };
const PERSONAL: OfficeOptionDef = {
  permission: "members.personal.read",
  label: "البيانات الشخصية (تاريخ الميلاد، الهواتف، العائلة)",
  needs: "members.read",
};
const REPORTS: OfficeOptionDef = { permission: "reports.view", label: "التقارير", needs: "members.read" };
const ACTIVITIES: OfficeOptionDef = { permission: "activities.manage", label: "إنشاء الأنشطة وتعديلها وإلغاؤها", handedOut: true };
const ATTENDANCE: OfficeOptionDef = { permission: "attendance.record", label: "تسجيل الحضور", handedOut: true };
// The register of the office's own level (increment 12b1).
const LETTERS: OfficeOptionDef = { permission: "letters.read", label: "الصادر والوارد (اطّلاع)" };
const LETTERS_KEEPING: OfficeOptionDef = {
  permission: "letters.manage",
  label: "تسجيل الصادر والوارد وملفّاتهما",
  handedOut: true,
  needs: "letters.read",
};
// The minutes of the office's own level (increment 12b2). Approving them stays the leader's.
const MEETINGS: OfficeOptionDef = { permission: "meetings.read", label: "محاضر الجلسات (اطّلاع)" };
const MEETINGS_KEEPING: OfficeOptionDef = {
  permission: "meetings.manage",
  label: "كتابة المحاضر ورفع ملفّاتها ومتابعتها",
  handedOut: true,
  needs: "meetings.read",
};

export const OFFICE_OPTIONS: Record<OfficeLevel, readonly OfficeOptionDef[]> = {
  TROOP: [
    GENERAL,
    PERSONAL,
    { permission: "members.restricted.read", label: "البيانات المقيّدة (رقم السجلّ ومحلّه)", needs: "members.read" },
    { permission: "members.former.read", label: "الأعضاء السابقون", needs: "members.read" },
    REPORTS,
    { permission: "reports.export", label: "تنزيل التقارير", needs: "reports.view" },
    { permission: "members.export", label: "تنزيل قوائم الأعضاء بالبيانات التي يطّلع عليها", needs: "members.read" },
    { permission: "applications.read", label: "طلبات الانتساب (اطّلاع فقط)" },
    { permission: "courses.write", label: "الدورات والدراسات ومن شارك فيها", handedOut: true, needs: "members.read" },
    ACTIVITIES,
    ATTENDANCE,
    LETTERS,
    { permission: "letters.oversee", label: "الصادر والوارد في الوحدات والمجموعات (اطّلاع)", needs: "letters.read" },
    LETTERS_KEEPING,
    MEETINGS,
    { permission: "meetings.oversee", label: "محاضر الوحدات والمجموعات (اطّلاع)", needs: "meetings.read" },
    MEETINGS_KEEPING,
    { permission: "site.content", label: "محتوى الموقع العامّ" },
  ],
  UNIT: [
    GENERAL,
    PERSONAL,
    REPORTS,
    ACTIVITIES,
    ATTENDANCE,
    LETTERS,
    LETTERS_KEEPING,
    MEETINGS,
    MEETINGS_KEEPING,
    {
      permission: "placement.manage",
      label: "الانتساب داخل الوحدة: توزيع الأعضاء على المجموعات، وتسجيل ترك الوحدة",
      needs: "members.read",
    },
  ],
  GROUP: [GENERAL, PERSONAL, ACTIVITIES, ATTENDANCE, LETTERS, LETTERS_KEEPING, MEETINGS, MEETINGS_KEEPING],
};

/**
 * The leaders' and the secretaries' own offices keep their role as it is, and
 * a council member reads their council's minutes only (question 10).
 */
const FIXED_POSITIONS: ReadonlySet<string> = new Set([
  "troop_leader",
  "troop_secretary",
  "troop_council_member",
  "unit_leader",
  "unit_secretary",
  "unit_council_member",
  "group_leader",
  "group_secretary",
]);

export type OfficePosition = { key: string; level: OfficeLevel };

/** The options of a position: none for the fixed ones. */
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
 * (an old row, a permission since withdrawn) changes nothing.
 */
export function withOfficeOptions(
  position: OfficePosition,
  rolePermissions: Iterable<string>,
  choices: Iterable<{ permission: string; allowed: boolean }>,
): Set<Permission> {
  const out = new Set([...rolePermissions].filter(isPermission));
  const options = new Set<string>(officeOptionsOf(position).map((o) => o.permission));
  for (const { permission, allowed } of choices) {
    if (!options.has(permission) || !isPermission(permission) || PROTECTED_PERMISSIONS.has(permission)) continue;
    if (allowed) out.add(permission);
    else out.delete(permission);
  }
  return out;
}

/**
 * What someone must hold to give this office, or to take over the account of
 * whoever has it: the role, and what was turned on in the office, except the
 * work its leader hands out. In one's `own` office that counts too, so nobody
 * gives themselves something through it.
 */
export function neededToGive(
  position: OfficePosition,
  rolePermissions: Iterable<string>,
  choices: Iterable<{ permission: string; allowed: boolean }>,
  own = false,
): Set<Permission> {
  const role = [...rolePermissions].filter(isPermission);
  const handedOut = new Set(officeOptionsOf(position).flatMap((o) => (o.handedOut ? [o.permission] : [])));
  return new Set([...role, ...[...withOfficeOptions(position, role, choices)].filter((p) => own || !handedOut.has(p))]);
}
