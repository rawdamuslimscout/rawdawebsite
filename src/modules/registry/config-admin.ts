import { z } from "zod";
import type { FieldDataType, Prisma, Sensitivity } from "@prisma/client";
import { holdsAt, ORGANIZATION, type Grants, type Permission } from "@/modules/access";
import { actorGrants, type Actor } from "./access";
import { auditTx, idSchema, inTransaction, parseInput, read, textSchema, type Tx } from "./common";
import { loadCompletion } from "./completion";
import {
  askedFields,
  CORE_CONDITION_SOURCES,
  enabledSections,
  forMember,
  hasCategories,
  HIDDEN_TOGETHER,
  HIDEABLE_CORE_KEYS,
  LIMITABLE_CORE_SECTIONS,
  liveFields,
  loadConfig,
  reviewedSections,
  sectionFloor,
  SENSITIVITY_RANK,
  type ProfileConfig,
} from "./config";
import { configChanges } from "./config-changes";
import { conditionProblems, validateConfig, type ConfigProblem } from "./config-rules";
import { loadAnswers } from "./custom-fields";
import { CATEGORY_FLOOR, FILE_FIELD_CATEGORIES, IDENTITY_FIELD_KEY } from "./document-rules";
import { fail } from "./errors";
import { FieldValueError, parseDefault, shownFields } from "./field-values";
import { memberCategories } from "./member-config";
import { loadSectionViews, refreshRecordStatus } from "./sections";

/**
 * The form builder (increment 4d, 03-form-builder.md). Changes go to a DRAFT
 * copy of the published configuration (one at a time); the draft is
 * previewed, validated and its impact on members computed; publishing makes it
 * the configuration in force. Editing needs profile-config.edit, publishing
 * profile-config.publish, both for the whole troop; the sensitivity and access
 * rules of restricted or health fields also need roles.manage (03 §7).
 * Core fields change their name, help, order and rule (required, explicit
 * answers), and those nothing else reads may be hidden (increment 13a, 13
 * §1); the official sections their name, description and order. The
 * database keeps every protection of §1 whatever the application does.
 * A file field (increment 5b) has a document category, fixed at creation:
 * its documents are uploaded on the documents page.
 */

const CUSTOM_TYPES = ["TEXT", "LONG_TEXT", "INTEGER", "DECIMAL", "DATE", "DATETIME", "PHONE", "EMAIL", "URL", "ANSWER", "SINGLE_SELECT", "MULTI_SELECT", "FILE"] as const;
const SENSITIVITIES = ["GENERAL", "PERSONAL", "RESTRICTED", "HEALTH"] as const;
export const keyName = z.string().trim().regex(/^[a-z][a-z0-9_]{1,40}$/);
export const label = z.string().trim().min(1).max(150);
const optionalLabel = z.string().trim().max(150).nullable().optional();

export async function configActor(tx: Tx, actor: Actor, permission: Permission): Promise<Grants> {
  const grants = await actorGrants(tx, actor);
  if (!holdsAt(grants, permission, ORGANIZATION)) fail("FORBIDDEN");
  return grants;
}

async function draftId(tx: Tx): Promise<string> {
  const draft = await tx.profileSchemaVersion.findFirst({ where: { status: "DRAFT" }, select: { id: true } });
  if (!draft) fail("NO_DRAFT");
  return draft.id;
}

/** Editing the draft: the permission, and the draft's id. */
export async function editing(tx: Tx, actor: Actor) {
  const grants = await configActor(tx, actor, "profile-config.edit");
  return { grants, draft: await draftId(tx) };
}

const sensitive = (s: Sensitivity) => s === "RESTRICTED" || s === "HEALTH";
export function requireSensitiveRight(grants: Grants, ...levels: Sensitivity[]) {
  if (levels.some(sensitive) && !holdsAt(grants, "roles.manage", ORGANIZATION)) fail("SENSITIVE_CONFIG_NEEDS_ROLES_MANAGE");
}

export const auditConfig = (tx: Tx, actor: Actor, action: string, id: string, meta: Record<string, string | number | boolean | null | undefined> = {}) =>
  auditTx(tx, actor, action, { resource: "profile_config", id }, meta);

/**
 * How a core field added to the official form after version 1 first appears
 * in a draft (the form administrator may then change its rule before
 * publishing). Increment 5b: the identity PDF, required as the form asks
 * (02 §4, section 1).
 */
const NEW_CORE_FIELDS: Record<string, { labelAr: string; helpAr: string; isRequired: boolean }> = {
  [IDENTITY_FIELD_KEY]: {
    labelAr: "ملف الهوية وإخراج القيد الفردي والإقامة",
    helpAr: "ملف واحد يجمع الهوية وإخراج القيد الفردي والإقامة، كما تطلب الاستمارة الرسمية. يُرفع من صفحة الوثائق.",
    isRequired: true,
  },
};

/** Core fields of the field list that a version doesn't have (added to the form after that version was made). */
async function missingCoreFields(db: Tx, schemaVersionId: string) {
  return db.fieldDefinition.findMany({
    where: { source: "CORE", versions: { none: { schemaVersionId } } },
    select: { id: true, key: true, sectionId: true, sensitivityFloor: true },
    orderBy: { key: "asc" },
  });
}

