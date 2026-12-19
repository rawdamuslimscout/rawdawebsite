import { z } from "zod";
import type { FieldDataType, ResponseState } from "@prisma/client";
import { holdsAt, memberTargetOf, ORGANIZATION, resolveTarget, type Grants, type ResolvedTarget } from "@/modules/access";
import { actorGrants, type Actor } from "./access";
import { auditTx, idSchema, inTransaction, parseInput, read, type Tx } from "./common";
import { liveFields, loadConfig, SENSITIVITY_RANK, type ConfigField, type ProfileConfig } from "./config";
import { auditConfig, configActor, editing, formStages, keyName, label, requireSensitiveRight } from "./config-admin";
import { configChanges } from "./config-changes";
import { fieldAccess, storeCustomValue } from "./custom-fields";
import { fail } from "./errors";
import { CONVERTIBLE_TYPES, convertValue, displayValue, hasValue, isConvertible, isSelect, keptLimits, plannedOptions, type ConvertibleType, type PlannedOption } from "./field-conversion";
import { answerOf, defaultAnswer, FieldValueError, parseDefault, parseFieldValue } from "./field-values";
import { RESPONSE_STATE_LABELS } from "./labels";
import { memberTarget } from "./placement";

/**
 * Changing a custom field's data type (increment 13d, 03-form-builder.md §6,
 * 13-form-builder-2.md §4), in two steps, never in place:
 *
 * 1. In a draft (profile-config.edit): a new field of the new type takes the
 *    old one's place (its name, help, rules, sensitivity, access rules,
 *    categories and conditions; its options from the old one's, or from the
 *    values stored, read only by someone who may read them); the old field
 *    is disabled and keeps every value. The database remembers which field
 *    the new one replaces, and refuses a core, file or health field.
 * 2. Once that draft is published: each member's value is converted into the
 *    new field, member by member, by someone who may read the old value and
 *    write the new one, after a preview. A value that doesn't convert is
 *    listed for a person to enter by hand; a new field that already has a
 *    value or an explicit answer is never overwritten. Each transfer is an
 *    edit of the member's section by that person (audited, it reopens a
 *    verified section, as any edit), and can be run again.
 *
 * And what changed from one version of the form to the next (13 §4).
 */

/** At most this many options made from the values stored: more different values make no list of choices. */
export const MAX_PLANNED_OPTIONS = 100;

/** A field whose type may change: a custom field with values (not a file), outside the health section. */
function convertible(field: ConfigField | undefined): ConfigField {
  if (!field) fail("NOT_FOUND");
  if (field.source !== "CUSTOM" || !isConvertible(field.dataType) || field.sectionKey === "health" || field.floor === "HEALTH" || field.sensitivity === "HEALTH") {
    fail("FIELD_CONVERSION_NOT_ALLOWED");
  }
  return field;
}

/** The field that replaces this one in the draft, if one was made. */
const replacementInDraft = (db: Tx, draft: string, sourceId: string) =>
  db.fieldVersion.findFirst({ where: { schemaVersionId: draft, field: { convertedFromId: sourceId } }, select: { labelAr: true, field: { select: { key: true } } } });

/** The new field's key: the old one's name with _v2, _v3… (any earlier suffix dropped), within 41 characters. */
async function replacementKey(db: Tx, sourceKey: string): Promise<string> {
  const base = sourceKey.replace(/^custom\./, "").replace(/_v\d+$/, "");
  for (let k = 2; ; k++) {
    const suffix = `_v${k}`;
    const key = `custom.${base.slice(0, 41 - suffix.length)}${suffix}`;
    if (!(await db.fieldDefinition.findUnique({ where: { key }, select: { id: true } }))) return key;
  }
}

