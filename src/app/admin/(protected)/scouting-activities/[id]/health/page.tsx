import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { requireActor } from "@/lib/session";
import { getHealthSheet, type HealthAnswer, type HealthField, type HealthLine } from "@/modules/registry";
import { formatDateTime } from "@/modules/registry/labels";
import { fieldName, sectionName } from "@/modules/registry/form-view";
import { load } from "../../../_registry/load";
import { Text } from "../../../_registry/ltr-text";
import { Badge, Empty, inputClass, PageHeader } from "../../../_registry/ui";
import { buttonClass } from "../../../_registry/buttons";
import PrintButton from "../../../reports/PrintButton";
import { placeLabel, whenLabel } from "../../fields";

export const dynamic = "force-dynamic";

const NONE = <span className="text-brand-ink/40">—</span>;

function AnswerCell({ value }: { value: HealthAnswer }) {
  if (!value) return NONE;
  return <span className={value.flag ? "font-bold text-red-700" : undefined}>{value.text}</span>;
}

function Contacts({ value }: { value: string[] | null }) {
  if (value === null) return <span className="text-brand-ink/50">غير متاح</span>;
  if (!value.length) return NONE;
  return (
    <ul className="space-y-0.5">
      {value.map((c, i) => (
        <li key={i}>
          <Text value={c} />
        </li>
      ))}
    </ul>
  );
}

/** `field`: the health question it answers; the contacts have none. */
const ITEMS: { label: string; field?: HealthField; cell: (l: HealthLine) => React.ReactNode }[] = [
  { label: "فئة الدم", field: "bloodType", cell: (l) => (l.bloodType ? <bdi dir="ltr" className="font-semibold">{l.bloodType}</bdi> : NONE) },
  { label: "الأمراض المزمنة", field: "chronicDiseases", cell: (l) => <AnswerCell value={l.chronicDiseases} /> },
  { label: "الأدوية الدائمة", field: "regularMedication", cell: (l) => <AnswerCell value={l.regularMedication} /> },
  { label: "الحساسية من الأدوية", field: "medicationAllergies", cell: (l) => <AnswerCell value={l.medicationAllergies} /> },
  { label: "النظّارات الطبّية", field: "medicalGlasses", cell: (l) => <AnswerCell value={l.medicalGlasses} /> },
  { label: "جهات الاتصال في الطوارئ", cell: (l) => <Contacts value={l.contacts} /> },
];

/** A cell of the sheet; an answer with a proposed change that waits says so under it (increment 12a2). */
function Cell({ item, line }: { item: (typeof ITEMS)[number]; line: HealthLine }) {
  return (
    <>
      {item.cell(line)}
      {item.field && line.waiting.includes(item.field) && <span className="block text-xs font-semibold text-amber-800">تعديل ينتظر الموافقة</span>}
    </>
  );
}

function Who({ line }: { line: HealthLine }) {
  const place = [line.unit, line.group].filter(Boolean).join(" · ");
  return (
    <>
      <span className="block font-semibold text-brand-ink">{line.fullName}</span>
      <span className="block text-xs text-brand-ink/50">
        <bdi dir="ltr" className="whitespace-nowrap">
          {line.memberCode}
        </bdi>
      </span>
      {place && <span className="block text-xs text-brand-ink/60">{place}</span>}
      {(line.addedByName || !line.filled || line.waiting.length > 0) && (
        <span className="mt-1 flex flex-wrap gap-1">
          {line.addedByName && <Badge tone="gray">أُضيف بالاسم</Badge>}
          {!line.filled && <Badge tone="amber">القسم الصحي لم يُملأ</Badge>}
          {line.waiting.length > 0 && <Badge tone="amber">تعديل صحي ينتظر الموافقة</Badge>}
        </span>
      )}
    </>
  );
}

/**
 * An activity's health sheet (increment 10c): for one of its days, each
 * member on it the reader reads health data for. On the screen and printed
 * from the browser only; there is no download. Opening it is logged per
 * member, by the service, before the page is drawn.
 */