/** Adds the missing core fields to a draft, at the end of their section. Returns their keys. */
async function addCoreFields(tx: Tx, draft: string): Promise<string[]> {
  const missing = await missingCoreFields(tx, draft);
  for (const f of missing) {
    const preset = NEW_CORE_FIELDS[f.key] ?? { labelAr: f.key, helpAr: "", isRequired: false };
    const last = await tx.fieldVersion.aggregate({ where: { schemaVersionId: draft, field: { sectionId: f.sectionId } }, _max: { order: true } });
    await tx.fieldVersion.create({
      data: {
        schemaVersionId: draft,
        fieldId: f.id,
        labelAr: preset.labelAr,
        helpAr: preset.helpAr,
        isRequired: preset.isRequired,
        sensitivity: f.sensitivityFloor,
        order: (last._max.order ?? 0) + 10,
      },
    });
  }
  return missing.map((f) => f.key);
}

// ===================================================================== draft

/** Starts a draft: a copy of the published configuration, numbered next. */
export async function startDraft(actor: Actor) {
  return inTransaction(async (tx) => {
    await configActor(tx, actor, "profile-config.edit");
    if (await tx.profileSchemaVersion.findFirst({ where: { status: "DRAFT" }, select: { id: true } })) fail("DRAFT_EXISTS");
    const published = await tx.profileSchemaVersion.findFirstOrThrow({ where: { status: "PUBLISHED" }, select: { id: true } });
    const last = await tx.profileSchemaVersion.aggregate({ _max: { number: true } });
    const draft = await tx.profileSchemaVersion.create({ data: { number: (last._max.number ?? 0) + 1, createdById: actor.userId } });
    const from = { schemaVersionId: published.id };
    const strip = <T extends { id: string; schemaVersionId: string }>(rows: T[]) => rows.map(({ id: _id, ...rest }) => ({ ...rest, schemaVersionId: draft.id }));
    await tx.sectionVersion.createMany({ data: strip(await tx.sectionVersion.findMany({ where: from })) });
    await tx.fieldVersion.createMany({ data: strip(await tx.fieldVersion.findMany({ where: from })) });
    await tx.optionVersion.createMany({ data: strip(await tx.optionVersion.findMany({ where: from })) });
    await tx.fieldCondition.createMany({ data: strip(await tx.fieldCondition.findMany({ where: from })) });
    await tx.fieldAccessRule.createMany({ data: strip(await tx.fieldAccessRule.findMany({ where: from })) });
    await tx.formCategory.createMany({ data: strip(await tx.formCategory.findMany({ where: from })) });
    const added = await addCoreFields(tx, draft.id);
    await auditConfig(tx, actor, "config.draft.start", draft.id, { number: draft.number, coreFieldsAdded: added.join(",") || undefined });
    return { id: draft.id, number: draft.number };
  });
}

/** Adds to a draft made before them the core fields added to the form since (they can't be published without). */
export async function addMissingCoreFields(actor: Actor) {
  return inTransaction(async (tx) => {
    const { draft } = await editing(tx, actor);
    const added = await addCoreFields(tx, draft);
    if (added.length) await auditConfig(tx, actor, "config.draft.core_fields", draft, { fields: added.join(",") });
    return { added };
  });
}

/** Discards the draft (nothing of it was in force). Sections and fields it created stay, unused: keys are never reused. */
export async function discardDraft(actor: Actor) {
  return inTransaction(async (tx) => {
    const { draft } = await editing(tx, actor);
    const row = await tx.profileSchemaVersion.delete({ where: { id: draft }, select: { number: true } });
    await auditConfig(tx, actor, "config.draft.discard", draft, { number: row.number });
  });
}

const notesInput = z.object({ notes: textSchema(500).default("") });

export async function setDraftNotes(actor: Actor, input: z.input<typeof notesInput>) {
  const { notes } = parseInput(notesInput, input);
  return inTransaction(async (tx) => {
    const { draft } = await editing(tx, actor);
    await tx.profileSchemaVersion.update({ where: { id: draft }, data: { notes } });
  });
}

// =================================================================== sections

const createSectionInput = z.object({ labelAr: label, labelEn: optionalLabel, descriptionAr: textSchema(500).default("") });

/** A section of the troop's own (its key is generated: custom_1, custom_2…). */
export async function createSection(actor: Actor, input: z.input<typeof createSectionInput>) {
  const data = parseInput(createSectionInput, input);
  return inTransaction(async (tx) => {
    const { draft } = await editing(tx, actor);
    const count = await tx.profileSection.count({ where: { isCore: false } });
    let n = count + 1;
    while (await tx.profileSection.findUnique({ where: { key: `custom_${n}` }, select: { id: true } })) n++;
    const section = await tx.profileSection.create({ data: { key: `custom_${n}`, createdById: actor.userId } });
    const last = await tx.sectionVersion.aggregate({ where: { schemaVersionId: draft }, _max: { order: true } });
    await tx.sectionVersion.create({
      data: { schemaVersionId: draft, sectionId: section.id, labelAr: data.labelAr, labelEn: data.labelEn || null, descriptionAr: data.descriptionAr, order: (last._max.order ?? 0) + 10 },
    });
    await auditConfig(tx, actor, "config.section.create", draft, { section: section.key });
    return { id: section.id, key: section.key };
  });
}

const updateSectionInput = z.object({
  sectionId: idSchema,
  labelAr: label.optional(),
  labelEn: optionalLabel,
  descriptionAr: textSchema(500).optional(),
  order: z.coerce.number().int().min(0).max(100_000).optional(),
  isEnabled: z.boolean().optional(),
});

/**
 * A section in the draft. An official one (13a) changes its name,
 * description and order among its page's sections; it is never disabled
 * (the database too).
 */
