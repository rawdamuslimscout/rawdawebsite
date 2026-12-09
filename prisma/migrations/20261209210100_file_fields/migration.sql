-- =====================================================================
-- Scouting registry, increment 5b, step 2 of 2: file fields and required
-- documents (03-form-builder.md §8; 02-member-registry.md §4 and §9;
-- decisions in 06-decisions.md).
--
-- ADDITIVE: 3 nullable columns (FieldDefinition.documentCategory,
-- MemberDocument.fieldId, DocumentUpload.fieldId) with their foreign keys,
-- 1 index, 1 CHECK, 1 helper function, 1 core field definition, and 5 guard
-- functions replaced by the same functions with added rules. The core field
-- member.identityDocument (the identity PDF of the official form, section 1)
-- is added to the field list only, in no configuration version: the next
-- draft of the form builder includes it, and it is in force once that draft
-- is published. Existing identity documents (and unfinished identity
-- uploads) are linked to it. No other row changes; nothing is deleted.
--
-- Rules that hold even if the application has a bug:
--   - a FILE field, and only a FILE field, has a document category, fixed;
--     its floor is at least the category's (identity RESTRICTED, medical
--     HEALTH, others PERSONAL: documents are never general), and the
--     identity category belongs to member.identityDocument alone;
--   - a FILE field accepts no explicit answer (unknown / not applicable);
--   - a document (and an upload) is linked only to a FILE field of its own
--     category, and is at least as sensitive as the field's floor; the link
--     never changes, and a replacement keeps its predecessor's; every
--     identity bundle is linked to member.identityDocument;
--   - a section is verified only when no current document of its file
--     fields is still pending, and each required file field in force
--     without conditions has a current verified document (the application
--     applies the same to fields with conditions, when they hold).
--
-- Rollback (rehearsed), in one transaction, only while no configuration
-- version includes member.identityDocument (afterwards: roll forward):
-- restore rf_field_definition_guard() and rf_field_version_guard() as
-- 20261209120000 created them, rf_member_document_guard() and
-- rf_document_upload_guard() as 20261209180000 did, rf_section_review_guard()
-- as 20261208180000 did (each re-pinned to search_path = public, pg_temp);
-- DROP the columns MemberDocument."fieldId", DocumentUpload."fieldId"
-- (their foreign keys and index go with them); DELETE the definition
-- 'fd_member_identityDocument' with its guard trigger disabled for that
-- statement; DROP the column FieldDefinition."documentCategory" (its CHECK
-- goes with it) and the function rf_document_floor(); then delete this
-- migration's row from _prisma_migrations. The links of documents to fields
-- are lost (the documents stay); the audit log keeps who uploaded what.
-- =====================================================================

-- AlterTable
ALTER TABLE "FieldDefinition" ADD COLUMN "documentCategory" "DocumentCategory";

-- AlterTable
ALTER TABLE "MemberDocument" ADD COLUMN "fieldId" TEXT;

-- AlterTable
ALTER TABLE "DocumentUpload" ADD COLUMN "fieldId" TEXT;

-- CreateIndex
CREATE INDEX "MemberDocument_memberId_fieldId_idx" ON "MemberDocument"("memberId", "fieldId");

-- AddForeignKey
ALTER TABLE "MemberDocument" ADD CONSTRAINT "MemberDocument_fieldId_fkey" FOREIGN KEY ("fieldId") REFERENCES "FieldDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentUpload" ADD CONSTRAINT "DocumentUpload_fieldId_fkey" FOREIGN KEY ("fieldId") REFERENCES "FieldDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =====================================================================
-- Rules
-- =====================================================================

-- ---------- a file field has a category, and only a file field ----------
ALTER TABLE "FieldDefinition"
  ADD CONSTRAINT "FieldDefinition_document_category" CHECK (("dataType" = 'FILE') = ("documentCategory" IS NOT NULL));

