"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { activateAction } from "./actions";

const inputClass =
  "w-full rounded-xl border border-brand-purple/15 bg-white px-4 py-3 text-left text-sm text-brand-ink outline-none transition-colors focus:border-brand-purple disabled:bg-brand-cream/60";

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

  if (token === null) return <div className="mt-8 h-64 animate-pulse rounded-2xl bg-white" />;

  if (done) {
    return (
      <div className="mt-8 space-y-4 rounded-2xl border border-brand-purple/10 bg-white p-6 shadow-soft">
        <p className="font-semibold text-emerald-700">تمّ حفظ كلمة المرور.</p>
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
        <Link href="/login" className="btn-purple w-full">
          تسجيل الدخول
        </Link>
      </div>
    );
  }

  if (!token) {
    return (
      <p role="alert" className="mt-8 rounded-xl bg-red-50 px-4 py-3 text-sm leading-6 text-red-700">
        الرابط ناقص. افتح الرابط كما وصلك كاملًا، أو اطلب رابطًا جديدًا من مسؤول الحسابات في الفوج.
      </p>
    );
  }

  return (
    <form
      noValidate
      className="mt-8 space-y-5 rounded-2xl border border-brand-purple/10 bg-white p-6 shadow-soft sm:p-7"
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
        <label htmlFor="activate-password" className="mb-1.5 block text-sm font-semibold text-brand-ink/80">
          كلمة المرور الجديدة
        </label>
        <input id="activate-password" name="password" type="password" autoComplete="new-password" dir="ltr" required minLength={12} disabled={pending} className={inputClass} />
        <p className="mt-1 text-xs leading-5 text-brand-ink/55">12 حرفًا على الأقل؛ يسهل تذكّر عدّة كلمات متتالية.</p>
      </div>
      <div>
        <label htmlFor="activate-confirm" className="mb-1.5 block text-sm font-semibold text-brand-ink/80">
          تأكيد كلمة المرور
        </label>
        <input id="activate-confirm" name="confirm" type="password" autoComplete="new-password" dir="ltr" required minLength={12} disabled={pending} className={inputClass} />
      </div>
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm leading-6 text-red-700">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className="btn-purple w-full disabled:cursor-not-allowed disabled:opacity-60">
        {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        حفظ كلمة المرور
      </button>
    </form>
  );
}
