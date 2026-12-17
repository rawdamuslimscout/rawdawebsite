import { redirect } from "next/navigation";
import { getSessionUserId } from "@/lib/session";
import { LOGIN_PATH } from "@/lib/session-constants";
import { resourceGroups, resourceRegistry } from "@/lib/admin-resources";
import { getWorkspace } from "@/modules/registry";
import ToastProvider from "./ToastProvider";
import AdminNav, { type NavSection } from "./AdminNav";
import SkipLink from "@/components/layout/SkipLink";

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
      links: [
        { href: "/admin", label: "الرئيسية" },
        { href: "/admin/me", label: "حسابي" },
      ],
    },
    {
      label: "سجلّ الفوج",
      links: [
        ...(can.members ? [{ href: "/admin/members", label: "الأعضاء" }] : []),
        // Online join applications (increment 9a).
        ...(can.applications ? [{ href: "/admin/applications", label: "طلبات الانتساب" }] : []),
        // Health edits proposed by the units' secretaries, and the troop secretary's setting (increment 12a2).
        ...(can.healthEdits ? [{ href: "/admin/health-edits", label: "التعديلات الصحية" }] : []),
        // The secretariat's letters (increment 12b1).
        ...(can.letters ? [{ href: "/admin/letters", label: "الصادر والوارد" }] : []),
        // The councils' minutes (increment 12b2).
        ...(can.meetings ? [{ href: "/admin/meetings", label: "محاضر الجلسات" }] : []),
        // The treasury's funds (increment 12c1).
        ...(can.funds ? [{ href: "/admin/funds", label: "الصناديق" }] : []),
        // The quartermasters' stores (increment 12d).
        ...(can.equipment ? [{ href: "/admin/equipment", label: "التجهيزات" }] : []),
        ...(can.courses ? [{ href: "/admin/courses", label: "الدورات والدراسات" }] : []),
        // Not /admin/activities: that is the public website's «نشاطاتنا» editor.
        ...(can.activities ? [{ href: "/admin/scouting-activities", label: "الأنشطة والحضور" }] : []),
        ...(can.badges ? [{ href: "/admin/badges", label: "دليل الشارات" }] : []),
        ...(can.units ? [{ href: "/admin/units", label: "الوحدات والمجموعات" }] : []),
        ...(can.positions ? [{ href: "/admin/positions", label: "المهامّ والمراحل" }] : []),
        // Reports and downloads (increment 10a).
        ...(can.reports ? [{ href: "/admin/reports", label: "التقارير" }] : []),
        ...(can.profileConfig ? [{ href: "/admin/profile-config", label: "استمارة الملف" }] : []),
        ...(can.documentRetention ? [{ href: "/admin/documents", label: "إتلاف الوثائق الطبية" }] : []),
      ],
    },
    {
      label: "الحسابات والصلاحيات",
      links: [
        ...(can.users ? [{ href: "/admin/users", label: "الحسابات" }] : []),
        ...(can.roles ? [{ href: "/admin/roles", label: "الأدوار" }] : []),
        // What each level's leader lets its offices do (increment 12a).
        ...(can.offices ? [{ href: "/admin/offices", label: "صلاحيات المهامّ" }] : []),
      ],
    },
  ];
  if (can.site) {
    sections.push({ label: "محتوى الموقع العامّ", links: [{ href: "/admin/site-settings", label: "إعدادات الموقع العامة" }] });
    for (const [key, label] of Object.entries(resourceGroups)) {
      sections.push({
        label,
        links: Object.values(resourceRegistry)
          .filter((r) => r.group === key && !r.navHidden)
          .map((r) => ({ href: `/admin/${r.key}`, label: r.label })),
      });
    }
  }

  return (
    <ToastProvider>
      <SkipLink />
      <div
        dir="rtl"
        className="min-h-screen w-full overflow-x-hidden bg-brand-cream"
      >
        <div className="flex min-h-screen w-full flex-col md:flex-row">
          {/* Not printed: a report prints without the menu (increment 10a). */}
          <div className="contents print:hidden">
            <AdminNav sections={sections} userName={workspace.displayName} />
          </div>

          <main
            id="main-content"
            tabIndex={-1}
            className="min-w-0 flex-1 p-4 outline-none sm:p-6 lg:p-8"
          >
            {children}
          </main>
        </div>
      </div>
    </ToastProvider>
  );
}
