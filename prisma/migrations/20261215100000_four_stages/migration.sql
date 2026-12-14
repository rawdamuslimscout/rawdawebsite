-- =====================================================================
-- The four stages and their ages (the user, 2026-12-14; decision D110 in
-- docs/platform/06-decisions.md; 09-join-applications.md §2).
-- «الجراميز والزهرات» 7–10, «الكشافة والمرشدات» 10–14, «الكشاف المتقدّم»
-- (boys and girls) 14–17, «الجوّالة» 17–24: each stage from the birthday of
-- its first age until the birthday of its last (a child who turns 10 is a
-- scout). Used to suggest a new member's unit (increment 9b) and shown
-- across the system and the website.
-- ADDITIVE for the schema: two columns on "StageDefinition" ("fromAge",
-- "untilAge") with a CHECK, and a function and its trigger: two active
-- stages never share an age. The rest is data, each change written to the
-- audit log like the same change made in the application:
--   - the stages' ages, as numbers and as text; the first stage renamed
--     «الجراميز والزهرات» (members «جراميز»), the rovers after the new stage;
--   - a fourth stage, «الكشاف المتقدّم» (key advanced), with the scouts'
--     unit and group terms and naming hints and the scouts' stage titles of
--     the positions, so its units read as they did; the advanced badge guide
--     becomes its guide (until now the guide of no stage, set on a unit);
--   - on a site whose stage pages exist: a page for it, after the scouts'
--     page, with a short description to edit; the two units on the scouts'
--     page published «من ١٥ إلى ١٧ سنة» point at it; the stage pages'
--     ages follow the four stages, the first page renamed; the units' own
--     ages, where they read as found, are cleared, so the site shows their
--     stage's; «الأشبال (ذكور)» on a unit becomes «الجراميز (ذكور)», and
--     «أشبال» in the activity that names them.
-- Nothing is deleted. Dated items (news, events, camps, the gallery's
-- captions) keep the words of their day.
-- Rollback (rehearsed), in one transaction, only while the new stage has no
-- rank, rank record, degree record or unit of its own besides the two moved
-- here: point the two units back at the scouts' page; DELETE the new page
-- if no unit points at it; set the advanced guide's stage back to NULL;
-- delete the new stage's position titles and the stage; put back the texts
-- this migration changed, as its audit entries name them; DROP TRIGGER
-- rf_stage_ages ON "StageDefinition"; DROP FUNCTION rf_stage_ages(); DROP
-- the CHECK and the two columns; delete this migration's row from
-- _prisma_migrations (the audit entries stay: the log is append-only).
-- =====================================================================

ALTER TABLE "StageDefinition" ADD COLUMN "fromAge" INTEGER;
ALTER TABLE "StageDefinition" ADD COLUMN "untilAge" INTEGER;

ALTER TABLE "StageDefinition" ADD CONSTRAINT "StageDefinition_ages" CHECK (
  ("fromAge" IS NULL OR "fromAge" BETWEEN 3 AND 99)
  AND ("untilAge" IS NULL OR "untilAge" BETWEEN 4 AND 100)
  AND ("fromAge" IS NULL OR "untilAge" IS NULL OR "fromAge" < "untilAge"));

-- Two active stages never share an age: a child's age names one stage.
CREATE FUNCTION rf_stage_ages() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT NEW."isActive" OR (NEW."fromAge" IS NULL AND NEW."untilAge" IS NULL) THEN
    RETURN NEW;
  END IF;
  -- Ages the wrong way round: refused by the CHECK "StageDefinition_ages", by its name.
  IF NEW."fromAge" IS NOT NULL AND NEW."untilAge" IS NOT NULL AND NEW."fromAge" >= NEW."untilAge" THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('rf_stage_ages', 0));
  IF EXISTS (
    SELECT 1 FROM "StageDefinition" s
     WHERE s."id" <> NEW."id" AND s."isActive" AND (s."fromAge" IS NOT NULL OR s."untilAge" IS NOT NULL)
       AND int4range(coalesce(s."fromAge", 0), coalesce(s."untilAge", 1000))
           && int4range(coalesce(NEW."fromAge", 0), coalesce(NEW."untilAge", 1000))) THEN
    RAISE EXCEPTION 'RF_STAGE_AGES_OVERLAP' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION rf_stage_ages() SET search_path = public, pg_temp;
CREATE TRIGGER rf_stage_ages BEFORE INSERT OR UPDATE ON "StageDefinition"
  FOR EACH ROW EXECUTE FUNCTION rf_stage_ages();

-- =====================================================================
-- The registry's stages
-- =====================================================================

-- The rovers make room for the new stage.
UPDATE "StageDefinition" SET "order" = 4 WHERE "id" = 'stg_rovers' AND "order" = 3;

UPDATE "StageDefinition" SET "fromAge" = 7, "untilAge" = 10, "ageRange" = '7–10',
       "labelAr" = 'الجراميز والزهرات', "memberTermMaleAr" = 'جراميز'
 WHERE "id" = 'stg_cubs';
