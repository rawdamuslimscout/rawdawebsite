-- =====================================================================
-- Increment 7a: activities and attendance (docs/platform/07-activities-
-- attendance.md; decisions D99-D102 in 06-decisions.md; the user's answers
-- of 2026-12-10).
-- ADDITIVE: 2 enums, 5 new tables (ScoutingActivityType, ScoutingActivity,
-- ScoutingActivityUnit, AttendanceRecord, ActivityGuest), 1 partial and 1
-- expression unique index, 8 CHECKs, 4 functions, the 10 activity types,
-- two new shipped roles (unit secretary, group secretary). No existing
-- table or row changes, except this configuration, the user's answer of
-- 2026-12-10 ("the secretary creates the activities, the unit's and the
-- group's secretaries take attendance; not the leaders"), audited:
--   - the troop secretary gains activities.manage (troop activities);
--   - the troop leader loses activities.manage and attendance.record, and
--     the group leader attendance.record (3 rows of "RolePermission"; no
--     screen used them before this migration);
--   - the descriptions of these three roles say so, where they still read
--     as shipped.
-- Rules that hold even if the application has a bug:
--   - an activity's level and place agree (troop: no unit; unit: a unit;
--     group: a group of that unit) and never change; only troop activities
--     name the units they concern; its end date is not before its start;
--   - attendance and guests are recorded only for a day of the activity
--     that has come (Beirut's date), never on a cancelled activity; an
--     activity with attendance or guests can't be cancelled, and its dates
--     can't leave a recorded day out; cancelling is final;
--   - one row per member, activity and day; a row's unit and group are the
--     member's on that day, filled from the memberships (the client's values
--     are ignored) and never changed, nor are its activity, member and day;
--   - no new row for a member whose membership has ended;
--   - nothing is deleted: activities are cancelled, rows and guests removed
--     with a reason (then frozen), types withdrawn (their key is fixed). A
--     troop activity's link to a unit may be dropped while the activity has
--     no attendance of that unit.
-- Rollback (rehearsed), in one transaction, only while nothing would be
-- lost: no activity exists, and neither new role is granted (afterwards:
-- roll forward). DROP TABLE "ActivityGuest", "AttendanceRecord",
-- "ScoutingActivityUnit", "ScoutingActivity", "ScoutingActivityType" (their
-- triggers, constraints and indexes go with them); DROP the functions
-- rf_activity_guard(), rf_activity_unit_guard(), rf_attendance_row() and
-- rf_activity_row_guard(); DROP TYPE "AttendanceStatus",
-- "ScoutingActivityLevel"; give back the permissions this migration's audit
-- entries say it removed (activities.manage and attendance.record of
-- 'role_troop_leader', attendance.record of 'role_group_leader'; ON
-- CONFLICT DO NOTHING) and take away those they say it added; delete the
-- two new roles (rf_role_guard protects shipped roles: it is disabled for
-- that one statement, inside the transaction; their permissions go with
-- them); put back the three descriptions where they still read as this
-- migration wrote them (its audit entries stay: the log is append-only);
-- then delete this migration's row from _prisma_migrations.
-- =====================================================================

-- CreateEnum
CREATE TYPE "ScoutingActivityLevel" AS ENUM ('TROOP', 'UNIT', 'GROUP');

-- CreateEnum
CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'LATE', 'ABSENT', 'EXCUSED');

-- CreateTable
CREATE TABLE "ScoutingActivityType" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "labelAr" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScoutingActivityType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScoutingActivity" (
    "id" TEXT NOT NULL,
    "typeId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "level" "ScoutingActivityLevel" NOT NULL,
    "unitId" TEXT,
    "unitKind" TEXT NOT NULL DEFAULT 'unit',
    "groupId" TEXT,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "startTime" TEXT NOT NULL DEFAULT '',
    "endTime" TEXT NOT NULL DEFAULT '',
    "location" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScoutingActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScoutingActivityUnit" (
    "activityId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "unitKind" TEXT NOT NULL DEFAULT 'unit',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScoutingActivityUnit_pkey" PRIMARY KEY ("activityId","unitId")
);

