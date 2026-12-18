import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getStore } from "@/modules/registry";
import { SOURCE_LABELS } from "@/modules/registry/equipment-rules";
import { buttonClass } from "../../_registry/buttons";
import { load } from "../../_registry/load";
import { Text } from "../../_registry/ltr-text";
import { Day } from "../../_registry/register-parts";
import { Badge, Empty, Facts, PageHeader, Section } from "../../_registry/ui";
import { Money } from "../../funds/parts";
import { Condition, piecesLabel, StoreValue } from "../parts";

export const dynamic = "force-dynamic";

type Store = Awaited<ReturnType<typeof getStore>>;
type Line = Store["lines"][number];

/**
 * One store's register, سجلّ المخزن (increment 12d): its lines, each with what
 * it holds now, in the store and lent. By default the lines that hold
 * something; «كلّ الأسطر» adds those emptied and the cancelled ones.
 */
export default async function StorePage({ params, searchParams }: { params: Promise<{ place: string }>; searchParams: Promise<{ all?: string | string[] }> }) {
  const actor = await requireActor();
  const { place: key } = await params;
  const sp = await searchParams;
  const store = await load(() => getStore(actor, { place: key, all: sp.all === "1" }));
  const { place, keeps, totals, loans } = store;
  const base = `/admin/equipment/${place.key}`;
  const writes = keeps && place.open;

  return (
    <div>
      <PageHeader
        title={`مخزن ${place.title}`}
        back={store.alone ? undefined : { href: "/admin/equipment", label: "التجهيزات" }}
        subtitle={!place.open ? "لا يُسجَّل شيء جديد في هذا المخزن." : keeps ? undefined : "اطّلاع فقط: يسجّل أمين التجهيزات في هذا المستوى."}
      >
        {writes && (
          <Link href={`${base}/new`} className={buttonClass("primary")}>
            صنف جديد
          </Link>
        )}
        {writes && totals.held - totals.onLoan > 0 && (
          <Link href={`${base}/loans/new`} className={buttonClass("secondary")}>
            إعارة
          </Link>
        )}
        <Link href={`${base}/loans`} className={buttonClass("secondary")}>
          الإعارات
        </Link>
        {writes && !store.stocktakeToday && (
          <Link href={`${base}/stocktake`} className={buttonClass("secondary")}>
            الجرد
          </Link>
        )}
        <Link href={`${base}/stocktakes`} className={buttonClass("secondary")}>
          تقارير الجرد
        </Link>
      </PageHeader>

      {loans.overdue > 0 && (
        <p className="mb-5 rounded-xl bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
          {loans.overdue === 1 ? "إعارة متأخرة" : `${loans.overdue} إعارات متأخرة`} عن موعد إرجاعها.{" "}
          <Link href={`${base}/loans`} className="font-semibold underline">
            الإعارات
          </Link>
        </p>
      )}

      <Section title="ما في المخزن">
        <Facts
          items={[
            { label: "الأصناف", value: totals.lines },
            { label: "القطع", value: totals.held },
            { label: "منها معارة", value: totals.onLoan ? `${totals.onLoan} (في ${loans.out === 1 ? "إعارة واحدة" : `${loans.out} إعارات`})` : "لا شيء" },
            { label: "القيمة المسجّلة", value: <StoreValue value={totals.value} /> },
            {
              label: "آخر جرد",
              value: store.lastStocktake ? (
                <Link href={`${base}/stocktakes/${store.lastStocktake.id}`} className="hover:underline">
                  <Day value={store.lastStocktake.date} />
                </Link>
              ) : (
                "لم يُجرد بعد"
              ),
            },
          ]}
        />
      </Section>

      <nav aria-label="الأسطر" className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        {store.all ? (
          <Link href={base} className={buttonClass("secondary")}>
            ما في المخزن فقط
          </Link>
        ) : (
          store.hidden > 0 && (
            <Link href={`${base}?all=1`} className={buttonClass("secondary")}>
              كلّ الأسطر ({store.hidden} لم يبقَ منها شيء أو ملغاة)
            </Link>
          )
        )}
      </nav>

      {store.lines.length === 0 ? (
        <Empty>{store.first ? "لم يُسجَّل شيء في هذا المخزن بعد." : "لا شيء في هذا المخزن الآن."}</Empty>
      ) : (
        <ul className="divide-y divide-brand-purple/5 rounded-2xl border border-brand-purple/10 bg-white shadow-sm">
          {store.lines.map((l) => (
            <LineRow key={l.id} line={l} href={`${base}/${l.id}`} />
          ))}
        </ul>
      )}
    </div>
  );
}

function LineRow({ line: l, href }: { line: Line; href: string }) {
  const gone = l.cancelled || l.held === 0;
  return (
    <li>
      <Link href={href} className="block p-4 hover:bg-brand-purple-tint/40">
        <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <span className={`min-w-0 font-semibold text-brand-ink ${l.cancelled ? "line-through" : ""}`}>
            <span className="me-1 text-brand-purple">{l.serial}</span> <Text value={l.name} />
            {l.kind && (
              <span className="ms-2 text-xs font-normal text-brand-ink/60">
                <Text value={l.kind} />
              </span>
            )}
          </span>
          <span className={`font-semibold ${gone ? "text-brand-ink/45" : "text-brand-ink"}`}>{l.cancelled ? "ملغى" : piecesLabel(l.held)}</span>
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-brand-ink/65">
          <Condition value={l.condition} />
          {l.onLoan > 0 && <Badge tone="amber">معار منها {l.onLoan}</Badge>}
          <span className="text-xs">
            دخل <Day value={l.date} />
          </span>
          <span className="text-xs">{SOURCE_LABELS[l.source]}</span>
          {l.unitValue !== null && l.currency && (
            <span className="text-xs">
              القطعة <Money cents={l.unitValue} currency={l.currency} />
            </span>
          )}
          {l.fromItemId && <span className="text-xs">من نقل أو تغيّر حالة</span>}
          {!l.cancelled && l.held === 0 && <Badge tone="gray">لم يبقَ منه شيء</Badge>}
        </span>
      </Link>
    </li>
  );
}
