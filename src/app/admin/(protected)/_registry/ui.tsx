import Link from "next/link";
import { ChevronLeft, ChevronRight, Inbox } from "lucide-react";

/**
 * Layout pieces of the system's screens: white sheets on a quiet canvas, one
 * reading face, colour kept for state. Server components: no state.
 * The colours are roles (tailwind.config.ts, src/app/mis.css), so every piece
 * follows the device's theme, text size and contrast.
 */

export const inputClass =
  "w-full min-h-11 rounded-xl border border-brand-ink/25 bg-surface px-3.5 py-2.5 text-base text-brand-ink outline-none transition-colors placeholder:text-brand-ink/50 hover:border-brand-ink/40 focus:border-brand-purple focus:ring-2 focus:ring-brand-purple/15 disabled:bg-quiet-soft disabled:text-brand-ink/60 sm:min-h-10 sm:py-2 sm:text-sm";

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
    <header className="mb-6 sm:mb-7">
      {back && (
        <Link
          href={back.href}
          className="-mr-1.5 mb-2 inline-flex min-h-9 items-center gap-1 rounded-lg px-1.5 text-sm font-semibold text-brand-ink/65 transition-colors hover:bg-brand-purple-tint hover:text-brand-purple"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
          {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="font-display text-[1.6rem] font-bold leading-tight text-brand-ink sm:text-[1.85rem]">{title}</h1>
          {subtitle && <div className="mt-1.5 max-w-3xl text-sm leading-7 text-brand-ink/70">{subtitle}</div>}
        </div>
        {children && <div className="flex flex-wrap gap-2 print:hidden">{children}</div>}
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
    <section className="sheet mb-5 p-4 sm:mb-6 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[1.0625rem] font-bold leading-7 text-brand-ink">{title}</h2>
          {description && <p className="mt-0.5 max-w-3xl text-xs leading-6 text-brand-ink/65">{description}</p>}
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
      <span className="mb-1.5 block text-sm font-semibold text-brand-ink/90">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-xs leading-5 text-brand-ink/65">{hint}</span>}
    </label>
  );
}

export function FieldGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">{children}</div>;
}

export function Facts({ items }: { items: { label: string; value: React.ReactNode }[] }) {
  return (
    <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="text-xs font-medium text-brand-ink/60">{item.label}</dt>
          <dd className="mt-0.5 break-words text-sm font-medium text-brand-ink">{item.value || <span className="font-normal text-brand-ink/60">—</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

type Tone = "purple" | "green" | "amber" | "red" | "gray";
const TONES: Record<Tone, string> = {
  purple: "border-brand-purple/15 bg-brand-purple-tint text-brand-purple",
  green: "border-ok-line bg-ok-soft text-ok",
  amber: "border-warn-line bg-warn-soft text-warn",
  red: "border-danger-line bg-danger-soft text-danger",
  gray: "border-quiet-line bg-quiet-soft text-quiet",
};

/** A state, said in words and in colour (never colour alone). */
export function Badge({ children, tone = "purple" }: { children: React.ReactNode; tone?: Tone }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${TONES[tone]}`}>{children}</span>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-3 rounded-xl border border-dashed border-brand-ink/20 bg-quiet-soft/60 px-4 py-4 text-sm leading-6 text-brand-ink/70">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface text-brand-ink/60 shadow-sm">
        <Inbox className="h-4 w-4" aria-hidden="true" />
      </span>
      <span>{children}</span>
    </p>
  );
}

/**
 * A table that scrolls sideways on small screens, its first column (the name)
 * staying in view while it does; rows light up under the pointer.
 */
export function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="scroll-quiet -mx-4 overflow-x-auto px-4 sm:-mx-6 sm:px-6">
      <table className="w-full min-w-[560px] text-right text-sm [&_tbody_td]:align-top [&_tbody_tr:hover]:bg-brand-purple-tint/50 [&_tbody_tr]:transition-colors max-sm:[&_tbody_td:first-child]:sticky max-sm:[&_tbody_td:first-child]:right-0 max-sm:[&_tbody_td:first-child]:z-[1] max-sm:[&_tbody_td:first-child]:bg-surface max-sm:[&_tbody_td:first-child]:shadow-[-6px_0_8px_-8px_rgba(33,20,51,0.25)]">
        <thead>
          <tr className="text-xs text-brand-ink/70">
            {head.map((h, i) => (
              <th
                key={h}
                scope="col"
                className={`whitespace-nowrap bg-quiet-soft px-2.5 py-2.5 font-semibold first:rounded-r-lg last:rounded-l-lg ${
                  i === 0 ? "max-sm:sticky max-sm:right-0 max-sm:z-[1]" : ""
                }`}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-brand-ink/10">{children}</tbody>
      </table>
    </div>
  );
}

export function Pager({ page, pageSize, total, href }: { page: number; pageSize: number; total: number; href: (page: number) => string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const step =
    "inline-flex min-h-11 items-center gap-1 rounded-xl border border-brand-purple/25 bg-surface px-3.5 text-sm font-semibold text-brand-purple transition-colors hover:bg-brand-purple-tint sm:min-h-10";
  return (
    <nav aria-label="الصفحات" className="mt-5 flex items-center justify-between gap-3 border-t border-brand-ink/10 pt-4 text-sm">
      {page > 1 ? (
        <Link href={href(page - 1)} className={step}>
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
          السابق
        </Link>
      ) : (
        <span />
      )}
      <span className="text-brand-ink/70">
        صفحة <b className="font-semibold text-brand-ink">{page}</b> من {pages}
      </span>
      {page < pages ? (
        <Link href={href(page + 1)} className={step}>
          التالي
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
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

const TAB =
  "-mb-px flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-t-lg border-b-[3px] border-transparent px-3.5 text-sm font-semibold text-brand-ink/65 transition-colors hover:border-brand-purple/30 hover:bg-brand-purple-tint/60 hover:text-brand-purple";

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
  current: "record" | "scouting" | "attendance" | "badges" | "profile" | "health" | "extra" | "documents";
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
  ];
  if (tabs.length < 2) return null;
  return (
    <nav
      aria-label="صفحات العضو"
      className="-mx-4 mb-6 flex gap-1 overflow-x-auto border-b border-brand-ink/10 px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0"
    >
      {tabs.map((t) =>
        t.key === current ? (
          <span
            key={t.key}
            aria-current="page"
            className="-mb-px flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-[3px] border-brand-purple px-3.5 text-sm font-bold text-brand-purple"
          >
            {t.label}
          </span>
        ) : "fullLoad" in t ? (
          <a key={t.key} href={t.href} className={TAB}>
            {t.label}
          </a>
        ) : (
          <Link key={t.key} href={t.href} className={TAB}>
            {t.label}
          </Link>
        ),
      )}
    </nav>
  );
}