-- CreateTable
CREATE TABLE "AttendanceRecord" (
    "id" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "memberId" TEXT NOT NULL,
    "status" "AttendanceStatus" NOT NULL,
    "unitId" TEXT,
    "unitKind" TEXT NOT NULL DEFAULT 'unit',
    "groupId" TEXT,
    "note" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "removedReason" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "AttendanceRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActivityGuest" (
    "id" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "fullName" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "removedReason" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "ActivityGuest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ScoutingActivityType_key_key" ON "ScoutingActivityType"("key");

-- CreateIndex
CREATE INDEX "ScoutingActivity_startDate_idx" ON "ScoutingActivity"("startDate");

-- CreateIndex
CREATE INDEX "ScoutingActivity_unitId_startDate_idx" ON "ScoutingActivity"("unitId", "startDate");

-- CreateIndex
CREATE INDEX "ScoutingActivity_groupId_startDate_idx" ON "ScoutingActivity"("groupId", "startDate");

-- CreateIndex
CREATE INDEX "ScoutingActivityUnit_unitId_idx" ON "ScoutingActivityUnit"("unitId");

-- CreateIndex
CREATE INDEX "AttendanceRecord_activityId_day_idx" ON "AttendanceRecord"("activityId", "day");

-- CreateIndex
CREATE INDEX "AttendanceRecord_memberId_day_idx" ON "AttendanceRecord"("memberId", "day");

-- CreateIndex
CREATE INDEX "AttendanceRecord_unitId_day_idx" ON "AttendanceRecord"("unitId", "day");

-- CreateIndex
CREATE INDEX "AttendanceRecord_groupId_day_idx" ON "AttendanceRecord"("groupId", "day");

-- CreateIndex
CREATE INDEX "ActivityGuest_activityId_day_idx" ON "ActivityGuest"("activityId", "day");

-- AddForeignKey
ALTER TABLE "ScoutingActivity" ADD CONSTRAINT "ScoutingActivity_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "ScoutingActivityType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScoutingActivity" ADD CONSTRAINT "ScoutingActivity_unitId_unitKind_fkey" FOREIGN KEY ("unitId", "unitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ScoutingActivity" ADD CONSTRAINT "ScoutingActivity_groupId_unitId_fkey" FOREIGN KEY ("groupId", "unitId") REFERENCES "ScoutGroup"("id", "unitId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ScoutingActivityUnit" ADD CONSTRAINT "ScoutingActivityUnit_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "ScoutingActivity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScoutingActivityUnit" ADD CONSTRAINT "ScoutingActivityUnit_unitId_unitKind_fkey" FOREIGN KEY ("unitId", "unitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AttendanceRecord" ADD CONSTRAINT "AttendanceRecord_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "ScoutingActivity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceRecord" ADD CONSTRAINT "AttendanceRecord_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceRecord" ADD CONSTRAINT "AttendanceRecord_unitId_unitKind_fkey" FOREIGN KEY ("unitId", "unitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AttendanceRecord" ADD CONSTRAINT "AttendanceRecord_groupId_unitId_fkey" FOREIGN KEY ("groupId", "unitId") REFERENCES "ScoutGroup"("id", "unitId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ActivityGuest" ADD CONSTRAINT "ActivityGuest_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "ScoutingActivity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =====================================================================
-- Database rules (07 §3)
-- =====================================================================

ALTER TABLE "ScoutingActivityType" ADD CONSTRAINT "ScoutingActivityType_key_format"
  CHECK ("key" ~ '^[a-z][a-z0-9_]{1,62}$' AND btrim("labelAr") <> '');
-- One label per type, spaces and case ignored (the function of increment 4e).
CREATE UNIQUE INDEX "ScoutingActivityType_label_unique" ON "ScoutingActivityType" (rf_list_name_key("labelAr"));

ALTER TABLE "ScoutingActivity" ADD CONSTRAINT "ScoutingActivity_level" CHECK (
  "unitKind" = 'unit' AND (
       ("level" = 'TROOP' AND "unitId" IS NULL     AND "groupId" IS NULL)
    OR ("level" = 'UNIT'  AND "unitId" IS NOT NULL AND "groupId" IS NULL)
    OR ("level" = 'GROUP' AND "unitId" IS NOT NULL AND "groupId" IS NOT NULL)));
ALTER TABLE "ScoutingActivity" ADD CONSTRAINT "ScoutingActivity_period" CHECK ("endDate" IS NULL OR "endDate" >= "startDate");
ALTER TABLE "ScoutingActivity" ADD CONSTRAINT "ScoutingActivity_times" CHECK (
      ("startTime" = '' OR "startTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
  AND ("endTime" = ''   OR "endTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'));
ALTER TABLE "ScoutingActivity" ADD CONSTRAINT "ScoutingActivity_required" CHECK (
  btrim("title") <> '' AND ("cancelledAt" IS NULL OR btrim("cancelReason") <> ''));
ALTER TABLE "ScoutingActivityUnit" ADD CONSTRAINT "ScoutingActivityUnit_kind" CHECK ("unitKind" = 'unit');
ALTER TABLE "AttendanceRecord" ADD CONSTRAINT "AttendanceRecord_required" CHECK (
  "unitKind" = 'unit' AND ("groupId" IS NULL OR "unitId" IS NOT NULL) AND ("removedAt" IS NULL OR btrim("removedReason") <> ''));
ALTER TABLE "ActivityGuest" ADD CONSTRAINT "ActivityGuest_required" CHECK (
  btrim("fullName") <> '' AND ("removedAt" IS NULL OR btrim("removedReason") <> ''));

-- One row per member, activity and day, among the rows not removed.
CREATE UNIQUE INDEX "AttendanceRecord_one_per_day" ON "AttendanceRecord" ("activityId", "memberId", "day") WHERE "removedAt" IS NULL;

-- ---------- an activity: never deleted; level and place fixed; cancelling is final ----------
CREATE FUNCTION rf_activity_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF NEW."id" <> OLD."id" OR NEW."createdAt" <> OLD."createdAt" OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
     OR NEW."level" <> OLD."level" OR NEW."unitId" IS DISTINCT FROM OLD."unitId" OR NEW."groupId" IS DISTINCT FROM OLD."groupId" THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF OLD."cancelledAt" IS NOT NULL THEN
    RAISE EXCEPTION 'RF_ACTIVITY_CANCELLED' USING ERRCODE = '23514';
  END IF;
  IF NEW."cancelledAt" IS NOT NULL AND (
       EXISTS (SELECT 1 FROM "AttendanceRecord" a WHERE a."activityId" = NEW."id" AND a."removedAt" IS NULL)
    OR EXISTS (SELECT 1 FROM "ActivityGuest" g WHERE g."activityId" = NEW."id" AND g."removedAt" IS NULL)) THEN
    RAISE EXCEPTION 'RF_ACTIVITY_HAS_ATTENDANCE' USING ERRCODE = '23514';
  END IF;
  IF (NEW."startDate", NEW."endDate") IS DISTINCT FROM (OLD."startDate", OLD."endDate") AND (
       EXISTS (SELECT 1 FROM "AttendanceRecord" a WHERE a."activityId" = NEW."id" AND a."removedAt" IS NULL
                  AND (a."day" < NEW."startDate" OR a."day" > coalesce(NEW."endDate", NEW."startDate")))
    OR EXISTS (SELECT 1 FROM "ActivityGuest" g WHERE g."activityId" = NEW."id" AND g."removedAt" IS NULL
                  AND (g."day" < NEW."startDate" OR g."day" > coalesce(NEW."endDate", NEW."startDate")))) THEN
    RAISE EXCEPTION 'RF_ACTIVITY_DAYS_RECORDED' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_activity_guard BEFORE UPDATE OR DELETE ON "ScoutingActivity" FOR EACH ROW EXECUTE FUNCTION rf_activity_guard();

-- ---------- the units of a troop activity ----------
CREATE FUNCTION rf_activity_unit_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  activity_id text;
  act record;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  activity_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."activityId" ELSE NEW."activityId" END;
  SELECT "level", "cancelledAt" INTO act FROM "ScoutingActivity" WHERE "id" = activity_id FOR SHARE;
  IF act."level" IS DISTINCT FROM 'TROOP' THEN
    RAISE EXCEPTION 'RF_ACTIVITY_UNITS_TROOP_ONLY' USING ERRCODE = '23514';
  END IF;
  IF act."cancelledAt" IS NOT NULL THEN
    RAISE EXCEPTION 'RF_ACTIVITY_CANCELLED' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM "AttendanceRecord" a
                WHERE a."activityId" = OLD."activityId" AND a."unitId" = OLD."unitId" AND a."removedAt" IS NULL) THEN
      RAISE EXCEPTION 'RF_ACTIVITY_UNIT_HAS_ATTENDANCE' USING ERRCODE = '23514';
    END IF;
    RETURN OLD;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_activity_unit_guard BEFORE INSERT OR UPDATE OR DELETE ON "ScoutingActivityUnit"
  FOR EACH ROW EXECUTE FUNCTION rf_activity_unit_guard();

-- ---------- a new attendance row or guest: a day of the activity that has come ----------
CREATE FUNCTION rf_attendance_row() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  act record;
  um record;
  groups text[];
BEGIN
  -- FOR SHARE: a cancellation running at the same time waits for this row, or this row for it.
  SELECT "groupId", "startDate", "endDate", "cancelledAt" INTO act
    FROM "ScoutingActivity" WHERE "id" = NEW."activityId" FOR SHARE;
  IF act."cancelledAt" IS NOT NULL THEN
    RAISE EXCEPTION 'RF_ACTIVITY_CANCELLED' USING ERRCODE = '23514';
  END IF;
  IF NEW."day" < act."startDate" OR NEW."day" > coalesce(act."endDate", act."startDate") THEN
    RAISE EXCEPTION 'RF_ATTENDANCE_DAY' USING ERRCODE = '23514';
  END IF;
  IF NEW."day" > (now() AT TIME ZONE 'Asia/Beirut')::date THEN
    RAISE EXCEPTION 'RF_ATTENDANCE_FUTURE' USING ERRCODE = '23514';
  END IF;
  IF TG_TABLE_NAME = 'ActivityGuest' THEN
    RETURN NEW;
  END IF;
  IF (SELECT m."membershipStatus" FROM "Member" m WHERE m."id" = NEW."memberId") = 'ENDED' THEN
    RAISE EXCEPTION 'RF_ATTENDANCE_MEMBER_ENDED' USING ERRCODE = '23514';
  END IF;
  -- The member's unit and group on that day (the client's values are ignored): the
  -- unit membership valid that day (the latest started, on a transfer day), and the
  -- activity's own group if the member was in it, else their only group that day.
  SELECT m."id", m."unitId" INTO um
    FROM "UnitMembership" m
   WHERE m."memberId" = NEW."memberId" AND m."startDate" <= NEW."day" AND (m."endDate" IS NULL OR m."endDate" >= NEW."day")
   ORDER BY m."startDate" DESC, m."createdAt" DESC
   LIMIT 1;
  NEW."unitId" := um."unitId";
  NEW."unitKind" := 'unit';
  NEW."groupId" := NULL;
  IF um."id" IS NOT NULL THEN
    SELECT array_agg(g."groupId" ORDER BY g."groupId") INTO groups
      FROM "GroupMembership" g
     WHERE g."unitMembershipId" = um."id" AND g."startDate" <= NEW."day" AND (g."endDate" IS NULL OR g."endDate" >= NEW."day");
    IF act."groupId" IS NOT NULL AND act."groupId" = ANY (groups) THEN
      NEW."groupId" := act."groupId";
    ELSIF cardinality(groups) = 1 THEN
      NEW."groupId" := groups[1];
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_attendance_row BEFORE INSERT ON "AttendanceRecord" FOR EACH ROW EXECUTE FUNCTION rf_attendance_row();
CREATE TRIGGER rf_attendance_row BEFORE INSERT ON "ActivityGuest"    FOR EACH ROW EXECUTE FUNCTION rf_attendance_row();

-- ---------- rows of a sheet: never deleted, frozen once removed (as for the profile rows of 4a) ----------
CREATE TRIGGER rf_profile_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "AttendanceRecord"
  FOR EACH ROW EXECUTE FUNCTION rf_profile_row_guard();
CREATE TRIGGER rf_fixed_columns_guard BEFORE UPDATE ON "AttendanceRecord"
  FOR EACH ROW EXECUTE FUNCTION rf_fixed_columns_guard('activityId', 'day', 'unitId', 'groupId');

CREATE FUNCTION rf_activity_row_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."removedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_PROFILE_INSERTED_REMOVED (%)', TG_TABLE_NAME USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."id" <> OLD."id" OR NEW."createdAt" <> OLD."createdAt" OR NEW."createdById" IS DISTINCT FROM OLD."createdById" THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF OLD."removedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'RF_HISTORY_REOPEN_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_activity_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "ActivityGuest"
  FOR EACH ROW EXECUTE FUNCTION rf_activity_row_guard();
CREATE TRIGGER rf_fixed_columns_guard BEFORE UPDATE ON "ActivityGuest"
  FOR EACH ROW EXECUTE FUNCTION rf_fixed_columns_guard('activityId', 'day');

-- ---------- the types: a reference list (key fixed, never deleted) ----------
CREATE TRIGGER rf_reference_key_guard BEFORE UPDATE ON "ScoutingActivityType" FOR EACH ROW EXECUTE FUNCTION rf_reference_key_guard();
CREATE TRIGGER rf_shared_row_guard BEFORE UPDATE OR DELETE ON "ScoutingActivityType" FOR EACH ROW EXECUTE FUNCTION rf_shared_row_guard();

ALTER FUNCTION rf_activity_guard()      SET search_path = public, pg_temp;
ALTER FUNCTION rf_activity_unit_guard() SET search_path = public, pg_temp;
ALTER FUNCTION rf_attendance_row()      SET search_path = public, pg_temp;
ALTER FUNCTION rf_activity_row_guard()  SET search_path = public, pg_temp;

-- =====================================================================
-- The types of activity (question 1, editable afterwards)
-- =====================================================================
INSERT INTO "ScoutingActivityType" ("id", "key", "labelAr", "order", "updatedAt") VALUES
  ('acttype_weekly_meeting',    'weekly_meeting',    'اجتماع أسبوعي',    10,  CURRENT_TIMESTAMP),
  ('acttype_outing',            'outing',            'طلعة أو رحلة',     20,  CURRENT_TIMESTAMP),
  ('acttype_camp',              'camp',              'مخيّم',            30,  CURRENT_TIMESTAMP),
  ('acttype_hike',              'hike',              'مسير',             40,  CURRENT_TIMESTAMP),
  ('acttype_public_service',    'public_service',    'خدمة عامة',        50,  CURRENT_TIMESTAMP),
  ('acttype_ceremony',          'ceremony',          'احتفال أو تكريس',  60,  CURRENT_TIMESTAMP),
  ('acttype_internal_training', 'internal_training', 'تدريب داخلي',      70,  CURRENT_TIMESTAMP),
  ('acttype_competition',       'competition',       'مسابقة',           80,  CURRENT_TIMESTAMP),
  ('acttype_leaders_meeting',   'leaders_meeting',   'اجتماع قيادة',     90,  CURRENT_TIMESTAMP),
  ('acttype_other',             'other',             'أخرى',             100, CURRENT_TIMESTAMP);

-- =====================================================================
-- Who does it (questions 4 and 5, clarified 2026-12-10): the secretaries.
-- Written to the audit log like the same changes made in the application.
-- =====================================================================
INSERT INTO "Role" ("id", "key", "nameAr", "description", "isSystem", "grantsAll", "scopeTypes", "updatedAt") VALUES
  ('role_unit_secretary', 'unit_secretary', 'أمين سرّ الوحدة',
   'لوحدته ومجموعاتها: إنشاء الأنشطة وتعديلها وإلغاؤها، وتسجيل الحضور. لا يفتح ملفات الأعضاء.', true, false, '{UNIT}', CURRENT_TIMESTAMP),
  ('role_group_secretary', 'group_secretary', 'أمين سرّ المجموعة',
   'لمجموعته: إنشاء أنشطتها وتعديلها وإلغاؤها، وتسجيل الحضور. لا يفتح ملفات الأعضاء.', true, false, '{GROUP}', CURRENT_TIMESTAMP);

WITH added AS (
  INSERT INTO "RolePermission" ("roleId", "permission") VALUES
    ('role_unit_secretary', 'activities.manage'),
    ('role_unit_secretary', 'attendance.record'),
    ('role_group_secretary', 'activities.manage'),
    ('role_group_secretary', 'attendance.record'),
    ('role_troop_secretary', 'activities.manage')
  ON CONFLICT DO NOTHING
  RETURNING "roleId", "permission"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_7a_' || gen_random_uuid()::text, 'role.permissions', NULL, 'role', r."id",
       json_build_object('key', r."key", 'added', a."permission", 'by', 'migration 20261210220000_activities_attendance')::text
  FROM added a JOIN "Role" r ON r."id" = a."roleId";

WITH removed AS (
  DELETE FROM "RolePermission"
   WHERE ("roleId" = 'role_troop_leader' AND "permission" IN ('activities.manage', 'attendance.record'))
      OR ("roleId" = 'role_group_leader' AND "permission" = 'attendance.record')
  RETURNING "roleId", "permission"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_7a_' || gen_random_uuid()::text, 'role.permissions', NULL, 'role', r."id",
       json_build_object('key', r."key", 'removed', d."permission", 'by', 'migration 20261210220000_activities_attendance')::text
  FROM removed d JOIN "Role" r ON r."id" = d."roleId";

-- Their descriptions, where they still read as shipped.
UPDATE "Role" SET
  "description" = 'كلّ الصلاحيات ما عدا الصحية وعمل أمانة السرّ (السجلّ الكشفي، الأنشطة والحضور)، بما فيها الأعضاء السابقون. دورٌ في النظام، مستقلّ عن مهمة «عميد الفوج».'
 WHERE "id" = 'role_troop_leader'
   AND "description" = 'كلّ الصلاحيات ما عدا الصحية وتسجيل السجلّ الكشفي (عمل أمانة السرّ)، بما فيها الأعضاء السابقون. دورٌ في النظام، مستقلّ عن مهمة «عميد الفوج».';
UPDATE "Role" SET
  "description" = 'لأعضاء مجموعته: البيانات العامة. الأنشطة والحضور يسجّلهما أمناء السرّ.'
 WHERE "id" = 'role_group_leader'
   AND "description" = 'لأعضاء مجموعته: البيانات العامة، والحضور لاحقًا.';
UPDATE "Role" SET
  "description" = 'صلاحيات أمين السجلّ، والاطّلاع على البيانات الصحية وجهات الاتصال في الطوارئ للفوج كلّه، والأعضاء السابقون، وأنشطة الفوج.'
 WHERE "id" = 'role_troop_secretary'
   AND "description" = 'صلاحيات أمين السجلّ، والاطّلاع على البيانات الصحية وجهات الاتصال في الطوارئ للفوج كلّه، والأعضاء السابقون.';

-- ---------- no direct access through Supabase's API ----------
ALTER TABLE public."ScoutingActivityType" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ScoutingActivity"     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ScoutingActivityUnit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."AttendanceRecord"     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ActivityGuest"        ENABLE ROW LEVEL SECURITY;
