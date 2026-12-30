import Link from "next/link";
import { ArrowRight, CalendarCheck, Users, Wallet } from "lucide-react";
import Logo from "@/components/ui/Logo";
import { SITE_URL } from "@/lib/site";
import DisplayMenu from "@/app/_mis/DisplayMenu";
import { readDisplayPrefs } from "@/app/_mis/shell";

const INSIDE = [
  { icon: Users, text: "سجلّ الأعضاء وملفّاتهم" },
  { icon: CalendarCheck, text: "الأنشطة والحضور والشارات" },
  { icon: Wallet, text: "أمانات السرّ والصندوق والتجهيزات" },
];

/**
 * The frame of the sign-in and activation pages: the troop's panel beside
 * the form on wide screens, a short header above it on phones. The display
 * settings are offered here too, before anyone has to read small text.
 */
export default async function AuthFrame({ title, intro, children }: { title: string; intro: string; children: React.ReactNode }) {
  const display = await readDisplayPrefs();
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <section aria-hidden="true" className="relative hidden overflow-hidden bg-side text-side-fg lg:flex lg:flex-col lg:justify-between lg:p-12">
        {/* The troop's emblem, large and faint: the one decoration on the page. */}
        <div className="pointer-events-none absolute -bottom-24 -left-24 h-[30rem] w-[30rem] opacity-[0.07]">
          <Logo responsive alt="" variant="plain" />
        </div>
        <div className="relative flex items-center gap-3.5">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white">
            <Logo size={46} alt="" variant="plain" />
          </span>
          <div>
            <p className="font-display text-xl font-bold text-white">فوج روضة الفيحاء</p>
            <p className="text-sm text-side-fg/70">جمعية الكشاف المسلم في لبنان، مفوضية الشمال</p>
          </div>
        </div>
        <div className="relative max-w-md">
          <div className="h-1 w-14 rounded-full bg-brand-yellow" />
          <p className="mt-5 font-display text-[2.4rem] font-bold leading-[1.25] text-white">بوابة إدارة الفوج</p>
          <ul className="mt-7 space-y-3.5">
            {INSIDE.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-base text-side-fg/85">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-brand-yellow">
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-sm text-side-fg/60">الدخول لقادة الفوج ومسؤوليه، ولأعضائه الذين فُعّلت حساباتهم.</p>
      </section>

      <section className="flex min-h-screen flex-col px-5 pb-10 pt-4 sm:px-8">
        <div className="flex items-center justify-between gap-3">
          <Link
            href={SITE_URL}
            className="-mr-2 inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2 text-sm font-semibold text-brand-ink/70 transition-colors hover:bg-brand-purple-tint hover:text-brand-purple"
          >
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
            الموقع العامّ
          </Link>
          <DisplayMenu
            initial={display}
            triggerClassName="inline-flex min-h-11 items-center gap-2 rounded-xl border border-brand-ink/20 bg-surface px-3 text-sm font-semibold text-brand-ink/80 transition-colors hover:border-brand-ink/40"
          />
        </div>
        <div className="flex flex-1 items-center justify-center py-8">
          <div className="w-full max-w-[25rem]">
            <div className="mb-7 flex items-center gap-3 lg:hidden">
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-surface shadow-sm ring-1 ring-brand-purple/15">
                <Logo size={46} alt="" variant="plain" />
              </span>
              <div>
                <p className="font-display text-lg font-bold leading-tight text-brand-purple">فوج روضة الفيحاء</p>
                <p className="text-sm text-brand-ink/65">بوابة إدارة الفوج</p>
              </div>
            </div>
            <h1 className="font-display text-[1.75rem] font-bold leading-tight text-brand-ink">{title}</h1>
            <p className="mt-2 text-sm leading-7 text-brand-ink/70">{intro}</p>
            {children}
          </div>
        </div>
      </section>
    </div>
  );
}
