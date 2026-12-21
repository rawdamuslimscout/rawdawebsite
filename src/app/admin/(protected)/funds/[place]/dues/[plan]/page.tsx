import Form from "next/form";
import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getDuesPlan } from "@/modules/registry";
import { basisLabel, collectorLabel, DUES_EVERY, DUES_FREQUENCY_LABELS, exemptionLabel, optionLines, periodLabel, periodShort } from "@/modules/registry/dues-rules";
import { FUND_CURRENCIES, formatAmount, type Cents, type FundCurrencyKey } from "@/modules/registry/fund-rules";
import { buttonClass } from "../../../../_registry/buttons";
import { ActionForm, Disclosure } from "../../../../_registry/forms";
import { load } from "../../../../_registry/load";
import { Text } from "../../../../_registry/ltr-text";
import { Day } from "../../../../_registry/register-parts";
import { Badge, Empty, Facts, Field, inputClass, PageHeader, Section } from "../../../../_registry/ui";
import PrintButton from "../../../../reports/PrintButton";
import { addDuesRateAction, collectDuesAction, removeDuesRateAction, stopDuesPlanAction, updateDuesPlanAction } from "../../../dues-actions";
import { CollectTotal, RateFields } from "../../../dues-fields";
import { Money } from "../../../parts";
import { PlacesField } from "../places-field";

export const dynamic = "force-dynamic";

type View = Awaited<ReturnType<typeof getDuesPlan>>;
type Grid = NonNullable<View["grid"]>;
type Cell = Grid["members"][number]["cells"][number];

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/** The current rate's options, to start the new one from. */
function optionValues(r: View["plan"]["rates"][number]) {
  const typed = (cents: Cents | null) => (cents === null ? "" : formatAmount(cents, r.currency));
  return {
    siblingAmount: typed(r.siblingAmount),
    councilAmount: typed(r.councilAmount),
    councilSiblingAmount: typed(r.councilSiblingAmount),
    siblingsFreeFrom: r.siblingsFreeFrom,
    councilSiblingsFreeFrom: r.councilSiblingsFreeFrom,
  };
}
const day = (d: Date) => d.toISOString().slice(0, 10);

/** Each currency with something in it, «15.00 $ و150,000 ل.ل.», or «لا شيء». */
function Amounts({ value }: { value: Record<FundCurrencyKey, Cents> }) {
  const shown = FUND_CURRENCIES.filter((c) => value[c] !== 0);
  if (!shown.length) return <span className="text-brand-ink/55">لا شيء</span>;
  return (
    <span>
      {shown.map((c, i) => (
        <span key={c}>
          {i > 0 && " و"}
          <Money cents={value[c]} currency={c} />
        </span>
      ))}
    </span>
  );
}

/**
 * A dues plan at a fund (increment 12c2). Where it is collected: the grid of
 * a scouting year, members by periods, where the collector ticks who paid
 * and records it in one go; what is still to hand over. At the plan's own
 * fund: its rates, whom it concerns, its exemptions, and what each collector
 * collected and handed over. Its keeper changes it here.
 */
