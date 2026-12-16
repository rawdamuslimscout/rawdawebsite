"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Loader2 } from "lucide-react";
import { useToast } from "../ToastProvider";
import type { ActionResult } from "./types";
import { buttonClass, type Variant } from "./buttons";

const NETWORK = "تعذّر الاتصال بالخادم. تحقّق من الإنترنت ثم أعد المحاولة.";

type Data = { warnings?: { message: string }[] } | undefined | unknown;

/**
 * A form that calls a registry server action with its FormData. Success:
 * toast, optional reset, then the page re-renders with fresh data (or moves
 * to `redirectTo` + the returned id). Refusal: the service's Arabic message.
 * The actor is never part of the form: the action reads it from the session.
 */
export function ActionForm({
  action,
  children,
  submitLabel,
  success,
  variant = "primary",
  confirm,
  reset = true,
  redirectTo,
  // A grid, not space-y: the fields are inside the fieldset below, which has no box of its own.
  className = "grid grid-cols-1 gap-4",
}: {
  action: (form: FormData) => Promise<ActionResult<unknown>>;
  children?: React.ReactNode;
  submitLabel: string;
  success?: string;
  variant?: Variant;
  /** Asked before submitting (for changes that end or remove something). */
  confirm?: string;
  reset?: boolean;
  /** After success, go to this path followed by the returned `id`. */
  redirectTo?: string;
  className?: string;
}) {
  const router = useRouter();
  const { showSuccess, showError, showWarning } = useToast();
  const [pending, start] = useTransition();
  const ref = useRef<HTMLFormElement>(null);

  return (
    <form
      ref={ref}
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        if (confirm && !window.confirm(confirm)) return;
        const form = new FormData(e.currentTarget);
        start(async () => {
          let result: ActionResult<unknown>;
          try {
            result = await action(form);
          } catch {
            showError(NETWORK);
            return;
          }
          if (!result.ok) {
            showError(result.error);
            return;
          }
          if (success) showSuccess(success);
          const data = result.data as Data;
          if (data && typeof data === "object" && "warnings" in data && Array.isArray(data.warnings)) {
            for (const w of data.warnings) if (w && typeof w.message === "string") showWarning(w.message);
          }
          if (reset) ref.current?.reset();
          if (redirectTo && data && typeof data === "object" && "id" in data && typeof data.id === "string") {
            router.push(`${redirectTo}${data.id}`);
          } else {
            router.refresh();
          }
        });
      }}
    >
      <fieldset disabled={pending} className="contents">
        {children}
        <div>
          <button type="submit" className={buttonClass(variant)}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {submitLabel}
          </button>
        </div>
      </fieldset>
    </form>
  );
}

/** A labelled panel that opens on demand (the "add…" and "change…" forms). */
export function Disclosure({
  label,
  children,
  variant = "secondary",
  defaultOpen = false,
}: {
  label: string;
  children: React.ReactNode;
  variant?: Variant;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className={buttonClass(variant)}>
        {label}
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open && <div className="mt-3 rounded-2xl border border-brand-purple/10 bg-brand-cream/60 p-4">{children}</div>}
    </div>
  );
}
