import Link from "next/link";
import { redirect } from "next/navigation";
import { requireActor } from "@/lib/session";
import { getStoresScreen } from "@/modules/registry";
import { load } from "../_registry/load";
import { Day } from "../_registry/register-parts";
import { Badge, PageHeader, Section } from "../_registry/ui";
import { linesLabel, piecesLabel } from "./parts";

export const dynamic = "force-dynamic";

type Place = Awaited<ReturnType<typeof getStoresScreen>>["places"][number];

const LEVELS = [
  { key: "TROOP", title: "الفوج" },
  { key: "UNIT", title: "الوحدات" },
  { key: "GROUP", title: "المجموعات" },
] as const;

/**
 * «التجهيزات» (increment 12d): the stores the reader reads, with what each
 * holds and its late loans. Someone with one store goes straight to it.
 */
export default async function EquipmentPage() {
  const actor = await requireActor();
  const { places } = await load(() => getStoresScreen(actor));
  if (places.length === 1) redirect(`/admin/equipment/${places[0].key}`);

  return (
    <div>
      <PageHeader title="التجهيزات" subtitle="مخازن المستويات التي تطّلع عليها: لكلّ مستوى مخزنه وسجلّ إعارته وجرده الشهري." />
      {LEVELS.map((level) => {
        const here = places.filter((p) => p.level === level.key);
        if (!here.length) return null;
        return (
          <Section key={level.key} title={level.title}>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {here.map((p) => (
                <StoreCard key={p.key} place={p} />
              ))}
            </ul>
          </Section>
        );
      })}
    </div>
  );
}

function StoreCard({ place: p }: { place: Place }) {
  return (
    <li>
      <Link href={`/admin/equipment/${p.key}`} className="block h-full rounded-xl border border-brand-purple/10 p-4 hover:bg-brand-purple-tint/50">
        <span className="font-semibold text-brand-ink">{p.title}</span>
        <span className="mt-2 block text-sm text-brand-ink/80">
          {p.lines ? (
            <>
              {linesLabel(p.lines)}، {piecesLabel(p.held)}
              {p.onLoan > 0 && <span className="block text-xs text-brand-ink/60">منها {p.onLoan} معارة</span>}
            </>
          ) : (
            <span className="text-brand-ink/55">لا شيء في المخزن</span>
          )}
        </span>
        <span className="mt-1 block text-xs text-brand-ink/60">
          {p.lastStocktake ? (
            <>
              آخر جرد <Day value={p.lastStocktake} />
            </>
          ) : (
            "لم يُجرد بعد"
          )}
        </span>
        {(p.overdue > 0 || p.keeps || !p.open) && (
          <span className="mt-2 flex flex-wrap gap-1">
            {p.overdue > 0 && <Badge tone="amber">إعارات متأخرة: {p.overdue}</Badge>}
            {p.keeps && <Badge tone="green">تسجّله أنت</Badge>}
            {!p.open && <Badge tone="gray">مغلق</Badge>}
          </span>
        )}
      </Link>
    </li>
  );
}