/** The new field as the draft would get it (no id nor key yet): for the preview, and to check its default. */
function plannedField(source: ConfigField, dataType: ConvertibleType, options: readonly PlannedOption[]): ConfigField {
  return {
    ...source,
    id: "",
    key: "",
    dataType: dataType as FieldDataType,
    convertedFromKey: source.key,
    displayAs: isSelect(dataType) ? (dataType === "SINGLE_SELECT" ? "select" : "checkboxes") : null,
    ...keptLimits(source, dataType),
    defaultValue: null,
    options: options.map((o, i) => ({ id: "", key: o.key, labelAr: o.labelAr, labelEn: o.labelEn, order: (i + 1) * 10, isActive: o.isActive })),
  };
}

/** The old field's default, converted for the new one: stored as a default, or null when it doesn't convert. */
function convertedDefault(source: ConfigField, target: ConfigField): string | null {
  if (!source.defaultValue) return null;
  const answers = convertValue(source, target, defaultAnswer(source));
  if (!answers) return null;
  try {
    return parseDefault(target, answers);
  } catch (err) {
    if (err instanceof FieldValueError) return null;
    throw err;
  }
}

// ============================================================ who holds what

/** A member with something in the old field: its value, or else its explicit answer. */
type Holder = {
  memberId: string;
  fullName: string;
  memberCode: string;
  target: ResolvedTarget;
  /** The old field's stored answers (none when only an explicit answer). */
  source: string[];
  response: { state: ResponseState; originalValue: string | null } | null;
  /** The new field already has a value or an explicit answer: never overwritten. */
  filled: boolean;
};

const VALUE_SELECT = {
  memberId: true,
  fieldId: true,
  valueText: true,
  valueNumber: true,
  valueDate: true,
  valueDateTime: true,
  valueAnswer: true,
  options: { select: { option: { select: { key: true } } } },
} as const;

type ValueRow = { memberId: string; fieldId: string; options: { option: { key: string } }[] } & Parameters<typeof answerOf>[0] & object;
const answersOf = (row: Omit<ValueRow, "optionKeys"> | undefined) => (row ? answerOf({ ...row, optionKeys: row.options.map((o) => o.option.key) }) : []);

/**
 * The members with a value or an explicit answer in the old field (one query
 * per table, whoever reads; the caller decides what the reader may see), and
 * whether the new field already holds something for them.
 */
async function holders(db: Tx, source: ConfigField, target: ConfigField | null): Promise<Holder[]> {
  const fieldIds = target ? [source.id, target.id] : [source.id];
  const keys = target ? [source.key, target.key] : [source.key];
  const [values, responses] = await Promise.all([
    db.customFieldValue.findMany({ where: { fieldId: { in: fieldIds } }, select: VALUE_SELECT }),
    db.memberFieldResponse.findMany({ where: { fieldKey: { in: keys } }, select: { memberId: true, fieldKey: true, state: true, originalValue: true } }),
  ]);
  const byMember = (fieldId: string) => new Map(values.filter((v) => v.fieldId === fieldId).map((v) => [v.memberId, answersOf(v)]));
  const sourceValues = byMember(source.id);
  const targetValues = target ? byMember(target.id) : new Map<string, string[]>();
  const sourceResponses = new Map(responses.filter((r) => r.fieldKey === source.key).map((r) => [r.memberId, r]));
  const targetResponses = new Set(target ? responses.filter((r) => r.fieldKey === target.key).map((r) => r.memberId) : []);
  const ids = new Set([...[...sourceValues].filter(([, a]) => hasValue(source, a)).map(([id]) => id), ...sourceResponses.keys()]);
  if (!ids.size) return [];
  const members = await db.member.findMany({
    where: { id: { in: [...ids] } },
    select: {
      id: true,
      fullName: true,
      memberCode: true,
      membershipStatus: true,
      unitMemberships: { where: { OR: [{ endDate: null }, { formerUnitMayView: true }] }, select: { unitId: true, endDate: true, formerUnitMayView: true } },
      groupMemberships: { where: { endDate: null }, select: { groupId: true } },
    },
    orderBy: [{ fullName: "asc" }, { memberCode: "asc" }],
  });
  return members.map((m) => {
    const value = sourceValues.get(m.id) ?? [];
    const has = hasValue(source, value);
    const response = has ? null : (sourceResponses.get(m.id) ?? null);
    return {
      memberId: m.id,
      fullName: m.fullName,
      memberCode: m.memberCode,
      target: memberTargetOf(m),
      source: has ? value : [],
      response: response && { state: response.state, originalValue: response.originalValue },
      filled: !!target && (hasValue(target, targetValues.get(m.id) ?? []) || targetResponses.has(m.id)),
    };
  });
}

