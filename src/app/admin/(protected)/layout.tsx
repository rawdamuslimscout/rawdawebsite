import { redirect } from "next/navigation";
import { getSessionUserId, getSiteEditorId } from "@/lib/session";
import { LOGIN_PATH } from "@/lib/session-constants";
import { resourceGroups, resourceRegistry } from "@/lib/admin-resources";
import ToastProvider from "./ToastProvider";
import AdminNav from "./AdminNav";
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

  // The content sections are listed only for users who may edit the site;
  // each page and action checks the permission again on its own.
  const canEditSite = (await getSiteEditorId()) !== null;
  const resources = Object.values(resourceRegistry)
    .filter((r) => canEditSite && !r.navHidden)
    .map((r) => ({
      key: r.key,
      label: r.label,
      group: r.group,
    }));
  const groups = Object.entries(resourceGroups).map(([key, label]) => ({
    key,
    label,
  }));

  return (
    <ToastProvider>
      <SkipLink />
      <div
        dir="rtl"
        className="min-h-screen w-full overflow-x-hidden bg-brand-cream"
      >
        <div className="flex min-h-screen w-full flex-col md:flex-row">
          <AdminNav resources={resources} groups={groups} />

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
