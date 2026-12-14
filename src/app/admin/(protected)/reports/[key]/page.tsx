import Link from "next/link";
import { Download } from "lucide-react";
import { requireActor } from "@/lib/session";
import { runReport, type ReportColumn, type ReportFilters, type ReportKey, type ReportTable } from "@/modules/registry";
import { formatDay, REGISTRY_STATUS_LABELS } from "@/modules/registry/labels";
import type { Cell } from "@/lib/sheet-files";
import { buttonClass } from "../../_registry/buttons";
import { load } from "../../_registry/load";
import { Empty, Field, inputClass, PageHeader } from "../../_registry/ui";
import PrintButton from "../PrintButton";

export const dynamic = "force-dynamic";

const linkClass = "font-semibold text-brand-ink hover:text-brand-turquoise-dark hover:underline";

/** Which filters each report's form offers. */
const FORM: Record<ReportKey, { date?: string; period?: "year" | "days"; unit?: boolean; list?: boolean }> = {
  members: { list: true },
  troop: { date: "اليوم" },
  movement: { period: "year" },
  "moving-up": { date: "العمر في", unit: true },
  files: { unit: true },
  positions: { unit: true },
  attendance: { period: "days", unit: true },
  applications: { period: "year" },
};

function show(cell: Cell, column: ReportColumn | undefined): string {
  if (cell === null || cell === undefined || cell === "") return "—";
  if (cell instanceof Date) return formatDay(cell);
  if (typeof cell === "number") return column?.kind === "percent" ? `${cell}%` : String(cell);
  return cell;
}

const query = (filters: ReportFilters, extra: Record<string, string> = {}) =>
  new URLSearchParams({ ...(Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) as Record<string, string>), ...extra }).toString();

/**
 * Member codes («RF-1234-5678»), days (YYYY-MM-DD), stage ages «(7–10)», and
 * phone numbers («03 123 456», «+961 3 123456»: digits in groups, not inside
 * a word or a code) in a text.
 */
const PIECES = /(RF-\d{4}-\d{4}|\d{4}-\d{2}-\d{2}|\(\d+–\d+\)|(?<![\p{L}\d-])\+?\d[\d -]{4,}\d)/u;

/**
 * A text with its member codes, days and phone numbers isolated left to
 * right and kept whole (after Arabic letters, the Unicode rules would show
 * 2026-12-15 as 15-12-2026 and 03 123 456 as 456 123 03; a narrow column
 * would break a code at its hyphens), and a stage's ages kept on one line.
 */
function Text({ value }: { value: string }) {
  const parts = value.split(PIECES);
  if (parts.length === 1) return <>{value}</>;
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 0 ? (
          p
        ) : !p.startsWith("(") ? (
          <bdi key={i} dir="ltr" className="whitespace-nowrap">
            {p}
          </bdi>
        ) : (
          <span key={i} className="whitespace-nowrap">
            {p}
          </span>
        ),
      )}
    </>
  );
}

