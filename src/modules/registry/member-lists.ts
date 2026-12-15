import type { Prisma } from "@prisma/client";
import { evaluate, memberTargetOf, roleGrants, type Grants } from "@/modules/access";
import type { Cell } from "@/lib/sheet-files";
import type { Tx } from "./common";
import { enabledSections, liveFields, type ConfigField, type ProfileConfig } from "./config";
import { CLASS_READ, fieldAccess } from "./custom-fields";
import { answerOf, shownFields } from "./field-values";
import { ageOn } from "./join-age";
import {
  ACTIVITY_STATUS_LABELS,
  ANSWER_LABELS,
  GENDER_LABELS,
  MARITAL_STATUS_LABELS,
  MEMBERSHIP_STATUS_LABELS,
  PHONE_SOURCE_LABELS,
  REGISTRY_STATUS_LABELS,
  RESPONSE_STATE_LABELS,
} from "./labels";
import { joinedOn } from "./report-rules";
import { positionTitle, TITLE_STAGE_SELECT, type TitleUnit } from "./structure";

/**
 * The members list with columns the reader chooses (increment 10b; 10 §2 B1,
 * §3; D113). A column is a field of the published profile, by its key, or one
 * of the list's own (unit, stage, status…). A field is offered only if it is
 * enabled, may be exported (core fields always; the troop's own fields when
 * «يُصدَّر» is on), is not a file, and the reader may read its class through
 * its access rules somewhere; health (H) is never offered, in any section.
 * Each cell is checked again on its member: a reader who may not read it
 * there gets «غير متاح», and a download also needs the export permission on
 * that member (P and R: members.export; G: reports.export or members.export).
 */

export type ListClass = "G" | "P" | "R";

export type ListColumn = {
  key: string;
  label: string;
  cls: ListClass;
  kind: "text" | "date" | "number";
  /** The profile field it shows; null for the list's own columns. */
  field: ConfigField | null;
};

export type ListColumnGroup = { key: string; label: string; columns: ListColumn[] };

/** The two columns every list starts with. */
export const FIXED_COLUMNS = [
  { label: "الاسم الكامل", kind: "text" as const },
  { label: "رقم العضو", kind: "text" as const },
];

const OWN: Omit<ListColumn, "cls" | "field">[] = [
  { key: "list.unit", label: "الوحدة", kind: "text" },
  { key: "list.stage", label: "المرحلة", kind: "text" },
  { key: "list.groups", label: "المجموعات", kind: "text" },
  { key: "list.positions", label: "المهامّ", kind: "text" },
  { key: "list.membershipStatus", label: "وضع العضوية", kind: "text" },
  { key: "list.activityStatus", label: "النشاط", kind: "text" },
  { key: "list.registryStatus", label: "حالة الملفّ", kind: "text" },
  { key: "list.joinedOn", label: "تاريخ الانتساب إلى الفوج", kind: "date" },
  { key: "list.age", label: "العمر بالسنوات", kind: "number" },
];

/** The columns when none is chosen: those of the «الأعضاء» screen. */
export const DEFAULT_COLUMNS = ["list.unit", "member.gender", "list.membershipStatus", "list.registryStatus"];

/** The most columns in one list. */
export const MAX_COLUMNS = 60;

/** Core fields' headings in a list, where the form's label is a requirement («جهة اتصال واحدة على الأقل»). */
const CORE_LABELS: Record<string, string> = {
  "education.entries": "التعليم",
  "member.isEmployed": "يعمل حاليًا",
  "employment.currentJob": "العمل الحالي",
  "emergency.contacts": "جهات الاتصال في الطوارئ",
  "scouting.ranks": "الرتبة الأخيرة",
  "leadership.bodies": "الهيئات القيادية الحالية",
};

/** The core fields a list can show (a core field added later is offered once the list knows how to read it). */
const CORE_KEYS = new Set([
  "member.gender",
  "member.dateOfBirth",
  "member.placeOfBirth",
  "member.maritalStatus",
  "member.personalPhone",
  "member.email",
  "family.fatherPhone",
  "family.motherMaidenName",
  "family.motherPhone",
  "member.nationality",
  "member.civilRegistryNumber",
  "member.civilRegistryPlace",
  "education.entries",
  "residence.currentAddress",
  "member.isEmployed",
  "employment.currentJob",
  "emergency.contacts",
  "member.firstScoutingDate",
  "member.associationJoinDate",
  "member.previousTroop",
  "scouting.ranks",
  "scouting.degrees",
  "scouting.courses",
  "leadership.bodies",
  "leadership.studies",
  "leadership.woodBadges",
  "general.languages",
  "general.hobbies",
]);

