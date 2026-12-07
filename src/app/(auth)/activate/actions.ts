"use server";

import { headers } from "next/headers";
import { friendlyMessage } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";
import { clientIpFromHeaders } from "@/lib/request";
import { audit } from "@/lib/audit";
import { RegistryError, redeemAccountLink } from "@/modules/registry";

export type ActivateResult = { ok: true; username: string; memberCode: string | null } | { ok: false; error: string };

/**
 * Sets a password through a one-time link. Public: the link itself is the
 * credential (256 random bits), and attempts are rate-limited per source.
 * The service answers every bad link the same way.
 */
export async function activateAction(token: string, password: string, confirm: string): Promise<ActivateResult> {
  const h = await headers();
  const ip = clientIpFromHeaders((name) => h.get(name) ?? undefined);
  const limit = await rateLimit(`activate:ip:${ip}`, 10, 15 * 60);
  if (!limit.allowed) {
    await audit({ action: "user.link.blocked", ip, meta: { reason: "rate_limit" } });
    return { ok: false, error: `محاولات كثيرة. انتظر ${Math.ceil(limit.retryAfterSeconds / 60)} دقيقة ثم حاول مجددًا.` };
  }
  if (password !== confirm) return { ok: false, error: "كلمتا المرور غير متطابقتين." };
  try {
    const result = await redeemAccountLink({ token, password });
    return { ok: true, ...result };
  } catch (err) {
    if (err instanceof RegistryError) {
      if (err.code === "LINK_INVALID") await audit({ action: "user.link.invalid", ip });
      return { ok: false, error: err.message };
    }
    console.error("[activate] failed", err instanceof Error ? err.message : err);
    return { ok: false, error: friendlyMessage(err, "تعذّر حفظ كلمة المرور. حاول مجددًا بعد قليل.") };
  }
}
