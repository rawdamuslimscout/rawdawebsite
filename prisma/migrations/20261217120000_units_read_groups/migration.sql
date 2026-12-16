-- =====================================================================
-- Increment 12b3: what a unit's leader and secretary read in its groups, and
-- the cubs' council (docs/platform/12-offices.md §20; D120: the user's
-- answers of 2026-12-17 to what 12b1 and 12b2 left to confirm).
--   - A unit's leader and secretary read their groups' letters and minutes:
--     "letters.oversee" and "meetings.oversee" for their two roles. They
--     write and approve nothing there.
--   - The council of a cubs' unit is «مجلس الصخرة»: the unit's «عضو مجلس
--     الوحدة» is called so in that stage. Who sits in it (the leaders, from
--     بالو up) is in the code.
-- Data only: no table, column, type or function changes. The site as it runs
-- before this increment's code goes on working.
-- Rollback (rehearsed): delete the four permissions and the title, restore
-- the two descriptions.
-- =====================================================================

WITH added AS (
  INSERT INTO "RolePermission" ("roleId", "permission") VALUES
    ('role_unit_leader',    'letters.oversee'),
    ('role_unit_leader',    'meetings.oversee'),
    ('role_unit_secretary', 'letters.oversee'),
    ('role_unit_secretary', 'meetings.oversee')
  ON CONFLICT DO NOTHING
  RETURNING "roleId", "permission"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d120_' || gen_random_uuid()::text, 'role.permissions', NULL, 'role', r."id",
       json_build_object('key', r."key", 'added', string_agg(a."permission", ',' ORDER BY a."permission"),
                         'by', 'migration 20261217120000_units_read_groups')::text
  FROM added a JOIN "Role" r ON r."id" = a."roleId"
 GROUP BY r."id", r."key";

-- The descriptions, where they still read as shipped.
UPDATE "Role" r SET "description" = v.now
  FROM (VALUES
    ('role_unit_leader',
     'لأعضاء وحدته: البيانات العامة والشخصية والصحية، مهامّ الوحدة، الانتساب والتكليفات داخل الوحدة، والاطّلاع على صادر الوحدة وواردها، واعتماد محاضر مجلسها.',
     'لأعضاء وحدته: البيانات العامة والشخصية والصحية، مهامّ الوحدة، الانتساب والتكليفات داخل الوحدة، والاطّلاع على الصادر والوارد والمحاضر في الوحدة ومجموعاتها، واعتماد محاضر مجلس الوحدة.'),
    ('role_unit_secretary',
     'لوحدته ومجموعاتها: إنشاء الأنشطة وتعديلها وإلغاؤها، وتسجيل الحضور، والاطّلاع على ملفات أعضائها: البيانات العامة والشخصية والصحية. ويقترح تعديل بياناتهم الصحية حين يسمح بذلك أمين سرّ الفوج، ولا يسري التعديل إلّا بموافقته. ويسجّل صادر الوحدة وواردها ومحاضر مجلسها.',
     'لوحدته ومجموعاتها: إنشاء الأنشطة وتعديلها وإلغاؤها، وتسجيل الحضور، والاطّلاع على ملفات أعضائها: البيانات العامة والشخصية والصحية. ويقترح تعديل بياناتهم الصحية حين يسمح بذلك أمين سرّ الفوج، ولا يسري التعديل إلّا بموافقته. ويسجّل صادر الوحدة وواردها ومحاضر مجلسها، ويطّلع على الصادر والوارد والمحاضر في مجموعاتها.')
  ) AS v (role, shipped, now)
 WHERE r."id" = v.role AND r."description" = v.shipped;

-- The cubs' name for the position, unless the troop gave it one already.
WITH named AS (
  INSERT INTO "PositionTitle" ("id", "positionId", "stageId", "titleAr")
  SELECT 'pt_unit_council_member_cubs', p."id", s."id", 'عضو مجلس الصخرة'
    FROM "Position" p, "StageDefinition" s
   WHERE p."key" = 'unit_council_member' AND s."key" = 'cubs'
  ON CONFLICT ("positionId", "stageId") DO NOTHING
  RETURNING "positionId"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d120_' || gen_random_uuid()::text, 'position.update', NULL, 'position', n."positionId",
       json_build_object('fields', 'titles', 'stage', 'cubs', 'by', 'migration 20261217120000_units_read_groups')::text
  FROM named n;