export async function updateSection(actor: Actor, input: z.input<typeof updateSectionInput>) {
  const { sectionId, ...data } = parseInput(updateSectionInput, input);
  return inTransaction(async (tx) => {
    const { draft } = await editing(tx, actor);
    const section = await tx.profileSection.findUnique({ where: { id: sectionId } });
    if (!section) fail("NOT_FOUND");
    if (section.isCore && data.isEnabled === false) fail("CORE_SECTION_FIXED");
    await tx.sectionVersion.update({
      where: { schemaVersionId_sectionId: { schemaVersionId: draft, sectionId } },
      data: { ...data, ...(data.labelEn !== undefined ? { labelEn: data.labelEn || null } : {}) },
    });
    await auditConfig(tx, actor, "config.section.update", draft, { section: section.key, fields: Object.keys(data).join(",") });
  });
}

// ===================================================================== fields

const fieldProps = {
  labelAr: label.optional(),
  labelEn: optionalLabel,
  helpAr: textSchema(500).optional(),
  order: z.coerce.number().int().min(0).max(100_000).optional(),
  isEnabled: z.boolean().optional(),
  isRequired: z.boolean().optional(),
  allowUnknown: z.boolean().optional(),
  allowNotApplicable: z.boolean().optional(),
  displayAs: z.enum(["select", "radio", "checkboxes"]).nullable().optional(),
  minNumber: z.string().trim().regex(/^-?\d{1,12}(\.\d{1,6})?$/).nullable().optional(),
  maxNumber: z.string().trim().regex(/^-?\d{1,12}(\.\d{1,6})?$/).nullable().optional(),
  minLength: z.coerce.number().int().min(0).max(2000).nullable().optional(),
  maxLength: z.coerce.number().int().min(1).max(2000).nullable().optional(),
  sensitivity: z.enum(SENSITIVITIES).optional(),
  isExportable: z.boolean().optional(),
};
const createFieldInput = z.object({
  sectionId: idSchema,
  keyName: keyName.optional(),
  dataType: z.enum(CUSTOM_TYPES),
  /** FILE fields: the category of their documents (never the identity bundle: that is a core field). */
  documentCategory: z.enum(FILE_FIELD_CATEGORIES).optional(),
  ...fieldProps,
  labelAr: label,
});
const updateFieldInput = z.object({
  fieldId: idSchema,
  ...fieldProps,
  /** 13b: a custom field's default ("" or [] removes it); checked against the field as the draft has it. */
  defaultValue: z.union([z.string().max(2000), z.array(z.string().max(80)).max(50)]).nullable().optional(),
});
/** What a core field may change (13a: its name and order too, and hidden when nothing else reads it). */
const CORE_EDITABLE = new Set(["fieldId", "labelAr", "labelEn", "order", "isEnabled", "isRequired", "allowUnknown", "allowNotApplicable", "helpAr"]);

/**
 * A custom field in a section, with a stable key (custom.<name>, generated
 * when not given). A file field: its documents' category, at least as
 * sensitive as the category (documents are never general; medical ones only
 * in the health section), and no explicit answers.
 */
export async function createField(actor: Actor, input: z.input<typeof createFieldInput>) {
  const { sectionId, keyName: name, dataType, documentCategory, ...props } = parseInput(createFieldInput, input);
  if (dataType === "FILE") {
    if (!documentCategory) fail("FILE_FIELD_CATEGORY_REQUIRED", { fields: ["documentCategory"] });
    if (props.allowUnknown || props.allowNotApplicable) fail("FILE_FIELD_NO_EXPLICIT_ANSWER");
  } else if (documentCategory) {
    fail("INVALID_INPUT", { fields: ["documentCategory"] });
  }
  return inTransaction(async (tx) => {
    const { grants, draft } = await editing(tx, actor);
    const section = await tx.profileSection.findUnique({ where: { id: sectionId } });
    if (!section || !(await tx.sectionVersion.findUnique({ where: { schemaVersionId_sectionId: { schemaVersionId: draft, sectionId } } }))) fail("NOT_FOUND");
    if (documentCategory === "MEDICAL" && section.key !== "health") fail("FILE_FIELD_CATEGORY_NOT_ALLOWED");
    const byCategory = documentCategory ? CATEGORY_FLOOR[documentCategory] : "GENERAL";
    const floor = SENSITIVITY_RANK[byCategory] > SENSITIVITY_RANK[sectionFloor(section.key)] ? byCategory : sectionFloor(section.key);
    const sensitivity = props.sensitivity ?? floor;
    if (SENSITIVITY_RANK[sensitivity] < SENSITIVITY_RANK[floor]) fail("SENSITIVITY_BELOW_FLOOR");
    if (floor === "HEALTH" && sensitivity !== "HEALTH") fail("HEALTH_PINNED");
    requireSensitiveRight(grants, sensitivity);
    let key = name ? `custom.${name}` : "";
    if (!key) {
      let n = (await tx.fieldDefinition.count({ where: { source: "CUSTOM" } })) + 1;
      while (await tx.fieldDefinition.findUnique({ where: { key: `custom.f${n}` }, select: { id: true } })) n++;
      key = `custom.f${n}`;
    }
    if (await tx.fieldDefinition.findUnique({ where: { key }, select: { id: true } })) fail("FIELD_KEY_TAKEN");
    const field = await tx.fieldDefinition.create({
      data: { key, source: "CUSTOM", dataType: dataType as FieldDataType, sectionId, sensitivityFloor: floor, documentCategory: documentCategory ?? null, createdById: actor.userId },
    });
    const last = await tx.fieldVersion.aggregate({ where: { schemaVersionId: draft, field: { sectionId } }, _max: { order: true } });
    await tx.fieldVersion.create({
      data: {
        ...(versionData(props) as Omit<Prisma.FieldVersionUncheckedCreateInput, "schemaVersionId" | "fieldId" | "labelAr" | "sensitivity">),
        schemaVersionId: draft,
        fieldId: field.id,
        labelAr: props.labelAr,
        sensitivity,
        order: props.order ?? (last._max.order ?? 0) + 10,
        ...(dataType === "SINGLE_SELECT" || dataType === "MULTI_SELECT" ? { displayAs: props.displayAs ?? (dataType === "SINGLE_SELECT" ? "select" : "checkboxes") } : {}),
      },
    });
    await auditConfig(tx, actor, "config.field.create", draft, { field: key, type: dataType, category: documentCategory });
    return { id: field.id, key };
  });
}

