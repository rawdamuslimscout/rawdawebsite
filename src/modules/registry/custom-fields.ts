import { z } from "zod";
import type { DocumentStatus, Prisma, Sensitivity } from "@prisma/client";
import { evaluate, resolveTarget, type Checkable, type Grants, type ResolvedTarget } from "@/modules/access";
import { actorGrants, authorize, type Actor } from "./access";
import { auditTx, idSchema, inTransaction, parseInput, read as readScreen, type Tx } from "./common";
import { askedFields, CORE_CONDITION_SOURCES, liveFields, type ConfigField, type ProfileConfig } from "./config";
import { conditionHolds, type LiveRules } from "./conditions";
import type { FileFieldState } from "./document-rules";
import { fail } from "./errors";
import { answerOf, defaultAnswer, FieldValueError, parseFieldValue, shownFields, type StoredValue } from "./field-values";
import { currentFieldDocuments, documentsOf, fieldStateOf } from "./file-fields";
import { loadMemberConfig } from "./member-config";
import { loadMember, memberTarget } from "./placement";

/**
 * Custom fields (increment 4d): the troop's own fields, stored in
 * CustomFieldValue. Reading a field needs its sensitivity's read permission,
 * changing it the write permission (health: those of the member's file, as
 * HEALTH_FOLLOWS says, 14b); a field with access rules is further limited to those roles,
 * whose grant must itself cover the member (rules only narrow, 03 §7). A
 * field is shown only while its conditions hold; the server evaluates them
 * again and ignores values sent for hidden fields. A file field (increment
 * 5b, the identity PDF included) shows its current documents' state; its
 * documents are uploaded on the documents page. Since 13b a form shows and
 * hides its fields while it is filled, and starts a field with no value nor
 * explicit answer with its default, stored only when the form is saved.
 */

export const CLASS_READ: Record<Sensitivity, Checkable> = {
  GENERAL: "members.read",
  PERSONAL: "members.personal.read",
  RESTRICTED: "members.restricted.read",
  HEALTH: "members.health.read",
};
export const CLASS_WRITE: Record<Sensitivity, Checkable> = {
  GENERAL: "members.write",
  PERSONAL: "members.personal.write",
  RESTRICTED: "members.restricted.write",
  HEALTH: "members.health.write",
};

/** Whether the reader may view / edit this field of this member. */
export function fieldAccess(grants: Grants, target: ResolvedTarget, field: Pick<ConfigField, "sensitivity" | "accessRules">, access: "VIEW" | "EDIT"): boolean {
  const through = (permission: Checkable, kind: "VIEW" | "EDIT") => {
    const roles = field.accessRules.filter((r) => r.access === kind).map((r) => r.roleId);
    const usable = roles.length ? { ...grants, grants: grants.grants.filter((g) => roles.includes(g.roleId)) } : grants;
    return evaluate(usable, permission, target);
  };
  const view = through(CLASS_READ[field.sensitivity], "VIEW");
  return access === "VIEW" ? view : view && through(CLASS_WRITE[field.sensitivity], "EDIT");
}

type StoredRow = {
  fieldId: string;
  valueText: string | null;
  valueNumber: Prisma.Decimal | null;
  valueDate: Date | null;
  valueDateTime: Date | null;
  valueAnswer: string | null;
  options: { option: { key: string } }[];
};

async function storedValues(db: Tx, memberId: string, fieldIds: string[]) {
  const rows: StoredRow[] = fieldIds.length
    ? await db.customFieldValue.findMany({
        where: { memberId, fieldId: { in: fieldIds } },
        select: {
          fieldId: true,
          valueText: true,
          valueNumber: true,
          valueDate: true,
          valueDateTime: true,
          valueAnswer: true,
          options: { select: { option: { select: { key: true } } } },
        },
      })
    : [];
  return new Map(rows.map((r) => [r.fieldId, { ...r, optionKeys: r.options.map((o) => o.option.key) }]));
}

/**
 * The answers every condition may read: custom values, and the core fields
 * that may be condition sources. Internal: never returned as such.
 */
