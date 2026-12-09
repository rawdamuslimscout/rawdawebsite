import type { DocumentStatus, Sensitivity } from "@prisma/client";
import type { Tx } from "./common";
import { liveFields, type ConfigField, type ProfileConfig } from "./config";
import { currentDocuments, fileFieldState } from "./document-rules";

/**
 * File fields (increment 5b): a field of type FILE holds the member's current
 * documents uploaded for it (MemberDocument.fieldId), not a stored value. A
 * document stays linked to its field for good, and a newer scan keeps the
 * link (database).
 */

export type FieldDocument = {
  id: string;
  fieldId: string;
  /** The section of the field's definition (fixed), whatever the version. */
  sectionKey: string;
  reviewStatus: DocumentStatus;
  sensitivity: Sensitivity;
  uploadedAt: Date;
  expiresOn: Date | null;
};

/** A member's current documents that belong to a file field, newest first. */
export async function currentFieldDocuments(db: Tx, memberId: string): Promise<FieldDocument[]> {
  const rows = await db.memberDocument.findMany({
    where: { memberId, fieldId: { not: null } },
    select: {
      id: true,
      fieldId: true,
      replacesId: true,
      withdrawnAt: true,
      purgedAt: true,
      reviewStatus: true,
      sensitivity: true,
      uploadedAt: true,
      expiresOn: true,
      field: { select: { section: { select: { key: true } } } },
    },
    orderBy: [{ uploadedAt: "desc" }, { id: "desc" }],
  });
  return currentDocuments(rows).map((r) => ({
    id: r.id,
    fieldId: r.fieldId as string,
    sectionKey: r.field?.section.key ?? "",
    reviewStatus: r.reviewStatus,
    sensitivity: r.sensitivity,
    uploadedAt: r.uploadedAt,
    expiresOn: r.expiresOn,
  }));
}

export const documentsOf = (docs: readonly FieldDocument[], fieldId: string) => docs.filter((d) => d.fieldId === fieldId);

/**
 * Whether a section's documents allow verifying it (D82): none of its file
 * fields' current documents still pending, and every required file field in
 * force (shown by its conditions) with a current verified document. The
 * database checks the same for fields without conditions.
 */
export function sectionDocumentsState(config: ProfileConfig, sectionKey: string, docs: readonly FieldDocument[], shown: ReadonlySet<string>) {
  const pending = docs.filter((d) => d.sectionKey === sectionKey && d.reviewStatus === "PENDING").length;
  const fields = liveFields(config).filter((f) => f.dataType === "FILE" && f.sectionKey === sectionKey && shown.has(f.key));
  const unverified = fields.filter((f) => f.isRequired && !documentsOf(docs, f.id).some((d) => d.reviewStatus === "VERIFIED"));
  return { pending, unverified, ready: pending === 0 && unverified.length === 0, fields };
}

export const fieldStateOf = (docs: readonly FieldDocument[], field: Pick<ConfigField, "id">) => fileFieldState(documentsOf(docs, field.id));
