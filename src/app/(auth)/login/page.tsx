import { Suspense } from "react";
import AuthFrame from "../frame";
import LoginForm from "./LoginForm";

export default function LoginPage() {
  return (
    <AuthFrame title="تسجيل الدخول" intro="اكتب اسم المستخدم أو رقم عضويتك، ثم كلمة المرور.">
      <Suspense fallback={<div className="mt-7 h-72 animate-pulse rounded-2xl bg-surface" />}>
        <LoginForm />
      </Suspense>
    </AuthFrame>
  );
}