type Decision = { kind: "value"; answers: string[] } | { kind: "response"; state: ResponseState } | { kind: "unconvertible" } | { kind: "filled" };

/** What the new field gets for this member: the converted value, the same explicit answer if it accepts it, or nothing. */
function decide(source: ConfigField, target: ConfigField, h: Pick<Holder, "source" | "response" | "filled">): Decision {
  if (h.filled) return { kind: "filled" };
  if (h.source.length) {
    const answers = convertValue(source, target, h.source);
    return answers ? { kind: "value", answers } : { kind: "unconvertible" };
  }
  const state = h.response!.state;
  return (state === "UNKNOWN" ? target.allowUnknown : target.allowNotApplicable) ? { kind: "response", state } : { kind: "unconvertible" };
}

/** The old field's content as a person reads it. */
const shownSource = (source: ConfigField, h: Pick<Holder, "source" | "response">) =>
  h.source.length ? displayValue(source, h.source) : RESPONSE_STATE_LABELS[h.response!.state];

/** What a decision writes, as a person reads it (null: nothing, it doesn't convert). */
const shownResult = (target: ConfigField, d: Decision) =>
  d.kind === "value" ? displayValue(target, d.answers) : d.kind === "response" ? RESPONSE_STATE_LABELS[d.state] : null;

/** The distinct contents and what each becomes, with how many members have it, most frequent first. */
function groupPreview(rows: { from: string; to: string | null }[]) {
  const groups = new Map<string, { from: string; to: string | null; members: number }>();
  for (const r of rows) {
    const key = JSON.stringify([r.from, r.to]);
    const g = groups.get(key);
    if (g) g.members++;
    else groups.set(key, { ...r, members: 1 });
  }
  return [...groups.values()].sort((a, b) => b.members - a.members || a.from.localeCompare(b.from, "ar"));
}

// ================================================== step 1: in the draft

const conversionType = z.enum(CONVERTIBLE_TYPES);

/**
 * The wizard's page: the field, the types it may become, and for the type
 * chosen, what each content stored would become (only what the reader may
 * read; the others are counted), the options the new field would start
 * with, and its default.
 */
