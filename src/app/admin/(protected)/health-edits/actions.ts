"use server";

import { setHealthEdits } from "@/modules/registry";
import { registryAction } from "../_registry/action";
import type { ActionResult } from "../_registry/types";

/** The troop secretary's setting (increment 12a2). `on` is the state asked for, not a toggle: pressing twice changes nothing more. */
export async function setHealthEditsAction(on: boolean): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await setHealthEdits(actor, { on });
    return undefined;
  }, { revalidate: ["/admin/health-edits", "/admin"] });
}
