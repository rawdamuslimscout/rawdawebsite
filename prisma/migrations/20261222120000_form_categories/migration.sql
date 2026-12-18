-- =====================================================================
-- Increment 13c: sections and fields per member category
-- (docs/platform/13-form-builder-2.md §3; decision D125).
-- A section of the troop's own, the official sections employment,
-- leadership and general, and a custom field may be limited, in one
-- configuration version, to member categories: the stage of the member's
-- current unit, and leaders (a leadership position of the troop or of a
-- unit held today, the senior patrol leader excepted). Several combine
-- with "or"; none means everyone. Outside its categories a section or field
-- is not asked of the member; nothing a member stored is changed.
-- ADDITIVE: one enum, one empty table, four functions; one function
-- replaced. No data.
-- What the database holds to, whatever the code does:
--   - a category limits exactly one section or one field, of the version
--     it belongs to; a stage exactly when it is a stage's; once each;
--   - only the troop's own sections, employment, leadership and general,
--     and custom fields, are limited (the other official sections are read
--     by the rest of the system for every member);
--   - published versions stay frozen (rf_config_row_guard, row by row);
--   - a file becomes VERIFIED when every section asked of its member (in
--     their categories, and asking them at least one field in theirs) is.
-- Rollback (rehearsed), in one transaction, refused once a configuration
-- (draft or published) limits anything: restore rf_member_verified_guard()
-- as 20261220120000_form_core_fields left it, drop the functions, the table
-- and the enum.
-- =====================================================================

-- CreateEnum
CREATE TYPE "FormCategoryKind" AS ENUM ('STAGE', 'LEADERS');

