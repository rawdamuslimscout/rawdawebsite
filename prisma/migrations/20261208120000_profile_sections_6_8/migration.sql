-- =====================================================================
-- Scouting registry, increment 4b: profile sections 6–8 (scouting
-- information, leadership information, general information).
-- docs/platform/02-member-registry.md §4; decisions in 06-decisions.md.
--
-- ADDITIVE for the data: 19 new tables, 3 enums, and 4 new NULLABLE columns
-- on "Member" (firstScoutingDate, associationJoinDate, previousTroopId,
-- previousTroopOther). No existing column, member row or rule changes (the
-- "Troop" seed points at our own troop's OrgNode; that node is not modified).
-- ONE CONFIGURATION CHANGE, the troop's answer of 2026-12-08: the scouting
-- records are the secretariat's work, so the shipped roles "unit_admin" and
-- "troop_leader" lose the permission records.write (2 rows of
-- "RolePermission", audited) and their descriptions say so; the troop
-- secretary and the registry officer keep it.
--
-- Rules that hold even if the application has a bug:
--   - a member's record row (rank, degree, course or study participation,
--     wood badge, leadership membership, position outside the troop, task,
--     language, hobby) is never deleted and never moves to another member; a
--     wrong row is marked removed, with who and why, and can't change
--     afterwards;
--   - a rank record keeps its rank (a new rank is a new record: the history
--     of ranks is never overwritten); a participation stays on its course or
--     study; a language or hobby row keeps its language or hobby;
--   - a course or study (shared by its participants) is never deleted;
--   - one participation per course or study and member, one row per wood
--     badge level and member, each language or hobby once per member (rows
--     not removed);
--   - the study a wood badge was earned through is a study of the same member;
--   - periods end on or after they start; a current membership or position
--     has no end date; names and titles aren't blank;
--   - the keys of the reference lists never change.
--
-- Rollback (rehearsed), in one transaction and in this order: DROP the
-- "Member" constraints "Member_previousTroopId_fkey" and
-- "Member_previous_troop_other", then its 4 new columns (previousTroopId
-- references Troop); then the 19 tables (WoodBadgeQualification,
-- CourseParticipation, StudyParticipation, ScoutingCourse, LeadershipStudy,
-- RankRecord, DegreeRecord, LeadershipMembership, ExternalPosition,
-- ScoutingTask, MemberLanguage, MemberHobby, Troop, Rank, DegreeType,
-- WoodBadgeLevel, LeadershipBody, Language, Hobby); the 3 enums (OrgLevel,
-- CompletionStatus, StudyTrack); the functions rf_fixed_columns_guard() and
-- rf_shared_row_guard() (rf_profile_row_guard() and rf_reference_key_guard()
-- belong to increment 4a and stay); give records.write back to
-- 'role_unit_admin' and 'role_troop_leader' (INSERT ... ON CONFLICT DO
-- NOTHING) and put back their previous descriptions where they still read as
-- this migration wrote them (its audit entries stay: the log is
-- append-only); then delete this migration's row from _prisma_migrations.
-- Data entered in these sections meanwhile is lost: roll forward instead
-- once it holds data.
-- =====================================================================

-- CreateEnum
CREATE TYPE "OrgLevel" AS ENUM ('GROUP', 'UNIT', 'TROOP', 'COMMISSIONATE', 'GENERAL_COMMISSIONATE', 'ASSOCIATION', 'FEDERATION', 'OTHER');

