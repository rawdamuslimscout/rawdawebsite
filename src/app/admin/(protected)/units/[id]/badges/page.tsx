import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getUnitBadgeRecord } from "@/modules/registry";
import { formatDay } from "@/modules/registry/labels";
import { load } from "../../../_registry/load";
import { Badge, Empty, PageHeader, Section, Table } from "../../../_registry/ui";

export const dynamic = "force-dynamic";

/**
 * «سجلّ التقدّم الشخصي» (08 §6; the guides ask the unit leader to keep it):
 * one line per member of the unit now, with their badges in progress and
 * since when, those earned and whether presented. For whoever reads the
 * unit's members; printable from the browser.
 */
export default async function UnitBadgeRecordPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireActor();
  const { id } = await params;
  const { unit, guide, today, lines } = await load(() => getUnitBadgeRecord(actor, id));

  return (
    <div>
      <PageHeader
        title={`سجلّ التقدّم الشخصي: ${unit.title}`}
        back={{ href: `/admin/units/${unit.id}`, label: unit.title }}
        subtitle={
          <>
            {guide ? `دليل الوحدة: ${guide.titleAr}` : "لا دليل شارات للوحدة"} · حتى <span dir="ltr">{formatDay(today)}</span>
          </>
        }
      />

      <Section title={`الأعضاء (${lines.length})`} description="الشارات المحذوفة لا تظهر. «متأخّرة»: تجاوزت مدّة الدليل دون الحصول عليها.">
        {lines.length === 0 ? (
          <Empty>لا أعضاء في الوحدة الآن.</Empty>
        ) : (
          <Table head={["العضو", "قيد العمل", "المكتسبة", "بانتظار التسليم"]}>
            {lines.map((m) => {
              const waiting = m.earned.filter((e) => !e.presented);
              return (
                <tr key={m.id} className="align-top">
                  <td className="px-2 py-2.5">
                    <Link href={`/admin/members/${m.id}/badges`} className="font-semibold text-brand-ink hover:text-brand-turquoise-dark hover:underline">
                      {m.fullName}
                    </Link>
                    <div className="text-xs text-brand-ink/50" dir="ltr">
                      {m.memberCode}
                    </div>
                  </td>
                  <td className="px-2 py-2.5">
                    {m.inProgress.length === 0 ? (
                      <span className="text-brand-ink/40">—</span>
                    ) : (
                      <ul className="space-y-1">
                        {m.inProgress.map((b) => (
                          <li key={b.id}>
                            {b.nameAr}{" "}
                            <span className="text-xs text-brand-ink/55">
                              منذ <span dir="ltr">{formatDay(b.chosenOn)}</span>
                            </span>{" "}
                            {b.overdue && <Badge tone="amber">متأخّرة</Badge>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                  <td className="px-2 py-2.5">
                    {m.earned.length === 0 ? (
                      <span className="text-brand-ink/40">—</span>
                    ) : (
                      <ul className="space-y-1">
                        {m.earned.map((b) => (
                          <li key={b.id}>
                            {b.nameAr}{" "}
                            <span className="text-xs text-brand-ink/55" dir="ltr">
                              {formatDay(b.earnedOn)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                  <td className="px-2 py-2.5">{waiting.length ? waiting.map((b) => b.nameAr).join("، ") : <span className="text-brand-ink/40">—</span>}</td>
                </tr>
              );
            })}
          </Table>
        )}
      </Section>
    </div>
  );
}
