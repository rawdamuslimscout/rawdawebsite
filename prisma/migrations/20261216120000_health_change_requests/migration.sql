-- =====================================================================
-- Increment 12a2: the units' secretaries' health edits
-- (docs/platform/12-offices.md §4; decisions D115 question 8, D117).
-- The troop secretary writes health data (12a) and has a setting that lets
-- the units' secretaries propose changes for their own members. A proposed
-- change leaves the member's data as it is until the troop secretary
-- approves it.
-- ADDITIVE for the schema: 1 enum; 2 tables ("HealthSettings", one row, off;
-- "HealthChangeRequest"); 2 triggers. One CHECK is replaced by a stricter
-- one: the new permission joins those a leader can never hand out.
-- Data, written to the audit log: the new protected permission
-- "members.health.propose" for the role «أمين سرّ الوحدة», with its
-- description where it still reads as shipped.
-- NOBODY can change anything by this alone: the setting is off.
-- What the database holds to, whatever the code does:
--   - a proposal needs the setting on, and at most one waits per member;
--   - whoever sent it never approves or refuses it;
--   - once closed, the proposed answers are erased (no medical data is kept
--     twice) and nothing in the row changes again; it is never deleted.
-- Rollback (rehearsed), in one transaction: delete the permission, restore
-- the description and the CHECK, drop the two tables, the trigger function
-- and the enum. What the troop loses by it: the waiting proposals and the
-- record of past ones (the audit log keeps who and when); the members'
-- health data stays as it is, approved changes included.
-- =====================================================================

-- ---------- tables ----------
CREATE TYPE "HealthChangeStatus" AS ENUM ('WAITING', 'APPROVED', 'REFUSED', 'WITHDRAWN', 'REPLACED');

CREATE TABLE "HealthSettings" (
    "id" TEXT NOT NULL DEFAULT 'health',
    "unitSecretariesPropose" BOOLEAN NOT NULL DEFAULT false,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HealthSettings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HealthChangeRequest" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "status" "HealthChangeStatus" NOT NULL DEFAULT 'WAITING',
    "fields" TEXT[],
    "values" JSONB,
    "proposedById" TEXT NOT NULL,
    "proposedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedById" TEXT,
    "closedAt" TIMESTAMP(3),
    "note" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "HealthChangeRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "HealthChangeRequest_memberId_proposedAt_idx" ON "HealthChangeRequest"("memberId", "proposedAt");
CREATE INDEX "HealthChangeRequest_status_proposedAt_idx" ON "HealthChangeRequest"("status", "proposedAt");
CREATE INDEX "HealthChangeRequest_proposedById_idx" ON "HealthChangeRequest"("proposedById");

ALTER TABLE "HealthChangeRequest" ADD CONSTRAINT "HealthChangeRequest_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "HealthChangeRequest" ADD CONSTRAINT "HealthChangeRequest_proposedById_fkey" FOREIGN KEY ("proposedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "HealthChangeRequest" ADD CONSTRAINT "HealthChangeRequest_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------- rules ----------
ALTER TABLE "HealthSettings" ADD CONSTRAINT "HealthSettings_one" CHECK ("id" = 'health');
CREATE TRIGGER rf_append_only BEFORE DELETE ON "HealthSettings"
  FOR EACH ROW EXECUTE FUNCTION rf_append_only();

-- At most one waits per member.
CREATE UNIQUE INDEX "HealthChangeRequest_one_waiting_per_member"
  ON "HealthChangeRequest" ("memberId") WHERE "status" = 'WAITING';

ALTER TABLE "HealthChangeRequest"
  -- COALESCE: a CHECK that comes out NULL would let the row through.
  ADD CONSTRAINT "HealthChangeRequest_fields" CHECK (COALESCE(
    cardinality("fields") > 0
    AND "fields" <@ ARRAY['bloodType', 'tripleVaccine', 'polioVaccine', 'otherVaccines',
      'chronicDiseases', 'medicalGlasses', 'surgery', 'regularMedication', 'medicationAllergies'], false)),
  -- The answers exist exactly while it waits; who closed it and when, exactly once closed.
  ADD CONSTRAINT "HealthChangeRequest_waiting" CHECK (
       ("status" = 'WAITING'  AND "values" IS NOT NULL AND jsonb_typeof("values") = 'object' AND "closedById" IS NULL AND "closedAt" IS NULL AND "note" = '')
    OR ("status" <> 'WAITING' AND "values" IS NULL AND "closedById" IS NOT NULL AND "closedAt" IS NOT NULL)),
  -- Four eyes: the decision is never the proposer's; taking it back only theirs.
  ADD CONSTRAINT "HealthChangeRequest_four_eyes" CHECK (
       ("status" IN ('APPROVED', 'REFUSED') AND "closedById" <> "proposedById")
    OR ("status" = 'WITHDRAWN' AND "closedById" = "proposedById")
    OR "status" IN ('WAITING', 'REPLACED')),
  ADD CONSTRAINT "HealthChangeRequest_note" CHECK (
    char_length("note") <= 500 AND ("status" <> 'REFUSED' OR btrim("note") <> ''));

CREATE FUNCTION rf_health_change_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'WAITING' THEN
      RAISE EXCEPTION 'RF_HEALTH_CHANGE_STARTS_WAITING' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "HealthSettings" WHERE "unitSecretariesPropose") THEN
      RAISE EXCEPTION 'RF_HEALTH_EDITS_OFF' USING ERRCODE = '23514';
    END IF;
    -- The questions named are exactly those answered.
    IF jsonb_typeof(NEW."values") IS DISTINCT FROM 'object'
       OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(NEW."values") k)
          IS DISTINCT FROM (SELECT array_agg(f ORDER BY f) FROM unnest(NEW."fields") f) THEN
      RAISE EXCEPTION 'RF_HEALTH_CHANGE_VALUES' USING ERRCODE = '23514';
    END IF;
    NEW."proposedAt" := clock_timestamp() AT TIME ZONE 'UTC';
    RETURN NEW;
  END IF;
  IF OLD."status" <> 'WAITING' THEN
    RAISE EXCEPTION 'RF_HEALTH_CHANGE_CLOSED' USING ERRCODE = '23514';
  END IF;
  IF NEW."status" = 'WAITING'
     OR (NEW."id", NEW."memberId", NEW."fields", NEW."proposedById", NEW."proposedAt")
        IS DISTINCT FROM (OLD."id", OLD."memberId", OLD."fields", OLD."proposedById", OLD."proposedAt") THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  NEW."values" := NULL;
  NEW."closedAt" := clock_timestamp() AT TIME ZONE 'UTC';
  RETURN NEW;
