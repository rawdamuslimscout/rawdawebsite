-- =====================================================================
-- Scouting registry, increment 4e: ranks by stage, and the lists of courses
-- and studies held year after year (02-member-registry.md §4, sections 6-7;
-- decisions D93-D98 in 06-decisions.md; the troop's answers of 2026-12-10).
--
-- ADDITIVE: 2 new tables (ScoutingCourseType, LeadershipStudyType), 1 new
-- nullable column (Rank.stageId), 2 new columns on ScoutingCourse and on
-- LeadershipStudy (typeId, year: filled for existing rows, then required),
-- 2 indexes, 2 CHECKs, 4 helper or guard functions, 18 new ranks (one per
-- name and stage), and the form's six combined ranks of 4b deactivated (kept,
-- valid where stored, no longer offered). No column is dropped:
-- ScoutingCourse.name, LeadershipStudy.name and LeadershipStudy.track stay,
-- as copies of their list entry's kept by the database (the release before
-- 4e reads them).
--
-- Existing courses and studies (none on production): one list entry per
-- distinct name (spaces and case ignored; per track for studies), named with
-- the first session's spelling, spaces trimmed and collapsed; each session
-- takes that name (the only existing value that may change: a session
-- spelled with other spaces or case) and its year: its start date's year,
-- or its end date's. A session with neither date has no knowable year: the
-- migration then refuses (give it a date first), rather than guess.
--
-- Rules that hold even if the application has a bug:
--   - a rank's stage never changes once set; a rank record of a rank with a
--     stage has that stage (filled when missing, refused when different);
--   - list entries are never deleted (deactivated instead), their names
--     aren't blank and are unique (spaces and case ignored; per track for
--     studies), and a study's track never changes;
--   - a session belongs to one list entry, has a year between 1900 and 2100,
--     which is its start date's year when it has one; its name (and a
--     study's track) is always its list entry's.
--
-- Rollback (rehearsed), in one transaction, only while nothing would be
-- lost: no rank record uses a rank of a stage, every session's year is its
-- start (or end) date's year, and every list entry has a session, no notes
-- and is active (afterwards: roll forward). DROP the triggers
-- rf_session_copy (ScoutingCourse, LeadershipStudy), rf_list_rename,
-- rf_shared_row_guard (ScoutingCourseType, LeadershipStudyType),
-- rf_fixed_columns_guard (Rank, LeadershipStudyType) and
-- rf_rank_record_stage (RankRecord); DROP the columns
-- ScoutingCourse."typeId", ScoutingCourse."year", LeadershipStudy."typeId"
-- and LeadershipStudy."year" (their CHECKs, indexes and foreign keys go with
-- them); DROP TABLE "ScoutingCourseType", "LeadershipStudyType"; activate
-- the six combined ranks again; DELETE the ranks that have a stage; DROP
-- COLUMN "Rank"."stageId"; DROP the functions rf_session_copy(),
-- rf_list_rename(), rf_rank_record_stage() and rf_list_name_key(text); then
-- delete this migration's row from _prisma_migrations.
-- =====================================================================

-- CreateTable
CREATE TABLE "ScoutingCourseType" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScoutingCourseType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadershipStudyType" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "track" "StudyTrack" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeadershipStudyType_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "Rank" ADD COLUMN     "stageId" TEXT;

-- AlterTable (required once filled, below)
ALTER TABLE "ScoutingCourse" ADD COLUMN     "typeId" TEXT,
ADD COLUMN     "year" INTEGER;

-- AlterTable (required once filled, below)
ALTER TABLE "LeadershipStudy" ADD COLUMN     "typeId" TEXT,
ADD COLUMN     "year" INTEGER;

-- CreateIndex
CREATE INDEX "LeadershipStudy_typeId_year_idx" ON "LeadershipStudy"("typeId", "year");

-- CreateIndex
CREATE INDEX "ScoutingCourse_typeId_year_idx" ON "ScoutingCourse"("typeId", "year");

-- AddForeignKey
ALTER TABLE "Rank" ADD CONSTRAINT "Rank_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "StageDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScoutingCourse" ADD CONSTRAINT "ScoutingCourse_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "ScoutingCourseType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadershipStudy" ADD CONSTRAINT "LeadershipStudy_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "LeadershipStudyType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =====================================================================
-- Existing sessions (4b): their list entries and years
-- =====================================================================

