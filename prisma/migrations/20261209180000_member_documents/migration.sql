-- =====================================================================
-- Scouting registry, increment 5a: member documents (02-member-registry.md
-- §7; questions 10 and 16; decisions in 06-decisions.md).
--
-- ADDITIVE: 2 new tables (MemberDocument, DocumentUpload), 2 enums
-- (DocumentCategory, DocumentStatus), 2 guard functions. No existing
-- column, row, role or rule changes. The files themselves live in the
-- private R2 bucket under members/<memberId>/<uuid>.<ext>; these tables
-- hold metadata only.
--
-- Rules that hold even if the application has a bug:
--   - a document is never deleted, and what was uploaded (member, file,
--     category, class, dates, uploader, time) never changes;
--   - a document is at least RESTRICTED when it is an identity document and
--     HEALTH when it is medical; never GENERAL; only PDF, JPEG, PNG or WebP
--     of 1 byte to 10 MB, with a key under its own member's folder;
--   - it starts PENDING and is reviewed once: VERIFIED, or REJECTED with a
--     reason; never by the person who uploaded it (four eyes);
--   - a newer scan replaces one earlier document of the same member and
--     category, not withdrawn nor purged, at least as sensitive, and only
--     once (unless that replacement is withdrawn);
--   - withdrawal (uploaded by mistake) is only for a document that was not
--     verified, and means its file is purged; a purge is final;
--   - outside withdrawal, only HEALTH documents are purged, and only 2
--     years after the member's membership ended (question 10);
--   - an upload becomes one document at most, of the same member, with
--     exactly what was authorized, before the upload expires (30 minutes).
--
-- Rollback (rehearsed), in one transaction: DROP the tables DocumentUpload
-- and MemberDocument, the enums DocumentStatus and DocumentCategory, the
-- functions rf_document_upload_guard() and rf_member_document_guard(); then
-- delete this migration's row from _prisma_migrations. Documents recorded
-- meanwhile lose their metadata (their files stay in R2 and the audit log
-- keeps who did what): roll forward instead once documents exist.
-- =====================================================================

-- CreateEnum
CREATE TYPE "DocumentCategory" AS ENUM ('IDENTITY_BUNDLE', 'SCOUTING_DEGREE', 'LEADERSHIP_DEGREE', 'TRAINING_CERTIFICATE', 'STUDY_CERTIFICATE', 'APPOINTMENT', 'MEDICAL', 'OTHER_OFFICIAL');

-- CreateEnum
CREATE TYPE "DocumentStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');

-- CreateTable
CREATE TABLE "MemberDocument" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "category" "DocumentCategory" NOT NULL,
    "sensitivity" "Sensitivity" NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "storageKey" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "issuedOn" DATE,
    "expiresOn" DATE,
    "reviewStatus" "DocumentStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT NOT NULL DEFAULT '',
    "uploadedById" TEXT NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "replacesId" TEXT,
    "withdrawnAt" TIMESTAMP(3),
    "withdrawnById" TEXT,
    "withdrawReason" TEXT,
    "purgedAt" TIMESTAMP(3),
    "purgedById" TEXT,
    "purgeReason" TEXT,

    CONSTRAINT "MemberDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentUpload" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "incomingKey" TEXT NOT NULL,
    "category" "DocumentCategory" NOT NULL,
    "sensitivity" "Sensitivity" NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "issuedOn" DATE,
    "expiresOn" DATE,
    "replacesId" TEXT,
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "documentId" TEXT,

    CONSTRAINT "DocumentUpload_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MemberDocument_storageKey_key" ON "MemberDocument"("storageKey");

-- CreateIndex
CREATE INDEX "MemberDocument_memberId_category_idx" ON "MemberDocument"("memberId", "category");

-- CreateIndex
CREATE INDEX "MemberDocument_replacesId_idx" ON "MemberDocument"("replacesId");

