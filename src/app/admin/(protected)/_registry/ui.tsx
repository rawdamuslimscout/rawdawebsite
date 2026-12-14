import Link from "next/link";
import { ArrowRight } from "lucide-react";

/**
 * Layout pieces of the registry screens, in the admin area's existing style
 * (white cards on cream, purple accents). Server components: no state.
 */

export const inputClass =
  "w-full rounded-xl border border-brand-purple/15 bg-white px-3.5 py-2.5 text-base text-brand-ink outline-none transition-colors placeholder:text-brand-ink/50 focus:border-brand-purple focus:ring-2 focus:ring-brand-purple/10 disabled:bg-brand-cream sm:text-sm";

export function PageHeader({
  title,
  subtitle,
  back,
  children,
}: {
  title: string;
  subtitle?: React.ReactNode;
  back?: { href: string; label: string };
  children?: React.ReactNode;
}) {
  return (
    <header className="mb-6">
      {back && (
        <Link
          href={back.href}
          className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-turquoise-dark hover:underline"
        >
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
          {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold text-brand-ink">{title}</h1>
          {subtitle && <div className="mt-1.5 max-w-3xl text-sm leading-6 text-brand-ink/65">{subtitle}</div>}
        </div>
        {children && <div className="flex flex-wrap gap-2">{children}</div>}
      </div>
    </header>
  );
}

export function Section({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <section className="mb-6 rounded-2xl border border-brand-purple/10 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-brand-purple">{title}</h2>
          {description && <p className="mt-1 text-xs leading-5 text-brand-ink/60">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-brand-ink/80">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs leading-5 text-brand-ink/55">{hint}</span>}
    </label>
  );
}

export function FieldGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2">{children}</div>;
}

export function Facts({ items }: { items: { label: string; value: React.ReactNode }[] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => (
        <div key={item.label}>
          <dt className="text-xs font-semibold text-brand-ink/55">{item.label}</dt>
          <dd className="mt-0.5 text-sm text-brand-ink">{item.value || <span className="text-brand-ink/40">—</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

type Tone = "purple" | "green" | "amber" | "red" | "gray";
const TONES: Record<Tone, string> = {
  purple: "bg-brand-purple-tint text-brand-purple",
  green: "bg-emerald-50 text-emerald-700",
  amber: "bg-amber-50 text-amber-800",
  red: "bg-red-50 text-red-700",
  gray: "bg-gray-100 text-gray-600",
};

export function Badge({ children, tone = "purple" }: { children: React.ReactNode; tone?: Tone }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${TONES[tone]}`}>{children}</span>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl bg-brand-cream px-4 py-3 text-sm text-brand-ink/60">{children}</p>;
}

/** A table that scrolls sideways on small screens. */
export function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="-mx-5 overflow-x-auto px-5">
      <table className="w-full min-w-[560px] text-right text-sm">
        <thead>
          <tr className="border-b border-brand-purple/10 text-xs text-brand-ink/55">
            {head.map((h) => (
              <th key={h} className="px-2 py-2 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-brand-purple/5">{children}</tbody>
      </table>
    </div>
  );
}

export function Pager({ page, pageSize, total, href }: { page: number; pageSize: number; total: number; href: (page: number) => string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav aria-label="الصفحات" className="mt-4 flex items-center justify-between text-sm">
      {page > 1 ? (
        <Link href={href(page - 1)} className="font-semibold text-brand-purple hover:underline">
          السابق
        </Link>
      ) : (
        <span />
      )}
      <span className="text-brand-ink/60">
        صفحة {page} من {pages}
      </span>
      {page < pages ? (
        <Link href={href(page + 1)} className="font-semibold text-brand-purple hover:underline">
          التالي
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

/** Today in Beirut, as YYYY-MM-DD (the default date of the forms). */
export function todayInBeirut(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Beirut", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(),
  );
}

/**
 * The pages of one member: the record, the profile and the health page. A
 * tab is offered only to readers its page has something for; each page
 * checks again on the server.
 */
export function MemberTabs({
  memberId,
  current,
  show,
}: {
  memberId: string;
  current: "record" | "scouting" | "attendance" | "badges" | "profile" | "health" | "extra" | "documents" | "verification";
  show: { profile: boolean; health: boolean };
}) {
  // The record and the scouting profile are general data: whoever opens the member reads both.
  const tabs = [
    { key: "record", label: "السجلّ", href: `/admin/members/${memberId}` },
    { key: "scouting", label: "الملف الكشفي", href: `/admin/members/${memberId}/scouting` },
    // Attendance (increment 7a) is general data too.
    { key: "attendance", label: "الحضور", href: `/admin/members/${memberId}/attendance` },
    // Badges (increment 8b) are general data too.
    { key: "badges", label: "الشارات", href: `/admin/members/${memberId}/badges` },
    ...(show.profile ? [{ key: "profile", label: "الملف الشخصي", href: `/admin/members/${memberId}/profile` }] : []),
    ...(show.health ? [{ key: "health", label: "الملف الصحي", href: `/admin/members/${memberId}/health` }] : []),
    { key: "extra", label: "معلومات إضافية", href: `/admin/members/${memberId}/extra` },
    // Documents are personal, restricted or health data: shown to those who read one of those classes.
    // Opened as a full page load: only that page's security policy lets the browser send files to storage.
    ...(show.profile || show.health ? [{ key: "documents", label: "الوثائق", href: `/admin/members/${memberId}/documents`, fullLoad: true }] : []),
    { key: "verification", label: "التحقّق", href: `/admin/members/${memberId}/verification` },
  ];
  if (tabs.length < 2) return null;
  return (
    <nav aria-label="صفحات العضو" className="mb-6 flex flex-wrap gap-2 border-b border-brand-purple/10 pb-3">
      {tabs.map((t) =>
        t.key === current ? (
          <span key={t.key} aria-current="page" className="rounded-xl bg-brand-purple px-4 py-2 text-sm font-semibold text-white">
            {t.label}
          </span>
        ) : "fullLoad" in t ? (
          <a key={t.key} href={t.href} className="rounded-xl px-4 py-2 text-sm font-semibold text-brand-purple hover:bg-brand-purple-tint">
            {t.label}
          </a>
        ) : (
          <Link
            key={t.key}
            href={t.href}
            className="rounded-xl px-4 py-2 text-sm font-semibold text-brand-purple hover:bg-brand-purple-tint"
          >
            {t.label}
          </Link>
        ),
      )}
    </nav>
  );
}
