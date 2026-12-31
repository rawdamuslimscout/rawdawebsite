"use client";

import { useEffect } from "react";
import { RotateCw, TriangleAlert } from "lucide-react";
import { buttonClass } from "./_registry/buttons";

/**
 * If anything inside the admin area fails unexpectedly, the admin sees this
 * calm message INSIDE the dashboard (menu still works) instead of a white page.
 */
export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[admin] page error", error);
  }, [error]);

  return (
    <div className="sheet mx-auto mt-6 max-w-lg p-7 text-center sm:p-9">
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-danger-soft text-danger">
        <TriangleAlert className="h-7 w-7" aria-hidden="true" />
      </span>
      <h1 className="mt-4 font-display text-xl font-bold text-brand-ink">تعذّر عرض هذه الصفحة</h1>
      <p className="mt-3 text-sm leading-7 text-brand-ink/75">
        ما حفظته سابقًا لم يتأثّر. اضغط «إعادة المحاولة»؛ وإن تكرّر الأمر فتحقّق من اتصالك بالإنترنت، أو سجّل الخروج ثم ادخل من جديد.
      </p>
      <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
        <button type="button" onClick={() => reset()} className={buttonClass("primary")}>
          <RotateCw className="h-4 w-4" aria-hidden="true" />
          إعادة المحاولة
        </button>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- full reload is intentional after an error */}
        <a href="/admin" className={buttonClass("secondary")}>
          الصفحة الرئيسية
        </a>
      </div>
    </div>
  );
}
