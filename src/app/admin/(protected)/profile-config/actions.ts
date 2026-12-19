"use server";

import {
  addMissingCoreFields,
  addOption,
  convertField,
  convertValues,
  createField,
  createSection,
  discardDraft,
  publishDraft,
  setAccessRules,
  setCategories,
  setConditions,
  setDraftNotes,
  startDraft,
  updateField,
  updateOption,
  updateSection,
} from "@/modules/registry";
import { registryAction, text } from "../_registry/action";
import type { ActionResult } from "../_registry/types";

/*
 * Form-builder actions (increment 4d). Every change goes to the draft; the
 * services check profile-config.edit (publishing: profile-config.publish,
 * restricted and health fields: roles.manage) and the database refuses any
 * change to a published version. Bound ids only name what the page shows.
 */

const PATHS = ["/admin/profile-config", "/admin/profile-config/preview", "/admin/profile-config/publish"];
const checked = (form: FormData, name: string) => form.get(name) === "on";
const orNull = (form: FormData, name: string) => text(form, name).trim() || null;
const numberOrUndefined = (form: FormData, name: string) => (text(form, name).trim() === "" ? undefined : Number(text(form, name)));

type Sensitivity = "GENERAL" | "PERSONAL" | "RESTRICTED" | "HEALTH";
type DataType = "TEXT";
type FileCategory = "SCOUTING_DEGREE";

export async function startDraftAction(): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await startDraft(actor);
    return undefined;
  }, { revalidate: PATHS });
}

export async function addMissingCoreFieldsAction(): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await addMissingCoreFields(actor);
    return undefined;
  }, { revalidate: PATHS });
}

export async function discardDraftAction(): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await discardDraft(actor);
    return undefined;
  }, { revalidate: PATHS });
}

export async function setDraftNotesAction(form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await setDraftNotes(actor, { notes: text(form, "notes") });
    return undefined;
  }, { revalidate: PATHS });
}

export async function createSectionAction(form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await createSection(actor, { labelAr: text(form, "labelAr"), labelEn: orNull(form, "labelEn"), descriptionAr: text(form, "descriptionAr") });
    return undefined;
  }, { revalidate: PATHS });
}

/** An official section sends no "enabled": it is never disabled (13a). */
export async function updateSectionAction(sectionId: string, core: boolean, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateSection(actor, {
      sectionId,
      labelAr: text(form, "labelAr"),
      labelEn: orNull(form, "labelEn"),
      descriptionAr: text(form, "descriptionAr"),
      order: numberOrUndefined(form, "order"),
      isEnabled: core ? undefined : checked(form, "isEnabled"),
    });
    return undefined;
  }, { revalidate: PATHS });
}

export async function createFieldAction(sectionId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await createField(actor, {
      sectionId,
      keyName: text(form, "keyName").trim() || undefined,
      dataType: text(form, "dataType") as DataType,
      // Sent with every type; the service requires it for a file field and refuses it otherwise.
      documentCategory: text(form, "dataType") === "FILE" ? ((text(form, "documentCategory") || undefined) as FileCategory | undefined) : undefined,
      labelAr: text(form, "labelAr"),
      labelEn: orNull(form, "labelEn"),
      helpAr: text(form, "helpAr"),
      isRequired: checked(form, "isRequired"),
      sensitivity: (text(form, "sensitivity") || undefined) as Sensitivity | undefined,
    });
    return undefined;
  }, { revalidate: PATHS });
}

/** Core fields send their name, order and rule (and whether they are asked, when they may be hidden: 13a); custom fields every property. */
export async function updateFieldAction(fieldId: string, core: boolean, hideable: boolean, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    const rule = {
      fieldId,
      labelAr: text(form, "labelAr"),
      labelEn: orNull(form, "labelEn"),
      order: numberOrUndefined(form, "order"),
      isRequired: checked(form, "isRequired"),
      allowUnknown: checked(form, "allowUnknown"),
      allowNotApplicable: checked(form, "allowNotApplicable"),
      helpAr: text(form, "helpAr"),
    };
    await updateField(
      actor,
      core
        ? { ...rule, isEnabled: hideable ? checked(form, "isEnabled") : undefined }
        : {
            ...rule,
            isEnabled: checked(form, "isEnabled"),
            displayAs: (orNull(form, "displayAs") as "select" | null) ?? undefined,
            minNumber: form.has("minNumber") ? orNull(form, "minNumber") : undefined,
            maxNumber: form.has("maxNumber") ? orNull(form, "maxNumber") : undefined,
            minLength: form.has("minLength") ? (orNull(form, "minLength") === null ? null : Number(text(form, "minLength"))) : undefined,
            maxLength: form.has("maxLength") ? (orNull(form, "maxLength") === null ? null : Number(text(form, "maxLength"))) : undefined,
            sensitivity: (text(form, "sensitivity") || undefined) as Sensitivity | undefined,
            isExportable: checked(form, "isExportable"),
            // 13b: the default, when the form had its input (several boxes for a multiple choice).
            defaultValue: form.has("defaultValuePresent") ? defaultOf(form) : undefined,
          },
    );
    return undefined;
  }, { revalidate: PATHS });
}

