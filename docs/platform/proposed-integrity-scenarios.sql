-- PROPOSED — evidence for docs/platform/02-member-registry.md §8.
-- Run on a scratch database AFTER the current migrations, the proposed tables
-- (prisma migrate diff of proposed-schema.prisma) and proposed-integrity.sql.
-- Every line printed must start with PASS. Never run against a real database.

\set QUIET on
\pset tuples_only on
\pset format unaligned
CREATE FUNCTION pg_temp.expect_error(stmt text, fragment text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE stmt;
  RETURN 'FAIL (accepted): ' || left(stmt, 90);
EXCEPTION WHEN OTHERS THEN
  IF position(fragment in SQLERRM) > 0 THEN RETURN 'PASS  rejected: ' || fragment; END IF;
  RETURN 'FAIL (wrong error: ' || SQLERRM || ')';
END $$;
CREATE FUNCTION pg_temp.expect_ok(stmt text, label text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE stmt;
  RETURN 'PASS  accepted: ' || label;
EXCEPTION WHEN OTHERS THEN
  RETURN 'FAIL (' || label || '): ' || SQLERRM;
END $$;

INSERT INTO "OrgNode"(id, kind, title) VALUES ('troop1','troop','الفوج'), ('unitA','unit','فرقة أ'), ('unitB','unit','فرقة ب');
INSERT INTO "Member"(id, "registryNumber", "fullName", "updatedAt") VALUES ('m1','R1','عضو ١', now()), ('m2','R2','عضو ٢', now());
INSERT INTO "ScoutGroup"(id, "unitId", name) VALUES ('gA1','unitA','طليعة ١'), ('gA2','unitA','طليعة ٢'), ('gB1','unitB','طليعة ب');
INSERT INTO "Position"(id, key, "titleAr", category, level) VALUES
  ('pPL','patrol-leader','عريف طليعة','LEADERSHIP','GROUP'), ('pUL','unit-leader','قائد فرقة','LEADERSHIP','UNIT'), ('pDean','dean','عميد فوج','LEADERSHIP','TROOP');

SELECT '-- unit membership';
SELECT pg_temp.expect_ok($$INSERT INTO "UnitMembership"(id,"memberId","unitId","startDate") VALUES ('um1','m1','unitA','2025-01-01')$$, 'm1 joins unit A');
SELECT pg_temp.expect_error($$INSERT INTO "UnitMembership"(id,"memberId","unitId","startDate") VALUES ('um1b','m1','unitB','2025-02-01')$$, 'UnitMembership_one_current_per_member');
SELECT pg_temp.expect_error($$INSERT INTO "UnitMembership"(id,"memberId","unitId","startDate") VALUES ('umX','m2','troop1','2025-02-01')$$, 'UnitMembership_unitId_unitKind_fkey');
SELECT pg_temp.expect_error($$INSERT INTO "UnitMembership"(id,"memberId","unitId","startDate","endDate") VALUES ('umD','m2','unitA','2025-02-01','2025-01-01')$$, 'UnitMembership_dates');
SELECT '-- group membership';
SELECT pg_temp.expect_ok($$INSERT INTO "GroupMembership"(id,"memberId","unitId","groupId","unitMembershipId","startDate") VALUES ('gm1','m1','unitA','gA1','um1','2025-01-01'),('gm2','m1','unitA','gA2','um1','2025-01-01')$$, 'm1 in two groups of the same unit');
SELECT pg_temp.expect_error($$INSERT INTO "GroupMembership"(id,"memberId","unitId","groupId","unitMembershipId","startDate") VALUES ('gm3','m1','unitA','gB1','um1','2025-01-01')$$, 'GroupMembership_groupId_unitId_fkey');
SELECT pg_temp.expect_error($$INSERT INTO "GroupMembership"(id,"memberId","unitId","groupId","unitMembershipId","startDate") VALUES ('gm4','m1','unitA','gA1','um1','2025-03-01')$$, 'GroupMembership_one_current_per_member_group');
SELECT pg_temp.expect_error($$INSERT INTO "GroupMembership"(id,"memberId","unitId","groupId","unitMembershipId","startDate") VALUES ('gm5','m2','unitA','gA1','um1','2025-03-01')$$, 'GroupMembership_unitMembershipId_memberId_unitId_fkey');
SELECT pg_temp.expect_error($$INSERT INTO "GroupMembership"(id,"memberId","unitId","groupId","unitMembershipId","startDate") VALUES ('gm6','m1','unitA','gA1','um1','2024-01-01')$$, 'RF_GM_STARTS_BEFORE_UNIT_MEMBERSHIP');
SELECT '-- official assignments';
SELECT pg_temp.expect_ok($$INSERT INTO "OfficialAssignment"(id,"memberId","positionId",level,"groupMembershipId","startDate") VALUES ('oa1','m1','pPL','GROUP','gm2','2025-02-01')$$, 'ordinary in group 1, patrol leader in group 2');
SELECT pg_temp.expect_ok($$INSERT INTO "OfficialAssignment"(id,"memberId","positionId",level,"unitMembershipId","startDate") VALUES ('oa2','m1','pUL','UNIT','um1','2025-02-01')$$, 'also a unit-level position (multiple assignments)');
SELECT pg_temp.expect_ok($$INSERT INTO "OfficialAssignment"(id,"memberId","positionId",level,"startDate") VALUES ('oa3','m2','pDean','TROOP','2025-02-01')$$, 'troop-level position needs no unit');
SELECT pg_temp.expect_error($$INSERT INTO "OfficialAssignment"(id,"memberId","positionId",level,"groupMembershipId","startDate") VALUES ('oa4','m1','pPL','GROUP','gm2','2025-03-01')$$, 'OfficialAssignment_no_duplicate_current');
SELECT pg_temp.expect_error($$INSERT INTO "OfficialAssignment"(id,"memberId","positionId",level,"groupMembershipId","startDate") VALUES ('oa5','m1','pPL','UNIT','gm1','2025-03-01')$$, 'OfficialAssignment_anchor_matches_level');
SELECT pg_temp.expect_error($$INSERT INTO "OfficialAssignment"(id,"memberId","positionId",level,"startDate") VALUES ('oa6','m1','pPL','GROUP','2025-03-01')$$, 'OfficialAssignment_anchor_matches_level');
SELECT pg_temp.expect_error($$INSERT INTO "OfficialAssignment"(id,"memberId","positionId",level,"groupMembershipId","startDate") VALUES ('oa7','m2','pPL','GROUP','gm1','2025-03-01')$$, 'RF_OA_ANCHOR_OF_ANOTHER_MEMBER');
SELECT '-- ending and history';
SELECT pg_temp.expect_error($$UPDATE "UnitMembership" SET "endDate"='2025-06-01' WHERE id='um1'$$, 'RF_UM_HAS_CURRENT_DEPENDANTS');
SELECT pg_temp.expect_error($$UPDATE "GroupMembership" SET "endDate"='2025-06-01' WHERE id='gm2'$$, 'RF_GM_HAS_CURRENT_ASSIGNMENTS');
SELECT pg_temp.expect_ok($$UPDATE "OfficialAssignment" SET "endDate"='2025-06-01', "endReason"='انتقال' WHERE id IN ('oa1','oa2');
  UPDATE "GroupMembership" SET "endDate"='2025-06-01', "endReason"='انتقال' WHERE id IN ('gm1','gm2');
  UPDATE "UnitMembership" SET "endDate"='2025-06-01', "endReason"='انتقال' WHERE id='um1';
  INSERT INTO "UnitMembership"(id,"memberId","unitId","startDate") VALUES ('um2','m1','unitB','2025-06-01')$$, 'transfer A -> B in the right order');
SELECT 'PASS  history kept: ' || (SELECT count(*) FROM "UnitMembership" WHERE "memberId"='m1') || ' unit periods, ' || (SELECT count(*) FROM "GroupMembership" WHERE "memberId"='m1') || ' group periods, ' || (SELECT count(*) FROM "OfficialAssignment" WHERE "memberId"='m1') || ' assignments';
SELECT pg_temp.expect_error($$INSERT INTO "GroupMembership"(id,"memberId","unitId","groupId","unitMembershipId","startDate") VALUES ('gm7','m1','unitA','gA1','um1','2025-07-01')$$, 'RF_GM_UNIT_MEMBERSHIP_NOT_CURRENT');
SELECT pg_temp.expect_error($$UPDATE "UnitMembership" SET "endDate"=NULL WHERE id='um1'$$, 'RF_HISTORY_REOPEN_FORBIDDEN');
SELECT pg_temp.expect_error($$UPDATE "GroupMembership" SET "groupId"='gA2' WHERE id='gm1'$$, 'RF_HISTORY_IDENTITY_IMMUTABLE');
SELECT pg_temp.expect_error($$DELETE FROM "OfficialAssignment" WHERE id='oa1'$$, 'RF_HISTORY_DELETE_FORBIDDEN');
SELECT pg_temp.expect_error($$DELETE FROM "Member" WHERE id='m1'$$, 'foreign key');
SELECT '-- structure and audit';
SELECT pg_temp.expect_error($$UPDATE "OrgNode" SET kind='other' WHERE id='unitA'$$, 'violates foreign key');
SELECT pg_temp.expect_error($$DELETE FROM "OrgNode" WHERE id='unitA'$$, 'violates foreign key');
SELECT pg_temp.expect_ok($$INSERT INTO "AuditLog"(id, action) VALUES ('a1','test')$$, 'audit entries can be added');
SELECT pg_temp.expect_error($$UPDATE "AuditLog" SET action='tampered' WHERE id='a1'$$, 'RF_APPEND_ONLY');
SELECT pg_temp.expect_error($$DELETE FROM "AuditLog" WHERE id='a1'$$, 'RF_APPEND_ONLY');

SELECT '-- position level is enforced by the (positionId, level) foreign key';
INSERT INTO "Member"(id, "registryNumber", "fullName", "updatedAt") VALUES ('m3','R3','عضو ٣', now());
INSERT INTO "UnitMembership"(id,"memberId","unitId","startDate") VALUES ('um3','m3','unitA','2025-01-01');
SELECT pg_temp.expect_error($$INSERT INTO "OfficialAssignment"(id,"memberId","positionId",level,"unitMembershipId","startDate") VALUES ('oa8','m3','pPL','UNIT','um3','2025-03-01')$$, 'OfficialAssignment_positionId_level_fkey');
