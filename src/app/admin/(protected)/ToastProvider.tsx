"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import { AlertTriangle, CheckCircle2, XCircle, X } from "lucide-react";

type Toast = {
  id: number;
  kind: "success" | "error" | "warning";
  message: string;
};

type ToastContextValue = {
  showSuccess: (message: string) => void;
  showError: (message: string) => void;
  /** Saved, but something deserves attention (e.g. a gender that doesn't match the unit). */
  showWarning: (message: string) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within <ToastProvider>");
  }
  return ctx;
}

export default function ToastProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const idRef = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (kind: Toast["kind"], message: string) => {
      const id = ++idRef.current;
      setToasts((prev) => [...prev, { id, kind, message }]);
      window.setTimeout(() => dismiss(id), kind === "success" ? 4500 : 9000);
    },
    [dismiss],
  );

  const value = useMemo<ToastContextValue>(
    () => ({
      showSuccess: (message: string) => push("success", message),
      showError: (message: string) => push("error", message),
      showWarning: (message: string) => push("warning", message),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* Above the phone's bottom bar; at the reading-end corner on wide screens. */}
      <div
        dir="rtl"
        className="pointer-events-none fixed inset-x-0 bottom-20 z-[70] flex flex-col items-center gap-2 px-4 print:hidden sm:px-6 md:bottom-5 md:items-end"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.kind === "success" ? "status" : "alert"}
            className={`anim-pop pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-xl border bg-surface p-3.5 shadow-pop ${
              toast.kind === "success" ? "border-ok-line" : toast.kind === "warning" ? "border-warn-line" : "border-danger-line"
            }`}
          >
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                toast.kind === "success" ? "bg-ok-soft text-ok" : toast.kind === "warning" ? "bg-warn-soft text-warn" : "bg-danger-soft text-danger"
              }`}
            >
              {toast.kind === "success" ? (
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              ) : toast.kind === "warning" ? (
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              ) : (
                <XCircle className="h-4 w-4" aria-hidden="true" />
              )}
            </span>
            <p className="flex-1 pt-0.5 text-sm font-medium leading-6 text-brand-ink">{toast.message}</p>
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              className="-m-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-brand-ink/60 transition-colors hover:bg-quiet-soft hover:text-brand-ink"
              aria-label="إغلاق"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
