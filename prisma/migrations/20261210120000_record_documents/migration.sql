-- =====================================================================
-- Scouting registry, increment 5c: documents of the scouting records and of
-- appointments (02-member-registry.md §7; decisions D85-D92 in
-- 06-decisions.md).
--
-- ADDITIVE: 1 enum, 2 nullable columns on MemberDocument and on DocumentUpload
-- (recordKind, recordId), 1 index, 2 CHECKs, 2 helper functions, and 3 guard
-- functions replaced by the same functions with added rules. No row changes;
-- nothing is deleted. Existing documents link no record.
--
-- A document (or an upload) may support one record of its member: a rank,
-- degree, course, study, wood badge, leadership body membership, external
-- position or task (the records of الملف الكشفي), or an appointment
-- (OfficialAssignment). The record's id is kept with its kind; records are
-- never deleted and never change member (rf_profile_row_guard,
-- rf_history_guard), so the link stays valid.
--
-- Rules that hold even if the application has a bug:
--   - a document links a record or not (kind and id together); a record's
--     document links no file field, and is neither an identity bundle nor a
--     medical document;
--   - a new document (or upload) links only a record of its own member that
--     exists and is not removed (an appointment: exists, ended or not);
--   - the link never changes, and a replacement keeps its predecessor's;
--     an upload becomes only a document with the same link;
--   - a section is verified only when no current document of its records
--     (records not removed) is still pending: rank, degree, course and task
--     belong to the section scouting; study, wood badge, leadership body and
--     external position to leadership; appointments to none.
--
-- Rollback (rehearsed), in one transaction, only while no document and no
-- upload links a record (afterwards: roll forward): restore
-- rf_member_document_guard(), rf_document_upload_guard() and
-- rf_section_review_guard() as 20261209210100 created them (each re-pinned to
-- search_path = public, pg_temp); DROP the columns MemberDocument."recordKind",
-- MemberDocument."recordId", DocumentUpload."recordKind" and
-- DocumentUpload."recordId" (the CHECKs and the index go with them); DROP the
-- functions rf_document_record_open() and rf_record_section() and the type
-- "DocumentRecordKind"; then delete this migration's row from
-- _prisma_migrations.
-- =====================================================================

-- CreateEnum
CREATE TYPE "DocumentRecordKind" AS ENUM ('RANK', 'DEGREE', 'COURSE', 'STUDY', 'WOOD_BADGE', 'LEADERSHIP_BODY', 'EXTERNAL_POSITION', 'TASK', 'APPOINTMENT');

-- AlterTable
ALTER TABLE "MemberDocument" ADD COLUMN     "recordId" TEXT,
ADD COLUMN     "recordKind" "DocumentRecordKind";

-- AlterTable
ALTER TABLE "DocumentUpload" ADD COLUMN     "recordId" TEXT,
ADD COLUMN     "recordKind" "DocumentRecordKind";

-- CreateIndex
CREATE INDEX "MemberDocument_memberId_recordKind_recordId_idx" ON "MemberDocument"("memberId", "recordKind", "recordId");


-- =====================================================================
-- Rules
-- =====================================================================

-- ---------- a record's document: kind and id together; no field; not identity, not medical ----------
ALTER TABLE "MemberDocument"
  ADD CONSTRAINT "MemberDocument_record" CHECK (
    ("recordKind" IS NULL) = ("recordId" IS NULL)
    AND ("recordKind" IS NULL OR ("fieldId" IS NULL AND "category" NOT IN ('IDENTITY_BUNDLE', 'MEDICAL'))));

ALTER TABLE "DocumentUpload"
  ADD CONSTRAINT "DocumentUpload_record" CHECK (
    ("recordKind" IS NULL) = ("recordId" IS NULL)
    AND ("recordKind" IS NULL OR ("fieldId" IS NULL AND "category" NOT IN ('IDENTITY_BUNDLE', 'MEDICAL'))));

