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
