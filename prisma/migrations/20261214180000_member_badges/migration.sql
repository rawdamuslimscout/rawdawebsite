-- =====================================================================
-- Increment 8b: members' badges (docs/platform/08-badges-progression.md;
-- decisions D106 and D108 in 06-decisions.md).
-- ADDITIVE: 3 new tables (MemberBadge, MemberBadgeRequirement, MemberMedal),
-- their CHECKs, 3 partial unique indexes, 5 functions and their triggers, and
-- one permission, badges.manage, given to the troop secretary (the user,
-- 2026-12-14: only the troop secretary gives members their badges, with
-- every change; the system administrator may let the unit leaders and the
-- unit secretaries do it for their unit's members, in the application).
-- The permission is written to the audit log like the same change made in
-- the application. No existing row changes, apart from the troop
-- secretary's description where it still reads as 7a wrote it.
-- Rules that hold even if the application has a bug:
--   - nothing is deleted: a badge, a requirement passed or a medal's
--     presentation is removed with a reason, kept, and frozen;
--   - a requirement passed is always one of the badge chosen (composite
--     foreign keys), and of an active requirement when recorded;
--   - a badge is chosen from the guide of the member's unit (the unit on the
--     day chosen, else the current one: filled by the database), active,
--     and for a current member; one open choice per member and badge (in
--     progress or earned; a stopped one may be chosen again);
--   - earned only when the rule holds: enough of the badge's active
--     requirements passed, every active compulsory one among them (checked
--     at commit); a badge entered later (earned before the system) has its
--     day earned only;
--   - an earned, stopped or removed badge is frozen: its requirements can't
--     be added, changed or removed until the earning is undone;
--   - dates in order and none in the future (Beirut): chosen <= each passed
--     <= earned <= presented; stopped >= chosen; earned and stopped exclusive;
--   - a medal is presented only once earned (the group's number of badges)
--     and not before the day it was earned;
--   - a catalogue requirement's text, sub-points, compulsory flag and the
--     badge it asks for can't change once a member passed it (question 17):
--     withdraw it and add a new one.
-- Rollback (rehearsed), in one transaction, only while nothing would be
-- lost: no row in the three tables; afterwards: roll forward. DROP TABLE
-- "MemberBadgeRequirement", "MemberMedal", "MemberBadge" (their triggers,
-- constraints and indexes go with them); DROP TRIGGER
-- rf_badge_requirement_in_use ON "BadgeRequirement"; DROP FUNCTION
-- rf_member_badge_row(), rf_member_badge_requirement_row(),
-- rf_member_badge_rule(), rf_member_medal_row(), rf_badge_requirement_in_use();
-- take badges.manage away from every role (it doesn't exist before 8b: the
-- troop secretary's, as this migration's audit entry says, and any role the
-- application gave it to); put back 7a's description of the troop secretary
-- where it reads as written here (the audit entries stay: the log is
-- append-only); then delete this migration's row from _prisma_migrations.
-- =====================================================================

-- CreateTable
CREATE TABLE "MemberBadge" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "badgeId" TEXT NOT NULL,
    "unitId" TEXT,
    "unitKind" TEXT NOT NULL DEFAULT 'unit',
    "enteredLater" BOOLEAN NOT NULL DEFAULT false,
    "chosenOn" DATE,
    "earnedOn" DATE,
    "earnedById" TEXT,
    "stoppedOn" DATE,
    "stopReason" TEXT NOT NULL DEFAULT '',
    "presentedOn" DATE,
    "presentedAt" TEXT NOT NULL DEFAULT '',
    "certificateRef" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "removeReason" TEXT,

    CONSTRAINT "MemberBadge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberBadgeRequirement" (
    "id" TEXT NOT NULL,
    "memberBadgeId" TEXT NOT NULL,
    "badgeId" TEXT NOT NULL,
    "requirementId" TEXT NOT NULL,
    "passedOn" DATE NOT NULL,
    "examiner" TEXT NOT NULL DEFAULT '',
    "simplified" BOOLEAN NOT NULL DEFAULT false,
    "simplifiedNote" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "removeReason" TEXT,

    CONSTRAINT "MemberBadgeRequirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberMedal" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "presentedOn" DATE NOT NULL,
    "presentedAt" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "removeReason" TEXT,

    CONSTRAINT "MemberMedal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MemberBadge_memberId_idx" ON "MemberBadge"("memberId");

-- CreateIndex
CREATE INDEX "MemberBadge_badgeId_idx" ON "MemberBadge"("badgeId");

-- CreateIndex
CREATE INDEX "MemberBadge_unitId_idx" ON "MemberBadge"("unitId");

-- CreateIndex
CREATE UNIQUE INDEX "MemberBadge_id_badgeId_key" ON "MemberBadge"("id", "badgeId");

-- CreateIndex
CREATE INDEX "MemberBadgeRequirement_memberBadgeId_idx" ON "MemberBadgeRequirement"("memberBadgeId");

-- CreateIndex
CREATE INDEX "MemberBadgeRequirement_requirementId_idx" ON "MemberBadgeRequirement"("requirementId");

-- CreateIndex
CREATE INDEX "MemberMedal_memberId_idx" ON "MemberMedal"("memberId");

-- CreateIndex
CREATE INDEX "MemberMedal_groupId_idx" ON "MemberMedal"("groupId");

-- AddForeignKey
ALTER TABLE "MemberBadge" ADD CONSTRAINT "MemberBadge_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberBadge" ADD CONSTRAINT "MemberBadge_badgeId_fkey" FOREIGN KEY ("badgeId") REFERENCES "Badge"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberBadge" ADD CONSTRAINT "MemberBadge_unitId_unitKind_fkey" FOREIGN KEY ("unitId", "unitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MemberBadgeRequirement" ADD CONSTRAINT "MemberBadgeRequirement_memberBadgeId_badgeId_fkey" FOREIGN KEY ("memberBadgeId", "badgeId") REFERENCES "MemberBadge"("id", "badgeId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MemberBadgeRequirement" ADD CONSTRAINT "MemberBadgeRequirement_requirementId_badgeId_fkey" FOREIGN KEY ("requirementId", "badgeId") REFERENCES "BadgeRequirement"("id", "badgeId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MemberMedal" ADD CONSTRAINT "MemberMedal_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberMedal" ADD CONSTRAINT "MemberMedal_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "BadgeGroup"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =====================================================================
-- Rules
-- =====================================================================

-- ---------- what a row may hold ----------
ALTER TABLE "MemberBadge"
  ADD CONSTRAINT "MemberBadge_unit_kind" CHECK ("unitKind" = 'unit'),
  ADD CONSTRAINT "MemberBadge_chosen" CHECK ("enteredLater" OR "chosenOn" IS NOT NULL),
  ADD CONSTRAINT "MemberBadge_entered_later" CHECK (NOT "enteredLater" OR ("earnedOn" IS NOT NULL AND "stoppedOn" IS NULL)),
  ADD CONSTRAINT "MemberBadge_earned_or_stopped" CHECK ("earnedOn" IS NULL OR "stoppedOn" IS NULL),
  ADD CONSTRAINT "MemberBadge_dates" CHECK (
        ("earnedOn" IS NULL OR "chosenOn" IS NULL OR "earnedOn" >= "chosenOn")
    AND ("stoppedOn" IS NULL OR "stoppedOn" >= "chosenOn")
    AND ("presentedOn" IS NULL OR ("earnedOn" IS NOT NULL AND "presentedOn" >= "earnedOn"))),
  ADD CONSTRAINT "MemberBadge_steps" CHECK (
        ("earnedOn" IS NOT NULL OR "earnedById" IS NULL)
    AND ("stoppedOn" IS NOT NULL OR "stopReason" = '')
    AND ("presentedOn" IS NOT NULL OR "presentedAt" = '')),
  ADD CONSTRAINT "MemberBadge_text" CHECK (
        length("stopReason") <= 300 AND length("presentedAt") <= 200 AND length("certificateRef") <= 150 AND length("notes") <= 1000
    AND ("removedAt" IS NULL OR btrim(coalesce("removeReason", '')) <> ''));

ALTER TABLE "MemberBadgeRequirement"
  ADD CONSTRAINT "MemberBadgeRequirement_simplified" CHECK ("simplified" OR "simplifiedNote" = ''),
  ADD CONSTRAINT "MemberBadgeRequirement_text" CHECK (
        length("examiner") <= 150 AND length("simplifiedNote") <= 300
    AND ("removedAt" IS NULL OR btrim(coalesce("removeReason", '')) <> ''));

ALTER TABLE "MemberMedal"
  ADD CONSTRAINT "MemberMedal_text" CHECK (
        length("presentedAt") <= 200
    AND ("removedAt" IS NULL OR btrim(coalesce("removeReason", '')) <> ''));

-- One open choice per member and badge (in progress or earned); one passed row per
-- requirement of a member's badge; one presentation per member and medal.
CREATE UNIQUE INDEX "MemberBadge_open_unique" ON "MemberBadge" ("memberId", "badgeId")
  WHERE "removedAt" IS NULL AND "stoppedOn" IS NULL;
CREATE UNIQUE INDEX "MemberBadgeRequirement_open_unique" ON "MemberBadgeRequirement" ("memberBadgeId", "requirementId")
  WHERE "removedAt" IS NULL;
CREATE UNIQUE INDEX "MemberMedal_open_unique" ON "MemberMedal" ("memberId", "groupId")
  WHERE "removedAt" IS NULL;

-- ---------- a member's badge: the unit and the guide, no day in the future ----------
CREATE FUNCTION rf_member_badge_row() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Asia/Beirut')::date;
  on_day date;
  unit_id text;
  unit_guide text;
  b record;
BEGIN
  IF greatest(NEW."chosenOn", NEW."earnedOn", NEW."stoppedOn", NEW."presentedOn") > today THEN
    RAISE EXCEPTION 'RF_BADGE_FUTURE' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    RETURN NEW;
  END IF;
  IF (SELECT m."membershipStatus" FROM "Member" m WHERE m."id" = NEW."memberId") = 'ENDED' THEN
    RAISE EXCEPTION 'RF_BADGE_MEMBER_ENDED' USING ERRCODE = '23514';
  END IF;
  -- The member's unit (the client's value is ignored): the one on the day chosen (or
  -- earned, for a badge entered later), else the current one.
  on_day := coalesce(NEW."chosenOn", NEW."earnedOn");
  SELECT m."unitId" INTO unit_id
    FROM "UnitMembership" m
   WHERE m."memberId" = NEW."memberId" AND m."startDate" <= on_day AND (m."endDate" IS NULL OR m."endDate" >= on_day)
   ORDER BY m."startDate" DESC, m."createdAt" DESC
   LIMIT 1;
  IF unit_id IS NULL THEN
    SELECT m."unitId" INTO unit_id
      FROM "UnitMembership" m
     WHERE m."memberId" = NEW."memberId" AND m."endDate" IS NULL
     ORDER BY m."startDate" DESC, m."createdAt" DESC
     LIMIT 1;
  END IF;
  NEW."unitId" := unit_id;
  NEW."unitKind" := 'unit';
  IF NEW."enteredLater" THEN
    RETURN NEW;
  END IF;
  -- Earned, stopped or presented only through the steps that follow a choice.
  IF NEW."earnedOn" IS NOT NULL OR NEW."stoppedOn" IS NOT NULL THEN
    RAISE EXCEPTION 'RF_BADGE_CHOOSE_FIRST' USING ERRCODE = '23514';
  END IF;
  IF unit_id IS NULL THEN
    RAISE EXCEPTION 'RF_BADGE_NO_UNIT' USING ERRCODE = '23514';
  END IF;
  SELECT x."guideId", x."isActive" AND g."isActive" AS active INTO b
    FROM "Badge" x JOIN "BadgeGuide" g ON g."id" = x."guideId"
   WHERE x."id" = NEW."badgeId";
  IF NOT b.active THEN
    RAISE EXCEPTION 'RF_BADGE_WITHDRAWN' USING ERRCODE = '23514';
  END IF;
  -- The unit's guide: its own, else its stage's (D106).
  SELECT coalesce(up."badgeGuideId",
                  (SELECT g."id" FROM "BadgeGuide" g JOIN "StageDefinition" sd ON sd."id" = g."stageId"
                    WHERE sd."scoutStageId" = u."stageId" AND sd."isActive"))
    INTO unit_guide
    FROM "OrgNode" u LEFT JOIN "UnitProfile" up ON up."unitId" = u."id"
   WHERE u."id" = unit_id;
  IF unit_guide IS DISTINCT FROM b."guideId" THEN
    RAISE EXCEPTION 'RF_BADGE_NOT_UNIT_GUIDE' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_member_badge_row BEFORE INSERT OR UPDATE ON "MemberBadge" FOR EACH ROW EXECUTE FUNCTION rf_member_badge_row();

-- ---------- a requirement passed: only while the badge is in progress ----------
CREATE FUNCTION rf_member_badge_requirement_row() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  mb record;
BEGIN
  -- FOR SHARE: awarding, stopping or removing the badge at the same time waits for this
  -- row, or this row for it, so a badge is never earned on a requirement removed meanwhile.
  SELECT "chosenOn", "earnedOn", "stoppedOn", "removedAt", "enteredLater" INTO mb
    FROM "MemberBadge" WHERE "id" = NEW."memberBadgeId" FOR SHARE;
  IF mb."removedAt" IS NOT NULL OR mb."earnedOn" IS NOT NULL OR mb."stoppedOn" IS NOT NULL OR mb."enteredLater" THEN
    RAISE EXCEPTION 'RF_BADGE_FROZEN' USING ERRCODE = '23514';
  END IF;
  IF NEW."passedOn" > (now() AT TIME ZONE 'Asia/Beirut')::date THEN
    RAISE EXCEPTION 'RF_BADGE_FUTURE' USING ERRCODE = '23514';
  END IF;
  IF NEW."passedOn" < mb."chosenOn" THEN
    RAISE EXCEPTION 'RF_BADGE_PASSED_BEFORE_CHOSEN' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' AND NOT (SELECT q."isActive" FROM "BadgeRequirement" q WHERE q."id" = NEW."requirementId") THEN
    RAISE EXCEPTION 'RF_BADGE_REQUIREMENT_WITHDRAWN' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_member_badge_requirement_row BEFORE INSERT OR UPDATE ON "MemberBadgeRequirement"
  FOR EACH ROW EXECUTE FUNCTION rf_member_badge_requirement_row();

-- ---------- earning follows the rule; the days passed stay within the badge's (at commit) ----------
CREATE FUNCTION rf_member_badge_rule() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  mb record;
  pass_count integer;
  active_count integer;
  passed integer;
  compulsory_missing integer;
BEGIN
  SELECT * INTO mb FROM "MemberBadge" WHERE "id" = NEW."id";
  IF mb."removedAt" IS NOT NULL OR mb."enteredLater" THEN
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM "MemberBadgeRequirement" r
              WHERE r."memberBadgeId" = mb."id" AND r."removedAt" IS NULL
                AND (r."passedOn" < mb."chosenOn" OR (mb."earnedOn" IS NOT NULL AND r."passedOn" > mb."earnedOn"))) THEN
    RAISE EXCEPTION 'RF_BADGE_PASSED_DATE (%)', mb."id" USING ERRCODE = '23514';
  END IF;
  -- The rule is checked when the badge becomes earned; a correction of the day earned,
  -- or a later change of the catalogue, doesn't re-open an earned badge.
  IF mb."earnedOn" IS NULL OR OLD."earnedOn" IS NOT NULL THEN
    RETURN NULL;
  END IF;
  SELECT b."passCount" INTO pass_count FROM "Badge" b WHERE b."id" = mb."badgeId";
  SELECT count(*),
         count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "MemberBadgeRequirement" r
                                         WHERE r."memberBadgeId" = mb."id" AND r."requirementId" = q."id" AND r."removedAt" IS NULL)),
         count(*) FILTER (WHERE q."isCompulsory" AND NOT EXISTS (SELECT 1 FROM "MemberBadgeRequirement" r
                                         WHERE r."memberBadgeId" = mb."id" AND r."requirementId" = q."id" AND r."removedAt" IS NULL))
    INTO active_count, passed, compulsory_missing
    FROM "BadgeRequirement" q
   WHERE q."badgeId" = mb."badgeId" AND q."isActive";
  IF passed = 0 OR passed < coalesce(pass_count, active_count) OR compulsory_missing > 0 THEN
    RAISE EXCEPTION 'RF_BADGE_NOT_MET (%)', mb."id" USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER rf_member_badge_rule AFTER UPDATE ON "MemberBadge" DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN (OLD."earnedOn" IS DISTINCT FROM NEW."earnedOn" OR OLD."chosenOn" IS DISTINCT FROM NEW."chosenOn")
  EXECUTE FUNCTION rf_member_badge_rule();

