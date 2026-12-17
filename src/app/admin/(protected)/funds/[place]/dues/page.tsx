import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getDuesList } from "@/modules/registry";
import { collectorLabel, DUES_EVERY } from "@/modules/registry/dues-rules";
import { buttonClass } from "../../../_registry/buttons";
import { load } from "../../../_registry/load";
import { Day } from "../../../_registry/register-parts";
import { Badge, Empty, PageHeader, Section } from "../../../_registry/ui";
import { Money } from "../../parts";

export const dynamic = "force-dynamic";

type List = Awaited<ReturnType<typeof getDuesList>>;
type Plan = List["own"][number];

/**
 * «الاشتراكات» of a fund (increment 12c2): the plans it is for, and those it
 * collects for another fund (a unit's share of the troop's dues), each with
 * what is still to hand over.
 */
export default async function DuesListPage({ params }: { params: Promise<{ place: string }> }) {
  const actor = await requireActor();
  const { place: key } = await params;
  const list = await load(() => getDuesList(actor, key));
  const { place, keeps } = list;
  const base = `/admin/funds/${place.key}`;

  return (
    <div>
      <PageHeader
        title={`اشتراكات ${place.title}`}
        back={{ href: base, label: `صندوق ${place.title}` }}
        subtitle="لكلّ اشتراك مبلغه ودوريته ومن يجمعه ومن يشمل. يعلّم الجامع من دفع، فتدخل كلّ جباية قيدًا واحدًا في سجلّ صندوقه."
      >
        {keeps && place.open && (
          <Link href={`${base}/dues/new`} className={buttonClass("primary")}>
            اشتراك جديد
          </Link>
        )}
      </PageHeader>

      {list.collected.length > 0 && (
        <Section title="ما يجمعه هذا الصندوق لصندوق آخر" description="تُجمع هنا، ثمّ تُسلَّم إلى الصندوق الذي هي له.">
          <PlanList plans={list.collected} base={base} />
        </Section>
      )}

      <Section title={`اشتراكات صندوق ${place.title}`}>
        {list.own.length === 0 ? (
          <Empty>لا اشتراكات لهذا الصندوق.{keeps && place.open ? " أنشئ اشتراكًا جديدًا: المبلغ والدورية ومن يشمل ومن يجمعه." : ""}</Empty>
        ) : (
          <PlanList plans={list.own} base={base} />
        )}
      </Section>
    </div>
  );
}

function PlanList({ plans, base }: { plans: Plan[]; base: string }) {
  return (
    <ul className="divide-y divide-brand-purple/5 rounded-xl border border-brand-purple/10">
      {plans.map((p) => {
        const left = p.handOver && (["USD", "LBP"] as const).filter((c) => p.handOver![c] > 0);
        return (
          <li key={p.id}>
            <Link href={`${base}/dues/${p.id}`} className="block p-4 hover:bg-brand-purple-tint/40">
              <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <span className="font-semibold text-brand-ink">{p.name}</span>
                <span className="text-sm font-semibold text-brand-ink">
                  <Money cents={p.rate.amount} currency={p.rate.currency} /> {DUES_EVERY[p.rate.frequency]}
                </span>
              </span>
              <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-brand-ink/65">
                <span>لصندوق {p.fund}</span>
                <span className="text-xs">يجمعه {collectorLabel(p.collector, p.level)}</span>
                {p.endDate &&
                  (p.stopped ? (
                    <Badge tone="gray">أُوقف</Badge>
                  ) : (
                    <span className="text-xs">
                      يتوقّف في <Day value={p.endDate} />
                    </span>
                  ))}
                {left && left.length > 0 && (
                  <Badge tone="amber">
                    للتسليم:{" "}
                    {left.map((c, i) => (
                      <span key={c}>
                        {i > 0 && " و"}
                        <Money cents={p.handOver![c]} currency={c} />
                      </span>
                    ))}
                  </Badge>
                )}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
