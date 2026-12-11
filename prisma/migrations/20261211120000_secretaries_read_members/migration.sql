-- =====================================================================
-- Increment 7a, follow-up: the unit and group secretaries open their
-- members' files (the user's answer of 2026-12-11: "general + personal +
-- health"; 06 D104).
-- CONFIGURATION ONLY: no table, column, constraint, function or trigger.
-- The two shipped roles of 7a, أمين سرّ الوحدة ('role_unit_secretary',
-- UNIT) and أمين سرّ المجموعة ('role_group_secretary', GROUP), gain
-- members.read, members.personal.read and members.health.read, within
-- their unit or group as every grant is. members.health.read is protected
-- (04 §5): from now on only a holder of roles.grant.health (the system
-- administrator) may grant, revoke or edit these roles, as for the unit
-- leader. 6 rows of "RolePermission", each written to the audit log as the
-- same change made in the application would be; the two descriptions,
-- where they still read as 7a wrote them.
-- Rollback (rehearsed), in one transaction: delete the permissions this
-- migration's audit entries say it added, put back the two descriptions
-- where they still read as this migration wrote them (its audit entries
-- stay: the log is append-only), then delete this migration's row from
-- _prisma_migrations. Nothing is lost by it: it only takes reading away.
-- =====================================================================

WITH added AS (
  INSERT INTO "RolePermission" ("roleId", "permission") VALUES
    ('role_unit_secretary', 'members.read'),
    ('role_unit_secretary', 'members.personal.read'),
    ('role_unit_secretary', 'members.health.read'),
    ('role_group_secretary', 'members.read'),
    ('role_group_secretary', 'members.personal.read'),
    ('role_group_secretary', 'members.health.read')
  ON CONFLICT DO NOTHING
  RETURNING "roleId", "permission"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_7a2_' || gen_random_uuid()::text, 'role.permissions', NULL, 'role', r."id",
       json_build_object('key', r."key", 'added', a."permission", 'by', 'migration 20261211120000_secretaries_read_members')::text
  FROM added a JOIN "Role" r ON r."id" = a."roleId";

UPDATE "Role" SET
  "description" = 'لوحدته ومجموعاتها: إنشاء الأنشطة وتعديلها وإلغاؤها، وتسجيل الحضور، والاطّلاع على ملفات أعضائها: البيانات العامة والشخصية والصحية.'
 WHERE "id" = 'role_unit_secretary'
   AND "description" = 'لوحدته ومجموعاتها: إنشاء الأنشطة وتعديلها وإلغاؤها، وتسجيل الحضور. لا يفتح ملفات الأعضاء.';
UPDATE "Role" SET
  "description" = 'لمجموعته: إنشاء أنشطتها وتعديلها وإلغاؤها، وتسجيل الحضور، والاطّلاع على ملفات أعضائها: البيانات العامة والشخصية والصحية.'
 WHERE "id" = 'role_group_secretary'
   AND "description" = 'لمجموعته: إنشاء أنشطتها وتعديلها وإلغاؤها، وتسجيل الحضور. لا يفتح ملفات الأعضاء.';
