import Form from "next/form";
import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getAttendanceSummaryScreen } from "@/modules/registry";
import type { StatusCounts } from "@/modules/registry/attendance-stats";
import { formatDay } from "@/modules/registry/labels";
import { RateCell, RATE_HEADS, RatePair, RATES_NOTE, STATUSES, StatusCountBadges } from "../../_registry/attendance-ui";
import { buttonClass } from "../../_registry/buttons";
import { load } from "../../_registry/load";
import { Badge, Empty, Field, inputClass, PageHeader, Section, Table } from "../../_registry/ui";

export const dynamic = "force-dynamic";

const linkClass = "font-semibold text-brand-ink hover:text-brand-turquoise-dark hover:underline";

function CountCells({ counts }: { counts: StatusCounts }) {
  return (
    <>
      {STATUSES.map((s) => (
        <td key={s} className="px-2 py-2.5 text-brand-ink/80">
          {counts[s]}
        </td>
      ))}
    </>
  );
}

/**
 * «ملخّص الحضور» (increment 7b; 07 §7): each unit's two rates over a period,
 * then a unit's table of members and who missed its last 3 weekly meetings
 * without excuse. Counted from the rows the reader may see, on the server.
 */
export default async function AttendanceSummaryPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const actor = await requireActor();
  const sp = await searchParams;
  const { period, units, overview, total, unit } = await load(() => getAttendanceSummaryScreen(actor, { unitId: sp.unit || undefined, from: sp.from, to: sp.to }));
  const range = { from: formatDay(period.from), to: formatDay(period.to) };
  const unitHref = (id: string) => `/admin/scouting-activities/summary?${new URLSearchParams({ unit: id, ...range })}`;
  const memberHref = (id: string) => `/admin/members/${id}/attendance?${new URLSearchParams(range)}`;
  const statusHeads = ["حاضر", "متأخّر", "غائب", "بعذر"];

  return (
    <div>
      <PageHeader
        title="ملخّص الحضور"
        back={{ href: "/admin/scouting-activities", label: "الأنشطة والحضور" }}
        subtitle="نسب الحضور لكلّ وحدة وكلّ عضو في الفترة المختارة، ومن غاب دون عذر عن آخر 3 اجتماعات أسبوعية. لا يُحتسب إلا ما يشمله دورك."
      />

      <Form action="" className="mb-6 flex flex-wrap items-end gap-3">
        <Field label="الوحدة">
          <select name="unit" defaultValue={unit?.id ?? ""} className={inputClass}>
            <option value="">كلّ الوحدات</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.title}
              </option>
            ))}
          </select>
        </Field>
        <Field label="من">
          <input name="from" type="date" defaultValue={range.from} className={inputClass} />
        </Field>
        <Field label="إلى">
          <input name="to" type="date" defaultValue={range.to} className={inputClass} />
        </Field>
        <button type="submit" className={buttonClass("secondary")}>
          عرض
        </button>
      </Form>

      {overview && total && (
        <Section title="الوحدات" description={RATES_NOTE}>
          {units.length === 0 ? (
            <Empty>لا وحدات يشملها دورك.</Empty>
          ) : (
            <Table head={["الوحدة", "الأعضاء", ...statusHeads, ...RATE_HEADS, "غياب متكرّر"]}>
              {overview.map((u) => (
                <tr key={u.id}>
                  <td className="px-2 py-2.5">
                    <Link href={unitHref(u.id)} className={linkClass}>
                      {u.title}
                    </Link>
                  </td>
                  <td className="px-2 py-2.5 text-brand-ink/80">{u.members}</td>
                  <CountCells counts={u.counts} />
                  <RateCell rate={u.rates.withoutExcused} />
                  <RateCell rate={u.rates.withExcused} />
                  <td className="px-2 py-2.5">{u.repeated > 0 ? <Badge tone="red">{u.repeated}</Badge> : <span className="text-brand-ink/60">—</span>}</td>
                </tr>
              ))}
              <tr className="bg-brand-cream/60 font-semibold">
                <td className="px-2 py-2.5">المجموع</td>
                <td className="px-2 py-2.5" />
                <CountCells counts={total.counts} />
                <RateCell rate={total.rates.withoutExcused} />
                <RateCell rate={total.rates.withExcused} />
                <td className="px-2 py-2.5" />
              </tr>
            </Table>
          )}
        </Section>
      )}

      {unit && (
        <>
          <Section title={unit.title} description={RATES_NOTE}>
            <div className="mb-3">
              <RatePair rates={unit.rates} />
            </div>
            <StatusCountBadges counts={unit.counts} />
          </Section>

          <Section
            title="غياب متكرّر"
            description={
              unit.repeated.enough
                ? `من غاب دون عذر عن آخر 3 اجتماعات أسبوعية للوحدة سُجّل فيها الحضور: ${unit.repeated.meetings.map(formatDay).join("، ")}. لا تُرسَل أيّ رسالة.`
                : "من غاب دون عذر عن آخر 3 اجتماعات أسبوعية للوحدة سُجّل فيها الحضور. لا تُرسَل أيّ رسالة."
            }
          >
            {!unit.repeated.enough ? (
              <Empty>لم يُسجَّل الحضور بعد في 3 اجتماعات أسبوعية لهذه الوحدة.</Empty>
            ) : unit.repeated.members.length === 0 ? (
              <Empty>لا أحد.</Empty>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {unit.repeated.members.map((m) => (
                  <li key={m.id} className="rounded-xl bg-danger-soft px-3 py-2 text-sm">
                    {m.open ? (
                      <Link href={memberHref(m.id)} className={linkClass}>
                        {m.fullName}
                      </Link>
                    ) : (
                      <span className="font-semibold text-brand-ink">{m.fullName}</span>
                    )}
                    <span className="ms-2 text-xs text-brand-ink/60" dir="ltr">
                      {m.memberCode}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="الأعضاء" description="من سُجّل له حضور تحت هذه الوحدة في الفترة، وأعضاؤها الحاليون ولو لم يُسجَّل لهم شيء.">
            {unit.lines.length === 0 ? (
              <Empty>لا أعضاء ولا حضور في هذه الفترة.</Empty>
            ) : (
              <Table head={["العضو", "المجموعة", ...statusHeads, ...RATE_HEADS]}>
                {unit.lines.map((l) => (
                  <tr key={l.id} className={l.inUnit ? undefined : "opacity-70"}>
                    <td className="px-2 py-2.5">
                      {l.open ? (
                        <Link href={memberHref(l.id)} className={linkClass}>
                          {l.fullName}
                        </Link>
                      ) : (
                        <span className="font-semibold text-brand-ink">{l.fullName}</span>
                      )}
                      <span className="ms-2 text-xs text-brand-ink/60" dir="ltr">
                        {l.memberCode}
                      </span>
                      {!l.inUnit && (
                        <span className="ms-2">
                          <Badge tone="gray">لم يعد في الوحدة</Badge>
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-2.5 text-brand-ink/70">{l.groups.join("، ") || <span className="text-brand-ink/60">—</span>}</td>
                    <CountCells counts={l.counts} />
                    <RateCell rate={l.rates.withoutExcused} />
                    <RateCell rate={l.rates.withExcused} />
                  </tr>
                ))}
              </Table>
            )}
          </Section>
        </>
      )}
    </div>
  );
}
