"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CornerDownLeft, FileText, Loader2, Search, UserRound } from "lucide-react";
import { searchMembersAction, type QuickMember } from "./search-actions";
import { NAV_START_EVENT } from "./NavProgress";

export type PaletteLink = { href: string; label: string; group: string };

/** Arabic as typed: without diacritics or tatweel, alef forms, final ya and ta marbuta folded. */
function fold(text: string) {
  return text
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .trim();
}

type Item = { key: string; href: string; title: string; hint: string; kind: "page" | "member" };

/**
 * The page search: the pages this user's menu has, filtered as they type, and
 * from two letters the members they may open (the server decides which).
 * Arrows move, Enter opens, Escape closes.
 */
export default function CommandPalette({
  links,
  canSearchMembers,
  onClose,
}: {
  links: PaletteLink[];
  canSearchMembers: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [members, setMembers] = useState<QuickMember[]>([]);
  const [searching, startSearch] = useTransition();
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const asked = useRef(0);

  useEffect(() => {
    inputRef.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Members: from two letters, a moment after the typing stops; only the latest answer counts.
  useEffect(() => {
    const q = query.trim();
    if (!canSearchMembers || q.length < 2) {
      setMembers([]);
      return;
    }
    const n = ++asked.current;
    const timer = setTimeout(() => {
      startSearch(async () => {
        const found = await searchMembersAction(q);
        if (n === asked.current) setMembers(found);
      });
    }, 220);
    return () => clearTimeout(timer);
  }, [query, canSearchMembers]);

  const items: Item[] = useMemo(() => {
    const q = fold(query);
    const pages = links
      .filter((l) => !q || fold(l.label).includes(q) || fold(l.group).includes(q))
      .slice(0, q ? 12 : 9)
      .map((l) => ({ key: `p:${l.href}`, href: l.href, title: l.label, hint: l.group, kind: "page" as const }));
    const people = members.map((m) => ({
      key: `m:${m.id}`,
      href: `/admin/members/${m.id}`,
      title: m.fullName,
      hint: [m.memberCode, m.unit ?? (m.ended ? "انتهت عضويته" : "دون وحدة")].join(" · "),
      kind: "member" as const,
    }));
    return [...people, ...pages];
  }, [links, members, query]);

  useEffect(() => setActive(0), [query, members]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const go = (item: Item | undefined) => {
    if (!item) return;
    onClose();
    if (item.href !== window.location.pathname) window.dispatchEvent(new Event(NAV_START_EVENT));
    router.push(item.href);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(items[active]);
    }
  };

  const memberCount = items.filter((i) => i.kind === "member").length;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-3 pt-[12vh] sm:p-6 sm:pt-[14vh]" role="dialog" aria-modal="true" aria-label="البحث في البوابة" dir="rtl">
      <div className="absolute inset-0 bg-brand-ink/40 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-brand-purple/10 bg-white shadow-2xl" onKeyDown={onKeyDown}>
        <div className="flex items-center gap-3 border-b border-brand-purple/10 px-4">
          {searching ? (
            <Loader2 className="h-5 w-5 shrink-0 animate-spin text-brand-purple" aria-hidden="true" />
          ) : (
            <Search className="h-5 w-5 shrink-0 text-brand-ink/40" aria-hidden="true" />
          )}
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={canSearchMembers ? "اسم صفحة، أو اسم عضو أو رقم عضويته" : "اسم صفحة"}
            aria-label="البحث"
            aria-controls="palette-results"
            aria-activedescendant={items[active] ? `palette-${active}` : undefined}
            className="h-14 w-full bg-transparent text-base text-brand-ink outline-none placeholder:text-brand-ink/40"
          />
          <kbd className="hidden rounded-md border border-brand-purple/15 px-1.5 py-0.5 text-[10px] text-brand-ink/45 sm:block">Esc</kbd>
        </div>
        <ul id="palette-results" ref={listRef} role="listbox" className="max-h-[55vh] overflow-y-auto p-2">
          {items.length === 0 && (
            <li className="px-3 py-8 text-center text-sm text-brand-ink/50">
              {searching ? "جارٍ البحث…" : query.trim().length >= 2 && canSearchMembers ? "لا نتائج تطابق ما كتبت." : "لا صفحة بهذا الاسم."}
            </li>
          )}
          {items.map((item, i) => {
            const first = i === 0 || items[i - 1].kind !== item.kind;
            const Icon = item.kind === "member" ? UserRound : FileText;
            return (
              <li key={item.key} role="presentation">
                {first && (
                  <p className="px-3 pb-1 pt-2 text-[11px] font-bold text-brand-ink/45">
                    {item.kind === "member" ? `الأعضاء${memberCount === 8 ? " (أوّل 8)" : ""}` : "الصفحات"}
                  </p>
                )}
                <button
                  type="button"
                  id={`palette-${i}`}
                  data-index={i}
                  role="option"
                  aria-selected={i === active}
                  onMouseMove={() => setActive(i)}
                  onClick={() => go(item)}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-right ${i === active ? "bg-brand-purple-tint" : ""}`}
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                      i === active ? "bg-brand-purple text-white" : "bg-brand-cream text-brand-ink/50"
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-brand-ink">{item.title}</span>
                    <span className="block truncate text-xs text-brand-ink/50" dir="auto">
                      {item.hint}
                    </span>
                  </span>
                  {i === active && <CornerDownLeft className="h-4 w-4 shrink-0 text-brand-purple" aria-hidden="true" />}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="hidden items-center gap-4 border-t border-brand-purple/10 bg-brand-cream/50 px-4 py-2 text-[11px] text-brand-ink/50 sm:flex">
          <span>↑ ↓ للتنقّل</span>
          <span>Enter للفتح</span>
          <span>Esc للإغلاق</span>
        </div>
      </div>
    </div>
  );
}