/* The least class of a document category (the same as CHECK "MemberDocument_class" and document-rules.ts). */
CREATE FUNCTION rf_document_floor(c "DocumentCategory") RETURNS "Sensitivity" LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE c WHEN 'IDENTITY_BUNDLE' THEN 'RESTRICTED'::"Sensitivity"
                WHEN 'MEDICAL' THEN 'HEALTH'::"Sensitivity"
                ELSE 'PERSONAL'::"Sensitivity" END;
$$;

-- ---------- fields: 20261209120000's rules, plus the category of a file field ----------
CREATE OR REPLACE FUNCTION rf_field_definition_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE section_key text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW."id" <> OLD."id" OR NEW."key" <> OLD."key" OR NEW."source" <> OLD."source" OR NEW."dataType" <> OLD."dataType"
       OR NEW."sectionId" <> OLD."sectionId" OR NEW."sensitivityFloor" <> OLD."sensitivityFloor"
       OR NEW."lockedRequired" <> OLD."lockedRequired" OR NEW."createdAt" <> OLD."createdAt"
       OR NEW."documentCategory" IS DISTINCT FROM OLD."documentCategory" THEN
      RAISE EXCEPTION 'RF_FIELD_IDENTITY_IMMUTABLE' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  SELECT "key" INTO section_key FROM "ProfileSection" WHERE "id" = NEW."sectionId";
  IF NEW."dataType" = 'RECORDS' AND NEW."source" <> 'CORE' THEN
    RAISE EXCEPTION 'RF_FIELD_TYPE_NOT_ALLOWED' USING ERRCODE = '23514';
  END IF;
  IF (section_key = 'health') <> (NEW."sensitivityFloor" = 'HEALTH') THEN
    RAISE EXCEPTION 'RF_HEALTH_PINNED' USING ERRCODE = '23514';
  END IF;
  IF NEW."source" = 'CUSTOM' AND rf_sensitivity_rank(NEW."sensitivityFloor") < rf_sensitivity_rank(rf_section_floor(section_key)) THEN
    RAISE EXCEPTION 'RF_SENSITIVITY_BELOW_FLOOR' USING ERRCODE = '23514';
  END IF;
  -- A file field: at least its category's class (so medical files only in the health section).
  IF NEW."documentCategory" IS NOT NULL THEN
    IF rf_sensitivity_rank(NEW."sensitivityFloor") < rf_sensitivity_rank(rf_document_floor(NEW."documentCategory")) THEN
      RAISE EXCEPTION 'RF_SENSITIVITY_BELOW_FLOOR' USING ERRCODE = '23514';
    END IF;
    IF NEW."documentCategory" = 'IDENTITY_BUNDLE' AND NEW."key" <> 'member.identityDocument' THEN
      RAISE EXCEPTION 'RF_FIELD_DOCUMENT_CATEGORY' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- ---------- a field's version: 20261209120000's rules, plus no explicit answer for a file ----------
