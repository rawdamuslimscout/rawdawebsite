import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { requireSignedInPage } from "@/lib/session";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";

/** Where a signed-in user lands when their roles don't include what a page needs. Shows no data. */
export default async function NoAccessPage() {
  await requireSignedInPage();
  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-brand-purple/10 bg-white p-8 text-center shadow-sm">
      <ShieldAlert className="mx-auto h-10 w-10 text-brand-purple" aria-hidden="true" />
      <h1 className="mt-4 font-display text-xl font-bold text-brand-ink">لا تملك صلاحية لهذه الصفحة</h1>
      <p className="mt-3 text-sm leading-7 text-brand-ink/70">
        حسابك مسجَّل الدخول، لكنّ الأدوار الممنوحة له لا تشمل هذا القسم. إن كنت تحتاج إليه، اطلب من
        عميد الفوج أو أمين سرّه منحك الدور المناسب.
      </p>
      <Link
        href={SITE_URL}
        className="mt-6 inline-block rounded-lg bg-brand-purple px-4 py-2 text-sm font-medium text-white hover:bg-brand-purple-dark"
      >
        العودة إلى الموقع
      </Link>
    </div>
  );
}