function versionData(props: Partial<z.output<typeof updateFieldInput>>): Prisma.FieldVersionUncheckedUpdateInput {
  const out: Prisma.FieldVersionUncheckedUpdateInput = {};
  for (const k of Object.keys(props) as (keyof typeof props)[]) {
    if (k === "fieldId" || props[k] === undefined) continue;
    (out as Record<string, unknown>)[k] = k === "labelEn" ? props[k] || null : props[k];
  }
  return out;
}

/**
 * Changes a field in the draft. Core fields: their name, help and order,
 * whether they are required (never for a field the domain requires) and the
 * explicit answers they accept; hidden only when nothing else reads them
 * (13 §1.3), «هل يعمل حاليًا؟» and the current job together. Custom fields:
 * everything but their key, type, section and sensitivity floor, and (13b)
 * a default value, not for a file.
 */
export async function updateField(actor: Actor, input: z.input<typeof updateFieldInput>) {
  const { defaultValue, ...data } = parseInput(updateFieldInput, input);
  return inTransaction(async (tx) => {
    const { grants, draft } = await editing(tx, actor);
    const field = await tx.fieldDefinition.findUnique({ where: { id: data.fieldId } });
    if (!field) fail("NOT_FOUND");
    const current = await tx.fieldVersion.findUnique({ where: { schemaVersionId_fieldId: { schemaVersionId: draft, fieldId: field.id } } });
    if (!current) fail("NOT_FOUND");
    const given = [...Object.entries(data).filter(([, v]) => v !== undefined).map(([k]) => k), ...(defaultValue !== undefined ? ["defaultValue"] : [])];
    if (field.source === "CORE" && given.some((k) => !CORE_EDITABLE.has(k))) fail("CORE_FIELD_FIXED");
    if (defaultValue !== undefined && field.dataType === "FILE") fail("FIELD_DEFAULT_NOT_ALLOWED");
    if (field.lockedRequired && (data.isRequired === false || data.isEnabled === false)) fail("FIELD_LOCKED_REQUIRED");
    if (field.source === "CORE" && data.isEnabled === false && !HIDEABLE_CORE_KEYS.has(field.key)) fail("CORE_FIELD_NOT_HIDEABLE");
    if (field.dataType === "FILE" && (data.allowUnknown || data.allowNotApplicable)) fail("FILE_FIELD_NO_EXPLICIT_ANSWER");
    if (data.sensitivity && data.sensitivity !== current.sensitivity) {
      if (SENSITIVITY_RANK[data.sensitivity] < SENSITIVITY_RANK[field.sensitivityFloor]) fail("SENSITIVITY_BELOW_FLOOR");
      if (field.sensitivityFloor === "HEALTH") fail("HEALTH_PINNED");
      requireSensitiveRight(grants, data.sensitivity, current.sensitivity);
    }
    await tx.fieldVersion.update({ where: { id: current.id }, data: versionData(data) });
    if (defaultValue !== undefined) {
      // Checked with the field's rules as this change leaves them (its limits, its active options).
      const drafted = (await loadConfig(tx, "draft"))!.fields.find((f) => f.id === field.id)!;
      let stored: string | null = null;
      try {
        stored = parseDefault(drafted, defaultValue);
      } catch (err) {
        if (err instanceof FieldValueError) fail("FIELD_DEFAULT_INVALID", { fields: ["defaultValue"] });
        throw err;
      }
      await tx.fieldVersion.update({ where: { id: current.id }, data: { defaultValue: stored } });
    }
    // Asked or hidden together: the other one follows.
    const partners = data.isEnabled === undefined ? [] : (HIDDEN_TOGETHER.find((keys) => keys.includes(field.key)) ?? []).filter((k) => k !== field.key);
    for (const key of partners) {
      await tx.fieldVersion.updateMany({ where: { schemaVersionId: draft, field: { key } }, data: { isEnabled: data.isEnabled } });
    }
    await auditConfig(tx, actor, "config.field.update", draft, {
      field: field.key,
      fields: given.filter((k) => k !== "fieldId").join(","),
      ...(partners.length ? { with: partners.join(",") } : {}),
    });
  });
}

// ==================================================================== options

const addOptionInput = z.object({ fieldId: idSchema, keyName: z.string().trim().regex(/^[a-z0-9][a-z0-9_]{0,40}$/).optional(), labelAr: label, labelEn: optionalLabel });
const updateOptionInput = z.object({
  optionId: idSchema,
  labelAr: label.optional(),
  labelEn: optionalLabel,
  order: z.coerce.number().int().min(0).max(100_000).optional(),
  isActive: z.boolean().optional(),
});

