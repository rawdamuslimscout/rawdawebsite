-- Increment 14a: who does what (D126–D131).
--
-- No data is deleted: grants are revoked with a reason, the old role is retired
-- and kept with its history, every change is in the audit log. The rollback is
-- in the runbook ("Applying increment 14a").

-- ---------- D126: no system administrator; the troop leader is the top account ----------

-- 1. Whoever holds the system administrator role is given, by hand, the troop
--    leader's role for the whole troop (unless they already hold it by hand).
WITH holders AS (
  SELECT DISTINCT ra."userId"
    FROM "RoleAssignment" ra
   WHERE ra."roleId" = 'role_system_admin' AND ra."revokedAt" IS NULL AND ra."scopeType" = 'ORGANIZATION'
     AND NOT EXISTS (
           SELECT 1 FROM "RoleAssignment" x
            WHERE x."userId" = ra."userId" AND x."roleId" = 'role_troop_leader' AND x."scopeType" = 'ORGANIZATION'
              AND x."revokedAt" IS NULL AND x."officialAssignmentId" IS NULL)
), added AS (
  INSERT INTO "RoleAssignment" ("id", "userId", "roleId", "scopeType", "note", "grantedAt")
  SELECT 'ra_d126_' || gen_random_uuid()::text, h."userId", 'role_troop_leader', 'ORGANIZATION',
         'كان يحمل دور «مدير النظام» الذي أُلغي', now() AT TIME ZONE 'UTC'
    FROM holders h
  RETURNING "id", "userId"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d126_' || gen_random_uuid()::text, 'role.grant', NULL, 'user', a."userId",
       json_build_object('assignmentId', a."id", 'role', 'troop_leader', 'scope', 'ORGANIZATION',
                         'reason', 'was system administrator', 'by', 'migration 20261224120000_roles_review')::text
  FROM added a;

-- 2. The guard that keeps the system from losing its top account: at least one
--    active account keeps either an "all permissions" grant for the troop or the
--    troop leader's role given by hand for the troop. (A grant that comes with an
--    appointment ends with it, so it doesn't count.)
CREATE OR REPLACE FUNCTION rf_keep_one_system_admin() RETURNS trigger LANGUAGE plpgsql
  SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME = 'RoleAssignment' THEN
    IF NEW."scopeType" <> 'ORGANIZATION'
       OR NOT EXISTS (SELECT 1 FROM "Role" r WHERE r.id = NEW."roleId"
                       AND (r."grantsAll" OR (r.id = 'role_troop_leader' AND NEW."officialAssignmentId" IS NULL))) THEN
      RETURN NULL;
    END IF;
  ELSIF NOT EXISTS (
         SELECT 1 FROM "RoleAssignment" ra JOIN "Role" r ON r.id = ra."roleId"
          WHERE ra."userId" = NEW.id AND ra."revokedAt" IS NULL AND ra."scopeType" = 'ORGANIZATION'
            AND (r."grantsAll" OR (r.id = 'role_troop_leader' AND ra."officialAssignmentId" IS NULL))) THEN
    RETURN NULL;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('rf_system_admins', 0));
  IF NOT EXISTS (
       SELECT 1 FROM "RoleAssignment" ra JOIN "Role" r ON r.id = ra."roleId" JOIN "User" u ON u.id = ra."userId"
        WHERE ra."revokedAt" IS NULL AND ra."scopeType" = 'ORGANIZATION' AND u."isActive"
          AND (r."grantsAll" OR (r.id = 'role_troop_leader' AND ra."officialAssignmentId" IS NULL))) THEN
    RAISE EXCEPTION 'RF_LAST_SYSTEM_ADMIN' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;

