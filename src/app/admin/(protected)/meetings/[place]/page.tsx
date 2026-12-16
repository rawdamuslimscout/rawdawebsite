import Link from "next/link";
import { Paperclip } from "lucide-react";
import { requireActor } from "@/lib/session";
import { getFollowUp, getMeetingRegister } from "@/modules/registry";
import { buttonClass } from "../../_registry/buttons";
import { load } from "../../_registry/load";
import { Text } from "../../_registry/ltr-text";
import { countLabel, Day, filesLabel } from "../../_registry/register-parts";
import { Badge, Empty, inputClass, PageHeader, Section } from "../../_registry/ui";
import PrintButton from "../../reports/PrintButton";
import { DoneControls, FollowUpFacts } from "../follow-up";
import { MinutesNo, StateBadge, Time } from "../parts";

export const dynamic = "force-dynamic";

type Register = Awaited<ReturnType<typeof getMeetingRegister>>;

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/**
 * One body's minutes (increment 12b2): the meetings to come, the minutes of a
 * year, the latest first, and «المتابعة», its open decisions and tasks. The
 * meetings' pages are opened by a full page load: only they may send files to
 * storage (middleware).
 */
export default async function BodyPage({
  params,
  searchParams,
}: {
  params: Promise<{ place: string }>;
  searchParams: Promise<{ tab?: string | string[]; year?: string | string[]; q?: string | string[]; done?: string | string[] }>;
}) {
  const { place } = await params;
  const sp = await searchParams;
  return one(sp.tab) === "follow-up" ? <FollowUp place={place} done={one(sp.done) === "1"} /> : <Minutes place={place} year={one(sp.year)} q={one(sp.q)} />;
}