CREATE OR REPLACE FUNCTION rf_field_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d RECORD;
BEGIN
  SELECT "source", "dataType", "sensitivityFloor", "lockedRequired" INTO d FROM "FieldDefinition" WHERE "id" = NEW."fieldId";
  IF NOT FOUND THEN
    RETURN NEW; -- the foreign key reports it
  END IF;
  IF rf_sensitivity_rank(NEW."sensitivity") < rf_sensitivity_rank(d."sensitivityFloor") THEN
    RAISE EXCEPTION 'RF_SENSITIVITY_BELOW_FLOOR' USING ERRCODE = '23514';
  END IF;
  IF d."lockedRequired" AND NOT (NEW."isRequired" AND NEW."isEnabled") THEN
    RAISE EXCEPTION 'RF_FIELD_LOCKED_REQUIRED' USING ERRCODE = '23514';
  END IF;
  IF d."source" = 'CORE' AND (NOT NEW."isEnabled" OR NEW."sensitivity" <> d."sensitivityFloor") THEN
    RAISE EXCEPTION 'RF_CORE_FIELD_FIXED' USING ERRCODE = '23514';
  END IF;
  IF (NEW."minNumber" IS NOT NULL OR NEW."maxNumber" IS NOT NULL) AND d."dataType" NOT IN ('INTEGER', 'DECIMAL') THEN
    RAISE EXCEPTION 'RF_FIELD_LIMIT_NOT_ALLOWED' USING ERRCODE = '23514';
  END IF;
  IF (NEW."minLength" IS NOT NULL OR NEW."maxLength" IS NOT NULL) AND d."dataType" NOT IN ('TEXT', 'LONG_TEXT') THEN
    RAISE EXCEPTION 'RF_FIELD_LIMIT_NOT_ALLOWED' USING ERRCODE = '23514';
  END IF;
  IF NEW."displayAs" IS NOT NULL AND d."dataType" NOT IN ('SINGLE_SELECT', 'MULTI_SELECT') THEN
    RAISE EXCEPTION 'RF_FIELD_LIMIT_NOT_ALLOWED' USING ERRCODE = '23514';
  END IF;
  -- A document is uploaded or it is not: a file field takes no "unknown" / "not applicable".
  IF d."dataType" = 'FILE' AND (NEW."allowUnknown" OR NEW."allowNotApplicable") THEN
    RAISE EXCEPTION 'RF_FILE_FIELD_NO_EXPLICIT_ANSWER' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

-- ---------- the identity PDF of the official form (02 §4, section 1) ----------
-- In no configuration version: the next draft adds it (required, as the form asks).
INSERT INTO "FieldDefinition" ("id", "key", "source", "dataType", "sectionId", "sensitivityFloor", "lockedRequired", "documentCategory") VALUES
  ('fd_member_identityDocument', 'member.identityDocument', 'CORE', 'FILE', 'psec_personal', 'RESTRICTED', false, 'IDENTITY_BUNDLE');

-- Identity documents already stored, and unfinished identity uploads, belong to it.
UPDATE "MemberDocument" SET "fieldId" = 'fd_member_identityDocument' WHERE "category" = 'IDENTITY_BUNDLE' AND "fieldId" IS NULL;
UPDATE "DocumentUpload" SET "fieldId" = 'fd_member_identityDocument' WHERE "category" = 'IDENTITY_BUNDLE' AND "fieldId" IS NULL;

-- ---------- documents: 20261209180000's rules, plus their field ----------
CREATE OR REPLACE FUNCTION rf_member_document_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  prev "MemberDocument"%ROWTYPE;
  f RECORD;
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
    -- Its field: every identity bundle is the identity PDF's; otherwise a file field of its category.
    IF NEW."category" = 'IDENTITY_BUNDLE' AND NEW."fieldId" IS NULL THEN
      NEW."fieldId" := (SELECT "id" FROM "FieldDefinition" WHERE "key" = 'member.identityDocument');
    END IF;
    IF NEW."fieldId" IS NOT NULL THEN
      SELECT "dataType", "documentCategory", "sensitivityFloor" INTO f FROM "FieldDefinition" WHERE "id" = NEW."fieldId";
      IF FOUND AND (f."dataType" <> 'FILE' OR f."documentCategory" IS DISTINCT FROM NEW."category"
                    OR rf_sensitivity_rank(NEW."sensitivity") < rf_sensitivity_rank(f."sensitivityFloor")) THEN
        RAISE EXCEPTION 'RF_DOCUMENT_FIELD' USING ERRCODE = '23514';
      END IF;
    END IF;
    IF NEW."replacesId" IS NOT NULL THEN
      -- Locked: two replacements of the same document, or a replacement and a purge, take turns.
      SELECT * INTO prev FROM "MemberDocument" WHERE "id" = NEW."replacesId" AND "memberId" = NEW."memberId" FOR UPDATE;
      IF NOT FOUND THEN
        RETURN NEW; -- the foreign key reports it
      END IF;
      IF prev."category" <> NEW."category"
         OR prev."fieldId" IS DISTINCT FROM NEW."fieldId"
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
      NEW."mimeType", NEW."sizeBytes", NEW."sha256", NEW."issuedOn", NEW."expiresOn", NEW."uploadedById", NEW."uploadedAt", NEW."replacesId",
      NEW."fieldId")
     IS DISTINCT FROM
     (OLD."id", OLD."memberId", OLD."category", OLD."sensitivity", OLD."title", OLD."storageKey", OLD."originalName",
      OLD."mimeType", OLD."sizeBytes", OLD."sha256", OLD."issuedOn", OLD."expiresOn", OLD."uploadedById", OLD."uploadedAt", OLD."replacesId",
      OLD."fieldId") THEN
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

