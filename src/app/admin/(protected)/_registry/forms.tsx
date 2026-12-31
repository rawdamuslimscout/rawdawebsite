"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Loader2, TriangleAlert } from "lucide-react";
import { useToast } from "../ToastProvider";
import type { ActionResult } from "./types";
import { buttonClass, type Variant } from "./buttons";

const NETWORK = "تعذّر الاتصال بالخادم. تحقّق من الإنترنت ثم أعد المحاولة.";

type Data = { warnings?: { message: string }[] } | undefined | unknown;

/**
 * The question asked before a change that ends or removes something: a sheet
 * in the page's own language and look, the safe answer focused first.
 * Escape, the backdrop and «تراجع» all cancel.
 */
function ConfirmDialog({
  message,
  confirmLabel,
  danger,
  onAnswer,
}: {
  message: string;
  confirmLabel: string;
  danger: boolean;
  onAnswer: (yes: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onAnswer(false);
      }}
      onClick={(e) => {
        if (e.target === ref.current) onAnswer(false);
      }}
      className="anim-pop m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-brand-purple/15 bg-surface p-0 text-brand-ink shadow-pop backdrop:bg-black/45"
    >
      <div dir="rtl" className="p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${danger ? "bg-danger-soft text-danger" : "bg-warn-soft text-warn"}`}
          >
            <TriangleAlert className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-bold text-brand-ink">
              تأكيد
            </h2>
            <p className="mt-1 whitespace-pre-line text-sm leading-7 text-brand-ink/80">{message}</p>
          </div>
        </div>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" autoFocus onClick={() => onAnswer(false)} className={buttonClass("secondary")}>
            تراجع
          </button>
          <button
            type="button"
            onClick={() => onAnswer(true)}
            className={danger ? `${buttonClass("primary")} !bg-danger-solid hover:!bg-danger-solid/90` : buttonClass("primary")}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}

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
  const [asking, setAsking] = useState<FormData | null>(null);
  const ref = useRef<HTMLFormElement>(null);

  const send = (form: FormData) =>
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

  return (
    <form
      ref={ref}
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        // Read the fields now: they are disabled while the action runs.
        const form = new FormData(e.currentTarget);
        if (confirm) setAsking(form);
        else send(form);
      }}
    >
      <fieldset disabled={pending} className="contents">
        {children}
        <div>
          <button type="submit" aria-busy={pending} className={buttonClass(variant)}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {submitLabel}
          </button>
        </div>
      </fieldset>
      {asking && confirm && (
        <ConfirmDialog
          message={confirm}
          confirmLabel={submitLabel}
          danger={variant === "danger"}
          onAnswer={(yes) => {
            const form = asking;
            setAsking(null);
            if (yes) send(form);
          }}
        />
      )}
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
  const panelId = useId();
  return (
    <div>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls={panelId} className={buttonClass(variant)}>
        {label}
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open && (
        <div id={panelId} className="anim-pop mt-3 rounded-2xl border border-brand-purple/15 bg-quiet-soft/60 p-4 sm:p-5">
          {children}
        </div>
      )}
    </div>
  );
}
