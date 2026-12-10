import { FILE_FIELD_STATE_LABELS } from "@/modules/registry/labels";
import type { RecordKind } from "@/modules/registry/document-rules";
import { Badge } from "./ui";

const TONE = { none: "gray", pending: "amber", verified: "green", rejected: "red" } as const;

export type RecordDocumentsState = { state: keyof typeof TONE; count: number };

/**
 * A record's documents (increment 5c), on the scouting page and the member
 * page: the state of its current documents and the way to them, for readers
 * of the documents' classes (the server sends nothing to others). The link
 * opens the documents page on that record; a full page load, never a client
 * navigation: only the documents page may send files to storage (its
 * security policy).
 */
export function RecordDocuments({
  memberId,
  kind,
  id,
  documents,
  canUpload,
}: {
  memberId: string;
  kind: RecordKind;
  id: string;
  documents: RecordDocumentsState | undefined;
  /** The reader may add a document to this record (not removed); the documents page checks again. */
  canUpload: boolean;
}) {
  const state = documents?.state ?? "none";
  const href = `/admin/members/${memberId}/documents?record=${encodeURIComponent(`${kind}:${id}`)}`;
  return (
    <span className="flex flex-wrap items-center gap-2 text-xs">
      <span className="text-brand-ink/60">الوثيقة:</span>
      <Badge tone={TONE[state]}>{FILE_FIELD_STATE_LABELS[state]}</Badge>
      {documents && documents.count > 1 && <span className="text-brand-ink/55">({documents.count} وثائق)</span>}
      {(documents || canUpload) && (
        <a href={href} className="font-semibold text-brand-purple underline">
          {documents ? "الوثائق" : "إرفاق وثيقة"}
        </a>
      )}
    </span>
  );
}
