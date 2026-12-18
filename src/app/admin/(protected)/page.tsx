import Link from "next/link";
import { ArrowLeft, Award, BarChart3, Building2, CalendarCheck, CircleUser, ClipboardList, FileX2, KeyRound, HeartPulse, Mail, NotebookPen, Settings, ShieldCheck, SlidersHorizontal, Tent, Users, Wallet, Workflow } from "lucide-react";
import { resourceGroups, resourceRegistry } from "@/lib/admin-resources";
import { getContentCounts } from "@/lib/admin-dashboard";
import { requireActor } from "@/lib/session";
import { countBadgeFollowUp, countEquipment, countFunds, countHealthEdits, countLetters, countMeetings, countNewJoinApplications, countRepeatedAbsences, countWaitingOfficeAccess, getWorkspace } from "@/modules/registry";
import { load } from "./_registry/load";

export const dynamic = "force-dynamic";

function Card({
  href,
  icon: Icon,
  title,
  description,
  count,
}: {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  count?: number | null;
}) {
  return (
    <Link
      href={href}
      className="flex items-center justify-between gap-3 rounded-2xl border border-brand-purple/10 bg-white p-5 shadow-sm transition-shadow hover:shadow-md"
    >
      <span className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-purple-tint text-brand-purple">
          <Icon className="h-5 w-5" />
        </span>
        <span>
          <span className="block font-display text-base font-semibold text-brand-ink">{title}</span>
          <span className="block text-xs leading-5 text-brand-ink/55">{description}</span>
        </span>
      </span>
      {typeof count === "number" ? (
        <span className="shrink-0 rounded-full bg-brand-purple-tint px-2.5 py-1 text-xs font-bold text-brand-purple">{count}</span>
      ) : (
        <ArrowLeft className="h-4 w-4 shrink-0 text-brand-ink/30" />
      )}
    </Link>
  );
}

/**
 * The admin home: every signed-in user lands here and sees only the sections
 * their roles open (a member without roles sees their own account).
 */
