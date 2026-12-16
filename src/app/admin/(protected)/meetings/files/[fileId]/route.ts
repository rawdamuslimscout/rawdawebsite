import type { NextRequest } from "next/server";
import { openMeetingFile } from "@/modules/registry";
import { openFile } from "../../../_registry/open-file";

export const dynamic = "force-dynamic";

/** Opens or downloads the file of a meeting's minutes (increment 12b2): for whoever reads what the minutes say. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ fileId: string }> }) {
  const { fileId } = await params;
  return openFile(req, { title: "تعذّر فتح الملفّ", later: "تعذّر فتح الملفّ الآن. حاول مجددًا بعد قليل." }, (actor, inline) =>
    openMeetingFile(actor, { fileId, inline }),
  );
}