-- ---------- uploads: 20261209180000's rules, plus their field ----------
CREATE OR REPLACE FUNCTION rf_document_upload_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  doc "MemberDocument"%ROWTYPE;
  f RECORD;
  now_utc timestamp(3) := clock_timestamp() AT TIME ZONE 'UTC';
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."documentId" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_UPLOAD_USED' USING ERRCODE = '23514';
    END IF;
    IF NEW."category" = 'IDENTITY_BUNDLE' AND NEW."fieldId" IS NULL THEN
      NEW."fieldId" := (SELECT "id" FROM "FieldDefinition" WHERE "key" = 'member.identityDocument');
    END IF;
    IF NEW."fieldId" IS NOT NULL THEN
      SELECT "dataType", "documentCategory", "sensitivityFloor" INTO f FROM "FieldDefinition" WHERE "id" = NEW."fieldId";
      IF FOUND AND (f."dataType" <> 'FILE' OR f."documentCategory" IS DISTINCT FROM NEW."category"
                    OR rf_sensitivity_rank(NEW."sensitivity") < rf_sensitivity_rank(f."sensitivityFloor")) THEN
        RAISE EXCEPTION 'RF_DOCUMENT_FIELD' USING ERRCODE = '23514';
      END IF;
    END IF;
    NEW."createdAt" := now_utc;
    NEW."expiresAt" := now_utc + interval '30 minutes';
    RETURN NEW;
  END IF;
  IF (NEW."id", NEW."memberId", NEW."incomingKey", NEW."category", NEW."sensitivity", NEW."title", NEW."issuedOn", NEW."expiresOn",
      NEW."replacesId", NEW."originalName", NEW."mimeType", NEW."sizeBytes", NEW."createdById", NEW."createdAt", NEW."expiresAt", NEW."fieldId")
     IS DISTINCT FROM
     (OLD."id", OLD."memberId", OLD."incomingKey", OLD."category", OLD."sensitivity", OLD."title", OLD."issuedOn", OLD."expiresOn",
      OLD."replacesId", OLD."originalName", OLD."mimeType", OLD."sizeBytes", OLD."createdById", OLD."createdAt", OLD."expiresAt", OLD."fieldId") THEN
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
                  doc."replacesId", doc."originalName", doc."mimeType", doc."sizeBytes", doc."uploadedById", doc."fieldId")
                 IS DISTINCT FROM
                 (NEW."memberId", NEW."category", NEW."sensitivity", NEW."title", NEW."issuedOn", NEW."expiresOn",
                  NEW."replacesId", NEW."originalName", NEW."mimeType", NEW."sizeBytes", NEW."createdById", NEW."fieldId") THEN
      RAISE EXCEPTION 'RF_UPLOAD_MISMATCH' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- ---------- section reviews: 20261208180000's rules, plus documents reviewed first ----------
CREATE OR REPLACE FUNCTION rf_section_review_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  status "RegistryStatus";
  edited_by text;
  edited_at timestamp(3);
