import { Suspense } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import Logo from "@/components/ui/Logo";
import { SITE_URL } from "@/lib/site";
import LoginForm from "./LoginForm";

export default function LoginPage() {
  return (
    <div className="grid min-h-screen bg-brand-cream lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* Brand panel: the same deep-purple, canvas-textured band as the public site's headers. */}
      <section
        aria-hidden="true"
        className="texture-canvas relative hidden overflow-hidden bg-brand-purple-dark lg:flex lg:flex-col lg:justify-between lg:p-12"
      >
        <div className="absolute -left-24 -top-24 h-72 w-72 rounded-full bg-brand-purple-light/25 blur-3xl" />
        <div className="absolute -bottom-32 right-0 h-80 w-80 rounded-full bg-brand-turquoise/15 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <Logo size={56} alt="" />
          <div>
            <p className="font-display text-xl font-bold text-white">فوج روضة الفيحاء</p>
            <p className="text-sm text-white/70">جمعية الكشاف المسلم في لبنان — مفوضية الشمال</p>
          </div>
        </div>
        <div className="relative max-w-md">
          <p className="font-display text-3xl font-bold leading-snug text-white">
            بوابة إدارة الفوج
          </p>
          <p className="mt-4 text-base leading-8 text-white/75">
            سجلّ الأعضاء والوحدات والتكليفات الكشفية، وإدارة محتوى الموقع، في مكان واحد آمن.
          </p>
          <div className="mt-8 h-1 w-16 rounded-full bg-brand-yellow" />
        </div>
        <p className="relative text-xs text-white/50">الدخول لقادة الفوج ومسؤوليه وأعضائه الذين فُعّلت حساباتهم.</p>
      </section>

      <section className="flex items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex flex-col items-center text-center lg:hidden">
            <Logo size={64} />
            <p className="mt-3 font-display text-lg font-bold text-brand-purple">فوج روضة الفيحاء</p>
          </div>
          <h1 className="font-display text-2xl font-bold text-brand-ink">تسجيل الدخول</h1>
          <p className="mt-2 text-sm leading-6 text-brand-ink/65">
            أدخل اسم المستخدم أو رقم العضوية، وكلمة المرور الخاصّة بحسابك.
          </p>
          <Suspense fallback={<div className="mt-8 h-64 animate-pulse rounded-2xl bg-white" />}>
            <LoginForm />
          </Suspense>
          <Link
            href={SITE_URL}
            className="mt-8 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-turquoise-dark hover:underline"
          >
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
            العودة إلى الموقع
          </Link>
        </div>
      </section>
    </div>
  );
}
