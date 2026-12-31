"use client";

import { useRef, useTransition } from "react";
import { signOut } from "next-auth/react";
import { Loader2 } from "lucide-react";
import { useToast } from "../ToastProvider";
import { buttonClass } from "../_registry/buttons";
import { changePasswordAction } from "./actions";

const input =
  "w-full rounded-xl border border-brand-purple/15 bg-surface px-3.5 py-2.5 text-left text-base text-brand-ink outline-none focus:border-brand-purple focus:ring-2 focus:ring-brand-purple/10 sm:text-sm";

/** Changing the password ends every session of the account, this one included: sign in again with the new one. */
export default function ChangePasswordForm() {
  const { showError, showSuccess } = useToast();
  const [pending, start] = useTransition();
  const ref = useRef<HTMLFormElement>(null);

  return (
    <form
      ref={ref}
      className="grid max-w-xl gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        start(async () => {
          try {
            const result = await changePasswordAction(form);
            if (!result.ok) {
              showError(result.error);
              return;
            }
            showSuccess("تمّ تغيير كلمة المرور. سجّل الدخول من جديد بكلمة المرور الجديدة.");
            await signOut({ redirect: false });
            window.location.assign("/login");
          } catch {
            showError("تعذّر الاتصال بالخادم. تحقّق من الإنترنت ثم أعد المحاولة.");
          }
        });
      }}
    >
      <fieldset disabled={pending} className="contents">
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold text-brand-ink/80">كلمة المرور الحالية</span>
          <input name="currentPassword" type="password" autoComplete="current-password" dir="ltr" required className={input} />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold text-brand-ink/80">كلمة المرور الجديدة</span>
          <input name="newPassword" type="password" autoComplete="new-password" dir="ltr" minLength={12} required className={input} />
          <span className="mt-1 block text-xs leading-5 text-brand-ink/60">12 حرفًا على الأقل؛ يسهل تذكّر عدّة كلمات متتالية.</span>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold text-brand-ink/80">تأكيد كلمة المرور الجديدة</span>
          <input name="confirmPassword" type="password" autoComplete="new-password" dir="ltr" minLength={12} required className={input} />
        </label>
        <div>
          <button type="submit" className={buttonClass("primary")}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            تغيير كلمة المرور
          </button>
        </div>
      </fieldset>
    </form>
  );
}