export async function getFieldConversionScreen(actor: Actor, fieldId: string, type?: string | null) {
  const id = parseInput(idSchema, fieldId);
  const wanted = type ? parseInput(conversionType, type) : null;
  return read(async (db) => {
    const grants = await configActor(db, actor, "profile-config.edit");
    const draft = await loadConfig(db, "draft");
    if (!draft) fail("NO_DRAFT");
    const source = convertible(draft.fields.find((f) => f.id === id));
    const dataType = wanted && wanted !== source.dataType ? wanted : null;
    const replacedBy = await replacementInDraft(db, draft.versionId, source.id);
    const all = await holders(db, source, null);
    const visible = all.filter((h) => fieldAccess(grants, h.target, source, "VIEW"));
    const fromValues = !!dataType && isSelect(dataType) && !isSelect(source.dataType) && source.dataType !== "ANSWER";
    const options = dataType ? plannedOptions(source, dataType, visible.filter((h) => h.source.length).map((h) => h.source)) : [];
    const target = dataType ? plannedField(source, dataType, options.length > MAX_PLANNED_OPTIONS ? [] : options) : null;
    const preview = target ? groupPreview(visible.map((h) => ({ from: shownSource(source, h), to: shownResult(target, decide(source, target, { ...h, filled: false })) }))) : [];
    const defaultTo = target ? convertedDefault(source, target) : null;
    const section = draft.sections.find((s) => s.key === source.sectionKey);
    return {
      source: {
        id: source.id,
        key: source.key,
        labelAr: source.labelAr,
        dataType: source.dataType,
        sensitivity: source.sensitivity,
        section: section?.labelAr ?? source.sectionKey,
        isEnabled: source.isEnabled,
        hasDefault: !!source.defaultValue,
      },
      replacedBy: replacedBy && { key: replacedBy.field.key, labelAr: replacedBy.labelAr },
      types: CONVERTIBLE_TYPES.filter((t) => t !== source.dataType),
      dataType,
      /** Members with a value or an explicit answer in the old field; those whose content the reader may not read. */
      members: { total: all.length, hidden: all.length - visible.length },
      preview: preview.slice(0, 300),
      previewTruncated: preview.length > 300,
      options: options.map((o) => o.labelAr),
      optionsFromValues: fromValues,
      tooManyOptions: options.length > MAX_PLANNED_OPTIONS,
      defaultValue: source.defaultValue && target ? { from: displayValue(source, defaultAnswer(source)), to: defaultTo === null ? null : displayValue(target, defaultAnswer({ ...target, defaultValue: defaultTo })) } : null,
      keyName: (await replacementKey(db, source.key)).slice("custom.".length),
      can: { convert: !replacedBy && (!["RESTRICTED", "HEALTH"].includes(source.sensitivity) || holdsAt(grants, "roles.manage", ORGANIZATION)) },
    };
  });
}

const convertInput = z.object({
  fieldId: idSchema,
  dataType: conversionType,
  labelAr: label,
  keyName: keyName.optional(),
  /** A select made from a field of text, numbers or dates: its options from the values stored (else none, to add by hand). */
  optionsFromValues: z.boolean().default(true),
});

/**
 * Step 1, in the draft: the new field of the new type takes the old one's
 * place (just after it), and the old one is disabled, keeping every value.
 * Conditions of other fields on the old field stay as they are: the draft's
 * problems list them, to be pointed at the new field before publishing.
 */
