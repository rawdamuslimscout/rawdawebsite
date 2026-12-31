import Link from "next/link";
import { Award, BarChart3, BellRing, Building2, CalendarCheck, CheckCircle2, ChevronLeft, CircleUser, ClipboardList, Globe, KeyRound, Mail, NotebookPen, ShieldCheck, SlidersHorizontal, Tent, Users, Wallet, Workflow } from "lucide-react";
import { requireActor } from "@/lib/session";
import { countBadgeFollowUp, countEquipment, countFunds, countLetters, countMeetings, countNewJoinApplications, countRepeatedAbsences, countWaitingOfficeAccess, getWorkspace } from "@/modules/registry";
import { load } from "./_registry/load";

export const dynamic = "force-dynamic";

type CardData = {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  count?: number | null;
};

/** Something waiting for this user: the number first, then what it is. One row of a single list. */
function AttentionRow({ href, icon: Icon, title, description, count }: CardData) {
  return (
    <li>
      <Link href={href} className="group flex items-center gap-3.5 px-4 py-3.5 transition-colors hover:bg-warn-soft/60 sm:px-5">
        <span className="flex h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-warn-line bg-warn-soft px-2 text-lg font-bold text-warn">
          {count}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-[0.95rem] font-semibold text-brand-ink">
            <Icon className="h-4 w-4 shrink-0 text-warn" />
            {title}
          </span>
          <span className="mt-0.5 block text-xs leading-5 text-brand-ink/65">{description}</span>
        </span>
        <ChevronLeft className="h-5 w-5 shrink-0 text-brand-ink/35 transition group-hover:-translate-x-0.5 group-hover:text-warn" aria-hidden="true" />
      </Link>
    </li>
  );
}

/** A section of the portal. */
function Tile({ href, icon: Icon, title, description, count }: CardData) {
  return (
    <Link
      href={href}
      className="sheet group flex items-start gap-3.5 p-4 transition hover:border-brand-purple/35 hover:shadow-pop"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-purple-tint text-brand-purple transition-colors group-hover:bg-primary group-hover:text-white">
        <Icon className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className="text-[0.95rem] font-bold text-brand-ink">{title}</span>
          {typeof count === "number" && (
            <span className="shrink-0 rounded-full bg-brand-purple-tint px-2.5 py-0.5 text-xs font-bold text-brand-purple">{count}</span>
          )}
        </span>
        <span className="mt-0.5 block text-xs leading-5 text-brand-ink/65">{description}</span>
      </span>
    </Link>
  );
}

/** The sections in the menu's own order and names, so the home page and the rail teach the same map. */
const GROUPS: { label: string; hrefs: string[] }[] = [
  { label: "السجلّ والأنشطة", hrefs: ["/admin/members", "/admin/applications", "/admin/scouting-activities", "/admin/badges", "/admin/courses", "/admin/reports"] },
  { label: "الأمانات", hrefs: ["/admin/letters", "/admin/meetings", "/admin/funds", "/admin/equipment"] },
  { label: "التنظيم والاستمارة", hrefs: ["/admin/units", "/admin/positions", "/admin/profile-config"] },
  { label: "الحسابات والصلاحيات", hrefs: ["/admin/users", "/admin/roles", "/admin/offices"] },
  { label: "حسابي والموقع", hrefs: ["/admin/me", "/admin/site"] },
];

