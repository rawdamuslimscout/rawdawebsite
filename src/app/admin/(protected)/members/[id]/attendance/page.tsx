import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getMemberAttendanceScreen } from "@/modules/registry";
import { ACTIVITY_LEVEL_LABELS, ATTENDANCE_STATUS_LABELS, formatDay } from "@/modules/registry/labels";
import { load } from "../../../_registry/load";
import { Badge, Empty, MemberTabs, PageHeader, Section, Table } from "../../../_registry/ui";

export const dynamic = "force-dynamic";

type Status = keyof typeof ATTENDANCE_STATUS_LABELS;
const STATUSES = Object.keys(ATTENDANCE_STATUS_LABELS) as Status[];
const TONE: Record<Status, "green" | "amber" | "red" | "gray"> = { PRESENT: "green", LATE: "amber", ABSENT: "red", EXCUSED: "gray" };

/**
 * A member's attendance (increment 7a): every row of their file, newest
 * first, with the unit and group it was recorded under. General data, like
 * the record; a note shows only to those who may record the row or read the
 * member's personal data. Removed rows stay listed, struck through.
 */
export default async function MemberAttendancePage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  const { member, counts, rows, can } = await load(() => getMemberAttendanceScreen(actor, id));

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

      <Section title="الحضور" description="كلّ يوم نشاط سُجّلت فيه حالة العضو، والوحدة والمجموعة اللتان سُجّل تحتهما.">
        <div className="mb-4 flex flex-wrap gap-2">
          {STATUSES.map((s) => (
            <Badge key={s} tone={TONE[s]}>
              {ATTENDANCE_STATUS_LABELS[s]}: {counts[s]}
            </Badge>
          ))}
        </div>
        {rows.length === 0 ? (
          <Empty>لم يُسجَّل للعضو حضور بعد.</Empty>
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