export async function convertField(actor: Actor, input: z.input<typeof convertInput>) {
  const data = parseInput(convertInput, input);
  return inTransaction(async (tx) => {
    const { grants, draft } = await editing(tx, actor);
    const config = (await loadConfig(tx, { versionId: draft }))!;
    const source = convertible(config.fields.find((f) => f.id === data.fieldId));
    if (data.dataType === source.dataType) fail("FIELD_CONVERSION_NOT_ALLOWED");
    requireSensitiveRight(grants, source.sensitivity);
    if (await replacementInDraft(tx, draft, source.id)) fail("FIELD_ALREADY_CONVERTED");
    const key = data.keyName ? `custom.${data.keyName}` : await replacementKey(tx, source.key);
    if (await tx.fieldDefinition.findUnique({ where: { key }, select: { id: true } })) fail("FIELD_KEY_TAKEN");
    const fromValues = data.optionsFromValues && isSelect(data.dataType) && !isSelect(source.dataType) && source.dataType !== "ANSWER";
    const stored = fromValues
      ? (await holders(tx, source, null)).filter((h) => h.source.length && fieldAccess(grants, h.target, source, "VIEW")).map((h) => h.source)
      : null;
    const options = plannedOptions(source, data.dataType, stored);
    if (options.length > MAX_PLANNED_OPTIONS) fail("CONVERSION_TOO_MANY_OPTIONS");
    const planned = plannedField(source, data.dataType, options);

    const field = await tx.fieldDefinition.create({
      data: {
        key,
        source: "CUSTOM",
        dataType: data.dataType,
        sectionId: source.sectionId,
        sensitivityFloor: source.floor,
        convertedFromId: source.id,
        createdById: actor.userId,
      },
    });
    await tx.fieldVersion.create({
      data: {
        schemaVersionId: draft,
        fieldId: field.id,
        labelAr: data.labelAr,
        labelEn: source.labelEn,
        helpAr: source.helpAr,
        order: source.order + 1,
        isEnabled: true,
        isRequired: source.isRequired,
        allowUnknown: source.allowUnknown,
        allowNotApplicable: source.allowNotApplicable,
        displayAs: planned.displayAs,
        minNumber: planned.minNumber,
        maxNumber: planned.maxNumber,
        minLength: planned.minLength,
        maxLength: planned.maxLength,
        sensitivity: source.sensitivity,
        isExportable: source.isExportable,
      },
    });
    if (options.length) {
      await tx.fieldOption.createMany({ data: options.map((o) => ({ fieldId: field.id, key: o.key })) });
      const ids = new Map((await tx.fieldOption.findMany({ where: { fieldId: field.id }, select: { id: true, key: true } })).map((o) => [o.key, o.id]));
      await tx.optionVersion.createMany({
        data: options.map((o, i) => ({ schemaVersionId: draft, optionId: ids.get(o.key)!, labelAr: o.labelAr, labelEn: o.labelEn, order: (i + 1) * 10, isActive: o.isActive })),
      });
    }
    if (source.accessRules.length) {
      await tx.fieldAccessRule.createMany({ data: source.accessRules.map((r) => ({ schemaVersionId: draft, fieldId: field.id, roleId: r.roleId, access: r.access })) });
    }
    if (source.categories.length) {
      await tx.formCategory.createMany({ data: source.categories.map((c) => ({ schemaVersionId: draft, fieldId: field.id, kind: c.kind, stageId: c.stageId })) });
    }
    if (source.conditions.length) {
      await tx.fieldCondition.createMany({
        data: source.conditions.map((c) => ({ schemaVersionId: draft, fieldId: field.id, dependsOnFieldId: c.dependsOnFieldId, operator: c.operator, values: c.values })),
      });
    }
    const defaultValue = convertedDefault(source, planned);
    if (defaultValue !== null) {
      await tx.fieldVersion.update({ where: { schemaVersionId_fieldId: { schemaVersionId: draft, fieldId: field.id } }, data: { defaultValue } });
    }
    await tx.fieldVersion.update({ where: { schemaVersionId_fieldId: { schemaVersionId: draft, fieldId: source.id } }, data: { isEnabled: false } });
    await auditConfig(tx, actor, "config.field.convert", draft, {
      from: source.key,
      to: key,
      type: data.dataType,
      options: options.length || undefined,
      defaultKept: source.defaultValue ? defaultValue !== null : undefined,
    });
    return { id: field.id, key };
  });
}

// ========================================= step 2: the values, once published

/** Whether the new field is at least as protected as the old one: its sensitivity, and access rules that only narrow. */
function protectedEnough(source: ConfigField, target: ConfigField): boolean {
  if (SENSITIVITY_RANK[target.sensitivity] < SENSITIVITY_RANK[source.sensitivity]) return false;
  return (["VIEW", "EDIT"] as const).every((kind) => {
    const from = source.accessRules.filter((r) => r.access === kind).map((r) => r.roleId);
    const to = target.accessRules.filter((r) => r.access === kind).map((r) => r.roleId);
    return !from.length || (to.length > 0 && to.every((roleId) => from.includes(roleId)));
  });
}

/** A field that replaces another, both in the published form; ready once the new one is asked and the old one no longer. */
function conversionPair(config: ProfileConfig, fieldId: string) {
  const target = config.fields.find((f) => f.id === fieldId);
  if (!target || !target.convertedFromKey) fail("NOT_FOUND");
  const source = convertible(config.fields.find((f) => f.key === target.convertedFromKey));
  const live = new Set(liveFields(config).map((f) => f.key));
  return { source, target, ready: live.has(target.key) && !live.has(source.key), protectedEnough: protectedEnough(source, target) };
}

