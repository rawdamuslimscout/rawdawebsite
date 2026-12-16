import Link from "next/link";
import { formatDay } from "@/modules/registry/labels";
import { ActionForm } from "./forms";
import { Badge } from "./ui";
import { confirmOfficeAccessAction } from "../offices/actions";

type Waiting = {
  appointmentId: string;
  title: string;
  place: string;
  startDate: Date;
  health: boolean;
  user: { id: string; displayName: string; username: string };
  member: { id: string; fullName: string } | null;
  givenByHand: boolean;
  refused: "HEALTH_GRANT_REQUIRED" | "PRIVILEGE_ESCALATION" | null;
};

/**
 * «صلاحيات بانتظار التأكيد» (12-offices.md §4): appointments whose access
 * starts only when someone who may give all of it confirms. Shown to account
 * administrators, on the accounts page and on the account itself.
 */
export function WaitingAccess({ rows, showAccount = true }: { rows: Waiting[]; showAccount?: boolean }) {
  return (
    <ul className="space-y-3">
      {rows.map((w) => (
        <li key={w.appointmentId} className="rounded-xl border border-amber-200 bg-amber-50/40 p-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge>{w.title}</Badge>
            <span className="text-brand-ink/70">{w.place}</span>
            {w.health && <Badge tone="amber">يشمل البيانات الصحية</Badge>}
            <span className="text-xs text-brand-ink/50">
              منذ <bdi dir="ltr">{formatDay(w.startDate)}</bdi>
            </span>
          </div>
          {showAccount && (
            <p className="mt-1.5 text-sm">
              {w.member ? (
                <Link href={`/admin/members/${w.member.id}`} className="font-semibold text-brand-purple hover:underline">
                  {w.member.fullName}
                </Link>
              ) : (
                "عضو خارج نطاقك"
              )}{" "}
              <span className="text-brand-ink/60">
                — الحساب:{" "}
                <Link href={`/admin/users/${w.user.id}`} className="hover:underline">
                  <bdi dir="ltr">{w.user.username}</bdi>
                </Link>
              </span>
            </p>
          )}
          {w.givenByHand && (
            <p className="mt-1.5 text-xs leading-5 text-brand-ink/65">
              الدور نفسه ممنوح لهذا الحساب يدويًّا أيضًا، ويبقى بعد انتهاء المهمّة. إن أردت أن ينتهي معها، أكّد هنا ثم اسحب الدور الممنوح يدويًّا من صفحة الحساب.
            </p>
          )}
          <div className="mt-2">
            {w.refused ? (
              <p className="text-xs leading-5 text-brand-ink/65">
                {w.refused === "HEALTH_GRANT_REQUIRED"
                  ? "يؤكّدها من يملك صلاحية منح الأدوار الصحية (مدير النظام)."
                  : "يؤكّدها من يملك كلّ صلاحيات هذه المهمّة (مدير النظام)."}
              </p>
            ) : (
              <ActionForm
                action={confirmOfficeAccessAction.bind(null, w.appointmentId)}
                submitLabel="تأكيد الصلاحيات"
                success="سرت صلاحيات المهمّة، وتنتهي معها."
                className=""
              />
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
