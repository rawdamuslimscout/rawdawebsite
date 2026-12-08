-- =====================================================================
-- Scouting registry, increment 4c: profile completion and four-eyes
-- verification (02-member-registry.md §9; question 14; decisions in
-- 06-decisions.md).
--
-- ADDITIVE: 3 new tables (MemberFieldResponse, SectionState,
-- SectionReview), 2 enums, 1 index on "Member" (registryStatus), 4 guard
-- functions. No existing column, row or rule changes; the members keep
-- their verification status (DRAFT). SectionState is filled from the audit
-- log: who changed each section of each member last, and when.
--
-- Rules that hold even if the application has a bug:
--   - a review is refused when its reviewer is the section's last editor
--     (four eyes), when the section changed after the reviewer opened it, or
--     when the member's file wasn't sent for review;
--   - a review is never changed or deleted; a request for changes says what
--     to correct;
--   - a member's file is VERIFIED only while each of the 9 sections has a
--     VERIFIED latest review and no change since; a new member starts DRAFT;
--   - the last editor of a section is never deleted nor moved;
--   - section and field keys are from the known set or format.
--
-- Rollback (rehearsed), in one transaction and in this order: DROP the
-- trigger rf_member_verified_guard on "Member" and the index
-- "Member_registryStatus_idx"; put every member's registryStatus back to
-- DRAFT (it only changes through this increment); DROP the 3 tables
-- (SectionReview, SectionState, MemberFieldResponse), the 2 enums
-- (ResponseState, ReviewDecision), the functions rf_section_review_guard(),
-- rf_section_state_guard(), rf_member_verified_guard() and
-- rf_section_lock(text, text); then delete this migration's row from
-- _prisma_migrations. Reviews and explicit answers recorded meanwhile are
-- lost (the audit log keeps who did what): roll forward instead once they
-- exist.
-- =====================================================================

-- CreateEnum
CREATE TYPE "ResponseState" AS ENUM ('UNKNOWN', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "ReviewDecision" AS ENUM ('VERIFIED', 'CHANGES_REQUESTED');

-- CreateTable
CREATE TABLE "MemberFieldResponse" (
    "memberId" TEXT NOT NULL,
    "fieldKey" TEXT NOT NULL,
    "state" "ResponseState" NOT NULL,
    "originalValue" TEXT,
    "recordedById" TEXT,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MemberFieldResponse_pkey" PRIMARY KEY ("memberId","fieldKey")
);

-- CreateTable
CREATE TABLE "SectionState" (
    "memberId" TEXT NOT NULL,
    "sectionKey" TEXT NOT NULL,
    "lastEditedById" TEXT,
    "lastEditedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SectionState_pkey" PRIMARY KEY ("memberId","sectionKey")
);

-- CreateTable
CREATE TABLE "SectionReview" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "sectionKey" TEXT NOT NULL,
    "decision" "ReviewDecision" NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "reviewerId" TEXT NOT NULL,
    "reviewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seenEditAt" TIMESTAMP(3),

    CONSTRAINT "SectionReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SectionReview_memberId_sectionKey_reviewedAt_idx" ON "SectionReview"("memberId", "sectionKey", "reviewedAt");

-- CreateIndex
CREATE INDEX "Member_registryStatus_idx" ON "Member"("registryStatus");

-- AddForeignKey
ALTER TABLE "MemberFieldResponse" ADD CONSTRAINT "MemberFieldResponse_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SectionState" ADD CONSTRAINT "SectionState_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SectionReview" ADD CONSTRAINT "SectionReview_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =====================================================================
-- Database rules
-- =====================================================================

ALTER TABLE "SectionState" ADD CONSTRAINT "SectionState_key" CHECK ("sectionKey" IN
  ('personal', 'education', 'residence', 'employment', 'health', 'emergency', 'scouting', 'leadership', 'general'));
ALTER TABLE "SectionReview"
  ADD CONSTRAINT "SectionReview_key" CHECK ("sectionKey" IN
    ('personal', 'education', 'residence', 'employment', 'health', 'emergency', 'scouting', 'leadership', 'general')),
  ADD CONSTRAINT "SectionReview_note" CHECK ("decision" = 'VERIFIED' OR btrim("note") <> '');
ALTER TABLE "MemberFieldResponse" ADD CONSTRAINT "MemberFieldResponse_key" CHECK ("fieldKey" ~ '^[a-z]+\.[A-Za-z]+$');

-- Edits and reviews of one section of one member take turns (no review can
-- slip past a change being saved at the same moment).
CREATE FUNCTION rf_section_lock(member_id text, section_key text) RETURNS void LANGUAGE sql AS $$
  SELECT pg_advisory_xact_lock(hashtext('rf_section:' || member_id || ':' || section_key));
$$;

-- ---------- the last editor of a section: never deleted, never moved ----------
CREATE FUNCTION rf_section_state_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW."memberId" <> OLD."memberId" OR NEW."sectionKey" <> OLD."sectionKey") THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  PERFORM rf_section_lock(NEW."memberId", NEW."sectionKey");
  RETURN NEW;
END $$;
CREATE TRIGGER rf_section_state_guard BEFORE INSERT OR UPDATE OR DELETE ON "SectionState"
  FOR EACH ROW EXECUTE FUNCTION rf_section_state_guard();