/** The page of the member file where a section's custom fields are entered (health never converts). */
const PAGE_OF_SECTION: Record<string, "profile" | "scouting"> = {
  personal: "profile",
  education: "profile",
  residence: "profile",
  employment: "profile",
  emergency: "profile",
  scouting: "scouting",
  leadership: "scouting",
  general: "scouting",
};

/** May this reader move this member's content: read the old field and write the new one. */
const mayMove = (grants: Grants, member: ResolvedTarget, source: ConfigField, target: ConfigField) =>
  fieldAccess(grants, member, source, "VIEW") && fieldAccess(grants, member, target, "EDIT");

/**
 * Step 2's page: for each member whose content the reader may move, what the
 * new field would get; the contents that don't convert, by member, for a
 * person to enter by hand; and the counts of the rest (already filled, not
 * the reader's to move). Nothing is written.
 */
export async function getConvertedValuesScreen(actor: Actor, fieldId: string) {
  const id = parseInput(idSchema, fieldId);
  return read(async (db) => {
    const grants = await configActor(db, actor, "profile-config.edit");
    const config = await loadConfig(db, "published");
    const { source, target, ready, protectedEnough } = conversionPair(config, id);
    const counts = { values: 0, responses: 0, unconvertible: 0, filled: 0, notYours: 0 };
    const rows: { from: string; to: string | null }[] = [];
    const unconvertible: { memberId: string; fullName: string; memberCode: string; value: string }[] = [];
    for (const h of await holders(db, source, target)) {
      if (!mayMove(grants, h.target, source, target)) {
        counts.notYours++;
        continue;
      }
      const d = decide(source, target, h);
      if (d.kind === "filled") counts.filled++;
      else if (d.kind === "unconvertible") {
        counts.unconvertible++;
        unconvertible.push({ memberId: h.memberId, fullName: h.fullName, memberCode: h.memberCode, value: shownSource(source, h) });
      } else {
        counts[d.kind === "value" ? "values" : "responses"]++;
        rows.push({ from: shownSource(source, h), to: shownResult(target, d) });
      }
    }
    const section = config.sections.find((s) => s.key === target.sectionKey);
    return {
      source: { key: source.key, labelAr: source.labelAr, dataType: source.dataType },
      target: {
        id: target.id,
        key: target.key,
        labelAr: target.labelAr,
        dataType: target.dataType,
        section: section?.labelAr ?? target.sectionKey,
        /** Where a value is entered by hand in a member's file. */
        page: PAGE_OF_SECTION[target.sectionKey] ?? ("extra" as const),
      },
      ready,
      protectedEnough,
      counts,
      preview: groupPreview(rows),
      unconvertible,
    };
  });
}

/**
 * Step 2: moves each member's content into the new field, one member per
 * transaction (checked again there: the reader's access, the new field
 * still empty), audited as an edit of the member's section by the reader.
 * What doesn't convert is left, counted. Can be run again: what was moved is
 * skipped.
 */
export async function convertValues(actor: Actor, input: { fieldId: string }) {
  const { fieldId } = parseInput(z.object({ fieldId: idSchema }), input);
  const plan = await read(async (db) => {
    const grants = await configActor(db, actor, "profile-config.edit");
    const config = await loadConfig(db, "published");
    const pair = conversionPair(config, fieldId);
    if (!pair.ready) fail("CONVERSION_NOT_READY");
    if (!pair.protectedEnough) fail("CONVERSION_LESS_PROTECTED");
    const members = (await holders(db, pair.source, pair.target)).filter((h) => !h.filled && mayMove(grants, h.target, pair.source, pair.target)).map((h) => h.memberId);
    return { grants, source: pair.source, target: pair.target, versionId: config.versionId, members };
  });
  const { grants, source, target } = plan;
  const result = { values: 0, responses: 0, unconvertible: 0, skipped: 0 };
  for (const memberId of plan.members) {
    const outcome = await inTransaction((tx) => moveOne(tx, actor, grants, source, target, memberId));
    result[outcome]++;
  }
  await inTransaction((tx) => auditTx(tx, actor, "config.field.convert_values", { resource: "profile_config", id: plan.versionId }, { from: source.key, to: target.key, ...result }));
  return result;
}

