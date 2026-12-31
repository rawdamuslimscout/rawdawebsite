import type { Metadata } from "next";
import SkipLink from "@/components/layout/SkipLink";
import MisShell from "@/app/_mis/shell";

export const metadata: Metadata = {
  title: "تسجيل الدخول — بوابة إدارة الفوج",
  robots: { index: false, follow: false },
};

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <MisShell>
      <SkipLink />
      <main id="main-content" tabIndex={-1} className="outline-none">
        {children}
      </main>
    </MisShell>
  );
}
