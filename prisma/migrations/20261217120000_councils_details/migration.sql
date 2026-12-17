-- =====================================================================
-- Increment 12b3: the councils' details (docs/platform/12-offices.md §20;
-- D120: the user's answers of 2026-12-17 to what 12b1 and 12b2 left to
-- confirm).
--   - A unit's leader and secretary read their groups' letters and minutes:
--     "letters.oversee" and "meetings.oversee" for their two roles. They
--     write nothing there.
--   - Nobody approves the minutes: the secretary's closing makes them final.
--     "meetings.approve" is taken from the roles that had it (the troop's,
--     the units' and the groups' leaders), and their descriptions no longer
--     say it. Minutes already closed and waiting for an approval are left as
--     they are: their secretary closes them again, and they are final (the
--     code). No meeting is changed here.
--   - The council of a cubs' unit is «مجلس الصخرة»: the unit's «عضو مجلس
--     الوحدة» is called so in that stage. Who sits in it (the leaders from
--     بالو up, and all the offices; not كا) is in the code.
-- Data only: no table, column, type or function changes. The site as it runs
-- before this increment's code goes on working (its leaders find no approval
-- to give).
-- Rollback (rehearsed): put the permissions back as they were, delete the
-- title, restore the four descriptions.
-- =====================================================================

-- ---------- a unit's leader and secretary read their groups' ----------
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
                         'by', 'migration 20261217120000_councils_details')::text
  FROM added a JOIN "Role" r ON r."id" = a."roleId"
 GROUP BY r."id", r."key";

-- ---------- nobody approves the minutes ----------
WITH removed AS (
  DELETE FROM "RolePermission"
   WHERE "permission" = 'meetings.approve'
  RETURNING "roleId", "permission"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d120_' || gen_random_uuid()::text, 'role.permissions', NULL, 'role', r."id",
       json_build_object('key', r."key", 'removed', d."permission",
                         'by', 'migration 20261217120000_councils_details')::text
  FROM removed d JOIN "Role" r ON r."id" = d."roleId";

-- ---------- the descriptions, where they still read as shipped ----------
UPDATE "Role" r SET "description" = v.now
  FROM (VALUES
    ('role_troop_leader',
     'كلّ الصلاحيات ما عدا الصحية وعمل أمانة السرّ (السجلّ الكشفي، الأنشطة والحضور، شارات الأعضاء، معالجة طلبات الانتساب، تسجيل الصادر والوارد، كتابة المحاضر)، بما فيها الأعضاء السابقون والاطّلاع على طلبات الانتساب وعلى الصادر والوارد والمحاضر في المستويات كلّها، واعتماد محاضر مجلس الفوج، وضبط صلاحيات مهامّ الفوج.',
     'كلّ الصلاحيات ما عدا الصحية وعمل أمانة السرّ (السجلّ الكشفي، الأنشطة والحضور، شارات الأعضاء، معالجة طلبات الانتساب، تسجيل الصادر والوارد، كتابة المحاضر)، بما فيها الأعضاء السابقون والاطّلاع على طلبات الانتساب وعلى الصادر والوارد والمحاضر في المستويات كلّها، وضبط صلاحيات مهامّ الفوج.'),
    ('role_unit_leader',
     'لأعضاء وحدته: البيانات العامة والشخصية والصحية، مهامّ الوحدة، الانتساب والتكليفات داخل الوحدة، والاطّلاع على صادر الوحدة وواردها، واعتماد محاضر مجلسها.',
     'لأعضاء وحدته: البيانات العامة والشخصية والصحية، مهامّ الوحدة، الانتساب والتكليفات داخل الوحدة، والاطّلاع على الصادر والوارد والمحاضر في الوحدة ومجموعاتها.'),
    ('role_unit_secretary',
     'لوحدته ومجموعاتها: إنشاء الأنشطة وتعديلها وإلغاؤها، وتسجيل الحضور، والاطّلاع على ملفات أعضائها: البيانات العامة والشخصية والصحية. ويقترح تعديل بياناتهم الصحية حين يسمح بذلك أمين سرّ الفوج، ولا يسري التعديل إلّا بموافقته. ويسجّل صادر الوحدة وواردها ومحاضر مجلسها.',
     'لوحدته ومجموعاتها: إنشاء الأنشطة وتعديلها وإلغاؤها، وتسجيل الحضور، والاطّلاع على ملفات أعضائها: البيانات العامة والشخصية والصحية. ويقترح تعديل بياناتهم الصحية حين يسمح بذلك أمين سرّ الفوج، ولا يسري التعديل إلّا بموافقته. ويسجّل صادر الوحدة وواردها ومحاضر مجلسها، ويطّلع على الصادر والوارد والمحاضر في مجموعاتها.'),
    ('role_group_leader',
     'لأعضاء مجموعته: البيانات العامة. ويطّلع على صادر المجموعة وواردها، ويعتمد محاضر اجتماعاتها. الأنشطة والحضور والكتب والمحاضر يسجّلها أمناء السرّ.',
     'لأعضاء مجموعته: البيانات العامة. ويطّلع على صادر المجموعة وواردها ومحاضر اجتماعاتها. الأنشطة والحضور والكتب والمحاضر يسجّلها أمناء السرّ.')
  ) AS v (role, shipped, now)
 WHERE r."id" = v.role AND r."description" = v.shipped;

-- ---------- the cubs' name for the position, unless the troop gave it one already ----------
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
       json_build_object('fields', 'titles', 'stage', 'cubs', 'by', 'migration 20261217120000_councils_details')::text
  FROM named n;