const CLASS_OF = { GENERAL: "G", PERSONAL: "P", RESTRICTED: "R" } as const;

/** Whether a field may be a column at all, whoever reads it. */
export function listable(field: ConfigField): boolean {
  if (field.key === "member.fullName" || field.dataType === "FILE") return false;
  if (field.sensitivity === "HEALTH" || field.sectionKey === "health") return false;
  return field.source === "CORE" ? CORE_KEYS.has(field.key) : field.isExportable;
}

/** Whether the reader may read the field on some member: its class through its access rules. */
export function readableSomewhere(grants: Grants, field: Pick<ConfigField, "sensitivity" | "accessRules">): boolean {
  const roles = field.accessRules.filter((r) => r.access === "VIEW").map((r) => r.roleId);
  return grants.grants.some((g) => roleGrants(g, CLASS_READ[field.sensitivity]) && (!roles.length || roles.includes(g.roleId)));
}

const kindOf = (field: ConfigField): ListColumn["kind"] =>
  field.dataType === "DATE" ? "date" : field.dataType === "INTEGER" || field.dataType === "DECIMAL" ? "number" : "text";

/** The columns the reader may choose, by section: the list's own, then the profile's sections in order. */
export function listColumns(config: ProfileConfig, grants: Grants): ListColumnGroup[] {
  const groups: ListColumnGroup[] = [{ key: "list", label: "من القائمة", columns: OWN.map((c) => ({ ...c, cls: "G", field: null })) }];
  const live = liveFields(config);
  for (const section of enabledSections(config)) {
    const columns = live
      .filter((f) => f.sectionKey === section.key && listable(f) && readableSomewhere(grants, f))
      .map((f): ListColumn => ({
        key: f.key,
        label: CORE_LABELS[f.key] ?? f.labelAr,
        cls: CLASS_OF[f.sensitivity as keyof typeof CLASS_OF],
        kind: kindOf(f),
        field: f,
      }));
    if (columns.length) groups.push({ key: section.key, label: section.labelAr, columns });
  }
  return groups;
}

/** A cell the reader may not read (or download) for this member. */
export const WITHHELD = "غير متاح";

// ================================================================== values

type CustomRow = {
  memberId: string;
  fieldId: string;
  valueText: string | null;
  valueNumber: Prisma.Decimal | null;
  valueDate: Date | null;
  valueDateTime: Date | null;
  valueAnswer: string | null;
  options: { option: { key: string } }[];
};

/** A custom field's stored value as a cell: option labels, dates as dates, numbers as numbers. */
export function customCell(field: Pick<ConfigField, "dataType" | "options">, row: Omit<CustomRow, "memberId" | "fieldId"> | null): Cell {
  if (!row) return null;
  switch (field.dataType) {
    case "INTEGER":
    case "DECIMAL":
      return row.valueNumber === null ? null : Number(row.valueNumber.toString());
    case "DATE":
      return row.valueDate;
    case "DATETIME":
      // Stored as typed, without a time zone (field-values.ts).
      return row.valueDateTime ? row.valueDateTime.toISOString().slice(0, 16).replace("T", " ") : null;
    case "ANSWER":
      return row.valueAnswer && row.valueAnswer !== "NOT_PROVIDED" ? ANSWER_LABELS[row.valueAnswer as keyof typeof ANSWER_LABELS] : null;
    case "SINGLE_SELECT":
    case "MULTI_SELECT": {
      const keys = row.options.map((o) => o.option.key);
      const labels = field.options.filter((o) => keys.includes(o.key)).map((o) => o.labelAr);
      return labels.length ? labels.join("، ") : null;
    }
    default:
      return row.valueText || null;
  }
}

const joined = (parts: (string | null | undefined)[], sep: string) => {
  const kept = parts.map((p) => p?.trim()).filter((p): p is string => !!p);
  return kept.length ? kept.join(sep) : null;
};

const empty = (cell: Cell) => cell === null || cell === undefined || cell === "";

function group<T extends { memberId: string }>(rows: readonly T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const list = map.get(r.memberId) ?? [];
    list.push(r);
    map.set(r.memberId, list);
  }
  return map;
}

const newestFirst = (a: Date | null, b: Date | null) => (a && b ? b.getTime() - a.getTime() : a ? -1 : b ? 1 : 0);

