import Form from "next/form";
import { requireActor } from "@/lib/session";
import { getFundYear } from "@/modules/registry";
import { formatAmount, FUND_CURRENCIES, FUND_CURRENCY_LABELS, FUND_KIND_LABELS, monthLabel, type Cents, type FundCurrencyKey } from "@/modules/registry/fund-rules";
import { buttonClass } from "../../../_registry/buttons";
import { load } from "../../../_registry/load";
import { Day } from "../../../_registry/register-parts";
import { inputClass, PageHeader, Section } from "../../../_registry/ui";
import PrintButton from "../../../reports/PrintButton";
import { monthHref } from "../../parts";

export const dynamic = "force-dynamic";

type Year = Awaited<ReturnType<typeof getFundYear>>;

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const cell = "border border-brand-purple/10 px-2 py-1.5 text-start align-top print:border-brand-ink/30";

const Amount = ({ cents, currency }: { cents: Cents; currency: FundCurrencyKey }) => (
  <bdi dir="ltr" className={`whitespace-nowrap ${cents < 0 ? "text-red-700 print:text-black" : ""}`}>
    {formatAmount(cents, currency)}
  </bdi>
);

/**
 * البيان السنوي (increment 12c1; 12-offices.md §7): a fund over a scouting
 * year, 1 September to 31 August (D111). Each month's in and out and the
 * balance after it, per currency; what came in and went out by kind; the
 * audits of the year.
 */
export default async function FundYearPage({
  params,
  searchParams,
}: {
  params: Promise<{ place: string }>;
  searchParams: Promise<{ year?: string | string[] }>;
}) {
  const actor = await requireActor();
  const { place: key } = await params;
  const sp = await searchParams;
  const data = await load(() => getFundYear(actor, { place: key, year: one(sp.year) }));
  const { place, label } = data;
  const base = `/admin/funds/${place.key}`;
  const used = FUND_CURRENCIES.filter((c) => data.opening[c] !== 0 || data.total[c].in !== 0 || data.total[c].out !== 0);
  const currencies = used.length ? used : (["USD"] as FundCurrencyKey[]);

  return (
    <div>
      <div className="print:hidden">
        <PageHeader title={`البيان السنوي، ${label}`} back={{ href: base, label: `صندوق ${place.title}` }} subtitle="من أوّل أيلول إلى آخر آب.">
          <PrintButton />
        </PageHeader>
        {data.years.length > 1 && (
          <Form action="" className="mb-5 flex items-end gap-2">
            <label className="text-sm font-semibold text-brand-ink/80">
              السنة الكشفية
              <select name="year" defaultValue={data.startYear} className={`${inputClass} mt-1`}>
                {data.years.map((y) => (
                  <option key={y} value={y}>
                    {y}–{y + 1}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className={buttonClass("secondary")}>
              عرض
            </button>
          </Form>
        )}
      </div>
      <h1 className="mb-3 hidden font-display text-lg font-bold print:block">
        البيان السنوي لصندوق {place.title}، السنة الكشفية {label}
      </h1>

      {currencies.map((c) => (
        <Section key={c} title={FUND_CURRENCY_LABELS[c]}>
          <CurrencyYear data={data} currency={c} base={base} />
        </Section>
      ))}

      {data.kinds.length > 0 && (
        <Section title="حسب النوع">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[28rem] border-collapse text-sm">
              <thead>
                <tr>
                  <th scope="col" rowSpan={2} className={`${cell} font-semibold`}>
                    النوع
                  </th>
                  {currencies.map((c) => (
                    <th key={c} scope="colgroup" colSpan={2} className={`${cell} font-semibold`}>
                      {FUND_CURRENCY_LABELS[c]}
                    </th>
                  ))}
                </tr>
                <tr>
                  {currencies.flatMap((c) =>
                    ["الداخل", "الخارج"].map((h) => (
                      <th key={`${c}${h}`} scope="col" className={`${cell} font-semibold`}>
                        {h}
                      </th>
                    )),
                  )}
                </tr>
              </thead>
              <tbody>
                {data.kinds.map(({ kind, flows }) => (
                  <tr key={kind}>
                    <th scope="row" className={`${cell} font-semibold`}>
                      {FUND_KIND_LABELS[kind]}
                    </th>
                    {currencies.flatMap((c) => [
                      <td key={`${c}i`} className={cell}>
                        {flows[c].in !== 0 && <Amount cents={flows[c].in} currency={c} />}
                      </td>,
                      <td key={`${c}o`} className={cell}>
                        {flows[c].out !== 0 && <Amount cents={flows[c].out} currency={c} />}
                      </td>,
                    ])}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}

      {data.audits.length > 0 && (
        <Section title="التدقيق في هذه السنة">
          <ul className="space-y-1 text-sm">
            {data.audits.map((a) => (
              <li key={a.id}>
                دُقّق حتى <Day value={a.throughDate} />، والرصيد يومها:{" "}
                {currencies.map((c, i) => (
                  <span key={c}>
                    {i > 0 && "، "}
                    <Amount cents={a.balance[c]} currency={c} /> {c === "USD" ? "$" : "ل.ل."}
                  </span>
                ))}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

function CurrencyYear({ data, currency: c, base }: { data: Year; currency: FundCurrencyKey; base: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[28rem] border-collapse text-sm">
        <thead>
          <tr>
            {["الشهر", "الداخل", "الخارج", "الرصيد في آخره"].map((h) => (
              <th key={h} scope="col" className={`${cell} font-semibold`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row" className={`${cell} font-semibold`}>
              الرصيد في أوّل السنة
            </th>
            <td className={cell} />
            <td className={cell} />
            <td className={cell}>
              <Amount cents={data.opening[c]} currency={c} />
            </td>
          </tr>
          {data.months.map((m) => (
            <tr key={m.key} className={m.later ? "text-brand-ink/40" : undefined}>
              <th scope="row" className={`${cell} font-normal`}>
                {m.later ? (
                  monthLabel(m.year, m.month)
                ) : (
                  <a href={monthHref(base, m.key)} className="text-brand-turquoise-dark hover:underline print:text-black print:no-underline">
                    {monthLabel(m.year, m.month)}
                  </a>
                )}
              </th>
              <td className={cell}>{m.flows[c].in !== 0 && <Amount cents={m.flows[c].in} currency={c} />}</td>
              <td className={cell}>{m.flows[c].out !== 0 && <Amount cents={m.flows[c].out} currency={c} />}</td>
              <td className={cell}>{!m.later && <Amount cents={m.balance[c]} currency={c} />}</td>
            </tr>
          ))}
          <tr className="font-semibold">
            <th scope="row" className={cell}>
              مجموع السنة والرصيد
            </th>
            <td className={cell}>
              <Amount cents={data.total[c].in} currency={c} />
            </td>
            <td className={cell}>
              <Amount cents={data.total[c].out} currency={c} />
            </td>
            <td className={cell}>
              <Amount cents={data.closing[c]} currency={c} />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
