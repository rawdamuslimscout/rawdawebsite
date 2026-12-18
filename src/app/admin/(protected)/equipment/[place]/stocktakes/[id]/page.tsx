import { requireActor } from "@/lib/session";
import { getSiteSettings } from "@/lib/data";
import { getStocktakeReport } from "@/modules/registry";
import { CONDITION_LABELS, LEAVE_REASON_LABELS, MOVEMENT_LABELS, SOURCE_LABELS } from "@/modules/registry/equipment-rules";
import { formatAmount, FUND_CURRENCY_SIGNS } from "@/modules/registry/fund-rules";
import { load } from "../../../../_registry/load";
import { Text } from "../../../../_registry/ltr-text";
import { Day } from "../../../../_registry/register-parts";
import { PageHeader } from "../../../../_registry/ui";
import PrintButton from "../../../../reports/PrintButton";
import { Borrower } from "../../../parts";

export const dynamic = "force-dynamic";

type Report = Awaited<ReturnType<typeof getStocktakeReport>>;

const cell = "border border-brand-ink/30 px-2 py-1.5 align-top";

/**
 * تقرير الجرد الشهري (increment 12d; 12-offices.md §8): a stocktake as it was
 * recorded, every line counted with its condition, what changed since the
 * previous one and what was out on loan, with room for the quartermaster's
 * and the leader's signatures on paper. Read by whoever reads the store.
 */
export default async function StocktakeReportPage({ params }: { params: Promise<{ place: string; id: string }> }) {
  const actor = await requireActor();
  const { place: key, id } = await params;
  const [report, site] = await Promise.all([load(() => getStocktakeReport(actor, key, id)), getSiteSettings()]);
  const { place, stocktake: st, totals } = report;
  const base = `/admin/equipment/${place.key}`;
  const value = (["USD", "LBP"] as const).filter((c) => totals.value[c] > 0);

  return (
    <div className="max-w-4xl">
      <div className="print:hidden">
        <PageHeader title="تقرير الجرد" back={{ href: `${base}/stocktakes`, label: "تقارير الجرد" }}>
          <PrintButton />
        </PageHeader>
      </div>

      <article className="rounded-2xl border border-brand-purple/10 bg-white p-6 text-sm leading-7 text-brand-ink shadow-sm print:border-0 print:p-0 print:text-black print:shadow-none">
        <header className="mb-6 text-center">
          <p className="mb-2">بسم الله الرحمن الرحيم</p>
          {site.parent && <p className="font-semibold">{site.parent}</p>}
          <p className="font-semibold">{site.name}</p>
          <h1 className="mt-4 font-display text-xl font-bold">تقرير الجرد</h1>
          <p className="font-semibold">
            مخزن {place.title}، جرد يوم <Day value={st.date} />
          </p>
          {report.previous && (
            <p className="text-xs">
              الجرد السابق: <Day value={report.previous.date} />
            </p>
          )}
        </header>

        <section className="mb-5 break-inside-avoid">
          <table className="w-full border-collapse text-right">
            <tbody>
              <Row label="الأصناف المجرودة" value={totals.lines} />
              <Row label="ما ينبغي أن يكون في المخزن" value={totals.expected} />
              <Row label="الموجود" value={totals.counted} />
              <Row label="الناقص" value={totals.missing} />
              <Row label="المعار يوم الجرد" value={totals.onLoan} />
              <Row label="أصناف تغيّرت حالتها" value={totals.conditions} />
              {value.length > 0 && (
                <Row
                  label="القيمة المسجّلة"
                  value={value.map((c) => (
                    <bdi key={c} dir="ltr" className="block whitespace-nowrap">
                      {formatAmount(totals.value[c], c)} {FUND_CURRENCY_SIGNS[c]}
                    </bdi>
                  ))}
                />
              )}
            </tbody>
          </table>
        </section>

        {report.lines.length > 0 && (
          <Part title="الأصناف">
            <Grid head={["متسلسل", "الصنف", "الحالة", "ينبغي", "الموجود", "الناقص", "معار", "ملاحظة"]}>
              {report.lines.map((l) => (
                <tr key={l.id} className="break-inside-avoid">
                  <td className={cell}>{l.item.serial}</td>
                  <td className={cell}>
                    <Text value={l.item.name} />
                  </td>
                  <td className={cell}>
                    {CONDITION_LABELS[l.condition]}
                    {l.counted > 0 && l.conditionFound !== l.condition && <span className="block font-semibold">وُجد {CONDITION_LABELS[l.conditionFound]}</span>}
                  </td>
                  <td className={cell}>{l.expected}</td>
                  <td className={cell}>{l.counted}</td>
                  <td className={`${cell} ${l.missing ? "font-semibold" : ""}`}>{l.missing || ""}</td>
                  <td className={cell}>{l.onLoan || ""}</td>
                  <td className={cell}>{l.note && <Text value={l.note} />}</td>
                </tr>
              ))}
            </Grid>
          </Part>
        )}

        <Changes report={report} />

        {report.out.length > 0 && (
          <Part title="المعار يوم الجرد">
            <Grid head={["الإعارة", "الصنف", "الكمّية", "المستعير", "أُعير", "موعد الإرجاع"]}>
              {report.out.map((o, n) => (
                <tr key={n} className="break-inside-avoid">
                  <td className={cell}>{o.loan.serial}</td>
                  <td className={cell}>
                    {o.item.serial} <Text value={o.item.name} />
                  </td>
                  <td className={cell}>{o.quantity}</td>
                  <td className={cell}>
                    <Borrower borrower={o.loan.borrower} short />
                  </td>
                  <td className={cell}>
                    <Day value={o.loan.lentOn} />
                  </td>
                  <td className={`${cell} ${o.overdue ? "font-semibold" : ""}`}>
                    <Day value={o.loan.dueOn} />
                    {o.overdue && " (متأخرة)"}
                  </td>
                </tr>
              ))}
            </Grid>
          </Part>
        )}

        {st.note && (
          <Part title="ملاحظات">
            <p>
              <Text value={st.note} />
            </p>
          </Part>
        )}

        <footer className="mt-12 grid break-inside-avoid grid-cols-2 gap-8">
          <Signature title="أمين التجهيزات" />
          <Signature title="القائد" />
        </footer>
      </article>
    </div>
  );
}