-- ---------- reviews: append-only, four eyes, never on a stale view ----------
CREATE TRIGGER rf_append_only BEFORE UPDATE OR DELETE ON "SectionReview"
  FOR EACH ROW EXECUTE FUNCTION rf_append_only();

CREATE FUNCTION rf_section_review_guard() RETURNS trigger LANGUAGE plpgsql AS $$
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
  NEW."reviewedAt" := clock_timestamp() AT TIME ZONE 'UTC'; -- stored as UTC, like every timestamp the application writes
  RETURN NEW;
END $$;
CREATE TRIGGER rf_section_review_guard BEFORE INSERT ON "SectionReview"
  FOR EACH ROW EXECUTE FUNCTION rf_section_review_guard();

-- ---------- a member's file: VERIFIED only when every section is ----------
CREATE FUNCTION rf_member_verified_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE unverified int;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."registryStatus" <> 'DRAFT' THEN
      RAISE EXCEPTION 'RF_MEMBER_MUST_START_DRAFT' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."registryStatus" = 'VERIFIED' AND OLD."registryStatus" IS DISTINCT FROM 'VERIFIED' THEN
    SELECT count(*) INTO unverified
      FROM unnest(ARRAY['personal', 'education', 'residence', 'employment', 'health', 'emergency', 'scouting', 'leadership', 'general']) AS k(key)
     WHERE NOT EXISTS (
       SELECT 1 FROM (
         SELECT r."decision", r."reviewedAt" FROM "SectionReview" r
          WHERE r."memberId" = NEW."id" AND r."sectionKey" = k.key
          ORDER BY r."reviewedAt" DESC, r."id" DESC LIMIT 1
       ) latest
       WHERE latest."decision" = 'VERIFIED'
         AND NOT EXISTS (SELECT 1 FROM "SectionState" s
                          WHERE s."memberId" = NEW."id" AND s."sectionKey" = k.key AND s."lastEditedAt" >= latest."reviewedAt"));
    IF unverified > 0 THEN
      RAISE EXCEPTION 'RF_MEMBER_NOT_VERIFIED' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_member_verified_guard BEFORE INSERT OR UPDATE OF "registryStatus" ON "Member"
  FOR EACH ROW EXECUTE FUNCTION rf_member_verified_guard();

ALTER FUNCTION rf_section_lock(text, text)  SET search_path = public, pg_temp;
ALTER FUNCTION rf_section_state_guard()     SET search_path = public, pg_temp;
ALTER FUNCTION rf_section_review_guard()    SET search_path = public, pg_temp;
ALTER FUNCTION rf_member_verified_guard()   SET search_path = public, pg_temp;

-- =====================================================================
-- Who changed each section last, from the audit log (the same mapping as
-- src/modules/registry/sections.ts). Changes recorded with no field changed
-- are not edits.
-- =====================================================================
INSERT INTO "SectionState" ("memberId", "sectionKey", "lastEditedById", "lastEditedAt")
SELECT DISTINCT ON (e."memberId", e."sectionKey") e."memberId", e."sectionKey", e."adminId", e."createdAt"
  FROM (
    SELECT a."targetId" AS "memberId", a."adminId", a."createdAt", k."sectionKey"
      FROM "AuditLog" a
      JOIN "Member" m ON m."id" = a."targetId"
     CROSS JOIN LATERAL unnest(CASE
         WHEN a."action" IN ('member.create', 'member.restricted.update') THEN ARRAY['personal']
         WHEN a."action" = 'member.update' AND a."meta" NOT LIKE '%"fields":""%' THEN ARRAY['personal']
         WHEN a."action" = 'member.personal.update' THEN
           CASE WHEN a."meta" LIKE '%isEmployed%' AND a."meta" ~ '"fields":"isEmployed"' THEN ARRAY['employment']
                WHEN a."meta" LIKE '%isEmployed%' THEN ARRAY['personal', 'employment']
                ELSE ARRAY['personal'] END
         WHEN a."action" LIKE 'member.address.%' THEN ARRAY['residence']
         WHEN a."action" LIKE 'member.education.%' THEN ARRAY['education']
         WHEN a."action" LIKE 'member.employment.%' THEN ARRAY['employment']
         WHEN a."action" LIKE 'member.emergency_contact.%' THEN ARRAY['emergency']
         WHEN a."action" = 'member.health.update' THEN ARRAY['health']
         WHEN a."action" = 'member.scouting.update' OR a."action" LIKE 'member.rank.%' OR a."action" LIKE 'member.degree.%'
           OR a."action" LIKE 'member.course.%' OR a."action" LIKE 'member.task.%' THEN ARRAY['scouting']
         WHEN a."action" LIKE 'member.study.%' OR a."action" LIKE 'member.wood_badge.%'
           OR a."action" LIKE 'member.leadership_body.%' OR a."action" LIKE 'member.external_position.%' THEN ARRAY['leadership']
         WHEN a."action" IN ('member.languages.update', 'member.hobbies.update') THEN ARRAY['general']
         ELSE ARRAY[]::text[] END) AS k("sectionKey")
     WHERE a."resource" = 'member'
  ) e
 ORDER BY e."memberId", e."sectionKey", e."createdAt" DESC;

-- ---------- no direct access through Supabase's API ----------
ALTER TABLE public."MemberFieldResponse" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."SectionState"        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."SectionReview"       ENABLE ROW LEVEL SECURITY;
