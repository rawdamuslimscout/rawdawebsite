import type { ConditionOperator, DocumentCategory, FieldAccess, FieldDataType, FieldSource, FormCategoryKind, Sensitivity, SchemaVersionStatus } from "@prisma/client";
import type { Tx } from "./common";
import { fail } from "./errors";

/**
 * The profile's configuration (increment 4d, 03-form-builder.md): sections and
 * fields with their rules, in one version. The PUBLISHED version drives the
 * pages, completion and verification; a DRAFT is what the builder edits.
 */

export type ConfigOption = { id: string; key: string; labelAr: string; labelEn: string | null; order: number; isActive: boolean };
export type ConfigCondition = { id: string; dependsOnFieldId: string; dependsOnKey: string; operator: ConditionOperator; values: string[] };
export type ConfigAccessRule = { roleId: string; access: FieldAccess };
/** A member category a section or field is asked of (13c): a stage's (stageId set), or the leaders'. */
export type ConfigCategory = { kind: FormCategoryKind; stageId: string | null };

export type ConfigField = {
  id: string;
  key: string;
  source: FieldSource;
  dataType: FieldDataType;
  sectionId: string;
  sectionKey: string;
  floor: Sensitivity;
  lockedRequired: boolean;
  /** FILE fields: the category of their documents (increment 5b). */
  documentCategory: DocumentCategory | null;
  /** 13d: the key of the field this one replaces with another type (its values are converted into this one). */
  convertedFromKey: string | null;
  labelAr: string;
  labelEn: string | null;
  helpAr: string;
  order: number;
  isEnabled: boolean;
  isRequired: boolean;
  allowUnknown: boolean;
  allowNotApplicable: boolean;
  displayAs: string | null;
  minNumber: string | null;
  maxNumber: string | null;
  minLength: number | null;
  maxLength: number | null;
  sensitivity: Sensitivity;
  isExportable: boolean;
  /** Custom fields (13b): prefilled when the member has no value nor explicit answer; stored only when the form is saved. */
  defaultValue: string | null;
  options: ConfigOption[];
  conditions: ConfigCondition[];
  accessRules: ConfigAccessRule[];
  /** Custom fields (13c): the member categories it is asked of; none: everyone. */
  categories: ConfigCategory[];
  /** In a member's view (forMember): enabled, but not asked of this member (outside its or its section's categories). */
  outside?: true;
};

export type ConfigSection = {
  id: string;
  key: string;
  isCore: boolean;
  labelAr: string;
  labelEn: string | null;
  descriptionAr: string;
  order: number;
  isEnabled: boolean;
  /** The troop's own sections, employment, leadership and general (13c): the member categories it is asked of; none: everyone. */
  categories: ConfigCategory[];
  /** In a member's view (forMember): enabled, but not asked of this member. */
  outside?: true;
};

export type ProfileConfig = {
  versionId: string;
  number: number;
  status: SchemaVersionStatus;
  sections: ConfigSection[];
  fields: ConfigField[];
};

/** The nine sections of the official form (section 5 split: health apart). */
export const CORE_SECTION_KEYS = ["personal", "education", "residence", "employment", "health", "emergency", "scouting", "leadership", "general"] as const;

export const SENSITIVITY_RANK: Record<Sensitivity, number> = { GENERAL: 0, PERSONAL: 1, RESTRICTED: 2, HEALTH: 3 };

/** The least sensitivity of a field the troop adds to a section (also a database rule). */
export function sectionFloor(sectionKey: string): Sensitivity {
  if (sectionKey === "health") return "HEALTH";
  if (["personal", "education", "residence", "employment", "emergency"].includes(sectionKey)) return "PERSONAL";
  return "GENERAL";
}

/**
 * The official fields a draft may hide (increment 13a, 13 §1.3): those no
 * other part of the system reads. The database holds the same list
 * (rf_core_field_hideable); a test compares them.
 */
export const HIDEABLE_CORE_KEYS: ReadonlySet<string> = new Set([
  "member.placeOfBirth",
  "member.maritalStatus",
  "member.personalPhone",
  "member.email",
  "family.motherMaidenName",
  "member.nationality",
  "member.civilRegistryNumber",
  "member.civilRegistryPlace",
  "member.isEmployed",
  "employment.currentJob",
  "member.firstScoutingDate",
  "member.associationJoinDate",
  "general.languages",
  "general.hobbies",
]);

