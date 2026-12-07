"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Loader2 } from "lucide-react";
import { useToast } from "../ToastProvider";
import { buttonClass } from "../_registry/buttons";
import type { ActionResult } from "../_registry/types";

type Issued = { token: string; purpose: "INVITE" | "RESET"; expiresAt: string };

/**
 * Issues a one-time link and shows it ONCE, to be copied and sent to the
 * person (WhatsApp, a message…). The token sits after "#", so it never
 * reaches a server log; reloading the page doesn't show it again.
 */
export default function IssueLink({
  action,
  label,
}: {
  action: () => Promise<ActionResult<Issued>>;
  label: string;
}) {
  const router = useRouter();
  const { showError, showSuccess } = useToast();
  const [pending, start] = useTransition();
  const [issued, setIssued] = useState<(Issued & { url: string }) | null>(null);
  const [copied, setCopied] = useState(false);

  return (
    <div className="space-y-3">
      <button
        type="button"
        disabled={pending}
        className={buttonClass("primary")}
        onClick={() =>
          start(async () => {
            try {
              const result = await action();
              if (!result.ok) {
                showError(result.error);
                return;
              }
              setCopied(false);
              setIssued({ ...result.data, url: `${window.location.origin}/activate#${result.data.token}` });
              showSuccess("أُصدر الرابط. انسخه وأرسله إلى صاحب الحساب.");
              router.refresh();
            } catch {
              showError("تعذّر الاتصال بالخادم. تحقّق من الإنترنت ثم أعد المحاولة.");
            }
          })
        }
      >
        {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {label}
      </button>

      {issued && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm">
          <p className="font-semibold text-emerald-800">
            الرابط صالح مرّة واحدة لمدّة 24 ساعة. لن يظهر مرّة أخرى: انسخه الآن.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code dir="ltr" className="block max-w-full flex-1 overflow-x-auto rounded-lg bg-white px-3 py-2 text-xs text-brand-ink">
              {issued.url}
            </code>
            <button
              type="button"
              className={buttonClass("secondary")}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(issued.url);
                  setCopied(true);
                } catch {
                  showError("تعذّر النسخ تلقائيًا. حدّد الرابط وانسخه يدويًا.");
                }
              }}
            >
              {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
              {copied ? "نُسخ" : "نسخ"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
