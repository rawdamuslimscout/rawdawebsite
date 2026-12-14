import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireActor } from "@/lib/session";
import { getReportsIndex } from "@/modules/registry";
import { load } from "../_registry/load";
import { PageHeader } from "../_registry/ui";

export const dynamic = "force-dynamic";

/**
 * «التقارير» (increment 10a; 10 §5): the reports the reader may open, by
 * group. Each one checks the reader's scope again when it is opened.
 */
export default async function ReportsPage() {
  const actor = await requireActor();
  const groups = await load(() => getReportsIndex(actor));

  return (
    <div>
      <PageHeader
        title="التقارير"
        subtitle="إحصاءات الفوج وقوائم المتابعة، تُحسب عند فتحها ولا يُحفظ منها شيء. يشمل كلّ تقرير ما يشمله دورك، ويُطبع من الصفحة، ويُنزَّل ملفًّا لمن يُسمح له بذلك."
      />
      {groups.length === 0 ? (
        <p className="rounded-xl bg-white p-4 text-sm text-brand-ink/70 shadow-sm">لا تقارير يشملها دورك.</p>
      ) : (
        groups.map((g) => (
          <section key={g.key} className="mb-8">
            <h2 className="font-display text-lg font-bold text-brand-purple">{g.label}</h2>
            <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {g.reports.map((r) => (
                <Link
                  key={r.key}
                  href={`/admin/reports/${r.key}`}
                  className="flex items-start justify-between gap-3 rounded-2xl border border-brand-purple/10 bg-white p-5 shadow-sm transition-shadow hover:shadow-md"
                >
                  <span>
                    <span className="block font-display text-base font-semibold text-brand-ink">{r.title}</span>
                    <span className="mt-1 block text-xs leading-5 text-brand-ink/60">{r.summary}</span>
                  </span>
                  <ArrowLeft className="mt-1 h-4 w-4 shrink-0 text-brand-ink/30" aria-hidden="true" />
                </Link>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
