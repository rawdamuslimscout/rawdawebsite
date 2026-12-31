"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Award,
  BarChart3,
  Building2,
  CalendarCheck,
  ChevronDown,
  CircleUser,
  ClipboardList,
  FileText,
  Globe,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  Mail,
  Menu,
  NotebookPen,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Tent,
  Users,
  Wallet,
  Workflow,
  X,
} from "lucide-react";
import Logo from "@/components/ui/Logo";
import LogoutButton from "./LogoutButton";
import CommandPalette, { type PaletteLink } from "./CommandPalette";
import DisplayMenu from "@/app/_mis/DisplayMenu";
import type { DisplayPrefs } from "@/lib/display-prefs";

/** Icons by name: the server sends names (a component can't cross to the browser). */
const ICONS = {
  home: LayoutDashboard,
  me: CircleUser,
  members: Users,
  applications: ClipboardList,
  letters: Mail,
  meetings: NotebookPen,
  funds: Wallet,
  equipment: Tent,
  courses: GraduationCap,
  activities: CalendarCheck,
  badges: Award,
  units: Building2,
  positions: Workflow,
  reports: BarChart3,
  form: ListChecks,
  users: KeyRound,
  roles: ShieldCheck,
  offices: SlidersHorizontal,
  site: Globe,
  settings: Settings,
  page: FileText,
} as const;
export type NavIcon = keyof typeof ICONS;

export type NavLinkItem = { href: string; label: string; icon?: NavIcon };
/**
 * A titled block of links; the server builds it from what the user may open.
 * A collapsible block (the public site's content) folds its sub-blocks away
 * until opened, and opens by itself on one of its pages.
 */
export type NavSection = {
  key: string;
  label?: string;
  links: NavLinkItem[];
  sub?: { label: string; links: NavLinkItem[] }[];
  collapsible?: boolean;
};

const OPEN_KEY = "rf-admin-nav-open";

/**
 * A link of the rail. Where you are is said three ways: a raised row, white
 * text, and the gold bar at the reading edge (the one bright mark on the rail).
 */
