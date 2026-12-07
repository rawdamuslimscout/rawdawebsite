"use server";

import { rateLimit } from "@/lib/rate-limit";
import { changeOwnPassword } from "@/modules/registry";
import { registryAction, text } from "../_registry/action";
import type { ActionResult } from "../_registry/types";

const TOO_MANY = "محاولات كثيرة لتغيير كلمة المرور. انتظر ربع ساعة ثم أعد المحاولة.";

/** Changes the signed-in user's own password (the current one is required); every session ends. */
export async function changePasswordAction(form: FormData): Promise<ActionResult<undefined>> {
  return registryAction(async (actor) => {
    const limit = await rateLimit(`password:change:${actor.userId}`, 5, 15 * 60);
    if (!limit.allowed) throw new Error(TOO_MANY);
    if (text(form, "newPassword") !== text(form, "confirmPassword")) throw new Error("كلمتا المرور الجديدتان غير متطابقتين.");
    await changeOwnPassword(actor, { currentPassword: text(form, "currentPassword"), newPassword: text(form, "newPassword") });
    return undefined;
  });
}
