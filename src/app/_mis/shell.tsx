import { cookies } from "next/headers";
import { DISPLAY_COOKIE, displayAttributes, parseDisplayPrefs } from "@/lib/display-prefs";
import { misFont } from "./font";
import "../mis.css";

/**
 * The wrapper of every system page (admin and sign-in): it carries the
 * system's font, its theme variables and this device's display settings.
 */
export default async function MisShell({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const prefs = parseDisplayPrefs((await cookies()).get(DISPLAY_COOKIE)?.value);
  return (
    <div dir="rtl" {...displayAttributes(prefs)} className={`mis ${misFont.variable} min-h-screen w-full ${className}`}>
      {children}
    </div>
  );
}

/** The settings as the server read them, for the display menu's first paint. */
export async function readDisplayPrefs() {
  return parseDisplayPrefs((await cookies()).get(DISPLAY_COOKIE)?.value);
}
