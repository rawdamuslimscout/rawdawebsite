import type { Metadata } from "next";
import SkipLink from "@/components/layout/SkipLink";

export const metadata: Metadata = {
  title: "تسجيل الدخول — بوابة إدارة الفوج",
  robots: { index: false, follow: false },
};

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SkipLink />
      <main id="main-content" tabIndex={-1} dir="rtl" className="outline-none">
        {children}
      </main>
    </>
  );
}