/** Official fields asked or hidden only together: «هل يعمل حاليًا؟» and the current job its "yes" asks for. */
export const HIDDEN_TOGETHER: readonly (readonly string[])[] = [["member.isEmployed", "employment.currentJob"]];

/** The official fields the configuration doesn't ask (hidden, 13a; outside the member's categories, 13c): their stored values are kept and shown read only. */
export const notAskedCore = (config: ProfileConfig): Set<string> => {
  const live = new Set(liveFields(config).map((f) => f.key));
  return new Set(config.fields.filter((f) => f.source === "CORE" && !live.has(f.key)).map((f) => f.key));
};

/** The official sections that may be limited to member categories (13c, 13 §3): the rest of the system reads the others for every member. The database holds the same list (rf_section_limitable); a test compares them. */
export const LIMITABLE_CORE_SECTIONS: ReadonlySet<string> = new Set(["employment", "leadership", "general"]);

/**
 * A member's categories (13c): the stage of their current unit (none without
 * one), and whether they lead (a leadership position of the troop or of a unit
 * held today, not the senior patrol leader's). Read by member-config.ts.
 */
export type MemberCategory = { stageId: string | null; leader: boolean };

/** Whether categories ask something of a member: none asks everyone; several combine with "or". */
export const inCategories = (categories: readonly ConfigCategory[], who: MemberCategory) =>
  !categories.length || categories.some((c) => (c.kind === "LEADERS" ? who.leader : c.stageId !== null && c.stageId === who.stageId));

/** Whether a configuration limits anything to categories. */
export const hasCategories = (config: ProfileConfig) => config.sections.some((s) => s.categories.length) || config.fields.some((f) => f.categories.length);

/**
 * The configuration as one member is asked it (13c): a section or field
 * outside the member's categories counts as disabled (marked `outside`), so
 * every rule of a disabled one applies to it for this member alone: not in the
 * forms, its required fields not counted, nothing to review, its stored
 * values kept and shown read only. A field of an outside section is outside too.
 */
export function forMember(config: ProfileConfig, who: MemberCategory): ProfileConfig {
  if (!hasCategories(config)) return config;
  const sections = config.sections.map((s) => (s.isEnabled && !inCategories(s.categories, who) ? { ...s, isEnabled: false, outside: true as const } : s));
  const off = new Set(sections.filter((s) => s.outside).map((s) => s.id));
  const fields = config.fields.map((f) => (f.isEnabled && (off.has(f.sectionId) || !inCategories(f.categories, who)) ? { ...f, isEnabled: false, outside: true as const } : f));
  return { ...config, sections, fields };
}

/** The official field each input of the dedicated forms belongs to, for the fields that may be hidden. */
const INPUT_FIELDS: Record<string, string> = {
  placeOfBirth: "member.placeOfBirth",
  maritalStatus: "member.maritalStatus",
  personalPhone: "member.personalPhone",
  personalPhoneSource: "member.personalPhone",
  email: "member.email",
  isEmployed: "member.isEmployed",
  motherMaidenName: "family.motherMaidenName",
  nationalityId: "member.nationality",
  nationalityOther: "member.nationality",
  civilRegistryNumber: "member.civilRegistryNumber",
  civilRegistryPlace: "member.civilRegistryPlace",
  firstScoutingDate: "member.firstScoutingDate",
  associationJoinDate: "member.associationJoinDate",
};

/**
 * A form's inputs without those of official fields no longer asked (13a):
 * sent anyway, they are ignored and the stored values kept, as for a field
 * a condition hides (D65).
 */
export function withoutNotAsked<T extends object>(data: T, notAsked: ReadonlySet<string>): T {
  const out = { ...data } as Record<string, unknown>;
  for (const k of Object.keys(out)) if (INPUT_FIELDS[k] && notAsked.has(INPUT_FIELDS[k])) delete out[k];
  return out as T;
}

