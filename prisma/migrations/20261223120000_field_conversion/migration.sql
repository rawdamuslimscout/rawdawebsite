-- =====================================================================
-- Increment 13d: changing a custom field's data type, never in place
-- (docs/platform/13-form-builder-2.md §4; 03-form-builder.md §6; D125).
-- A field of the troop's own whose type must change is replaced, in a
-- draft, by a new field of the new type that remembers the field it
-- replaces; the old one is disabled with every original value kept.
-- Once published, a person converts the values into the new field,
-- member by member, with a preview; values that don't convert are listed
-- for a person to handle. Nothing is reinterpreted in place.
-- ADDITIVE: one nullable column, its index and foreign key; one function
-- replaced. No data.
-- What the database holds to, whatever the code does:
--   - the link is set when the new field is created, and never changes;
--   - both fields are the troop's own, neither a file, of different types,
--     in the same section, never in the health section, the new one at
--     least as sensitive by its floor as the old one.
-- Rollback (rehearsed), in one transaction, refused once a field
-- replaces another: restore rf_field_definition_guard() as
-- 20261209210100_file_fields left it, drop the column.
-- =====================================================================

-- AlterTable
ALTER TABLE "FieldDefinition" ADD COLUMN     "convertedFromId" TEXT;

-- CreateIndex
CREATE INDEX "FieldDefinition_convertedFromId_idx" ON "FieldDefinition"("convertedFromId");

-- AddForeignKey
ALTER TABLE "FieldDefinition" ADD CONSTRAINT "FieldDefinition_convertedFromId_fkey" FOREIGN KEY ("convertedFromId") REFERENCES "FieldDefinition"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- =====================================================================
-- Database rules
-- =====================================================================

-- ---------- a field's identity, now with the field it replaces ----------
CREATE OR REPLACE FUNCTION rf_field_definition_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE section_key text; old_field RECORD;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW."id" <> OLD."id" OR NEW."key" <> OLD."key" OR NEW."source" <> OLD."source" OR NEW."dataType" <> OLD."dataType"
       OR NEW."sectionId" <> OLD."sectionId" OR NEW."sensitivityFloor" <> OLD."sensitivityFloor"
       OR NEW."lockedRequired" <> OLD."lockedRequired" OR NEW."createdAt" <> OLD."createdAt"
       OR NEW."documentCategory" IS DISTINCT FROM OLD."documentCategory"
       OR NEW."convertedFromId" IS DISTINCT FROM OLD."convertedFromId" THEN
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
  -- A field replacing another with a new type (13d).
  IF NEW."convertedFromId" IS NOT NULL THEN
    SELECT "source", "dataType", "sectionId", "sensitivityFloor" INTO old_field FROM "FieldDefinition" WHERE "id" = NEW."convertedFromId";
    IF FOUND AND (NEW."source" <> 'CUSTOM' OR old_field."source" <> 'CUSTOM'
        OR NEW."dataType" IN ('FILE', 'RECORDS') OR old_field."dataType" IN ('FILE', 'RECORDS')
        OR NEW."dataType" = old_field."dataType" OR NEW."sectionId" <> old_field."sectionId"
        OR section_key = 'health'
        OR rf_sensitivity_rank(NEW."sensitivityFloor") < rf_sensitivity_rank(old_field."sensitivityFloor")) THEN
      RAISE EXCEPTION 'RF_FIELD_CONVERSION_NOT_ALLOWED' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION rf_field_definition_guard() SET search_path = public, pg_temp;