/* The verified section of a record kind (the same as PREFIXES in sections.ts); none for an appointment. */
CREATE FUNCTION rf_record_section(kind "DocumentRecordKind") RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE kind WHEN 'RANK' THEN 'scouting'
                   WHEN 'DEGREE' THEN 'scouting'
                   WHEN 'COURSE' THEN 'scouting'
                   WHEN 'TASK' THEN 'scouting'
                   WHEN 'STUDY' THEN 'leadership'
                   WHEN 'WOOD_BADGE' THEN 'leadership'
                   WHEN 'LEADERSHIP_BODY' THEN 'leadership'
                   WHEN 'EXTERNAL_POSITION' THEN 'leadership'
                   ELSE NULL END;
$$;

/* Whether a record exists, is the member's, and is not removed (an appointment: exists and is the member's). */
CREATE FUNCTION rf_document_record_open(kind "DocumentRecordKind", record_id text, member_id text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT CASE kind
    WHEN 'RANK'              THEN EXISTS (SELECT 1 FROM "RankRecord" r             WHERE r."id" = record_id AND r."memberId" = member_id AND r."removedAt" IS NULL)
    WHEN 'DEGREE'            THEN EXISTS (SELECT 1 FROM "DegreeRecord" r           WHERE r."id" = record_id AND r."memberId" = member_id AND r."removedAt" IS NULL)
    WHEN 'COURSE'            THEN EXISTS (SELECT 1 FROM "CourseParticipation" r    WHERE r."id" = record_id AND r."memberId" = member_id AND r."removedAt" IS NULL)
    WHEN 'STUDY'             THEN EXISTS (SELECT 1 FROM "StudyParticipation" r     WHERE r."id" = record_id AND r."memberId" = member_id AND r."removedAt" IS NULL)
    WHEN 'WOOD_BADGE'        THEN EXISTS (SELECT 1 FROM "WoodBadgeQualification" r WHERE r."id" = record_id AND r."memberId" = member_id AND r."removedAt" IS NULL)
    WHEN 'LEADERSHIP_BODY'   THEN EXISTS (SELECT 1 FROM "LeadershipMembership" r   WHERE r."id" = record_id AND r."memberId" = member_id AND r."removedAt" IS NULL)
    WHEN 'EXTERNAL_POSITION' THEN EXISTS (SELECT 1 FROM "ExternalPosition" r       WHERE r."id" = record_id AND r."memberId" = member_id AND r."removedAt" IS NULL)
    WHEN 'TASK'              THEN EXISTS (SELECT 1 FROM "ScoutingTask" r           WHERE r."id" = record_id AND r."memberId" = member_id AND r."removedAt" IS NULL)
    WHEN 'APPOINTMENT'       THEN EXISTS (SELECT 1 FROM "OfficialAssignment" a     WHERE a."id" = record_id AND a."memberId" = member_id)
    ELSE false END;
$$;

-- ---------- documents: 20261209210100's rules, plus their record ----------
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
    -- Its record: one of the member's, not removed (the CHECK "MemberDocument_record" does the rest).
    IF NEW."recordKind" IS NOT NULL AND NOT rf_document_record_open(NEW."recordKind", NEW."recordId", NEW."memberId") THEN
      RAISE EXCEPTION 'RF_DOCUMENT_RECORD' USING ERRCODE = '23514';
    END IF;
    IF NEW."replacesId" IS NOT NULL THEN
      -- Locked: two replacements of the same document, or a replacement and a purge, take turns.
      SELECT * INTO prev FROM "MemberDocument" WHERE "id" = NEW."replacesId" AND "memberId" = NEW."memberId" FOR UPDATE;
      IF NOT FOUND THEN
        RETURN NEW; -- the foreign key reports it
      END IF;
      IF prev."category" <> NEW."category"
         OR prev."fieldId" IS DISTINCT FROM NEW."fieldId"
         OR prev."recordKind" IS DISTINCT FROM NEW."recordKind"
         OR prev."recordId" IS DISTINCT FROM NEW."recordId"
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
      NEW."fieldId", NEW."recordKind", NEW."recordId")
     IS DISTINCT FROM
     (OLD."id", OLD."memberId", OLD."category", OLD."sensitivity", OLD."title", OLD."storageKey", OLD."originalName",
      OLD."mimeType", OLD."sizeBytes", OLD."sha256", OLD."issuedOn", OLD."expiresOn", OLD."uploadedById", OLD."uploadedAt", OLD."replacesId",
      OLD."fieldId", OLD."recordKind", OLD."recordId") THEN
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

