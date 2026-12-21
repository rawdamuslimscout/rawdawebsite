import Form from "next/form";
import Link from "next/link";
import { Lock, Paperclip } from "lucide-react";
import { requireActor } from "@/lib/session";
import { getFundBook } from "@/modules/registry";
import { formatDateTime } from "@/modules/registry/labels";
import { FUND_CURRENCIES, FUND_CURRENCY_LABELS, FUND_KIND_LABELS, formatAmount, monthLabel, type FundCurrencyKey } from "@/modules/registry/fund-rules";
import { buttonClass } from "../../_registry/buttons";
import { ActionForm, Disclosure } from "../../_registry/forms";
import { load } from "../../_registry/load";
import { Text } from "../../_registry/ltr-text";
import { Day, filesLabel } from "../../_registry/register-parts";
import { Badge, Empty, Field, inputClass, PageHeader, Section } from "../../_registry/ui";
import PrintButton from "../../reports/PrintButton";
import { auditFundAction } from "../actions";
import { cancelTransferAction, receiveTransferAction } from "../dues-actions";
import { Balances, Money, monthHref, nextMonths } from "../parts";

export const dynamic = "force-dynamic";

type Book = Awaited<ReturnType<typeof getFundBook>>;
type Line = Book["lines"][number];

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * One fund's cash book, سجلّ الصندوق (increment 12c1), a month at a time:
 * the balance before it, each entry with the balance after it in its
 * currency, and what came in and went out. Printed as the book's table. The
 * troop's treasurer audits a unit's or a group's fund here. The entries'
 * pages are opened by a full page load: only they may send files to storage
 * (middleware).
 */
export default async function FundPage({
  params,
  searchParams,
}: {
  params: Promise<{ place: string }>;
  searchParams: Promise<{ month?: string | string[] }>;
}) {
  const actor = await requireActor();
  const { place: key } = await params;
  const sp = await searchParams;
  const book = await load(() => getFundBook(actor, { place: key, month: one(sp.month) }));
  const { place, keeps, month, lines } = book;
  const base = `/admin/funds/${place.key}`;
  const { previous, next } = nextMonths(month.key);
  const used = usedCurrencies(book);

  return (
    <div>
      <div className="print:hidden">
        <PageHeader
          title={`صندوق ${place.title}`}
          back={book.alone ? undefined : { href: "/admin/funds", label: "الصناديق" }}
          subtitle={!place.open ? "لا تُسجَّل قيود جديدة في هذا الصندوق." : keeps ? undefined : "اطّلاع فقط: يسجّل القيود أمين صندوق هذا المستوى."}
        >
          {keeps && place.open && (
            <a href={`${base}/new`} className={buttonClass("primary")}>
              تسجيل قيد
            </a>
          )}
          <Link href={`${base}/dues`} className={buttonClass("secondary")}>
            الاشتراكات
          </Link>
          {keeps && place.open && (
            <Link href={`${base}/transfer`} className={buttonClass("secondary")}>
              تسليم
            </Link>
          )}
          <Link href={`${base}/report?month=${month.key}`} className={buttonClass("secondary")}>
            تقرير الشهر
          </Link>
          <Link href={`${base}/year`} className={buttonClass("secondary")}>
            البيان السنوي
          </Link>
        </PageHeader>

        {book.transfers.length > 0 && <Waiting book={book} />}

        <nav aria-label="الأشهر" className="mb-5 flex flex-wrap items-center gap-2">
          {month.key > month.earliest && (
            <Link href={monthHref(base, previous)} className={buttonClass("secondary")}>
              الشهر السابق
            </Link>
          )}
          <span className="px-2 font-display text-lg font-bold text-brand-ink">{monthLabel(month.year, month.month)}</span>
          {month.key < month.latest && (
            <Link href={monthHref(base, next)} className={buttonClass("secondary")}>
              الشهر التالي
            </Link>
          )}
          <Form action="" className="ms-auto flex items-end gap-2">
            <label className="text-sm font-semibold text-brand-ink/80">
              شهر آخر
              <input type="month" name="month" defaultValue={month.key} min={month.earliest} max={month.latest} className={`${inputClass} mt-1`} dir="ltr" />
            </label>
            <button type="submit" className={buttonClass("secondary")}>
              عرض
            </button>
            {lines.length > 0 && <PrintButton />}
          </Form>
        </nav>

        <Section title={`حركة ${monthLabel(month.year, month.month)}`}>
          <Summary book={book} currencies={used} />
          {book.auditedThrough && (
            <p className="mt-4 flex items-center gap-1.5 text-xs text-brand-ink/65">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                دقّق أمين صندوق الفوج هذا الصندوق حتى <Day value={book.auditedThrough} />: لا يتغيّر ما قبله، والتصحيح قيد جديد.
              </span>
            </p>
          )}
        </Section>

        {lines.length === 0 ? (
          <Empty>لا قيود في {monthLabel(month.year, month.month)}.</Empty>
        ) : (
          <ul className="divide-y divide-brand-purple/5 rounded-2xl border border-brand-purple/10 bg-white shadow-sm">
            {lines.map((l) => (
              <EntryRow key={l.id} line={l} href={`${base}/${l.id}`} />
            ))}
          </ul>
        )}
        {book.more && <p className="mt-3 text-sm text-brand-ink/65">تظهر أوّل {lines.length} قيود من هذا الشهر فقط.</p>}

        {place.level !== "TROOP" && (book.mayAudit || book.auditList.length > 0) && <Audits book={book} />}
      </div>
      {lines.length > 0 && <PrintedBook book={book} currencies={used} />}
    </div>
  );
}

