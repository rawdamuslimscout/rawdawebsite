import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getMemberAttendanceScreen } from "@/modules/registry";
import { ACTIVITY_LEVEL_LABELS, ATTENDANCE_STATUS_LABELS, formatDay } from "@/modules/registry/labels";
import { PeriodForm, RatePair, RATES_NOTE, StatusCountBadges, STATUS_TONE as TONE } from "../../../_registry/attendance-ui";
import { load } from "../../../_registry/load";
import { Badge, Empty, MemberTabs, PageHeader, Section, Table } from "../../../_registry/ui";

export const dynamic = "force-dynamic";

/**
 * A member's attendance (increments 7a, 7b): over a period (by default the
 * last 12 months), the two rates and every row of their file, newest first,
 * with the unit and group it was recorded under. General data, like the
 * record; a note shows only to those who may record the row or read the
 * member's personal data. Removed rows stay listed, struck through, and
 * never count.
 */
export default async function MemberAttendancePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const actor = await requireActor();
  const { id } = await params;
  const sp = await searchParams;
  const { member, period, counts, rates, rows, can } = await load(() => getMemberAttendanceScreen(actor, id, { from: sp.from, to: sp.to }));

  return (
    <div>
      <PageHeader
        title={member.fullName}
        back={{ href: "/admin/members", label: "الأعضاء" }}
        subtitle={
          <Badge>
            <span dir="ltr">{member.memberCode}</span>
          </Badge>
        }
      />
      <MemberTabs memberId={member.id} current="attendance" show={{ profile: can.viewProfile, health: can.viewHealth }} />

      <Section title="الحضور" description="كلّ يوم نشاط سُجّلت فيه حالة العضو في الفترة، والوحدة والمجموعة اللتان سُجّل تحتهما. الفترة الافتراضية آخر 12 شهرًا.">
        <PeriodForm period={period} />
        <div className="mb-3">
          <RatePair rates={rates} />
        </div>
        <div className="mb-2">
          <StatusCountBadges counts={counts} />
        </div>
        <p className="mb-4 text-xs leading-5 text-brand-ink/55">{RATES_NOTE}</p>
        {rows.length === 0 ? (
          <Empty>لم يُسجَّل للعضو حضور في هذه الفترة.</Empty>
        ) : (
          <Table head={["اليوم", "النشاط", "سُجّل تحت", "الحالة", "ملاحظة"]}>
            {rows.map((r) => (
              <tr key={r.id} className={r.removed ? "opacity-60" : undefined}>
                <td className="whitespace-nowrap px-2 py-2.5" dir="ltr">
                  {formatDay(r.day)}
                </td>
                <td className="px-2 py-2.5">
                  {r.activity.open ? (
                    <Link
                      href={`/admin/scouting-activities/${r.activity.id}?day=${formatDay(r.day)}`}
                      className={`font-semibold text-brand-ink hover:text-brand-turquoise-dark hover:underline ${r.removed ? "line-through" : ""}`}
                    >
                      {r.activity.title}
                    </Link>
                  ) : (
                    <span className={`font-semibold text-brand-ink ${r.removed ? "line-through" : ""}`}>{r.activity.title}</span>
                  )}
                  <span className="ms-2 text-xs text-brand-ink/55">
                    {r.activity.typeLabel} · {ACTIVITY_LEVEL_LABELS[r.activity.level]}
                  </span>
                </td>
                <td className="px-2 py-2.5 text-brand-ink/70">{[r.unitTitle, r.groupName].filter(Boolean).join(" · ") || <span className="text-brand-ink/40">—</span>}</td>
                <td className="px-2 py-2.5">
                  {r.removed ? <Badge tone="gray">محذوف</Badge> : <Badge tone={TONE[r.status]}>{ATTENDANCE_STATUS_LABELS[r.status]}</Badge>}
                </td>
                <td className="px-2 py-2.5 text-xs text-brand-ink/60">{r.note}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
    </div>
  );
}
