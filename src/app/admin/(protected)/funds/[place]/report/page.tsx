import Form from "next/form";
import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getSiteSettings } from "@/lib/data";
import { getFundBook } from "@/modules/registry";
import { amountInWords, formatAmount, FUND_CURRENCIES, FUND_CURRENCY_LABELS, FUND_KIND_LABELS, monthLabel, type Cents, type FundCurrencyKey } from "@/modules/registry/fund-rules";
import { buttonClass } from "../../../_registry/buttons";
import { load } from "../../../_registry/load";
import { Text } from "../../../_registry/ltr-text";
import { Day } from "../../../_registry/register-parts";
import { inputClass, PageHeader } from "../../../_registry/ui";
import PrintButton from "../../../reports/PrintButton";
import { monthHref, nextMonths } from "../../parts";

export const dynamic = "force-dynamic";

type Book = Awaited<ReturnType<typeof getFundBook>>;

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/**
 * تقرير حركة الصندوق (increment 12c1; 12-offices.md §7): a fund's month, as a
 * letter: the previous balance, what came in, what went out and the new
 * balance, per currency, in figures and in words, with the month's entries
 * and room for the treasurer's and the leader's signatures on paper. Read by
 * whoever reads the fund; the council members don't (question 17).
 */
export default async function FundReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ place: string }>;
  searchParams: Promise<{ month?: string | string[] }>;
}) {
  const actor = await requireActor();
  const { place: key } = await params;
  const sp = await searchParams;
  const [book, site] = await Promise.all([load(() => getFundBook(actor, { place: key, month: one(sp.month) })), getSiteSettings()]);
  const { place, month } = book;
  const base = `/admin/funds/${place.key}`;
  const { previous, next } = nextMonths(month.key);
  const currencies = FUND_CURRENCIES.filter((c) => book.opening[c] !== 0 || book.lines.some((l) => l.currency === c));
  const lines = book.lines.filter((l) => !l.cancelled);
  const title = monthLabel(month.year, month.month);

  return (
    <div className="max-w-4xl">
      <div className="print:hidden">
        <PageHeader title="تقرير الشهر" back={{ href: monthHref(base, month.key), label: `صندوق ${place.title}` }}>
          <PrintButton />
        </PageHeader>
        <nav aria-label="الأشهر" className="mb-5 flex flex-wrap items-end gap-2">
          {month.key > month.earliest && (
            <Link href={`${base}/report?month=${previous}`} className={buttonClass("secondary")}>
              الشهر السابق
            </Link>
          )}
          {month.key < month.latest && (
            <Link href={`${base}/report?month=${next}`} className={buttonClass("secondary")}>
              الشهر التالي
            </Link>
          )}
          <Form action="" className="flex items-end gap-2">
            <label className="text-sm font-semibold text-brand-ink/80">
              شهر آخر
              <input type="month" name="month" defaultValue={month.key} min={month.earliest} max={month.latest} className={`${inputClass} mt-1`} dir="ltr" />
            </label>
            <button type="submit" className={buttonClass("secondary")}>
              عرض
            </button>
          </Form>
        </nav>
      </div>

      <article className="rounded-2xl border border-brand-purple/10 bg-white p-6 text-sm leading-7 text-brand-ink shadow-sm print:border-0 print:p-0 print:text-black print:shadow-none">
        <header className="mb-6 text-center">
          <p className="mb-2">بسم الله الرحمن الرحيم</p>
          {site.parent && <p className="font-semibold">{site.parent}</p>}
          <p className="font-semibold">{site.name}</p>
          <h1 className="mt-4 font-display text-xl font-bold">تقرير حركة الصندوق</h1>
          <p className="font-semibold">
            صندوق {place.title}، شهر {title}
          </p>
        </header>

        {currencies.length === 0 ? (
          <p>لا رصيد لهذا الصندوق، ولا قيود في {title}.</p>
        ) : (
          currencies.map((c) => <CurrencyPart key={c} book={book} currency={c} />)
        )}

        {lines.length > 0 && (
          <section className="mt-6 break-inside-avoid-page">
            <h2 className="mb-2 font-display text-base font-bold">قيود الشهر</h2>
            <table className="w-full border-collapse text-right text-xs">
              <thead>
                <tr>
                  {["متسلسل", "التاريخ", "البيان", "النوع", "داخل", "خارج"].map((h) => (
                    <th key={h} scope="col" className="border border-brand-ink/30 px-2 py-1.5 font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => {
                  const cell = "border border-brand-ink/30 px-2 py-1.5 align-top";
                  const amount = <bdi dir="ltr">{`${formatAmount(l.amount, l.currency)} ${l.currency === "USD" ? "$" : "ل.ل."}`}</bdi>;
                  return (
                    <tr key={l.id} className="break-inside-avoid">
                      <td className={cell}>{l.serial}</td>
                      <td className={cell}>
                        <Day value={l.date} />
                      </td>
                      <td className={cell}>
                        <Text value={l.description} />
                      </td>
                      <td className={cell}>{FUND_KIND_LABELS[l.kind]}</td>
                      <td className={cell}>{l.direction === "IN" && amount}</td>
                      <td className={cell}>{l.direction === "OUT" && amount}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        )}
        {book.more && <p className="mt-2 text-xs">لم تُذكر كلّ قيود الشهر هنا لكثرتها؛ المجاميع أعلاه تشملها كلّها.</p>}
        {book.auditedThrough && (
          <p className="mt-4 text-xs">
            دقّق أمين صندوق الفوج هذا الصندوق حتى <Day value={book.auditedThrough} />.
          </p>
        )}

        <footer className="mt-12 grid break-inside-avoid grid-cols-2 gap-8">
          <Signature title="أمين الصندوق" />
          <Signature title="القائد" />
        </footer>
      </article>
    </div>
  );
}

function Words({ cents, currency }: { cents: Cents; currency: FundCurrencyKey }) {
  return (
    <span className="block text-xs text-brand-ink/70 print:text-black">
      {cents < 0 && "عجز: "}
      {amountInWords(cents, currency)}
    </span>
  );
}

/** One currency's month: the book's «الرصيد السابق + (الداخل − الخارج)». */
function CurrencyPart({ book, currency: c }: { book: Book; currency: FundCurrencyKey }) {
  const rows: { label: string; cents: Cents; strong?: boolean }[] = [
    { label: "الرصيد السابق", cents: book.opening[c] },
    { label: "مجموع الداخل", cents: book.moved[c].in },
    { label: "مجموع الخارج", cents: book.moved[c].out },
    { label: "الرصيد الجديد", cents: book.closing[c], strong: true },
  ];
  return (
    <section className="mb-5 break-inside-avoid">
      <h2 className="mb-2 font-display text-base font-bold">{FUND_CURRENCY_LABELS[c]}</h2>
      <table className="w-full border-collapse text-right">
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className={r.strong ? "font-semibold" : undefined}>
              <th scope="row" className="w-40 border border-brand-ink/30 px-3 py-1.5 align-top font-semibold">
                {r.label}
              </th>
              <td className="border border-brand-ink/30 px-3 py-1.5">
                <bdi dir="ltr" className="whitespace-nowrap">
                  {formatAmount(r.cents, c)} {c === "USD" ? "$" : "ل.ل."}
                </bdi>
                <Words cents={r.cents} currency={c} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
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