-- CreateIndex
CREATE UNIQUE INDEX "MemberDocument_id_memberId_key" ON "MemberDocument"("id", "memberId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentUpload_incomingKey_key" ON "DocumentUpload"("incomingKey");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentUpload_documentId_key" ON "DocumentUpload"("documentId");

-- CreateIndex
CREATE INDEX "DocumentUpload_memberId_idx" ON "DocumentUpload"("memberId");

-- AddForeignKey
ALTER TABLE "MemberDocument" ADD CONSTRAINT "MemberDocument_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberDocument" ADD CONSTRAINT "MemberDocument_replacesId_memberId_fkey" FOREIGN KEY ("replacesId", "memberId") REFERENCES "MemberDocument"("id", "memberId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DocumentUpload" ADD CONSTRAINT "DocumentUpload_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentUpload" ADD CONSTRAINT "DocumentUpload_documentId_memberId_fkey" FOREIGN KEY ("documentId", "memberId") REFERENCES "MemberDocument"("id", "memberId") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- =====================================================================
-- Rules
-- =====================================================================

-- ---------- what a document is ----------
ALTER TABLE "MemberDocument"
  ADD CONSTRAINT "MemberDocument_class" CHECK (
        "sensitivity" <> 'GENERAL'
    AND ("category" <> 'IDENTITY_BUNDLE' OR "sensitivity" IN ('RESTRICTED', 'HEALTH'))
    AND ("category" <> 'MEDICAL' OR "sensitivity" = 'HEALTH')),
  ADD CONSTRAINT "MemberDocument_file" CHECK (
        "sizeBytes" BETWEEN 1 AND 10485760
    AND "sha256" ~ '^[0-9a-f]{64}$'
    AND length(btrim("originalName")) BETWEEN 1 AND 255
    AND starts_with("storageKey", 'members/' || "memberId" || '/')
    AND "storageKey" ~ '^members/[^/]+/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png|webp)$'
    AND (   ("mimeType" = 'application/pdf' AND "storageKey" LIKE '%.pdf')
         OR ("mimeType" = 'image/jpeg' AND "storageKey" LIKE '%.jpg')
         OR ("mimeType" = 'image/png' AND "storageKey" LIKE '%.png')
         OR ("mimeType" = 'image/webp' AND "storageKey" LIKE '%.webp'))),
  ADD CONSTRAINT "MemberDocument_text" CHECK (length("title") <= 200 AND length("reviewNote") <= 1000
    AND length(coalesce("withdrawReason", '')) <= 500 AND length(coalesce("purgeReason", '')) <= 500),
  ADD CONSTRAINT "MemberDocument_period" CHECK ("expiresOn" IS NULL OR "issuedOn" IS NULL OR "expiresOn" >= "issuedOn"),
  ADD CONSTRAINT "MemberDocument_review" CHECK (
        ("reviewStatus" = 'PENDING') = ("reviewedById" IS NULL)
    AND ("reviewedById" IS NULL) = ("reviewedAt" IS NULL)),
  ADD CONSTRAINT "MemberDocument_rejection_reason" CHECK ("reviewStatus" <> 'REJECTED' OR btrim("reviewNote") <> ''),
  ADD CONSTRAINT "MemberDocument_four_eyes" CHECK ("reviewedById" IS NULL OR "reviewedById" <> "uploadedById"),
  ADD CONSTRAINT "MemberDocument_withdrawal" CHECK (
        ("withdrawnAt" IS NULL) = ("withdrawnById" IS NULL)
    AND ("withdrawnAt" IS NULL) = ("withdrawReason" IS NULL)
    AND ("withdrawReason" IS NULL OR btrim("withdrawReason") <> '')
    AND ("withdrawnAt" IS NULL OR ("purgedAt" IS NOT NULL AND "reviewStatus" <> 'VERIFIED'))),
  ADD CONSTRAINT "MemberDocument_purge" CHECK (
        ("purgedAt" IS NULL) = ("purgedById" IS NULL)
    AND ("purgedAt" IS NULL) = ("purgeReason" IS NULL)
    AND ("purgeReason" IS NULL OR btrim("purgeReason") <> '')),
  ADD CONSTRAINT "MemberDocument_not_itself" CHECK ("replacesId" IS NULL OR "replacesId" <> "id");

ALTER TABLE "DocumentUpload"
  ADD CONSTRAINT "DocumentUpload_class" CHECK (
        "sensitivity" <> 'GENERAL'
    AND ("category" <> 'IDENTITY_BUNDLE' OR "sensitivity" IN ('RESTRICTED', 'HEALTH'))
    AND ("category" <> 'MEDICAL' OR "sensitivity" = 'HEALTH')),
  ADD CONSTRAINT "DocumentUpload_file" CHECK (
        "sizeBytes" BETWEEN 1 AND 10485760
    AND "mimeType" IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
    AND length(btrim("originalName")) BETWEEN 1 AND 255
    AND "incomingKey" ~ '^incoming/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  ADD CONSTRAINT "DocumentUpload_text" CHECK (length("title") <= 200),
  ADD CONSTRAINT "DocumentUpload_period" CHECK ("expiresOn" IS NULL OR "issuedOn" IS NULL OR "expiresOn" >= "issuedOn");

-- ---------- documents: kept, fixed, reviewed once, purged only by the rules ----------
CREATE FUNCTION rf_member_document_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  prev "MemberDocument"%ROWTYPE;
  now_utc timestamp(3) := clock_timestamp() AT TIME ZONE 'UTC';
  ended_on date;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_DOCUMENT_KEPT' USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW."reviewStatus" <> 'PENDING' OR NEW."reviewedById" IS NOT NULL OR NEW."withdrawnAt" IS NOT NULL OR NEW."purgedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_DOCUMENT_STARTS_PENDING' USING ERRCODE = '23514';
    END IF;
    NEW."uploadedAt" := now_utc;
    IF NEW."replacesId" IS NOT NULL THEN
      -- Locked: two replacements of the same document, or a replacement and a purge, take turns.
      SELECT * INTO prev FROM "MemberDocument" WHERE "id" = NEW."replacesId" AND "memberId" = NEW."memberId" FOR UPDATE;
      IF NOT FOUND THEN
        RETURN NEW; -- the foreign key reports it
      END IF;
      IF prev."category" <> NEW."category"
         OR prev."withdrawnAt" IS NOT NULL OR prev."purgedAt" IS NOT NULL
         OR rf_sensitivity_rank(NEW."sensitivity") < rf_sensitivity_rank(prev."sensitivity")
         OR EXISTS (SELECT 1 FROM "MemberDocument" d WHERE d."replacesId" = prev."id" AND d."withdrawnAt" IS NULL) THEN
        RAISE EXCEPTION 'RF_DOCUMENT_REPLACE' USING ERRCODE = '23514';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE: what was uploaded never changes.
  IF (NEW."id", NEW."memberId", NEW."category", NEW."sensitivity", NEW."title", NEW."storageKey", NEW."originalName",
      NEW."mimeType", NEW."sizeBytes", NEW."sha256", NEW."issuedOn", NEW."expiresOn", NEW."uploadedById", NEW."uploadedAt", NEW."replacesId")
     IS DISTINCT FROM
     (OLD."id", OLD."memberId", OLD."category", OLD."sensitivity", OLD."title", OLD."storageKey", OLD."originalName",
      OLD."mimeType", OLD."sizeBytes", OLD."sha256", OLD."issuedOn", OLD."expiresOn", OLD."uploadedById", OLD."uploadedAt", OLD."replacesId") THEN
    RAISE EXCEPTION 'RF_DOCUMENT_FIXED' USING ERRCODE = '23514';
  END IF;

  -- The review: once, while the file exists.
  IF (NEW."reviewStatus", NEW."reviewedById", NEW."reviewedAt", NEW."reviewNote")
     IS DISTINCT FROM (OLD."reviewStatus", OLD."reviewedById", OLD."reviewedAt", OLD."reviewNote") THEN
    IF OLD."reviewStatus" <> 'PENDING' THEN
      RAISE EXCEPTION 'RF_DOCUMENT_REVIEWED' USING ERRCODE = '23514';
    END IF;
    IF OLD."purgedAt" IS NOT NULL OR NEW."purgedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_DOCUMENT_PURGED' USING ERRCODE = '23514';
    END IF;
    IF NEW."reviewStatus" = 'PENDING' THEN
      RAISE EXCEPTION 'RF_DOCUMENT_FIXED' USING ERRCODE = '23514';
    END IF;
    NEW."reviewedAt" := now_utc;
  END IF;

  -- Withdrawal: once (the CHECK requires the purge with it, and no verification).
  IF (NEW."withdrawnAt", NEW."withdrawnById", NEW."withdrawReason")
     IS DISTINCT FROM (OLD."withdrawnAt", OLD."withdrawnById", OLD."withdrawReason") THEN
    IF OLD."withdrawnAt" IS NOT NULL OR OLD."purgedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_DOCUMENT_PURGED' USING ERRCODE = '23514';
    END IF;
    NEW."withdrawnAt" := now_utc;
  END IF;

  -- Purge: once; outside withdrawal, HEALTH documents 2 years after the membership ended.
  IF (NEW."purgedAt", NEW."purgedById", NEW."purgeReason")
     IS DISTINCT FROM (OLD."purgedAt", OLD."purgedById", OLD."purgeReason") THEN
    IF OLD."purgedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_DOCUMENT_PURGED' USING ERRCODE = '23514';
    END IF;
    IF NEW."withdrawnAt" IS NULL THEN
      IF NEW."sensitivity" <> 'HEALTH' THEN
        RAISE EXCEPTION 'RF_DOCUMENT_RETAINED' USING ERRCODE = '23514';
      END IF;
      SELECT max(c."effectiveOn") INTO ended_on
        FROM "Member" m JOIN "MembershipStatusChange" c ON c."memberId" = m."id" AND c."toStatus" = 'ENDED'
       WHERE m."id" = NEW."memberId" AND m."membershipStatus" = 'ENDED';
      IF ended_on IS NULL OR ended_on > (now_utc::date - interval '2 years')::date THEN
        RAISE EXCEPTION 'RF_DOCUMENT_RETAINED' USING ERRCODE = '23514';
      END IF;
    END IF;
    NEW."purgedAt" := now_utc;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_member_document_guard BEFORE INSERT OR UPDATE OR DELETE ON "MemberDocument"
  FOR EACH ROW EXECUTE FUNCTION rf_member_document_guard();

-- ---------- uploads: kept; used once, before they expire, for what was authorized ----------
CREATE FUNCTION rf_document_upload_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  doc "MemberDocument"%ROWTYPE;
  now_utc timestamp(3) := clock_timestamp() AT TIME ZONE 'UTC';
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."documentId" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_UPLOAD_USED' USING ERRCODE = '23514';
    END IF;
    NEW."createdAt" := now_utc;
    NEW."expiresAt" := now_utc + interval '30 minutes';
    RETURN NEW;
  END IF;
  IF (NEW."id", NEW."memberId", NEW."incomingKey", NEW."category", NEW."sensitivity", NEW."title", NEW."issuedOn", NEW."expiresOn",
      NEW."replacesId", NEW."originalName", NEW."mimeType", NEW."sizeBytes", NEW."createdById", NEW."createdAt", NEW."expiresAt")
     IS DISTINCT FROM
     (OLD."id", OLD."memberId", OLD."incomingKey", OLD."category", OLD."sensitivity", OLD."title", OLD."issuedOn", OLD."expiresOn",
      OLD."replacesId", OLD."originalName", OLD."mimeType", OLD."sizeBytes", OLD."createdById", OLD."createdAt", OLD."expiresAt") THEN
    RAISE EXCEPTION 'RF_UPLOAD_FIXED' USING ERRCODE = '23514';
  END IF;
  IF NEW."documentId" IS DISTINCT FROM OLD."documentId" THEN
    IF OLD."documentId" IS NOT NULL OR NEW."documentId" IS NULL THEN
      RAISE EXCEPTION 'RF_UPLOAD_USED' USING ERRCODE = '23514';
    END IF;
    IF now_utc > OLD."expiresAt" THEN
      RAISE EXCEPTION 'RF_UPLOAD_EXPIRED' USING ERRCODE = '23514';
    END IF;
    SELECT * INTO doc FROM "MemberDocument" WHERE "id" = NEW."documentId";
    IF FOUND AND (doc."memberId", doc."category", doc."sensitivity", doc."title", doc."issuedOn", doc."expiresOn",
                  doc."replacesId", doc."originalName", doc."mimeType", doc."sizeBytes", doc."uploadedById")
                 IS DISTINCT FROM
                 (NEW."memberId", NEW."category", NEW."sensitivity", NEW."title", NEW."issuedOn", NEW."expiresOn",
                  NEW."replacesId", NEW."originalName", NEW."mimeType", NEW."sizeBytes", NEW."createdById") THEN
      RAISE EXCEPTION 'RF_UPLOAD_MISMATCH' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_document_upload_guard BEFORE INSERT OR UPDATE OR DELETE ON "DocumentUpload"
  FOR EACH ROW EXECUTE FUNCTION rf_document_upload_guard();

ALTER FUNCTION rf_member_document_guard() SET search_path = public, pg_temp;
ALTER FUNCTION rf_document_upload_guard() SET search_path = public, pg_temp;

-- ---------- no direct access through Supabase's API ----------
ALTER TABLE public."MemberDocument" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."DocumentUpload" ENABLE ROW LEVEL SECURITY;
