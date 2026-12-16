"use server";

import { confirmOfficeAccess, setOfficeOptions } from "@/modules/registry";
import { registryAction } from "../_registry/action";
import type { ActionResult } from "../_registry/types";

/*
 * The offices' access (increment 12a). Who may set an office's options or
 * confirm a waiting access, and where, is decided by the services from stored
 * data: the place sent here is only which register to look at.
 */

export async function setOfficeOptionsAction(
  positionId: string,
  place: { unitId?: string; groupId?: string },
  form: FormData,
): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await setOfficeOptions(actor, { positionId, ...place, on: form.getAll("on").map(String) });
    return undefined;
  }, { revalidate: ["/admin/offices"] });
}

export async function confirmOfficeAccessAction(appointmentId: string): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await confirmOfficeAccess(actor, { appointmentId });
    return undefined;
  }, { revalidate: ["/admin/users", "/admin/members", "/admin"] });
}
