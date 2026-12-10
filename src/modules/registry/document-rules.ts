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

// ------------------------------------------------------------ records (5c)

/** The records a document may support (MemberDocument.recordKind): those of الملف الكشفي, and appointments. */
export const RECORD_KINDS = [
  "RANK",
  "DEGREE",
  "COURSE",
  "STUDY",
  "WOOD_BADGE",
  "LEADERSHIP_BODY",
  "EXTERNAL_POSITION",
  "TASK",
  "APPOINTMENT",
] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

export const isRecordKind = (value: unknown): value is RecordKind => typeof value === "string" && (RECORD_KINDS as readonly string[]).includes(value);

/** What each kind of record is called on the documents page. */
export const RECORD_KIND_LABEL: Record<RecordKind, string> = {
  RANK: "رتبة",
  DEGREE: "درجة كشفية",
  COURSE: "دورة",
  STUDY: "دراسة قيادية",
  WOOD_BADGE: "شارة خشبية",
  LEADERSHIP_BODY: "عضوية في هيئة قيادية",
  EXTERNAL_POSITION: "منصب خارج الفوج",
  TASK: "مهمة كشفية",
  APPOINTMENT: "تكليف بمهمة",
};

/** The verified section of each kind (database rf_record_section(), PREFIXES in sections.ts); an appointment belongs to none. */
export const RECORD_SECTION: Record<RecordKind, "scouting" | "leadership" | null> = {
  RANK: "scouting",
  DEGREE: "scouting",
  COURSE: "scouting",
  TASK: "scouting",
  STUDY: "leadership",
  WOOD_BADGE: "leadership",
  LEADERSHIP_BODY: "leadership",
  EXTERNAL_POSITION: "leadership",
  APPOINTMENT: null,
};

/** A record's document is never an identity bundle nor a medical document (database CHECK "MemberDocument_record"). */
export const RECORD_DOCUMENT_CATEGORIES = DOCUMENT_CATEGORIES.filter((c) => c !== "IDENTITY_BUNDLE" && c !== "MEDICAL");

/** The category the upload form proposes for each kind of record; the uploader may choose another. */
export const RECORD_DEFAULT_CATEGORY: Record<RecordKind, DocumentCategoryKey> = {
  RANK: "OTHER_OFFICIAL",
  DEGREE: "SCOUTING_DEGREE",
  COURSE: "TRAINING_CERTIFICATE",
  STUDY: "STUDY_CERTIFICATE",
  WOOD_BADGE: "LEADERSHIP_DEGREE",
  LEADERSHIP_BODY: "APPOINTMENT",
  EXTERNAL_POSITION: "APPOINTMENT",
  TASK: "APPOINTMENT",
  APPOINTMENT: "APPOINTMENT",
};

/** A record as the documents page's ?record= parameter and the upload form name it: "KIND:id". */
export const recordRef = (kind: RecordKind, id: string) => `${kind}:${id}`;

export function parseRecordRef(value: unknown): { kind: RecordKind; id: string } | null {
  if (typeof value !== "string") return null;
  const at = value.indexOf(":");
  const kind = value.slice(0, at);
  const id = value.slice(at + 1);
  return at > 0 && isRecordKind(kind) && /^[A-Za-z0-9_-]{1,64}$/.test(id) ? { kind, id } : null;
}
