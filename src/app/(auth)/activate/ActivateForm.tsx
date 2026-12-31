"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { CircleAlert, CircleCheck, Loader2 } from "lucide-react";
import { authError, authInput, authLabel, authSubmit } from "@/app/_mis/auth-ui";
import { activateAction } from "./actions";

/**
 * Reads the one-time token from the address after "#" (never sent to the
 * server with the page request), then removes it from the address bar and
 * the browser history. The token goes to the server only with the form.
 */
export default function ActivateForm() {
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ username: string; memberCode: string | null } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    const value = window.location.hash.replace(/^#/, "");
    setToken(value);
    if (value) window.history.replaceState(null, "", window.location.pathname);
  }, []);

  if (token === null) return <div className="mt-7 h-64 animate-pulse rounded-2xl bg-surface" />;

  if (done) {
    return (
      <div className="sheet mt-7 space-y-4 p-5 sm:p-7">
        <p className="flex items-center gap-2 font-bold text-ok">
          <CircleCheck className="h-5 w-5" aria-hidden="true" />
          حُفظت كلمة المرور.
        </p>
        <p className="text-sm leading-7 text-brand-ink/75">
          ادخل الآن باسم المستخدم <strong dir="ltr">{done.username}</strong>
          {done.memberCode && (
            <>
              {" "}
              أو برقم عضويتك <strong dir="ltr">{done.memberCode}</strong>
            </>
          )}
          ، وكلمة المرور التي اخترتها.
        </p>
        <Link href="/login" className={authSubmit}>
          تسجيل الدخول
        </Link>
      </div>
    );
  }

  if (!token) {
    return (
      <p role="alert" className={`${authError} mt-7`}>
        <CircleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        الرابط ناقص. افتح الرابط كما وصلك كاملًا، أو اطلب رابطًا جديدًا من مسؤول الحسابات في الفوج.
      </p>
    );
  }

  return (
    <form
      noValidate
      className="sheet mt-7 space-y-5 p-5 sm:p-7"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const password = String(form.get("password") ?? "");
        const confirm = String(form.get("confirm") ?? "");
        if (password.length < 12) {
          setError("يجب أن تتكوّن كلمة المرور من 12 حرفًا على الأقل.");
          return;
        }
        setError(null);
        start(async () => {
          try {
            const result = await activateAction(token, password, confirm);
            if (result.ok) setDone({ username: result.username, memberCode: result.memberCode });
            else setError(result.error);
          } catch {
            setError("تعذّر الاتصال بالخادم. تحقّق من الإنترنت ثم أعد المحاولة.");
          }
        });
      }}
    >
      <div>
        <label htmlFor="activate-password" className={authLabel}>
          كلمة المرور الجديدة
        </label>
        <input id="activate-password" name="password" type="password" autoComplete="new-password" dir="ltr" required minLength={12} disabled={pending} className={authInput} />
        <p className="mt-1.5 text-xs leading-5 text-brand-ink/65">12 حرفًا على الأقل؛ يسهل تذكّر عدّة كلمات متتالية.</p>
      </div>
      <div>
        <label htmlFor="activate-confirm" className={authLabel}>
          تأكيد كلمة المرور
        </label>
        <input id="activate-confirm" name="confirm" type="password" autoComplete="new-password" dir="ltr" required minLength={12} disabled={pending} className={authInput} />
      </div>
      {error && (
        <p role="alert" className={authError}>
          <CircleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className={authSubmit}>
        {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        حفظ كلمة المرور
      </button>
    </form>
  );
}
