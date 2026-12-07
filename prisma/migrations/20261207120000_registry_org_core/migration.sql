-- =====================================================================
-- Scouting registry, increment 1: organization core.
--
-- PURELY ADDITIVE: 11 new tables, their enums, one new unique index on
-- "OrgNode"(id, kind) (the target of the "must be a unit" foreign keys), the
-- integrity rules below, reference data (stages, principal positions), RLS.
-- No existing column, row or table is changed or removed. The only rule that
-- touches an existing table is "AuditLog is insert-only" (nothing updates or
-- deletes audit rows today).
--
-- APPLY DELIBERATELY: back up first (pnpm backup:production), then
-- `pnpm prisma migrate deploy` with DIRECT_URL. Never `migrate dev` on production.
--
-- Rollback (only while the new tables are still empty of real data): drop the
-- 11 tables, the 7 enums, the rf_* functions, the AuditLog rf_append_only
-- trigger and the "OrgNode_id_kind_key" index, then delete this migration's
-- row from _prisma_migrations. Once members are entered, roll forward instead.
-- =====================================================================

-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE');

-- CreateEnum
CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'ENDED');

-- CreateEnum
CREATE TYPE "MembershipEndReason" AS ENUM ('WITHDREW', 'TRANSFERRED_TO_ANOTHER_TROOP', 'DECEASED', 'OTHER');

-- CreateEnum
CREATE TYPE "ActivityStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'AWAY');

-- CreateEnum
CREATE TYPE "RegistryStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'CHANGES_REQUESTED', 'VERIFIED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "PositionCategory" AS ENUM ('LEADERSHIP', 'ADMINISTRATIVE');

-- CreateEnum
CREATE TYPE "PositionLevel" AS ENUM ('GROUP', 'UNIT', 'TROOP');

-- CreateTable
CREATE TABLE "StageDefinition" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "labelAr" TEXT NOT NULL,
    "memberTermMaleAr" TEXT NOT NULL,
    "memberTermFemaleAr" TEXT NOT NULL,
    "ageRange" TEXT NOT NULL DEFAULT '',
    "unitTermAr" TEXT NOT NULL,
    "unitTermFemaleAr" TEXT,
    "groupTermAr" TEXT NOT NULL,
    "unitNamingHint" TEXT NOT NULL DEFAULT '',
    "groupNamingHint" TEXT NOT NULL DEFAULT '',
    "scoutStageId" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "StageDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UnitProfile" (
    "unitId" TEXT NOT NULL,
    "unitKind" TEXT NOT NULL DEFAULT 'unit',
    "gender" "Gender",
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UnitProfile_pkey" PRIMARY KEY ("unitId")
);

