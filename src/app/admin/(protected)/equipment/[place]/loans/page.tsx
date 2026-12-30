import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getLoans } from "@/modules/registry";
import { buttonClass } from "../../../_registry/buttons";
import { load } from "../../../_registry/load";
import { Text } from "../../../_registry/ltr-text";
import { Day } from "../../../_registry/register-parts";
import { Empty, PageHeader } from "../../../_registry/ui";
import { Borrower, LoanBadge } from "../../parts";

export const dynamic = "force-dynamic";

/**
 * A store's loans, سجلّ الإعارة (increment 12d): those out, the late ones
 * first; «كلّ الإعارات» adds those returned and cancelled, the latest first.
 */
export default async function LoansPage({ params, searchParams }: { params: Promise<{ place: string }>; searchParams: Promise<{ all?: string | string[] }> }) {
  const actor = await requireActor();
  const { place: key } = await params;
  const sp = await searchParams;
  const data = await load(() => getLoans(actor, { place: key, all: sp.all === "1" }));
  const { place, keeps, loans } = data;
  const base = `/admin/equipment/${place.key}`;

  return (
    <div className="max-w-4xl">
      <PageHeader title="الإعارات" back={{ href: base, label: `مخزن ${place.title}` }} subtitle={data.all ? "كلّ إعارات المخزن، الأحدث أوّلًا." : "الإعارات التي لم يرجع كلّ ما فيها، المتأخرة أوّلًا."}>
        {keeps && place.open && (
          <Link href={`${base}/loans/new`} className={buttonClass("primary")}>
            إعارة
          </Link>
        )}
        <Link href={data.all ? `${base}/loans` : `${base}/loans?all=1`} className={buttonClass("secondary")}>
          {data.all ? "المعارة الآن فقط" : "كلّ الإعارات"}
        </Link>
      </PageHeader>

      {loans.length === 0 ? (
        <Empty>{data.all ? "لم يُعَر شيء من هذا المخزن." : "لا شيء معار من هذا المخزن الآن."}</Empty>
      ) : (
        <ul className="divide-y divide-brand-purple/5 rounded-2xl border border-brand-purple/10 bg-surface shadow-sm">
          {loans.map((l) => (
            <li key={l.id}>
              <Link href={`${base}/loans/${l.id}`} className="block p-4 hover:bg-brand-purple-tint/40">
                <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className={`min-w-0 font-semibold text-brand-ink ${l.cancelled ? "line-through" : ""}`}>
                    <span className="me-1 text-brand-purple">{l.serial}</span> <Borrower borrower={l.borrower} />
                  </span>
                  <LoanBadge state={l.state} cancelled={l.cancelled} />
                </span>
                <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-brand-ink/65">
                  <span>
                    أُعيرت <Day value={l.lentOn} />
                  </span>
                  <span>
                    موعد الإرجاع <Day value={l.dueOn} />
                  </span>
                  {l.state.lost > 0 && <span className="text-danger">لم يرجع منها {l.state.lost}</span>}
                </span>
                <span className="mt-1 block text-xs text-brand-ink/60">
                  {l.lines.map((x, n) => (
                    <span key={n} className={x.returned ? "text-brand-ink/60" : undefined}>
                      {n > 0 && "، "}
                      {x.quantity} × <Text value={x.name} />
                    </span>
                  ))}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {data.more && <p className="mt-3 text-sm text-brand-ink/65">تظهر أحدث {loans.length} إعارة فقط.</p>}
    </div>
  );
}
