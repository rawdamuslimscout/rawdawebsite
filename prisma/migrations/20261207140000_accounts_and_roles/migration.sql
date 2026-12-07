-- =====================================================================
-- Scouting registry, increment 2: accounts and authorization.
--
-- ADDITIVE: 4 new tables (User, Role, RolePermission, RoleAssignment) and
-- one enum, their integrity rules, the default roles, RLS. Existing data is
-- COPIED, never moved or changed: every row of "Admin" becomes a "User" with
-- the SAME id (audit trail and open sessions stay valid), a lower-case
-- username, the same password hash and session version, and the system
-- administrator role (docs/platform/04-authorization.md §6). The "Admin"
-- table stays, unused by the new release, so a rollback still works; until
-- it is dropped, a trigger mirrors password and session changes made by the
-- previous release into "User".
--
-- Also pins search_path on the increment-1 functions (hardening; Supabase's
-- advisor flags functions with a mutable search_path). Their bodies are
-- unchanged.
--
-- APPLY DELIBERATELY: back up first, then `pnpm prisma migrate deploy` with
-- DIRECT_URL, then deploy the release that signs in with "User" right away
-- (docs/operations-runbook.md). Never `migrate dev` on production.
--
-- Fails as a whole (nothing applied) if two admins' usernames differ only by
-- letter case: rename one first.
--
-- Rollback (while no new users or grants were made; rehearsed): drop the
-- trigger rf_admin_mirror on "Admin", the 4 tables, the "ScopeType" enum,
-- the functions added here (rf_user_guard, rf_role_guard,
-- rf_role_assignment_guard, rf_keep_one_system_admin, rf_admin_mirror),
-- then delete this migration's row from _prisma_migrations. The search_path
-- settings may stay; the audit entries of the bootstrap grants stay too
-- (the log is append-only), and re-applying the migration later works.
-- =====================================================================

-- CreateEnum
CREATE TYPE "ScopeType" AS ENUM ('ORGANIZATION', 'UNIT', 'GROUP');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "email" TEXT,
    "displayName" TEXT NOT NULL,
    "passwordHash" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sessionVersion" INTEGER NOT NULL DEFAULT 0,
    "memberId" TEXT,
    "lastLoginAt" TIMESTAMP(3),
    "deactivatedAt" TIMESTAMP(3),
    "deactivatedById" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Role" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "grantsAll" BOOLEAN NOT NULL DEFAULT false,
    "scopeTypes" "ScopeType"[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RolePermission" (
    "roleId" TEXT NOT NULL,
    "permission" TEXT NOT NULL,

    CONSTRAINT "RolePermission_pkey" PRIMARY KEY ("roleId","permission")
);

-- CreateTable
CREATE TABLE "RoleAssignment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "scopeType" "ScopeType" NOT NULL,
    "unitId" TEXT,
    "unitKind" TEXT NOT NULL DEFAULT 'unit',
    "groupId" TEXT,
    "note" TEXT NOT NULL DEFAULT '',
    "grantedById" TEXT,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedById" TEXT,
    "revokedAt" TIMESTAMP(3),
    "revokeReason" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "RoleAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE UNIQUE INDEX "User_memberId_key" ON "User"("memberId");

-- CreateIndex
CREATE INDEX "User_email_idx" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Role_key_key" ON "Role"("key");

-- CreateIndex
CREATE INDEX "RoleAssignment_userId_revokedAt_idx" ON "RoleAssignment"("userId", "revokedAt");

-- CreateIndex
CREATE INDEX "RoleAssignment_roleId_idx" ON "RoleAssignment"("roleId");

-- CreateIndex
CREATE INDEX "RoleAssignment_unitId_idx" ON "RoleAssignment"("unitId");

