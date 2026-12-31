"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { LogOut, Loader2 } from "lucide-react";
import { useToast } from "./ToastProvider";

export default function LogoutButton({ compact = false, rail = false }: { compact?: boolean; rail?: boolean }) {
  const router = useRouter();
  const { showError } = useToast();
  const [loading, setLoading] = useState(false);

  async function handleLogout() {
    setLoading(true);
    try {
      // NextAuth clears the cookie; its signOut event revokes every session of the account.
      await signOut({ redirect: false });
      router.replace("/login");
      router.refresh();
    } catch {
      showError("تعذّر تسجيل الخروج. تحقق من اتصالك وحاول مجددًا.");
    } finally {
      setLoading(false);
    }
  }

  // On the dark rail: a quiet text button beside «العرض».
  if (rail) {
    return (
      <button
        type="button"
        onClick={handleLogout}
        disabled={loading}
        className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-2 text-xs font-semibold text-side-fg/80 transition-colors hover:bg-white/[0.08] hover:text-white disabled:opacity-60 md:min-h-10"
      >
        {loading ? <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" /> : <LogOut className="h-[18px] w-[18px]" aria-hidden="true" />}
        خروج
      </button>
    );
  }

  if (compact) {
    return (
      <button
        type="button"
        onClick={handleLogout}
        disabled={loading}
        aria-label="تسجيل الخروج"
        className="flex h-9 w-9 items-center justify-center rounded-lg text-brand-ink/70 transition-colors hover:bg-danger-soft hover:text-danger disabled:opacity-60"
      >
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <LogOut className="h-4 w-4" />
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleLogout}
      disabled={loading}
      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-brand-ink/70 transition-colors hover:bg-danger-soft hover:text-danger disabled:cursor-not-allowed disabled:opacity-60"
    >
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <LogOut className="h-4 w-4" />
      )}
      تسجيل الخروج
    </button>
  );
}