BEGIN
  SELECT "registryStatus" INTO status FROM "Member" WHERE "id" = NEW."memberId";
  IF NOT FOUND THEN
    RETURN NEW; -- the foreign key reports the missing member
  END IF;
  IF status IN ('DRAFT', 'ARCHIVED') THEN
    RAISE EXCEPTION 'RF_REVIEW_NOT_SUBMITTED' USING ERRCODE = '23514';
  END IF;
  PERFORM rf_section_lock(NEW."memberId", NEW."sectionKey");
  SELECT "lastEditedById", "lastEditedAt" INTO edited_by, edited_at
    FROM "SectionState" WHERE "memberId" = NEW."memberId" AND "sectionKey" = NEW."sectionKey";
  IF edited_by IS NOT NULL AND edited_by = NEW."reviewerId" THEN
    RAISE EXCEPTION 'RF_FOUR_EYES' USING ERRCODE = '23514';
  END IF;
  IF edited_at IS DISTINCT FROM NEW."seenEditAt" THEN
    RAISE EXCEPTION 'RF_REVIEW_STALE' USING ERRCODE = '23514';
  END IF;
  -- Verified only once its documents are reviewed (a document is current while
  -- neither withdrawn, purged, nor replaced by a live newer one).
  IF NEW."decision" = 'VERIFIED' AND (
       EXISTS (
         SELECT 1 FROM "MemberDocument" d
           JOIN "FieldDefinition" fd ON fd."id" = d."fieldId"
           JOIN "ProfileSection" ps ON ps."id" = fd."sectionId"
          WHERE d."memberId" = NEW."memberId" AND ps."key" = NEW."sectionKey"
            AND d."reviewStatus" = 'PENDING' AND d."withdrawnAt" IS NULL AND d."purgedAt" IS NULL
            AND NOT EXISTS (SELECT 1 FROM "MemberDocument" n WHERE n."replacesId" = d."id" AND n."withdrawnAt" IS NULL))
    OR EXISTS (
         SELECT 1 FROM "FieldVersion" fv
           JOIN "ProfileSchemaVersion" v ON v."id" = fv."schemaVersionId" AND v."status" = 'PUBLISHED'
           JOIN "FieldDefinition" fd ON fd."id" = fv."fieldId" AND fd."dataType" = 'FILE'
           JOIN "ProfileSection" ps ON ps."id" = fd."sectionId"
           JOIN "SectionVersion" sv ON sv."schemaVersionId" = v."id" AND sv."sectionId" = ps."id" AND sv."isEnabled"
          WHERE ps."key" = NEW."sectionKey" AND fv."isEnabled" AND fv."isRequired"
            AND NOT EXISTS (SELECT 1 FROM "FieldCondition" c WHERE c."schemaVersionId" = v."id" AND c."fieldId" = fd."id")
            AND NOT EXISTS (
              SELECT 1 FROM "MemberDocument" d
               WHERE d."memberId" = NEW."memberId" AND d."fieldId" = fd."id" AND d."reviewStatus" = 'VERIFIED'
                 AND d."withdrawnAt" IS NULL AND d."purgedAt" IS NULL
                 AND NOT EXISTS (SELECT 1 FROM "MemberDocument" n WHERE n."replacesId" = d."id" AND n."withdrawnAt" IS NULL)))) THEN
    RAISE EXCEPTION 'RF_SECTION_DOCUMENTS_NOT_VERIFIED' USING ERRCODE = '23514';
  END IF;
  NEW."reviewedAt" := clock_timestamp() AT TIME ZONE 'UTC'; -- stored as UTC, like every timestamp the application writes
  RETURN NEW;
END $$;

ALTER FUNCTION rf_document_floor("DocumentCategory") SET search_path = public, pg_temp;
-- CREATE OR REPLACE resets a function's settings: pin the replaced ones again.
ALTER FUNCTION rf_field_definition_guard()          SET search_path = public, pg_temp;
ALTER FUNCTION rf_field_version_guard()             SET search_path = public, pg_temp;
ALTER FUNCTION rf_member_document_guard()           SET search_path = public, pg_temp;
ALTER FUNCTION rf_document_upload_guard()           SET search_path = public, pg_temp;
ALTER FUNCTION rf_section_review_guard()            SET search_path = public, pg_temp;
