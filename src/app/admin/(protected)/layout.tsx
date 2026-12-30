import { redirect } from "next/navigation";
import { getSessionUserId } from "@/lib/session";
import { LOGIN_PATH } from "@/lib/session-constants";
import { resourceGroups, resourceRegistry } from "@/lib/admin-resources";
import { getWorkspace } from "@/modules/registry";
import { Suspense } from "react";
import ToastProvider from "./ToastProvider";
import NavProgress from "./NavProgress";
import AdminNav, { type NavSection } from "./AdminNav";
import SkipLink from "@/components/layout/SkipLink";
import MisShell, { readDisplayPrefs } from "@/app/_mis/shell";

export const metadata = { robots: { index: false, follow: false } };

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const userId = await getSessionUserId();

  if (!userId) {
    redirect(LOGIN_PATH);
  }

  // The sections are listed only when the user's roles allow them; every page
  // and action checks the permission again on its own.
  // Null only if the account was deactivated a moment ago: back to the login page.
  const workspace = await getWorkspace({ userId }).catch(() => null);
  if (!workspace) redirect(LOGIN_PATH);
  const { sections: can } = workspace;

  const sections: NavSection[] = [
    {
      key: "main",
      links: [
        { href: "/admin", label: "الرئيسية", icon: "home" },
        { href: "/admin/me", label: "حسابي", icon: "me" },
      ],
    },
    {
      key: "registry",
      label: "السجلّ والأنشطة",
      links: [
        ...(can.members ? [{ href: "/admin/members", label: "الأعضاء", icon: "members" as const }] : []),
        // Online join applications (increment 9a).
        ...(can.applications ? [{ href: "/admin/applications", label: "طلبات الانتساب", icon: "applications" as const }] : []),
        // Not /admin/activities: that is the public website's «نشاطاتنا» editor.
        ...(can.activities ? [{ href: "/admin/scouting-activities", label: "الأنشطة والحضور", icon: "activities" as const }] : []),
        ...(can.badges ? [{ href: "/admin/badges", label: "دليل الشارات", icon: "badges" as const }] : []),
        ...(can.courses ? [{ href: "/admin/courses", label: "الدورات والدراسات", icon: "courses" as const }] : []),
        // Reports and downloads (increment 10a).
        ...(can.reports ? [{ href: "/admin/reports", label: "التقارير", icon: "reports" as const }] : []),
      ],
    },
    {
      key: "offices",
      label: "الأمانات",
      links: [
        // The secretariat's letters (increment 12b1) and the councils' minutes (12b2).
        ...(can.letters ? [{ href: "/admin/letters", label: "الصادر والوارد", icon: "letters" as const }] : []),
        ...(can.meetings ? [{ href: "/admin/meetings", label: "محاضر الجلسات", icon: "meetings" as const }] : []),
        // The treasury's funds (increment 12c1) and the quartermasters' stores (12d).
        ...(can.funds ? [{ href: "/admin/funds", label: "الصناديق", icon: "funds" as const }] : []),
        ...(can.equipment ? [{ href: "/admin/equipment", label: "التجهيزات", icon: "equipment" as const }] : []),
      ],
    },
    {
      key: "structure",
      label: "التنظيم والاستمارة",
      links: [
        ...(can.units ? [{ href: "/admin/units", label: "الوحدات والمجموعات", icon: "units" as const }] : []),
        ...(can.positions ? [{ href: "/admin/positions", label: "المهامّ والمراحل", icon: "positions" as const }] : []),
        ...(can.profileConfig ? [{ href: "/admin/profile-config", label: "استمارة الملف", icon: "form" as const }] : []),
      ],
    },
    {
      key: "accounts",
      label: "الحسابات والصلاحيات",
      links: [
        ...(can.users ? [{ href: "/admin/users", label: "الحسابات", icon: "users" as const }] : []),
        ...(can.roles ? [{ href: "/admin/roles", label: "الأدوار", icon: "roles" as const }] : []),
        // What each level's leader lets its offices do (increment 12a).
        ...(can.offices ? [{ href: "/admin/offices", label: "صلاحيات المهامّ", icon: "offices" as const }] : []),
      ],
    },
  ];
  // The public site's content: one folding block, so the portal's own work comes first.
  if (can.site) {
    sections.push({
      key: "site",
      label: "محتوى الموقع العامّ",
      collapsible: true,
      links: [
        { href: "/admin/site", label: "كلّ المحتوى", icon: "site" },
        { href: "/admin/site-settings", label: "إعدادات الموقع العامة", icon: "settings" },
      ],
      sub: Object.entries(resourceGroups).map(([key, label]) => ({
        label,
        links: Object.values(resourceRegistry)
          .filter((r) => r.group === key && !r.navHidden)
          .map((r) => ({ href: `/admin/${r.key}`, label: r.label, icon: "page" as const })),
      })),
    });
  }

  const display = await readDisplayPrefs();

  return (
    <MisShell className="overflow-x-clip">
      <ToastProvider>
        <SkipLink />
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        <div className="flex min-h-screen w-full flex-col md:flex-row">
          {/* Not printed: a report prints without the menu (increment 10a). */}
          <div className="contents print:hidden">
            <AdminNav sections={sections} userName={workspace.displayName} canSearchMembers={can.members} display={display} />
          </div>

          {/* On phones the page ends above the bottom bar. */}
          <main
            id="main-content"
            tabIndex={-1}
            className="min-w-0 flex-1 px-4 pb-28 pt-5 outline-none sm:px-6 sm:pt-6 md:pb-12 lg:px-10 lg:pt-9 print:p-0"
          >
            <div className="mx-auto w-full max-w-[1320px]">{children}</div>
          </main>
        </div>
      </ToastProvider>
    </MisShell>
  );
}