/** An option of a custom select field. Options are deactivated, never deleted: a stored answer keeps its option. */
export async function addOption(actor: Actor, input: z.input<typeof addOptionInput>) {
  const data = parseInput(addOptionInput, input);
  return inTransaction(async (tx) => {
    const { draft } = await editing(tx, actor);
    const field = await tx.fieldDefinition.findUnique({ where: { id: data.fieldId } });
    if (!field || field.source !== "CUSTOM" || !["SINGLE_SELECT", "MULTI_SELECT"].includes(field.dataType)) fail("INVALID_INPUT", { fields: ["fieldId"] });
    let key = data.keyName ?? "";
    if (!key) {
      let n = (await tx.fieldOption.count({ where: { fieldId: field.id } })) + 1;
      while (await tx.fieldOption.findUnique({ where: { fieldId_key: { fieldId: field.id, key: `o${n}` } }, select: { id: true } })) n++;
      key = `o${n}`;
    }
    if (await tx.fieldOption.findUnique({ where: { fieldId_key: { fieldId: field.id, key } }, select: { id: true } })) fail("OPTION_KEY_TAKEN");
    const option = await tx.fieldOption.create({ data: { fieldId: field.id, key } });
    const last = await tx.optionVersion.aggregate({ where: { schemaVersionId: draft, option: { fieldId: field.id } }, _max: { order: true } });
    await tx.optionVersion.create({
      data: { schemaVersionId: draft, optionId: option.id, labelAr: data.labelAr, labelEn: data.labelEn || null, order: (last._max.order ?? 0) + 10 },
    });
    await auditConfig(tx, actor, "config.option.create", draft, { field: field.key, option: key });
    return { id: option.id, key };
  });
}

export async function updateOption(actor: Actor, input: z.input<typeof updateOptionInput>) {
  const { optionId, ...data } = parseInput(updateOptionInput, input);
  return inTransaction(async (tx) => {
    const { draft } = await editing(tx, actor);
    const option = await tx.fieldOption.findUnique({ where: { id: optionId }, include: { field: { select: { key: true } } } });
    if (!option) fail("NOT_FOUND");
    await tx.optionVersion.update({
      where: { schemaVersionId_optionId: { schemaVersionId: draft, optionId } },
      data: { ...data, ...(data.labelEn !== undefined ? { labelEn: data.labelEn || null } : {}) },
    });
    await auditConfig(tx, actor, "config.option.update", draft, { field: option.field.key, option: option.key });
  });
}

// ================================================================= conditions

const conditionsInput = z.object({
  fieldId: idSchema,
  conditions: z
    .array(
      z.object({
        dependsOnKey: z.string().trim().min(1).max(80),
        operator: z.enum(["EQUALS", "NOT_EQUALS", "IN", "IS_ANSWERED", "IS_YES", "IS_NO"]),
        values: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
      }),
    )
    .max(10),
});

/** Replaces the conditions of a custom field in the draft ("show only when… and…"). */
export async function setConditions(actor: Actor, input: z.input<typeof conditionsInput>) {
  const data = parseInput(conditionsInput, input);
  return inTransaction(async (tx) => {
    const { draft } = await editing(tx, actor);
    const config = (await loadConfig(tx, { versionId: draft }))!;
    const target = config.fields.find((f) => f.id === data.fieldId);
    if (!target) fail("NOT_FOUND");
    if (target.source !== "CUSTOM") fail("CORE_FIELD_FIXED");
    const proposed = data.conditions.map((c, i) => {
      const source = config.fields.find((f) => f.key === c.dependsOnKey);
      return { id: `new_${i}`, dependsOnFieldId: source?.id ?? "", dependsOnKey: c.dependsOnKey, operator: c.operator, values: [...new Set(c.values)] };
    });
    const problems = conditionProblems(config, target, proposed);
    if (problems.length) fail("CONDITION_INVALID", { message: problems[0].message });
    await tx.fieldCondition.deleteMany({ where: { schemaVersionId: draft, fieldId: target.id } });
    if (proposed.length) {
      await tx.fieldCondition.createMany({
        data: proposed.map((c) => ({ schemaVersionId: draft, fieldId: target.id, dependsOnFieldId: c.dependsOnFieldId, operator: c.operator, values: c.values })),
      });
    }
    await auditConfig(tx, actor, "config.field.conditions", draft, { field: target.key, count: proposed.length });
  });
}

// =============================================================== access rules

const rulesInput = z.object({
  fieldId: idSchema,
  rules: z.array(z.object({ roleId: idSchema, access: z.enum(["VIEW", "EDIT"]) })).max(40),
});

/**
 * Limits who may view / edit a custom field to some roles, on top of the
 * permission its sensitivity requires (rules only narrow). For restricted or
 * health fields, roles.manage.
 */
export async function setAccessRules(actor: Actor, input: z.input<typeof rulesInput>) {
  const data = parseInput(rulesInput, input);
  return inTransaction(async (tx) => {
    const { grants, draft } = await editing(tx, actor);
    const field = await tx.fieldDefinition.findUnique({ where: { id: data.fieldId } });
    const current = field && (await tx.fieldVersion.findUnique({ where: { schemaVersionId_fieldId: { schemaVersionId: draft, fieldId: field.id } } }));
    if (!field || !current) fail("NOT_FOUND");
    if (field.source !== "CUSTOM") fail("CORE_FIELD_FIXED");
    requireSensitiveRight(grants, current.sensitivity);
    const roles = await tx.role.findMany({ where: { id: { in: data.rules.map((r) => r.roleId) } }, select: { id: true } });
    if (roles.length !== new Set(data.rules.map((r) => r.roleId)).size) fail("ROLE_NOT_FOUND");
    await tx.fieldAccessRule.deleteMany({ where: { schemaVersionId: draft, fieldId: field.id } });
    const unique = [...new Map(data.rules.map((r) => [`${r.roleId}:${r.access}`, r])).values()];
    if (unique.length) await tx.fieldAccessRule.createMany({ data: unique.map((r) => ({ schemaVersionId: draft, fieldId: field.id, roleId: r.roleId, access: r.access })) });
    await auditConfig(tx, actor, "config.field.access", draft, { field: field.key, count: unique.length });
  });
}