export default async function DuesPlanPage({
  params,
  searchParams,
}: {
  params: Promise<{ place: string; plan: string }>;
  searchParams: Promise<{ year?: string | string[] }>;
}) {
  const actor = await requireActor();
  const { place: key, plan: planId } = await params;
  const sp = await searchParams;
  const view = await load(() => getDuesPlan(actor, { place: key, planId, year: one(sp.year) }));
  const { place, plan, year, can } = view;
  const base = `/admin/funds/${place.key}/dues`;
  const here = `${base}/${plan.id}`;
  const current = plan.rates.filter((r) => r.startDate <= view.today).at(-1) ?? plan.rates[0];

  return (
    <div>
      <div className="print:hidden">
        <PageHeader
          title={plan.name}
          back={{ href: base, label: `اشتراكات ${place.title}` }}
          subtitle={
            <>
              <Money cents={current.amount} currency={current.currency} /> {DUES_EVERY[current.frequency]}، لصندوق {plan.fund.title}. يجمعه {collectorLabel(plan.collector, plan.level)}.
              {!view.own && ` هذه صفحة الجمع في ${place.title}.`}
            </>
          }
        >
          {can.handOver && (
            <Link href={`/admin/funds/${place.key}/transfer?to=${plan.fund.key}&plan=${plan.id}`} className={buttonClass("secondary")}>
              تسليم إلى صندوق {plan.fund.title}
            </Link>
          )}
        </PageHeader>
        {plan.endDate && (
          <p className="mb-4 rounded-xl bg-brand-cream px-4 py-3 text-sm text-brand-ink/75">
            أُوقف هذا الاشتراك من <Day value={plan.endDate} />: لا فترة بعده.
          </p>
        )}
      </div>

      {view.handOver && <HandOver view={view} />}

      {view.collectsHere && (
        <Section
          title={`الجدول، السنة الكشفية ${year.label}`}
          description={can.collect ? "علِّم من دفع، ثمّ سجّل: تدخل الدفعات قيدًا واحدًا في سجلّ هذا الصندوق، بتاريخ الجباية. لإلغاء دفعة خاطئة، افتح صفحة العضو." : undefined}
          actions={
            <Form action="" className="flex flex-wrap items-end gap-2 print:hidden">
              <div className="w-36 shrink-0">
                <select name="year" defaultValue={year.startYear} aria-label="السنة الكشفية" className={inputClass}>
                  {year.years.map((y) => (
                    <option key={y} value={y}>
                      {y}–{y + 1}
                    </option>
                  ))}
                </select>
              </div>
              <button type="submit" className={buttonClass("secondary")}>
                عرض
              </button>
              {view.grid && view.grid.members.length > 0 && <PrintButton />}
            </Form>
          }
        >
          {!view.grid || view.periods.length === 0 ? (
            <Empty>لا فترات لهذا الاشتراك في هذه السنة.</Empty>
          ) : view.grid.members.length === 0 ? (
            <Empty>لا أعضاء يجمع منهم هذا الصندوق هذا الاشتراك في هذه السنة.</Empty>
          ) : can.collect ? (
            <ActionForm action={collectDuesAction.bind(null, place.key, plan.id)} submitLabel="تسجيل الدفعات" success="سُجّلت الدفعات في سجلّ الصندوق." className="grid grid-cols-1 gap-4">
              <GridTable view={view} grid={view.grid} collect />
              <div className="flex flex-wrap items-end gap-4 print:hidden">
                <Field label="تاريخ الجباية" hint={view.auditedThrough ? `بعد ${day(view.auditedThrough)}، آخر تدقيق.` : undefined}>
                  <input
                    type="date"
                    name="date"
                    required
                    defaultValue={day(view.today)}
                    max={day(view.today)}
                    min={view.auditedThrough ? day(new Date(view.auditedThrough.getTime() + 86_400_000)) : undefined}
                    className={inputClass}
                  />
                </Field>
                <CollectTotal formId="dues-grid" />
              </div>
            </ActionForm>
          ) : (
            <GridTable view={view} grid={view.grid} collect={false} />
          )}
          <Legend />
        </Section>
      )}

      {view.collectors && <Collectors view={view} />}

      <div className="print:hidden">
        {(view.exemptions.length > 0 || view.own) && <Exemptions view={view} />}
        <Details view={view} />
      </div>
    </div>
  );
}

const CELL = "border-b border-brand-purple/5 px-1.5 py-1.5 text-center align-middle";

