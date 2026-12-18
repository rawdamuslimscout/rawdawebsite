"use server";

import { setCustomFieldValues } from "@/modules/registry";
import { registryAction } from "../../../_registry/action";
import type { ActionResult } from "../../../_registry/types";

/*
 * Saves the troop's own fields of one section (increment 4d), from whichever
 * member page shows them. The bound keys say which inputs the form may have;
 * «cf-present» which it sent (13b: a field its conditions hide in the browser
 * is disabled, and not sent). The service checks each field's access and
 * conditions on the stored member, and ignores a field hidden by its conditions.
 */

const paths = (memberId: string) =>
  ["", "/profile", "/scouting", "/health", "/extra", "/verification"].map((p) => `/admin/members/${memberId}${p}`);

export async function setCustomValuesAction(memberId: string, sectionKey: string, fields: { key: string; multi: boolean }[], form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    const values: Record<string, string | string[]> = {};
    const present = new Set(form.getAll("cf-present"));
    for (const field of fields) {
      if (!present.has(field.key)) continue;
      const all = form.getAll(`cf:${field.key}`).filter((v): v is string => typeof v === "string");
      values[field.key] = field.multi ? all : (all[0] ?? "");
    }
    await setCustomFieldValues(actor, { memberId, sectionKey, values });
    return undefined;
  }, { revalidate: paths(memberId) });
}
