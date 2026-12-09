/**
 * The rules of member documents that the browser also needs (no imports, so
 * client components may use them): categories, the least class of each, the
 * accepted types and size (question 16), the retention of medical documents
 * (question 10). The services and the database enforce them again.
 */

export const DOCUMENT_CATEGORIES = [
  "IDENTITY_BUNDLE",
  "SCOUTING_DEGREE",
  "LEADERSHIP_DEGREE",
  "TRAINING_CERTIFICATE",
  "STUDY_CERTIFICATE",
  "APPOINTMENT",
  "MEDICAL",
  "OTHER_OFFICIAL",
] as const;
export type DocumentCategoryKey = (typeof DOCUMENT_CATEGORIES)[number];

/** Who may see a document: the class of its data, never "general". */
export const DOCUMENT_CLASSES = ["PERSONAL", "RESTRICTED", "HEALTH"] as const;
export type DocumentClass = (typeof DOCUMENT_CLASSES)[number];

const RANK: Record<DocumentClass, number> = { PERSONAL: 1, RESTRICTED: 2, HEALTH: 3 };
export const classRank = (c: DocumentClass) => RANK[c];

/** The least class of each category (database CHECK "MemberDocument_class"). */
export const CATEGORY_FLOOR: Record<DocumentCategoryKey, DocumentClass> = {
  IDENTITY_BUNDLE: "RESTRICTED",
  SCOUTING_DEGREE: "PERSONAL",
  LEADERSHIP_DEGREE: "PERSONAL",
  TRAINING_CERTIFICATE: "PERSONAL",
  STUDY_CERTIFICATE: "PERSONAL",
  APPOINTMENT: "PERSONAL",
  MEDICAL: "HEALTH",
  OTHER_OFFICIAL: "PERSONAL",
};

/** The classes a category may have: its floor and above; medical documents are only HEALTH. */
export const classesOf = (category: DocumentCategoryKey): DocumentClass[] =>
  category === "MEDICAL" ? ["HEALTH"] : DOCUMENT_CLASSES.filter((c) => RANK[c] >= RANK[CATEGORY_FLOOR[category]]);

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

/** Accepted types and the extension each is stored with. */
export const DOCUMENT_TYPES = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
} as const;
export type DocumentMimeType = keyof typeof DOCUMENT_TYPES;

export const isDocumentMimeType = (value: unknown): value is DocumentMimeType =>
  typeof value === "string" && Object.prototype.hasOwnProperty.call(DOCUMENT_TYPES, value);

/** Medical documents are purged 2 years after the membership ended (the database checks it too). */
export const HEALTH_RETENTION_YEARS = 2;

// ------------------------------------------------------------ file fields (5b)

/** The core field of the identity PDF (02 §4, section 1): every identity bundle belongs to it (database). */
export const IDENTITY_FIELD_KEY = "member.identityDocument";

/** The categories a file field the troop adds may have: any but the identity bundle, which is the core field's. */
export const FILE_FIELD_CATEGORIES = DOCUMENT_CATEGORIES.filter((c) => c !== "IDENTITY_BUNDLE");

type DocumentHistoryRow = { id: string; replacesId: string | null; withdrawnAt: Date | null; purgedAt: Date | null };

/**
 * The current documents among one member's rows: neither withdrawn, purged,
 * nor replaced by a live newer scan (a replacement that was itself withdrawn
 * makes the older one current again). The rows must include the
 * replacements, which share the member, category and field.
 */
export function currentDocuments<T extends DocumentHistoryRow>(rows: readonly T[]): T[] {
  const replaced = new Set(rows.filter((r) => r.replacesId && !r.withdrawnAt).map((r) => r.replacesId as string));
  return rows.filter((r) => !r.withdrawnAt && !r.purgedAt && !replaced.has(r.id));
}

export type FileFieldState = "none" | "pending" | "verified" | "rejected";

/**
 * What a file field holds, from its current documents: a value when one is not
 * rejected (completion); "verified" when one is verified and none is still
 * pending, "pending" while one awaits review, "rejected" when all were refused.
 */
export function fileFieldState(current: readonly { reviewStatus: "PENDING" | "VERIFIED" | "REJECTED" }[]): {
  state: FileFieldState;
  hasValue: boolean;
} {
  const pending = current.some((d) => d.reviewStatus === "PENDING");
  const verified = current.some((d) => d.reviewStatus === "VERIFIED");
  const state: FileFieldState = !current.length ? "none" : pending ? "pending" : verified ? "verified" : "rejected";
  return { state, hasValue: current.some((d) => d.reviewStatus !== "REJECTED") };
}
