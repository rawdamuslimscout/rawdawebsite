import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { requireSignedInPage } from "@/lib/session";
import { SITE_URL } from "@/lib/site";
import { buttonClass } from "../_registry/buttons";

export const dynamic = "force-dynamic";

/** Where a signed-in user lands when their roles don't include what a page needs. Shows no data. */
export default async function NoAccessPage() {
  await requireSignedInPage();
  return (
    <div className="sheet mx-auto mt-6 max-w-lg p-7 text-center sm:p-9">
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-purple-tint text-brand-purple">
        <ShieldAlert className="h-7 w-7" aria-hidden="true" />
      </span>
      <h1 className="mt-4 font-display text-xl font-bold text-brand-ink">هذه الصفحة ليست ضمن مهامّك</h1>
      <p className="mt-3 text-sm leading-7 text-brand-ink/75">
        دخولك سليم، لكنّ الأدوار الممنوحة لحسابك لا تشمل هذا القسم. إن كنت تحتاج إليه، اطلب من عميد الفوج أو أمين سرّه منحك
        الدور المناسب.
      </p>
      <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
        <Link href="/admin" className={buttonClass("primary")}>
          الصفحة الرئيسية
        </Link>
        <Link href={SITE_URL} className={buttonClass("secondary")}>
          الموقع العامّ
        </Link>
      </div>
    </div>
  );
}