// ================================================================= categories

const categoriesInput = z
  .object({
    sectionId: idSchema.optional(),
    fieldId: idSchema.optional(),
    /** The members leading today (a leadership position of the troop or a unit, not the senior patrol leader's). */
    leaders: z.boolean().default(false),
    /** The stages whose units' members are asked. */
    stageIds: z.array(idSchema).max(20).default([]),
  })
  .refine((d) => !!d.sectionId !== !!d.fieldId, { path: ["sectionId"], message: "a section or a field" });

/**
 * Replaces the member categories a section or a custom field is asked of in
 * the draft (13c, 13 §3): the troop's own sections, employment, leadership
 * and general (the rest of the system reads the other official sections for
 * every member), and custom fields. None: everyone. A restricted or health
 * field: roles.manage, as for its access rules.
 */
export async function setCategories(actor: Actor, input: z.input<typeof categoriesInput>) {
  const data = parseInput(categoriesInput, input);
  return inTransaction(async (tx) => {
    const { grants, draft } = await editing(tx, actor);
    let target: { sectionId: string } | { fieldId: string };
    let key: string;
    if (data.sectionId) {
      const section = await tx.profileSection.findUnique({ where: { id: data.sectionId } });
      const version = section && (await tx.sectionVersion.findUnique({ where: { schemaVersionId_sectionId: { schemaVersionId: draft, sectionId: section.id } } }));
      if (!section || !version) fail("NOT_FOUND");
      if (section.isCore && !LIMITABLE_CORE_SECTIONS.has(section.key)) fail("CATEGORY_NOT_ALLOWED");
      target = { sectionId: section.id };
      key = section.key;
    } else {
      const field = await tx.fieldDefinition.findUnique({ where: { id: data.fieldId! } });
      const version = field && (await tx.fieldVersion.findUnique({ where: { schemaVersionId_fieldId: { schemaVersionId: draft, fieldId: field.id } } }));
      if (!field || !version) fail("NOT_FOUND");
      if (field.source !== "CUSTOM") fail("CATEGORY_NOT_ALLOWED");
      requireSensitiveRight(grants, version.sensitivity);
      target = { fieldId: field.id };
      key = field.key;
    }
    const stageIds = [...new Set(data.stageIds)];
    if ((await tx.stageDefinition.count({ where: { id: { in: stageIds }, isActive: true } })) !== stageIds.length) fail("CATEGORY_INVALID");
    await tx.formCategory.deleteMany({ where: { schemaVersionId: draft, ...target } });
    const rows = [...(data.leaders ? [{ kind: "LEADERS" as const, stageId: null }] : []), ...stageIds.map((stageId) => ({ kind: "STAGE" as const, stageId }))];
    if (rows.length) await tx.formCategory.createMany({ data: rows.map((r) => ({ schemaVersionId: draft, ...target, ...r })) });
    await auditConfig(tx, actor, "sectionId" in target ? "config.section.categories" : "config.field.categories", draft, {
      ["sectionId" in target ? "section" : "field"]: key,
      leaders: data.leaders,
      stages: stageIds.length,
    });
  });
}

// ===================================================== validation and impact

export type ConfigImpact = {
  members: number;
  /** Members with at least one newly missing required field, per section label. */
  newlyIncomplete: { section: string; members: number }[];
  /** Verified sections with a newly missing required field (they stay verified; worth a new look). */
  verifiedNowIncomplete: number;
  /** Stored custom values no longer shown: field disabled, option deactivated, or hidden by a condition. */
  hiddenValues: number;
  /** Sent files that return to review because a section is added (they can't be verified without it). */
  filesBackToReview: number;
  /** Official fields no longer asked (13a), with the members who have a value for them: kept, shown read only. */
  notAsked: { key: string; field: string; members: number }[];
};

/** How many members hold a value for a hideable official field (13a): what hiding it keeps, read only. */
async function coreValueCount(db: Tx, key: string): Promise<number> {
  const set = { not: null };
  const kept = { where: { removedAt: null }, distinct: ["memberId" as const], select: { memberId: true } };
  switch (key) {
    case "member.placeOfBirth":
      return db.member.count({ where: { placeOfBirth: set } });
    case "member.maritalStatus":
      return db.member.count({ where: { maritalStatus: set } });
    case "member.personalPhone":
      return db.member.count({ where: { OR: [{ personalPhone: set }, { personalPhoneSource: set }] } });
    case "member.email":
      return db.member.count({ where: { email: set } });
    case "family.motherMaidenName":
      return db.memberFamily.count({ where: { motherMaidenName: set } });
    case "member.nationality":
      return db.member.count({ where: { nationalityId: set } });
    case "member.civilRegistryNumber":
      return db.member.count({ where: { civilRegistryNumber: set } });
    case "member.civilRegistryPlace":
      return db.member.count({ where: { civilRegistryPlace: set } });
    case "member.isEmployed":
      return db.member.count({ where: { isEmployed: { not: "NOT_PROVIDED" } } });
    case "member.firstScoutingDate":
      return db.member.count({ where: { firstScoutingDate: set } });
    case "member.associationJoinDate":
      return db.member.count({ where: { associationJoinDate: set } });
    case "employment.currentJob":
      return (await db.memberEmployment.findMany(kept)).length;
    case "general.languages":
      return (await db.memberLanguage.findMany(kept)).length;
    case "general.hobbies":
      return (await db.memberHobby.findMany(kept)).length;
    default:
      return 0;
  }
}

