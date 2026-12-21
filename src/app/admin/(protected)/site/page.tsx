import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Settings } from "lucide-react";
import { resourceGroups, resourceRegistry } from "@/lib/admin-resources";
import { getContentCounts } from "@/lib/admin-dashboard";
import { NO_ACCESS_PATH, requireActor } from "@/lib/session";
import { PageHeader } from "../_registry/ui";

export const dynamic = "force-dynamic";

/**
 * The public site's content, every block with how many entries it has: what
 * the home page listed before 15b. Only for whoever edits the site
 * (getContentCounts checks it on the server).
 */
export default async function SiteContentPage() {
  await requireActor();
  const contentCounts = await getContentCounts();
  if (!contentCounts) redirect(NO_ACCESS_PATH);
  const entries = Object.values(resourceRegistry).filter((r) => !r.navHidden);
  const failed = [...contentCounts.values()].length > 0 && [...contentCounts.values()].every((c) => c === null);

  return (
    <div>
      <PageHeader title="محتوى الموقع العامّ" subtitle="كلّ بطاقة تذكر لك أين يظهر هذا المحتوى في الموقع، والتغييرات تظهر مباشرة بعد الحفظ." />
      {failed && (
        <p className="mb-6 rounded-xl bg-red-50 p-4 text-sm leading-6 text-red-700">
          تعذّر الاتصال بقاعدة البيانات الآن. حدّث الصفحة بعد قليل، وإن استمرت المشكلة تواصل مع المطوّر.
        </p>
      )}
      <Link
        href="/admin/site-settings"
        className="group flex items-center justify-between gap-3 rounded-2xl border border-brand-purple/10 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-brand-purple/25 hover:shadow-md"
      >
        <span className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-purple-tint text-brand-purple">
            <Settings className="h-5 w-5" aria-hidden="true" />
          </span>
          <span>
            <span className="block font-display text-base font-semibold text-brand-ink">إعدادات الموقع العامة</span>
            <span className="block text-xs leading-5 text-brand-ink/55">اسم الفوج، رقم الهاتف، العنوان، رابط إنستغرام، صور «عن الفوج»</span>
          </span>
        </span>
        <ArrowLeft className="h-4 w-4 shrink-0 text-brand-ink/30 transition group-hover:-translate-x-0.5 group-hover:text-brand-purple" aria-hidden="true" />
      </Link>
      {Object.entries(resourceGroups).map(([groupKey, groupLabel]) => {
        const items = entries.filter((r) => r.group === groupKey);
        if (items.length === 0) return null;
        return (
          <section key={groupKey} className="mt-8">
            <h2 className="font-display text-lg font-bold text-brand-purple">{groupLabel}</h2>
            <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {items.map((r) => {
                const count = contentCounts.get(r.key);
                return (
                  <Link
                    key={r.key}
                    href={`/admin/${r.key}`}
                    className="flex flex-col rounded-2xl border border-brand-purple/10 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-brand-purple/25 hover:shadow-md"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-base font-semibold text-brand-ink">{r.label}</h3>
                      {typeof count === "number" && (
                        <span className="shrink-0 rounded-full bg-brand-purple-tint px-2.5 py-1 text-xs font-bold text-brand-purple">{count}</span>
                      )}
                    </div>
                    <p className="mt-2 text-xs leading-5 text-brand-ink/55">{r.description}</p>
                  </Link>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