function Head({
  place,
  keeps,
  approves,
  alone,
  toDo,
  tab,
}: {
  place: { key: string; title: string; open: boolean };
  keeps: boolean;
  approves?: boolean;
  alone: boolean;
  toDo: number;
  tab: "minutes" | "follow-up";
}) {
  const base = `/admin/meetings/${place.key}`;
  const tabs = [
    { key: "minutes", label: "المحاضر", href: base },
    { key: "follow-up", label: `المتابعة${toDo ? ` (${toDo})` : ""}`, href: `${base}?tab=follow-up` },
  ];
  return (
    <div className="print:hidden">
      <PageHeader
        title={place.title}
        back={alone ? undefined : { href: "/admin/meetings", label: "محاضر الجلسات" }}
        subtitle={!place.open ? "لا تُسجَّل جلسات جديدة هنا." : keeps ? "محاضر الجلسات" : approves ? "محاضر الجلسات: يكتبها أمين السرّ، وتعتمدها أنت." : "محاضر الجلسات: اطّلاع فقط."}
      >
        {keeps && place.open && (
          <>
            <a href={`${base}/new?kind=minutes`} className={buttonClass("primary")}>
              تسجيل محضر
            </a>
            <a href={`${base}/new?kind=plan`} className={buttonClass("secondary")}>
              الدعوة إلى جلسة
            </a>
          </>
        )}
      </PageHeader>
      <nav aria-label="محاضر الجلسات" className="mb-5 flex flex-wrap gap-2 border-b border-brand-purple/10 pb-3">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={t.href}
            aria-current={t.key === tab ? "page" : undefined}
            className={`rounded-xl px-4 py-2 text-sm font-semibold ${t.key === tab ? "bg-brand-purple text-white" : "text-brand-purple hover:bg-brand-purple-tint"}`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

// ================================================================== minutes

async function Minutes({ place: key, year: wantedYear, q: wantedQ }: { place: string; year?: string; q?: string }) {
  const actor = await requireActor();
  const register = await load(() => getMeetingRegister(actor, { place: key, year: wantedYear, q: wantedQ }));
  const { place, keeps, approves, year, years, q, planned, meetings } = register;
  const base = `/admin/meetings/${place.key}`;
  return (
    <div>
      <Head {...register} tab="minutes" />

      {planned.length > 0 && (
        <Section title="جلسات مقبلة">
          <ul className="space-y-3">
            {planned.map((m) => (
              <li key={m.id}>
                <a href={`${base}/${m.id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-purple/10 p-3 hover:bg-brand-purple-tint/40">
                  <span className="min-w-0 text-sm leading-6">
                    <span className="block font-semibold text-brand-ink">
                      جلسة <Day value={m.date} />
                      {m.startTime && (
                        <>
                          ، الساعة <Time value={m.startTime} />
                        </>
                      )}
                    </span>
                    <span className="block text-brand-ink/65">
                      {m.hijri}
                      {m.location && `، في ${m.location}`}
                      {m.topics > 0 && `، ${countLabel(m.topics, "موضوع واحد", "موضوعان", "مواضيع", "موضوعًا")}`}
                    </span>
                  </span>
                  {m.passed && <Badge tone="amber">{keeps ? "مضى يومها: اكتب محضرها" : "مضى يومها"}</Badge>}
                </a>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <form method="get" className="mb-4 flex flex-wrap items-end gap-2">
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
          <input name="q" defaultValue={q} maxLength={100} placeholder="كلمة من المحضر، أو رقمه" className={`${inputClass} mt-1`} />
        </label>
        <button type="submit" className={buttonClass("secondary")}>
          عرض
        </button>
      </form>

      {meetings.length === 0 ? (
        <Empty>{q ? "لا محاضر تطابق البحث في هذه السنة." : `لا محاضر في سنة ${year}.`}</Empty>
      ) : (
        <ul className="divide-y divide-brand-purple/5 rounded-2xl border border-brand-purple/10 bg-white shadow-sm">
          {meetings.map((m) => (
            <MinutesRow key={m.id} line={m} href={`${base}/${m.id}`} mine={keeps || approves} />
          ))}
        </ul>
      )}
      {register.more && <p className="mt-3 text-sm text-brand-ink/65">تظهر المحاضر الأخيرة فقط، وعددها {meetings.length}. ضيّق البحث ليظهر غيرها.</p>}
    </div>
  );
}

function MinutesRow({ line: m, href, mine }: { line: Register["meetings"][number]; href: string; mine: boolean }) {
  const holds = [
    m.decisions > 0 && countLabel(m.decisions, "مقرّر واحد", "مقرّران", "مقرّرات", "مقرّرًا"),
    m.tasks > 0 && countLabel(m.tasks, "تكليف واحد", "تكليفان", "تكليفات", "تكليفًا"),
  ].filter(Boolean);
  return (
    <li>
      <a href={href} className="block p-4 hover:bg-brand-purple-tint/40">
        <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <span className={`font-semibold text-brand-ink ${m.cancelledAt ? "line-through" : ""}`}>
            محضر رقم <MinutesNo value={m.number} className="text-brand-purple" />
          </span>
          <span className="text-xs text-brand-ink/55">
            <Day value={m.date} />
          </span>
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-brand-ink/65">
          <span>
            {m.hijri}
            {m.location && `، ${m.location}`}
          </span>
          {holds.length > 0 && <span className="text-xs">{holds.join("، ")}</span>}
          {m.files > 0 && (
            <span className="inline-flex items-center gap-1 text-xs">
              <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
              {filesLabel(m.files)}
            </span>
          )}
          <StateBadge value={m.state} cancelled={!!m.cancelledAt} returned={mine && !!m.returnedAt} />
          {m.toDo > 0 && <Badge tone="gray">للمتابعة: {m.toDo}</Badge>}
        </span>
      </a>
    </li>
  );
}

// ================================================================ follow-up

async function FollowUp({ place: key, done }: { place: string; done: boolean }) {
  const actor = await requireActor();
  const data = await load(() => getFollowUp(actor, { place: key, done }));
  const { place, keeps, items, today } = data;
  const base = `/admin/meetings/${place.key}`;
  const views = [
    { href: `${base}?tab=follow-up`, label: "المفتوحة", current: !done },
    { href: `${base}?tab=follow-up&done=1`, label: "المنفَّذة", current: done },
  ];
  return (
    <div>
      <Head {...data} tab="follow-up" />
      <h2 className="mb-3 hidden font-display text-lg font-bold print:block">
        {place.title}: {done ? "ما نُفّذ من المقرّرات والتكليفات" : "المقرّرات والتكليفات المفتوحة"}
      </h2>
      <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
        {views.map((v) => (
          <Link key={v.href} href={v.href} aria-current={v.current ? "page" : undefined} className={buttonClass(v.current ? "primary" : "secondary")}>
            {v.label}
          </Link>
        ))}
        {items.length > 0 && <PrintButton />}
      </div>
      {items.length === 0 ? (
        <Empty>{done ? "لم يُسجَّل تنفيذ شيء بعد." : "لا شيء مفتوح: لا مقرّرات ولا تكليفات تنتظر التنفيذ."}</Empty>
      ) : (
        <ul className="divide-y divide-brand-purple/5 rounded-2xl border border-brand-purple/10 bg-white shadow-sm print:border-0 print:shadow-none">
          {items.map((i) => (
            <li key={i.id} className="break-inside-avoid p-4">
              <p className="whitespace-pre-line text-sm leading-6 text-brand-ink">
                <Text value={i.text} />
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-brand-ink/65">
                <FollowUpFacts item={i} />
                <a href={`${base}/${i.meeting.id}`} className="font-semibold text-brand-turquoise-dark hover:underline">
                  محضر <MinutesNo value={i.meeting.number} />
                </a>
              </div>
              {keeps && (
                <div className="mt-3 print:hidden">
                  <DoneControls place={place.key} meetingId={i.meeting.id} item={i} from={i.meeting.date} today={today} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
