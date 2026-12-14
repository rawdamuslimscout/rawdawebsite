import { NextResponse, type NextRequest } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { LOGIN_PATH } from "@/lib/session-constants";
import { exportReport, RegistryError } from "@/modules/registry";

export const dynamic = "force-dynamic";

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A small page: why the file can't be made (one of our own sentences). */
function refusal(status: number, message: string) {
  const html = `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>تعذّر تنزيل التقرير</title><body style="font-family:system-ui,sans-serif;max-width:36rem;margin:4rem auto;padding:0 1rem;line-height:1.7;color:#2d2240"><h1 style="font-size:1.25rem">تعذّر تنزيل التقرير</h1><p>${escapeHtml(message)}</p></body></html>`;
  return new NextResponse(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
    },
  });
}

/**
 * Downloads a report (increment 10a; 10 §3): ?format=xlsx (every table and
 * the «معلومات» sheet) or ?format=csv&table=N (one table), with the report's
 * filters. The signed-in user comes from the verified session; the service
 * checks reports.export over the report's rows, makes the file now and logs
 * the download (never a value). The file is sent straight back, never
 * stored, never cached; its name is the report and the day.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.redirect(new URL(LOGIN_PATH, req.url), 303);
  const sp = req.nextUrl.searchParams;
  const format = sp.get("format");
  if (format !== "xlsx" && format !== "csv") return refusal(404, "صيغة الملفّ غير معروفة.");
  const table = sp.get("table") ?? "0";
  if (!/^\d{1,2}$/.test(table)) return refusal(404, "هذا الجدول غير موجود في التقرير.");
  const filters = Object.fromEntries(
    ["date", "from", "to", "year", "unit", "group", "status", "verification", "q", "cols"].flatMap((k) => (sp.has(k) ? [[k, sp.get(k)]] : [])),
  );
  try {
    const file = await exportReport({ userId }, key, filters, format, Number(table));
    return new NextResponse(new Uint8Array(file.body), {
      status: 200,
      headers: {
        "Content-Type": file.contentType,
        "Content-Disposition": `attachment; filename="${file.filename}"`,
        "Content-Length": String(file.body.length),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    if (err instanceof RegistryError) {
      const status = err.code === "FORBIDDEN" ? 403 : err.code.endsWith("NOT_FOUND") || err.code === "INVALID_INPUT" ? 404 : 409;
      return refusal(status, err.code === "FORBIDDEN" ? "لا يسمح لك دورك بتنزيل هذا التقرير." : err.message);
    }
    console.error("[reports] export failed", err instanceof Error ? err.message : err);
    return refusal(500, "تعذّر إعداد الملفّ الآن. حاول مجددًا بعد قليل.");
  }
}