function defaultOf(form: FormData): string | string[] {
  const all = form.getAll("defaultValue").filter((v): v is string => typeof v === "string");
  return all.length === 1 ? all[0] : all;
}

export async function addOptionAction(fieldId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await addOption(actor, { fieldId, keyName: text(form, "keyName").trim() || undefined, labelAr: text(form, "labelAr"), labelEn: orNull(form, "labelEn") });
    return undefined;
  }, { revalidate: PATHS });
}

export async function updateOptionAction(optionId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateOption(actor, {
      optionId,
      labelAr: text(form, "labelAr"),
      labelEn: orNull(form, "labelEn"),
      order: numberOrUndefined(form, "order"),
      isActive: checked(form, "isActive"),
    });
    return undefined;
  }, { revalidate: PATHS });
}

/** Up to three conditions; a row's values are "source|value" pairs, of which those of its own source count. */
export async function setConditionsAction(fieldId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    const conditions = [0, 1, 2].flatMap((i) => {
      const dependsOnKey = text(form, `source${i}`).trim();
      if (!dependsOnKey) return [];
      const values = form
        .getAll(`values${i}`)
        .filter((v): v is string => typeof v === "string")
        .flatMap((v) => {
          const [source, value] = v.split("|");
          return source === dependsOnKey && value ? [value] : [];
        });
      return [{ dependsOnKey, operator: text(form, `operator${i}`) as "EQUALS", values }];
    });
    await setConditions(actor, { fieldId, conditions });
    return undefined;
  }, { revalidate: PATHS });
}

export async function setAccessRulesAction(fieldId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    const rules = form
      .getAll("rule")
      .filter((v): v is string => typeof v === "string")
      .map((v) => {
        const [roleId, access] = v.split("|");
        return { roleId, access: access as "VIEW" | "EDIT" };
      });
    await setAccessRules(actor, { fieldId, rules });
    return undefined;
  }, { revalidate: PATHS });
}

/** The member categories a section or custom field is asked of (13c): the leaders and stages ticked; none, everyone. */
export async function setCategoriesAction(target: "section" | "field", id: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    const stageIds = form.getAll("stageId").filter((v): v is string => typeof v === "string");
    await setCategories(actor, { ...(target === "section" ? { sectionId: id } : { fieldId: id }), leaders: checked(form, "leaders"), stageIds });
    return undefined;
  }, { revalidate: PATHS });
}

/** 13d, step 1: a new field of the chosen type replaces this one in the draft. Returns its id (the builder shows it). */
export async function convertFieldAction(fieldId: string, dataType: string, form: FormData): Promise<ActionResult<{ id: string }>> {
  return registryAction(async (actor) => {
    const field = await convertField(actor, {
      fieldId,
      dataType: dataType as "TEXT",
      labelAr: text(form, "labelAr"),
      keyName: text(form, "keyName").trim() || undefined,
      optionsFromValues: form.has("optionsFromValuesPresent") ? checked(form, "optionsFromValues") : undefined,
    });
    return { id: field.id };
  }, { revalidate: PATHS });
}

/** 13d, step 2: the members' values moved into the published new field. */
export async function convertValuesAction(fieldId: string): Promise<ActionResult<{ values: number; responses: number; unconvertible: number; skipped: number }>> {
  return registryAction((actor) => convertValues(actor, { fieldId }), { revalidate: [...PATHS, "/admin/members"] });
}

export async function publishDraftAction(form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await publishDraft(actor, { notes: text(form, "notes") });
    return undefined;
  }, { revalidate: [...PATHS, "/admin/members"] });
}