-- ---------- uploads: 20261209210100's rules, plus their record ----------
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
    IF NEW."recordKind" IS NOT NULL AND NOT rf_document_record_open(NEW."recordKind", NEW."recordId", NEW."memberId") THEN
      RAISE EXCEPTION 'RF_DOCUMENT_RECORD' USING ERRCODE = '23514';
    END IF;
    NEW."createdAt" := now_utc;
    NEW."expiresAt" := now_utc + interval '30 minutes';
    RETURN NEW;
  END IF;
  IF (NEW."id", NEW."memberId", NEW."incomingKey", NEW."category", NEW."sensitivity", NEW."title", NEW."issuedOn", NEW."expiresOn",
      NEW."replacesId", NEW."originalName", NEW."mimeType", NEW."sizeBytes", NEW."createdById", NEW."createdAt", NEW."expiresAt", NEW."fieldId",
      NEW."recordKind", NEW."recordId")
     IS DISTINCT FROM
     (OLD."id", OLD."memberId", OLD."incomingKey", OLD."category", OLD."sensitivity", OLD."title", OLD."issuedOn", OLD."expiresOn",
      OLD."replacesId", OLD."originalName", OLD."mimeType", OLD."sizeBytes", OLD."createdById", OLD."createdAt", OLD."expiresAt", OLD."fieldId",
      OLD."recordKind", OLD."recordId") THEN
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
                  doc."replacesId", doc."originalName", doc."mimeType", doc."sizeBytes", doc."uploadedById", doc."fieldId",
                  doc."recordKind", doc."recordId")
                 IS DISTINCT FROM
                 (NEW."memberId", NEW."category", NEW."sensitivity", NEW."title", NEW."issuedOn", NEW."expiresOn",
                  NEW."replacesId", NEW."originalName", NEW."mimeType", NEW."sizeBytes", NEW."createdById", NEW."fieldId",
                  NEW."recordKind", NEW."recordId") THEN
      RAISE EXCEPTION 'RF_UPLOAD_MISMATCH' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- ---------- section reviews: 20261209210100's rules, plus the records' documents reviewed first ----------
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
    -- The documents of the section's records (those not removed): none still pending.
    OR EXISTS (
         SELECT 1 FROM "MemberDocument" d
          WHERE d."memberId" = NEW."memberId" AND d."recordKind" IS NOT NULL
            AND rf_record_section(d."recordKind") = NEW."sectionKey"
            AND d."reviewStatus" = 'PENDING' AND d."withdrawnAt" IS NULL AND d."purgedAt" IS NULL
            AND NOT EXISTS (SELECT 1 FROM "MemberDocument" n WHERE n."replacesId" = d."id" AND n."withdrawnAt" IS NULL)
            AND rf_document_record_open(d."recordKind", d."recordId", d."memberId"))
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

ALTER FUNCTION rf_record_section("DocumentRecordKind")                    SET search_path = public, pg_temp;
ALTER FUNCTION rf_document_record_open("DocumentRecordKind", text, text) SET search_path = public, pg_temp;
-- CREATE OR REPLACE resets a function's settings: pin the replaced ones again.
ALTER FUNCTION rf_member_document_guard()           SET search_path = public, pg_temp;
ALTER FUNCTION rf_document_upload_guard()           SET search_path = public, pg_temp;
ALTER FUNCTION rf_section_review_guard()            SET search_path = public, pg_temp;
