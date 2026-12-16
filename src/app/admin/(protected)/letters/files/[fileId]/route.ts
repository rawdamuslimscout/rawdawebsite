import type { NextRequest } from "next/server";
import { openLetterFile } from "@/modules/registry";
import { openFile } from "../../../_registry/open-file";

export const dynamic = "force-dynamic";

/** Opens or downloads a letter's file (increment 12b1): for the readers of its register, and of the one it was sent to. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ fileId: string }> }) {
  const { fileId } = await params;
  return openFile(req, { title: "تعذّر فتح الملفّ", later: "تعذّر فتح الملفّ الآن. حاول مجددًا بعد قليل." }, (actor, inline) =>
    openLetterFile(actor, { fileId, inline }),
  );
}
