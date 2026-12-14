import Link from "next/link";
import { requireActor } from "@/lib/session";
import { getBadgeFollowUpScreen } from "@/modules/registry";
import { formatDay } from "@/modules/registry/labels";
import { load } from "../../_registry/load";
import { ActionForm } from "../../_registry/forms";
import { Badge, Empty, Field, FieldGrid, inputClass, PageHeader, Section, Table, todayInBeirut } from "../../_registry/ui";
import { reminderText } from "../parts";
import { presentBadgesAction } from "../progress-actions";

export const dynamic = "force-dynamic";

const daysSince = (from: Date | null, today: Date) => (from ? Math.round((today.getTime() - from.getTime()) / 86_400_000) : 0);

/**
 * «متابعة الشارات» (08 §7): for whoever gives badges, among their members.
 * Badges chosen longer ago than the guide's delay and not earned (the guide
 * asks the leader to encourage, involve the parents or simplify; the system
 * sends nothing), and badges earned and not yet presented, with their
 * presentation recorded for several members at one occasion.
 */
export default async function BadgeFollowUpPage() {
  const actor = await requireActor();
  const { today, overdue, awaiting } = await load(() => getBadgeFollowUpScreen(actor));

  return (
    <div>
      <PageHeader
        title="متابعة الشارات"
        back={{ href: "/admin/badges", label: "دليل الشارات" }}
        subtitle="شارات تجاوزت مدّة الدليل دون الحصول عليها، وشارات مكتسبة لم تُسلَّم بعد، بين الأعضاء الذين تمنحهم الشارات."
      />

      <Section
        title={`بانتظار التسليم (${awaiting.length})`}
        description="تُسلَّم الشارة وشهادتها في مناسبة خلال شهر من الحصول عليها. اختر ما سُلِّم في المناسبة نفسها وسجّله مرّة واحدة."
      >
        {awaiting.length === 0 ? (
          <Empty>لا شارات بانتظار التسليم.</Empty>
        ) : (
          <ActionForm action={presentBadgesAction} submitLabel="تسجيل التسليم" success="سُجّل التسليم.">
            <Table head={["", "العضو", "الوحدة", "الشارة", "حصل عليها في", ""]}>
              {awaiting.map((r) => (
                <tr key={r.id}>
                  <td className="px-2 py-2.5">
                    <input type="checkbox" name="memberBadgeIds" value={r.id} aria-label={`${r.member.fullName}: ${r.badgeName}`} className="h-4 w-4 accent-brand-purple" />
                  </td>
                  <td className="px-2 py-2.5">
                    <Link href={`/admin/members/${r.member.id}/badges`} className="font-semibold text-brand-ink hover:text-brand-turquoise-dark hover:underline">
                      {r.member.fullName}
                    </Link>
                  </td>
                  <td className="px-2 py-2.5 text-brand-ink/70">{r.unitTitle ?? "—"}</td>
                  <td className="px-2 py-2.5">{r.badgeName}</td>
                  <td className="whitespace-nowrap px-2 py-2.5" dir="ltr">
                    {formatDay(r.earnedOn)}
                  </td>
                  <td className="px-2 py-2.5">{r.late ? <Badge tone="red">تأخّر التسليم</Badge> : null}</td>
                </tr>
              ))}
            </Table>
            <FieldGrid>
              <Field label="تاريخ التسليم">
                <input name="presentedOn" type="date" required max={todayInBeirut()} defaultValue={todayInBeirut()} className={inputClass} />
              </Field>
              <Field label="المناسبة (اختيارية)">
                <input name="presentedAt" maxLength={200} className={inputClass} />
              </Field>
            </FieldGrid>
          </ActionForm>
        )}
      </Section>

      <Section
        title={`تجاوزت مدّة الدليل (${overdue.length})`}
        description="شارات اختارها الأعضاء منذ أكثر من مدّة الدليل (شهران ونصف للجراميز والكشافة، شهران للمتقدّم والجوّالة) ولم يحصلوا عليها. يطلب الدليل من القائد التشجيع، أو إشراك الأهل، أو تبسيط بعض المتطلبات."
      >
        {overdue.length === 0 ? (
          <Empty>لا شارات متأخّرة.</Empty>
        ) : (
          <Table head={["العضو", "الوحدة", "الشارة", "اختارها في", "منذ", "مدّة الدليل"]}>
            {overdue.map((r) => (
              <tr key={r.id}>
                <td className="px-2 py-2.5">
                  <Link href={`/admin/members/${r.member.id}/badges`} className="font-semibold text-brand-ink hover:text-brand-turquoise-dark hover:underline">
                    {r.member.fullName}
                  </Link>
                </td>
                <td className="px-2 py-2.5 text-brand-ink/70">{r.unitTitle ?? "—"}</td>
                <td className="px-2 py-2.5">{r.badgeName}</td>
                <td className="whitespace-nowrap px-2 py-2.5" dir="ltr">
                  {formatDay(r.chosenOn)}
                </td>
                <td className="whitespace-nowrap px-2 py-2.5">{daysSince(r.chosenOn, today)} يومًا</td>
                <td className="px-2 py-2.5 text-brand-ink/70">{reminderText(r.reminderDays)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
    </div>
  );
}
