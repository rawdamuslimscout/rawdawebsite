import type { ConditionOperator, DocumentCategory, FieldAccess, FieldDataType, FieldSource, Sensitivity, SchemaVersionStatus } from "@prisma/client";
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
  options: ConfigOption[];
  conditions: ConfigCondition[];
  accessRules: ConfigAccessRule[];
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

/** Loads one version: the published one (always exists), the draft (or null), or a given id. */
export async function loadConfig(db: Tx, which: "published"): Promise<ProfileConfig>;
export async function loadConfig(db: Tx, which: "draft" | { versionId: string }): Promise<ProfileConfig | null>;
export async function loadConfig(db: Tx, which: "published" | "draft" | { versionId: string }): Promise<ProfileConfig | null> {
  const id = typeof which === "object" ? which.versionId : await versionId(db, which);
  if (!id) {
    if (which === "published") fail("NOT_FOUND");
    return null;
  }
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
          field: {
            select: {
              id: true,
              key: true,
              source: true,
              dataType: true,
              sensitivityFloor: true,
              lockedRequired: true,
              documentCategory: true,
              section: { select: { id: true, key: true } },
            },
          },
        },
      },
      options: { select: { labelAr: true, labelEn: true, order: true, isActive: true, option: { select: { id: true, key: true, fieldId: true } } } },
      conditions: { select: { id: true, fieldId: true, dependsOnFieldId: true, operator: true, values: true, dependsOn: { select: { key: true } } } },
      accessRules: { select: { fieldId: true, roleId: true, access: true } },
    },
  });
  if (!version) fail("NOT_FOUND");
  const sections: ConfigSection[] = version.sections
    .map((s) => ({ id: s.section.id, key: s.section.key, isCore: s.section.isCore, labelAr: s.labelAr, labelEn: s.labelEn, descriptionAr: s.descriptionAr, order: s.order, isEnabled: s.isEnabled }))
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
      options: version.options
        .filter((o) => o.option.fieldId === f.field.id)
        .map((o) => ({ id: o.option.id, key: o.option.key, labelAr: o.labelAr, labelEn: o.labelEn, order: o.order, isActive: o.isActive }))
        .sort((a, b) => a.order - b.order || a.key.localeCompare(b.key)),
      conditions: version.conditions
        .filter((c) => c.fieldId === f.field.id)
        .map((c) => ({ id: c.id, dependsOnFieldId: c.dependsOnFieldId, dependsOnKey: c.dependsOn.key, operator: c.operator, values: c.values })),
      accessRules: version.accessRules.filter((r) => r.fieldId === f.field.id).map((r) => ({ roleId: r.roleId, access: r.access })),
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

export const fieldByKey = (config: ProfileConfig, key: string) => config.fields.find((f) => f.key === key) ?? null;
