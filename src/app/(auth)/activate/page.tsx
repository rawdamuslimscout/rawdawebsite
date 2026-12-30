import type { Metadata } from "next";
import AuthFrame from "../frame";
import ActivateForm from "./ActivateForm";

export const metadata: Metadata = {
  title: "اختيار كلمة المرور — بوابة إدارة الفوج",
  robots: { index: false, follow: false },
  // The page carries a one-time token in its address: never send it as a referrer.
  referrer: "no-referrer",
};

/** Where a one-time link (invitation or password reset) lands. The page itself holds no data. */
export default function ActivatePage() {
  return (
    <AuthFrame title="اختيار كلمة المرور" intro="اختر كلمة مرور لحسابك في بوابة الفوج. الرابط صالح مرّة واحدة، لمدّة 24 ساعة من إصداره.">
      <ActivateForm />
    </AuthFrame>
  );
}
