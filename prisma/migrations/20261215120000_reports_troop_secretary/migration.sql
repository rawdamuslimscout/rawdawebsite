-- =====================================================================
-- Increment 10a: reports and exports
-- (docs/platform/10-reports-exports.md §4; decision D111, question 6).
-- The troop secretary downloads the statistics and reports too
-- (reports.export), as the troop leader does: they could already download
-- member lists (members.export) but not the counts, probably an oversight of
-- increment 2. No table changes: reports read the existing tables, and each
-- download is written to the audit log by the application.
-- Written to the audit log like the same change made in the application.
-- =====================================================================
WITH added AS (
  INSERT INTO "RolePermission" ("roleId", "permission")
  VALUES ('role_troop_secretary', 'reports.export')
  ON CONFLICT DO NOTHING
  RETURNING "roleId", "permission"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_d111_' || gen_random_uuid()::text, 'role.permissions', NULL, 'role', r."id",
       json_build_object('key', r."key", 'added', a."permission", 'by', 'migration 20261215120000_reports_troop_secretary')::text
  FROM added a JOIN "Role" r ON r."id" = a."roleId";

-- Its description, where it still reads as shipped (9a).
UPDATE "Role" SET
  "description" = 'صلاحيات أمين السجلّ، والاطّلاع على البيانات الصحية وجهات الاتصال في الطوارئ للفوج كلّه، والأعضاء السابقون، وأنشطة الفوج، وشارات الأعضاء، وطلبات الانتساب، وتنزيل التقارير.'
 WHERE "id" = 'role_troop_secretary'
   AND "description" = 'صلاحيات أمين السجلّ، والاطّلاع على البيانات الصحية وجهات الاتصال في الطوارئ للفوج كلّه، والأعضاء السابقون، وأنشطة الفوج، وشارات الأعضاء، وطلبات الانتساب.';