export async function loadAnswers(db: Tx, memberId: string, config: ProfileConfig) {
  const custom = config.fields.filter((f) => f.source === "CUSTOM");
  const [stored, core] = await Promise.all([
    storedValues(db, memberId, custom.map((f) => f.id)),
    db.member.findUniqueOrThrow({ where: { id: memberId }, select: { gender: true, maritalStatus: true, isEmployed: true } }),
  ]);
  const answers = new Map<string, string[]>();
  for (const f of custom) answers.set(f.key, answerOf(stored.get(f.id) ?? null));
  answers.set("member.gender", core.gender ? [core.gender] : []);
  answers.set("member.maritalStatus", core.maritalStatus ? [core.maritalStatus] : []);
  answers.set("member.isEmployed", [core.isEmployed]);
  return { answers, stored };
}

export type CustomFieldView = {
  key: string;
  labelAr: string;
  helpAr: string;
  dataType: ConfigField["dataType"];
  displayAs: string | null;
  isRequired: boolean;
  isEnabled: boolean;
  options: { key: string; labelAr: string; isActive: boolean }[];
  /** The stored value as the form shows it: text, or the selected option keys. */
  value: string[];
  canEdit: boolean;
  limits: { minNumber: string | null; maxNumber: string | null; minLength: number | null; maxLength: number | null };
  /** File fields: the state of their current documents, and those the reader may see (no title or file name). */
  file: { state: FileFieldState; documents: { status: DocumentStatus; uploadedAt: Date; expiresOn: Date | null }[] } | null;
  /** What the form's input starts with (13b): the stored value, else the field's default unless the member has an explicit answer. */
  input: string[];
  /** The input starts with the default, not a stored value. */
  prefilled: boolean;
  /** Not asked of this member (outside the field's or its section's categories, 13c): its stored value, read only. */
  outside: boolean;
};

/**
 * A section's form of custom fields (13b): every field the reader may change,
 * shown or hidden by its conditions, and the rules the browser follows to show
 * them while the form is filled. A condition on a source outside the form is
 * decided here, from the stored answers: no other answer reaches the browser.
 */
export type CustomForm = { fields: (CustomFieldView & { shown: boolean })[]; rules: LiveRules };

/**
 * The custom fields of some sections that the reader may see, with their
 * values. Hidden by a condition: not listed. `withDisabled` adds the values
 * kept for fields since disabled (read-only), for the registry's own view.
 * `form`: the section's form for the fields the reader may change (13b).
 */
export async function loadCustomBlocks(db: Tx, grants: Grants, memberId: string, sectionKeys: readonly string[], options: { withDisabled?: boolean; config?: ProfileConfig } = {}) {
  // The member's view of the form (13c): the caller's, or read here.
  const config = options.config ?? (await loadMemberConfig(db, memberId));
  const target = await resolveTarget(db, memberTarget(memberId));
  if (!target) fail("MEMBER_NOT_FOUND");
  const live = new Set(liveFields(config).map((f) => f.key));
  const { answers, stored } = await loadAnswers(db, memberId, config);
  const shown = shownFields(askedFields(config), answers);
  const blocks: Record<string, { fields: CustomFieldView[]; disabled: CustomFieldView[]; form: CustomForm | null }> = {};
  for (const key of sectionKeys) blocks[key] = { fields: [], disabled: [], form: null };
  const isFile = (f: ConfigField) => f.dataType === "FILE";
  const documents = config.fields.some((f) => isFile(f) && blocks[f.sectionKey]) ? await currentFieldDocuments(db, memberId) : [];
  // An explicit answer («غير معروف», «لا ينطبق») is an answer: no default over it.
  const customKeys = config.fields.filter((f) => f.source === "CUSTOM" && blocks[f.sectionKey]).map((f) => f.key);
  const explicit = new Set(
    customKeys.length ? (await db.memberFieldResponse.findMany({ where: { memberId, fieldKey: { in: customKeys } }, select: { fieldKey: true } })).map((r) => r.fieldKey) : [],
  );
  const editable: Record<string, { field: ConfigField; view: CustomFieldView }[]> = {};
  for (const field of config.fields) {
    if ((field.source !== "CUSTOM" && !isFile(field)) || !blocks[field.sectionKey] || !fieldAccess(grants, target, field, "VIEW")) continue;
    const value = isFile(field) ? [] : answerOf(stored.get(field.id) ?? null);
    const input = value.length || isFile(field) || explicit.has(field.key) ? value : defaultAnswer(field);
    const view: CustomFieldView = {
      key: field.key,
      labelAr: field.labelAr,
      helpAr: field.helpAr,
      dataType: field.dataType,
      displayAs: field.displayAs,
      isRequired: field.isRequired,
      isEnabled: live.has(field.key),
      options: field.options.filter((o) => o.isActive || value.includes(o.key)).map((o) => ({ key: o.key, labelAr: o.labelAr, isActive: o.isActive })),
      value,
      canEdit: !isFile(field) && live.has(field.key) && fieldAccess(grants, target, field, "EDIT"),
      limits: { minNumber: field.minNumber, maxNumber: field.maxNumber, minLength: field.minLength, maxLength: field.maxLength },
      file: isFile(field)
        ? {
            state: fieldStateOf(documents, field).state,
            // Each document is listed only to readers of its own class.
            documents: documentsOf(documents, field.id)
              .filter((d) => evaluate(grants, CLASS_READ[d.sensitivity], target))
              .map((d) => ({ status: d.reviewStatus, uploadedAt: d.uploadedAt, expiresOn: d.expiresOn })),
          }
        : null,
      input,
      prefilled: !value.length && input.length > 0,
      outside: !!field.outside,
    };
    if (live.has(field.key)) {
      if (shown.has(field.key)) blocks[field.sectionKey].fields.push(view);
      if (view.canEdit) (editable[field.sectionKey] ??= []).push({ field, view });
    } else if (field.outside && (value.length || view.file?.documents.length)) {
      // Not asked of this member (13c): what is stored stays, read only, where it was.
      blocks[field.sectionKey].fields.push({ ...view, input: [], prefilled: false });
    } else if (options.withDisabled && value.length) {
      blocks[field.sectionKey].disabled.push(view);
    }
  }
  for (const [sectionKey, inForm] of Object.entries(editable)) blocks[sectionKey].form = customForm(config, answers, inForm);
  return blocks;
}