async function moveOne(tx: Tx, actor: Actor, grants: Grants, source: ConfigField, target: ConfigField, memberId: string): Promise<"values" | "responses" | "unconvertible" | "skipped"> {
  const member = await resolveTarget(tx, memberTarget(memberId));
  if (!member || !mayMove(grants, member, source, target)) return "skipped";
  const [values, responses] = await Promise.all([
    tx.customFieldValue.findMany({ where: { memberId, fieldId: { in: [source.id, target.id] } }, select: VALUE_SELECT }),
    tx.memberFieldResponse.findMany({ where: { memberId, fieldKey: { in: [source.key, target.key] } }, select: { fieldKey: true, state: true, originalValue: true } }),
  ]);
  const value = answersOf(values.find((v) => v.fieldId === source.id));
  const response = responses.find((r) => r.fieldKey === source.key) ?? null;
  const has = hasValue(source, value);
  if (!has && !response) return "skipped";
  const filled = hasValue(target, answersOf(values.find((v) => v.fieldId === target.id))) || responses.some((r) => r.fieldKey === target.key);
  const d = decide(source, target, { source: has ? value : [], response: has ? null : response, filled });
  const meta = { section: target.sectionKey, convertedFrom: source.key };
  switch (d.kind) {
    case "filled":
      return "skipped";
    case "unconvertible":
      return "unconvertible";
    case "value":
      await storeCustomValue(tx, actor, memberId, target, parseFieldValue(target, d.answers));
      await auditTx(tx, actor, "member.custom_field.update", { resource: "member", id: memberId }, { ...meta, fields: target.key });
      return "values";
    case "response":
      await tx.memberFieldResponse.create({ data: { memberId, fieldKey: target.key, state: d.state, originalValue: response!.originalValue, recordedById: actor.userId } });
      await auditTx(tx, actor, "member.field_response.set", { resource: "member", id: memberId }, { ...meta, field: target.key, state: d.state });
      return "responses";
  }
}

// ================================================================ what changed

/**
 * What a version of the form changed from the one before it (13 §4): the
 * version with the next lower number (discarded drafts leave gaps). The
 * first version has nothing to compare with. Configuration only.
 */
export async function getVersionChanges(actor: Actor, number: number) {
  const n = parseInput(z.coerce.number().int().min(1).max(1_000_000), number);
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    if (!holdsAt(grants, "profile-config.edit", ORGANIZATION) && !holdsAt(grants, "profile-config.publish", ORGANIZATION)) fail("FORBIDDEN");
    const version = await db.profileSchemaVersion.findUnique({ where: { number: n }, select: { id: true, number: true, status: true, notes: true, createdAt: true, publishedAt: true } });
    if (!version) fail("NOT_FOUND");
    const previous = await db.profileSchemaVersion.findFirst({ where: { number: { lt: n } }, orderBy: { number: "desc" }, select: { id: true, number: true } });
    const [after, before, roles, stages] = await Promise.all([
      loadConfig(db, { versionId: version.id }),
      previous ? loadConfig(db, { versionId: previous.id }) : null,
      db.role.findMany({ select: { id: true, nameAr: true } }),
      formStages(db),
    ]);
    return {
      number: version.number,
      status: version.status,
      notes: version.notes,
      createdAt: version.createdAt,
      publishedAt: version.publishedAt,
      previous: previous?.number ?? null,
      sections: before && after ? configChanges(before, after, { roles, stages }) : [],
    };
  });
}