END $$;
ALTER FUNCTION rf_health_change_guard() SET search_path = public, pg_temp;
CREATE TRIGGER rf_health_change_guard BEFORE INSERT OR UPDATE OR DELETE ON "HealthChangeRequest"
  FOR EACH ROW EXECUTE FUNCTION rf_health_change_guard();

-- The new permission is health too: never among what a leader hands out.
ALTER TABLE "OfficeOption" DROP CONSTRAINT "OfficeOption_never";
ALTER TABLE "OfficeOption" ADD CONSTRAINT "OfficeOption_never" CHECK ("permission" NOT IN (
    'members.health.read', 'members.health.write', 'members.health.propose', 'members.export.health', 'roles.grant.health',
    'users.manage', 'roles.manage', 'audit.read', 'offices.manage', 'positions.manage', 'appointments.manage'));

-- ---------- the setting, off ----------
INSERT INTO "HealthSettings" ("id", "unitSecretariesPropose", "updatedAt")
VALUES ('health', false, now() AT TIME ZONE 'UTC');

-- ---------- the units' secretaries may propose (once the setting is on) ----------
WITH added AS (
  INSERT INTO "RolePermission" ("roleId", "permission") VALUES
    ('role_unit_secretary', 'members.health.propose')
  ON CONFLICT DO NOTHING
  RETURNING "roleId", "permission"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d117_' || gen_random_uuid()::text, 'role.permissions', NULL, 'role', r."id",
       json_build_object('key', r."key", 'added', a."permission", 'by', 'migration 20261216120000_health_change_requests')::text
  FROM added a JOIN "Role" r ON r."id" = a."roleId";

UPDATE "Role" SET
  "description" = 'لوحدته ومجموعاتها: إنشاء الأنشطة وتعديلها وإلغاؤها، وتسجيل الحضور، والاطّلاع على ملفات أعضائها: البيانات العامة والشخصية والصحية. ويقترح تعديل بياناتهم الصحية حين يسمح بذلك أمين سرّ الفوج، ولا يسري التعديل إلّا بموافقته.'
 WHERE "id" = 'role_unit_secretary'
   AND "description" = 'لوحدته ومجموعاتها: إنشاء الأنشطة وتعديلها وإلغاؤها، وتسجيل الحضور، والاطّلاع على ملفات أعضائها: البيانات العامة والشخصية والصحية.';

-- ---------- no direct access through Supabase's API ----------
ALTER TABLE public."HealthSettings"      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."HealthChangeRequest" ENABLE ROW LEVEL SECURITY;
