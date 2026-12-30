"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, Contrast, Monitor, Moon, Sun, X } from "lucide-react";
import {
  DISPLAY_COOKIE,
  displayAttributes,
  parseDisplayPrefs,
  serializeDisplayPrefs,
  type DisplayPrefs,
} from "@/lib/display-prefs";

const THEME_CHOICES = [
  { value: "light", label: "فاتح", icon: Sun },
  { value: "dark", label: "داكن", icon: Moon },
  { value: "auto", label: "حسب الجهاز", icon: Monitor },
] as const;

const TEXT_CHOICES = [
  { value: "md", label: "عادي", sample: "text-base" },
  { value: "lg", label: "كبير", sample: "text-xl" },
  { value: "xl", label: "أكبر", sample: "text-2xl" },
] as const;

/** Applies the settings to the page at once and keeps them for the next visit (one year, this device). */
function apply(prefs: DisplayPrefs) {
  const wrapper = document.querySelector<HTMLElement>(".mis");
  if (wrapper) for (const [name, value] of Object.entries(displayAttributes(prefs))) wrapper.setAttribute(name, value);
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${DISPLAY_COOKIE}=${serializeDisplayPrefs(prefs)}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}

const choice = (on: boolean) =>
  `flex min-h-12 flex-1 flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 text-xs font-semibold transition-colors ${
    on
      ? "border-brand-purple bg-brand-purple-tint text-brand-purple ring-1 ring-brand-purple"
      : "border-brand-ink/20 bg-surface text-brand-ink/80 hover:border-brand-ink/40"
  }`;

/**
 * «العرض»: how the system looks on this device. Theme, text size and
 * contrast; each choice takes effect as it is pressed, nothing to save.
 * `trigger` styles the button for where it sits (the rail, the top bar, sign-in).
 */
export default function DisplayMenu({
  initial,
  triggerClassName,
  showLabel = true,
}: {
  initial: DisplayPrefs;
  triggerClassName: string;
  showLabel?: boolean;
}) {
  const [prefs, setPrefs] = useState(initial);
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      // The page has several of these buttons (rail, top bar, menu): read what is in force now.
      const now = document.querySelector<HTMLElement>(".mis")?.dataset;
      if (now) setPrefs(parseDisplayPrefs(`${now.theme}.${now.text}.${now.contrast}`));
      dialog.showModal();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const set = (patch: Partial<DisplayPrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    apply(next);
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label={showLabel ? undefined : "إعدادات العرض"} className={triggerClassName}>
        <Contrast className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
        {showLabel && <span>العرض</span>}
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        onClose={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === dialogRef.current) setOpen(false);
        }}
        className="anim-pop m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-brand-purple/15 bg-surface p-0 text-brand-ink shadow-pop backdrop:bg-black/45"
      >
        <div dir="rtl" className="p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id={titleId} className="text-lg font-bold text-brand-ink">
                العرض
              </h2>
              <p className="mt-0.5 text-xs leading-5 text-brand-ink/65">اختر ما يريح عينيك. يُحفَظ على هذا الجهاز فقط.</p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="إغلاق"
              className="-m-1.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-brand-ink/65 hover:bg-brand-purple-tint hover:text-brand-purple"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <fieldset className="mt-5">
            <legend className="mb-2 text-sm font-semibold text-brand-ink">المظهر</legend>
            <div className="flex gap-2">
              {THEME_CHOICES.map(({ value, label, icon: Icon }) => (
                <button key={value} type="button" aria-pressed={prefs.theme === value} onClick={() => set({ theme: value })} className={choice(prefs.theme === value)}>
                  <Icon className="h-5 w-5" aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="mt-5">
            <legend className="mb-2 text-sm font-semibold text-brand-ink">حجم الخط</legend>
            <div className="flex gap-2">
              {TEXT_CHOICES.map(({ value, label, sample }) => (
                <button key={value} type="button" aria-pressed={prefs.text === value} onClick={() => set({ text: value })} className={choice(prefs.text === value)}>
                  <span aria-hidden="true" className={`font-display font-bold leading-none ${sample}`}>
                    أ
                  </span>
                  {label}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="mt-5">
            <button
              type="button"
              role="switch"
              aria-checked={prefs.contrast === "more"}
              onClick={() => set({ contrast: prefs.contrast === "more" ? "normal" : "more" })}
              className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-brand-ink/20 bg-surface px-3.5 py-2.5 text-right transition-colors hover:border-brand-ink/40"
            >
              <span>
                <span className="block text-sm font-semibold text-brand-ink">تباين أعلى</span>
                <span className="block text-xs leading-5 text-brand-ink/65">نصوص وحدود أوضح، لمن يتعبه الخطّ الباهت.</span>
              </span>
              <span
                aria-hidden="true"
                className={`flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors ${prefs.contrast === "more" ? "justify-end bg-primary" : "justify-start bg-quiet-line"}`}
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white shadow">
                  {prefs.contrast === "more" && <Check className="h-3.5 w-3.5 text-primary" />}
                </span>
              </span>
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
