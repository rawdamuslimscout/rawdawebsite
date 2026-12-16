import type { NextRequest } from "next/server";
import { openDocument } from "@/modules/registry";
import { openFile } from "../../../../_registry/open-file";

export const dynamic = "force-dynamic";

/**
 * Opens or downloads one member document: the service checks the reader's
 * permission for the document's class on this member, and logs the access.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string; documentId: string }> }) {
  const { id, documentId } = await params;
  return openFile(req, { title: "تعذّر فتح الوثيقة", later: "تعذّر فتح الوثيقة الآن. حاول مجددًا بعد قليل." }, (actor, inline) =>
    openDocument(actor, { memberId: id, documentId, inline }),
  );
}
