-- =====================================================================
-- Increment 12a: the troop's offices and their access
-- (docs/platform/12-offices.md §4; decision D115, questions 1-10).
-- Access follows the appointment: each position names the role its holders
-- get; appointing a member who has an account gives it at the appointment's
-- place, and it ends with the appointment.
-- ADDITIVE for the schema: columns "Position"."roleId" and "office",
-- "Role"."retiredAt", "RoleAssignment"."officialAssignmentId" and
-- "StageDefinition"."groupOffices"; the table "OfficeOption" (what a level's
-- leader changed in what an office may do); triggers. The one index that
-- changes is "RoleAssignment_no_duplicate_active": the same role may come
-- from two appointments.
-- Data, each change of an existing role, stage or position written to the
-- audit log:
--   - 9 missing positions (a troop's quartermaster, media officer and council
--     member; a unit's secretary, treasurer and council member; a group's
--     secretary, treasurer and quartermaster) and 12 roles;
--   - every position gets its role; the ones the troop added get «صاحب مهمّة»,
--     which opens nothing by itself;
--   - "offices.manage" for the troop, unit and group leaders; "courses.write"
--     for the training leader's role; "members.health.write" for the troop
--     secretary (question 8);
--   - «أمين السجلّ» and «المسؤول الصحي» retired: kept, not granted again;
--   - the groups of «الجراميز والزهرات» have no offices (question 2).
-- NOBODY gets access here: the current appointments of members who have an
-- account wait in «صلاحيات بانتظار التأكيد» until someone confirms them.
-- Rollback (rehearsed), in one transaction: revoke the live grants that came
-- from an appointment (without the column they would no longer end with it);
-- restore rf_role_assignment_guard() and the index as they were; drop the
-- new triggers, functions, table and columns; delete the permissions, and the
-- positions and roles added here that were never used (archive a used
-- position); restore the descriptions.
-- =====================================================================

-- ---------- tables ----------
CREATE TYPE "PositionOffice" AS ENUM ('SECRETARY', 'TREASURER', 'QUARTERMASTER');

ALTER TABLE "StageDefinition" ADD COLUMN "groupOffices" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Role" ADD COLUMN "retiredAt" TIMESTAMP(3);
ALTER TABLE "Position" ADD COLUMN "roleId" TEXT, ADD COLUMN "office" "PositionOffice";
ALTER TABLE "RoleAssignment" ADD COLUMN "officialAssignmentId" TEXT;