export default async function AdminHome() {
  const actor = await requireActor();
  const [workspace, contentCounts, repeatedAbsences, badgeFollowUp, newApplications, waitingAccess, healthEdits, letters, meetings, funds, equipment] = await Promise.all([
    load(() => getWorkspace(actor)),
    getContentCounts(),
    load(() => countRepeatedAbsences(actor)),
    load(() => countBadgeFollowUp(actor)),
    load(() => countNewJoinApplications(actor)),
    load(() => countWaitingOfficeAccess(actor)),
    load(() => countHealthEdits(actor)),
    load(() => countLetters(actor)),
    load(() => countMeetings(actor)),
    load(() => countFunds(actor)),
    load(() => countEquipment(actor)),
  ]);
  const badgesToFollow = badgeFollowUp ? badgeFollowUp.overdue + badgeFollowUp.late : 0;
  const can = workspace.sections;
  const registryCards = [
    can.members && { href: "/admin/members", icon: Users, title: "الأعضاء", description: "البحث في السجلّ، الملفّات، الانتساب والتكليفات", count: workspace.currentMembers },
    // New join applications nobody has taken yet (increment 9a), with how long the oldest has waited.
    !!newApplications?.count && {
      href: "/admin/applications?filter=NEW",
      icon: ClipboardList,
      title: "طلبات انتساب جديدة",
      description:
        newApplications.oldestDays > 0
          ? `لم يستلمها أحد بعد. أقدمها منذ ${newApplications.oldestDays === 1 ? "يوم" : newApplications.oldestDays === 2 ? "يومين" : `${newApplications.oldestDays} أيّام`}`
          : "لم يستلمها أحد بعد",
      count: newApplications.count,
    },
    can.applications && { href: "/admin/applications", icon: ClipboardList, title: "طلبات الانتساب", description: "الطلبات الواردة من الموقع، متابعتها، وفتح النموذج أو إغلاقه" },
    // Health edits waiting for the troop secretary, and a unit secretary's refused ones (increment 12a2).
    !!healthEdits?.toDecide && {
      href: "/admin/health-edits",
      icon: HeartPulse,
      title: "تعديلات صحية تنتظر موافقتك",
      description: "اقترحها أمناء سرّ الوحدات، ولا تسري قبل موافقتك",
      count: healthEdits.toDecide,
    },
    !!healthEdits?.refused && {
      href: "/admin/health-edits",
      icon: HeartPulse,
      title: "تعديلات صحية رُفضت",
      description: "اقترحتها أنت، ولم يُقترح بعدها تعديل آخر. السبب في الملفّ الصحي للعضو",
      count: healthEdits.refused,
    },
    // Letters from other levels to number, and those waiting for a decision (increment 12b1).
    !!letters?.toRecord && {
      href: "/admin/letters",
      icon: Mail,
      title: "كتب تنتظر التسجيل في الوارد",
      description: "أرسلتها إليك جهات أخرى في الفوج، ولم تأخذ رقم وارد بعد",
      count: letters.toRecord,
    },
    !!letters?.toDecide && {
      href: "/admin/letters",
      icon: Mail,
      title: "كتب واردة تنتظر القرار",
      description: "لم يُسجَّل لها قرار بعد: موافقة أو رفض أو للعلم",
      count: letters.toDecide,
    },
    can.letters && { href: "/admin/letters", icon: Mail, title: "الصادر والوارد", description: "سجلّ الكتب المرسَلة والمستلَمة وملفّاتها" },
    // What the secretary left to follow up in the minutes (increment 12b2).
    !!meetings?.late && {
      href: "/admin/meetings",
      icon: NotebookPen,
      title: "تكليفات ومقرّرات متأخّرة",
      description: "مضى موعدها ولم يُسجَّل تنفيذها. تجدها في «المتابعة»",
      count: meetings.late,
    },
    can.meetings && { href: "/admin/meetings", icon: NotebookPen, title: "محاضر الجلسات", description: "الدعوات إلى الجلسات، ومحاضرها، ومتابعة مقرّراتها وتكليفاتها" },
    // The units' and groups' funds the troop's treasurer has not audited for three months (increment 12c1).
    !!funds?.toAudit && {
      href: "/admin/funds",
      icon: Wallet,
      title: "صناديق تنتظر التدقيق",
      description: "فيها قيود لم تُدقَّق منذ أكثر من ثلاثة أشهر",
      count: funds.toAudit,
    },
    // Money handed over by another fund, waiting for this treasurer to count and receive it (increment 12c2).
    !!funds?.toReceive && {
      href: "/admin/funds",
      icon: Wallet,
      title: "تسليمات للاستلام",
      description: "سلّمها صندوق آخر ولم تُستلم بعد. تجدها في صفحة الصندوق",
      count: funds.toReceive,
    },
    can.funds && { href: "/admin/funds", icon: Wallet, title: "الصناديق", description: "سجلّ الصندوق بالدولار والليرة، الفواتير، تقرير الشهر والبيان السنوي" },
    // Loans past their day in the stores this quartermaster keeps (increment 12d).
    !!equipment?.overdue && {
      href: "/admin/equipment",
      icon: Tent,
      title: "إعارات متأخرة",
      description: "تجاوزت موعد إرجاعها ولم يرجع كلّ ما فيها",
      count: equipment.overdue,
    },
    can.equipment && { href: "/admin/equipment", icon: Tent, title: "التجهيزات", description: "المخزن وأصنافه وحالاتها، الإعارة، والجرد الشهري" },
    can.activities && { href: "/admin/scouting-activities", icon: CalendarCheck, title: "الأنشطة والحضور", description: "الأنشطة، وتسجيل الحضور يومًا بيوم" },
    can.activities &&
      !!repeatedAbsences && {
        href: "/admin/scouting-activities/summary",
        icon: CalendarCheck,
        title: "غياب متكرّر",
        description: "أعضاء غابوا دون عذر عن آخر 3 اجتماعات لوحدتهم",
        count: repeatedAbsences,
      },
    !!badgesToFollow && {
      href: "/admin/badges/follow-up",
      icon: Award,
      title: "متابعة الشارات",
      description: "شارات تجاوزت مدّة الدليل، أو تأخّر تسليمها أكثر من شهر",
      count: badgesToFollow,
    },
    can.units && { href: "/admin/units", icon: Building2, title: "الوحدات والمجموعات", description: "مجموعات كلّ وحدة، مهامّها الخاصة ومن يشغلها" },
    can.positions && { href: "/admin/positions", icon: Workflow, title: "المهامّ والمراحل", description: "قائمة المهامّ على مستوى الفوج ومصطلحات المراحل" },
    can.reports && { href: "/admin/reports", icon: BarChart3, title: "التقارير", description: "إحصاءات الفوج وقوائم المتابعة، للطباعة أو التنزيل" },
    can.profileConfig && { href: "/admin/profile-config", icon: Workflow, title: "استمارة الملف", description: "الحقول المطلوبة، الحقول والأقسام الإضافية، النشر" },
    can.documentRetention && { href: "/admin/documents", icon: FileX2, title: "إتلاف الوثائق الطبية", description: "وثائق انتهت مدّة حفظها بعد انتهاء العضوية" },
    // Appointments whose access someone has to confirm (increment 12a).
    !!waitingAccess && {
      href: "/admin/users",
      icon: KeyRound,
      title: "صلاحيات بانتظار التأكيد",
      description: "مهامّ كُلّف بها أصحابها، ولم تسرِ صلاحياتها في البوابة بعد",
      count: waitingAccess,
    },
    can.users && { href: "/admin/users", icon: KeyRound, title: "الحسابات", description: "إنشاء الحسابات، روابط التفعيل، منح الأدوار" },
    can.roles && { href: "/admin/roles", icon: ShieldCheck, title: "الأدوار", description: "الأدوار وصلاحيات كلّ منها" },
    can.offices && { href: "/admin/offices", icon: SlidersHorizontal, title: "صلاحيات المهامّ", description: "ما يستطيعه كلّ صاحب مهمّة في مستواك" },
  ].filter((c): c is Exclude<typeof c, false> => Boolean(c));
  const entries = Object.values(resourceRegistry).filter((r) => !r.navHidden);

  return (
    <div>
      <h1 className="font-display text-2xl font-bold text-brand-ink">أهلًا، {workspace.displayName}</h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-brand-ink/65">
        تظهر لك هنا الأقسام التي تسمح بها أدوارك في الفوج.
      </p>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card
          href="/admin/me"
          icon={CircleUser}
          title="حسابي"
          description={workspace.hasMemberRecord ? "بياناتي في السجلّ، وحداتي ومهامّي، وكلمة المرور" : "بيانات الحساب وكلمة المرور"}
        />
        {registryCards.map((c) => (
          <Card key={c.title} {...c} />
        ))}
        {can.badges && <Card href="/admin/badges" icon={Award} title="دليل الشارات" description="شارات الهواية: أسماؤها وصورها ومتطلباتها" />}
      </div>

      {registryCards.length === 0 && !contentCounts && (
        <p className="mt-6 max-w-2xl rounded-xl bg-white p-4 text-sm leading-7 text-brand-ink/70 shadow-sm">
          لا توجد لحسابك أدوار إدارية في الفوج. إن كنت قائدًا أو مسؤولًا وتحتاج إلى أحد الأقسام، اطلب من مسؤول الحسابات منحك
          الدور المناسب.
        </p>
      )}

      {contentCounts && (
        <>
          <h2 className="mt-10 font-display text-xl font-bold text-brand-ink">محتوى الموقع العامّ</h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-brand-ink/65">
            كلّ بطاقة تذكر لك أين يظهر هذا المحتوى في الموقع، والتغييرات تظهر مباشرة بعد الحفظ.
          </p>
          {[...contentCounts.values()].length > 0 && [...contentCounts.values()].every((c) => c === null) && (
            <p className="mt-6 rounded-xl bg-red-50 p-4 text-sm leading-6 text-red-700">
              تعذّر الاتصال بقاعدة البيانات الآن. حدّث الصفحة بعد قليل، وإن استمرت المشكلة تواصل مع المطوّر.
            </p>
          )}
          <div className="mt-4">
            <Card href="/admin/site-settings" icon={Settings} title="إعدادات الموقع العامة" description="اسم الفوج، رقم الهاتف، العنوان، رابط إنستغرام، صور «عن الفوج»" />
          </div>
          {Object.entries(resourceGroups).map(([groupKey, groupLabel]) => {
            const items = entries.filter((r) => r.group === groupKey);
            if (items.length === 0) return null;
            return (
              <section key={groupKey} className="mt-8">
                <h3 className="font-display text-lg font-bold text-brand-purple">{groupLabel}</h3>
                <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {items.map((r) => {
                    const count = contentCounts.get(r.key);
                    return (
                      <Link
                        key={r.key}
                        href={`/admin/${r.key}`}
                        className="flex flex-col rounded-2xl border border-brand-purple/10 bg-white p-5 shadow-sm transition-shadow hover:shadow-md"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="font-display text-base font-semibold text-brand-ink">{r.label}</h4>
                          {typeof count === "number" && (
                            <span className="shrink-0 rounded-full bg-brand-purple-tint px-2.5 py-1 text-xs font-bold text-brand-purple">
                              {count}
                            </span>
                          )}
                        </div>
                        <p className="mt-2 text-xs leading-5 text-brand-ink/55">{r.description}</p>
                      </Link>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}