/** The currencies the month shows: those with a balance or an entry, the dollars at least. */
function usedCurrencies(book: Book): FundCurrencyKey[] {
  const used = FUND_CURRENCIES.filter((c) => book.opening[c] !== 0 || book.lines.some((l) => l.currency === c));
  return used.length ? used : ["USD"];
}

function Summary({ book, currencies }: { book: Book; currencies: FundCurrencyKey[] }) {
  const cell = "px-3 py-2 text-start";
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[28rem] text-sm">
        <thead className="text-xs text-brand-ink/60">
          <tr>
            <th scope="col" className={cell}>
              العملة
            </th>
            <th scope="col" className={cell}>
              الرصيد السابق
            </th>
            <th scope="col" className={cell}>
              الداخل
            </th>
            <th scope="col" className={cell}>
              الخارج
            </th>
            <th scope="col" className={cell}>
              الرصيد
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-brand-purple/5">
          {currencies.map((c) => (
            <tr key={c}>
              <th scope="row" className={`${cell} font-semibold text-brand-ink`}>
                {FUND_CURRENCY_LABELS[c]}
              </th>
              <td className={cell}>
                <Money cents={book.opening[c]} currency={c} />
              </td>
              <td className={cell}>
                <Money cents={book.moved[c].in} currency={c} />
              </td>
              <td className={cell}>
                <Money cents={book.moved[c].out} currency={c} />
              </td>
              <td className={`${cell} font-semibold`}>
                <Money cents={book.closing[c]} currency={c} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function EntryRow({ line: l, href }: { line: Line; href: string }) {
  const incoming = l.direction === "IN";
  return (
    <li>
      <a href={href} className="block p-4 hover:bg-brand-purple-tint/40">
        <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <span className={`min-w-0 font-semibold text-brand-ink ${l.cancelled ? "line-through" : ""}`}>
            <span className="me-1 text-brand-purple">{l.serial}</span> <Text value={l.description} />
          </span>
          <span className={`font-semibold ${l.cancelled ? "text-brand-ink/45 line-through" : incoming ? "text-green-700" : "text-red-700"}`}>
            {incoming ? "+" : "−"}
            <bdi dir="ltr">{formatAmount(l.amount, l.currency)}</bdi> {l.currency === "USD" ? "$" : "ل.ل."}
          </span>
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-brand-ink/65">
          <Day value={l.date} />
          <span>{FUND_KIND_LABELS[l.kind]}</span>
          {l.activity && <span className="text-xs">النشاط: {l.activity.title}</span>}
          {l.files > 0 && (
            <span className="inline-flex items-center gap-1 text-xs">
              <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
              {filesLabel(l.files)}
            </span>
          )}
          {l.cancelled ? (
            <Badge tone="red">ملغى</Badge>
          ) : (
            <span className="text-xs">
              الرصيد بعده: <Money cents={l.balance} currency={l.currency} />
            </span>
          )}
          {l.audited && (
            <span className="inline-flex items-center gap-1 text-xs">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              مدقّق
            </span>
          )}
        </span>
      </a>
    </li>
  );
}

/** Handovers not yet received: those this fund gave, and those it is to receive (increment 12c2). */
function Waiting({ book }: { book: Book }) {
  const { place, transfers, today } = book;
  return (
    <Section title="تسليمات بانتظار الاستلام" description="يدخل التسليم سجلّ الصندوق المستلِم يوم يستلمه أمينه، بعد عدّ المبلغ.">
      <ul className="divide-y divide-brand-purple/5 text-sm">
        {transfers.map((t) => (
          <li key={t.id} className="py-3">
            <span className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-semibold text-brand-ink">
                {t.outgoing ? `إلى صندوق ${t.other}` : `من صندوق ${t.other}`}: <Money cents={t.amount} currency={t.currency} />
              </span>
              <Badge tone="amber">{t.outgoing ? "لم يُستلم بعد" : "للاستلام"}</Badge>
            </span>
            <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-brand-ink/65">
              <span>
                سُلّم في <Day value={t.date} />
              </span>
              {t.plan && <span>عن اشتراك «{t.plan}»</span>}
              {t.outgoing && (
                <a href={`/admin/funds/${place.key}/${t.entryId}`} className="hover:underline">
                  القيد {t.serial}
                </a>
              )}
            </span>
            {t.note && (
              <span className="mt-1 block text-brand-ink/75">
                <Text value={t.note} />
              </span>
            )}
            {(t.can.receive || t.can.cancel) && place.open && (
              <div className="mt-2 flex flex-wrap gap-2">
                {t.can.receive && (
                  <Disclosure label="استلام">
                    <ActionForm
                      action={receiveTransferAction.bind(null, place.key, t.id)}
                      submitLabel="تسجيل الاستلام"
                      success="سُجّل الاستلام وقيده."
                      confirm="بعد عدّ المبلغ: يدخل سجلّ هذا الصندوق بتاريخ الاستلام، ولا يُلغى بعده. هل تتابع؟"
                    >
                      <Field label="تاريخ الاستلام">
                        <input type="date" name="date" required defaultValue={day(today)} min={day(t.date)} max={day(today)} dir="ltr" className={inputClass} />
                      </Field>
                    </ActionForm>
                  </Disclosure>
                )}
                {t.can.cancel && (
                  <Disclosure label="إلغاء التسليم" variant="danger">
                    <ActionForm
                      action={cancelTransferAction.bind(null, place.key, t.id)}
                      submitLabel="إلغاء التسليم"
                      variant="danger"
                      success="أُلغي التسليم وقيده."
                      confirm="يُلغى التسليم ويُلغى قيده في هذا السجلّ. هل تتابع؟"
                    >
                      <Field label="السبب">
                        <input name="reason" required maxLength={500} className={inputClass} />
                      </Field>
                    </ActionForm>
                  </Disclosure>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Audits({ book }: { book: Book }) {
  const { place, auditList, auditedThrough, today } = book;
  const min = auditedThrough ? day(new Date(auditedThrough.getTime() + 86_400_000)) : undefined;
  const canAudit = book.mayAudit && (!auditedThrough || auditedThrough < today);
  return (
    <Section
      title="التدقيق"
      description="يدقّق أمين صندوق الفوج صناديق الوحدات والمجموعات كلّ ثلاثة أشهر. ما دقّقه لا يتغيّر بعده، ولا فواتيره، ويُصحَّح بقيد جديد."
    >
      {auditList.length === 0 ? (
        <Empty>لم يُدقَّق هذا الصندوق بعد.</Empty>
      ) : (
        <ul className="space-y-3">
          {auditList.map((a) => (
            <li key={a.id} className="rounded-xl border border-brand-purple/10 p-3 text-sm leading-6">
              <span className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-semibold text-brand-ink">
                  دُقّق حتى <Day value={a.throughDate} />
                </span>
                <span className="text-xs text-brand-ink/55">
                  {a.by && `دقّقه حساب «${a.by}» في `}
                  {formatDateTime(a.at)}
                </span>
              </span>
              <span className="mt-1 flex flex-wrap gap-x-4 text-brand-ink/75">
                <span>
                  الرصيد يومها: <Balances balance={a.balance} always />
                </span>
                <span>عدد القيود: {a.entries}</span>
              </span>
              {a.note && (
                <span className="mt-1 block text-brand-ink/75">
                  <Text value={a.note} />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {canAudit && (
        <div className="mt-4">
          <Disclosure label="تسجيل تدقيق" variant="primary">
            <ActionForm
              action={auditFundAction.bind(null, place.key)}
              submitLabel="تسجيل التدقيق"
              success="سُجّل التدقيق."
              confirm="بعد التدقيق لا يتغيّر شيء من قيود هذا الصندوق حتى التاريخ المختار ولا من فواتيرها. هل راجعتها؟"
            >
              <Field label="دُقّق حتى" hint="يشمل التدقيق كلّ قيد بهذا التاريخ أو قبله. يُحسب الرصيد يومها عند الحفظ.">
                <input type="date" name="throughDate" required defaultValue={day(today)} min={min} max={day(today)} className={inputClass} />
              </Field>
              <Field label="ملاحظة (اختيارية)">
                <textarea name="note" rows={2} maxLength={1000} className={inputClass} />
              </Field>
            </ActionForm>
          </Disclosure>
        </div>
      )}
    </Section>
  );
}

/** On paper: the book's columns, a pair per currency, from the month's first entry to its last. */
function PrintedBook({ book, currencies }: { book: Book; currencies: FundCurrencyKey[] }) {
  const { place, month, lines, opening } = book;
  const cell = "border border-brand-ink/30 px-2 py-1.5 align-top";
  const sign = (c: FundCurrencyKey) => (c === "USD" ? "$" : "ل.ل.");
  return (
    <div className="hidden print:block">
      <h1 className="mb-3 font-display text-lg font-bold">
        سجلّ صندوق {place.title}، {monthLabel(month.year, month.month)}
      </h1>
      <table className="w-full border-collapse text-right text-xs">
        <thead>
          <tr>
            {["متسلسل", "التاريخ", "البيان"].map((h) => (
              <th key={h} scope="col" rowSpan={2} className={`${cell} font-semibold`}>
                {h}
              </th>
            ))}
            {currencies.map((c) => (
              <th key={c} scope="colgroup" colSpan={3} className={`${cell} font-semibold`}>
                {FUND_CURRENCY_LABELS[c]}
              </th>
            ))}
          </tr>
          <tr>
            {currencies.flatMap((c) =>
              ["الداخل", "الخارج", "الرصيد"].map((h) => (
                <th key={`${c}${h}`} scope="col" className={`${cell} font-semibold`}>
                  {h} ({sign(c)})
                </th>
              )),
            )}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className={cell} colSpan={3}>
              الرصيد السابق
            </td>
            {currencies.flatMap((c) => [
              <td key={`${c}i`} className={cell} />,
              <td key={`${c}o`} className={cell} />,
              <td key={`${c}b`} className={cell}>
                <bdi dir="ltr">{formatAmount(opening[c], c)}</bdi>
              </td>,
            ])}
          </tr>
          {lines.map((l) => {
            const struck = `${cell} ${l.cancelled ? "line-through" : ""}`;
            return (
              <tr key={l.id} className="break-inside-avoid">
                <td className={struck}>{l.serial}</td>
                <td className={struck}>
                  <Day value={l.date} />
                </td>
                <td className={struck}>
                  <Text value={l.description} />
                  {l.cancelled && " (ملغى)"}
                </td>
                {currencies.flatMap((c) => {
                  const here = l.currency === c;
                  return [
                    <td key={`${c}i`} className={struck}>
                      {here && l.direction === "IN" && <bdi dir="ltr">{formatAmount(l.amount, c)}</bdi>}
                    </td>,
                    <td key={`${c}o`} className={struck}>
                      {here && l.direction === "OUT" && <bdi dir="ltr">{formatAmount(l.amount, c)}</bdi>}
                    </td>,
                    <td key={`${c}b`} className={cell}>
                      {here && !l.cancelled && <bdi dir="ltr">{formatAmount(l.balance, c)}</bdi>}
                    </td>,
                  ];
                })}
              </tr>
            );
          })}
          <tr className="font-semibold">
            <td className={cell} colSpan={3}>
              المجموع والرصيد
            </td>
            {currencies.flatMap((c) => [
              <td key={`${c}i`} className={cell}>
                <bdi dir="ltr">{formatAmount(book.moved[c].in, c)}</bdi>
              </td>,
              <td key={`${c}o`} className={cell}>
                <bdi dir="ltr">{formatAmount(book.moved[c].out, c)}</bdi>
              </td>,
              <td key={`${c}b`} className={cell}>
                <bdi dir="ltr">{formatAmount(book.closing[c], c)}</bdi>
              </td>,
            ])}
          </tr>
        </tbody>
      </table>
    </div>
  );
}