-- ---------- a medal's presentation: earned, and not before ----------
CREATE FUNCTION rf_member_medal_row() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  needed integer;
  earned_on date;
BEGIN
  IF NEW."removedAt" IS NOT NULL OR (TG_OP = 'UPDATE' AND NEW."presentedOn" = OLD."presentedOn") THEN
    RETURN NEW;
  END IF;
  IF NEW."presentedOn" > (now() AT TIME ZONE 'Asia/Beirut')::date THEN
    RAISE EXCEPTION 'RF_BADGE_FUTURE' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' AND (SELECT m."membershipStatus" FROM "Member" m WHERE m."id" = NEW."memberId") = 'ENDED' THEN
    RAISE EXCEPTION 'RF_BADGE_MEMBER_ENDED' USING ERRCODE = '23514';
  END IF;
  SELECT g."medalBadgeCount" INTO needed FROM "BadgeGroup" g WHERE g."id" = NEW."groupId";
  IF needed IS NULL THEN
    RAISE EXCEPTION 'RF_MEDAL_NONE' USING ERRCODE = '23514';
  END IF;
  -- The day of the badge that completed the number (the needed-th earned, by day).
  SELECT mb."earnedOn" INTO earned_on
    FROM "MemberBadge" mb JOIN "Badge" b ON b."id" = mb."badgeId"
   WHERE mb."memberId" = NEW."memberId" AND b."groupId" = NEW."groupId"
     AND mb."earnedOn" IS NOT NULL AND mb."removedAt" IS NULL
   ORDER BY mb."earnedOn", mb."id"
   OFFSET needed - 1 LIMIT 1;
  IF earned_on IS NULL THEN
    RAISE EXCEPTION 'RF_MEDAL_NOT_EARNED' USING ERRCODE = '23514';
  END IF;
  IF NEW."presentedOn" < earned_on THEN
    RAISE EXCEPTION 'RF_MEDAL_BEFORE_EARNED' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_member_medal_row BEFORE INSERT OR UPDATE ON "MemberMedal" FOR EACH ROW EXECUTE FUNCTION rf_member_medal_row();

