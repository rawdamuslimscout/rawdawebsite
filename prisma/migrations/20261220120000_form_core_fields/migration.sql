-- =====================================================================
-- Increment 13a: the official form as the troop names it
-- (docs/platform/13-form-builder-2.md §1; decision D125).
-- A draft may rename and reorder the official fields and sections, and
-- hide the official fields that nothing else in the system reads.
-- ADDITIVE: one function, one trigger and its function; two functions
-- replaced. No table, no column, no data: version 1 stays as published.
-- What the database holds to, whatever the code does:
--   - an official field's version is disabled (hidden) only when its key is
--     one of the 14 that nothing else reads (rf_core_field_hideable); its
--     sensitivity stays its floor, as before;
--   - an official section's version stays enabled;
--   - a file is VERIFIED when every section the published version asks a
--     field in is (a section whose fields are all hidden or disabled has
--     nothing to review). Version 1 asks a field in each of its 9 sections,
--     so nothing changes until a version hides a whole section's fields.
-- Rollback (rehearsed), in one transaction, refused once a configuration
-- (draft or published) hides an official field: restore
-- rf_field_version_guard() as 20261209210100_file_fields left it and
-- rf_member_verified_guard() as 20261209120000_profile_configuration left
-- it, drop the new trigger and the two new functions.
-- =====================================================================

-- ---------- the official fields that may be hidden (13 §1.3) ----------
/* The same list as HIDEABLE_CORE_KEYS in the code (a test compares them). */
CREATE FUNCTION rf_core_field_hideable(field_key text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT field_key IN (
    'member.placeOfBirth', 'member.maritalStatus', 'member.personalPhone', 'member.email', 'family.motherMaidenName',
    'member.nationality', 'member.civilRegistryNumber', 'member.civilRegistryPlace',
    'member.isEmployed', 'employment.currentJob',
    'member.firstScoutingDate', 'member.associationJoinDate',
    'general.languages', 'general.hobbies');
$$;

-- ---------- a field's version: 20261209210100's rules, an official field hidden only when hideable ----------
CREATE OR REPLACE FUNCTION rf_field_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d RECORD;
BEGIN
  SELECT "key", "source", "dataType", "sensitivityFloor", "lockedRequired" INTO d FROM "FieldDefinition" WHERE "id" = NEW."fieldId";
  IF NOT FOUND THEN
    RETURN NEW; -- the foreign key reports it
  END IF;
  IF rf_sensitivity_rank(NEW."sensitivity") < rf_sensitivity_rank(d."sensitivityFloor") THEN
    RAISE EXCEPTION 'RF_SENSITIVITY_BELOW_FLOOR' USING ERRCODE = '23514';
  END IF;
  IF d."lockedRequired" AND NOT (NEW."isRequired" AND NEW."isEnabled") THEN
    RAISE EXCEPTION 'RF_FIELD_LOCKED_REQUIRED' USING ERRCODE = '23514';
  END IF;
  IF d."source" = 'CORE' AND ((NOT NEW."isEnabled" AND NOT rf_core_field_hideable(d."key")) OR NEW."sensitivity" <> d."sensitivityFloor") THEN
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

-- ---------- an official section is renamed and reordered, never disabled ----------
CREATE FUNCTION rf_section_version_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT NEW."isEnabled" AND EXISTS (SELECT 1 FROM "ProfileSection" WHERE "id" = NEW."sectionId" AND "isCore") THEN
    RAISE EXCEPTION 'RF_CORE_SECTION_FIXED' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_section_version_guard BEFORE INSERT OR UPDATE ON "SectionVersion" FOR EACH ROW EXECUTE FUNCTION rf_section_version_guard();

-- ---------- a file: VERIFIED when every section with an asked field is (20261209120000's rule, narrowed) ----------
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
             WHERE EXISTS (SELECT 1 FROM "FieldVersion" fv
                             JOIN "FieldDefinition" d ON d."id" = fv."fieldId"
                            WHERE fv."schemaVersionId" = v."id" AND fv."isEnabled" AND d."sectionId" = ps."id")) AS k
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

ALTER FUNCTION rf_core_field_hideable(text) SET search_path = public, pg_temp;
ALTER FUNCTION rf_field_version_guard()     SET search_path = public, pg_temp;
ALTER FUNCTION rf_section_version_guard()   SET search_path = public, pg_temp;
ALTER FUNCTION rf_member_verified_guard()   SET search_path = public, pg_temp;