CREATE TABLE "OfficeOption" (
    "id" TEXT NOT NULL,
    "positionId" TEXT NOT NULL,
    "level" "PositionLevel" NOT NULL,
    "unitId" TEXT,
    "unitKind" TEXT NOT NULL DEFAULT 'unit',
    "groupId" TEXT,
    "permission" TEXT NOT NULL,
    "allowed" BOOLEAN NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OfficeOption_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "OfficeOption_positionId_idx" ON "OfficeOption"("positionId");
CREATE INDEX "OfficeOption_unitId_idx" ON "OfficeOption"("unitId");
CREATE INDEX "OfficeOption_groupId_idx" ON "OfficeOption"("groupId");
CREATE INDEX "Position_roleId_idx" ON "Position"("roleId");
CREATE INDEX "RoleAssignment_officialAssignmentId_idx" ON "RoleAssignment"("officialAssignmentId");

ALTER TABLE "Position" ADD CONSTRAINT "Position_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OfficeOption" ADD CONSTRAINT "OfficeOption_positionId_level_fkey" FOREIGN KEY ("positionId", "level") REFERENCES "Position"("id", "level") ON DELETE CASCADE ON UPDATE RESTRICT;
ALTER TABLE "OfficeOption" ADD CONSTRAINT "OfficeOption_unitId_unitKind_fkey" FOREIGN KEY ("unitId", "unitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "OfficeOption" ADD CONSTRAINT "OfficeOption_groupId_unitId_fkey" FOREIGN KEY ("groupId", "unitId") REFERENCES "ScoutGroup"("id", "unitId") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "RoleAssignment" ADD CONSTRAINT "RoleAssignment_officialAssignmentId_fkey" FOREIGN KEY ("officialAssignmentId") REFERENCES "OfficialAssignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- One choice per office, place and permission; the place as the level says;
-- never what a leader may not hand out (the positive list is in the code).
CREATE UNIQUE INDEX "OfficeOption_one_per_place"
  ON "OfficeOption" ("positionId", COALESCE("unitId", ''), COALESCE("groupId", ''), "permission");
ALTER TABLE "OfficeOption"
  ADD CONSTRAINT "OfficeOption_unit_kind" CHECK ("unitKind" = 'unit'),
  ADD CONSTRAINT "OfficeOption_place_shape" CHECK (
       ("level" = 'TROOP' AND "unitId" IS NULL     AND "groupId" IS NULL)
    OR ("level" = 'UNIT'  AND "unitId" IS NOT NULL AND "groupId" IS NULL)
    OR ("level" = 'GROUP' AND "unitId" IS NOT NULL AND "groupId" IS NOT NULL)),
  ADD CONSTRAINT "OfficeOption_never" CHECK ("permission" NOT IN (
    'members.health.read', 'members.health.write', 'members.export.health', 'roles.grant.health',
    'users.manage', 'roles.manage', 'audit.read', 'offices.manage', 'positions.manage', 'appointments.manage'));

-- One live grant per appointment; the same role may come from two appointments.
CREATE UNIQUE INDEX "RoleAssignment_one_live_per_appointment"
  ON "RoleAssignment" ("officialAssignmentId") WHERE "revokedAt" IS NULL AND "officialAssignmentId" IS NOT NULL;
DROP INDEX "RoleAssignment_no_duplicate_active";
CREATE UNIQUE INDEX "RoleAssignment_no_duplicate_active"
  ON "RoleAssignment" ("userId", "roleId", "scopeType", COALESCE("unitId", ''), COALESCE("groupId", ''), COALESCE("officialAssignmentId", ''))
  WHERE "revokedAt" IS NULL;

-- ---------- rules ----------

-- A position's role can be given at the position's level, and is never an "all permissions" one.
CREATE FUNCTION rf_position_role_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r RECORD; needed "ScopeType";
BEGIN
  IF NEW."roleId" IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT "grantsAll", "scopeTypes" INTO r FROM "Role" WHERE id = NEW."roleId";
  IF NOT FOUND THEN
    RETURN NEW; -- the foreign key reports it
  END IF;
  needed := CASE NEW."level" WHEN 'TROOP' THEN 'ORGANIZATION' WHEN 'UNIT' THEN 'UNIT' ELSE 'GROUP' END;
  IF r."grantsAll" OR NOT (needed = ANY (r."scopeTypes")) THEN
    RAISE EXCEPTION 'RF_POSITION_ROLE' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_position_role_guard BEFORE INSERT OR UPDATE OF "roleId", "level" ON "Position"
  FOR EACH ROW EXECUTE FUNCTION rf_position_role_guard();

-- A unit's own position is set in that unit only.
CREATE FUNCTION rf_office_option_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE own text;
BEGIN
  SELECT "unitId" INTO own FROM "Position" WHERE id = NEW."positionId";
  IF own IS NOT NULL AND own IS DISTINCT FROM NEW."unitId" THEN
    RAISE EXCEPTION 'RF_OA_POSITION_OF_ANOTHER_UNIT' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_office_option_guard BEFORE INSERT OR UPDATE ON "OfficeOption"
  FOR EACH ROW EXECUTE FUNCTION rf_office_option_guard();

-- As in 20261207140000, and: a grant that names an appointment is of that
-- appointment's position, member and place, while it lasts.
CREATE OR REPLACE FUNCTION rf_role_assignment_guard() RETURNS trigger LANGUAGE plpgsql
  SET search_path = public, pg_temp AS $$
DECLARE allowed "ScopeType"[]; a RECORD; holder text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."revokedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_RA_INSERTED_REVOKED' USING ERRCODE = '23514';
    END IF;
    SELECT "scopeTypes" INTO allowed FROM "Role" WHERE id = NEW."roleId";
    IF allowed IS NOT NULL AND NOT (NEW."scopeType" = ANY (allowed)) THEN
      RAISE EXCEPTION 'RF_RA_SCOPE_NOT_ALLOWED' USING ERRCODE = '23514';
    END IF;
    IF NEW."groupId" IS NOT NULL AND EXISTS (
         SELECT 1 FROM "ScoutGroup" WHERE id = NEW."groupId" AND NOT "isActive") THEN
      RAISE EXCEPTION 'RF_RA_GROUP_ARCHIVED' USING ERRCODE = '23514';
    END IF;
    IF NEW."officialAssignmentId" IS NOT NULL THEN
      -- Locked, so that ending the appointment at the same time waits, then finds this grant.
      SELECT oa."memberId", oa."endDate", oa."level", p."roleId", um."unitId", gm."groupId" INTO a
        FROM "OfficialAssignment" oa
        JOIN "Position" p ON p.id = oa."positionId"
        LEFT JOIN "UnitMembership" um ON um.id = oa."unitMembershipId"
        LEFT JOIN "GroupMembership" gm ON gm.id = oa."groupMembershipId"
       WHERE oa.id = NEW."officialAssignmentId"
         FOR SHARE OF oa;
      IF FOUND THEN
        SELECT "memberId" INTO holder FROM "User" WHERE id = NEW."userId" FOR SHARE;
        IF a."endDate" IS NOT NULL THEN
          RAISE EXCEPTION 'RF_RA_APPOINTMENT_ENDED' USING ERRCODE = '23514';
        END IF;
        IF holder IS DISTINCT FROM a."memberId" OR a."roleId" IS DISTINCT FROM NEW."roleId"
           OR NEW."scopeType" <> (CASE a."level" WHEN 'TROOP' THEN 'ORGANIZATION' WHEN 'UNIT' THEN 'UNIT' ELSE 'GROUP' END)::"ScopeType"
           OR NEW."unitId" IS DISTINCT FROM a."unitId" OR NEW."groupId" IS DISTINCT FROM a."groupId" THEN
          RAISE EXCEPTION 'RF_RA_APPOINTMENT_MISMATCH' USING ERRCODE = '23514';
        END IF;
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."userId" <> OLD."userId" OR NEW."roleId" <> OLD."roleId" OR NEW."scopeType" <> OLD."scopeType"
     OR NEW."unitId" IS DISTINCT FROM OLD."unitId" OR NEW."groupId" IS DISTINCT FROM OLD."groupId"
     OR NEW."officialAssignmentId" IS DISTINCT FROM OLD."officialAssignmentId"
     OR NEW."grantedAt" <> OLD."grantedAt" OR NEW."grantedById" IS DISTINCT FROM OLD."grantedById" THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF OLD."revokedAt" IS NOT NULL AND (NEW."revokedAt" IS DISTINCT FROM OLD."revokedAt"
     OR NEW."revokedById" IS DISTINCT FROM OLD."revokedById" OR NEW."revokeReason" <> OLD."revokeReason") THEN
    RAISE EXCEPTION 'RF_HISTORY_REOPEN_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

-- The access ends with the appointment, however it ends (ended by hand, a
-- transfer, a group left, a membership ended), in the same transaction.
CREATE FUNCTION rf_appointment_access_end() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  WITH ended AS (
    UPDATE "RoleAssignment"
       SET "revokedAt" = now() AT TIME ZONE 'UTC', "revokedById" = NEW."endedById", "revokeReason" = 'انتهت المهمّة'
     WHERE "officialAssignmentId" = NEW."id" AND "revokedAt" IS NULL
    RETURNING "id", "userId", "roleId", "scopeType", "unitId", "groupId"
  )
  INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
  SELECT 'audit_office_' || gen_random_uuid()::text, 'role.revoke', NEW."endedById", 'user', e."userId",
         json_build_object('assignmentId', e."id", 'role', r."key", 'scope', e."scopeType", 'unitId', e."unitId",
                           'groupId', e."groupId", 'appointmentId', NEW."id", 'reason', 'appointment ended')::text
    FROM ended e JOIN "Role" r ON r."id" = e."roleId";
  RETURN NULL;
END $$;
CREATE TRIGGER rf_appointment_access_end AFTER UPDATE OF "endDate" ON "OfficialAssignment"
  FOR EACH ROW WHEN (OLD."endDate" IS NULL AND NEW."endDate" IS NOT NULL)
  EXECUTE FUNCTION rf_appointment_access_end();

-- ...and with the link between the account and the member who was appointed.
CREATE FUNCTION rf_user_member_access_end() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  WITH ended AS (
    UPDATE "RoleAssignment"
       SET "revokedAt" = now() AT TIME ZONE 'UTC', "revokeReason" = 'تغيّر العضو المرتبط بالحساب'
     WHERE "userId" = NEW."id" AND "officialAssignmentId" IS NOT NULL AND "revokedAt" IS NULL
    RETURNING "id", "roleId", "scopeType", "unitId", "groupId", "officialAssignmentId"
  )
  INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
  SELECT 'audit_office_' || gen_random_uuid()::text, 'role.revoke', NULL, 'user', NEW."id",
         json_build_object('assignmentId', e."id", 'role', r."key", 'scope', e."scopeType", 'unitId', e."unitId",
                           'groupId', e."groupId", 'appointmentId', e."officialAssignmentId", 'reason', 'member link changed')::text
    FROM ended e JOIN "Role" r ON r."id" = e."roleId";
  RETURN NULL;
END $$;
CREATE TRIGGER rf_user_member_access_end AFTER UPDATE OF "memberId" ON "User"
  FOR EACH ROW WHEN (OLD."memberId" IS DISTINCT FROM NEW."memberId")
  EXECUTE FUNCTION rf_user_member_access_end();

ALTER FUNCTION rf_position_role_guard()    SET search_path = public, pg_temp;
ALTER FUNCTION rf_office_option_guard()    SET search_path = public, pg_temp;
ALTER FUNCTION rf_appointment_access_end() SET search_path = public, pg_temp;
ALTER FUNCTION rf_user_member_access_end() SET search_path = public, pg_temp;

-- ---------- roles, one per office and level (12-offices.md §10) ----------
INSERT INTO "Role" ("id", "key", "nameAr", "description", "isSystem", "grantsAll", "scopeTypes", "updatedAt") VALUES
  ('role_deputy_troop_leader', 'deputy_troop_leader', 'نائب عميد الفوج',
   'الاطّلاع على ما يطّلع عليه عميد الفوج، دون الحسابات والأدوار. يضبطه عميد الفوج في «صلاحيات المهامّ».', true, false, '{ORGANIZATION}', CURRENT_TIMESTAMP),
  ('role_training_leader', 'training_leader', 'قائد تدريب الفوج',
   'البيانات العامة لأعضاء الفوج، وتسجيل الدورات والدراسات ومن شارك فيها. يضبطه عميد الفوج في «صلاحيات المهامّ».', true, false, '{ORGANIZATION}', CURRENT_TIMESTAMP),
  ('role_troop_treasurer', 'troop_treasurer', 'أمين صندوق الفوج',
   'صندوق الفوج (يُضاف مع قسم الصندوق). يضبطه عميد الفوج في «صلاحيات المهامّ».', true, false, '{ORGANIZATION}', CURRENT_TIMESTAMP),
  ('role_troop_quartermaster', 'troop_quartermaster', 'أمين تجهيزات الفوج',
   'تجهيزات الفوج (تُضاف مع قسم التجهيزات). يضبطه عميد الفوج في «صلاحيات المهامّ».', true, false, '{ORGANIZATION}', CURRENT_TIMESTAMP),
  ('role_troop_council_member', 'troop_council_member', 'عضو مجلس الفوج',
   'محاضر مجلس الفوج وحدها (تُضاف مع قسم المحاضر).', true, false, '{ORGANIZATION}', CURRENT_TIMESTAMP),
  ('role_unit_assistant', 'unit_assistant', 'مساعدو قائد الوحدة',
   'المعاون والمساعد والعريف الأوّل: البيانات العامة والشخصية لأعضاء وحدتهم وحضورها. يضبطه قائد الوحدة في «صلاحيات المهامّ».', true, false, '{UNIT}', CURRENT_TIMESTAMP),
  ('role_unit_treasurer', 'unit_treasurer', 'أمين صندوق الوحدة',
   'صندوق الوحدة (يُضاف مع قسم الصندوق). يضبطه قائد الوحدة في «صلاحيات المهامّ».', true, false, '{UNIT}', CURRENT_TIMESTAMP),
  ('role_unit_quartermaster', 'unit_quartermaster', 'أمين تجهيزات الوحدة',
   'تجهيزات الوحدة (تُضاف مع قسم التجهيزات). يضبطه قائد الوحدة في «صلاحيات المهامّ».', true, false, '{UNIT}', CURRENT_TIMESTAMP),
  ('role_unit_council_member', 'unit_council_member', 'عضو مجلس الوحدة',
   'محاضر مجلس الوحدة وحدها (تُضاف مع قسم المحاضر).', true, false, '{UNIT}', CURRENT_TIMESTAMP),
  ('role_group_treasurer', 'group_treasurer', 'أمين صندوق المجموعة',
   'صندوق المجموعة (يُضاف مع قسم الصندوق). يضبطه قائدها في «صلاحيات المهامّ».', true, false, '{GROUP}', CURRENT_TIMESTAMP),
  ('role_group_quartermaster', 'group_quartermaster', 'أمين تجهيزات المجموعة',
   'تجهيزات المجموعة (تُضاف مع قسم التجهيزات). يضبطه قائدها في «صلاحيات المهامّ».', true, false, '{GROUP}', CURRENT_TIMESTAMP),
  ('role_office_holder', 'office_holder', 'صاحب مهمّة',
   'لمهامّ يضيفها الفوج أو الوحدة: لا يفتح شيئًا وحده، ويضبطه قائد المستوى في «صلاحيات المهامّ».', true, false, '{ORGANIZATION,UNIT,GROUP}', CURRENT_TIMESTAMP);

INSERT INTO "RolePermission" ("roleId", "permission") VALUES
  ('role_deputy_troop_leader', 'dashboard.view'),
  ('role_deputy_troop_leader', 'reports.view'),
  ('role_deputy_troop_leader', 'members.read'),
  ('role_deputy_troop_leader', 'members.personal.read'),
  ('role_deputy_troop_leader', 'members.restricted.read'),
  ('role_deputy_troop_leader', 'members.former.read'),
  ('role_deputy_troop_leader', 'applications.read'),
  ('role_training_leader', 'dashboard.view'),
  ('role_training_leader', 'members.read'),
  ('role_training_leader', 'courses.write'),
  ('role_troop_treasurer', 'dashboard.view'),
  ('role_troop_quartermaster', 'dashboard.view'),
  ('role_troop_council_member', 'dashboard.view'),
  ('role_unit_assistant', 'dashboard.view'),
  ('role_unit_assistant', 'members.read'),
  ('role_unit_assistant', 'members.personal.read'),
  ('role_unit_treasurer', 'dashboard.view'),
  ('role_unit_quartermaster', 'dashboard.view'),
  ('role_unit_council_member', 'dashboard.view'),
  ('role_group_treasurer', 'dashboard.view'),
  ('role_group_quartermaster', 'dashboard.view'),
  ('role_office_holder', 'dashboard.view');

WITH added AS (
  INSERT INTO "RolePermission" ("roleId", "permission") VALUES
    ('role_troop_leader', 'offices.manage'),
    ('role_unit_leader', 'offices.manage'),
    ('role_group_leader', 'offices.manage'),
    ('role_troop_secretary', 'members.health.write')
  ON CONFLICT DO NOTHING
  RETURNING "roleId", "permission"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d115_' || gen_random_uuid()::text, 'role.permissions', NULL, 'role', r."id",
       json_build_object('key', r."key", 'added', a."permission", 'by', 'migration 20261215180000_offices_access')::text
  FROM added a JOIN "Role" r ON r."id" = a."roleId";

-- The two roles no office in the troop matches (question 7).
WITH retired AS (
  UPDATE "Role" SET "retiredAt" = now() AT TIME ZONE 'UTC'
   WHERE "id" IN ('role_registry_officer', 'role_health_officer')
  RETURNING "id", "key"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d115_' || gen_random_uuid()::text, 'role.retire', NULL, 'role', r."id",
       json_build_object('key', r."key", 'by', 'migration 20261215180000_offices_access')::text
  FROM retired r;

-- Their descriptions, where they still read as shipped.
UPDATE "Role" SET
  "description" = 'كلّ الصلاحيات ما عدا الصحية وعمل أمانة السرّ (السجلّ الكشفي، الأنشطة والحضور، شارات الأعضاء، معالجة طلبات الانتساب)، بما فيها الأعضاء السابقون والاطّلاع على طلبات الانتساب، وضبط صلاحيات مهامّ الفوج.'
 WHERE "id" = 'role_troop_leader'
   AND "description" = 'كلّ الصلاحيات ما عدا الصحية وعمل أمانة السرّ (السجلّ الكشفي، الأنشطة والحضور، شارات الأعضاء، معالجة طلبات الانتساب)، بما فيها الأعضاء السابقون والاطّلاع على طلبات الانتساب. دورٌ في النظام، مستقلّ عن مهمة «عميد الفوج».';
UPDATE "Role" SET
  "description" = 'سجلّ الأعضاء كلّه، والبيانات الصحية اطّلاعًا وتعديلًا، وجهات الاتصال في الطوارئ للفوج كلّه، والأعضاء السابقون، وأنشطة الفوج، وشارات الأعضاء، وطلبات الانتساب، وتنزيل التقارير.'
 WHERE "id" = 'role_troop_secretary'
   AND "description" = 'صلاحيات أمين السجلّ، والاطّلاع على البيانات الصحية وجهات الاتصال في الطوارئ للفوج كلّه، والأعضاء السابقون، وأنشطة الفوج، وشارات الأعضاء، وطلبات الانتساب، وتنزيل التقارير.';

-- ---------- the missing positions (question 1) ----------
INSERT INTO "Position" ("id", "key", "titleAr", "category", "level", "isSystem", "maxHolders", "order", "roleId", "office", "updatedAt") VALUES
  ('pos_group_secretary',      'group_secretary',      'أمين سرّ المجموعة',     'ADMINISTRATIVE', 'GROUP', true, NULL, 12,  'role_group_secretary',      'SECRETARY',     CURRENT_TIMESTAMP),
  ('pos_group_treasurer',      'group_treasurer',      'أمين صندوق المجموعة',   'ADMINISTRATIVE', 'GROUP', true, NULL, 14,  'role_group_treasurer',      'TREASURER',     CURRENT_TIMESTAMP),
  ('pos_group_quartermaster',  'group_quartermaster',  'أمين تجهيزات المجموعة', 'ADMINISTRATIVE', 'GROUP', true, NULL, 16,  'role_group_quartermaster',  'QUARTERMASTER', CURRENT_TIMESTAMP),
  ('pos_unit_secretary',       'unit_secretary',       'أمين سرّ الوحدة',       'ADMINISTRATIVE', 'UNIT',  true, NULL, 54,  'role_unit_secretary',       'SECRETARY',     CURRENT_TIMESTAMP),
  ('pos_unit_treasurer',       'unit_treasurer',       'أمين صندوق الوحدة',     'ADMINISTRATIVE', 'UNIT',  true, NULL, 57,  'role_unit_treasurer',       'TREASURER',     CURRENT_TIMESTAMP),
  ('pos_unit_council_member',  'unit_council_member',  'عضو مجلس الوحدة',       'ADMINISTRATIVE', 'UNIT',  true, NULL, 70,  'role_unit_council_member',  NULL,            CURRENT_TIMESTAMP),
  ('pos_troop_quartermaster',  'troop_quartermaster',  'أمين تجهيزات الفوج',    'ADMINISTRATIVE', 'TROOP', true, NULL, 150, 'role_troop_quartermaster',  'QUARTERMASTER', CURRENT_TIMESTAMP),
  ('pos_troop_media',          'troop_media',          'أمين الإعلام',          'ADMINISTRATIVE', 'TROOP', true, NULL, 160, 'role_site_editor',          NULL,            CURRENT_TIMESTAMP),
  ('pos_troop_council_member', 'troop_council_member', 'عضو مجلس الفوج',        'ADMINISTRATIVE', 'TROOP', true, NULL, 170, 'role_troop_council_member', NULL,            CURRENT_TIMESTAMP);

-- The role of every position there already.
WITH linked AS (
  UPDATE "Position" p SET "roleId" = v.role, "office" = v.office::"PositionOffice"
    FROM (VALUES
      ('group_leader',          'role_group_leader',        NULL),
      ('senior_patrol_leader',  'role_unit_assistant',      NULL),
      ('assistant_moaawen',     'role_unit_assistant',      NULL),
      ('assistant_mosaed',      'role_unit_assistant',      NULL),
      ('unit_leader',           'role_unit_leader',         NULL),
      ('unit_quartermaster',    'role_unit_quartermaster',  'QUARTERMASTER'),
      ('troop_training_leader', 'role_training_leader',     NULL),
      ('deputy_troop_leader',   'role_deputy_troop_leader', NULL),
      ('troop_leader',          'role_troop_leader',        NULL),
      ('troop_secretary',       'role_troop_secretary',     'SECRETARY'),
      ('troop_treasurer',       'role_troop_treasurer',     'TREASURER')
    ) AS v(key, role, office)
   WHERE p."key" = v.key
  RETURNING p."id", p."roleId"
), added AS (
  UPDATE "Position" SET "roleId" = 'role_office_holder' WHERE NOT "isSystem"
  RETURNING "id", "roleId"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d115_' || gen_random_uuid()::text, 'position.update', NULL, 'position', x."id",
       json_build_object('fields', 'role', 'role', x."roleId", 'by', 'migration 20261215180000_offices_access')::text
  FROM (SELECT * FROM linked UNION ALL SELECT * FROM added) x;

-- ---------- the cubs' groups have no offices (question 2) ----------
WITH changed AS (
  UPDATE "StageDefinition" SET "groupOffices" = false WHERE "key" = 'cubs' RETURNING "id"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d115_' || gen_random_uuid()::text, 'stage.update', NULL, 'stage', c."id",
       json_build_object('fields', 'groupOffices', 'by', 'migration 20261215180000_offices_access')::text
  FROM changed c;

-- ---------- no direct access through Supabase's API ----------
ALTER TABLE public."OfficeOption" ENABLE ROW LEVEL SECURITY;