UPDATE "StageDefinition" SET "fromAge" = 10, "untilAge" = 14, "ageRange" = '10–14' WHERE "id" = 'stg_scouts';
UPDATE "StageDefinition" SET "fromAge" = 17, "untilAge" = 24, "ageRange" = '17–24' WHERE "id" = 'stg_rovers';

INSERT INTO "StageDefinition" ("id", "key", "labelAr", "memberTermMaleAr", "memberTermFemaleAr", "ageRange",
                               "unitTermAr", "unitTermFemaleAr", "groupTermAr", "unitNamingHint", "groupNamingHint",
                               "order", "isActive", "fromAge", "untilAge")
SELECT 'stg_advanced', 'advanced', 'الكشاف المتقدّم', 'متقدّمون', 'متقدّمات', '14–17',
       s."unitTermAr", s."unitTermFemaleAr", s."groupTermAr", s."unitNamingHint", s."groupNamingHint",
       3, true, 14, 17
  FROM "StageDefinition" s WHERE s."id" = 'stg_scouts';

INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d110_' || gen_random_uuid()::text, 'stage.update', NULL, 'stage', s."id",
       json_build_object('fields', CASE s."id" WHEN 'stg_cubs' THEN 'fromAge,untilAge,ageRange,labelAr,memberTermMaleAr'
                                               WHEN 'stg_rovers' THEN 'fromAge,untilAge,ageRange,order'
                                               ELSE 'fromAge,untilAge,ageRange' END,
                         'by', 'migration 20261215100000_four_stages')::text
  FROM "StageDefinition" s WHERE s."id" IN ('stg_cubs', 'stg_scouts', 'stg_rovers');
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d110_' || gen_random_uuid()::text, 'stage.create', NULL, 'stage', s."id",
       json_build_object('key', s."key", 'terms', 'from stg_scouts', 'by', 'migration 20261215100000_four_stages')::text
  FROM "StageDefinition" s WHERE s."id" = 'stg_advanced';

