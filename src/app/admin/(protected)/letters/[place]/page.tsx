import Link from "next/link";
import { Paperclip } from "lucide-react";
import { requireActor } from "@/lib/session";
import { getLetterRegister } from "@/modules/registry";
import { LETTER_DECISION_LABELS, letterNumber } from "@/modules/registry/letter-rules";
import { buttonClass } from "../../_registry/buttons";
import { load } from "../../_registry/load";
import { Text } from "../../_registry/ltr-text";
import { Badge, Empty, inputClass, PageHeader, Section } from "../../_registry/ui";
import PrintButton from "../../reports/PrintButton";
import { Day, DecisionBadge, LetterNo } from "../parts";

export const dynamic = "force-dynamic";

type Register = Awaited<ReturnType<typeof getLetterRegister>>;
type Line = Register["letters"][number];

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/**
 * One level's register (increment 12b1): the letters received or sent in a
 * year, the latest first. Printed as the book's table, in its order. The
 * letters' pages are opened by a full page load: only they may send files to
 * storage (middleware).
 */
export default async function RegisterPage({
  params,
  searchParams,
}: {
  params: Promise<{ place: string }>;
  searchParams: Promise<{ dir?: string | string[]; year?: string | string[]; q?: string | string[] }>;
}) {
  const actor = await requireActor();
  const { place: key } = await params;
  const sp = await searchParams;
  const register = await load(() =>
    getLetterRegister(actor, { place: key, direction: one(sp.dir) === "out" ? "OUTGOING" : "INCOMING", year: one(sp.year), q: one(sp.q) }),
  );
  const { place, keeps, direction, year, years, q, letters, waiting } = register;
  const incoming = direction === "INCOMING";
  const base = `/admin/letters/${place.key}`;
  const records = keeps && place.open;
  const tabs = [
    { dir: "in", label: "الوارد", current: incoming, waiting: waiting.length },
    { dir: "out", label: "الصادر", current: !incoming, waiting: 0 },
  ] as const;

  return (
    <div>
      <div className="print:hidden">
        <PageHeader
          title={`الصادر والوارد: ${place.title}`}
          back={register.alone ? undefined : { href: "/admin/letters", label: "الصادر والوارد" }}
          subtitle={!place.open ? "لا تُسجَّل كتب جديدة في هذا السجلّ." : keeps ? undefined : "اطّلاع فقط: يسجّل الكتب أمين سرّ هذا المستوى."}
        >
          {records && (
            <>
              <a href={`${base}/new?dir=in`} className={buttonClass(incoming ? "primary" : "secondary")}>
                تسجيل كتاب وارد
              </a>
              <a href={`${base}/new?dir=out`} className={buttonClass(incoming ? "secondary" : "primary")}>
                تسجيل كتاب صادر
              </a>
            </>
          )}
        </PageHeader>

        <nav aria-label="الصادر والوارد" className="mb-5 flex flex-wrap gap-2 border-b border-brand-purple/10 pb-3">
          {tabs.map((t) => (
            <Link
              key={t.dir}
              href={`${base}?dir=${t.dir}&year=${year}`}
              aria-current={t.current ? "page" : undefined}
              className={`rounded-xl px-4 py-2 text-sm font-semibold ${t.current ? "bg-brand-purple text-white" : "text-brand-purple hover:bg-brand-purple-tint"}`}
            >
              {t.label}
              {t.waiting > 0 && ` (بانتظار التسجيل: ${t.waiting})`}
            </Link>
          ))}
        </nav>

        {incoming && waiting.length > 0 && (
          <Section
            title="وصلت من داخل الفوج"
            description={
              records
                ? "أرسلتها جهات أخرى في الفوج. سجّل كلًّا منها ليأخذ رقمه في هذا السجلّ."
                : "أرسلتها جهات أخرى في الفوج، ولم يعطِها أمين السرّ رقم وارد بعد."
            }
          >
            <ul className="space-y-3">
              {waiting.map((w) => (
                <li key={w.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/50 p-3">
                  <span className="min-w-0 text-sm leading-6">
                    <span className="block font-semibold text-brand-ink">
                      <Text value={w.subject} />
                    </span>
                    <span className="block text-brand-ink/65">
                      من {w.from}، رقم صادرها <LetterNo value={w.number} />، في <Day value={w.date} />
                      {w.files === 0 && "، بلا ملفّ"}
                    </span>
                  </span>
                  {records && (
                    <a href={`${base}/new?source=${w.id}`} className={buttonClass("primary")}>
                      فتح وتسجيل
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        )}

        <form method="get" className="mb-4 flex flex-wrap items-end gap-2">
          <input type="hidden" name="dir" value={incoming ? "in" : "out"} />
          <label className="text-sm font-semibold text-brand-ink/80">
            السنة
            <select name="year" defaultValue={year} className={`${inputClass} mt-1`}>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </label>
          <label className="order-first min-w-0 grow basis-full text-sm font-semibold text-brand-ink/80 sm:order-none sm:max-w-sm sm:basis-0">
            بحث
            <input
              name="q"
              defaultValue={q}
              maxLength={100}
              placeholder={incoming ? "الموضوع أو المرسِل أو الرقم" : "الموضوع أو المرسَل إليه أو الرقم"}
              className={`${inputClass} mt-1`}
            />
          </label>
          <button type="submit" className={buttonClass("secondary")}>
            عرض
          </button>
          {letters.length > 0 && <PrintButton />}
        </form>

        {letters.length === 0 ? (
          <Empty>
            {q ? "لا كتب تطابق البحث في هذه السنة." : incoming ? `لا كتب واردة مسجّلة في سنة ${year}.` : `لا كتب صادرة مسجّلة في سنة ${year}.`}
          </Empty>
        ) : (
          <ul className="divide-y divide-brand-purple/5 rounded-2xl border border-brand-purple/10 bg-white shadow-sm">
            {letters.map((l) => (
              <LetterRow key={l.id} line={l} href={`${base}/${l.id}`} />
            ))}
          </ul>
        )}
        {register.more && <p className="mt-3 text-sm text-brand-ink/65">تظهر الكتب الأخيرة فقط، وعددها {letters.length}. ضيّق البحث ليظهر غيرها.</p>}
      </div>
      {letters.length > 0 && <PrintedRegister register={register} />}
    </div>
  );
}

const filesLabel = (n: number) => (n === 1 ? "ملفّ" : n === 2 ? "ملفّان" : n <= 10 ? `${n} ملفّات` : `${n} ملفًّا`);

function LetterRow({ line: l, href }: { line: Line; href: string }) {
  const incoming = l.direction === "INCOMING";
  return (
    <li>
      <a href={href} className="block p-4 hover:bg-brand-purple-tint/40">
        <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <span className={`min-w-0 font-semibold text-brand-ink ${l.cancelledAt ? "line-through" : ""}`}>
            <LetterNo value={letterNumber(l)} className="me-1 text-brand-purple" /> <Text value={l.subject} />
          </span>
          <span className="text-xs text-brand-ink/55">
            <Day value={l.date} />
          </span>
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-brand-ink/65">
          <span>
            {incoming ? "من" : "إلى"} {l.party}
            {l.senderNumber && (
              <>
                ، رقم صادرها <LetterNo value={l.senderNumber} />
              </>
            )}
          </span>
          {l.replyTo && (
            <span className="text-xs">
              جوابًا على <LetterNo value={l.replyTo} />
            </span>
          )}
          {l.files > 0 && (
            <span className="inline-flex items-center gap-1 text-xs">
              <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
              {filesLabel(l.files)}
            </span>
          )}
          {l.cancelledAt ? (
            <Badge tone="red">ملغى</Badge>
          ) : (
            <>
              {incoming && <DecisionBadge value={l.decision} />}
              {l.cancelledBySender && <Badge tone="red">ألغاه المرسِل</Badge>}
              {!incoming && l.inside && (l.receivedAs ? <Badge tone="green">سُجّل لديهم</Badge> : <Badge tone="amber">لم يُسجَّل لديهم بعد</Badge>)}
            </>
          )}
        </span>
      </a>
    </li>
  );
}

/** On paper: the book's columns (pages 30–31), from the first letter to the last. */
function PrintedRegister({ register: { place, direction, year, q, letters } }: { register: Register }) {
  const incoming = direction === "INCOMING";
  const head = incoming
    ? ["متسلسل", "رقم الوارد", "الموضوع", "المرسِل", "التاريخ", "رقم صادرها", "القرارات"]
    : ["متسلسل", "رقم الصادر", "الموضوع", "المرسَل إليه", "التاريخ", "الملاحظات"];
  const cell = "border border-brand-ink/30 px-2 py-1.5 align-top";
  return (
    <div className="hidden print:block">
      <h1 className="mb-3 font-display text-lg font-bold">
        سجلّ {incoming ? "الوارد" : "الصادر"}، {place.title}، سنة {year}
        {q && ` (بحث: ${q})`}
      </h1>
      <table className="w-full border-collapse text-right text-xs">
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className={`${cell} font-semibold`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...letters].reverse().map((l) => {
            const struck = `${cell} ${l.cancelledAt ? "line-through" : ""}`;
            const last = incoming ? [l.decision && LETTER_DECISION_LABELS[l.decision], l.decisionNote].filter(Boolean).join(": ") : l.notes;
            return (
              <tr key={l.id} className="break-inside-avoid">
                <td className={struck}>{l.serial}</td>
                <td className={struck}>
                  <LetterNo value={letterNumber(l)} />
                </td>
                <td className={struck}>
                  <Text value={l.subject} />
                </td>
                <td className={struck}>{l.party}</td>
                <td className={struck}>
                  <Day value={l.date} />
                </td>
                {incoming && <td className={struck}>{l.senderNumber && <LetterNo value={l.senderNumber} />}</td>}
                <td className={cell}>{l.cancelledAt ? "ملغى" : <Text value={last} />}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