-- CreateTable
CREATE TABLE "FormCategory" (
    "id" TEXT NOT NULL,
    "schemaVersionId" TEXT NOT NULL,
    "sectionId" TEXT,
    "fieldId" TEXT,
    "kind" "FormCategoryKind" NOT NULL,
    "stageId" TEXT,

    CONSTRAINT "FormCategory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FormCategory_schemaVersionId_idx" ON "FormCategory"("schemaVersionId");

-- AddForeignKey
ALTER TABLE "FormCategory" ADD CONSTRAINT "FormCategory_schemaVersionId_fkey" FOREIGN KEY ("schemaVersionId") REFERENCES "ProfileSchemaVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormCategory" ADD CONSTRAINT "FormCategory_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "ProfileSection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormCategory" ADD CONSTRAINT "FormCategory_fieldId_fkey" FOREIGN KEY ("fieldId") REFERENCES "FieldDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormCategory" ADD CONSTRAINT "FormCategory_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "StageDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- =====================================================================
-- Database rules
-- =====================================================================

-- ---------- one section or one field; a stage exactly for a stage's; once each ----------
ALTER TABLE "FormCategory"
  ADD CONSTRAINT "FormCategory_one_target" CHECK (num_nonnulls("sectionId", "fieldId") = 1),
  ADD CONSTRAINT "FormCategory_stage" CHECK (("kind" = 'STAGE') = ("stageId" IS NOT NULL));
CREATE UNIQUE INDEX "FormCategory_once" ON "FormCategory" ("schemaVersionId", COALESCE("sectionId", ''), COALESCE("fieldId", ''), "kind", COALESCE("stageId", ''));

-- ---------- the official sections that may be limited (the code's list; a test compares them) ----------
CREATE FUNCTION rf_section_limitable(section_key text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT section_key IN ('employment', 'leadership', 'general');
$$;

-- ---------- what may be limited, in its own version ----------
CREATE FUNCTION rf_form_category_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s RECORD; f RECORD;
BEGIN
  IF NEW."sectionId" IS NOT NULL THEN
    SELECT "key", "isCore" INTO s FROM "ProfileSection" WHERE "id" = NEW."sectionId";
    IF FOUND AND s."isCore" AND NOT rf_section_limitable(s."key") THEN
      RAISE EXCEPTION 'RF_CATEGORY_NOT_ALLOWED' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "SectionVersion" WHERE "schemaVersionId" = NEW."schemaVersionId" AND "sectionId" = NEW."sectionId") THEN
      RAISE EXCEPTION 'RF_CATEGORY_NOT_ALLOWED' USING ERRCODE = '23514';
    END IF;
  ELSE
    SELECT "source" INTO f FROM "FieldDefinition" WHERE "id" = NEW."fieldId";
    IF FOUND AND f."source" <> 'CUSTOM' THEN
      RAISE EXCEPTION 'RF_CATEGORY_NOT_ALLOWED' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "FieldVersion" WHERE "schemaVersionId" = NEW."schemaVersionId" AND "fieldId" = NEW."fieldId") THEN
      RAISE EXCEPTION 'RF_CATEGORY_NOT_ALLOWED' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_form_category_guard BEFORE INSERT OR UPDATE ON "FormCategory" FOR EACH ROW EXECUTE FUNCTION rf_form_category_guard();
-- Frozen once published, like the rest of a version (fires first: triggers run by name).
CREATE TRIGGER rf_config_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "FormCategory" FOR EACH ROW EXECUTE FUNCTION rf_config_row_guard();

-- ---------- a member's categories, as the code reads them ----------
/* The stage of the member's current unit (the placement without an end); none without one. */
CREATE FUNCTION rf_member_stage(member_id text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT sd."id"
    FROM "UnitMembership" um
    JOIN "OrgNode" o ON o."id" = um."unitId"
    JOIN "StageDefinition" sd ON sd."scoutStageId" = o."stageId"
   WHERE um."memberId" = member_id AND um."endDate" IS NULL
   LIMIT 1;
$$;

/* A leader: a leadership position of the troop or of a unit held today (Beirut), not the senior patrol leader's. */
CREATE FUNCTION rf_member_is_leader(member_id text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM "OfficialAssignment" a JOIN "Position" p ON p."id" = a."positionId"
     WHERE a."memberId" = member_id
       AND p."category" = 'LEADERSHIP' AND p."level" IN ('TROOP', 'UNIT') AND p."key" <> 'senior_patrol_leader'
       AND a."startDate" <= (now() AT TIME ZONE 'Asia/Beirut')::date
       AND (a."endDate" IS NULL OR a."endDate" > (now() AT TIME ZONE 'Asia/Beirut')::date));
$$;

/* Whether a section (or a field) of a version is asked of the member: no category, or one of theirs. */
CREATE FUNCTION rf_form_category_holds(member_id text, version_id text, section_id text, field_id text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT NOT EXISTS (SELECT 1 FROM "FormCategory" c
                      WHERE c."schemaVersionId" = version_id
                        AND c."sectionId" IS NOT DISTINCT FROM section_id AND c."fieldId" IS NOT DISTINCT FROM field_id)
      OR EXISTS (SELECT 1 FROM "FormCategory" c
                  WHERE c."schemaVersionId" = version_id
                    AND c."sectionId" IS NOT DISTINCT FROM section_id AND c."fieldId" IS NOT DISTINCT FROM field_id
                    AND ((c."kind" = 'LEADERS' AND rf_member_is_leader(member_id))
                      OR (c."kind" = 'STAGE' AND c."stageId" = rf_member_stage(member_id))));
$$;

-- ---------- a verified file: every section asked of its member ----------
CREATE OR REPLACE FUNCTION rf_member_verified_guard() RETURNS trigger LANGUAGE plpgsql AS $$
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
      FROM (SELECT ps."key" FROM "ProfileSection" ps
              JOIN "SectionVersion" sv ON sv."sectionId" = ps."id" AND sv."isEnabled"
              JOIN "ProfileSchemaVersion" v ON v."id" = sv."schemaVersionId" AND v."status" = 'PUBLISHED'
             WHERE rf_form_category_holds(NEW."id", v."id", ps."id", NULL)
               AND EXISTS (SELECT 1 FROM "FieldVersion" fv
                             JOIN "FieldDefinition" d ON d."id" = fv."fieldId"
                            WHERE fv."schemaVersionId" = v."id" AND fv."isEnabled" AND d."sectionId" = ps."id"
                              AND rf_form_category_holds(NEW."id", v."id", NULL, fv."fieldId"))) AS k
     WHERE NOT EXISTS (
       SELECT 1 FROM (
         SELECT r."decision", r."reviewedAt" FROM "SectionReview" r
          WHERE r."memberId" = NEW."id" AND r."sectionKey" = k."key"
          ORDER BY r."reviewedAt" DESC, r."id" DESC LIMIT 1
       ) latest
       WHERE latest."decision" = 'VERIFIED'
         AND NOT EXISTS (SELECT 1 FROM "SectionState" s
                          WHERE s."memberId" = NEW."id" AND s."sectionKey" = k."key" AND s."lastEditedAt" >= latest."reviewedAt"));
    IF unverified > 0 THEN
      RAISE EXCEPTION 'RF_MEMBER_NOT_VERIFIED' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;

ALTER FUNCTION rf_section_limitable(text)                    SET search_path = public, pg_temp;
ALTER FUNCTION rf_form_category_guard()                      SET search_path = public, pg_temp;
ALTER FUNCTION rf_member_stage(text)                         SET search_path = public, pg_temp;
ALTER FUNCTION rf_member_is_leader(text)                     SET search_path = public, pg_temp;
ALTER FUNCTION rf_form_category_holds(text, text, text, text) SET search_path = public, pg_temp;
ALTER FUNCTION rf_member_verified_guard()                    SET search_path = public, pg_temp;

-- ---------- no direct access through Supabase's API ----------
ALTER TABLE public."FormCategory" ENABLE ROW LEVEL SECURITY;