/* The key that makes two names the same entry: spaces trimmed and collapsed, case ignored. */
CREATE FUNCTION rf_list_name_key(name text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT lower(regexp_replace(btrim(name), '\s+', ' ', 'g'));
$$;

INSERT INTO "ScoutingCourseType" ("id", "name", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text,
       (array_agg(regexp_replace(btrim(c."name"), '\s+', ' ', 'g') ORDER BY c."createdAt", c."id"))[1],
       min(c."createdAt"),
       now() AT TIME ZONE 'UTC'
  FROM "ScoutingCourse" c
 GROUP BY rf_list_name_key(c."name");

UPDATE "ScoutingCourse" c
   SET "typeId" = t."id",
       "name" = t."name",
       "year" = EXTRACT(YEAR FROM coalesce(c."startDate", c."endDate"))::int
  FROM "ScoutingCourseType" t
 WHERE rf_list_name_key(t."name") = rf_list_name_key(c."name");

INSERT INTO "LeadershipStudyType" ("id", "name", "track", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text,
       (array_agg(regexp_replace(btrim(s."name"), '\s+', ' ', 'g') ORDER BY s."createdAt", s."id"))[1],
       s."track",
       min(s."createdAt"),
       now() AT TIME ZONE 'UTC'
  FROM "LeadershipStudy" s
 GROUP BY s."track", rf_list_name_key(s."name");

UPDATE "LeadershipStudy" s
   SET "typeId" = t."id",
       "name" = t."name",
       "year" = EXTRACT(YEAR FROM coalesce(s."startDate", s."endDate"))::int
  FROM "LeadershipStudyType" t
 WHERE t."track" = s."track" AND rf_list_name_key(t."name") = rf_list_name_key(s."name");

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "ScoutingCourse" WHERE "year" IS NULL) OR EXISTS (SELECT 1 FROM "LeadershipStudy" WHERE "year" IS NULL) THEN
    RAISE EXCEPTION 'RF_SESSION_YEAR_UNKNOWN: a course or study has no start or end date, so its year is unknown; give it a date, then apply again';
  END IF;
END $$;

ALTER TABLE "ScoutingCourse" ALTER COLUMN "typeId" SET NOT NULL, ALTER COLUMN "year" SET NOT NULL;
ALTER TABLE "LeadershipStudy" ALTER COLUMN "typeId" SET NOT NULL, ALTER COLUMN "year" SET NOT NULL;


-- =====================================================================
-- Rules
-- =====================================================================

-- ---------- list entries: named, unique, never deleted; a study's track is fixed ----------
ALTER TABLE "ScoutingCourseType" ADD CONSTRAINT "ScoutingCourseType_required" CHECK (btrim("name") <> '');
ALTER TABLE "LeadershipStudyType" ADD CONSTRAINT "LeadershipStudyType_required" CHECK (btrim("name") <> '');
CREATE UNIQUE INDEX "ScoutingCourseType_name_unique" ON "ScoutingCourseType" (rf_list_name_key("name"));
CREATE UNIQUE INDEX "LeadershipStudyType_name_unique" ON "LeadershipStudyType" ("track", rf_list_name_key("name"));
-- Functions of increment 4b: no deletion, a fixed identity; a fixed column.
CREATE TRIGGER rf_shared_row_guard BEFORE UPDATE OR DELETE ON "ScoutingCourseType"  FOR EACH ROW EXECUTE FUNCTION rf_shared_row_guard();
CREATE TRIGGER rf_shared_row_guard BEFORE UPDATE OR DELETE ON "LeadershipStudyType" FOR EACH ROW EXECUTE FUNCTION rf_shared_row_guard();
CREATE TRIGGER rf_fixed_columns_guard BEFORE UPDATE ON "LeadershipStudyType" FOR EACH ROW EXECUTE FUNCTION rf_fixed_columns_guard('track');

-- ---------- sessions: a year; its name (and track) are its list entry's ----------
ALTER TABLE "ScoutingCourse" ADD CONSTRAINT "ScoutingCourse_year" CHECK (
  "year" BETWEEN 1900 AND 2100 AND ("startDate" IS NULL OR "year" = EXTRACT(YEAR FROM "startDate")::int));
ALTER TABLE "LeadershipStudy" ADD CONSTRAINT "LeadershipStudy_year" CHECK (
  "year" BETWEEN 1900 AND 2100 AND ("startDate" IS NULL OR "year" = EXTRACT(YEAR FROM "startDate")::int));

/* A session's copy of its list entry's name (and a study's track), kept on every write. */
CREATE FUNCTION rf_session_copy() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'ScoutingCourse' THEN
    NEW."name" := coalesce((SELECT t."name" FROM "ScoutingCourseType" t WHERE t."id" = NEW."typeId"), NEW."name");
  ELSE
    SELECT coalesce(t."name", NEW."name"), coalesce(t."track", NEW."track") INTO NEW."name", NEW."track"
      FROM (SELECT 1) one LEFT JOIN "LeadershipStudyType" t ON t."id" = NEW."typeId";
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_session_copy BEFORE INSERT OR UPDATE ON "ScoutingCourse"  FOR EACH ROW EXECUTE FUNCTION rf_session_copy();
CREATE TRIGGER rf_session_copy BEFORE INSERT OR UPDATE ON "LeadershipStudy" FOR EACH ROW EXECUTE FUNCTION rf_session_copy();

/* A list entry renamed: its sessions' copies follow. */
CREATE FUNCTION rf_list_rename() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."name" IS DISTINCT FROM OLD."name" THEN
    IF TG_TABLE_NAME = 'ScoutingCourseType' THEN
      UPDATE "ScoutingCourse" SET "name" = NEW."name" WHERE "typeId" = NEW."id";
    ELSE
      UPDATE "LeadershipStudy" SET "name" = NEW."name" WHERE "typeId" = NEW."id";
    END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER rf_list_rename AFTER UPDATE ON "ScoutingCourseType"  FOR EACH ROW EXECUTE FUNCTION rf_list_rename();
CREATE TRIGGER rf_list_rename AFTER UPDATE ON "LeadershipStudyType" FOR EACH ROW EXECUTE FUNCTION rf_list_rename();

-- ---------- ranks: a rank's stage is fixed; its records have it ----------
CREATE TRIGGER rf_fixed_columns_guard BEFORE UPDATE ON "Rank" FOR EACH ROW EXECUTE FUNCTION rf_fixed_columns_guard('stageId');

CREATE FUNCTION rf_rank_record_stage() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  rank_stage text;
BEGIN
  SELECT r."stageId" INTO rank_stage FROM "Rank" r WHERE r."id" = NEW."rankId";
  IF rank_stage IS NOT NULL THEN
    IF NEW."stageId" IS NULL THEN
      NEW."stageId" := rank_stage;
    ELSIF NEW."stageId" <> rank_stage THEN
      RAISE EXCEPTION 'RF_RANK_STAGE' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_rank_record_stage BEFORE INSERT OR UPDATE ON "RankRecord" FOR EACH ROW EXECUTE FUNCTION rf_rank_record_stage();


-- =====================================================================
-- Ranks: one per name and stage (the troop's answer of 2026-12-10)
-- =====================================================================

-- The form's six ranks each named every stage («جرموز / كشاف / جوال»). Each
-- name is now a rank of its own stage, in the form's order (cubs, scouts,
-- rovers); بالو and باغيرا are the cubs', معاون قائد and مساعد قائد serve
-- both scouts and rovers (one rank of each stage).
INSERT INTO "Rank" ("id", "key", "labelAr", "stageId", "order") VALUES
  ('rank_cubs_scout',                  'cubs_scout',                  'جرموز',       'stg_cubs',   110),
  ('rank_cubs_group_leader',           'cubs_group_leader',           'سادوس',       'stg_cubs',   120),
  ('rank_cubs_senior_patrol_leader',   'cubs_senior_patrol_leader',   'كا',          'stg_cubs',   130),
  ('rank_cubs_assistant_moaawen',      'cubs_assistant_moaawen',      'بالو',        'stg_cubs',   140),
  ('rank_cubs_assistant_mosaed',       'cubs_assistant_mosaed',       'باغيرا',      'stg_cubs',   150),
  ('rank_cubs_unit_leader',            'cubs_unit_leader',            'أكيلا',       'stg_cubs',   160),
  ('rank_scouts_scout',                'scouts_scout',                'كشاف',        'stg_scouts', 210),
  ('rank_scouts_group_leader',         'scouts_group_leader',         'عريف طليعة',  'stg_scouts', 220),
  ('rank_scouts_senior_patrol_leader', 'scouts_senior_patrol_leader', 'عريف أول',    'stg_scouts', 230),
  ('rank_scouts_assistant_moaawen',    'scouts_assistant_moaawen',    'معاون قائد',  'stg_scouts', 240),
  ('rank_scouts_assistant_mosaed',     'scouts_assistant_mosaed',     'مساعد قائد',  'stg_scouts', 250),
  ('rank_scouts_unit_leader',          'scouts_unit_leader',          'قائد',        'stg_scouts', 260),
  ('rank_rovers_scout',                'rovers_scout',                'جوال',        'stg_rovers', 310),
  ('rank_rovers_group_leader',         'rovers_group_leader',         'رائد رهط',    'stg_rovers', 320),
  ('rank_rovers_senior_patrol_leader', 'rovers_senior_patrol_leader', 'رائد أكبر',   'stg_rovers', 330),
  ('rank_rovers_assistant_moaawen',    'rovers_assistant_moaawen',    'معاون قائد',  'stg_rovers', 340),
  ('rank_rovers_assistant_mosaed',     'rovers_assistant_mosaed',     'مساعد قائد',  'stg_rovers', 350),
  ('rank_rovers_unit_leader',          'rovers_unit_leader',          'شيخ عشيرة',   'stg_rovers', 360);

-- The combined ranks: kept for the records that use them, no longer offered.
UPDATE "Rank" SET "isActive" = false
 WHERE "id" IN ('rank_scout', 'rank_group_leader', 'rank_senior_patrol_leader', 'rank_assistant_moaawen', 'rank_assistant_mosaed', 'rank_unit_leader');


-- =====================================================================
-- Row Level Security, like every other table; fixed search_path
-- =====================================================================
ALTER TABLE public."ScoutingCourseType" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."LeadershipStudyType" ENABLE ROW LEVEL SECURITY;

ALTER FUNCTION rf_list_name_key(text)  SET search_path = public, pg_temp;
ALTER FUNCTION rf_session_copy()       SET search_path = public, pg_temp;
ALTER FUNCTION rf_list_rename()        SET search_path = public, pg_temp;
ALTER FUNCTION rf_rank_record_stage()  SET search_path = public, pg_temp;