-- CreateEnum
CREATE TYPE "CompletionStatus" AS ENUM ('COMPLETED', 'IN_PROGRESS', 'NOT_COMPLETED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "StudyTrack" AS ENUM ('COMMISSIONATE', 'GENERAL_COMMISSIONATE', 'FEDERATION');

-- AlterTable
ALTER TABLE "Member" ADD COLUMN     "associationJoinDate" DATE,
ADD COLUMN     "firstScoutingDate" DATE,
ADD COLUMN     "previousTroopId" TEXT,
ADD COLUMN     "previousTroopOther" TEXT;

-- CreateTable
CREATE TABLE "Troop" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "labelAr" TEXT NOT NULL,
    "labelEn" TEXT,
    "orgNodeId" TEXT,
    "isOther" BOOLEAN NOT NULL DEFAULT false,
    "isNone" BOOLEAN NOT NULL DEFAULT false,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Troop_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Rank" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "labelAr" TEXT NOT NULL,
    "labelEn" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Rank_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DegreeType" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "labelAr" TEXT NOT NULL,
    "labelEn" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "DegreeType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WoodBadgeLevel" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "labelAr" TEXT NOT NULL,
    "labelEn" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "WoodBadgeLevel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadershipBody" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "labelAr" TEXT NOT NULL,
    "labelEn" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "LeadershipBody_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Language" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "labelAr" TEXT NOT NULL,
    "labelEn" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Language_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Hobby" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "labelAr" TEXT NOT NULL,
    "labelEn" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Hobby_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RankRecord" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "rankId" TEXT NOT NULL,
    "stageId" TEXT,
    "attainedOn" DATE,
    "certificationRef" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "removeReason" TEXT,

    CONSTRAINT "RankRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DegreeRecord" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "degreeTypeId" TEXT NOT NULL,
    "stageId" TEXT,
    "awardedOn" DATE,
    "certificateRef" TEXT,
    "issuingAuthority" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "removeReason" TEXT,

    CONSTRAINT "DegreeRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScoutingCourse" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "level" "OrgLevel",
    "organizerName" TEXT,
    "leaderName" TEXT,
    "location" TEXT,
    "startDate" DATE,
    "endDate" DATE,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScoutingCourse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CourseParticipation" (
    "id" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "completion" "CompletionStatus" NOT NULL DEFAULT 'UNKNOWN',
    "certificateRef" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "removeReason" TEXT,

    CONSTRAINT "CourseParticipation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadershipStudy" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "track" "StudyTrack" NOT NULL,
    "leaderName" TEXT,
    "trainerQualification" TEXT,
    "location" TEXT,
    "startDate" DATE,
    "endDate" DATE,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeadershipStudy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudyParticipation" (
    "id" TEXT NOT NULL,
    "studyId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "completion" "CompletionStatus" NOT NULL DEFAULT 'UNKNOWN',
    "certificateRef" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "removeReason" TEXT,

    CONSTRAINT "StudyParticipation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WoodBadgeQualification" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "levelId" TEXT NOT NULL,
    "awardedOn" DATE,
    "issuingAuthority" TEXT,
    "studyParticipationId" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "removeReason" TEXT,

    CONSTRAINT "WoodBadgeQualification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadershipMembership" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "bodyId" TEXT NOT NULL,
    "scopeName" TEXT,
    "isCurrent" BOOLEAN NOT NULL,
    "startDate" DATE,
    "endDate" DATE,
    "appointingAuthority" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "removeReason" TEXT,

    CONSTRAINT "LeadershipMembership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalPosition" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "level" "OrgLevel",
    "scopeName" TEXT,
    "isCurrent" BOOLEAN NOT NULL DEFAULT false,
    "startDate" DATE,
    "endDate" DATE,
    "appointingAuthority" TEXT,
    "description" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "removeReason" TEXT,

    CONSTRAINT "ExternalPosition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScoutingTask" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "level" "OrgLevel",
    "location" TEXT,
    "startDate" DATE,
    "endDate" DATE,
    "appointingAuthority" TEXT,
    "relatedActivity" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "removeReason" TEXT,

    CONSTRAINT "ScoutingTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberLanguage" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "languageId" TEXT,
    "customName" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "removeReason" TEXT,

    CONSTRAINT "MemberLanguage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberHobby" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "hobbyId" TEXT,
    "customName" TEXT,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "removeReason" TEXT,

    CONSTRAINT "MemberHobby_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Troop_key_key" ON "Troop"("key");

-- CreateIndex
CREATE UNIQUE INDEX "Rank_key_key" ON "Rank"("key");

-- CreateIndex
CREATE UNIQUE INDEX "DegreeType_key_key" ON "DegreeType"("key");

-- CreateIndex
CREATE UNIQUE INDEX "WoodBadgeLevel_key_key" ON "WoodBadgeLevel"("key");

-- CreateIndex
CREATE UNIQUE INDEX "LeadershipBody_key_key" ON "LeadershipBody"("key");

-- CreateIndex
CREATE UNIQUE INDEX "Language_key_key" ON "Language"("key");

-- CreateIndex
CREATE UNIQUE INDEX "Hobby_key_key" ON "Hobby"("key");

-- CreateIndex
CREATE INDEX "RankRecord_memberId_idx" ON "RankRecord"("memberId");

-- CreateIndex
CREATE INDEX "RankRecord_rankId_idx" ON "RankRecord"("rankId");

-- CreateIndex
CREATE INDEX "DegreeRecord_memberId_idx" ON "DegreeRecord"("memberId");

-- CreateIndex
CREATE INDEX "DegreeRecord_degreeTypeId_idx" ON "DegreeRecord"("degreeTypeId");

-- CreateIndex
CREATE INDEX "ScoutingCourse_name_idx" ON "ScoutingCourse"("name");

-- CreateIndex
CREATE INDEX "CourseParticipation_memberId_idx" ON "CourseParticipation"("memberId");

-- CreateIndex
CREATE INDEX "CourseParticipation_courseId_idx" ON "CourseParticipation"("courseId");

-- CreateIndex
CREATE INDEX "LeadershipStudy_track_name_idx" ON "LeadershipStudy"("track", "name");

-- CreateIndex
CREATE INDEX "StudyParticipation_memberId_idx" ON "StudyParticipation"("memberId");

-- CreateIndex
CREATE INDEX "StudyParticipation_studyId_idx" ON "StudyParticipation"("studyId");

-- CreateIndex
CREATE UNIQUE INDEX "StudyParticipation_id_memberId_key" ON "StudyParticipation"("id", "memberId");

-- CreateIndex
CREATE INDEX "WoodBadgeQualification_memberId_idx" ON "WoodBadgeQualification"("memberId");

-- CreateIndex
CREATE INDEX "WoodBadgeQualification_levelId_idx" ON "WoodBadgeQualification"("levelId");

-- CreateIndex
CREATE INDEX "LeadershipMembership_memberId_idx" ON "LeadershipMembership"("memberId");

-- CreateIndex
CREATE INDEX "LeadershipMembership_bodyId_isCurrent_idx" ON "LeadershipMembership"("bodyId", "isCurrent");

-- CreateIndex
CREATE INDEX "ExternalPosition_memberId_idx" ON "ExternalPosition"("memberId");

-- CreateIndex
CREATE INDEX "ScoutingTask_memberId_idx" ON "ScoutingTask"("memberId");

-- CreateIndex
CREATE INDEX "MemberLanguage_memberId_idx" ON "MemberLanguage"("memberId");

-- CreateIndex
CREATE INDEX "MemberHobby_memberId_idx" ON "MemberHobby"("memberId");

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_previousTroopId_fkey" FOREIGN KEY ("previousTroopId") REFERENCES "Troop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Troop" ADD CONSTRAINT "Troop_orgNodeId_fkey" FOREIGN KEY ("orgNodeId") REFERENCES "OrgNode"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RankRecord" ADD CONSTRAINT "RankRecord_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RankRecord" ADD CONSTRAINT "RankRecord_rankId_fkey" FOREIGN KEY ("rankId") REFERENCES "Rank"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RankRecord" ADD CONSTRAINT "RankRecord_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "StageDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DegreeRecord" ADD CONSTRAINT "DegreeRecord_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DegreeRecord" ADD CONSTRAINT "DegreeRecord_degreeTypeId_fkey" FOREIGN KEY ("degreeTypeId") REFERENCES "DegreeType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DegreeRecord" ADD CONSTRAINT "DegreeRecord_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "StageDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseParticipation" ADD CONSTRAINT "CourseParticipation_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "ScoutingCourse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourseParticipation" ADD CONSTRAINT "CourseParticipation_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyParticipation" ADD CONSTRAINT "StudyParticipation_studyId_fkey" FOREIGN KEY ("studyId") REFERENCES "LeadershipStudy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyParticipation" ADD CONSTRAINT "StudyParticipation_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WoodBadgeQualification" ADD CONSTRAINT "WoodBadgeQualification_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WoodBadgeQualification" ADD CONSTRAINT "WoodBadgeQualification_levelId_fkey" FOREIGN KEY ("levelId") REFERENCES "WoodBadgeLevel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WoodBadgeQualification" ADD CONSTRAINT "WoodBadgeQualification_studyParticipationId_memberId_fkey" FOREIGN KEY ("studyParticipationId", "memberId") REFERENCES "StudyParticipation"("id", "memberId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LeadershipMembership" ADD CONSTRAINT "LeadershipMembership_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadershipMembership" ADD CONSTRAINT "LeadershipMembership_bodyId_fkey" FOREIGN KEY ("bodyId") REFERENCES "LeadershipBody"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalPosition" ADD CONSTRAINT "ExternalPosition_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScoutingTask" ADD CONSTRAINT "ScoutingTask_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberLanguage" ADD CONSTRAINT "MemberLanguage_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberLanguage" ADD CONSTRAINT "MemberLanguage_languageId_fkey" FOREIGN KEY ("languageId") REFERENCES "Language"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberHobby" ADD CONSTRAINT "MemberHobby_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberHobby" ADD CONSTRAINT "MemberHobby_hobbyId_fkey" FOREIGN KEY ("hobbyId") REFERENCES "Hobby"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =====================================================================
-- Database rules
-- =====================================================================

-- ---------- required text, periods, "current" ----------
ALTER TABLE "Member" ADD CONSTRAINT "Member_previous_troop_other" CHECK (
  "previousTroopOther" IS NULL OR ("previousTroopId" IS NOT NULL AND btrim("previousTroopOther") <> ''));
ALTER TABLE "ScoutingCourse"
  ADD CONSTRAINT "ScoutingCourse_required" CHECK (btrim("name") <> ''),
  ADD CONSTRAINT "ScoutingCourse_period" CHECK ("endDate" IS NULL OR "startDate" IS NULL OR "endDate" >= "startDate");
ALTER TABLE "LeadershipStudy"
  ADD CONSTRAINT "LeadershipStudy_required" CHECK (btrim("name") <> ''),
  ADD CONSTRAINT "LeadershipStudy_period" CHECK ("endDate" IS NULL OR "startDate" IS NULL OR "endDate" >= "startDate");
ALTER TABLE "LeadershipMembership"
  ADD CONSTRAINT "LeadershipMembership_period" CHECK ("endDate" IS NULL OR "startDate" IS NULL OR "endDate" >= "startDate"),
  ADD CONSTRAINT "LeadershipMembership_current_open" CHECK (NOT "isCurrent" OR "endDate" IS NULL);
ALTER TABLE "ExternalPosition"
  ADD CONSTRAINT "ExternalPosition_required" CHECK (btrim("title") <> ''),
  ADD CONSTRAINT "ExternalPosition_period" CHECK ("endDate" IS NULL OR "startDate" IS NULL OR "endDate" >= "startDate"),
  ADD CONSTRAINT "ExternalPosition_current_open" CHECK (NOT "isCurrent" OR "endDate" IS NULL);
ALTER TABLE "ScoutingTask"
  ADD CONSTRAINT "ScoutingTask_required" CHECK (btrim("title") <> ''),
  ADD CONSTRAINT "ScoutingTask_period" CHECK ("endDate" IS NULL OR "startDate" IS NULL OR "endDate" >= "startDate");
ALTER TABLE "MemberLanguage" ADD CONSTRAINT "MemberLanguage_listed_or_named" CHECK (
  ("languageId" IS NULL) <> ("customName" IS NULL) AND ("customName" IS NULL OR btrim("customName") <> ''));
ALTER TABLE "MemberHobby" ADD CONSTRAINT "MemberHobby_listed_or_named" CHECK (
  ("hobbyId" IS NULL) <> ("customName" IS NULL) AND ("customName" IS NULL OR btrim("customName") <> ''));

-- ---------- removal: recorded, with a reason ----------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['RankRecord', 'DegreeRecord', 'CourseParticipation', 'StudyParticipation',
    'WoodBadgeQualification', 'LeadershipMembership', 'ExternalPosition', 'ScoutingTask', 'MemberLanguage', 'MemberHobby']
  LOOP
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (
      ("removedAt" IS NULL) = ("removedById" IS NULL) AND ("removedAt" IS NULL) = ("removeReason" IS NULL)
      AND ("removeReason" IS NULL OR btrim("removeReason") <> ''''))', t, t || '_removal');
  END LOOP;
END $$;

-- ---------- once per member (rows not removed) ----------
CREATE UNIQUE INDEX "CourseParticipation_one_per_member" ON "CourseParticipation" ("courseId", "memberId") WHERE "removedAt" IS NULL;
CREATE UNIQUE INDEX "StudyParticipation_one_per_member" ON "StudyParticipation" ("studyId", "memberId") WHERE "removedAt" IS NULL;
CREATE UNIQUE INDEX "WoodBadgeQualification_one_per_level" ON "WoodBadgeQualification" ("memberId", "levelId") WHERE "removedAt" IS NULL;
CREATE UNIQUE INDEX "MemberLanguage_one_listed" ON "MemberLanguage" ("memberId", "languageId") WHERE "removedAt" IS NULL AND "languageId" IS NOT NULL;
CREATE UNIQUE INDEX "MemberLanguage_one_named" ON "MemberLanguage" ("memberId", lower(btrim("customName"))) WHERE "removedAt" IS NULL AND "customName" IS NOT NULL;
CREATE UNIQUE INDEX "MemberHobby_one_listed" ON "MemberHobby" ("memberId", "hobbyId") WHERE "removedAt" IS NULL AND "hobbyId" IS NOT NULL;
CREATE UNIQUE INDEX "MemberHobby_one_named" ON "MemberHobby" ("memberId", lower(btrim("customName"))) WHERE "removedAt" IS NULL AND "customName" IS NOT NULL;

-- ---------- member rows: never deleted, never moved, frozen once removed (function of increment 4a) ----------
CREATE TRIGGER rf_profile_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "RankRecord"             FOR EACH ROW EXECUTE FUNCTION rf_profile_row_guard();
CREATE TRIGGER rf_profile_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "DegreeRecord"           FOR EACH ROW EXECUTE FUNCTION rf_profile_row_guard();
CREATE TRIGGER rf_profile_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "CourseParticipation"    FOR EACH ROW EXECUTE FUNCTION rf_profile_row_guard();
CREATE TRIGGER rf_profile_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "StudyParticipation"     FOR EACH ROW EXECUTE FUNCTION rf_profile_row_guard();
CREATE TRIGGER rf_profile_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "WoodBadgeQualification" FOR EACH ROW EXECUTE FUNCTION rf_profile_row_guard();
CREATE TRIGGER rf_profile_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "LeadershipMembership"   FOR EACH ROW EXECUTE FUNCTION rf_profile_row_guard();
CREATE TRIGGER rf_profile_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "ExternalPosition"       FOR EACH ROW EXECUTE FUNCTION rf_profile_row_guard();
CREATE TRIGGER rf_profile_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "ScoutingTask"           FOR EACH ROW EXECUTE FUNCTION rf_profile_row_guard();
CREATE TRIGGER rf_profile_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "MemberLanguage"         FOR EACH ROW EXECUTE FUNCTION rf_profile_row_guard();
CREATE TRIGGER rf_profile_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "MemberHobby"            FOR EACH ROW EXECUTE FUNCTION rf_profile_row_guard();

-- ---------- columns that define a row: fixed once inserted ----------
-- Arguments: the column names. A rank record keeps its rank (a new rank is a
-- new record, so the history of ranks stays); a participation stays on its
-- course or study; a language or hobby row keeps what it records (unticking
-- marks it removed).
CREATE FUNCTION rf_fixed_columns_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE col text;
BEGIN
  FOREACH col IN ARRAY TG_ARGV LOOP
    IF (to_jsonb(NEW) -> col) IS DISTINCT FROM (to_jsonb(OLD) -> col) THEN
      RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%.%)', TG_TABLE_NAME, col USING ERRCODE = '23514';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_fixed_columns_guard BEFORE UPDATE ON "RankRecord"          FOR EACH ROW EXECUTE FUNCTION rf_fixed_columns_guard('rankId');
CREATE TRIGGER rf_fixed_columns_guard BEFORE UPDATE ON "CourseParticipation" FOR EACH ROW EXECUTE FUNCTION rf_fixed_columns_guard('courseId');
CREATE TRIGGER rf_fixed_columns_guard BEFORE UPDATE ON "StudyParticipation"  FOR EACH ROW EXECUTE FUNCTION rf_fixed_columns_guard('studyId');
CREATE TRIGGER rf_fixed_columns_guard BEFORE UPDATE ON "MemberLanguage"      FOR EACH ROW EXECUTE FUNCTION rf_fixed_columns_guard('languageId', 'customName');
CREATE TRIGGER rf_fixed_columns_guard BEFORE UPDATE ON "MemberHobby"         FOR EACH ROW EXECUTE FUNCTION rf_fixed_columns_guard('hobbyId', 'customName');

-- ---------- courses and studies (shared by their participants): never deleted ----------
CREATE FUNCTION rf_shared_row_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF NEW."id" <> OLD."id" OR NEW."createdAt" <> OLD."createdAt" OR NEW."createdById" IS DISTINCT FROM OLD."createdById" THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_shared_row_guard BEFORE UPDATE OR DELETE ON "ScoutingCourse"  FOR EACH ROW EXECUTE FUNCTION rf_shared_row_guard();
CREATE TRIGGER rf_shared_row_guard BEFORE UPDATE OR DELETE ON "LeadershipStudy" FOR EACH ROW EXECUTE FUNCTION rf_shared_row_guard();

-- ---------- reference lists: keys are stable (function of increment 4a) ----------
CREATE TRIGGER rf_reference_key_guard BEFORE UPDATE ON "Troop"          FOR EACH ROW EXECUTE FUNCTION rf_reference_key_guard();
CREATE TRIGGER rf_reference_key_guard BEFORE UPDATE ON "Rank"           FOR EACH ROW EXECUTE FUNCTION rf_reference_key_guard();
CREATE TRIGGER rf_reference_key_guard BEFORE UPDATE ON "DegreeType"     FOR EACH ROW EXECUTE FUNCTION rf_reference_key_guard();
CREATE TRIGGER rf_reference_key_guard BEFORE UPDATE ON "WoodBadgeLevel" FOR EACH ROW EXECUTE FUNCTION rf_reference_key_guard();
CREATE TRIGGER rf_reference_key_guard BEFORE UPDATE ON "LeadershipBody" FOR EACH ROW EXECUTE FUNCTION rf_reference_key_guard();
CREATE TRIGGER rf_reference_key_guard BEFORE UPDATE ON "Language"       FOR EACH ROW EXECUTE FUNCTION rf_reference_key_guard();
CREATE TRIGGER rf_reference_key_guard BEFORE UPDATE ON "Hobby"          FOR EACH ROW EXECUTE FUNCTION rf_reference_key_guard();

ALTER TABLE "Troop"          ADD CONSTRAINT "Troop_key_format"          CHECK ("key" ~ '^[a-z][a-z0-9_]{1,62}$' AND btrim("labelAr") <> '' AND NOT ("isOther" AND "isNone"));
ALTER TABLE "Rank"           ADD CONSTRAINT "Rank_key_format"           CHECK ("key" ~ '^[a-z][a-z0-9_]{1,62}$' AND btrim("labelAr") <> '');
ALTER TABLE "DegreeType"     ADD CONSTRAINT "DegreeType_key_format"     CHECK ("key" ~ '^[a-z][a-z0-9_]{1,62}$' AND btrim("labelAr") <> '');
ALTER TABLE "WoodBadgeLevel" ADD CONSTRAINT "WoodBadgeLevel_key_format" CHECK ("key" ~ '^[a-z][a-z0-9_]{1,62}$' AND btrim("labelAr") <> '');
ALTER TABLE "LeadershipBody" ADD CONSTRAINT "LeadershipBody_key_format" CHECK ("key" ~ '^[a-z][a-z0-9_]{1,62}$' AND btrim("labelAr") <> '');
ALTER TABLE "Language"       ADD CONSTRAINT "Language_key_format"       CHECK ("key" ~ '^[a-z][a-z0-9_]{1,62}$' AND btrim("labelAr") <> '');
ALTER TABLE "Hobby"          ADD CONSTRAINT "Hobby_key_format"          CHECK ("key" ~ '^[a-z][a-z0-9_]{1,62}$' AND btrim("labelAr") <> '');

ALTER FUNCTION rf_fixed_columns_guard() SET search_path = public, pg_temp;
ALTER FUNCTION rf_shared_row_guard()    SET search_path = public, pg_temp;

-- =====================================================================
-- Reference lists, as on the official form (02-member-registry.md §4)
-- =====================================================================

INSERT INTO "Troop" ("id", "key", "labelAr", "isOther", "isNone", "order") VALUES
  ('troop_music',          'music',          'فوج الموسيقى',                                false, false, 10),
  ('troop_dar_al_tarbiya', 'dar_al_tarbiya', 'فوج دار التربية والتعليم (الكلية)',           false, false, 20),
  ('troop_civil_defense',  'civil_defense',  'فوج الدفاع المدني',                           false, false, 30),
  ('troop_ahdaf',          'ahdaf',          'فوج أهداف - البلد (مدرسة أهداف)',             false, false, 40),
  ('troop_rawda_fayhaa',   'rawda_fayhaa',   'فوج روضة الفيحاء - الضم والفرز',              false, false, 50),
  ('troop_hamza',          'hamza',          'فوج حمزة بن عبد المطلب - المعرض',             false, false, 60),
  ('troop_muawiya',        'muawiya',        'فوج معاوية البحري - الميناء',                 false, false, 70),
  ('troop_omar_abdulaziz', 'omar_abdulaziz', 'فوج عمر بن عبد العزيز - أبي سمراء',           false, false, 80),
  ('troop_abu_bakr',       'abu_bakr',       'فوج أبي بكر الصدّيق - مرياطة',                false, false, 90),
  ('troop_omar_khattab',   'omar_khattab',   'فوج عمر بن الخطاب - البداوي',                 false, false, 100),
  ('troop_othman',         'othman',         'فوج عثمان بن عفان - دير عمار',                false, false, 110),
  ('troop_khalid',         'khalid',         'فوج خالد بن الوليد - عين التينة - الضنية',     false, false, 120),
  ('troop_none',           'none',           'لم أنتمِ مسبقاً لأي فوج',                      false, true,  180),
  ('troop_other',          'other',          'عضو مجلس مفوضية وكنت أنتمي إلى فوج غير مذكور ضمن الأفواج أعلاه', true, false, 190);

-- Our own troop, when the structure has exactly one troop node (production does).
UPDATE "Troop" SET "orgNodeId" = (SELECT "id" FROM "OrgNode" WHERE "kind" = 'troop')
 WHERE "key" = 'rawda_fayhaa' AND (SELECT count(*) FROM "OrgNode" WHERE "kind" = 'troop') = 1;

INSERT INTO "Rank" ("id", "key", "labelAr", "order") VALUES
  ('rank_scout',                'scout',                'جرموز / كشاف / جوال',            10),
  ('rank_group_leader',         'group_leader',         'سادوس / عريف طليعة / رائد رهط',  20),
  ('rank_senior_patrol_leader', 'senior_patrol_leader', 'كا / عريف أول / رائد أكبر',      30),
  ('rank_assistant_moaawen',    'assistant_moaawen',    'بالو / معاون قائد',              40),
  ('rank_assistant_mosaed',     'assistant_mosaed',     'باغيرا / مساعد قائد',            50),
  ('rank_unit_leader',          'unit_leader',          'أكيلا / قائد / شيخ عشيرة',       60);

INSERT INTO "DegreeType" ("id", "key", "labelAr", "order") VALUES
  ('degree_soft_claw',      'soft_claw',      'ناعم الظفر', 10),
  ('degree_first_star',     'first_star',     'نجم أول',    20),
  ('degree_second_star',    'second_star',    'نجم ثاني',   30),
  ('degree_beginner',       'beginner',       'المبتدئ',    40),
  ('degree_second_class',   'second_class',   'الثانية',    50),
  ('degree_first_class',    'first_class',    'الأولى',     60),
  ('degree_preparation',    'preparation',    'إعداد',      70),
  ('degree_training',       'training',       'تدريب',      80),
  ('degree_public_service', 'public_service', 'خدمة عامة',  90);

INSERT INTO "WoodBadgeLevel" ("id", "key", "labelAr", "order") VALUES
  ('wb_preparatory',          'preparatory',          'تحضيري شارة خشبية',                       10),
  ('wb_unit_leader',          'unit_leader',          'شارة خشبية - قائد وحدة - (2 حطبتين)',      20),
  ('wb_trainer_preparatory',  'trainer_preparatory',  'تحضيري مدرب كشفي',                        30),
  ('wb_trainer',              'trainer',              'مدرب كشفي (3 حطبات)',                     40),
  ('wb_designer_preparatory', 'designer_preparatory', 'تحضيري مصمم مسار',                        50),
  ('wb_designer',             'designer',             'مصمم مسار - قائد تدريب دولي (4 حطبات)',   60);

INSERT INTO "LeadershipBody" ("id", "key", "labelAr", "order") VALUES
  ('body_troop_council',          'troop_council',          'عضو مجلس فوج',                       10),
  ('body_training_council',       'training_council',       'عضو مجلس قيادة تدريب - مفوضية',      20),
  ('body_regional_commissionate', 'regional_commissionate', 'عضو مفوضية منطقة',                   30),
  ('body_general_commissionate',  'general_commissionate',  'عضو مفوضية عامة',                    40),
  ('body_general_assembly',       'general_assembly',       'عضو هيئة عامة',                      50),
  ('body_general_command',        'general_command',        'عضو قيادة عامة',                     60);

INSERT INTO "Language" ("id", "key", "labelAr", "labelEn", "order") VALUES
  ('lang_arabic',  'arabic',  'العربية',   'Arabic',  10),
  ('lang_english', 'english', 'الإنكليزية', 'English', 20),
  ('lang_french',  'french',  'الفرنسية',  'French',  30);

INSERT INTO "Hobby" ("id", "key", "labelAr", "labelEn", "order") VALUES
  ('hobby_design',      'design',      'التصميم',         'Design',           10),
  ('hobby_swimming',    'swimming',    'السباحة',         'Swimming',         20),
  ('hobby_football',    'football',    'كرة القدم',       'Football',         30),
  ('hobby_programming', 'programming', 'البرمجة',         'Programming',      40),
  ('hobby_climbing',    'climbing',    'التسلق',          'Climbing',         50),
  ('hobby_running',     'running',     'الجري',           'Running',          60),
  ('hobby_basketball',  'basketball',  'كرة السلة',       'Basketball',       70),
  ('hobby_boxing',      'boxing',      'الملاكمة',        'Boxing',           80),
  ('hobby_fitness',     'fitness',     'اللياقة البدنية', 'Fitness',          90),
  ('hobby_hunting',     'hunting',     'الصيد',           'Hunting, fishing', 100),
  ('hobby_camping',     'camping',     'التخييم',         'Camping',          110),
  ('hobby_teamwork',    'teamwork',    'العمل الجماعي',   'Teamwork',         120);

-- =====================================================================
-- Who keeps the scouting records (the troop's answer, 2026-12-08): ranks,
-- degrees, courses, studies, wood badges, leadership bodies and tasks are the
-- secretariat's work. The troop secretary and the registry officer keep
-- records.write; the unit administrator and the troop leader no longer hold
-- it (they read what their roles read). Written to the audit log like the
-- same change made in the application. The system administrator holds every
-- permission, as before.
-- =====================================================================
WITH removed AS (
  DELETE FROM "RolePermission"
   WHERE "permission" = 'records.write' AND "roleId" IN ('role_unit_admin', 'role_troop_leader')
  RETURNING "roleId"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_4b_' || gen_random_uuid()::text, 'role.permissions', NULL, 'role', r."id",
       json_build_object('key', r."key", 'removed', 'records.write', 'by', 'migration 20261208120000_profile_sections_6_8')::text
  FROM removed d JOIN "Role" r ON r."id" = d."roleId";

-- Their descriptions, where they still read as shipped.
UPDATE "Role" SET
  "description" = 'كلّ الصلاحيات ما عدا الصحية وتسجيل السجلّ الكشفي (عمل أمانة السرّ)، بما فيها الأعضاء السابقون. دورٌ في النظام، مستقلّ عن مهمة «عميد الفوج».'
 WHERE "id" = 'role_troop_leader'
   AND "description" = 'كلّ الصلاحيات ما عدا الصحية، بما فيها الأعضاء السابقون. دورٌ في النظام، مستقلّ عن مهمة «عميد الفوج».';
UPDATE "Role" SET
  "description" = 'لأعضاء وحدته: البيانات العامة والشخصية قراءةً وتعديلًا، الانتساب داخل الوحدة، رفع الوثائق. السجلّ الكشفي تسجّله أمانة السرّ.'
 WHERE "id" = 'role_unit_admin'
   AND "description" = 'لأعضاء وحدته: البيانات العامة والشخصية قراءةً وتعديلًا، الانتساب داخل الوحدة، السجلّات، رفع الوثائق.';

-- ---------- no direct access through Supabase's API ----------
ALTER TABLE public."Troop"                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Rank"                   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."DegreeType"             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."WoodBadgeLevel"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."LeadershipBody"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Language"               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Hobby"                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RankRecord"             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."DegreeRecord"           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ScoutingCourse"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."CourseParticipation"    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."LeadershipStudy"        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."StudyParticipation"     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."WoodBadgeQualification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."LeadershipMembership"   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ExternalPosition"       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ScoutingTask"           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."MemberLanguage"         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."MemberHobby"            ENABLE ROW LEVEL SECURITY;
