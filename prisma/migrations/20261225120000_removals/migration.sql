-- =====================================================================
-- Increment 14b: what the troop no longer needs, and former members for the
-- leaders (06 D132–D134; the user's requests on the rules, 2026-12-21).
--
-- No table, column, row of history or database rule is dropped: the app
-- stops reviewing files and documents, purging documents and proposing
-- health edits, and every record of those stays as it is.
--
-- Data, each change written to the audit log:
--   - eight permissions leave every role and every office's choices:
--     members.health.read, members.health.write, members.health.propose,
--     members.export.health, roles.grant.health (health goes with the
--     member's file, D132), members.verify, documents.verify,
--     documents.purge (nobody reviews or purges, D134);
--   - the units' secretaries' health proposals are turned off (D132);
--   - members.former.read for a unit's and a group's leader (D133);
--   - the descriptions of five roles, where they still read as 14a left them.
--
-- Refuses, and changes nothing, while a health proposal waits: someone
-- decides it in the app first (production had none on 2026-12-21).
--
-- Rollback (rollback-removals.sql, kept with the backup): puts back what the
-- audit entries of this migration list, then removes its entry.
-- =====================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "HealthChangeRequest" WHERE "status" = 'WAITING') THEN
    RAISE EXCEPTION 'RF_HEALTH_PROPOSAL_WAITING: decide the waiting health proposals in the app first' USING ERRCODE = '23514';
  END IF;
END $$;

-- ---------- D132, D134: the eight permissions leave the roles ----------

WITH removed AS (
  DELETE FROM "RolePermission"
   WHERE "permission" IN ('members.health.read', 'members.health.write', 'members.health.propose', 'members.export.health',
                          'roles.grant.health', 'members.verify', 'documents.verify', 'documents.purge')
  RETURNING "roleId", "permission"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d132_' || gen_random_uuid()::text, 'role.permissions', NULL, 'role', r."id",
       json_build_object('key', r."key", 'removed', string_agg(x."permission", ',' ORDER BY x."permission"),
                         'by', 'migration 20261225120000_removals')::text
  FROM removed x JOIN "Role" r ON r."id" = x."roleId"
 GROUP BY r."id", r."key";

-- ...and the offices' choices (the check already refused the health ones).
WITH removed AS (
  DELETE FROM "OfficeOption"
   WHERE "permission" IN ('members.health.read', 'members.health.write', 'members.health.propose', 'members.export.health',
                          'roles.grant.health', 'members.verify', 'documents.verify', 'documents.purge')
  RETURNING "id", "positionId", "level", "unitId", "groupId", "permission", "allowed", "updatedById", "updatedAt"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d132_' || gen_random_uuid()::text, 'office.options', NULL, 'position', r."positionId",
       json_build_object('level', r."level", 'unitId', r."unitId", 'groupId', r."groupId", 'removed', r."permission",
                         'row', json_build_object('id', r."id", 'allowed', r."allowed", 'updatedById', r."updatedById",
                                                  'updatedAt', r."updatedAt"),
                         'by', 'migration 20261225120000_removals')::text
  FROM removed r;

-- ---------- D132: no more health proposals ----------

WITH was AS (
  SELECT "updatedById", "updatedAt" FROM "HealthSettings" WHERE "id" = 'health' AND "unitSecretariesPropose"
), turned AS (
  UPDATE "HealthSettings" SET "unitSecretariesPropose" = false, "updatedById" = NULL, "updatedAt" = now() AT TIME ZONE 'UTC'
   WHERE "id" = 'health' AND "unitSecretariesPropose"
  RETURNING "id"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d132_' || gen_random_uuid()::text, 'health.settings.update', NULL, 'health_settings', t."id",
       json_build_object('unitSecretariesPropose', false, 'before', json_build_object('updatedById', w."updatedById", 'updatedAt', w."updatedAt"),
                         'by', 'migration 20261225120000_removals')::text
  FROM turned t CROSS JOIN was w;

-- ---------- D133: the leaders see those who left their unit or group ----------

WITH added AS (
  INSERT INTO "RolePermission" ("roleId", "permission") VALUES
    ('role_unit_leader',  'members.former.read'),
    ('role_group_leader', 'members.former.read')
  ON CONFLICT DO NOTHING
  RETURNING "roleId", "permission"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d133_' || gen_random_uuid()::text, 'role.permissions', NULL, 'role', r."id",
       json_build_object('key', r."key", 'added', string_agg(a."permission", ',' ORDER BY a."permission"),
                         'by', 'migration 20261225120000_removals')::text
  FROM added a JOIN "Role" r ON r."id" = a."roleId"
 GROUP BY r."id", r."key";

-- ---------- the descriptions, where they still read as 14a left them ----------

UPDATE "Role" SET "description" =
  'أعلى حساب في النظام: كلّ الصلاحيات ما عدا عمل الأمانات، أي أمانة السرّ (السجلّ الكشفي، الأنشطة والحضور، شارات الأعضاء، معالجة طلبات الانتساب، الصادر والوارد، المحاضر) وأمانة الصندوق وأمانة التجهيزات، فيطّلع على عملها في المستويات كلّها، ومنه الاطّلاع على طلبات الانتساب والأعضاء السابقين. يدير الحسابات والأدوار، ويمنح أيّ دور ومنه دوره هو، ويعطي أصحاب المهامّ أيّ صلاحية.'
 WHERE "id" = 'role_troop_leader'
   AND "description" = 'أعلى حساب في النظام: كلّ الصلاحيات ما عدا البيانات الصحية وعمل الأمانات، أي أمانة السرّ (السجلّ الكشفي، الأنشطة والحضور، شارات الأعضاء، معالجة طلبات الانتساب، الصادر والوارد، المحاضر) وأمانة الصندوق وأمانة التجهيزات، فيطّلع على عملها في المستويات كلّها، ومنه الاطّلاع على طلبات الانتساب والأعضاء السابقين. يدير الحسابات والأدوار، ويمنح أيّ دور ومنه دوره هو، ويعطي أصحاب المهامّ أيّ صلاحية.';

UPDATE "Role" SET "description" =
  'لأعضاء وحدته: البيانات العامة والشخصية والصحية وتنزيل قوائمهم، ومن ترك الوحدة منهم اطّلاعًا (البيانات العامة والشخصية، مع سبب تركه)، مهامّ الوحدة، الانتساب والتكليفات داخل الوحدة، إنشاء مجموعات الوحدة وأرشفتها، والاطّلاع على الصادر والوارد والمحاضر في الوحدة ومجموعاتها، وعلى صندوق الوحدة ومخزنها وصناديق مجموعاتها ومخازنها.'
 WHERE "id" = 'role_unit_leader'
   AND "description" = 'لأعضاء وحدته: البيانات العامة والشخصية والصحية وتنزيل قوائمهم، مهامّ الوحدة، الانتساب والتكليفات داخل الوحدة، إنشاء مجموعات الوحدة وأرشفتها، والاطّلاع على الصادر والوارد والمحاضر في الوحدة ومجموعاتها، وعلى صندوق الوحدة ومخزنها وصناديق مجموعاتها ومخازنها.';

UPDATE "Role" SET "description" =
  'لوحدته ومجموعاتها: إنشاء الأنشطة وتعديلها وإلغاؤها، وتسجيل الحضور، وتوزيع الأعضاء على المجموعات، وتقارير الوحدة وتنزيل قوائمها، والاطّلاع على ملفات أعضائها: البيانات العامة والشخصية والصحية. ويسجّل صادر الوحدة وواردها ومحاضر مجلسها، ويطّلع على الصادر والوارد والمحاضر في مجموعاتها.'
 WHERE "id" = 'role_unit_secretary'
   AND "description" = 'لوحدته ومجموعاتها: إنشاء الأنشطة وتعديلها وإلغاؤها، وتسجيل الحضور، وتوزيع الأعضاء على المجموعات، وتقارير الوحدة وتنزيل قوائمها، والاطّلاع على ملفات أعضائها: البيانات العامة والشخصية والصحية. ويقترح تعديل بياناتهم الصحية حين يسمح بذلك أمين سرّ الفوج، ولا يسري التعديل إلّا بموافقته. ويسجّل صادر الوحدة وواردها ومحاضر مجلسها، ويطّلع على الصادر والوارد والمحاضر في مجموعاتها.';

UPDATE "Role" SET "description" =
  'لأعضاء مجموعته: البيانات العامة والصحية وتقاريرها وتنزيل قوائمهم، ومن ترك المجموعة منهم اطّلاعًا (البيانات العامة، مع سبب تركه). ويطّلع على صادر المجموعة وواردها ومحاضر اجتماعاتها وصندوقها ومخزنها. الأنشطة والحضور والكتب والمحاضر يسجّلها أمناء السرّ، والصندوق والمخزن أميناهما.'
 WHERE "id" = 'role_group_leader'
   AND "description" = 'لأعضاء مجموعته: البيانات العامة وتقاريرها وتنزيل قوائمهم. ويطّلع على صادر المجموعة وواردها ومحاضر اجتماعاتها وصندوقها ومخزنها. الأنشطة والحضور والكتب والمحاضر يسجّلها أمناء السرّ، والصندوق والمخزن أميناهما.';

-- The retired health officer's role keeps reading the file (and its health data with it), no longer editing.
UPDATE "Role" SET "description" = 'اختياري: البيانات العامة، والصحية معها اطّلاعًا، في نطاقه.'
 WHERE "id" = 'role_health_officer'
   AND "description" = 'اختياري: البيانات العامة والصحية (قراءةً وتعديلًا) في نطاقه.';