/**
 * What publishing `next` instead of `current` changes for the members (03 §4):
 * computed on the real data, nothing is written.
 */
export async function computeImpact(db: Tx, current: ProfileConfig, next: ProfileConfig): Promise<ConfigImpact> {
  const members = await db.member.findMany({ select: { id: true, registryStatus: true } });
  // Each member as each version asks them (13c): their categories today.
  const who = hasCategories(current) || hasCategories(next) ? await memberCategories(db, members.map((m) => m.id)) : null;
  const everyone = { P: true, R: true, H: true };
  const missing = (items: Awaited<ReturnType<typeof loadCompletion>>) => new Set(items.filter((i) => i.state === "missing").map((i) => `${i.section}|${i.key}`));
  const bySection = new Map<string, number>();
  let verifiedNowIncomplete = 0;
  let hiddenValues = 0;
  let filesBackToReview = 0;
  const nowLive = (config: ProfileConfig) => new Set(liveFields(config).map((f) => f.key));
  const liveNow = nowLive(current);
  const liveNext = nowLive(next);
  for (const m of members) {
    const cur = who ? forMember(current, who.get(m.id)!) : current;
    const nxt = who ? forMember(next, who.get(m.id)!) : next;
    const [before, after] = await Promise.all([loadCompletion(db, m.id, everyone, cur), loadCompletion(db, m.id, everyone, nxt)]);
    const was = missing(before);
    const newly = [...missing(after)].filter((k) => !was.has(k));
    const sections = new Set(newly.map((k) => k.split("|")[0]));
    for (const s of sections) bySection.set(s, (bySection.get(s) ?? 0) + 1);
    if (sections.size) {
      const views = await loadSectionViews(db, m.id, [...sections]);
      verifiedNowIncomplete += [...sections].filter((s) => views[s]?.status === "VERIFIED").length;
    }
    // Values shown now and not after (disabled, an option deactivated, hidden by a condition, outside the member's categories).
    const [answersNow, answersNext] = await Promise.all([loadAnswers(db, m.id, cur), loadAnswers(db, m.id, nxt)]);
    const shownNow = shownFields(askedFields(cur), answersNow.answers);
    const shownNext = shownFields(askedFields(nxt), answersNext.answers);
    const memberLiveNow = nowLive(cur);
    const memberLiveNext = nowLive(nxt);
    for (const f of nxt.fields.filter((x) => x.source === "CUSTOM")) {
      const value = answersNext.answers.get(f.key) ?? [];
      if (!value.length || !memberLiveNow.has(f.key) || !shownNow.has(f.key)) continue;
      const inactive = f.options.some((o) => value.includes(o.key) && !o.isActive);
      if (!memberLiveNext.has(f.key) || !shownNext.has(f.key) || inactive) hiddenValues++;
    }
    // A section to review that wasn't one for this member (added, asking a field again, or now asked of them) sends a verified file back to review.
    const reviewedNow = new Set(reviewedSections(cur).map((s) => s.key));
    if (m.registryStatus === "VERIFIED" && reviewedSections(nxt).some((s) => !reviewedNow.has(s.key))) filesBackToReview++;
  }
  const label = (key: string) => next.sections.find((s) => s.key === key)?.labelAr ?? key;
  const notAsked: ConfigImpact["notAsked"] = [];
  for (const f of next.fields.filter((x) => x.source === "CORE" && liveNow.has(x.key) && !liveNext.has(x.key))) {
    notAsked.push({ key: f.key, field: f.labelAr, members: await coreValueCount(db, f.key) });
  }
  return {
    members: members.length,
    newlyIncomplete: [...bySection].map(([section, count]) => ({ section: label(section), members: count })),
    verifiedNowIncomplete,
    hiddenValues,
    filesBackToReview,
    notAsked,
  };
}

/** A draft made before core fields were added to the form can't be published without them. */
async function coreFieldProblems(db: Tx, versionId: string): Promise<ConfigProblem[]> {
  return (await missingCoreFields(db, versionId)).map((f) => ({
    fieldKey: f.key,
    message: `الحقل الأساسي «${NEW_CORE_FIELDS[f.key]?.labelAr ?? f.key}» أُضيف إلى الاستمارة بعد إنشاء هذه المسودّة: أضفه إليها من صفحة الاستمارة.`,
  }));
}

/** The draft's problems, what it changes (13d) and its impact, for the publish page. */
export async function getDraftReview(actor: Actor) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    if (!holdsAt(grants, "profile-config.edit", ORGANIZATION) && !holdsAt(grants, "profile-config.publish", ORGANIZATION)) fail("FORBIDDEN");
    const draft = await loadConfig(db, "draft");
    if (!draft) fail("NO_DRAFT");
    const published = await loadConfig(db, "published");
    const problems: ConfigProblem[] = [...(await coreFieldProblems(db, draft.versionId)), ...validateConfig(draft)];
    const [roles, stages] = await Promise.all([db.role.findMany({ select: { id: true, nameAr: true } }), formStages(db)]);
    return {
      draft: { number: draft.number },
      published: { number: published.number },
      problems,
      changes: configChanges(published, draft, { roles, stages }),
      impact: await computeImpact(db, published, draft),
      can: { publish: holdsAt(grants, "profile-config.publish", ORGANIZATION) },
    };
  });
}

const publishInput = z.object({ notes: textSchema(500).default("") });

