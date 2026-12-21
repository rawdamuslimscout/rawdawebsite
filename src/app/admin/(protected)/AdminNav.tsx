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

function NavLink({ link, active, onClick }: { link: NavLinkItem; active: boolean; onClick?: () => void }) {
  const Icon = ICONS[link.icon ?? "page"];
  return (
    <Link
      href={link.href}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`group relative flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
        active
          ? "bg-brand-purple text-white shadow-sm shadow-brand-purple/20"
          : "text-brand-ink/75 hover:bg-brand-purple-tint hover:text-brand-purple"
      }`}
    >
      <Icon
        className={`h-[18px] w-[18px] shrink-0 ${active ? "text-white" : "text-brand-ink/45 group-hover:text-brand-purple"}`}
        aria-hidden="true"
      />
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
          <div key={section.key} className={section.label ? "pt-4" : ""}>
            {section.label &&
              (section.collapsible ? (
                <button
                  type="button"
                  onClick={() => toggle(section.key)}
                  aria-expanded={expanded}
                  aria-controls={bodyId}
                  disabled={hasActive}
                  className="flex w-full items-center justify-between rounded-lg px-3 pb-1.5 pt-1 text-[11px] font-bold tracking-wide text-brand-ink/50 hover:text-brand-purple disabled:cursor-default disabled:hover:text-brand-ink/50"
                >
                  <span className="flex items-center gap-1.5">
                    <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                    {section.label}
                  </span>
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`} aria-hidden="true" />
                </button>
              ) : (
                <p className="px-3 pb-1.5 text-[11px] font-bold tracking-wide text-brand-ink/50">{section.label}</p>
              ))}
            {expanded && (
              <div id={bodyId} className="space-y-0.5">
                {section.links.map((link) => (
                  <NavLink key={link.href} link={link} active={isActive(link.href)} onClick={onClick} />
                ))}
                {(section.sub ?? []).map((sub) =>
                  sub.links.length ? (
                    <div key={sub.label} className="pt-2">
                      <p className="px-3 pb-1 text-[10.5px] font-semibold text-brand-ink/40">{sub.label}</p>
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

function SearchButton({ onOpen, compact = false }: { onOpen: () => void; compact?: boolean }) {
  if (compact) {
    return (
      <button
        type="button"
        onClick={onOpen}
        aria-label="البحث في البوابة"
        className="flex h-10 w-10 items-center justify-center rounded-xl text-brand-ink/70 hover:bg-brand-purple-tint hover:text-brand-purple"
      >
        <Search className="h-5 w-5" aria-hidden="true" />
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-2 rounded-xl border border-brand-purple/15 bg-brand-cream/60 px-3 py-2 text-sm text-brand-ink/55 transition-colors hover:border-brand-purple/30 hover:bg-white"
    >
      <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="flex-1 text-right">ابحث عن صفحة أو عضو</span>
      <kbd dir="ltr" className="rounded-md border border-brand-purple/15 bg-white px-1.5 py-0.5 font-sans text-[10px] text-brand-ink/50">
        Ctrl K
      </kbd>
    </button>
  );
}

function Brand() {
  return (
    <Link href="/admin" className="flex items-center gap-3 rounded-xl p-1 -m-1 hover:bg-brand-purple-tint/60">
      <Logo size={40} alt="" variant="plain" />
      <span className="min-w-0">
        <span className="block font-display text-base font-bold leading-tight text-brand-purple">فوج روضة الفيحاء</span>
        <span className="block text-[11px] text-brand-ink/50">بوابة إدارة الفوج</span>
      </span>
    </Link>
  );
}

/** The name's first letter (two Arabic letters side by side would read as a word). */
function initialsOf(name: string) {
  return (name.trim().charAt(0) || "؟").toUpperCase();
}

function UserCard({ userName, onClick }: { userName: string; onClick?: () => void }) {
  return (
    <div className="flex items-center gap-2 rounded-2xl bg-brand-cream/70 p-2">
      <Link href="/admin/me" onClick={onClick} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl p-1 hover:bg-white">
        <span
          aria-hidden="true"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-purple to-brand-purple-light text-xs font-bold text-white"
        >
          {initialsOf(userName)}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-brand-ink">{userName}</span>
          <span className="block text-[11px] text-brand-ink/50">حسابي</span>
        </span>
      </Link>
      <LogoutButton compact />
    </div>
  );
}

export default function AdminNav({
  sections,
  userName,
  canSearchMembers,
}: {
  sections: NavSection[];
  userName: string;
  canSearchMembers: boolean;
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

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden h-screen w-[17rem] shrink-0 flex-col border-l border-brand-purple/10 bg-white md:sticky md:top-0 md:flex">
        <div className="space-y-4 px-4 pb-3 pt-5">
          <Brand />
          <SearchButton onOpen={() => setPaletteOpen(true)} />
        </div>
        <nav className="flex-1 overflow-y-auto px-3 pb-4 [scrollbar-width:thin]" aria-label="أقسام البوابة">
          <Sections sections={sections} isActive={isActive} open={open} toggle={toggle} />
        </nav>
        <div className="border-t border-brand-purple/10 p-3">
          <UserCard userName={userName} />
        </div>
      </aside>

      {/* Mobile top bar + drawer */}
      <div className="sticky top-0 z-30 md:hidden">
        <div className="flex h-14 items-center justify-between gap-2 border-b border-brand-purple/10 bg-white/90 px-3 backdrop-blur">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="فتح القائمة"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-brand-ink hover:bg-brand-purple-tint"
          >
            <Menu className="h-5 w-5" />
          </button>
          <Link href="/admin" className="flex min-w-0 items-center gap-2">
            <Logo size={30} alt="" variant="plain" />
            <span className="truncate font-display text-base font-bold text-brand-purple">روضة الفيحاء</span>
          </Link>
          <SearchButton onOpen={() => setPaletteOpen(true)} compact />
        </div>

        {drawerOpen && (
          <div className="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label="القائمة">
            <div className="absolute inset-0 bg-brand-ink/40 backdrop-blur-[2px]" onClick={() => setDrawerOpen(false)} />
            <div dir="rtl" className="absolute inset-y-0 right-0 flex w-80 max-w-[88%] flex-col bg-white shadow-2xl">
              <div className="flex items-center justify-between gap-2 px-4 pb-3 pt-4">
                <Brand />
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="إغلاق القائمة"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-brand-ink/60 hover:bg-brand-purple-tint"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="flex-1 overflow-y-auto px-3 pb-4" aria-label="أقسام البوابة">
                <Sections sections={sections} isActive={isActive} open={open} toggle={toggle} onClick={() => setDrawerOpen(false)} />
              </nav>
              <div className="border-t border-brand-purple/10 p-3">
                <UserCard userName={userName} onClick={() => setDrawerOpen(false)} />
              </div>
            </div>
          </div>
        )}
      </div>

      {paletteOpen && <CommandPalette links={paletteLinks} canSearchMembers={canSearchMembers} onClose={() => setPaletteOpen(false)} />}
    </>
  );
}
