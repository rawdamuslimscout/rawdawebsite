import type { NextRequest } from "next/server";
import { openFundFile } from "@/modules/registry";
import { openFile } from "../../../_registry/open-file";

export const dynamic = "force-dynamic";

/** Opens or downloads an entry's invoice (increment 12c1): for the readers of its fund. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ fileId: string }> }) {
  const { fileId } = await params;
  return openFile(req, { title: "تعذّر فتح الملفّ", later: "تعذّر فتح الملفّ الآن. حاول مجددًا بعد قليل." }, (actor, inline) =>
    openFundFile(actor, { fileId, inline }),
  );
}