/**
 * Publishes the draft (profile-config.publish): refused while it has problems.
 * In one transaction: the published version is superseded, the draft
 * published, the impact written to the audit log, and the sent files'
 * statuses follow the new sections. Member data is never changed.
 */
export async function publishDraft(actor: Actor, input: z.input<typeof publishInput>) {
  const { notes } = parseInput(publishInput, input);
  return inTransaction(async (tx) => {
    await configActor(tx, actor, "profile-config.publish");
    const draft = await loadConfig(tx, "draft");
    if (!draft) fail("NO_DRAFT");
    const published = await loadConfig(tx, "published");
    if ((await missingCoreFields(tx, draft.versionId)).length) fail("DRAFT_MISSING_CORE_FIELDS");
    const problems = validateConfig(draft);
    if (problems.length) fail("CONFIG_INVALID", { message: problems[0].message });
    const impact = await computeImpact(tx, published, draft);
    await tx.profileSchemaVersion.update({ where: { id: published.versionId }, data: { status: "SUPERSEDED" } });
    await tx.profileSchemaVersion.update({
      where: { id: draft.versionId },
      data: { status: "PUBLISHED", publishedAt: new Date(), publishedById: actor.userId, ...(notes ? { notes } : {}) },
    });
    const sent = await tx.member.findMany({ where: { registryStatus: { notIn: ["DRAFT", "ARCHIVED"] } }, select: { id: true } });
    for (const m of sent) await refreshRecordStatus(tx, actor, m.id);
    await auditConfig(tx, actor, "config.publish", draft.versionId, {
      number: draft.number,
      replaced: published.number,
      newlyIncomplete: impact.newlyIncomplete.reduce((n, s) => n + s.members, 0),
      verifiedNowIncomplete: impact.verifiedNowIncomplete,
      hiddenValues: impact.hiddenValues,
      filesBackToReview: impact.filesBackToReview,
      notAsked: impact.notAsked.map((n) => n.key).join(",") || undefined,
    });
    return { number: draft.number, impact };
  });
}

// ===================================================================== screens

/** The registry's stages, in order, to name and offer categories (13c). */
export const formStages = (db: Tx) => db.stageDefinition.findMany({ select: { id: true, labelAr: true, isActive: true }, orderBy: [{ order: "asc" }, { key: "asc" }] });

/** The builder's page: the configuration in force or the draft, the history, and what the reader may do. */
export async function getProfileConfigScreen(actor: Actor) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const edit = holdsAt(grants, "profile-config.edit", ORGANIZATION);
    const publish = holdsAt(grants, "profile-config.publish", ORGANIZATION);
    if (!edit && !publish) fail("FORBIDDEN");
    const [published, draft, versions, roles] = await Promise.all([
      loadConfig(db, "published"),
      loadConfig(db, "draft"),
      db.profileSchemaVersion.findMany({
        orderBy: { number: "desc" },
        select: { id: true, number: true, status: true, notes: true, createdAt: true, createdById: true, publishedAt: true, publishedById: true },
        take: 50,
      }),
      db.role.findMany({ select: { id: true, key: true, nameAr: true }, orderBy: { nameAr: "asc" } }),
    ]);
    const stages = await formStages(db);
    const userIds = [...new Set(versions.flatMap((v) => [v.createdById, v.publishedById]).filter((x): x is string => !!x))];
    const names = new Map((await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, displayName: true } })).map((u) => [u.id, u.displayName]));
    const notes = draft ? ((await db.profileSchemaVersion.findUnique({ where: { id: draft.versionId }, select: { notes: true } }))?.notes ?? "") : "";
    const missingCore = draft ? (await missingCoreFields(db, draft.versionId)).map((f) => NEW_CORE_FIELDS[f.key]?.labelAr ?? f.key) : [];
    return {
      published,
      draft,
      draftNotes: notes,
      /** Core fields added to the form since the draft was made (it can't be published without them). */
      missingCore,
      versions: versions.map((v) => ({
        number: v.number,
        status: v.status,
        notes: v.notes,
        createdAt: v.createdAt,
        createdBy: v.createdById ? (names.get(v.createdById) ?? null) : null,
        publishedAt: v.publishedAt,
        publishedBy: v.publishedById ? (names.get(v.publishedById) ?? null) : null,
      })),
      roles,
      coreSources: Object.keys(CORE_CONDITION_SOURCES),
      /** The official fields a draft may hide (13a). */
      hideable: [...HIDEABLE_CORE_KEYS],
      /** The stages a section or field may be limited to (13c): the active ones offered, every one named. */
      stages,
      /** The official sections that may be limited to categories (13c). */
      limitable: [...LIMITABLE_CORE_SECTIONS],
      can: { edit, publish, sensitive: holdsAt(grants, "roles.manage", ORGANIZATION) },
    };
  });
}

/** The form as members' pages would show it under the draft (or the published version), for a preview. */
export async function getConfigPreview(actor: Actor, which: "draft" | "published") {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    if (!holdsAt(grants, "profile-config.edit", ORGANIZATION) && !holdsAt(grants, "profile-config.publish", ORGANIZATION)) fail("FORBIDDEN");
    const config = which === "draft" ? await loadConfig(db, "draft") : await loadConfig(db, "published");
    if (!config) fail("NO_DRAFT");
    return {
      number: config.number,
      status: config.status,
      /** To name the categories a section or field is asked of (13c). */
      stages: await formStages(db),
      sections: enabledSections(config).map((s) => ({ ...s, fields: liveFields(config).filter((f) => f.sectionKey === s.key) })),
    };
  });
}
