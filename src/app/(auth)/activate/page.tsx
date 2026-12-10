import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import Logo from "@/components/ui/Logo";
import { SITE_URL } from "@/lib/site";
import ActivateForm from "./ActivateForm";

export const metadata: Metadata = {
  title: "اختيار كلمة المرور — بوابة إدارة الفوج",
  robots: { index: false, follow: false },
  // The page carries a one-time token in its address: never send it as a referrer.
  referrer: "no-referrer",
};

/** Where a one-time link (invitation or password reset) lands. The page itself holds no data. */
export default function ActivatePage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-brand-cream px-5 py-10 sm:px-8">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo size={64} />
          <p className="mt-3 font-display text-lg font-bold text-brand-purple">فوج روضة الفيحاء</p>
        </div>
        <h1 className="font-display text-2xl font-bold text-brand-ink">اختيار كلمة المرور</h1>
        <p className="mt-2 text-sm leading-6 text-brand-ink/65">
          اختر كلمة مرور لحسابك في بوابة الفوج. الرابط صالح مرّة واحدة لمدّة 24 ساعة من إصداره.
        </p>
        <ActivateForm />
        <Link
          href={SITE_URL}
          className="mt-8 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-turquoise-dark hover:underline"
        >
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
          العودة إلى الموقع
        </Link>
      </div>
    </div>
  );
}