-- ---------- the catalogue: a requirement a member passed keeps its wording (question 17) ----------
CREATE FUNCTION rf_badge_requirement_in_use() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW."textAr", NEW."items", NEW."isCompulsory", NEW."requiresBadgeId")
       IS DISTINCT FROM (OLD."textAr", OLD."items", OLD."isCompulsory", OLD."requiresBadgeId")
     AND EXISTS (SELECT 1 FROM "MemberBadgeRequirement" r WHERE r."requirementId" = OLD."id" AND r."removedAt" IS NULL) THEN
    RAISE EXCEPTION 'RF_BADGE_REQUIREMENT_IN_USE' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_badge_requirement_in_use BEFORE UPDATE ON "BadgeRequirement" FOR EACH ROW EXECUTE FUNCTION rf_badge_requirement_in_use();

-- ---------- history rows: never deleted, frozen once removed; fixed columns ----------
CREATE TRIGGER rf_profile_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "MemberBadge"
  FOR EACH ROW EXECUTE FUNCTION rf_profile_row_guard();
CREATE TRIGGER rf_profile_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "MemberMedal"
  FOR EACH ROW EXECUTE FUNCTION rf_profile_row_guard();
CREATE TRIGGER rf_activity_row_guard BEFORE INSERT OR UPDATE OR DELETE ON "MemberBadgeRequirement"
  FOR EACH ROW EXECUTE FUNCTION rf_activity_row_guard();