-- CreateIndex
CREATE INDEX "RoleAssignment_groupId_idx" ON "RoleAssignment"("groupId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoleAssignment" ADD CONSTRAINT "RoleAssignment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoleAssignment" ADD CONSTRAINT "RoleAssignment_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoleAssignment" ADD CONSTRAINT "RoleAssignment_unitId_unitKind_fkey" FOREIGN KEY ("unitId", "unitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "RoleAssignment" ADD CONSTRAINT "RoleAssignment_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ScoutGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- =====================================================================
-- Integrity layer. Errors start with a stable code (RF_...) that
-- src/modules/registry/errors.ts turns into Arabic. The services check
-- first; these rules are the last line of defence against bugs, races
-- and manual SQL.
-- =====================================================================

-- ---------- users ----------
ALTER TABLE "User"
  ADD CONSTRAINT "User_username_normalized" CHECK ("username" = lower(btrim("username")) AND length("username") BETWEEN 1 AND 64),
  ADD CONSTRAINT "User_email_normalized" CHECK ("email" IS NULL OR ("email" = lower(btrim("email")) AND "email" LIKE '%_@_%')),
  ADD CONSTRAINT "User_display_name_not_blank" CHECK (btrim("displayName") <> ''),
  ADD CONSTRAINT "User_session_version" CHECK ("sessionVersion" >= 0);

-- A user is never deleted (their actions stay attributable): deactivate instead.
-- Deactivation always signs the user out everywhere, and a session version
-- never goes back (an old session token can't become valid again).
CREATE FUNCTION rf_user_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_USER_DELETE_FORBIDDEN' USING ERRCODE = '23514';
  END IF;
  IF NEW."sessionVersion" < OLD."sessionVersion" THEN
    RAISE EXCEPTION 'RF_SESSION_VERSION_DECREASE' USING ERRCODE = '23514';
  END IF;
  IF OLD."isActive" AND NOT NEW."isActive" THEN
    NEW."sessionVersion" := GREATEST(NEW."sessionVersion", OLD."sessionVersion" + 1);
    NEW."deactivatedAt" := COALESCE(NEW."deactivatedAt", CURRENT_TIMESTAMP);
  ELSIF NEW."isActive" AND NOT OLD."isActive" THEN
    NEW."deactivatedAt" := NULL;
    NEW."deactivatedById" := NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_user_guard BEFORE UPDATE OR DELETE ON "User"
  FOR EACH ROW EXECUTE FUNCTION rf_user_guard();

-- ---------- roles ----------
ALTER TABLE "Role"
  ADD CONSTRAINT "Role_key_format" CHECK ("key" ~ '^[a-z][a-z0-9_]{1,62}$'),
  ADD CONSTRAINT "Role_name_not_blank" CHECK (btrim("nameAr") <> ''),
  ADD CONSTRAINT "Role_scope_types" CHECK ("scopeTypes" IS NOT NULL AND cardinality("scopeTypes") >= 1),
  -- "All permissions" belongs to the shipped system administrator role only.
  ADD CONSTRAINT "Role_grants_all_system_only" CHECK (NOT "grantsAll" OR "isSystem");
ALTER TABLE "RolePermission"
  ADD CONSTRAINT "RolePermission_format" CHECK ("permission" ~ '^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$');

-- A role's identity and flags never change; shipped roles keep their scopes
-- and are never deleted. (Their names and permissions are editable through
-- the application, which applies the protected-permission rules.)
CREATE FUNCTION rf_role_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."isSystem" THEN
      RAISE EXCEPTION 'RF_ROLE_SYSTEM_PROTECTED' USING ERRCODE = '23514';
    END IF;
    RETURN OLD; -- a role that was ever granted is kept by the foreign key
  END IF;
  IF NEW."key" <> OLD."key" OR NEW."isSystem" <> OLD."isSystem" OR NEW."grantsAll" <> OLD."grantsAll"
     OR (OLD."isSystem" AND NEW."scopeTypes" IS DISTINCT FROM OLD."scopeTypes") THEN
    RAISE EXCEPTION 'RF_ROLE_SYSTEM_PROTECTED' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_role_guard BEFORE UPDATE OR DELETE ON "Role"
  FOR EACH ROW EXECUTE FUNCTION rf_role_guard();

-- ---------- role assignments ----------
ALTER TABLE "RoleAssignment"
  ADD CONSTRAINT "RoleAssignment_unit_kind" CHECK ("unitKind" = 'unit'),
  ADD CONSTRAINT "RoleAssignment_scope_shape" CHECK (
       ("scopeType" = 'ORGANIZATION' AND "unitId" IS NULL     AND "groupId" IS NULL)
    OR ("scopeType" = 'UNIT'         AND "unitId" IS NOT NULL AND "groupId" IS NULL)
    OR ("scopeType" = 'GROUP'        AND "groupId" IS NOT NULL AND "unitId" IS NULL)),
  ADD CONSTRAINT "RoleAssignment_revoked_after_granted" CHECK ("revokedAt" IS NULL OR "revokedAt" >= "grantedAt");

-- One active grant of a role per user and scope (revoked grants are unlimited history).
CREATE UNIQUE INDEX "RoleAssignment_no_duplicate_active"
  ON "RoleAssignment" ("userId", "roleId", "scopeType", COALESCE("unitId", ''), COALESCE("groupId", ''))
  WHERE "revokedAt" IS NULL;

-- Grants are history: never deleted, never re-pointed, revoked once for good.
-- A role is granted only at the scopes it is made for, and never into an
-- archived group.
CREATE FUNCTION rf_role_assignment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE allowed "ScopeType"[];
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
    RETURN NEW;
  END IF;
  IF NEW."userId" <> OLD."userId" OR NEW."roleId" <> OLD."roleId" OR NEW."scopeType" <> OLD."scopeType"
     OR NEW."unitId" IS DISTINCT FROM OLD."unitId" OR NEW."groupId" IS DISTINCT FROM OLD."groupId"
     OR NEW."grantedAt" <> OLD."grantedAt" OR NEW."grantedById" IS DISTINCT FROM OLD."grantedById" THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF OLD."revokedAt" IS NOT NULL AND (NEW."revokedAt" IS DISTINCT FROM OLD."revokedAt"
     OR NEW."revokedById" IS DISTINCT FROM OLD."revokedById" OR NEW."revokeReason" <> OLD."revokeReason") THEN
    RAISE EXCEPTION 'RF_HISTORY_REOPEN_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_role_assignment_guard BEFORE INSERT OR UPDATE OR DELETE ON "RoleAssignment"
  FOR EACH ROW EXECUTE FUNCTION rf_role_assignment_guard();

-- ---------- at least one active system administrator, always ----------
-- Checked after revoking a system administrator grant or deactivating a user
-- who holds one. The advisory lock serialises two administrators removing
-- each other at the same moment: the second one sees the first change and
-- is refused (READ COMMITTED, as the application uses).
CREATE FUNCTION rf_keep_one_system_admin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'RoleAssignment' THEN
    IF NEW."scopeType" <> 'ORGANIZATION'
       OR NOT EXISTS (SELECT 1 FROM "Role" WHERE id = NEW."roleId" AND "grantsAll") THEN
      RETURN NULL;
    END IF;
  ELSIF NOT EXISTS (
         SELECT 1 FROM "RoleAssignment" ra JOIN "Role" r ON r.id = ra."roleId"
          WHERE ra."userId" = NEW.id AND ra."revokedAt" IS NULL
            AND ra."scopeType" = 'ORGANIZATION' AND r."grantsAll") THEN
    RETURN NULL;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('rf_system_admins', 0));
  IF NOT EXISTS (
       SELECT 1 FROM "RoleAssignment" ra
         JOIN "Role" r ON r.id = ra."roleId"
         JOIN "User" u ON u.id = ra."userId"
        WHERE r."grantsAll" AND ra."scopeType" = 'ORGANIZATION' AND ra."revokedAt" IS NULL AND u."isActive") THEN
    RAISE EXCEPTION 'RF_LAST_SYSTEM_ADMIN' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER rf_keep_one_system_admin AFTER UPDATE OF "revokedAt" ON "RoleAssignment"
  FOR EACH ROW WHEN (OLD."revokedAt" IS NULL AND NEW."revokedAt" IS NOT NULL)
  EXECUTE FUNCTION rf_keep_one_system_admin();
CREATE TRIGGER rf_keep_one_system_admin AFTER UPDATE OF "isActive" ON "User"
  FOR EACH ROW WHEN (OLD."isActive" AND NOT NEW."isActive")
  EXECUTE FUNCTION rf_keep_one_system_admin();

-- ---------- transition: the previous release still writes "Admin" ----------
-- Between this migration and the deploy of the release that signs in with
-- "User", a password reset or a logout handled by the previous release must
-- reach "User" too (a logout there must still revoke the session here).
-- Dropped together with the "Admin" table.
CREATE FUNCTION rf_admin_mirror() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "User"
     SET "passwordHash" = NEW."passwordHash",
         "sessionVersion" = GREATEST("sessionVersion", NEW."sessionVersion"),
         "updatedAt" = CURRENT_TIMESTAMP
   WHERE id = NEW.id
     AND ("passwordHash" IS DISTINCT FROM NEW."passwordHash" OR "sessionVersion" < NEW."sessionVersion");
  RETURN NULL;
END $$;
CREATE TRIGGER rf_admin_mirror AFTER UPDATE ON "Admin"
  FOR EACH ROW EXECUTE FUNCTION rf_admin_mirror();

-- ---------- pin search_path on every rf_* function ----------
ALTER FUNCTION rf_member_code_valid(text) SET search_path = public, pg_temp;
ALTER FUNCTION rf_member_guard() SET search_path = public, pg_temp;
ALTER FUNCTION rf_membership_status_sync() SET search_path = public, pg_temp;
ALTER FUNCTION rf_activity_status_sync() SET search_path = public, pg_temp;
ALTER FUNCTION rf_unit_membership_guard() SET search_path = public, pg_temp;
ALTER FUNCTION rf_group_membership_guard() SET search_path = public, pg_temp;
ALTER FUNCTION rf_assignment_guard() SET search_path = public, pg_temp;
ALTER FUNCTION rf_membership_end_guard() SET search_path = public, pg_temp;
ALTER FUNCTION rf_history_guard() SET search_path = public, pg_temp;
ALTER FUNCTION rf_append_only() SET search_path = public, pg_temp;
ALTER FUNCTION rf_scout_group_guard() SET search_path = public, pg_temp;
ALTER FUNCTION rf_position_guard() SET search_path = public, pg_temp;
ALTER FUNCTION rf_user_guard() SET search_path = public, pg_temp;
ALTER FUNCTION rf_role_guard() SET search_path = public, pg_temp;
ALTER FUNCTION rf_role_assignment_guard() SET search_path = public, pg_temp;
ALTER FUNCTION rf_keep_one_system_admin() SET search_path = public, pg_temp;
ALTER FUNCTION rf_admin_mirror() SET search_path = public, pg_temp;

-- =====================================================================
-- Default roles (04-authorization.md §6). Names and permissions are
-- editable in the application; key, flags and scopes of these shipped roles
-- are not. Permission strings must exist in src/modules/access/permissions.ts
-- (an integration test checks it). Protected (health) permissions:
-- members.health.read, members.health.write, members.export.health,
-- roles.grant.health. "All permissions" never includes them.
-- =====================================================================
INSERT INTO "Role" ("id", "key", "nameAr", "description", "isSystem", "grantsAll", "scopeTypes", "updatedAt")
VALUES
  ('role_system_admin', 'system_admin', 'مدير النظام',
   'كلّ الصلاحيات ما عدا الصحية، ومنح الأدوار الصحية (منحٌ ظاهر ومسجَّل).', true, true, '{ORGANIZATION}', CURRENT_TIMESTAMP),
  ('role_troop_leader', 'troop_leader', 'عميد الفوج',
   'كلّ الصلاحيات ما عدا الصحية، بما فيها الأعضاء السابقون. دورٌ في النظام، مستقلّ عن مهمة «عميد الفوج».', true, false, '{ORGANIZATION}', CURRENT_TIMESTAMP),
  ('role_troop_secretary', 'troop_secretary', 'أمين سرّ الفوج',
   'صلاحيات أمين السجلّ، والاطّلاع على البيانات الصحية وجهات الاتصال في الطوارئ للفوج كلّه، والأعضاء السابقون.', true, false, '{ORGANIZATION}', CURRENT_TIMESTAMP),
  ('role_registry_officer', 'registry_officer', 'أمين السجلّ',
   'إدارة سجلّ الأعضاء للفوج كلّه: البيانات العامة والشخصية والمقيّدة، الانتساب والتكليفات، الوثائق، الاستيراد.', true, false, '{ORGANIZATION}', CURRENT_TIMESTAMP),
  ('role_unit_leader', 'unit_leader', 'قائد الوحدة',
   'لأعضاء وحدته: البيانات العامة والشخصية والصحية، مهامّ الوحدة، الانتساب والتكليفات داخل الوحدة.', true, false, '{UNIT}', CURRENT_TIMESTAMP),
  ('role_unit_admin', 'unit_admin', 'مسؤول الوحدة',
   'لأعضاء وحدته: البيانات العامة والشخصية قراءةً وتعديلًا، الانتساب داخل الوحدة، السجلّات، رفع الوثائق.', true, false, '{UNIT}', CURRENT_TIMESTAMP),
  ('role_group_leader', 'group_leader', 'قائد المجموعة',
   'لأعضاء مجموعته: البيانات العامة، والحضور لاحقًا.', true, false, '{GROUP}', CURRENT_TIMESTAMP),
  ('role_health_officer', 'health_officer', 'المسؤول الصحي',
   'اختياري: البيانات العامة والصحية (قراءةً وتعديلًا) في نطاقه.', true, false, '{ORGANIZATION,UNIT}', CURRENT_TIMESTAMP),
  ('role_site_editor', 'site_editor', 'محرّر الموقع',
   'محتوى الموقع العامّ فقط (الأخبار، الأنشطة، الهيكل، الإعدادات…).', true, false, '{ORGANIZATION}', CURRENT_TIMESTAMP),
  ('role_viewer', 'viewer', 'مُطّلع',
   'اطّلاع على البيانات العامة والتقارير في نطاقه.', true, false, '{ORGANIZATION,UNIT,GROUP}', CURRENT_TIMESTAMP);

-- The registry officer's permissions, shared by the troop secretary.
INSERT INTO "RolePermission" ("roleId", "permission")
SELECT r.role, p.permission
  FROM (VALUES ('role_registry_officer'), ('role_troop_secretary')) AS r(role)
 CROSS JOIN (VALUES
   ('dashboard.view'), ('reports.view'),
   ('members.read'), ('members.write'),
   ('members.personal.read'), ('members.personal.write'),
   ('members.restricted.read'), ('members.restricted.write'),
   ('members.create'), ('members.status'), ('members.archive'), ('members.verify'), ('members.export'),
   ('placement.manage'), ('appointments.manage'), ('records.write'),
   ('documents.upload'), ('documents.verify'), ('imports.run'), ('reference-data.manage')
 ) AS p(permission);

INSERT INTO "RolePermission" ("roleId", "permission")
VALUES
  ('role_system_admin', 'roles.grant.health'),
  ('role_troop_secretary', 'members.health.read'),
  ('role_troop_secretary', 'members.former.read'),
  ('role_troop_secretary', 'members.former.manage'),

  ('role_unit_leader', 'dashboard.view'),
  ('role_unit_leader', 'reports.view'),
  ('role_unit_leader', 'members.read'),
  ('role_unit_leader', 'members.personal.read'),
  ('role_unit_leader', 'members.health.read'),
  ('role_unit_leader', 'positions.manage'),
  ('role_unit_leader', 'placement.manage'),
  ('role_unit_leader', 'appointments.manage'),

  ('role_unit_admin', 'dashboard.view'),
  ('role_unit_admin', 'reports.view'),
  ('role_unit_admin', 'members.read'),
  ('role_unit_admin', 'members.write'),
  ('role_unit_admin', 'members.personal.read'),
  ('role_unit_admin', 'members.personal.write'),
  ('role_unit_admin', 'placement.manage'),
  ('role_unit_admin', 'records.write'),
  ('role_unit_admin', 'documents.upload'),

  ('role_group_leader', 'dashboard.view'),
  ('role_group_leader', 'members.read'),
  ('role_group_leader', 'attendance.record'),

  ('role_health_officer', 'members.read'),
  ('role_health_officer', 'members.health.read'),
  ('role_health_officer', 'members.health.write'),

  ('role_site_editor', 'site.content'),

  ('role_viewer', 'dashboard.view'),
  ('role_viewer', 'members.read'),
  ('role_viewer', 'reports.view');

-- The troop leader: every permission except the protected ones.
INSERT INTO "RolePermission" ("roleId", "permission")
SELECT 'role_troop_leader', p.permission
  FROM (VALUES
   ('dashboard.view'), ('reports.view'), ('reports.export'),
   ('members.read'), ('members.write'),
   ('members.personal.read'), ('members.personal.write'),
   ('members.restricted.read'), ('members.restricted.write'),
   ('members.create'), ('members.status'), ('members.archive'), ('members.verify'), ('members.export'),
   ('members.former.read'), ('members.former.manage'),
   ('placement.manage'), ('groups.manage'), ('positions.manage'), ('appointments.manage'), ('records.write'),
   ('documents.upload'), ('documents.verify'), ('documents.purge'),
   ('applications.read'), ('applications.process'),
   ('activities.manage'), ('attendance.record'),
   ('reference-data.manage'), ('profile-config.edit'), ('profile-config.publish'), ('imports.run'),
   ('users.manage'), ('roles.manage'), ('audit.read'),
   ('site.content')
 ) AS p(permission);

-- =====================================================================
-- Today's administrators become users with the same ids, and system
-- administrators (04 §6: no one loses access at the switch). Each grant is
-- written to the audit log.
-- =====================================================================
INSERT INTO "User" ("id", "username", "displayName", "passwordHash", "isActive", "sessionVersion", "createdAt", "updatedAt")
SELECT a."id", lower(btrim(a."username")), btrim(a."username"), a."passwordHash", true, a."sessionVersion", a."createdAt", CURRENT_TIMESTAMP
  FROM "Admin" a;

INSERT INTO "RoleAssignment" ("id", "userId", "roleId", "scopeType", "note")
SELECT 'ra_bootstrap_' || u."id", u."id", 'role_system_admin', 'ORGANIZATION',
       'Administrator before roles existed (migration 20261207140000_accounts_and_roles)'
  FROM "User" u;

-- Random ids: the audit log is append-only, so after a rollback these rows
-- stay, and applying the migration again must not collide with them.
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_bootstrap_' || gen_random_uuid()::text, 'role.grant', NULL, 'user', u."id",
       '{"role":"system_admin","scope":"ORGANIZATION","by":"migration 20261207140000_accounts_and_roles"}'
  FROM "User" u;

-- =====================================================================
-- Row Level Security, like every other table: the app connects as the
-- owner and is unaffected; Supabase's anon and authenticated API roles get
-- nothing.
-- =====================================================================
ALTER TABLE public."User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Role" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RolePermission" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."RoleAssignment" ENABLE ROW LEVEL SECURITY;