/** Core fields that custom fields may depend on: their values are the enum values. */
export const CORE_CONDITION_SOURCES: Record<string, string[]> = {
  "member.gender": ["MALE", "FEMALE"],
  "member.maritalStatus": ["SINGLE", "MARRIED", "DIVORCED", "WIDOWED"],
  "member.isEmployed": ["YES", "NO", "UNKNOWN", "NOT_PROVIDED"],
};

async function versionId(db: Tx, which: "published" | "draft"): Promise<string | null> {
  const v = await db.profileSchemaVersion.findFirst({ where: { status: which === "published" ? "PUBLISHED" : "DRAFT" }, select: { id: true } });
  return v?.id ?? null;
}

/**
 * The published versions already read, by id. A published version never
 * changes (the database refuses: rf_config_version_guard, rf_config_row_guard,
 * and the fields' and sections' identities are immutable), so which version is
 * published is asked every time, and its content only once per server
 * instance. Frozen, so no caller can change what the next one reads.
 */
const publishedById = new Map<string, ProfileConfig>();
const KEEP_PUBLISHED = 4;

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

/** Loads one version: the published one (always exists), the draft (or null), or a given id. */
export async function loadConfig(db: Tx, which: "published"): Promise<ProfileConfig>;
export async function loadConfig(db: Tx, which: "draft" | { versionId: string }): Promise<ProfileConfig | null>;
export async function loadConfig(db: Tx, which: "published" | "draft" | { versionId: string }): Promise<ProfileConfig | null> {
  const id = typeof which === "object" ? which.versionId : await versionId(db, which);
  if (!id) {
    if (which === "published") fail("NOT_FOUND");
    return null;
  }
  if (which !== "published") return readConfig(db, id);
  const kept = publishedById.get(id);
  if (kept) return kept;
  const config = deepFreeze(await readConfig(db, id));
  if (config.status !== "PUBLISHED") return config; // published and superseded meanwhile: not kept
  if (publishedById.size >= KEEP_PUBLISHED) publishedById.clear();
  publishedById.set(id, config);
  return config;
}