-- CreateTable
CREATE TABLE "Member" (
    "id" TEXT NOT NULL,
    "memberCode" TEXT NOT NULL,
    "associationNumber" TEXT,
    "fullName" TEXT NOT NULL,
    "gender" "Gender",
    "dateOfBirth" DATE,
    "membershipStatus" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE',
    "activityStatus" "ActivityStatus",
    "registryStatus" "RegistryStatus" NOT NULL DEFAULT 'DRAFT',
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Member_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UnitMembership" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "unitKind" TEXT NOT NULL DEFAULT 'unit',
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "endReason" TEXT NOT NULL DEFAULT '',
    "formerUnitMayView" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedById" TEXT,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "UnitMembership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScoutGroup" (
    "id" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "unitKind" TEXT NOT NULL DEFAULT 'unit',
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "ScoutGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GroupMembership" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "unitMembershipId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "endReason" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedById" TEXT,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "GroupMembership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Position" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "titleAr" TEXT NOT NULL,
    "category" "PositionCategory" NOT NULL,
    "level" "PositionLevel" NOT NULL,
    "unitId" TEXT,
    "unitKind" TEXT NOT NULL DEFAULT 'unit',
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "maxHolders" INTEGER,
    "order" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Position_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PositionTitle" (
    "id" TEXT NOT NULL,
    "positionId" TEXT NOT NULL,
    "stageId" TEXT NOT NULL,
    "titleAr" TEXT NOT NULL,

    CONSTRAINT "PositionTitle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfficialAssignment" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "positionId" TEXT NOT NULL,
    "level" "PositionLevel" NOT NULL,
    "unitMembershipId" TEXT,
    "groupMembershipId" TEXT,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "endReason" TEXT NOT NULL DEFAULT '',
    "appointingAuthority" TEXT NOT NULL DEFAULT '',
    "appointmentRef" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedById" TEXT,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "OfficialAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MembershipStatusChange" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "fromStatus" "MembershipStatus" NOT NULL,
    "toStatus" "MembershipStatus" NOT NULL,
    "endReason" "MembershipEndReason",
    "effectiveOn" DATE NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "changedById" TEXT,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MembershipStatusChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActivityStatusChange" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "fromStatus" "ActivityStatus",
    "toStatus" "ActivityStatus" NOT NULL,
    "effectiveOn" DATE NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "changedById" TEXT,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActivityStatusChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StageDefinition_key_key" ON "StageDefinition"("key");

-- CreateIndex
CREATE UNIQUE INDEX "StageDefinition_scoutStageId_key" ON "StageDefinition"("scoutStageId");

-- CreateIndex
CREATE UNIQUE INDEX "UnitProfile_unitId_unitKind_key" ON "UnitProfile"("unitId", "unitKind");

-- CreateIndex
CREATE UNIQUE INDEX "Member_memberCode_key" ON "Member"("memberCode");

-- CreateIndex
CREATE INDEX "Member_fullName_idx" ON "Member"("fullName");

-- CreateIndex
CREATE INDEX "Member_membershipStatus_activityStatus_idx" ON "Member"("membershipStatus", "activityStatus");

-- CreateIndex
CREATE INDEX "UnitMembership_unitId_endDate_idx" ON "UnitMembership"("unitId", "endDate");

-- CreateIndex
CREATE INDEX "UnitMembership_memberId_endDate_idx" ON "UnitMembership"("memberId", "endDate");

-- CreateIndex
CREATE UNIQUE INDEX "UnitMembership_id_memberId_unitId_key" ON "UnitMembership"("id", "memberId", "unitId");

-- CreateIndex
CREATE INDEX "ScoutGroup_unitId_isActive_idx" ON "ScoutGroup"("unitId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "ScoutGroup_id_unitId_key" ON "ScoutGroup"("id", "unitId");

-- CreateIndex
CREATE INDEX "GroupMembership_groupId_endDate_idx" ON "GroupMembership"("groupId", "endDate");

-- CreateIndex
CREATE INDEX "GroupMembership_memberId_endDate_idx" ON "GroupMembership"("memberId", "endDate");

-- CreateIndex
CREATE INDEX "GroupMembership_unitMembershipId_idx" ON "GroupMembership"("unitMembershipId");

-- CreateIndex
CREATE UNIQUE INDEX "Position_key_key" ON "Position"("key");

-- CreateIndex
CREATE INDEX "Position_unitId_idx" ON "Position"("unitId");

-- CreateIndex
CREATE UNIQUE INDEX "Position_id_level_key" ON "Position"("id", "level");

-- CreateIndex
CREATE UNIQUE INDEX "PositionTitle_positionId_stageId_key" ON "PositionTitle"("positionId", "stageId");

-- CreateIndex
CREATE INDEX "OfficialAssignment_positionId_endDate_idx" ON "OfficialAssignment"("positionId", "endDate");

-- CreateIndex
CREATE INDEX "OfficialAssignment_memberId_endDate_idx" ON "OfficialAssignment"("memberId", "endDate");

-- CreateIndex
CREATE INDEX "OfficialAssignment_groupMembershipId_idx" ON "OfficialAssignment"("groupMembershipId");

-- CreateIndex
CREATE INDEX "OfficialAssignment_unitMembershipId_idx" ON "OfficialAssignment"("unitMembershipId");

-- CreateIndex
CREATE INDEX "MembershipStatusChange_memberId_changedAt_idx" ON "MembershipStatusChange"("memberId", "changedAt");

-- CreateIndex
CREATE INDEX "ActivityStatusChange_memberId_changedAt_idx" ON "ActivityStatusChange"("memberId", "changedAt");

-- CreateIndex
CREATE UNIQUE INDEX "OrgNode_id_kind_key" ON "OrgNode"("id", "kind");

-- AddForeignKey
ALTER TABLE "StageDefinition" ADD CONSTRAINT "StageDefinition_scoutStageId_fkey" FOREIGN KEY ("scoutStageId") REFERENCES "ScoutStage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnitProfile" ADD CONSTRAINT "UnitProfile_unitId_unitKind_fkey" FOREIGN KEY ("unitId", "unitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "UnitMembership" ADD CONSTRAINT "UnitMembership_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UnitMembership" ADD CONSTRAINT "UnitMembership_unitId_unitKind_fkey" FOREIGN KEY ("unitId", "unitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ScoutGroup" ADD CONSTRAINT "ScoutGroup_unitId_unitKind_fkey" FOREIGN KEY ("unitId", "unitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "GroupMembership" ADD CONSTRAINT "GroupMembership_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupMembership" ADD CONSTRAINT "GroupMembership_groupId_unitId_fkey" FOREIGN KEY ("groupId", "unitId") REFERENCES "ScoutGroup"("id", "unitId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "GroupMembership" ADD CONSTRAINT "GroupMembership_unitMembershipId_memberId_unitId_fkey" FOREIGN KEY ("unitMembershipId", "memberId", "unitId") REFERENCES "UnitMembership"("id", "memberId", "unitId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Position" ADD CONSTRAINT "Position_unitId_unitKind_fkey" FOREIGN KEY ("unitId", "unitKind") REFERENCES "OrgNode"("id", "kind") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "PositionTitle" ADD CONSTRAINT "PositionTitle_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "Position"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PositionTitle" ADD CONSTRAINT "PositionTitle_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "StageDefinition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfficialAssignment" ADD CONSTRAINT "OfficialAssignment_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfficialAssignment" ADD CONSTRAINT "OfficialAssignment_positionId_level_fkey" FOREIGN KEY ("positionId", "level") REFERENCES "Position"("id", "level") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "OfficialAssignment" ADD CONSTRAINT "OfficialAssignment_unitMembershipId_fkey" FOREIGN KEY ("unitMembershipId") REFERENCES "UnitMembership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OfficialAssignment" ADD CONSTRAINT "OfficialAssignment_groupMembershipId_fkey" FOREIGN KEY ("groupMembershipId") REFERENCES "GroupMembership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MembershipStatusChange" ADD CONSTRAINT "MembershipStatusChange_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityStatusChange" ADD CONSTRAINT "ActivityStatusChange_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =====================================================================
-- Integrity layer (Prisma can't express these). Errors start with a stable
-- code (RF_...) that src/modules/registry/errors.ts turns into Arabic. The
-- services validate first; these are the last line of defence against bugs,
-- races and manual SQL.
-- =====================================================================

-- ---------- "current" uniqueness (history rows are unlimited) ----------
CREATE UNIQUE INDEX "UnitMembership_one_current_per_member"
  ON "UnitMembership" ("memberId") WHERE "endDate" IS NULL;
CREATE UNIQUE INDEX "GroupMembership_one_current_per_member_group"
  ON "GroupMembership" ("memberId", "groupId") WHERE "endDate" IS NULL;
CREATE UNIQUE INDEX "OfficialAssignment_no_duplicate_current"
  ON "OfficialAssignment" ("memberId", "positionId", COALESCE("groupMembershipId", ''), COALESCE("unitMembershipId", ''))
  WHERE "endDate" IS NULL;
CREATE UNIQUE INDEX "ScoutGroup_unique_active_name" ON "ScoutGroup" ("unitId", "name") WHERE "isActive";
CREATE UNIQUE INDEX "Position_unique_active_title" ON "Position" (COALESCE("unitId", ''), "titleAr") WHERE "isActive";

-- ---------- member codes: RF-dddd-dddd, the last digit a Luhn check digit ----------
CREATE FUNCTION rf_member_code_valid(code text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN code ~ '^RF-[1-9][0-9]{3}-[0-9]{4}$' THEN (
    SELECT sum(CASE WHEN n % 2 = 0 THEN (CASE WHEN d * 2 > 9 THEN d * 2 - 9 ELSE d * 2 END) ELSE d END) % 10 = 0
    FROM unnest(string_to_array(reverse(replace(substr(code, 4), '-', '')), NULL)::int[]) WITH ORDINALITY AS t(d, n)
  ) ELSE false END
$$;

-- ---------- row-level rules ----------
ALTER TABLE "Member"
  ADD CONSTRAINT "Member_code_valid" CHECK (rf_member_code_valid("memberCode")),
  ADD CONSTRAINT "Member_name_not_blank" CHECK (btrim("fullName") <> '');
ALTER TABLE "UnitProfile" ADD CONSTRAINT "UnitProfile_unit_kind" CHECK ("unitKind" = 'unit');
ALTER TABLE "UnitMembership"
  ADD CONSTRAINT "UnitMembership_unit_kind" CHECK ("unitKind" = 'unit'),
  ADD CONSTRAINT "UnitMembership_dates" CHECK ("endDate" IS NULL OR "endDate" >= "startDate"),
  ADD CONSTRAINT "UnitMembership_former_view_needs_end" CHECK (NOT "formerUnitMayView" OR "endDate" IS NOT NULL);
ALTER TABLE "ScoutGroup"
  ADD CONSTRAINT "ScoutGroup_unit_kind" CHECK ("unitKind" = 'unit'),
  ADD CONSTRAINT "ScoutGroup_name_not_blank" CHECK (btrim("name") <> ''),
  ADD CONSTRAINT "ScoutGroup_archived_at" CHECK ("isActive" = ("archivedAt" IS NULL));
ALTER TABLE "GroupMembership"
  ADD CONSTRAINT "GroupMembership_dates" CHECK ("endDate" IS NULL OR "endDate" >= "startDate");
ALTER TABLE "Position"
  ADD CONSTRAINT "Position_unit_kind" CHECK ("unitKind" = 'unit'),
  ADD CONSTRAINT "Position_title_not_blank" CHECK (btrim("titleAr") <> ''),
  ADD CONSTRAINT "Position_max_holders" CHECK ("maxHolders" IS NULL OR "maxHolders" > 0),
  ADD CONSTRAINT "Position_unit_scope_level" CHECK ("unitId" IS NULL OR "level" IN ('GROUP', 'UNIT'));
ALTER TABLE "OfficialAssignment"
  ADD CONSTRAINT "OfficialAssignment_dates" CHECK ("endDate" IS NULL OR "endDate" >= "startDate"),
  ADD CONSTRAINT "OfficialAssignment_anchor_matches_level" CHECK (
       ("level" = 'GROUP' AND "groupMembershipId" IS NOT NULL AND "unitMembershipId" IS NULL)
    OR ("level" = 'UNIT'  AND "unitMembershipId"  IS NOT NULL AND "groupMembershipId" IS NULL)
    OR ("level" = 'TROOP' AND "unitMembershipId"  IS NULL     AND "groupMembershipId" IS NULL));
ALTER TABLE "MembershipStatusChange"
  ADD CONSTRAINT "MembershipStatusChange_end_reason" CHECK (("toStatus" = 'ENDED') = ("endReason" IS NOT NULL));

-- ---------- members: fixed code; statuses change only through their history ----------
CREATE FUNCTION rf_member_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."membershipStatus" <> 'ACTIVE' THEN
      RAISE EXCEPTION 'RF_MEMBER_MUST_START_ACTIVE' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."memberCode" <> OLD."memberCode" THEN
    RAISE EXCEPTION 'RF_MEMBER_CODE_IMMUTABLE' USING ERRCODE = '23514';
  END IF;
  IF (NEW."membershipStatus" IS DISTINCT FROM OLD."membershipStatus"
      OR NEW."activityStatus" IS DISTINCT FROM OLD."activityStatus")
     AND COALESCE(current_setting('rf.status_sync', true), '') <> 'on' THEN
    RAISE EXCEPTION 'RF_STATUS_NEEDS_HISTORY' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_member_guard BEFORE INSERT OR UPDATE ON "Member"
  FOR EACH ROW EXECUTE FUNCTION rf_member_guard();

-- Inserting a status-change row is THE way to change a status: the row must
-- start from the current value (no lost updates) and the member is updated here.
CREATE FUNCTION rf_membership_status_sync() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cur "MembershipStatus";
BEGIN
  SELECT "membershipStatus" INTO cur FROM "Member" WHERE id = NEW."memberId" FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NEW; -- the foreign key reports the missing member
  END IF;
  IF NEW."fromStatus" IS DISTINCT FROM cur THEN
    RAISE EXCEPTION 'RF_STATUS_STALE' USING ERRCODE = '23514';
  END IF;
  IF NEW."toStatus" = cur THEN
    RAISE EXCEPTION 'RF_STATUS_UNCHANGED' USING ERRCODE = '23514';
  END IF;
  IF NEW."toStatus" = 'ENDED' AND (
       EXISTS (SELECT 1 FROM "UnitMembership" WHERE "memberId" = NEW."memberId" AND "endDate" IS NULL)
    OR EXISTS (SELECT 1 FROM "OfficialAssignment" WHERE "memberId" = NEW."memberId" AND "endDate" IS NULL)) THEN
    RAISE EXCEPTION 'RF_MEMBER_HAS_CURRENT_PLACEMENT' USING ERRCODE = '23514';
  END IF;
  PERFORM set_config('rf.status_sync', 'on', true);
  UPDATE "Member" SET "membershipStatus" = NEW."toStatus", "updatedAt" = now(), "updatedById" = NEW."changedById"
    WHERE id = NEW."memberId";
  PERFORM set_config('rf.status_sync', '', true);
  RETURN NEW;
END $$;
CREATE TRIGGER rf_membership_status_sync BEFORE INSERT ON "MembershipStatusChange"
  FOR EACH ROW EXECUTE FUNCTION rf_membership_status_sync();

CREATE FUNCTION rf_activity_status_sync() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cur "ActivityStatus";
BEGIN
  SELECT "activityStatus" INTO cur FROM "Member" WHERE id = NEW."memberId" FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;
  IF NEW."fromStatus" IS DISTINCT FROM cur THEN
    RAISE EXCEPTION 'RF_STATUS_STALE' USING ERRCODE = '23514';
  END IF;
  IF NEW."toStatus" IS NOT DISTINCT FROM cur THEN
    RAISE EXCEPTION 'RF_STATUS_UNCHANGED' USING ERRCODE = '23514';
  END IF;
  PERFORM set_config('rf.status_sync', 'on', true);
  UPDATE "Member" SET "activityStatus" = NEW."toStatus", "updatedAt" = now(), "updatedById" = NEW."changedById"
    WHERE id = NEW."memberId";
  PERFORM set_config('rf.status_sync', '', true);
  RETURN NEW;
END $$;
CREATE TRIGGER rf_activity_status_sync BEFORE INSERT ON "ActivityStatusChange"
  FOR EACH ROW EXECUTE FUNCTION rf_activity_status_sync();

-- ---------- unit membership periods: no overlap; a current one needs a member who hasn't left ----------
-- A period is [startDate, endDate): on its end date the member is already out,
-- so a transfer on day D ends the old period on D and starts the new one on D.
CREATE FUNCTION rf_unit_membership_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE status "MembershipStatus";
BEGIN
  -- FOR UPDATE serialises with a concurrent placement or "end the membership" of this member.
  SELECT "membershipStatus" INTO status FROM "Member" WHERE id = NEW."memberId" FOR UPDATE;
  IF NEW."endDate" IS NULL AND status = 'ENDED' THEN
    RAISE EXCEPTION 'RF_UM_MEMBERSHIP_ENDED' USING ERRCODE = '23514';
  END IF;
  IF NEW."endDate" IS NULL AND EXISTS (SELECT 1 FROM "UnitMembership"
               WHERE "memberId" = NEW."memberId" AND id <> NEW.id AND "endDate" IS NULL) THEN
    RAISE EXCEPTION 'RF_UM_ALREADY_CURRENT' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM "UnitMembership"
               WHERE "memberId" = NEW."memberId" AND id <> NEW.id
                 AND "startDate" < COALESCE(NEW."endDate", 'infinity'::date)
                 AND NEW."startDate" < COALESCE("endDate", 'infinity'::date)) THEN
    RAISE EXCEPTION 'RF_UM_OVERLAP' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_unit_membership_guard BEFORE INSERT ON "UnitMembership"
  FOR EACH ROW EXECUTE FUNCTION rf_unit_membership_guard();

-- ---------- a group membership lives inside its unit membership ----------
CREATE FUNCTION rf_group_membership_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE um RECORD; group_active boolean;
BEGIN
  -- FOR UPDATE serialises with a concurrent "end unit membership".
  SELECT "startDate", "endDate" INTO um FROM "UnitMembership" WHERE id = NEW."unitMembershipId" FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NEW; -- the foreign key reports it
  END IF;
  IF NEW."startDate" < um."startDate" THEN
    RAISE EXCEPTION 'RF_GM_STARTS_BEFORE_UNIT_MEMBERSHIP' USING ERRCODE = '23514';
  END IF;
  IF um."endDate" IS NOT NULL AND NEW."endDate" IS NULL THEN
    RAISE EXCEPTION 'RF_GM_UNIT_MEMBERSHIP_NOT_CURRENT' USING ERRCODE = '23514';
  END IF;
  IF um."endDate" IS NOT NULL AND NEW."endDate" > um."endDate" THEN
    RAISE EXCEPTION 'RF_GM_ENDS_AFTER_UNIT_MEMBERSHIP' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."endDate" IS NULL THEN
      SELECT "isActive" INTO group_active FROM "ScoutGroup" WHERE id = NEW."groupId" FOR SHARE;
      IF group_active IS FALSE THEN
        RAISE EXCEPTION 'RF_GM_GROUP_ARCHIVED' USING ERRCODE = '23514';
      END IF;
    END IF;
    -- Same member, same group: one current period, and periods don't overlap
    -- (serialised by the unit membership lock above).
    IF NEW."endDate" IS NULL AND EXISTS (SELECT 1 FROM "GroupMembership"
                 WHERE "memberId" = NEW."memberId" AND "groupId" = NEW."groupId" AND id <> NEW.id AND "endDate" IS NULL) THEN
      RAISE EXCEPTION 'RF_GM_ALREADY_CURRENT' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM "GroupMembership"
                 WHERE "memberId" = NEW."memberId" AND "groupId" = NEW."groupId" AND id <> NEW.id
                   AND "startDate" < COALESCE(NEW."endDate", 'infinity'::date)
                   AND NEW."startDate" < COALESCE("endDate", 'infinity'::date)) THEN
      RAISE EXCEPTION 'RF_GM_OVERLAP' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_group_membership_guard BEFORE INSERT OR UPDATE ON "GroupMembership"
  FOR EACH ROW EXECUTE FUNCTION rf_group_membership_guard();

-- ---------- an appointment needs a current anchor of the same member, in the right unit ----------
CREATE FUNCTION rf_assignment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pos RECORD; anchor RECORD; scope_key text; holders int; status "MembershipStatus";
BEGIN
  SELECT "unitId", "isActive", "maxHolders" INTO pos FROM "Position" WHERE id = NEW."positionId";
  IF NOT FOUND THEN
    RETURN NEW; -- the foreign key reports it
  END IF;
  IF NEW."groupMembershipId" IS NOT NULL OR NEW."unitMembershipId" IS NOT NULL THEN
    IF NEW."groupMembershipId" IS NOT NULL THEN
      SELECT "memberId", "unitId", "groupId" AS "scopeId", "startDate", "endDate" INTO anchor
        FROM "GroupMembership" WHERE id = NEW."groupMembershipId" FOR UPDATE;
    ELSE
      SELECT "memberId", "unitId", "unitId" AS "scopeId", "startDate", "endDate" INTO anchor
        FROM "UnitMembership" WHERE id = NEW."unitMembershipId" FOR UPDATE;
    END IF;
    IF NOT FOUND THEN
      RETURN NEW;
    END IF;
    IF anchor."memberId" <> NEW."memberId" THEN
      RAISE EXCEPTION 'RF_OA_ANCHOR_OF_ANOTHER_MEMBER' USING ERRCODE = '23514';
    END IF;
    IF NEW."startDate" < anchor."startDate" THEN
      RAISE EXCEPTION 'RF_OA_STARTS_BEFORE_MEMBERSHIP' USING ERRCODE = '23514';
    END IF;
    IF anchor."endDate" IS NOT NULL AND NEW."endDate" IS NULL THEN
      RAISE EXCEPTION 'RF_OA_ANCHOR_NOT_CURRENT' USING ERRCODE = '23514';
    END IF;
    IF anchor."endDate" IS NOT NULL AND NEW."endDate" > anchor."endDate" THEN
      RAISE EXCEPTION 'RF_OA_ENDS_AFTER_MEMBERSHIP' USING ERRCODE = '23514';
    END IF;
    IF pos."unitId" IS NOT NULL AND pos."unitId" <> anchor."unitId" THEN
      RAISE EXCEPTION 'RF_OA_POSITION_OF_ANOTHER_UNIT' USING ERRCODE = '23514';
    END IF;
    scope_key := anchor."scopeId";
  ELSE
    scope_key := 'troop';
  END IF;

  IF TG_OP = 'INSERT' AND NEW."endDate" IS NULL THEN
    IF pos."isActive" IS FALSE THEN
      RAISE EXCEPTION 'RF_OA_POSITION_ARCHIVED' USING ERRCODE = '23514';
    END IF;
    SELECT "membershipStatus" INTO status FROM "Member" WHERE id = NEW."memberId" FOR UPDATE;
    IF status = 'ENDED' THEN
      RAISE EXCEPTION 'RF_OA_MEMBERSHIP_ENDED' USING ERRCODE = '23514';
    END IF;
    IF pos."maxHolders" IS NOT NULL THEN
      -- One holder count at a time per (position, group / unit / troop): two
      -- concurrent appointments can't both see "one seat left".
      PERFORM pg_advisory_xact_lock(hashtextextended('rf_oa:' || NEW."positionId" || ':' || scope_key, 0));
      SELECT count(*) INTO holders
        FROM "OfficialAssignment" oa
        LEFT JOIN "GroupMembership" gm ON gm.id = oa."groupMembershipId"
        LEFT JOIN "UnitMembership" um ON um.id = oa."unitMembershipId"
        WHERE oa."positionId" = NEW."positionId" AND oa."endDate" IS NULL
          AND COALESCE(gm."groupId", um."unitId", 'troop') = scope_key;
      IF holders >= pos."maxHolders" THEN
        RAISE EXCEPTION 'RF_OA_MAX_HOLDERS' USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_assignment_guard BEFORE INSERT OR UPDATE ON "OfficialAssignment"
  FOR EACH ROW EXECUTE FUNCTION rf_assignment_guard();

-- ---------- ending a membership: its dependants end first, and not later ----------
CREATE FUNCTION rf_membership_end_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."endDate" IS NULL AND NEW."endDate" IS NOT NULL THEN
    IF TG_TABLE_NAME = 'UnitMembership' AND (
         EXISTS (SELECT 1 FROM "GroupMembership" WHERE "unitMembershipId" = NEW.id
                   AND ("endDate" IS NULL OR "endDate" > NEW."endDate"))
      OR EXISTS (SELECT 1 FROM "OfficialAssignment" WHERE "unitMembershipId" = NEW.id
                   AND ("endDate" IS NULL OR "endDate" > NEW."endDate"))) THEN
      RAISE EXCEPTION 'RF_UM_HAS_CURRENT_DEPENDANTS' USING ERRCODE = '23514';
    END IF;
    IF TG_TABLE_NAME = 'GroupMembership' AND EXISTS (
         SELECT 1 FROM "OfficialAssignment" WHERE "groupMembershipId" = NEW.id
           AND ("endDate" IS NULL OR "endDate" > NEW."endDate")) THEN
      RAISE EXCEPTION 'RF_GM_HAS_CURRENT_ASSIGNMENTS' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_unit_membership_end_guard BEFORE UPDATE OF "endDate" ON "UnitMembership"
  FOR EACH ROW EXECUTE FUNCTION rf_membership_end_guard();
CREATE TRIGGER rf_group_membership_end_guard BEFORE UPDATE OF "endDate" ON "GroupMembership"
  FOR EACH ROW EXECUTE FUNCTION rf_membership_end_guard();

-- ---------- history is append-only ----------
-- Ended periods can't be reopened or re-dated, identities can't be re-pointed,
-- rows can't be deleted. A mistake is corrected with a new record (the audit log says why).
CREATE FUNCTION rf_history_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF OLD."endDate" IS NOT NULL AND NEW."endDate" IS DISTINCT FROM OLD."endDate" THEN
    RAISE EXCEPTION 'RF_HISTORY_REOPEN_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF NEW."memberId" <> OLD."memberId" OR NEW."startDate" <> OLD."startDate"
     OR to_jsonb(NEW) ->> 'unitId'            IS DISTINCT FROM to_jsonb(OLD) ->> 'unitId'
     OR to_jsonb(NEW) ->> 'groupId'           IS DISTINCT FROM to_jsonb(OLD) ->> 'groupId'
     OR to_jsonb(NEW) ->> 'positionId'        IS DISTINCT FROM to_jsonb(OLD) ->> 'positionId'
     OR to_jsonb(NEW) ->> 'unitMembershipId'  IS DISTINCT FROM to_jsonb(OLD) ->> 'unitMembershipId'
     OR to_jsonb(NEW) ->> 'groupMembershipId' IS DISTINCT FROM to_jsonb(OLD) ->> 'groupMembershipId' THEN
    RAISE EXCEPTION 'RF_HISTORY_IDENTITY_IMMUTABLE (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_history_guard BEFORE UPDATE OR DELETE ON "UnitMembership"
  FOR EACH ROW EXECUTE FUNCTION rf_history_guard();
CREATE TRIGGER rf_history_guard BEFORE UPDATE OR DELETE ON "GroupMembership"
  FOR EACH ROW EXECUTE FUNCTION rf_history_guard();
CREATE TRIGGER rf_history_guard BEFORE UPDATE OR DELETE ON "OfficialAssignment"
  FOR EACH ROW EXECUTE FUNCTION rf_history_guard();

-- Status histories and the audit log: insert-only.
CREATE FUNCTION rf_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'RF_APPEND_ONLY (%)', TG_TABLE_NAME USING ERRCODE = '23514';
END $$;
CREATE TRIGGER rf_append_only BEFORE UPDATE OR DELETE ON "MembershipStatusChange"
  FOR EACH ROW EXECUTE FUNCTION rf_append_only();
CREATE TRIGGER rf_append_only BEFORE UPDATE OR DELETE ON "ActivityStatusChange"
  FOR EACH ROW EXECUTE FUNCTION rf_append_only();
CREATE TRIGGER rf_append_only BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION rf_append_only();

-- ---------- groups: stay in their unit; archived only once empty ----------
CREATE FUNCTION rf_scout_group_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."unitId" <> OLD."unitId" THEN
    RAISE EXCEPTION 'RF_GROUP_UNIT_IMMUTABLE' USING ERRCODE = '23514';
  END IF;
  IF OLD."isActive" AND NOT NEW."isActive" AND EXISTS (
       SELECT 1 FROM "GroupMembership" WHERE "groupId" = NEW.id AND "endDate" IS NULL) THEN
    RAISE EXCEPTION 'RF_GROUP_HAS_CURRENT_MEMBERS' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_scout_group_guard BEFORE UPDATE ON "ScoutGroup"
  FOR EACH ROW EXECUTE FUNCTION rf_scout_group_guard();

-- ---------- positions: the scope never moves; system positions stay ----------
CREATE FUNCTION rf_position_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."isSystem" THEN
      RAISE EXCEPTION 'RF_POSITION_SYSTEM_PROTECTED' USING ERRCODE = '23514';
    END IF;
    RETURN OLD; -- a position with appointments is kept by the foreign key
  END IF;
  IF NEW."unitId" IS DISTINCT FROM OLD."unitId" OR NEW."isSystem" <> OLD."isSystem" THEN
    RAISE EXCEPTION 'RF_POSITION_SCOPE_IMMUTABLE' USING ERRCODE = '23514';
  END IF;
  IF OLD."isSystem" AND (NEW."key" <> OLD."key" OR NEW."level" <> OLD."level") THEN
    RAISE EXCEPTION 'RF_POSITION_SYSTEM_PROTECTED' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_position_guard BEFORE UPDATE OR DELETE ON "Position"
  FOR EACH ROW EXECUTE FUNCTION rf_position_guard();

-- =====================================================================
-- Reference data (decided 2026-12-07, docs/platform/06-decisions.md).
-- Everything is editable later except the system positions' key and level.
-- =====================================================================

INSERT INTO "StageDefinition" ("id", "key", "labelAr", "memberTermMaleAr", "memberTermFemaleAr", "ageRange",
                               "unitTermAr", "unitTermFemaleAr", "groupTermAr", "unitNamingHint", "groupNamingHint",
                               "scoutStageId", "order")
VALUES
  ('stg_cubs',   'cubs',   'الأشبال والزهرات', 'أشبال', 'زهرات',  '7–10',  'قطيع',  'باقة', 'سداسية', 'باسم حيوان',          'بأسماء الألوان',
   (SELECT "id" FROM "ScoutStage" WHERE "slug" = 'ashbal-zahrat'), 1),
  ('stg_scouts', 'scouts', 'الكشافة والمرشدات', 'كشافة', 'مرشدات', '11–16', 'فرقة',  NULL,   'طليعة',  'باسم صحابي أو صحابية', 'بأسماء الحيوانات',
   (SELECT "id" FROM "ScoutStage" WHERE "slug" = 'kashafa-morshedat'), 2),
  ('stg_rovers', 'rovers', 'الجوالة والدليلات', 'جوالة', 'دليلات', '17+',   'عشيرة', NULL,   'رهط',    'باسم غزوة',            'بأسماء الصحابة',
   (SELECT "id" FROM "ScoutStage" WHERE "slug" = 'jawwala-dalilat'), 3);

INSERT INTO "Position" ("id", "key", "titleAr", "category", "level", "isSystem", "maxHolders", "order", "updatedAt")
VALUES
  ('pos_group_leader',          'group_leader',          'عريف',                 'LEADERSHIP',     'GROUP', true, 1,    10,  CURRENT_TIMESTAMP),
  ('pos_senior_patrol_leader',  'senior_patrol_leader',  'عريف أول',             'LEADERSHIP',     'UNIT',  true, NULL, 20,  CURRENT_TIMESTAMP),
  ('pos_assistant_moaawen',     'assistant_moaawen',     'معاون قائد',           'LEADERSHIP',     'UNIT',  true, NULL, 30,  CURRENT_TIMESTAMP),
  ('pos_assistant_mosaed',      'assistant_mosaed',      'مساعد قائد',           'LEADERSHIP',     'UNIT',  true, NULL, 40,  CURRENT_TIMESTAMP),
  ('pos_unit_leader',           'unit_leader',           'قائد الوحدة',          'LEADERSHIP',     'UNIT',  true, 1,    50,  CURRENT_TIMESTAMP),
  ('pos_unit_quartermaster',    'unit_quartermaster',    'أمين تجهيزات الوحدة',  'ADMINISTRATIVE', 'UNIT',  true, NULL, 60,  CURRENT_TIMESTAMP),
  ('pos_troop_training_leader', 'troop_training_leader', 'قائد تدريب الفوج',     'LEADERSHIP',     'TROOP', true, 1,    100, CURRENT_TIMESTAMP),
  ('pos_deputy_troop_leader',   'deputy_troop_leader',   'نائب عميد الفوج',      'LEADERSHIP',     'TROOP', true, NULL, 110, CURRENT_TIMESTAMP),
  ('pos_troop_leader',          'troop_leader',          'عميد الفوج',           'LEADERSHIP',     'TROOP', true, 1,    120, CURRENT_TIMESTAMP),
  ('pos_troop_secretary',       'troop_secretary',       'أمين سر الفوج',        'ADMINISTRATIVE', 'TROOP', true, NULL, 130, CURRENT_TIMESTAMP),
  ('pos_troop_treasurer',       'troop_treasurer',       'أمين صندوق الفوج',     'ADMINISTRATIVE', 'TROOP', true, NULL, 140, CURRENT_TIMESTAMP);

INSERT INTO "PositionTitle" ("id", "positionId", "stageId", "titleAr")
VALUES
  ('pt_group_leader_cubs',           'pos_group_leader',         'stg_cubs',   'سادوس'),
  ('pt_group_leader_scouts',         'pos_group_leader',         'stg_scouts', 'عريف'),
  ('pt_group_leader_rovers',         'pos_group_leader',         'stg_rovers', 'رائد رهط'),
  ('pt_senior_patrol_leader_cubs',   'pos_senior_patrol_leader', 'stg_cubs',   'كا'),
  ('pt_senior_patrol_leader_scouts', 'pos_senior_patrol_leader', 'stg_scouts', 'عريف أول'),
  ('pt_senior_patrol_leader_rovers', 'pos_senior_patrol_leader', 'stg_rovers', 'رائد أكبر'),
  ('pt_assistant_moaawen_cubs',      'pos_assistant_moaawen',    'stg_cubs',   'بالو'),
  ('pt_assistant_mosaed_cubs',       'pos_assistant_mosaed',     'stg_cubs',   'باغيرا'),
  ('pt_unit_leader_cubs',            'pos_unit_leader',          'stg_cubs',   'أكيلا'),
  ('pt_unit_leader_scouts',          'pos_unit_leader',          'stg_scouts', 'قائد'),
  ('pt_unit_leader_rovers',          'pos_unit_leader',          'stg_rovers', 'شيخ عشيرة');

-- =====================================================================
-- Row Level Security, like every other table (20261012100000_enable_rls):
-- the app connects as the owner and is unaffected; Supabase's anon and
-- authenticated API roles get nothing.
-- =====================================================================
ALTER TABLE public."StageDefinition" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."UnitProfile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Member" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."UnitMembership" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ScoutGroup" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."GroupMembership" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."Position" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."PositionTitle" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."OfficialAssignment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."MembershipStatusChange" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ActivityStatusChange" ENABLE ROW LEVEL SECURITY;