/** What changed since the previous stocktake: what entered, what left, moved or changed condition, what was lent and what came back. */
function Changes({ report }: { report: Report }) {
  const { entered, movements, lent, returned } = report;
  if (!entered.length && !movements.length && !lent.length && !returned.length) {
    return <p className="mb-5">لم يتغيّر شيء منذ {report.previous ? "الجرد السابق" : "فتح المخزن"}.</p>;
  }
  return (
    <>
      {entered.length > 0 && (
        <Part title={report.previous ? "ما دخل منذ الجرد السابق" : "ما دخل المخزن"}>
          <Grid head={["متسلسل", "الصنف", "الكمّية", "الحالة", "التاريخ", "المصدر"]}>
            {entered.map((e) => (
              <tr key={e.id} className="break-inside-avoid">
                <td className={cell}>{e.serial}</td>
                <td className={cell}>
                  <Text value={e.name} />
                </td>
                <td className={cell}>{e.quantity}</td>
                <td className={cell}>{CONDITION_LABELS[e.condition]}</td>
                <td className={cell}>
                  <Day value={e.date} />
                </td>
                <td className={cell}>
                  {e.from ? (e.from.kind === "MOVED" ? `نقل من مخزن ${e.from.place} (${e.from.serial})` : `تغيّر حالة الصنف ${e.from.serial}`) : SOURCE_LABELS[e.source]}
                </td>
              </tr>
            ))}
          </Grid>
        </Part>
      )}
      {movements.length > 0 && (
        <Part title="ما خرج أو نُقل أو تغيّرت حالته">
          <Grid head={["الصنف", "الحركة", "الكمّية", "التاريخ", "التفصيل"]}>
            {movements.map((m) => (
              <tr key={m.id} className="break-inside-avoid">
                <td className={cell}>
                  {m.item.serial} <Text value={m.item.name} />
                </td>
                <td className={cell}>{MOVEMENT_LABELS[m.kind]}</td>
                <td className={cell}>{m.quantity}</td>
                <td className={cell}>
                  <Day value={m.date} />
                </td>
                <td className={cell}>
                  {m.reason && LEAVE_REASON_LABELS[m.reason]}
                  {m.to && (m.kind === "MOVED" ? `إلى مخزن ${m.to.place}` : `إلى ${CONDITION_LABELS[m.to.condition]} (${m.to.serial})`)}
                </td>
              </tr>
            ))}
          </Grid>
        </Part>
      )}
      {lent.length > 0 && (
        <Part title="إعارات سُجّلت">
          <Grid head={["الإعارة", "المستعير", "القطع", "أُعير", "موعد الإرجاع"]}>
            {lent.map((l) => (
              <tr key={l.id} className="break-inside-avoid">
                <td className={cell}>{l.serial}</td>
                <td className={cell}>
                  <Borrower borrower={l.borrower} short />
                </td>
                <td className={cell}>{l.quantity}</td>
                <td className={cell}>
                  <Day value={l.lentOn} />
                </td>
                <td className={cell}>
                  <Day value={l.dueOn} />
                </td>
              </tr>
            ))}
          </Grid>
        </Part>
      )}
      {returned.length > 0 && (
        <Part title="ما رجع من الإعارات">
          <Grid head={["الإعارة", "الصنف", "أُعير", "رجع", "لم يرجع", "التاريخ", "حالته"]}>
            {returned.map((r, n) => (
              <tr key={n} className="break-inside-avoid">
                <td className={cell}>{r.loan.serial}</td>
                <td className={cell}>
                  {r.item.serial} <Text value={r.item.name} />
                </td>
                <td className={cell}>{r.quantity}</td>
                <td className={cell}>{r.returnedQuantity}</td>
                <td className={`${cell} ${r.lost ? "font-semibold" : ""}`}>{r.lost || ""}</td>
                <td className={cell}>{r.returnedOn && <Day value={r.returnedOn} />}</td>
                <td className={cell}>{r.returnCondition && CONDITION_LABELS[r.returnCondition]}</td>
              </tr>
            ))}
          </Grid>
        </Part>
      )}
    </>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <tr>
      <th scope="row" className="w-56 border border-brand-ink/30 px-3 py-1.5 align-top font-semibold">
        {label}
      </th>
      <td className="border border-brand-ink/30 px-3 py-1.5">{value}</td>
    </tr>
  );
}

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-5">
      <h2 className="mb-2 font-display text-base font-bold">{title}</h2>
      {children}
    </section>
  );
}

function Grid({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto print:overflow-visible">
      <table className="w-full min-w-[34rem] border-collapse text-right text-xs print:min-w-0">
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="border border-brand-ink/30 px-2 py-1.5 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function Signature({ title }: { title: string }) {
  return (
    <div className="text-center">
      <p className="font-semibold">{title}</p>
      <div className="mx-auto mt-12 w-40 border-t border-black/50" />
    </div>
  );
}