const todayLabel = () =>
  new Intl.DateTimeFormat("ar-LB-u-nu-latn", { timeZone: "Asia/Beirut", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date());

/**
 * The admin home: every signed-in user lands here. First what waits for them
 * (only what their roles reach, and only when there is something), then the
 * sections their roles open (a member without roles sees their own account).
 * The public site's content has its own page since 15b (/admin/site).
 */
export default async function AdminHome() {
  const actor = await requireActor();
  const [workspace, repeatedAbsences, badgeFollowUp, newApplications, waitingAccess, letters, meetings, funds, equipment] = await Promise.all([
    load(() => getWorkspace(actor)),
    load(() => countRepeatedAbsences(actor)),
    load(() => countBadgeFollowUp(actor)),
    load(() => countNewJoinApplications(actor)),
    load(() => countWaitingOfficeAccess(actor)),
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
  // What waits for this user (a number) and the sections (no number, or the members' count).
  const attention = registryCards.filter((c) => typeof c.count === "number" && c.href !== "/admin/members");
  const tiles: CardData[] = [
    ...registryCards.filter((c) => !attention.includes(c)),
    ...(can.badges ? [{ href: "/admin/badges", icon: Award, title: "دليل الشارات", description: "شارات الهواية: أسماؤها وصورها ومتطلباتها" }] : []),
    {
      href: "/admin/me",
      icon: CircleUser,
      title: "حسابي",
      description: workspace.hasMemberRecord ? "بياناتي في السجلّ، وحداتي ومهامّي، وكلمة المرور" : "بيانات الحساب وكلمة المرور",
    },
    ...(can.site ? [{ href: "/admin/site", icon: Globe, title: "محتوى الموقع العامّ", description: "الأخبار والأنشطة والصور وكلّ ما يظهر للزوّار" }] : []),
  ];
  const onlyAccount = registryCards.length === 0 && !can.site;

  const grouped = GROUPS.map((g) => ({ label: g.label, tiles: g.hrefs.flatMap((href) => tiles.filter((t) => t.href === href)) })).filter((g) => g.tiles.length);
  const leftover = tiles.filter((t) => !GROUPS.some((g) => g.hrefs.includes(t.href)));
  if (leftover.length) grouped.push({ label: "أقسام أخرى", tiles: leftover });

  return (
    <div>
      <header>
        <p className="text-sm font-semibold text-brand-turquoise-dark">{todayLabel()}</p>
        <h1 className="mt-1 font-display text-[1.75rem] font-bold leading-tight text-brand-ink sm:text-[2.1rem]">أهلًا، {workspace.displayName}</h1>
        {!onlyAccount && <p className="mt-1.5 max-w-2xl text-sm leading-7 text-brand-ink/70">ما ينتظرك أوّلًا، ثمّ الأقسام التي تفتحها لك مهامّك في الفوج.</p>}
      </header>

      {!onlyAccount && (
        <section aria-labelledby="attention-title" className="mt-7">
          <h2 id="attention-title" className="flex items-center gap-2 text-[1.0625rem] font-bold text-brand-ink">
            <BellRing className="h-5 w-5 text-warn" aria-hidden="true" />
            ينتظرك
            {attention.length > 0 && <span className="rounded-full bg-warn-soft px-2 py-0.5 text-xs font-bold text-warn">{attention.length}</span>}
          </h2>
          {attention.length ? (
            <ul className="sheet mt-3 divide-y divide-brand-ink/10 overflow-hidden lg:max-w-4xl">
              {attention.map((c) => (
                <AttentionRow key={c.title} {...c} />
              ))}
            </ul>
          ) : (
            <p className="mt-3 flex items-center gap-2.5 rounded-2xl border border-ok-line bg-ok-soft px-4 py-3.5 text-sm font-medium text-ok lg:max-w-4xl">
              <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
              لا شيء ينتظرك الآن.
            </p>
          )}
        </section>
      )}

      {grouped.map((g, i) => (
        <section key={g.label} aria-labelledby={`group-${i}`} className={i === 0 ? "mt-9" : "mt-7"}>
          <h2 id={`group-${i}`} className="text-sm font-bold text-brand-ink/70">
            {g.label}
          </h2>
          <div className="mt-2.5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {g.tiles.map((c) => (
              <Tile key={c.href + c.title} {...c} />
            ))}
          </div>
        </section>
      ))}

      {onlyAccount && (
        <p className="sheet mt-6 max-w-2xl p-4 text-sm leading-7 text-brand-ink/75">
          لا توجد لحسابك مهامّ إدارية في الفوج. إن كنت قائدًا أو مسؤولًا وتحتاج إلى أحد الأقسام، اطلب من أمين سرّ الفوج منحك
          الدور المناسب.
        </p>
      )}
    </div>
  );
}