async function readConfig(db: Tx, id: string): Promise<ProfileConfig> {
  const version = await db.profileSchemaVersion.findUnique({
    where: { id },
    select: {
      id: true,
      number: true,
      status: true,
      sections: { select: { labelAr: true, labelEn: true, descriptionAr: true, order: true, isEnabled: true, section: { select: { id: true, key: true, isCore: true } } } },
      fields: {
        select: {
          labelAr: true,
          labelEn: true,
          helpAr: true,
          order: true,
          isEnabled: true,
          isRequired: true,
          allowUnknown: true,
          allowNotApplicable: true,
          displayAs: true,
          minNumber: true,
          maxNumber: true,
          minLength: true,
          maxLength: true,
          sensitivity: true,
          isExportable: true,
          defaultValue: true,
          field: {
            select: {
              id: true,
              key: true,
              source: true,
              dataType: true,
              sensitivityFloor: true,
              lockedRequired: true,
              documentCategory: true,
              convertedFrom: { select: { key: true } },
              section: { select: { id: true, key: true } },
            },
          },
        },
      },
      options: { select: { labelAr: true, labelEn: true, order: true, isActive: true, option: { select: { id: true, key: true, fieldId: true } } } },
      conditions: { select: { id: true, fieldId: true, dependsOnFieldId: true, operator: true, values: true, dependsOn: { select: { key: true } } } },
      accessRules: { select: { fieldId: true, roleId: true, access: true } },
      categories: { select: { sectionId: true, fieldId: true, kind: true, stageId: true } },
    },
  });
  if (!version) fail("NOT_FOUND");
  const categories = version.categories;
  // Leaders first, then the stages, each once: a stable order to show and compare.
  const categoriesOf = (where: (c: (typeof categories)[number]) => boolean): ConfigCategory[] =>
    categories
      .filter(where)
      .map((c) => ({ kind: c.kind, stageId: c.stageId }))
      .sort((a, b) => (a.kind === b.kind ? (a.stageId ?? "").localeCompare(b.stageId ?? "") : a.kind === "LEADERS" ? -1 : 1));
  const sections: ConfigSection[] = version.sections
    .map((s) => ({
      id: s.section.id,
      key: s.section.key,
      isCore: s.section.isCore,
      labelAr: s.labelAr,
      labelEn: s.labelEn,
      descriptionAr: s.descriptionAr,
      order: s.order,
      isEnabled: s.isEnabled,
      categories: categoriesOf((c) => c.sectionId === s.section.id),
    }))
    .sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
  const fields: ConfigField[] = version.fields
    .map((f) => ({
      id: f.field.id,
      key: f.field.key,
      source: f.field.source,
      dataType: f.field.dataType,
      sectionId: f.field.section.id,
      sectionKey: f.field.section.key,
      floor: f.field.sensitivityFloor,
      lockedRequired: f.field.lockedRequired,
      documentCategory: f.field.documentCategory,
      convertedFromKey: f.field.convertedFrom?.key ?? null,
      labelAr: f.labelAr,
      labelEn: f.labelEn,
      helpAr: f.helpAr,
      order: f.order,
      isEnabled: f.isEnabled,
      isRequired: f.isRequired,
      allowUnknown: f.allowUnknown,
      allowNotApplicable: f.allowNotApplicable,
      displayAs: f.displayAs,
      minNumber: f.minNumber?.toString() ?? null,
      maxNumber: f.maxNumber?.toString() ?? null,
      minLength: f.minLength,
      maxLength: f.maxLength,
      sensitivity: f.sensitivity,
      isExportable: f.isExportable,
      defaultValue: f.defaultValue,
      options: version.options
        .filter((o) => o.option.fieldId === f.field.id)
        .map((o) => ({ id: o.option.id, key: o.option.key, labelAr: o.labelAr, labelEn: o.labelEn, order: o.order, isActive: o.isActive }))
        .sort((a, b) => a.order - b.order || a.key.localeCompare(b.key)),
      conditions: version.conditions
        .filter((c) => c.fieldId === f.field.id)
        .map((c) => ({ id: c.id, dependsOnFieldId: c.dependsOnFieldId, dependsOnKey: c.dependsOn.key, operator: c.operator, values: c.values })),
      accessRules: version.accessRules.filter((r) => r.fieldId === f.field.id).map((r) => ({ roleId: r.roleId, access: r.access })),
      categories: categoriesOf((c) => c.fieldId === f.field.id),
    }))
    .sort((a, b) => {
      const sa = sections.findIndex((s) => s.id === a.sectionId);
      const sb = sections.findIndex((s) => s.id === b.sectionId);
      return sa - sb || a.order - b.order || a.key.localeCompare(b.key);
    });
  return { versionId: version.id, number: version.number, status: version.status, sections, fields };
}

/** Enabled sections of a configuration, in order. */
export const enabledSections = (config: ProfileConfig) => config.sections.filter((s) => s.isEnabled);

/** Fields shown in forms: enabled, in an enabled section. */
export const liveFields = (config: ProfileConfig) => {
  const on = new Set(enabledSections(config).map((s) => s.id));
  return config.fields.filter((f) => f.isEnabled && on.has(f.sectionId));
};

/**
 * Every field, each enabled only when the form asks it (enabled, in an
 * enabled section): the list the conditions are evaluated on, so that a source
 * not asked (disabled, hidden, outside the member's categories) counts as
 * unanswered for the fields depending on it, as a field a condition hides does.
 */
export const askedFields = (config: ProfileConfig): ConfigField[] => {
  const live = new Set(liveFields(config).map((f) => f.key));
  return config.fields.map((f) => (live.has(f.key) || !f.isEnabled ? f : { ...f, isEnabled: false }));
};

/**
 * The sections a file's verification covers (13a): enabled, and asking at
 * least one field. A section whose fields are all hidden or disabled has
 * nothing to review; the database applies the same rule before a file
 * becomes VERIFIED (rf_member_verified_guard), and memberSectionKeys too.
 * Given a member's view (forMember), the sections reviewed for that member.
 */
export const reviewedSections = (config: ProfileConfig) => {
  const asked = new Set(liveFields(config).map((f) => f.sectionId));
  return enabledSections(config).filter((s) => asked.has(s.id));
};

export const fieldByKey = (config: ProfileConfig, key: string) => config.fields.find((f) => f.key === key) ?? null;