/**
 * One section's form (13b): its fields start with their inputs; a condition on
 * one of them is followed live, one on any other source is decided now, with
 * the stored answers and the form's starting inputs (the same rule as
 * shownFields, which the server applies again on saving).
 */
function customForm(config: ProfileConfig, answers: ReadonlyMap<string, readonly string[]>, inForm: { field: ConfigField; view: CustomFieldView }[]): CustomForm {
  const keys = new Set(inForm.map((f) => f.field.key));
  const start = new Map(answers);
  for (const { field, view } of inForm) start.set(field.key, view.input);
  const shown = shownFields(askedFields(config), start);
  // A source the configuration doesn't know is an official one shown to all; one not asked counts as unanswered.
  const known = new Set(config.fields.map((f) => f.key));
  const sourceShown = (key: string) => !known.has(key) || shown.has(key);
  const rules: LiveRules = {};
  for (const { field } of inForm) {
    const outside = field.conditions.filter((c) => !keys.has(c.dependsOnKey));
    rules[field.key] = {
      fixed: outside.every((c) => conditionHolds(c.operator, c.values, sourceShown(c.dependsOnKey) ? (start.get(c.dependsOnKey) ?? []) : [])),
      live: field.conditions.filter((c) => keys.has(c.dependsOnKey)).map((c) => ({ source: c.dependsOnKey, operator: c.operator, values: [...c.values] })),
    };
  }
  return { fields: inForm.map(({ field, view }) => ({ ...view, shown: shown.has(field.key) })), rules };
}

const setInput = z.object({
  memberId: idSchema,
  sectionKey: z.string().trim().min(1).max(41),
  /** Field key → submitted value ("" clears; selects: option keys). */
  values: z.record(z.string().max(80), z.union([z.string().max(2000), z.array(z.string().max(80)).max(50)])),
});

/**
 * Saves the custom fields of one section of a member. Each field needs its
 * edit access; a field hidden by its conditions (with the values sent
 * alongside) is ignored; a value that doesn't fit its type is refused with
 * the field named. Audited by field key, never by value.
 */
