"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import LogoutButton from "./LogoutButton";

export type NavLinkItem = { href: string; label: string };
/** A titled block of links; the server builds it from what the user may open. */
export type NavSection = { label?: string; links: NavLinkItem[] };

function NavLink({
  href,
  active,
  children,
  onClick,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
  onClick?: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`block rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
        active
          ? "bg-brand-purple-tint text-brand-purple"
          : "text-brand-ink/75 hover:bg-brand-purple-tint hover:text-brand-purple"
      }`}
    >
      {children}
    </Link>
  );
}

function Sections({
  sections,
  isActive,
  onClick,
}: {
  sections: NavSection[];
  isActive: (href: string) => boolean;
  onClick?: () => void;
}) {
  return (
    <>
      {sections.map((section, i) =>
        section.links.length === 0 ? null : (
          <div key={section.label ?? i} className={section.label ? "pt-3" : ""}>
            {section.label && (
              <p className="px-3 pb-1 text-[11px] font-bold tracking-wide text-brand-ink/60">{section.label}</p>
            )}
            {section.links.map((link) => (
              <NavLink key={link.href} href={link.href} active={isActive(link.href)} onClick={onClick}>
                {link.label}
              </NavLink>
            ))}
          </div>
        ),
      )}
    </>
  );
}

export default function AdminNav({ sections, userName }: { sections: NavSection[]; userName: string }) {
  // Never null in the App Router; typed nullable because pages/500.tsx exists.
  const pathname = usePathname() ?? "";
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Close the mobile drawer whenever the route changes.
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  // A section's pages count as inside it (/admin/members/… highlights «الأعضاء»).
  const isActive = (href: string) => pathname === href || (href !== "/admin" && pathname.startsWith(`${href}/`));

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden max-h-screen w-64 shrink-0 overflow-y-auto border-l border-brand-purple/10 bg-white p-5 md:sticky md:top-0 md:block">
        <Link href="/admin" className="font-display text-lg font-bold text-brand-purple">
          لوحة تحكم الفوج
        </Link>
        <p className="mt-1 truncate text-xs text-brand-ink/55">{userName}</p>
        <nav className="mt-5 space-y-1" aria-label="أقسام لوحة التحكم">
          <Sections sections={sections} isActive={isActive} />
        </nav>
        <div className="mt-8 border-t border-brand-purple/10 pt-4">
          <LogoutButton />
        </div>
      </aside>

      {/* Mobile top bar + drawer */}
      <div className="mb-6 md:hidden">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="فتح القائمة"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-brand-purple/15 text-brand-ink"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="font-display text-lg font-bold text-brand-purple">لوحة تحكم الفوج</span>
          <LogoutButton compact />
        </div>

        {drawerOpen && (
          <div className="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label="القائمة">
            <div className="absolute inset-0 bg-black/40" onClick={() => setDrawerOpen(false)} />
            <div dir="rtl" className="absolute inset-y-0 right-0 flex w-72 max-w-[85%] flex-col bg-white p-5 shadow-xl">
              <div className="flex items-center justify-between">
                <span className="font-display text-lg font-bold text-brand-purple">لوحة تحكم الفوج</span>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="إغلاق القائمة"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-brand-ink/60 hover:bg-brand-purple-tint"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-1 truncate text-xs text-brand-ink/55">{userName}</p>

              <nav className="mt-5 flex-1 space-y-1 overflow-y-auto" aria-label="أقسام لوحة التحكم">
                <Sections sections={sections} isActive={isActive} onClick={() => setDrawerOpen(false)} />
              </nav>

              <div className="border-t border-brand-purple/10 pt-4">
                <LogoutButton />
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
