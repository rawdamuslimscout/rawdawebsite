-- =====================================================================
-- PROPOSED — NOT APPLIED. Raw-SQL integrity layer that accompanies
-- proposed-schema.prisma (Prisma can't express these). It ships inside the
-- same migrations as the tables it protects. Prisma's diff leaves partial
-- indexes, CHECK constraints and triggers alone (verified with Prisma 5.22).
--
-- Error messages start with a stable code (RF_...) that the services map to
-- Arabic messages; services validate first, so these are the last line of
-- defence against bugs, races and manual SQL.
-- =====================================================================

-- ---------- "current" uniqueness (history rows are unlimited) ----------
CREATE UNIQUE INDEX "UnitMembership_one_current_per_member"
  ON "UnitMembership" ("memberId") WHERE "endDate" IS NULL;
CREATE UNIQUE INDEX "GroupMembership_one_current_per_member_group"
  ON "GroupMembership" ("memberId", "groupId") WHERE "endDate" IS NULL;
CREATE UNIQUE INDEX "OfficialAssignment_no_duplicate_current"
  ON "OfficialAssignment" ("memberId", "positionId", COALESCE("groupMembershipId", ''), COALESCE("unitMembershipId", ''))
  WHERE "endDate" IS NULL;
CREATE UNIQUE INDEX "MemberAddress_one_current" ON "MemberAddress" ("memberId") WHERE "isCurrent";
CREATE UNIQUE INDEX "MemberStageRecord_one_current" ON "MemberStageRecord" ("memberId") WHERE "isCurrent";
CREATE UNIQUE INDEX "ScoutGroup_unique_active_name" ON "ScoutGroup" ("unitId", "name") WHERE "isActive";
CREATE UNIQUE INDEX "ProfileSchemaVersion_one_draft_one_published"
  ON "ProfileSchemaVersion" ("status") WHERE "status" IN ('DRAFT', 'PUBLISHED');
CREATE UNIQUE INDEX "RoleAssignment_no_duplicate_active"
  ON "RoleAssignment" ("userId", "roleId", "scopeType", COALESCE("unitId", ''), COALESCE("groupId", ''))
  WHERE "revokedAt" IS NULL;

-- ---------- row-level rules ----------
ALTER TABLE "UnitMembership"
  ADD CONSTRAINT "UnitMembership_unit_kind" CHECK ("unitKind" = 'unit'),
  ADD CONSTRAINT "UnitMembership_dates" CHECK ("endDate" IS NULL OR "endDate" >= "startDate");
ALTER TABLE "ScoutGroup" ADD CONSTRAINT "ScoutGroup_unit_kind" CHECK ("unitKind" = 'unit');
ALTER TABLE "GroupMembership"
  ADD CONSTRAINT "GroupMembership_dates" CHECK ("endDate" IS NULL OR "endDate" >= "startDate");
ALTER TABLE "OfficialAssignment"
  ADD CONSTRAINT "OfficialAssignment_dates" CHECK ("endDate" IS NULL OR "endDate" >= "startDate"),
  ADD CONSTRAINT "OfficialAssignment_anchor_matches_level" CHECK (
       ("level" = 'GROUP' AND "groupMembershipId" IS NOT NULL AND "unitMembershipId" IS NULL)
    OR ("level" = 'UNIT'  AND "unitMembershipId"  IS NOT NULL AND "groupMembershipId" IS NULL)
    OR ("level" = 'TROOP' AND "unitMembershipId"  IS NULL     AND "groupMembershipId" IS NULL));
ALTER TABLE "RoleAssignment"
  ADD CONSTRAINT "RoleAssignment_unit_kind" CHECK ("unitKind" = 'unit'),
  ADD CONSTRAINT "RoleAssignment_scope_shape" CHECK (
       ("scopeType" = 'ORGANIZATION' AND "unitId" IS NULL AND "groupId" IS NULL)
    OR ("scopeType" = 'UNIT'  AND "unitId" IS NOT NULL AND "groupId" IS NULL)
    OR ("scopeType" = 'GROUP' AND "groupId" IS NOT NULL AND "unitId" IS NULL));
ALTER TABLE "MemberHobby" ADD CONSTRAINT "MemberHobby_value" CHECK ("hobbyId" IS NOT NULL OR "customName" IS NOT NULL);
ALTER TABLE "CustomFieldValue" ADD CONSTRAINT "CustomFieldValue_single_value"
  CHECK (num_nonnulls("valueText", "valueNumber", "valueDate", "valueDateTime", "valueAnswer", "documentId") <= 1);
ALTER TABLE "Position" ADD CONSTRAINT "Position_max_holders" CHECK ("maxHolders" IS NULL OR "maxHolders" > 0);

-- ---------- a group membership needs its unit membership to be current ----------
CREATE FUNCTION rf_group_membership_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE um RECORD;
BEGIN
  IF NEW."endDate" IS NULL THEN
    -- FOR UPDATE serialises with a concurrent "end unit membership".
    SELECT "startDate", "endDate" INTO um FROM "UnitMembership" WHERE id = NEW."unitMembershipId" FOR UPDATE;
    IF um."endDate" IS NOT NULL THEN
      RAISE EXCEPTION 'RF_GM_UNIT_MEMBERSHIP_NOT_CURRENT' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW."startDate" < (SELECT "startDate" FROM "UnitMembership" WHERE id = NEW."unitMembershipId") THEN
    RAISE EXCEPTION 'RF_GM_STARTS_BEFORE_UNIT_MEMBERSHIP' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_group_membership_guard BEFORE INSERT OR UPDATE ON "GroupMembership"
  FOR EACH ROW EXECUTE FUNCTION rf_group_membership_guard();

-- ---------- an assignment needs a current anchor of the same member ----------
CREATE FUNCTION rf_assignment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE anchor RECORD;
BEGIN
  IF NEW."groupMembershipId" IS NOT NULL THEN
    SELECT "memberId", "startDate", "endDate" INTO anchor FROM "GroupMembership" WHERE id = NEW."groupMembershipId" FOR UPDATE;
  ELSIF NEW."unitMembershipId" IS NOT NULL THEN
    SELECT "memberId", "startDate", "endDate" INTO anchor FROM "UnitMembership" WHERE id = NEW."unitMembershipId" FOR UPDATE;
  ELSE
    RETURN NEW; -- troop-level position
  END IF;
  IF anchor."memberId" <> NEW."memberId" THEN
    RAISE EXCEPTION 'RF_OA_ANCHOR_OF_ANOTHER_MEMBER' USING ERRCODE = '23514';
  END IF;
  IF NEW."endDate" IS NULL AND anchor."endDate" IS NOT NULL THEN
    RAISE EXCEPTION 'RF_OA_ANCHOR_NOT_CURRENT' USING ERRCODE = '23514';
  END IF;
  IF NEW."startDate" < anchor."startDate" THEN
    RAISE EXCEPTION 'RF_OA_STARTS_BEFORE_MEMBERSHIP' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rf_assignment_guard BEFORE INSERT OR UPDATE ON "OfficialAssignment"
  FOR EACH ROW EXECUTE FUNCTION rf_assignment_guard();

-- ---------- ending a membership: its dependants must end first ----------
CREATE FUNCTION rf_membership_end_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."endDate" IS NULL AND NEW."endDate" IS NOT NULL THEN
    IF TG_TABLE_NAME = 'UnitMembership' AND (
         EXISTS (SELECT 1 FROM "GroupMembership" WHERE "unitMembershipId" = NEW.id AND "endDate" IS NULL)
      OR EXISTS (SELECT 1 FROM "OfficialAssignment" WHERE "unitMembershipId" = NEW.id AND "endDate" IS NULL)) THEN
      RAISE EXCEPTION 'RF_UM_HAS_CURRENT_DEPENDANTS' USING ERRCODE = '23514';
    END IF;
    IF TG_TABLE_NAME = 'GroupMembership'
       AND EXISTS (SELECT 1 FROM "OfficialAssignment" WHERE "groupMembershipId" = NEW.id AND "endDate" IS NULL) THEN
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
-- Ended periods can't be reopened, identities can't be re-pointed, rows can't be
-- deleted. A mistake is corrected with a new record (and the audit log says why).
CREATE FUNCTION rf_history_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'RF_HISTORY_DELETE_FORBIDDEN (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  IF OLD."endDate" IS NOT NULL AND (NEW."endDate" IS NULL OR NEW."endDate" <> OLD."endDate") THEN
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
CREATE TRIGGER rf_append_only BEFORE UPDATE OR DELETE ON "ActivityStatusChange"
  FOR EACH ROW EXECUTE FUNCTION rf_append_only();
CREATE TRIGGER rf_append_only BEFORE UPDATE OR DELETE ON "MembershipStatusChange"
  FOR EACH ROW EXECUTE FUNCTION rf_append_only();
CREATE TRIGGER rf_append_only BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION rf_append_only();

-- ---------- a record's supporting document must belong to the same member ----------
CREATE FUNCTION rf_document_owner_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."documentId" IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM "MemberDocument" WHERE id = NEW."documentId" AND "memberId" = NEW."memberId") THEN
    RAISE EXCEPTION 'RF_DOCUMENT_OF_ANOTHER_MEMBER (%)', TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['OfficialAssignment','RankRecord','DegreeRecord','CourseParticipation',
    'StudyParticipation','WoodBadgeQualification','LeadershipMembership','ExternalPosition','ScoutingTask','CustomFieldValue']
  LOOP
    EXECUTE format('CREATE TRIGGER rf_document_owner_guard BEFORE INSERT OR UPDATE OF "documentId" ON %I
                    FOR EACH ROW EXECUTE FUNCTION rf_document_owner_guard()', t);
  END LOOP;
END $$;