function TableView({ table, memberHref }: { table: ReportTable; memberHref: (id: string) => string }) {
  if (table.rows.length === 0) return <Empty>{table.empty}</Empty>;
  return (
    <div className="-mx-5 overflow-x-auto px-5 print:mx-0 print:overflow-visible print:px-0">
      {/* A wide table scrolls on a phone; a narrow one fits as it is. */}
      <table className={`w-full text-right text-sm print:min-w-0 print:text-xs ${table.columns.length > 3 ? "min-w-[560px]" : ""}`}>
        <thead>
          <tr className="border-b border-brand-purple/10 text-xs text-brand-ink/55">
            {table.columns.map((c, i) => (
              <th key={i} scope="col" className="px-2 py-2 font-semibold">
                {c.label}
                {c.kind === "percent" && " (%)"}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-brand-purple/5">
          {table.rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, i) => {
                const memberId = i === 0 ? table.memberIds?.[r] : null;
                return (
                  <td key={i} className={`px-2 py-2 ${i === 0 ? "" : "text-brand-ink/80"}`}>
                    {memberId ? (
                      <Link href={memberHref(memberId)} className={linkClass}>
                        <Text value={show(cell, table.columns[i])} />
                      </Link>
                    ) : (
                      <Text value={show(cell, table.columns[i])} />
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
          {table.total && (
            <tr className="bg-brand-cream/60 font-semibold">
              {table.total.map((cell, i) => (
                <td key={i} className="px-2 py-2">
                  {cell === null ? "" : <Text value={show(cell, table.columns[i])} />}
                </td>
              ))}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

const VERIFICATION = ["DRAFT", "PENDING_REVIEW", "CHANGES_REQUESTED", "VERIFIED"] as const;
const CLASS_TAG = { P: "شخصية", R: "مقيّدة" } as const;

/**
 * «قائمة الأعضاء» (10b): the filters of «الأعضاء», then the columns to
 * show, by section, those with personal or restricted data marked. Only the
 * columns the reader may read are offered; the server checks each cell again.
 */
function ListFilters({ report, choosing }: { report: Awaited<ReturnType<typeof runReport>>; choosing: boolean }) {
  const f = report.filters;
  return (
    <>
      <Field label="بحث">
        <input name="q" defaultValue={f.q ?? ""} placeholder="الاسم أو رقم العضوية" maxLength={100} className={inputClass} />
      </Field>
      <Field label="الوحدة">
        <select name="unit" defaultValue={f.unit ?? ""} className={inputClass}>
          <option value="">كلّ الوحدات</option>
          {(report.options.units ?? []).map((u) => (
            <option key={u.id} value={u.id}>
              {u.title}
            </option>
          ))}
        </select>
      </Field>
      {(report.options.groups ?? []).length > 0 && (
        <Field label="المجموعة">
          <select name="group" defaultValue={f.group ?? ""} className={inputClass}>
            <option value="">كلّ المجموعات</option>
            {(report.options.groups ?? []).map((g) => (
              <option key={g.id} value={g.id}>
                {g.title}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="الأعضاء">
        <select name="status" defaultValue={f.status ?? "current"} className={inputClass}>
          <option value="current">الأعضاء الحاليّون</option>
          {report.options.seeFormer && <option value="former">الأعضاء السابقون</option>}
          {report.options.seeFormer && <option value="all">الجميع</option>}
        </select>
      </Field>
      <Field label="حالة الملفّ">
        <select name="verification" defaultValue={f.verification ?? ""} className={inputClass}>
          <option value="">كلّ الحالات</option>
          {VERIFICATION.map((v) => (
            <option key={v} value={v}>
              {REGISTRY_STATUS_LABELS[v]}
            </option>
          ))}
        </select>
      </Field>
      {/* Open until columns are chosen; then the list comes first (a phone would scroll past every box). */}
      <details className="basis-full rounded-xl border border-brand-purple/10 bg-white p-4" open={choosing}>
        <summary className="cursor-pointer text-sm font-semibold text-brand-purple">الأعمدة</summary>
        <p className="mt-2 text-xs leading-5 text-brand-ink/60">
          الاسم الكامل ورقم العضو في كلّ قائمة. الأعمدة المعلَّمة «شخصية» أو «مقيّدة» لا تُنزَّل إلّا لمن يملك صلاحية تصدير بيانات الأعضاء. لا تظهر البيانات الصحية في أيّ قائمة.
        </p>
        <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(report.options.columns ?? []).map((g) => (
            <fieldset key={g.key}>
              <legend className="mb-1 text-xs font-semibold text-brand-ink/70">{g.label}</legend>
              <ul className="space-y-1">
                {g.columns.map((c) => (
                  <li key={c.key}>
                    <label className="flex items-start gap-2 text-sm text-brand-ink/85">
                      <input type="checkbox" name="c" value={c.key} defaultChecked={c.chosen} className="mt-1" />
                      <span>
                        {c.label}
                        {c.cls !== "G" && (
                          <span className="ms-1.5 rounded bg-brand-cream px-1.5 py-0.5 text-[11px] font-semibold text-brand-ink/70">{CLASS_TAG[c.cls]}</span>
                        )}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          ))}
        </div>
      </details>
      <button type="submit" className={buttonClass("secondary")}>
        عرض
      </button>
    </>
  );
}

/**
 * One report (increment 10a; 10 §5): its filters, its tables, printing from
 * the browser, and its downloads for those allowed (reports.export). Every
 * figure is computed on the server in the reader's scope; the filters only
 * narrow it.
 */
export default async function ReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requireActor();
  const { key } = await params;
  const sp = await searchParams;
  // Single values; the column boxes («c») come repeated.
  const input = Object.fromEntries(
    Object.entries(sp).filter((e): e is [string, string | string[]] => typeof e[1] === "string" || (e[0] === "c" && Array.isArray(e[1]))),
  );
  const report = await load(() => runReport(actor, key, input));
  const form = FORM[report.key];
  const download = (extra: Record<string, string>) => `/admin/reports/${report.key}/download?${query(report.filters, extra)}`;
  const memberHref = (id: string) => `/admin/members/${id}`;

  return (
    <div>
      <PageHeader
        title={report.title}
        back={{ href: "/admin/reports", label: "التقارير" }}
        subtitle={report.summary}
      >
        <div className="flex flex-wrap gap-2 print:hidden">
          <PrintButton />
          {report.canExport && (
            <a href={download({ format: "xlsx" })} className={buttonClass("primary")} rel="nofollow">
              <Download className="h-4 w-4" aria-hidden="true" />
              تنزيل Excel
            </a>
          )}
        </div>
      </PageHeader>

      <form method="get" className="mb-6 flex flex-wrap items-end gap-3 print:hidden">
        {form.date && (
          <Field label={form.date}>
            <input name="date" type="date" defaultValue={report.filters.date ?? ""} className={inputClass} />
          </Field>
        )}
        {form.period === "year" && (
          <>
            <Field label="السنة الكشفية">
              <select name="year" defaultValue={report.filters.year ?? ""} className={inputClass}>
                <option value="">من يوم إلى يوم</option>
                {(report.options.years ?? []).map((y) => (
                  <option key={y.value} value={y.value}>
                    {y.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="أو من">
              <input name="from" type="date" defaultValue={report.filters.from ?? ""} className={inputClass} />
            </Field>
            <Field label="إلى">
              <input name="to" type="date" defaultValue={report.filters.to ?? ""} className={inputClass} />
            </Field>
          </>
        )}
        {form.period === "days" && (
          <>
            <Field label="من">
              <input name="from" type="date" defaultValue={report.filters.from ?? ""} className={inputClass} />
            </Field>
            <Field label="إلى">
              <input name="to" type="date" defaultValue={report.filters.to ?? ""} className={inputClass} />
            </Field>
          </>
        )}
        {form.unit && (
          <Field label="الوحدة">
            <select name="unit" defaultValue={report.filters.unit ?? ""} className={inputClass}>
              <option value="">كلّ الوحدات</option>
              {(report.options.units ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.title}
                </option>
              ))}
            </select>
          </Field>
        )}
        {form.list && <ListFilters report={report} choosing={sp.c === undefined && sp.cols === undefined} />}
        {(form.date || form.period || form.unit) && (
          <button type="submit" className={buttonClass("secondary")}>
            عرض
          </button>
        )}
      </form>
      {form.period === "year" && (
        <p className="-mt-4 mb-6 text-xs text-brand-ink/55 print:hidden">
          تبدأ السنة الكشفية في 1 أيلول وتنتهي في 31 آب. لفترة أخرى، اختاروا «من يوم إلى يوم» واكتبوا اليومين.
        </p>
      )}

      <p className="mb-4 flex flex-wrap gap-y-1 text-sm text-brand-ink/70">
        {/* Each filter moves to the next line whole; only one wider than the screen (a long search) wraps inside. */}
        {report.applied.map((a, i) => (
          <span key={a.label}>
            {i > 0 && <span className="mx-2 text-brand-ink/30">·</span>}
            {a.label}:{" "}
            <span className="font-semibold text-brand-ink">
              <Text value={a.value} />
            </span>
          </span>
        ))}
      </p>

      {report.tables.map((t, i) => (
        <section key={t.title} className="mb-6 rounded-2xl border border-brand-purple/10 bg-white p-5 shadow-sm print:break-inside-avoid print:border-0 print:p-0 print:shadow-none">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-brand-purple">{t.title}</h2>
              {t.description && (
                <p className="mt-1 text-xs leading-5 text-brand-ink/60">
                  <Text value={t.description} />
                </p>
              )}
            </div>
            {report.canExport && t.rows.length > 0 && (
              <a href={download({ format: "csv", table: String(i) })} className="text-xs font-semibold text-brand-turquoise-dark hover:underline print:hidden" rel="nofollow">
                تنزيل هذا الجدول CSV
              </a>
            )}
          </div>
          <div className="mt-4">
            <TableView table={t} memberHref={memberHref} />
          </div>
        </section>
      ))}

      {report.notes.length > 0 && (
        <section className="mb-6 text-xs leading-6 text-brand-ink/65">
          <h2 className="mb-1 font-semibold text-brand-ink/80">طريقة الحساب</h2>
          <ul className="list-disc space-y-1 ps-5">
            {report.notes.map((n) => (
              <li key={n}>
                <Text value={n} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
