import { NextResponse, type NextRequest } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { LOGIN_PATH } from "@/lib/session-constants";
import { openDocument, RegistryError } from "@/modules/registry";

export const dynamic = "force-dynamic";

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A small page in a new tab: the reason a document can't be opened (one of our own sentences). */
function refusal(status: number, message: string) {
  const html = `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>تعذّر فتح الوثيقة</title><body style="font-family:system-ui,sans-serif;max-width:36rem;margin:4rem auto;padding:0 1rem;line-height:1.7;color:#2d2240"><h1 style="font-size:1.25rem">تعذّر فتح الوثيقة</h1><p>${escapeHtml(message)}</p></body></html>`;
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
 * Opens or downloads one member document (02 §7). The signed-in user comes
 * from the verified session; the service checks their permission for the
 * document's class on this member and records the access in the audit log,
 * then this answers with a redirect to a 60-second link on the private
 * bucket's own origin (never the site's, never public). ?view=1 opens it in
 * the browser, otherwise it downloads.
 *
 * No Referrer-Policy here: the middleware sets the site-wide one on every
 * response and would replace it. The page's links carry rel="noreferrer", so
 * the browser sends no Referer to the bucket at all.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string; documentId: string }> }) {
  const { id, documentId } = await params;
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.redirect(new URL(LOGIN_PATH, req.url), 303);
  try {
    const url = await openDocument({ userId }, { memberId: id, documentId, inline: req.nextUrl.searchParams.get("view") === "1" });
    return new NextResponse(null, {
      status: 303,
      headers: { Location: url, "Cache-Control": "no-store" },
    });
  } catch (err) {
    if (err instanceof RegistryError) {
      const status = err.code === "FORBIDDEN" ? 403 : err.code.endsWith("NOT_FOUND") || err.code === "INVALID_INPUT" ? 404 : 409;
      return refusal(status, err.message);
    }
    console.error("[documents] open failed", err instanceof Error ? err.message : err);
    return refusal(500, "تعذّر فتح الوثيقة الآن. حاول مجددًا بعد قليل.");
  }
}