export default async function HealthSheetPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ day?: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  const sp = await searchParams;
  const sheet = await load(() => getHealthSheet(actor, id, typeof sp.day === "string" ? sp.day : undefined));
  const { activity: a, days, day, lines, others, apart } = sheet;
  // The columns as the published form names them (13a): a health question by its field, the contacts by their section.
  const items = ITEMS.map((it) => ({ ...it, label: it.field ? fieldName(sheet.form, `health.${it.field}`, it.label) : sectionName(sheet.form, "emergency", it.label) }));
  const withheld = lines.some((l) => l.contacts === null);

  return (
    <div>
      <PageHeader
        title="الورقة الصحية"
        back={{ href: `/admin/scouting-activities/${a.id}${day ? `?day=${day}` : ""}`, label: a.title }}
        subtitle={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold text-brand-ink">{a.title}</span>
            <span>{placeLabel(a)}</span>
            <bdi dir="ltr" className="whitespace-nowrap">
              {whenLabel(a)}
            </bdi>
            {a.location && <span>{a.location}</span>}
          </span>
        }
      >
        {!a.cancelled && (
          <div className="print:hidden">
            <PrintButton />
          </div>
        )}
      </PageHeader>

      <p className="mb-5 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm leading-6 text-red-900 print:border-red-300">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          بيانات صحية سرّية: لا تُشارَك إلّا مع من يحتاجها في هذا النشاط. يُسجَّل كلّ فتح لهذه الورقة باسم من فتحها، ولا تُنزَّل ملفًّا.
          <span className="block text-xs text-red-900/75">
            فتحها {sheet.openedBy} في {formatDateTime(sheet.openedAt)}.
          </span>
        </span>
      </p>

      {a.cancelled ? (
        <Empty>هذا النشاط ملغى: لا ورقة صحية له.</Empty>
      ) : (
        <>
          {days.length > 1 &&
            (days.length <= 14 ? (
              <nav aria-label="أيام النشاط" className="mb-4 flex flex-wrap gap-2 print:hidden">
                {days.map((d) => (
                  <Link
                    key={d}
                    href={`/admin/scouting-activities/${a.id}/health?day=${d}`}
                    aria-current={d === day ? "page" : undefined}
                    dir="ltr"
                    className={`rounded-xl border px-3 py-1.5 text-sm font-semibold ${d === day ? "border-brand-purple bg-brand-purple text-white" : "border-brand-purple/15 bg-white text-brand-purple hover:bg-brand-purple-tint"}`}
                  >
                    {d}
                  </Link>
                ))}
              </nav>
            ) : (
              <form method="get" className="mb-4 flex flex-wrap items-end gap-2 print:hidden">
                <label className="text-sm font-semibold text-brand-ink">
                  اليوم
                  <input type="date" name="day" defaultValue={day ?? undefined} min={days[0]} max={days[days.length - 1]} className={`${inputClass} mt-1`} />
                </label>
                <button type="submit" className={buttonClass("secondary")}>
                  عرض
                </button>
              </form>
            ))}
          <p className="mb-4 text-sm text-brand-ink/70">
            الأعضاء في يوم{" "}
            <bdi dir="ltr" className="whitespace-nowrap font-semibold text-brand-ink">
              {day}
            </bdi>
            : {lines.length}
          </p>

          {lines.length === 0 ? (
            <Empty>لا أعضاء في هذا اليوم يشملهم دورك في البيانات الصحية.</Empty>
          ) : (
            <>
              {/* A phone: one card per member. */}
              <ul className="space-y-3 md:hidden print:hidden">
                {lines.map((l) => (
                  <li key={l.memberId} className="rounded-2xl border border-brand-purple/10 bg-white p-4 shadow-sm">
                    <Who line={l} />
                    {/* A section never filled: only its badge, what waits, and the contacts. */}
                    <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
                      {items.filter((it) => l.filled || !it.field || l.waiting.includes(it.field)).map((it) => (
                        <div key={it.label} className="contents">
                          <dt className="pt-0.5 text-xs font-semibold text-brand-ink/55">{it.label}</dt>
                          <dd className="text-brand-ink">
                            <Cell item={it} line={l} />
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </li>
                ))}
              </ul>
              {/* A computer, and the printed sheet: one table. */}
              <div className="hidden rounded-2xl border border-brand-purple/10 bg-white p-5 shadow-sm md:block print:block print:border-0 print:p-0 print:shadow-none">
                <table className="w-full text-right text-sm print:text-xs">
                  <thead>
                    <tr className="border-b border-brand-purple/10 text-xs text-brand-ink/55">
                      <th scope="col" className="px-2 py-2 font-semibold">
                        العضو
                      </th>
                      {items.map((it) => (
                        <th key={it.label} scope="col" className="px-2 py-2 font-semibold">
                          {it.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-brand-purple/5">
                    {lines.map((l) => (
                      <tr key={l.memberId} className="align-top print:break-inside-avoid">
                        <td className="px-2 py-2.5">
                          <Who line={l} />
                        </td>
                        {items.map((it) => (
                          <td key={it.label} className="px-2 py-2.5">
                            <Cell item={it} line={l} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          <section className="mt-6 text-xs leading-6 text-brand-ink/65">
            <h2 className="mb-1 font-semibold text-brand-ink/80">طريقة الحساب</h2>
            <ul className="list-disc space-y-0.5 ps-5">
              <li>
                في الورقة الأعضاء المتوقَّعون في هذا اليوم كما في ورقة الحضور، ومن أُضيف إليها بالاسم. لا يُدرَج الموقوفون وغير الناشطين والمسافرون، ولا من
                سُجّل غائبًا أو بعذر بعد أخذ الحضور.
              </li>
              {apart > 0 && <li>لم يُدرَج من الموقوفين وغير الناشطين والمسافرين: {apart}.</li>}
              {others > 0 && <li>أعضاء آخرون في هذا اليوم لا يشملهم دورك في البيانات الصحية: {others}. يفتح ورقتهم من يقرأ بياناتهم.</li>}
              <li>«نعم» بالأحمر: يُنتبه له. «—»: لم يُذكر في الملفّ.</li>
              {lines.some((l) => l.waiting.length > 0) && (
                <li>
                  «تعديل ينتظر الموافقة»: اقترح أمين سرّ الوحدة تغيير هذه الإجابة ولم يوافق عليه أمين سرّ الفوج بعد. المكتوب هنا هو الحالي، والمقترح في الملفّ الصحي
                  للعضو: يُراجَع قبل الاعتماد عليه.
                </li>
              )}
              {withheld && <li>«غير متاح»: جهات الاتصال بيانات شخصية لا يشملها دورك لهذا العضو.</li>}
              <li>لا تُنزَّل هذه الورقة ملفًّا. تُطبع من المتصفّح، ويُسجَّل كلّ فتح لها لكلّ عضو فيها.</li>
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