function GridTable({ view, grid, collect }: { view: View; grid: Grid; collect: boolean }) {
  const { periods, place, plan } = view;
  return (
    <div id={collect ? "dues-grid" : undefined} className="relative overflow-x-auto rounded-xl border border-brand-purple/10" data-grid>
      <table className="w-full min-w-max border-collapse text-sm">
        <thead className="bg-brand-cream/70 text-xs text-brand-ink/70">
          <tr>
            <th scope="col" className="sticky start-0 z-10 bg-brand-cream px-3 py-2 text-start">
              العضو
            </th>
            {periods.map((p) => (
              <th key={p.start.toISOString()} scope="col" title={periodLabel(p)} className={`px-1.5 py-2 font-semibold ${p.current ? "text-brand-purple" : ""}`}>
                {periodShort(p)}
              </th>
            ))}
            <th scope="col" className="px-2 py-2">
              المتأخّر
            </th>
          </tr>
        </thead>
        <tbody>
          {grid.members.map((m) => (
            <tr key={m.id}>
              <th scope="row" className="sticky start-0 z-10 max-w-[12rem] border-b border-brand-purple/5 bg-white px-3 py-1.5 text-start font-semibold">
                <Link href={`/admin/funds/${place.key}/dues/${plan.id}/${m.id}`} className="block truncate text-brand-ink hover:text-brand-purple hover:underline">
                  {m.fullName}
                </Link>
                {m.standing && <span className="block truncate text-[11px] font-normal text-brand-ink/55">{basisLabel(m.standing, m.standing.siblings > 1)}</span>}
              </th>
              {m.cells.map((c, i) => (
                <td key={i} className={`${CELL} ${c.state === "none" ? "bg-gray-50" : ""}`}>
                  <CellMark cell={c} collect={collect} memberId={m.id} period={periods[i]} name={m.fullName} />
                </td>
              ))}
              <td className={`${CELL} whitespace-nowrap text-xs font-semibold ${m.owed > 0 ? "text-red-700" : "text-brand-ink/40"}`}>
                {m.owed > 0 && m.currency ? <Money cents={m.owed} currency={m.currency} /> : "—"}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="text-xs text-brand-ink/70">
          <tr>
            <th scope="row" className="sticky start-0 z-10 bg-brand-cream px-3 py-2 text-start">
              دفع / عليه
            </th>
            {grid.totals.map((t, i) => (
              <td key={i} className="bg-brand-cream/70 px-1.5 py-2 text-center" title={`جُمع ${formatAmount(t.collected, t.currency)}`}>
                <bdi dir="ltr">
                  {t.paid}/{t.due}
                </bdi>
              </td>
            ))}
            <td className="bg-brand-cream/70" />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function CellMark({ cell, collect, memberId, period, name }: { cell: Cell; collect: boolean; memberId: string; period: View["periods"][number]; name: string }) {
  const label = periodLabel(period);
  if (cell.state === "paid")
    return (
      <span className="font-bold text-emerald-700" title={`دُفع ${formatAmount(cell.amount, cell.currency)}${cell.entry ? `، القيد ${cell.entry.serial}` : ""}`}>
        ✓<span className="sr-only">دفع {label}</span>
      </span>
    );
  if (cell.state === "elsewhere")
    return (
      <span className="text-brand-ink/45" title="دُفع في صندوق آخر">
        ✓<span className="sr-only">دفع {label} في صندوق آخر</span>
      </span>
    );
  if (cell.state === "exempt")
    return (
      <span className="text-xs text-brand-ink/50" title={cell.sibling ? "معفى بحسب ترتيبه بين إخوته" : "معفى"}>
        معفى
      </span>
    );
  if (cell.state === "none") return <span className="sr-only">لا يُجمع هنا</span>;
  if (collect)
    return (
      <label className="inline-flex cursor-pointer flex-col items-center gap-0.5 p-1" title={formatAmount(cell.amount, cell.currency)}>
        <input
          type="checkbox"
          name="pay"
          value={`${memberId}|${day(period.start)}`}
          data-cents={cell.amount}
          data-currency={cell.currency}
          aria-label={`${name}: ${label}`}
          className="h-5 w-5"
        />
        {cell.percent !== null && <span className="text-[10px] text-brand-ink/55">−{cell.percent}٪</span>}
      </label>
    );
  return period.later ? <span className="text-brand-ink/25">·</span> : <span className="text-red-700/70" title="لم يدفع">—</span>;
}

function Legend() {
  return (
    <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-brand-ink/60 print:hidden">
      <span>
        <span className="font-bold text-emerald-700">✓</span> دفع هنا
      </span>
      <span>
        <span className="text-brand-ink/45">✓</span> دفع في صندوق آخر
      </span>
      <span>— لم يدفع</span>
      <span>معفى: إعفاء كامل، أو بحسب ترتيبه بين إخوته؛ وتحت المربّع نسبة التخفيض</span>
      <span>تحت الاسم، مع حسم الإخوة والمجالس: صفته وترتيبه بين إخوته في الفترة الحالية</span>
      <span>
        <span className="inline-block h-3 w-3 bg-gray-50 align-middle ring-1 ring-brand-purple/10" /> لا يُجمع منه هنا في هذه الفترة
      </span>
      <span>«المتأخّر»: ما عليه من الفترات التي بدأت</span>
    </p>
  );
}

function HandOver({ view }: { view: View }) {
  const h = view.handOver!;
  return (
    <Section title={`للتسليم إلى صندوق ${view.plan.fund.title}`} description="ما جُمع هنا لهذا الاشتراك منذ بدايته، وما سُلّم منه.">
      <Facts
        items={[
          { label: "جُمع", value: <Amounts value={h.collected} /> },
          { label: "استلمه صندوق " + view.plan.fund.title, value: <Amounts value={h.received} /> },
          { label: "سُلّم ولم يُستلم بعد", value: <Amounts value={h.waiting} /> },
          { label: "بقي للتسليم", value: <Amounts value={h.remaining} /> },
        ]}
      />
    </Section>
  );
}

function Collectors({ view }: { view: View }) {
  const rows = view.collectors!;
  const cell = "px-3 py-2 text-start align-top";
  return (
    <Section title="الجمع والتسليم" description="ما جمعه كلّ صندوق لهذا الاشتراك منذ بدايته، وما سلّمه إلى هذا الصندوق.">
      {rows.length === 0 ? (
        <Empty>لا يجمعه أحد بعد: اختر من يشمل الاشتراك.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-sm">
            <thead className="text-xs text-brand-ink/60">
              <tr>
                {["الصندوق", "جُمع", "استُلم", "بانتظار الاستلام", "بقي معه"].map((h) => (
                  <th key={h} scope="col" className={cell}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-purple/5">
              {rows.map((r) => (
                <tr key={r.key}>
                  <th scope="row" className={`${cell} font-semibold`}>
                    <Link href={`/admin/funds/${r.key}/dues/${view.plan.id}`} className="text-brand-ink hover:text-brand-purple hover:underline">
                      {r.title}
                    </Link>
                  </th>
                  <td className={cell}>
                    <Amounts value={r.collected} />
                  </td>
                  <td className={cell}>
                    <Amounts value={r.received} />
                  </td>
                  <td className={cell}>
                    <Amounts value={r.waiting} />
                  </td>
                  <td className={`${cell} font-semibold`}>
                    <Amounts value={r.remaining} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

function Exemptions({ view }: { view: View }) {
  const { exemptions, place, plan } = view;
  return (
    <Section
      title="الإعفاءات"
      description={`${view.readsNotes ? "ملاحظاتها لا يراها إلّا أمناء الصناديق المعنيّون والقادة. " : ""}${view.can.manage ? "يُسجَّل الإعفاء من صفحة العضو: اضغط اسمه في الجدول." : ""}`}
    >
      {exemptions.length === 0 ? (
        <Empty>لا إعفاءات قائمة.</Empty>
      ) : (
        <ul className="divide-y divide-brand-purple/5 text-sm">
          {exemptions.map((e) => (
            <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2.5">
              <span>
                <Link href={`/admin/funds/${place.key}/dues/${plan.id}/${e.member.id}`} className="font-semibold text-brand-ink hover:text-brand-purple hover:underline">
                  {e.member.fullName}
                </Link>{" "}
                <Badge tone={e.percent >= 100 ? "gray" : "amber"}>{exemptionLabel(e.percent)}</Badge>
              </span>
              <span className="text-xs text-brand-ink/65">
                من <Day value={e.fromDate} />
                {e.untilDate ? (
                  <>
                    {" "}
                    حتى <Day value={e.untilDate} />
                  </>
                ) : (
                  " حتى إشعار آخر"
                )}
              </span>
              {e.note && (
                <span className="basis-full text-xs text-brand-ink/70">
                  <Text value={e.note} />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function Details({ view }: { view: View }) {
  const { plan, can, options, place, today } = view;
  return (
    <Section title="الاشتراك" description="يتغيّر المبلغ أو الدورية أو العملة بمبلغ جديد من تاريخه: ما دُفع قبله يبقى كما هو.">
      <Facts
        items={[
          { label: "لصندوق", value: plan.fund.title },
          { label: "يجمعه", value: collectorLabel(plan.collector, plan.level) },
          { label: "يشمل", value: plan.places.map((p) => p.title).join("، ") },
          { label: "ملاحظات", value: plan.notes ? <Text value={plan.notes} /> : null },
        ]}
      />
      <h3 className="mb-2 mt-5 text-sm font-bold text-brand-ink">المبالغ</h3>
      <ul className="divide-y divide-brand-purple/5 rounded-xl border border-brand-purple/10 text-sm">
        {plan.rates.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <div>
              من <Day value={r.startDate} />: <Money cents={r.amount} currency={r.currency} /> {DUES_EVERY[r.frequency]} ({DUES_FREQUENCY_LABELS[r.frequency]})
              {optionLines(r).length > 0 && (
                <ul className="mt-1 list-inside list-disc text-xs leading-6 text-brand-ink/70">
                  {optionLines(r).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              )}
            </div>
            {can.manage && plan.rates.length > 1 && (!options?.lastPaid || options.lastPaid < r.startDate) && (
              <ActionForm
                action={removeDuesRateAction.bind(null, place.key, plan.id, r.id)}
                submitLabel="حذف"
                variant="danger"
                confirm="يُحذف هذا المبلغ، ويعود ما قبله ساريًا من تاريخه. هل تتابع؟"
                className="flex"
              />
            )}
          </li>
        ))}
      </ul>
      {can.manage && options && (
        <div className="mt-4 flex flex-wrap gap-3">
          <Disclosure label="مبلغ جديد">
            <ActionForm action={addDuesRateAction.bind(null, place.key, plan.id)} submitLabel="إضافة المبلغ" success="أُضيف المبلغ الجديد.">
              <p className="text-sm leading-6 text-brand-ink/75">
                تنتهي فترات المبلغ الحالي عند بدء الجديد.
                {options.paidUntil && (
                  <>
                    {" "}
                    آخر فترة مدفوعة تنتهي قبل <Day value={options.paidUntil} />: يسري الجديد من هذا اليوم أو بعده.
                  </>
                )}
                {plan.rates.at(-1)!.frequency === "YEARLY" && " وبعد مبلغ سنوي، يبدأ الجديد في أوّل الشهر الذي تبدأ فيه سنواته."}
              </p>
              <RateFields
                today={today.toISOString().slice(0, 10)}
                frequency={plan.rates.at(-1)!.frequency}
                currency={plan.rates.at(-1)!.currency}
                amount={formatAmount(plan.rates.at(-1)!.amount, plan.rates.at(-1)!.currency)}
                options={optionValues(plan.rates.at(-1)!)}
                startLabel="يسري من"
              />
            </ActionForm>
          </Disclosure>
          <Disclosure label="تعديل الاشتراك">
            <ActionForm action={updateDuesPlanAction.bind(null, place.key, plan.id)} submitLabel="حفظ" success="حُفظ الاشتراك." reset={false}>
              <Field label="الاسم">
                <input name="name" required maxLength={120} defaultValue={plan.name} className={inputClass} />
              </Field>
              {options.collectors.length > 1 && !options.collectorFixed && (
                <Field label="من يجمعه">
                  <select name="collector" defaultValue={plan.collector} className={inputClass}>
                    {options.collectors.map((c) => (
                      <option key={c} value={c}>
                        {collectorLabel(c, plan.level)}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {options.units.length > 0 && <PlacesField units={options.units} chosen={plan.places.map((p) => p.key)} />}
              <Field label="ملاحظات">
                <textarea name="notes" rows={2} maxLength={1000} defaultValue={plan.notes} className={inputClass} />
              </Field>
            </ActionForm>
          </Disclosure>
          <Disclosure label={plan.endDate ? "إعادة الاشتراك أو تغيير الإيقاف" : "إيقاف الاشتراك"}>
            <ActionForm action={stopDuesPlanAction.bind(null, place.key, plan.id)} submitLabel={plan.endDate ? "حفظ" : "إيقاف"} success="حُفظ." reset={false}>
              <Field label="يتوقّف من" hint="لا تبدأ فترة في هذا التاريخ أو بعده. اتركه فارغًا ليعود الاشتراك ساريًا. ولا يكون قبل آخر فترة مدفوعة.">
                <input type="date" name="endDate" defaultValue={plan.endDate ? day(plan.endDate) : ""} className={inputClass} />
              </Field>
            </ActionForm>
          </Disclosure>
        </div>
      )}
    </Section>
  );
}
