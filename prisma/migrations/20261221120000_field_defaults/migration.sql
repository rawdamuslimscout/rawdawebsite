-- =====================================================================
-- Increment 13b: forms and default values
-- (docs/platform/13-form-builder-2.md §2; decision D125).
-- A custom field may have a default value: the value a member's form starts
-- with when the member has none, stored in the file only when the form is
-- saved. Publishing never writes it anywhere.
-- ADDITIVE: one nullable column, empty; one function replaced; one check
-- widened. No data.
-- What the database holds to, whatever the code does:
--   - only a custom field that is not a file has a default;
--   - in the form's own format for its type (a number, a date, YES or NO,
--     option keys of the field's own options joined by commas);
--   - published versions stay frozen (rf_config_row_guard, row by row);
--   - an explicit answer («غير معروف», «لا ينطبق») may be recorded on any field
--     of the configuration: 4c's key check predates the troop's own fields,
--     whose keys hold digits and underscores (custom.f12, custom.shirt_size),
--     and refused them; the foreign key to FieldDefinition holds the rest.
-- Rollback (rehearsed), in one transaction, refused once a configuration
-- (draft or published) has a default or an explicit answer is recorded on a
-- key 4c's check refuses: restore rf_field_version_guard() as
-- 20261220120000_form_core_fields left it and 4c's check, drop the column.
-- =====================================================================

ALTER TABLE "FieldVersion" ADD COLUMN "defaultValue" TEXT;

-- ---------- explicit answers on the troop's own fields too ----------
ALTER TABLE "MemberFieldResponse" DROP CONSTRAINT "MemberFieldResponse_key";
ALTER TABLE "MemberFieldResponse" ADD CONSTRAINT "MemberFieldResponse_key" CHECK ("fieldKey" ~ '^[a-z]+\.[A-Za-z][A-Za-z0-9_]*$');

-- ---------- a field's version: 13a's rules, and its default value ----------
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
  -- A default value (13b): a custom field's, not a file's, in the form's own format;
  -- a select's keys are its own options'. The code checks the rest (limits, active options).
  IF NEW."defaultValue" IS NOT NULL THEN
    IF d."source" <> 'CUSTOM' OR d."dataType" IN ('FILE', 'RECORDS') THEN
      RAISE EXCEPTION 'RF_FIELD_DEFAULT_NOT_ALLOWED' USING ERRCODE = '23514';
    END IF;
    IF btrim(NEW."defaultValue") = '' OR length(NEW."defaultValue") > 2000
       OR (d."dataType" = 'INTEGER' AND NEW."defaultValue" !~ '^-?[0-9]{1,12}$')
       OR (d."dataType" = 'DECIMAL' AND NEW."defaultValue" !~ '^-?[0-9]{1,12}(\.[0-9]{1,6})?$')
       OR (d."dataType" = 'DATE' AND NEW."defaultValue" !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
       OR (d."dataType" = 'DATETIME' AND NEW."defaultValue" !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$')
       OR (d."dataType" = 'ANSWER' AND NEW."defaultValue" NOT IN ('YES', 'NO'))
       OR (d."dataType" = 'SINGLE_SELECT' AND position(',' IN NEW."defaultValue") > 0)
       OR (d."dataType" IN ('SINGLE_SELECT', 'MULTI_SELECT') AND EXISTS (
             SELECT 1 FROM unnest(string_to_array(NEW."defaultValue", ',')) AS k("key")
              WHERE NOT EXISTS (SELECT 1 FROM "FieldOption" o WHERE o."fieldId" = NEW."fieldId" AND o."key" = k."key")))
    THEN
      RAISE EXCEPTION 'RF_FIELD_DEFAULT_INVALID' USING ERRCODE = '23514';
    END IF;
  END IF;
  -- A document is uploaded or it is not: a file field takes no "unknown" / "not applicable".
  IF d."dataType" = 'FILE' AND (NEW."allowUnknown" OR NEW."allowNotApplicable") THEN
    RAISE EXCEPTION 'RF_FILE_FIELD_NO_EXPLICIT_ANSWER' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

ALTER FUNCTION rf_field_version_guard() SET search_path = public, pg_temp;