CREATE TRIGGER rf_fixed_columns_guard BEFORE UPDATE ON "MemberBadge"
  FOR EACH ROW EXECUTE FUNCTION rf_fixed_columns_guard('memberId', 'badgeId', 'unitId', 'unitKind', 'enteredLater');
CREATE TRIGGER rf_fixed_columns_guard BEFORE UPDATE ON "MemberBadgeRequirement"
  FOR EACH ROW EXECUTE FUNCTION rf_fixed_columns_guard('memberBadgeId', 'badgeId', 'requirementId');
CREATE TRIGGER rf_fixed_columns_guard BEFORE UPDATE ON "MemberMedal"
  FOR EACH ROW EXECUTE FUNCTION rf_fixed_columns_guard('memberId', 'groupId');

ALTER FUNCTION rf_member_badge_row()             SET search_path = public, pg_temp;
ALTER FUNCTION rf_member_badge_requirement_row() SET search_path = public, pg_temp;
ALTER FUNCTION rf_member_badge_rule()            SET search_path = public, pg_temp;
ALTER FUNCTION rf_member_medal_row()             SET search_path = public, pg_temp;
ALTER FUNCTION rf_badge_requirement_in_use()     SET search_path = public, pg_temp;

-- =====================================================================
-- Who gives the badges (the user, 2026-12-14): the troop secretary.
-- Written to the audit log like the same change made in the application.
-- =====================================================================
WITH added AS (
  INSERT INTO "RolePermission" ("roleId", "permission") VALUES ('role_troop_secretary', 'badges.manage')
  ON CONFLICT DO NOTHING
  RETURNING "roleId", "permission"
)
INSERT INTO "AuditLog" ("id", "action", "adminId", "resource", "targetId", "meta")
SELECT 'audit_8b_' || gen_random_uuid()::text, 'role.permissions', NULL, 'role', r."id",
       json_build_object('key', r."key", 'added', a."permission", 'by', 'migration 20261214180000_member_badges')::text
  FROM added a JOIN "Role" r ON r."id" = a."roleId";

-- Its description, where it still reads as 7a wrote it.
UPDATE "Role" SET
  "description" = 'صلاحيات أمين السجلّ، والاطّلاع على البيانات الصحية وجهات الاتصال في الطوارئ للفوج كلّه، والأعضاء السابقون، وأنشطة الفوج، وشارات الأعضاء.'
 WHERE "id" = 'role_troop_secretary'
   AND "description" = 'صلاحيات أمين السجلّ، والاطّلاع على البيانات الصحية وجهات الاتصال في الطوارئ للفوج كلّه، والأعضاء السابقون، وأنشطة الفوج.';

-- ---------- no direct access through Supabase's API ----------
ALTER TABLE public."MemberBadge"            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."MemberBadgeRequirement" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."MemberMedal"            ENABLE ROW LEVEL SECURITY;