/**
 * The rows of a list: one per member of `where` (in the reader's scope,
 * already narrowed by the filters), the fixed columns then the chosen ones.
 * Only the chosen data is read; every cell of a profile field is checked on
 * its member. `forExport`: a cell also needs the export permission there.
 */
export async function memberListRows(
  db: Tx,
  input: { where: Prisma.MemberWhereInput; columns: readonly ListColumn[]; config: ProfileConfig; grants: Grants; today: Date; forExport: boolean },
) {
  const { columns, config, grants, today, forExport } = input;
  const has = (key: string) => columns.some((c) => c.key === key);
  const custom = columns.filter((c) => c.field?.source === "CUSTOM");
  const live = liveFields(config);

  const members = await db.member.findMany({
    where: input.where,
    orderBy: [{ fullName: "asc" }, { id: "asc" }],
    select: {
      id: true,
      memberCode: true,
      fullName: true,
      gender: true,
      membershipStatus: true,
      activityStatus: true,
      registryStatus: true,
      createdAt: true,
      // Personal and restricted columns only when chosen (each cell is checked below).
      dateOfBirth: has("member.dateOfBirth") || has("list.age"),
      placeOfBirth: has("member.placeOfBirth"),
      maritalStatus: has("member.maritalStatus") || custom.length > 0,
      personalPhone: has("member.personalPhone"),
      personalPhoneSource: has("member.personalPhone"),
      email: has("member.email"),
      isEmployed: has("member.isEmployed") || custom.length > 0,
      nationalityId: has("member.nationality"),
      nationalityOther: has("member.nationality"),
      civilRegistryNumber: has("member.civilRegistryNumber"),
      civilRegistryPlace: has("member.civilRegistryPlace"),
      firstScoutingDate: has("member.firstScoutingDate"),
      associationJoinDate: has("member.associationJoinDate"),
      previousTroopId: has("member.previousTroop"),
      previousTroopOther: has("member.previousTroop"),
      unitMemberships: { select: { unitId: true, startDate: true, endDate: true, formerUnitMayView: true }, orderBy: [{ startDate: "asc" }] },
      groupMemberships: { where: { endDate: null }, select: { groupId: true } },
    },
  });
  const ids = members.map((m) => m.id);
  const some = ids.length > 0;
  const where = { memberId: { in: ids }, removedAt: null };
  const when = <T>(cond: boolean, load: () => Promise<T[]>) => (cond && some ? load() : Promise.resolve([] as T[]));
  const profileKeys = columns.filter((c) => c.field).map((c) => c.key);

  const [
    units,
    groups,
    assignments,
    family,
    nationalities,
    troops,
    education,
    addresses,
    employments,
    contacts,
    ranks,
    degrees,
    courses,
    studies,
    woodBadges,
    bodies,
    languages,
    hobbies,
    customRows,
    responses,
  ] = await Promise.all([
    db.orgNode.findMany({
      where: { kind: "unit" },
      select: {
        id: true,
        title: true,
        unitProfile: { select: { gender: true } },
        stage: { select: { registryStage: { select: { ...TITLE_STAGE_SELECT, labelAr: true, isActive: true } } } },
      },
    }),
    has("list.groups") ? db.scoutGroup.findMany({ select: { id: true, name: true } }) : Promise.resolve([]),
    when(has("list.positions"), () =>
      db.officialAssignment.findMany({
        where: { memberId: { in: ids }, startDate: { lte: today }, OR: [{ endDate: null }, { endDate: { gt: today } }] },
        select: { memberId: true, startDate: true, position: { select: { titleAr: true, titles: { select: { stageId: true, titleAr: true } } } } },
        orderBy: [{ startDate: "asc" }],
      }),
    ),
    when(["family.fatherPhone", "family.motherMaidenName", "family.motherPhone"].some(has), () =>
      db.memberFamily.findMany({ where: { memberId: { in: ids } }, select: { memberId: true, fatherPhone: true, motherMaidenName: true, motherPhone: true } }),
    ),
    has("member.nationality") ? db.nationality.findMany({ select: { id: true, labelAr: true, isOther: true } }) : Promise.resolve([]),
    has("member.previousTroop") ? db.troop.findMany({ select: { id: true, labelAr: true, isOther: true } }) : Promise.resolve([]),
    when(has("education.entries"), () =>
      db.memberEducation.findMany({
        where,
        select: { memberId: true, institutionName: true, currentLevel: true, specialization: true, isCurrent: true },
        orderBy: [{ isCurrent: "desc" }, { startDate: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      }),
    ),
    when(has("residence.currentAddress"), () =>
      db.memberAddress.findMany({
        where: { ...where, isCurrent: true },
        select: {
          memberId: true,
          governorate: { select: { labelAr: true } },
          district: true,
          neighborhood: true,
          street: true,
          building: true,
          floor: true,
          landline: true,
        },
        orderBy: [{ startDate: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      }),
    ),
    when(has("employment.currentJob"), () =>
      db.memberEmployment.findMany({
        where: { ...where, isCurrent: true },
        select: { memberId: true, employerName: true, jobTitle: { select: { labelAr: true, isOther: true } }, jobTitleOther: true },
        orderBy: [{ startDate: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      }),
    ),
    when(has("emergency.contacts"), () =>
      db.emergencyContact.findMany({
        where,
        select: { memberId: true, fullName: true, relationship: true, phone: true, altPhone: true },
        orderBy: [{ order: "asc" }, { createdAt: "asc" }],
      }),
    ),
    when(has("scouting.ranks"), () =>
      db.rankRecord.findMany({ where, select: { memberId: true, attainedOn: true, createdAt: true, rank: { select: { labelAr: true } } } }),
    ),
    when(has("scouting.degrees"), () =>
      db.degreeRecord.findMany({ where, select: { memberId: true, awardedOn: true, createdAt: true, degreeType: { select: { labelAr: true } } } }),
    ),
    when(has("scouting.courses"), () =>
      db.courseParticipation.findMany({
        where,
        select: { memberId: true, course: { select: { name: true, year: true } } },
        orderBy: [{ course: { year: "desc" } }],
      }),
    ),
    when(has("leadership.studies"), () =>
      db.studyParticipation.findMany({
        where,
        select: { memberId: true, study: { select: { name: true, year: true } } },
        orderBy: [{ study: { year: "desc" } }],
      }),
    ),
    when(has("leadership.woodBadges"), () =>
      db.woodBadgeQualification.findMany({
        where,
        select: { memberId: true, level: { select: { labelAr: true, order: true } } },
        orderBy: [{ level: { order: "asc" } }],
      }),
    ),
    when(has("leadership.bodies"), () =>
      db.leadershipMembership.findMany({
        where: { ...where, isCurrent: true },
        select: { memberId: true, scopeName: true, body: { select: { labelAr: true, order: true } } },
        orderBy: [{ body: { order: "asc" } }],
      }),
    ),
    when(has("general.languages"), () =>
      db.memberLanguage.findMany({
        where,
        select: { memberId: true, customName: true, language: { select: { labelAr: true, order: true } } },
        orderBy: [{ createdAt: "asc" }],
      }),
    ),
    when(has("general.hobbies"), () =>
      db.memberHobby.findMany({
        where,
        select: { memberId: true, customName: true, hobby: { select: { labelAr: true, order: true } } },
        orderBy: [{ createdAt: "asc" }],
      }),
    ),
    // Every custom field's value: a chosen field may depend on another one (its conditions).
    when(custom.length > 0, () =>
      db.customFieldValue.findMany({
        where: { memberId: { in: ids }, fieldId: { in: config.fields.filter((f) => f.source === "CUSTOM").map((f) => f.id) } },
        select: {
          memberId: true,
          fieldId: true,
          valueText: true,
          valueNumber: true,
          valueDate: true,
          valueDateTime: true,
          valueAnswer: true,
          options: { select: { option: { select: { key: true } } } },
        },
      }),
    ),
    when(profileKeys.length > 0, () =>
      db.memberFieldResponse.findMany({ where: { memberId: { in: ids }, fieldKey: { in: profileKeys } }, select: { memberId: true, fieldKey: true, state: true } }),
    ),
  ]);

  const unitById = new Map(units.map((u) => [u.id, u]));
  const stageOf = (unitId: string | null) => {
    const s = unitId ? unitById.get(unitId)?.stage?.registryStage : null;
    return s && s.isActive ? s : null;
  };
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const nationality = new Map(nationalities.map((n) => [n.id, n]));
  const troop = new Map(troops.map((t) => [t.id, t]));
  const familyOf = new Map(family.map((f) => [f.memberId, f]));
  const [byAssignment, byEducation, byAddress, byEmployment, byContact, byRank, byDegree, byCourse, byStudy, byWoodBadge, byBody, byLanguage, byHobby, byCustom] = [
    group(assignments),
    group(education),
    group(addresses),
    group(employments),
    group(contacts),
    group(ranks),
    group(degrees),
    group(courses),
    group(studies),
    group(woodBadges),
    group(bodies),
    group(languages),
    group(hobbies),
    group(customRows),
  ];
  const responseOf = new Map(responses.map((r) => [`${r.memberId} ${r.fieldKey}`, r.state]));

  let withheld = 0;
  const rows: Cell[][] = [];
  for (const m of members) {
    const target = memberTargetOf(m);
    const current = m.unitMemberships.find((p) => p.endDate === null) ?? null;
    const stage = stageOf(current?.unitId ?? null);
    const titles: TitleUnit = { gender: (current && unitById.get(current.unitId)?.unitProfile?.gender) ?? null, stage };
    const exportsG = !forExport || evaluate(grants, "reports.export", target) || evaluate(grants, "members.export", target);
    const exportsPR = !forExport || evaluate(grants, "members.export", target);
    const customValues = new Map((byCustom.get(m.id) ?? []).map((r) => [r.fieldId, r]));
    let shown: Set<string> | null = null;
    if (custom.length) {
      const answers = new Map<string, string[]>();
      for (const f of config.fields) {
        if (f.source !== "CUSTOM") continue;
        const r = customValues.get(f.id);
        answers.set(f.key, answerOf(r ? { ...r, optionKeys: r.options.map((o) => o.option.key) } : null));
      }
      answers.set("member.gender", m.gender ? [m.gender] : []);
      answers.set("member.maritalStatus", m.maritalStatus ? [m.maritalStatus] : []);
      answers.set("member.isEmployed", [m.isEmployed]);
      shown = shownFields(live, answers);
    }

    const own = (key: string): Cell => {
      switch (key) {
        case "list.unit": {
          if (current) return unitById.get(current.unitId)?.title ?? null;
          const last = m.unitMemberships[m.unitMemberships.length - 1];
          return last ? `${unitById.get(last.unitId)?.title ?? "—"} (سابقًا)` : "على مستوى الفوج (بلا وحدة)";
        }
        case "list.stage":
          return stage?.labelAr ?? null;
        case "list.groups":
          return joined(m.groupMemberships.map((g) => groupName.get(g.groupId)), "، ");
        case "list.positions":
          return joined((byAssignment.get(m.id) ?? []).map((a) => positionTitle(a.position, titles)), "، ");
        case "list.membershipStatus":
          return MEMBERSHIP_STATUS_LABELS[m.membershipStatus];
        case "list.activityStatus":
          return m.activityStatus ? ACTIVITY_STATUS_LABELS[m.activityStatus] : null;
        case "list.registryStatus":
          return REGISTRY_STATUS_LABELS[m.registryStatus];
        case "list.joinedOn":
          return joinedOn(m.unitMemberships, m.createdAt);
        case "list.age":
          return m.dateOfBirth ? ageOn(m.dateOfBirth, today) : null;
        default:
          return null;
      }
    };

    const core = (key: string): Cell => {
      switch (key) {
        case "member.gender":
          return m.gender ? GENDER_LABELS[m.gender] : null;
        case "member.dateOfBirth":
          return m.dateOfBirth;
        case "member.placeOfBirth":
          return m.placeOfBirth;
        case "member.maritalStatus":
          return m.maritalStatus ? MARITAL_STATUS_LABELS[m.maritalStatus] : null;
        case "member.personalPhone":
          if (m.personalPhoneSource === "NONE") return PHONE_SOURCE_LABELS.NONE;
          if (!m.personalPhone) return null;
          return m.personalPhoneSource === "FATHER" || m.personalPhoneSource === "MOTHER"
            ? `${m.personalPhone} (${PHONE_SOURCE_LABELS[m.personalPhoneSource]})`
            : m.personalPhone;
        case "member.email":
          return m.email;
        case "family.fatherPhone":
          return familyOf.get(m.id)?.fatherPhone ?? null;
        case "family.motherMaidenName":
          return familyOf.get(m.id)?.motherMaidenName ?? null;
        case "family.motherPhone":
          return familyOf.get(m.id)?.motherPhone ?? null;
        case "member.nationality": {
          const n = m.nationalityId ? nationality.get(m.nationalityId) : null;
          if (!n) return null;
          return n.isOther ? m.nationalityOther || n.labelAr : n.labelAr;
        }
        case "member.civilRegistryNumber":
          return m.civilRegistryNumber;
        case "member.civilRegistryPlace":
          return m.civilRegistryPlace;
        case "member.isEmployed":
          return m.isEmployed === "NOT_PROVIDED" ? null : ANSWER_LABELS[m.isEmployed];
        case "member.firstScoutingDate":
          return m.firstScoutingDate;
        case "member.associationJoinDate":
          return m.associationJoinDate;
        case "member.previousTroop": {
          const t = m.previousTroopId ? troop.get(m.previousTroopId) : null;
          if (!t) return null;
          return t.isOther ? m.previousTroopOther || t.labelAr : t.labelAr;
        }
        case "education.entries": {
          const all = byEducation.get(m.id) ?? [];
          const shownRows = all.some((e) => e.isCurrent) ? all.filter((e) => e.isCurrent) : all.slice(0, 1);
          return joined(shownRows.map((e) => joined([e.institutionName, e.currentLevel, e.specialization], " — ")), "؛ ");
        }
        case "residence.currentAddress": {
          const a = byAddress.get(m.id)?.[0];
          if (!a) return null;
          const place = joined([a.governorate?.labelAr, a.district, a.neighborhood, a.street, a.building && `بناية ${a.building}`, a.floor && `طابق ${a.floor}`], "، ");
          return joined([place, a.landline && `هاتف ${a.landline}`], " — ");
        }
        case "employment.currentJob":
          return joined(
            (byEmployment.get(m.id) ?? []).map((e) =>
              joined([e.jobTitle ? (e.jobTitle.isOther ? e.jobTitleOther || e.jobTitle.labelAr : e.jobTitle.labelAr) : e.jobTitleOther, e.employerName], " — "),
            ),
            "؛ ",
          );
        case "emergency.contacts":
          return joined(
            (byContact.get(m.id) ?? []).map((c) => `${c.fullName} (${c.relationship}): ${c.phone}${c.altPhone ? ` / ${c.altPhone}` : ""}`),
            "؛ ",
          );
        case "scouting.ranks": {
          const latest = [...(byRank.get(m.id) ?? [])].sort((a, b) => newestFirst(a.attainedOn, b.attainedOn) || b.createdAt.getTime() - a.createdAt.getTime())[0];
          return latest ? latest.rank.labelAr : null;
        }
        case "scouting.degrees":
          return joined(
            [...(byDegree.get(m.id) ?? [])]
              .sort((a, b) => newestFirst(a.awardedOn, b.awardedOn) || b.createdAt.getTime() - a.createdAt.getTime())
              .map((d) => d.degreeType.labelAr),
            "، ",
          );
        case "scouting.courses":
          return joined((byCourse.get(m.id) ?? []).map((c) => `${c.course.name} (${c.course.year})`), "، ");
        case "leadership.studies":
          return joined((byStudy.get(m.id) ?? []).map((s) => `${s.study.name} (${s.study.year})`), "، ");
        case "leadership.woodBadges":
          return joined((byWoodBadge.get(m.id) ?? []).map((w) => w.level.labelAr), "، ");
        case "leadership.bodies":
          return joined((byBody.get(m.id) ?? []).map((b) => (b.scopeName ? `${b.body.labelAr} (${b.scopeName})` : b.body.labelAr)), "، ");
        case "general.languages":
          return joined(
            [...(byLanguage.get(m.id) ?? [])].sort((a, b) => (a.language?.order ?? 999) - (b.language?.order ?? 999)).map((l) => l.language?.labelAr ?? l.customName),
            "، ",
          );
        case "general.hobbies":
          return joined(
            [...(byHobby.get(m.id) ?? [])].sort((a, b) => (a.hobby?.order ?? 999) - (b.hobby?.order ?? 999)).map((h) => h.hobby?.labelAr ?? h.customName),
            "، ",
          );
        default:
          return null;
      }
    };

    const cell = (column: ListColumn): Cell => {
      const f = column.field;
      if (!f) return own(column.key);
      if (!fieldAccess(grants, target, f, "VIEW") || !(f.sensitivity === "GENERAL" ? exportsG : exportsPR)) {
        withheld++;
        return WITHHELD;
      }
      if (f.source === "CUSTOM" && shown && !shown.has(f.key)) return null; // hidden by its conditions: not asked of this member
      const value = f.source === "CUSTOM" ? customCell(f, customValues.get(f.id) ?? null) : core(f.key);
      if (!empty(value)) return value;
      const state = responseOf.get(`${m.id} ${f.key}`);
      return state ? RESPONSE_STATE_LABELS[state] : null;
    };

    rows.push([m.fullName, m.memberCode, ...columns.map(cell)]);
  }
  return { rows, memberIds: ids, withheld };
}
