"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import { CircleAlert, Eye, EyeOff, Loader2 } from "lucide-react";
import { authError, authInput, authLabel, authSubmit } from "@/app/_mis/auth-ui";
import { safeCallbackPath } from "@/lib/session-constants";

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
      className="sheet mt-7 space-y-5 p-5 sm:p-7"
    >
      <div>
        <label htmlFor="login-username" className={authLabel}>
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
          className={authInput}
          aria-describedby="login-username-hint"
        />
        <p id="login-username-hint" className="mt-1.5 text-xs leading-5 text-brand-ink/65">
          رقم العضوية يُكتب هكذا: <bdi dir="ltr" className="font-semibold">1234-5678</bdi> (دون RF).
        </p>
      </div>
      <div>
        <label htmlFor="login-password" className={authLabel}>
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
            className={`${authInput} pl-14`}
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
            aria-pressed={showPassword}
            aria-controls="login-password"
            className="absolute left-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-brand-ink/65 hover:bg-brand-purple-tint hover:text-brand-purple"
          >
            {showPassword ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className={authError}>
          <CircleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}

      <button type="submit" disabled={loading} className={authSubmit}>
        {loading && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
        {loading ? "جارٍ الدخول..." : "تسجيل الدخول"}
      </button>
      <div className="space-y-1 border-t border-brand-ink/10 pt-4 text-xs leading-6 text-brand-ink/70">
        <p>
          <b className="font-semibold text-brand-ink/90">نسيت كلمة المرور؟</b> اطلب من أمين سرّ الفوج رابطًا لاختيار كلمة جديدة.
        </p>
      </div>
    </form>
  );
}
