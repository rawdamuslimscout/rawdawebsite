import Link from "next/link";
import { redirect } from "next/navigation";
import { requireActor } from "@/lib/session";
import { getFundsScreen } from "@/modules/registry";
import { load } from "../_registry/load";
import { Day } from "../_registry/register-parts";
import { Badge, PageHeader, Section } from "../_registry/ui";
import { Balances } from "./parts";

export const dynamic = "force-dynamic";

type Place = Awaited<ReturnType<typeof getFundsScreen>>["places"][number];

const LEVELS = [
  { key: "TROOP", title: "الفوج" },
  { key: "UNIT", title: "الوحدات" },
  { key: "GROUP", title: "المجموعات" },
] as const;

/**
 * «الصناديق» (increment 12c1): the funds the reader reads, with what each
 * holds in dollars and in pounds. Someone with one fund goes straight to it.
 */
export default async function FundsPage() {
  const actor = await requireActor();
  const { places } = await load(() => getFundsScreen(actor));
  if (places.length === 1) redirect(`/admin/funds/${places[0].key}`);

  return (
    <div>
      <PageHeader title="الصناديق" subtitle="صناديق المستويات التي تطّلع عليها: لكلّ مستوى سجلّه، ولكلّ عملة رصيدها، بلا تحويل بين العملتين." />
      {LEVELS.map((level) => {
        const here = places.filter((p) => p.level === level.key);
        if (!here.length) return null;
        return (
          <Section key={level.key} title={level.title}>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {here.map((p) => (
                <FundCard key={p.key} place={p} />
              ))}
            </ul>
          </Section>
        );
      })}
    </div>
  );
}

function FundCard({ place: p }: { place: Place }) {
  return (
    <li>
      <Link href={`/admin/funds/${p.key}`} className="block h-full rounded-xl border border-brand-purple/10 p-4 hover:bg-brand-purple-tint/50">
        <span className="font-semibold text-brand-ink">{p.title}</span>
        <span className="mt-2 block text-sm text-brand-ink/80">
          <span className="block text-xs text-brand-ink/55">الرصيد</span>
          <Balances balance={p.balance} />
        </span>
        {p.level !== "TROOP" && (
          <span className="mt-1 block text-xs text-brand-ink/60">
            {p.auditedThrough ? (
              <>
                دُقّق حتى <Day value={p.auditedThrough} />
              </>
            ) : (
              "لم يُدقَّق بعد"
            )}
          </span>
        )}
        {(p.auditDue || p.keeps || !p.open) && (
          <span className="mt-2 flex flex-wrap gap-1">
            {p.auditDue && <Badge tone="amber">ينتظر التدقيق</Badge>}
            {p.keeps && <Badge tone="green">تسجّله أنت</Badge>}
            {!p.open && <Badge tone="gray">مغلق</Badge>}
          </span>
        )}
      </Link>
    </li>
  );
}