function NavLink({ link, active, onClick }: { link: NavLinkItem; active: boolean; onClick?: () => void }) {
  const Icon = ICONS[link.icon ?? "page"];
  return (
    <Link
      href={link.href}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`group relative flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors md:min-h-10 ${
        active ? "bg-side-raised font-semibold text-white" : "font-medium text-side-fg/80 hover:bg-white/[0.07] hover:text-white"
      }`}
    >
      {active && <span aria-hidden="true" className="absolute inset-y-2 right-0 w-1 rounded-l-full bg-brand-yellow" />}
      <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? "text-brand-yellow" : "text-side-fg/55 group-hover:text-side-fg"}`} aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{link.label}</span>
    </Link>
  );
}

function Sections({
  sections,
  isActive,
  open,
  toggle,
  onClick,
}: {
  sections: NavSection[];
  isActive: (href: string) => boolean;
  open: Record<string, boolean>;
  toggle: (key: string) => void;
  onClick?: () => void;
}) {
  return (
    <>
      {sections.map((section) => {
        const all = [...section.links, ...(section.sub ?? []).flatMap((s) => s.links)];
        if (all.length === 0) return null;
        const hasActive = all.some((l) => isActive(l.href));
        const expanded = !section.collapsible || hasActive || !!open[section.key];
        const bodyId = `nav-${section.key}`;
        return (
          <div key={section.key} className={section.label ? "pt-5" : ""}>
            {section.label &&
              (section.collapsible ? (
                <button
                  type="button"
                  onClick={() => toggle(section.key)}
                  aria-expanded={expanded}
                  aria-controls={bodyId}
                  disabled={hasActive}
                  className="flex min-h-9 w-full items-center justify-between rounded-lg px-3 text-xs font-semibold text-side-fg/60 hover:text-white disabled:cursor-default disabled:hover:text-side-fg/60"
                >
                  <span className="flex items-center gap-1.5">
                    <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                    {section.label}
                  </span>
                  <ChevronDown className={`h-4 w-4 transition-transform ${expanded ? "rotate-180" : ""}`} aria-hidden="true" />
                </button>
              ) : (
                <p className="px-3 pb-1.5 text-xs font-semibold text-side-fg/60">{section.label}</p>
              ))}
            {expanded && (
              <div id={bodyId} className="space-y-0.5">
                {section.links.map((link) => (
                  <NavLink key={link.href} link={link} active={isActive(link.href)} onClick={onClick} />
                ))}
                {(section.sub ?? []).map((sub) =>
                  sub.links.length ? (
                    <div key={sub.label} className="pt-2">
                      <p className="px-3 pb-1 text-xs font-medium text-side-fg/50">{sub.label}</p>
                      {sub.links.map((link) => (
                        <NavLink key={link.href} link={link} active={isActive(link.href)} onClick={onClick} />
                      ))}
                    </div>
                  ) : null,
                )}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

function SearchButton({ onOpen, label }: { onOpen: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex min-h-11 w-full items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.07] px-3 text-sm text-side-fg/75 transition-colors hover:border-white/25 hover:bg-white/[0.12] hover:text-white md:min-h-10"
    >
      <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="flex-1 text-right">{label}</span>
      <kbd dir="ltr" className="hidden rounded-md border border-white/15 px-1.5 py-0.5 font-sans text-xs text-side-fg/60 md:block">
        Ctrl K
      </kbd>
    </button>
  );
}

function Brand({ onClick }: { onClick?: () => void }) {
  return (
    <Link href="/admin" onClick={onClick} className="-m-1 flex items-center gap-3 rounded-xl p-1 hover:bg-white/[0.07]">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white">
        <Logo size={36} alt="" variant="plain" />
      </span>
      <span className="min-w-0">
        <span className="block font-display text-[1.05rem] font-bold leading-tight text-white">فوج روضة الفيحاء</span>
        <span className="block text-xs text-side-fg/65">بوابة إدارة الفوج</span>
      </span>
    </Link>
  );
}

/** The name's first letter (two Arabic letters side by side would read as a word). */
function initialsOf(name: string) {
  return (name.trim().charAt(0) || "؟").toUpperCase();
}

const RAIL_TOOL =
  "flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-2 text-xs font-semibold text-side-fg/80 transition-colors hover:bg-white/[0.08] hover:text-white md:min-h-10";

/** Who is signed in, then the two things that belong to the person and not to a section: how it looks, and leaving. */
function UserCard({ userName, display, onClick }: { userName: string; display: DisplayPrefs; onClick?: () => void }) {
  return (
    <div className="rounded-2xl bg-white/[0.06] p-1.5">
      <Link href="/admin/me" onClick={onClick} className="flex min-w-0 items-center gap-2.5 rounded-xl p-1.5 hover:bg-white/[0.08]">
        <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-yellow text-sm font-bold text-brand-purple-dark">
          {initialsOf(userName)}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-white">{userName}</span>
          <span className="block text-xs text-side-fg/65">حسابي</span>
        </span>
      </Link>
      <div className="mt-1 flex gap-1 border-t border-white/10 pt-1">
        <DisplayMenu initial={display} triggerClassName={RAIL_TOOL} />
        <LogoutButton rail />
      </div>
    </div>
  );
}

/** What the phone's bottom bar offers beside home, search and the menu: this user's first two sections. */
function quickLinks(sections: NavSection[]): NavLinkItem[] {
  const work = sections.filter((s) => s.key !== "main" && !s.collapsible).flatMap((s) => s.links);
  const picked = work.slice(0, 2);
  if (picked.length < 2) picked.push({ href: "/admin/me", label: "حسابي", icon: "me" });
  return picked;
}

/** Short names for the bottom bar (the full ones are in the menu). */
const SHORT: Record<string, string> = {
  "/admin/applications": "الطلبات",
  "/admin/scouting-activities": "الحضور",
  "/admin/badges": "الشارات",
  "/admin/courses": "الدورات",
  "/admin/letters": "الكتب",
  "/admin/meetings": "المحاضر",
  "/admin/units": "الوحدات",
};

function BarItem({
  icon: Icon,
  label,
  active = false,
  href,
  onClick,
  expanded,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  active?: boolean;
  href?: string;
  onClick?: () => void;
  expanded?: boolean;
}) {
  const className = `relative flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-xs font-semibold transition-colors ${
    active ? "text-brand-purple" : "text-brand-ink/65 active:text-brand-purple"
  }`;
  const inner = (
    <>
      {active && <span aria-hidden="true" className="absolute inset-x-5 top-0 h-[3px] rounded-b-full bg-brand-yellow" />}
      <Icon className="h-[22px] w-[22px]" aria-hidden="true" />
      <span className="max-w-full truncate">{label}</span>
    </>
  );
  return href ? (
    <Link href={href} aria-current={active ? "page" : undefined} className={className}>
      {inner}
    </Link>
  ) : (
    <button type="button" onClick={onClick} aria-expanded={expanded} className={className}>
      {inner}
    </button>
  );
}

export default function AdminNav({
  sections,
  userName,
  canSearchMembers,
  display,
}: {
  sections: NavSection[];
  userName: string;
  canSearchMembers: boolean;
  display: DisplayPrefs;
}) {
  // Never null in the App Router; typed nullable because pages/500.tsx exists.
  const pathname = usePathname() ?? "";
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});

  // Which folding blocks were left open, kept in this browser only.
  useEffect(() => {
    try {
      setOpen(JSON.parse(localStorage.getItem(OPEN_KEY) ?? "{}") as Record<string, boolean>);
    } catch {
      /* a broken or blocked store: everything folded */
    }
  }, []);
  const toggle = useCallback((key: string) => {
    setOpen((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem(OPEN_KEY, JSON.stringify(next));
      } catch {
        /* not kept: fine */
      }
      return next;
    });
  }, []);

  // Close the mobile drawer whenever the route changes.
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  // The open drawer keeps the page behind it still, and Escape closes it.
  useEffect(() => {
    if (!drawerOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [drawerOpen]);

  // Ctrl+K (⌘K) anywhere, or "/" outside a text box, opens the search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      if ((e.key === "k" || e.key === "K") && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // A section's pages count as inside it (/admin/members/… highlights «الأعضاء»).
  const isActive = (href: string) => pathname === href || (href !== "/admin" && pathname.startsWith(`${href}/`));

  const paletteLinks: PaletteLink[] = sections.flatMap((s) => [
    ...s.links.map((l) => ({ ...l, group: s.label ?? "عامّ" })),
    ...(s.sub ?? []).flatMap((sub) => sub.links.map((l) => ({ ...l, group: `${s.label ?? ""} · ${sub.label}` }))),
  ]);
  const searchLabel = canSearchMembers ? "ابحث عن صفحة أو عضو" : "ابحث عن صفحة";
  const quick = quickLinks(sections);
  const quickActive = quick.some((l) => isActive(l.href));

  return (
    <>
      {/* Desktop: the rail */}
      <aside className="hidden h-screen w-[17.5rem] shrink-0 flex-col bg-side text-side-fg md:sticky md:top-0 md:flex">
        <div className="space-y-4 px-4 pb-2 pt-5">
          <Brand />
          <SearchButton onOpen={() => setPaletteOpen(true)} label={searchLabel} />
        </div>
        <nav className="scroll-rail flex-1 overflow-y-auto px-3 pb-4 pt-2" aria-label="أقسام البوابة">
          <Sections sections={sections} isActive={isActive} open={open} toggle={toggle} />
        </nav>
        <div className="p-3">
          <UserCard userName={userName} display={display} />
        </div>
      </aside>

      {/* Phones: a slim top bar says where you are; the bottom bar, within the thumb's reach, takes you around. */}
      <div className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 bg-side px-3 text-white md:hidden">
        <Link href="/admin" className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white">
            <Logo size={28} alt="" variant="plain" />
          </span>
          <span className="truncate font-display text-base font-bold">فوج روضة الفيحاء</span>
        </Link>
        <DisplayMenu
          initial={display}
          showLabel={false}
          triggerClassName="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-side-fg/85 hover:bg-white/10 hover:text-white"
        />
      </div>

      <nav
        aria-label="التنقّل السريع"
        className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-brand-ink/10 bg-surface/95 shadow-[0_-6px_20px_-12px_rgba(28,20,46,0.35)] backdrop-blur md:hidden"
      >
        <div className="mx-auto flex max-w-lg">
          <BarItem icon={ICONS.home} label="الرئيسية" href="/admin" active={pathname === "/admin"} />
          {quick.map((l) => (
            <BarItem key={l.href} icon={ICONS[l.icon ?? "page"]} label={SHORT[l.href] ?? l.label} href={l.href} active={isActive(l.href)} />
          ))}
          <BarItem icon={Search} label="بحث" onClick={() => setPaletteOpen(true)} />
          <BarItem
            icon={Menu}
            label="القائمة"
            onClick={() => setDrawerOpen(true)}
            expanded={drawerOpen}
            active={pathname !== "/admin" && !quickActive}
          />
        </div>
      </nav>

      {drawerOpen && (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label="القائمة">
          <div className="absolute inset-0 bg-black/50" onClick={() => setDrawerOpen(false)} />
          <div dir="rtl" className="anim-slide absolute inset-y-0 right-0 flex w-[21rem] max-w-[88%] flex-col bg-side text-side-fg shadow-pop">
            <div className="flex items-center justify-between gap-2 px-4 pb-3 pt-4">
              <Brand onClick={() => setDrawerOpen(false)} />
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="إغلاق القائمة"
                autoFocus
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-side-fg/80 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="scroll-rail flex-1 overflow-y-auto px-3 pb-4" aria-label="أقسام البوابة">
              <Sections sections={sections} isActive={isActive} open={open} toggle={toggle} onClick={() => setDrawerOpen(false)} />
            </nav>
            <div className="pb-safe p-3">
              <UserCard userName={userName} display={display} onClick={() => setDrawerOpen(false)} />
            </div>
          </div>
        </div>
      )}

      {paletteOpen && <CommandPalette links={paletteLinks} canSearchMembers={canSearchMembers} onClose={() => setPaletteOpen(false)} />}
    </>
  );
}