export async function setCustomFieldValues(actor: Actor, input: z.input<typeof setInput>) {
  const data = parseInput(setInput, input);
  return inTransaction(async (tx) => {
    await loadMember(tx, data.memberId);
    const grants = await actorGrants(tx, actor);
    const target = await resolveTarget(tx, memberTarget(data.memberId));
    if (!target) fail("MEMBER_NOT_FOUND");
    // The form as this member is asked it (13c): a field outside their categories is ignored, as a hidden one is.
    const config = await loadMemberConfig(tx, data.memberId);
    const section = config.sections.find((s) => s.key === data.sectionKey && s.isEnabled);
    if (!section) fail(config.sections.some((s) => s.key === data.sectionKey && s.outside) ? "FIELD_NOT_ASKED" : "INVALID_INPUT", { fields: ["sectionKey"] });
    const outside = new Set(config.fields.filter((f) => f.outside).map((f) => f.key));
    const submitted = Object.keys(data.values).filter((k) => !outside.has(k));
    if (liveFields(config).some((f) => f.dataType === "FILE" && submitted.includes(f.key))) fail("FILE_FIELD_NOT_A_VALUE");
    const fields = liveFields(config).filter((f) => f.source === "CUSTOM" && f.dataType !== "FILE" && f.sectionKey === section.key);
    const unknown = submitted.filter((k) => !fields.some((f) => f.key === k));
    if (unknown.length) fail("INVALID_INPUT", { fields: unknown });
    const editable = fields.filter((f) => submitted.includes(f.key));
    if (!editable.length) return { changed: [] as string[] };
    if (editable.some((f) => !fieldAccess(grants, target, f, "EDIT"))) fail("FORBIDDEN");

    // Parse first, then decide what is shown with the new answers.
    const { answers, stored } = await loadAnswers(tx, data.memberId, config);
    const parsed = new Map<string, StoredValue>();
    for (const f of editable) {
      try {
        parsed.set(f.key, parseFieldValue(f, data.values[f.key], stored.get(f.id)?.optionKeys ?? []));
      } catch (err) {
        if (err instanceof FieldValueError) fail("FIELD_VALUE_INVALID", { fields: [err.fieldKey], message: `قيمة غير صالحة في «${f.labelAr}».` });
        throw err;
      }
    }
    const next = new Map(answers);
    for (const [key, value] of parsed) {
      next.set(key, value.column === "options" ? value.value : value.value === null ? [] : [String(value.value instanceof Date ? value.value.toISOString() : value.value)]);
    }
    const shown = shownFields(askedFields(config), next);

    const changed: string[] = [];
    for (const f of editable) {
      if (!shown.has(f.key)) continue; // hidden by its conditions: its stored value is kept, the submitted one ignored
      const value = parsed.get(f.key)!;
      const was = answerOf(stored.get(f.id) ?? null);
      const now = await storeCustomValue(tx, actor, data.memberId, f, value);
      if (JSON.stringify([...was].sort()) !== JSON.stringify([...now].sort())) changed.push(f.key);
    }
    if (changed.length) {
      await auditTx(tx, actor, "member.custom_field.update", { resource: "member", id: data.memberId }, { section: section.key, fields: changed.join(",") });
    }
    return { changed };
  });
}

/**
 * Stores a member's value of a custom field, already parsed for it: the value
 * row (one per member and field, never deleted) and its chosen options.
 * Returns the stored answers. The caller checks access and audits (a form's
 * save, a conversion's transfer, 13d).
 */
export async function storeCustomValue(tx: Tx, actor: Actor, memberId: string, field: ConfigField, value: StoredValue): Promise<string[]> {
  const columns = { valueText: null, valueNumber: null, valueDate: null, valueDateTime: null, valueAnswer: null } as Record<string, unknown>;
  if (value.column !== "options") columns[value.column] = value.value;
  const row = await tx.customFieldValue.upsert({
    where: { memberId_fieldId: { memberId, fieldId: field.id } },
    create: { ...(columns as Prisma.CustomFieldValueUncheckedCreateInput), memberId, fieldId: field.id, updatedById: actor.userId },
    update: { ...(columns as Prisma.CustomFieldValueUncheckedUpdateInput), updatedById: actor.userId },
    select: { id: true },
  });
  if (value.column !== "options") return answerOf({ ...(columns as Omit<Parameters<typeof answerOf>[0] & object, "optionKeys">), optionKeys: [] });
  const wanted = field.options.filter((o) => value.value.includes(o.key)).map((o) => o.id);
  await tx.customFieldValueOption.deleteMany({ where: { valueId: row.id, optionId: { notIn: wanted } } });
  for (const optionId of wanted) {
    await tx.customFieldValueOption.upsert({
      where: { valueId_optionId: { valueId: row.id, optionId } },
      create: { valueId: row.id, fieldId: field.id, optionId },
      update: {},
    });
  }
  return value.value;
}