-- 3. The system administrator's grants end...
WITH ended AS (
  UPDATE "RoleAssignment"
     SET "revokedAt" = now() AT TIME ZONE 'UTC', "revokeReason" = 'أُلغي دور «مدير النظام»: صار صاحبه عميدًا للفوج'
   WHERE "roleId" = 'role_system_admin' AND "revokedAt" IS NULL
  RETURNING "id", "userId", "scopeType", "unitId", "groupId"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d126_' || gen_random_uuid()::text, 'role.revoke', NULL, 'user', e."userId",
       json_build_object('assignmentId', e."id", 'role', 'system_admin', 'scope', e."scopeType", 'unitId', e."unitId",
                         'groupId', e."groupId", 'reason', 'role retired', 'by', 'migration 20261224120000_roles_review')::text
  FROM ended e;

-- 4. ...and the role is retired, kept with its history.
WITH retired AS (
  UPDATE "Role"
     SET "retiredAt" = now() AT TIME ZONE 'UTC',
         "nameAr" = 'كلّ الصلاحيات (أُلغي)',
         "description" = 'أُلغي: عميد الفوج هو أعلى حساب في النظام، ويمنح دوره لغيره إن شاء.'
   WHERE "id" = 'role_system_admin' AND "retiredAt" IS NULL
  RETURNING "id", "key"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d126_' || gen_random_uuid()::text, 'role.retire', NULL, 'role', r."id",
       json_build_object('key', r."key", 'by', 'migration 20261224120000_roles_review')::text
  FROM retired r;

-- ---------- the roles' permissions (D126, D127, D131) ----------

WITH added AS (
  INSERT INTO "RolePermission" ("roleId", "permission") VALUES
    -- What the system administrator alone could do, until health stops being protected (14b).
    ('role_troop_leader',    'roles.grant.health'),
    -- Accounts are the troop secretary's (D127); the troop secretary takes attendance too.
    ('role_troop_secretary', 'users.manage'),
    ('role_troop_secretary', 'attendance.record'),
    -- The unit leader makes and archives the unit's groups, sees its groups' funds and stores,
    -- and downloads lists of the unit's members.
    ('role_unit_leader',     'groups.manage'),
    ('role_unit_leader',     'funds.oversee'),
    ('role_unit_leader',     'equipment.oversee'),
    ('role_unit_leader',     'members.export'),
    -- The unit secretary places the unit's members in its groups, sees the unit's reports
    -- and downloads its lists.
    ('role_unit_secretary',  'placement.manage'),
    ('role_unit_secretary',  'members.export'),
    ('role_unit_secretary',  'reports.view'),
    ('role_unit_secretary',  'dashboard.view'),
    -- The group's leader and secretary: the group's reports and lists.
    ('role_group_leader',    'members.export'),
    ('role_group_leader',    'reports.view'),
    ('role_group_secretary', 'members.export'),
    ('role_group_secretary', 'reports.view'),
    ('role_group_secretary', 'dashboard.view')
  ON CONFLICT DO NOTHING
  RETURNING "roleId", "permission"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d131_' || gen_random_uuid()::text, 'role.permissions', NULL, 'role', r."id",
       json_build_object('key', r."key", 'added', string_agg(a."permission", ',' ORDER BY a."permission"),
                         'by', 'migration 20261224120000_roles_review')::text
  FROM added a JOIN "Role" r ON r."id" = a."roleId"
 GROUP BY r."id", r."key";

-- ---------- D129, D130: what a leader may give an office ----------

-- The site's content is the media officer's (and the troop leader's), never an office's choice.
WITH removed AS (
  DELETE FROM "OfficeOption" WHERE "permission" = 'site.content'
  RETURNING "id", "positionId", "level", "unitId", "groupId", "permission", "allowed", "updatedById", "updatedAt"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d129_' || gen_random_uuid()::text, 'office.options', NULL, 'position', r."positionId",
       json_build_object('level', r."level", 'unitId', r."unitId", 'groupId', r."groupId", 'removed', r."permission",
                         'row', json_build_object('id', r."id", 'allowed', r."allowed", 'updatedById', r."updatedById",
                                                  'updatedAt', r."updatedAt"),
                         'by', 'migration 20261224120000_roles_review')::text
  FROM removed r;

-- Accounts may now be given to a troop office (D127); the site's content may not.
ALTER TABLE "OfficeOption" DROP CONSTRAINT "OfficeOption_never";
ALTER TABLE "OfficeOption" ADD CONSTRAINT "OfficeOption_never" CHECK ("permission" NOT IN (
    'members.health.read', 'members.health.write', 'members.health.propose', 'members.export.health', 'roles.grant.health',
    'roles.manage', 'audit.read', 'offices.manage', 'positions.manage', 'appointments.manage', 'site.content'));

-- ---------- the descriptions, where they still read as shipped ----------

UPDATE "Role" SET "description" =
  'أعلى حساب في النظام: كلّ الصلاحيات ما عدا البيانات الصحية وعمل الأمانات، أي أمانة السرّ (السجلّ الكشفي، الأنشطة والحضور، شارات الأعضاء، معالجة طلبات الانتساب، الصادر والوارد، المحاضر) وأمانة الصندوق وأمانة التجهيزات، فيطّلع على عملها في المستويات كلّها، ومنه الاطّلاع على طلبات الانتساب والأعضاء السابقين. يدير الحسابات والأدوار، ويمنح أيّ دور ومنه دوره هو، ويعطي أصحاب المهامّ أيّ صلاحية.'
 WHERE "id" = 'role_troop_leader'
   AND "description" = 'كلّ الصلاحيات ما عدا الصحية وعمل أمانة السرّ (السجلّ الكشفي، الأنشطة والحضور، شارات الأعضاء، معالجة طلبات الانتساب، تسجيل الصادر والوارد، كتابة المحاضر) وعمل أمانة الصندوق (قيود الصناديق وتدقيقها) وعمل أمانة التجهيزات (المخازن والإعارة والجرد)، بما فيها الأعضاء السابقون والاطّلاع على طلبات الانتساب وعلى الصادر والوارد والمحاضر والصناديق والمخازن في المستويات كلّها، وضبط صلاحيات مهامّ الفوج.';

UPDATE "Role" SET "description" =
  'سجلّ الأعضاء كلّه، والبيانات الصحية اطّلاعًا وتعديلًا، وجهات الاتصال في الطوارئ للفوج، والأعضاء السابقون، وتوزيع الأعضاء على الوحدات، وأنشطة الفوج وحضورها، وشارات الأعضاء، وطلبات الانتساب، وتنزيل التقارير، وصادر الفوج ووارده ومحاضر مجلسه، والاطّلاع على الصادر والوارد والمحاضر في المستويات كلّها، وحسابات الدخول.'
 WHERE "id" = 'role_troop_secretary'
   AND "description" = 'سجلّ الأعضاء كلّه، والبيانات الصحية اطّلاعًا وتعديلًا، وجهات الاتصال في الطوارئ للفوج كلّه، والأعضاء السابقون، وأنشطة الفوج، وشارات الأعضاء، وطلبات الانتساب، وتنزيل التقارير، وصادر الفوج ووارده ومحاضر مجلسه، والاطّلاع على الصادر والوارد والمحاضر في المستويات كلّها.';

UPDATE "Role" SET "description" =
  'لأعضاء وحدته: البيانات العامة والشخصية والصحية وتنزيل قوائمهم، مهامّ الوحدة، الانتساب والتكليفات داخل الوحدة، إنشاء مجموعات الوحدة وأرشفتها، والاطّلاع على الصادر والوارد والمحاضر في الوحدة ومجموعاتها، وعلى صندوق الوحدة ومخزنها وصناديق مجموعاتها ومخازنها.'
 WHERE "id" = 'role_unit_leader'
   AND "description" = 'لأعضاء وحدته: البيانات العامة والشخصية والصحية، مهامّ الوحدة، الانتساب والتكليفات داخل الوحدة، والاطّلاع على الصادر والوارد والمحاضر في الوحدة ومجموعاتها، وعلى صندوق الوحدة ومخزنها.';

UPDATE "Role" SET "description" =
  'لوحدته ومجموعاتها: إنشاء الأنشطة وتعديلها وإلغاؤها، وتسجيل الحضور، وتوزيع الأعضاء على المجموعات، وتقارير الوحدة وتنزيل قوائمها، والاطّلاع على ملفات أعضائها: البيانات العامة والشخصية والصحية. ويقترح تعديل بياناتهم الصحية حين يسمح بذلك أمين سرّ الفوج، ولا يسري التعديل إلّا بموافقته. ويسجّل صادر الوحدة وواردها ومحاضر مجلسها، ويطّلع على الصادر والوارد والمحاضر في مجموعاتها.'
 WHERE "id" = 'role_unit_secretary'
   AND "description" = 'لوحدته ومجموعاتها: إنشاء الأنشطة وتعديلها وإلغاؤها، وتسجيل الحضور، والاطّلاع على ملفات أعضائها: البيانات العامة والشخصية والصحية. ويقترح تعديل بياناتهم الصحية حين يسمح بذلك أمين سرّ الفوج، ولا يسري التعديل إلّا بموافقته. ويسجّل صادر الوحدة وواردها ومحاضر مجلسها، ويطّلع على الصادر والوارد والمحاضر في مجموعاتها.';

UPDATE "Role" SET "description" =
  'لأعضاء مجموعته: البيانات العامة وتقاريرها وتنزيل قوائمهم. ويطّلع على صادر المجموعة وواردها ومحاضر اجتماعاتها وصندوقها ومخزنها. الأنشطة والحضور والكتب والمحاضر يسجّلها أمناء السرّ، والصندوق والمخزن أميناهما.'
 WHERE "id" = 'role_group_leader'
   AND "description" = 'لأعضاء مجموعته: البيانات العامة. ويطّلع على صادر المجموعة وواردها ومحاضر اجتماعاتها وصندوقها ومخزنها. الأنشطة والحضور والكتب والمحاضر يسجّلها أمناء السرّ، والصندوق والمخزن أميناهما.';

UPDATE "Role" SET "description" =
  'لمجموعته: إنشاء أنشطتها وتعديلها وإلغاؤها، وتسجيل الحضور، وتقارير المجموعة وتنزيل قوائمها، وصادر المجموعة وواردها ومحاضر اجتماعاتها، والاطّلاع على ملفات أعضائها: البيانات العامة والشخصية والصحية.'
 WHERE "id" = 'role_group_secretary'
   AND "description" = 'لمجموعته: إنشاء أنشطتها وتعديلها وإلغاؤها، وتسجيل الحضور، وصادر المجموعة وواردها ومحاضر اجتماعاتها، والاطّلاع على ملفات أعضائها: البيانات العامة والشخصية والصحية.';
