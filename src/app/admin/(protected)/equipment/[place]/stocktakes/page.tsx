import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getStocktakes } from "@/modules/registry";
import { buttonClass } from "../../../_registry/buttons";
import { load } from "../../../_registry/load";
import { Day } from "../../../_registry/register-parts";
import { Badge, Empty, PageHeader } from "../../../_registry/ui";
import { linesLabel } from "../../parts";

export const dynamic = "force-dynamic";

/** A store's stocktakes, the months' reports (increment 12d), the latest first. */
export default async function StocktakesPage({ params }: { params: Promise<{ place: string }> }) {
  const actor = await requireActor();
  const { place: key } = await params;
  const data = await load(() => getStocktakes(actor, key));
  const { place, keeps, stocktakes } = data;
  const base = `/admin/equipment/${place.key}`;

  return (
    <div className="max-w-3xl">
      <PageHeader title="تقارير الجرد" back={{ href: base, label: `مخزن ${place.title}` }} subtitle="تقرير الشهر جردٌ: كلّ صنف معدود بحالته، مع ما تغيّر منذ الجرد السابق وما هو معار.">
        {keeps && place.open && (
          <Link href={`${base}/stocktake`} className={buttonClass("primary")}>
            الجرد
          </Link>
        )}
      </PageHeader>
      {stocktakes.length === 0 ? (
        <Empty>لم يُجرد هذا المخزن بعد.</Empty>
      ) : (
        <ul className="divide-y divide-brand-purple/5 rounded-2xl border border-brand-purple/10 bg-surface shadow-sm">
          {stocktakes.map((s) => (
            <li key={s.id}>
              <Link href={`${base}/stocktakes/${s.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-4 hover:bg-brand-purple-tint/40">
                <span className="font-semibold text-brand-ink">
                  جرد <Day value={s.date} />
                </span>
                <span className="text-sm text-brand-ink/65">{s.lines ? linesLabel(s.lines) : "فارغ"}</span>
                {s.missing > 0 && <Badge tone="red">ناقص {s.missing}</Badge>}
                {s.conditions > 0 && <Badge tone="amber">تغيّرت حالة {s.conditions === 1 ? "صنف" : linesLabel(s.conditions)}</Badge>}
                {s.by && <span className="text-xs text-brand-ink/60">حساب «{s.by}»</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