/**
 * The troop's own fields a member reads of themselves on حسابي (13b, 13 §2.3):
 * general and personal ones without access rules (a field limited to some
 * roles is not the member's to read), not files, never in the health section,
 * shown by their conditions. Read only, with the stored values (never a
 * default). By section, in the published order.
 */
export async function ownCustomFields(db: Tx, memberId: string, config: ProfileConfig) {
  const live = liveFields(config);
  const { answers } = await loadAnswers(db, memberId, config);
  const shown = shownFields(askedFields(config), answers);
  const readable = live.filter(
    (f) =>
      f.source === "CUSTOM" &&
      f.dataType !== "FILE" &&
      (f.sensitivity === "GENERAL" || f.sensitivity === "PERSONAL") &&
      f.accessRules.length === 0 &&
      f.sectionKey !== "health" &&
      shown.has(f.key),
  );
  const view = (f: ConfigField): CustomFieldView => {
    const value = answers.get(f.key) ?? [];
    return {
      key: f.key,
      labelAr: f.labelAr,
      helpAr: f.helpAr,
      dataType: f.dataType,
      displayAs: f.displayAs,
      isRequired: f.isRequired,
      isEnabled: true,
      options: f.options.filter((o) => value.includes(o.key)).map((o) => ({ key: o.key, labelAr: o.labelAr, isActive: o.isActive })),
      value: [...value],
      canEdit: false,
      limits: { minNumber: null, maxNumber: null, minLength: null, maxLength: null },
      file: null,
      input: [],
      prefilled: false,
      outside: false,
    };
  };
  return config.sections
    .filter((s) => s.isEnabled)
    .map((s) => ({ key: s.key, labelAr: s.labelAr, fields: readable.filter((f) => f.sectionKey === s.key).map(view) }))
    .filter((s) => s.fields.length);
}

/** The condition sources a field may use (for the builder): core sources and custom fields. */
export const coreConditionSources = () => Object.keys(CORE_CONDITION_SOURCES);

/**
 * The page of the sections the troop added (increment 4d), and the values
 * kept for fields since disabled, in every section: each visible to the
 * reader under the field's own access. Needs members.read on the member.
 */
export async function getMemberExtraScreen(actor: Actor, memberId: string) {
  const id = parseInput(idSchema, memberId);
  return readScreen(async (db) => {
    const head = await db.member.findUnique({ where: { id }, select: { id: true, memberCode: true, fullName: true } });
    if (!head) fail("MEMBER_NOT_FOUND");
    const grants = await authorizeRead(db, actor, id);
    // The member's view (13c): a section of the troop's own outside their categories shows only what it holds, read only.
    const config = await loadMemberConfig(db, id);
    const sections = config.sections.filter((s) => (s.isEnabled || s.outside) && !s.isCore);
    // Health values never appear here: they stay on the health page, where reading them is audited.
    const keys = config.sections.filter((s) => s.key !== "health").map((s) => s.key);
    const blocks = await loadCustomBlocks(db, grants, id, keys, { withDisabled: true, config });
    const target = await resolveTarget(db, memberTarget(id));
    const may = (p: Checkable) => !!target && evaluate(grants, p, target);
    return {
      member: head,
      sections: sections
        .map((s) => ({ key: s.key, labelAr: s.labelAr, descriptionAr: s.descriptionAr, asked: !s.outside, ...blocks[s.key] }))
        .filter((s) => s.fields.length),
      disabled: config.sections
        .filter((s) => s.key !== "health" && blocks[s.key]?.disabled.length)
        .map((s) => ({ key: s.key, labelAr: s.labelAr, fields: blocks[s.key].disabled })),
      can: { viewProfile: may("members.personal.read") || may("members.restricted.read"), viewHealth: may("members.health.read") },
    };
  });
}

const authorizeRead = (db: Tx, actor: Actor, memberId: string) => authorize(db, actor, "members.read", memberTarget(memberId));
