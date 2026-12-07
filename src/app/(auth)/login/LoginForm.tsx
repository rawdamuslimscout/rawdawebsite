"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { safeCallbackPath } from "@/lib/session-constants";

const inputClass =
  "w-full rounded-xl border border-brand-purple/15 bg-white px-4 py-3 text-sm text-brand-ink outline-none transition-colors focus:border-brand-purple disabled:bg-brand-cream/60";

/** NextAuth reports a rejected password as "CredentialsSignin"; thrown messages (rate limit…) come through as-is. */
function loginErrorMessage(error: string): string {
  if (error === "CredentialsSignin") return "بيانات الدخول غير صحيحة";
  return /[؀-ۿ]/.test(error) && error.length < 200
    ? error
    : "تعذّر تسجيل الدخول. حاول مجددًا بعد قليل.";
}

export default function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const callbackPath = safeCallbackPath(params?.get("callbackUrl"));
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError("الرجاء إدخال اسم المستخدم (أو رقم العضوية) وكلمة المرور");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await signIn("credentials", { redirect: false, username, password });
      if (!res || res.error) {
        setError(loginErrorMessage(res?.error ?? ""));
        return;
      }
      router.replace(callbackPath);
      router.refresh();
    } catch {
      setError("حدث خطأ غير متوقع. تحقق من اتصالك بالإنترنت وحاول مجددًا.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="mt-8 space-y-5 rounded-2xl border border-brand-purple/10 bg-white p-6 shadow-soft sm:p-7"
    >
      <div>
        <label htmlFor="login-username" className="mb-1.5 block text-sm font-semibold text-brand-ink/80">
          اسم المستخدم أو رقم العضوية
        </label>
        <input
          id="login-username"
          type="text"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          required
          autoFocus
          autoComplete="username"
          dir="ltr"
          disabled={loading}
          className={`${inputClass} text-left`}
        />
      </div>
      <div>
        <label htmlFor="login-password" className="mb-1.5 block text-sm font-semibold text-brand-ink/80">
          كلمة المرور
        </label>
        <div className="relative">
          <input
            id="login-password"
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
            dir="ltr"
            disabled={loading}
            className={`${inputClass} pl-11 text-left`}
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
            aria-pressed={showPassword}
            aria-controls="login-password"
            className="absolute left-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-brand-ink/60 hover:text-brand-ink"
          >
            {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm leading-6 text-red-700">
          {error}
        </p>
      )}

      <button type="submit" disabled={loading} className="btn-purple w-full disabled:cursor-not-allowed disabled:opacity-60">
        {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {loading ? "جارٍ الدخول..." : "تسجيل الدخول"}
      </button>
      <p className="text-center text-xs leading-6 text-brand-ink/55">
        يمكن للأعضاء الدخول برقم العضوية (مثل RF-1234-5678). نسيت كلمة المرور؟ اطلب من مسؤول
        الحسابات في الفوج رابطًا لتعيين كلمة مرور جديدة.
      </p>
    </form>
  );
}
