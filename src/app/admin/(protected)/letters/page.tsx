import Link from "next/link";
import { redirect } from "next/navigation";
import { requireActor } from "@/lib/session";
import { getLettersScreen } from "@/modules/registry";
import { load } from "../_registry/load";
import { Badge, PageHeader, Section } from "../_registry/ui";

export const dynamic = "force-dynamic";

type Place = Awaited<ReturnType<typeof getLettersScreen>>["places"][number];

const LEVELS = [
  { key: "TROOP", title: "الفوج" },
  { key: "UNIT", title: "الوحدات" },
  { key: "GROUP", title: "المجموعات" },
] as const;

/**
 * «الصادر والوارد» (increment 12b1): the registers the reader reads, with
 * what waits in each. Someone with one register goes straight to it.
 */
export default async function LettersPage() {
  const actor = await requireActor();
  const { places, year } = await load(() => getLettersScreen(actor));
  if (places.length === 1) redirect(`/admin/letters/${places[0].key}`);

  return (
    <div>
      <PageHeader title="الصادر والوارد" subtitle="سجلّات الكتب المرسَلة والمستلَمة التي تطّلع عليها. لكلّ مستوى سجلّه وترقيمه." />
      {LEVELS.map((level) => {
        const here = places.filter((p) => p.level === level.key);
        if (!here.length) return null;
        return (
          <Section key={level.key} title={level.title}>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {here.map((p) => (
                <PlaceCard key={p.key} place={p} year={year} />
              ))}
            </ul>
          </Section>
        );
      })}
    </div>
  );
}

function PlaceCard({ place: p, year }: { place: Place; year: number }) {
  return (
    <li>
      <Link href={`/admin/letters/${p.key}`} className="block h-full rounded-xl border border-brand-purple/10 p-4 hover:bg-brand-purple-tint/50">
        <span className="font-semibold text-brand-ink">{p.title}</span>
        <span className="mt-1 block text-xs text-brand-ink/60">
          في سنة {year}: الوارد {p.incoming}، الصادر {p.outgoing}
        </span>
        {(p.toRecord > 0 || p.toDecide > 0 || p.keeps || !p.open) && (
          <span className="mt-2 flex flex-wrap gap-1">
            {p.toRecord > 0 && <Badge tone="amber">تنتظر التسجيل: {p.toRecord}</Badge>}
            {p.toDecide > 0 && <Badge tone="amber">تنتظر القرار: {p.toDecide}</Badge>}
            {p.keeps && <Badge tone="green">تسجّله أنت</Badge>}
            {!p.open && <Badge tone="gray">مغلق</Badge>}
          </span>
        )}
      </Link>
    </li>
  );
}