-- The positions' titles: the scouts' ones, so the advanced units' leaders keep their titles.
WITH copied AS (
  INSERT INTO "PositionTitle" ("id", "positionId", "stageId", "titleAr")
  SELECT 'ptitle_adv_' || gen_random_uuid()::text, t."positionId", 'stg_advanced', t."titleAr"
    FROM "PositionTitle" t WHERE t."stageId" = 'stg_scouts'
  RETURNING "positionId"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d110_' || gen_random_uuid()::text, 'position.update', NULL, 'position', c."positionId",
       json_build_object('fields', 'titles', 'stage', 'stg_advanced', 'by', 'migration 20261215100000_four_stages')::text
  FROM copied c;

-- The advanced badge guide: until now the guide of no stage (D106), now the new stage's.
WITH linked AS (
  UPDATE "BadgeGuide" SET "stageId" = 'stg_advanced', "updatedAt" = now() AT TIME ZONE 'UTC'
   WHERE "key" = 'advanced' AND "stageId" IS NULL
  RETURNING "id"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d110_' || gen_random_uuid()::text, 'guide.update', NULL, 'badge-guide', l."id",
       json_build_object('fields', 'stageId', 'by', 'migration 20261215100000_four_stages')::text
  FROM linked l;

-- =====================================================================
-- The website, where its stage pages exist (production): a unit's stage
-- follows the page it points at. A fresh database gets its pages from the
-- seed.
-- =====================================================================

INSERT INTO "ScoutStage" ("id", "slug", "title", "ageRange", "description", "icon", "order")
SELECT 'stage_kashaf_mutaqaddem', 'kashaf-mutaqaddem', 'الكشاف المتقدّم', 'من ١٤ إلى ١٧ سنة',
       'مرحلة الكشاف المتقدّم للفتيان والفتيات، من ١٤ إلى ١٧ سنة: مسؤوليات أكبر ضمن الفرقة، ومهارات كشفية وقيادية أعمق، استعدادًا لمرحلة الجوّالة.',
       'flag', p."order" + 1
  FROM "ScoutStage" p WHERE p."slug" = 'kashafa-morshedat'
    AND NOT EXISTS (SELECT 1 FROM "ScoutStage" x WHERE x."slug" = 'kashaf-mutaqaddem');
WITH moved AS (
  UPDATE "ScoutStage" SET "order" = "order" + 1
   WHERE "slug" = 'jawwala-dalilat'
     AND EXISTS (SELECT 1 FROM "ScoutStage" x WHERE x."id" = 'stage_kashaf_mutaqaddem')
     AND "order" <= (SELECT "order" FROM "ScoutStage" WHERE "id" = 'stage_kashaf_mutaqaddem')
  RETURNING "id"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d110_' || gen_random_uuid()::text, 'update', NULL, 'scout-stages', m."id",
       json_build_object('fields', 'order', 'by', 'migration 20261215100000_four_stages')::text
  FROM moved m;
UPDATE "StageDefinition" SET "scoutStageId" = 'stage_kashaf_mutaqaddem'
 WHERE "id" = 'stg_advanced' AND EXISTS (SELECT 1 FROM "ScoutStage" x WHERE x."id" = 'stage_kashaf_mutaqaddem');
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d110_' || gen_random_uuid()::text, 'create', NULL, 'scout-stages', 'stage_kashaf_mutaqaddem',
       json_build_object('by', 'migration 20261215100000_four_stages')::text
 WHERE EXISTS (SELECT 1 FROM "ScoutStage" x WHERE x."id" = 'stage_kashaf_mutaqaddem');

-- The stage pages' names and ages, where they read as found.
WITH changed AS (
  UPDATE "ScoutStage" s SET
    "title" = CASE WHEN s."slug" = 'ashbal-zahrat' AND s."title" = 'الأشبال والزهرات' THEN 'الجراميز والزهرات' ELSE s."title" END,
    "ageRange" = CASE
      WHEN s."slug" = 'ashbal-zahrat' AND s."ageRange" = 'من ٧ إلى ١١ سنة' THEN 'من ٧ إلى ١٠ سنوات'
      WHEN s."slug" = 'kashafa-morshedat' AND s."ageRange" = 'من ١٢ إلى ١٦ سنة' THEN 'من ١٠ إلى ١٤ سنة'
      ELSE s."ageRange" END
   WHERE (s."slug" = 'ashbal-zahrat' AND (s."title" = 'الأشبال والزهرات' OR s."ageRange" = 'من ٧ إلى ١١ سنة'))
      OR (s."slug" = 'kashafa-morshedat' AND s."ageRange" = 'من ١٢ إلى ١٦ سنة')
  RETURNING s."id"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d110_' || gen_random_uuid()::text, 'update', NULL, 'scout-stages', c."id",
       json_build_object('by', 'migration 20261215100000_four_stages')::text
  FROM changed c;

-- The advanced units: on the scouts' page, published «من ١٥ إلى ١٧ سنة».
WITH moved AS (
  UPDATE "OrgNode" n SET "stageId" = 'stage_kashaf_mutaqaddem', "ageRange" = ''
   WHERE n."kind" = 'unit' AND n."ageRange" = 'من ١٥ إلى ١٧ سنة'
     AND n."stageId" = (SELECT "id" FROM "ScoutStage" WHERE "slug" = 'kashafa-morshedat')
     AND EXISTS (SELECT 1 FROM "ScoutStage" x WHERE x."id" = 'stage_kashaf_mutaqaddem')
  RETURNING n."id"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d110_' || gen_random_uuid()::text, 'update', NULL, 'org-nodes', m."id",
       json_build_object('fields', 'stageId,ageRange', 'by', 'migration 20261215100000_four_stages')::text
  FROM moved m;

-- The other units' own ages, where they read as found, give way to their stage's.
WITH cleared AS (
  UPDATE "OrgNode" n SET
    "ageRange" = CASE
      WHEN n."ageRange" = 'من ٩ إلى ١١ سنة' AND n."stageId" = (SELECT "id" FROM "ScoutStage" WHERE "slug" = 'ashbal-zahrat') THEN ''
      WHEN n."ageRange" = 'من ١٢ إلى ١٤ سنة' AND n."stageId" = (SELECT "id" FROM "ScoutStage" WHERE "slug" = 'kashafa-morshedat') THEN ''
      ELSE n."ageRange" END,
    "section" = CASE WHEN n."section" = 'الأشبال (ذكور)' THEN 'الجراميز (ذكور)' ELSE n."section" END
   WHERE n."kind" = 'unit'
     AND ((n."ageRange" = 'من ٩ إلى ١١ سنة' AND n."stageId" = (SELECT "id" FROM "ScoutStage" WHERE "slug" = 'ashbal-zahrat'))
       OR (n."ageRange" = 'من ١٢ إلى ١٤ سنة' AND n."stageId" = (SELECT "id" FROM "ScoutStage" WHERE "slug" = 'kashafa-morshedat'))
       OR n."section" = 'الأشبال (ذكور)')
  RETURNING n."id"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d110_' || gen_random_uuid()::text, 'update', NULL, 'org-nodes', c."id",
       json_build_object('fields', 'ageRange,section', 'by', 'migration 20261215100000_four_stages')::text
  FROM cleared c;

-- The activity that names the first stage («الأشبال»، «للأشبال»…).
WITH renamed AS (
  UPDATE "Activity" a SET "title" = replace(a."title", 'أشبال', 'جراميز'),
                          "description" = replace(a."description", 'أشبال', 'جراميز')
   WHERE a."title" LIKE '%أشبال%' OR a."description" LIKE '%أشبال%'
  RETURNING a."id"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d110_' || gen_random_uuid()::text, 'update', NULL, 'activities', r."id",
       json_build_object('fields', 'title,description', 'by', 'migration 20261215100000_four_stages')::text
  FROM renamed r;
