import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { appoint, createGroup, createMember, joinGroup, placeInUnit } from "@/modules/registry";
import { createOrg, position, sqlRejects, type Org } from "./registry-fixtures";

// The same rules, attacked with raw SQL that bypasses the services entirely:
// the database must refuse on its own (bugs, scripts, races, manual fixes).

let org: Org;
let member: { id: string };
let um: { id: string };
let group: { id: string };
let gm: { id: string };
before(async () => {
  org = await createOrg("db");
  member = await createMember(org.actor, { fullName: "هدف الاختبار" });
  um = (await placeInUnit(org.actor, { memberId: member.id, unitId: org.scoutsA.id, startDate: "2026-01-10" })).unitMembership;
  group = await createGroup(org.actor, { unitId: org.scoutsA.id, name: "طليعة SQL" });
  gm = await joinGroup(org.actor, { memberId: member.id, groupId: group.id, startDate: "2026-01-15" });
});
after(async () => {
  await prisma.$disconnect();
});

const id = () => randomUUID();
const insertUm = `INSERT INTO "UnitMembership" (id, "memberId", "unitId", "startDate", "endDate") VALUES ($1, $2, $3, $4::date, $5::date)`;
const insertGm = `INSERT INTO "GroupMembership" (id, "memberId", "unitId", "groupId", "unitMembershipId", "startDate") VALUES ($1, $2, $3, $4, $5, $6::date)`;
const insertOa = `INSERT INTO "OfficialAssignment" (id, "memberId", "positionId", "level", "unitMembershipId", "groupMembershipId", "startDate")
                  VALUES ($1, $2, $3, $4::"PositionLevel", $5, $6, $7::date)`;

test("one current unit membership per member, no overlapping periods, units only", async () => {
  await sqlRejects(insertUm, /RF_UM_ALREADY_CURRENT/, id(), member.id, org.scoutsB.id, "2026-03-01", null);
  await sqlRejects(insertUm, /RF_UM_OVERLAP/, id(), member.id, org.scoutsB.id, "2025-12-01", "2026-02-01");
  const other = await createMember(org.actor, { fullName: "عضو آخر" });
  // A troop node is not a unit: the composite foreign key (unitId, 'unit') refuses it.
  await sqlRejects(insertUm, /foreign key|UnitMembership_unitId_unitKind_fkey/i, id(), other.id, org.troop.id, "2026-01-10", null);
  // …and a unit with members can't be turned into another kind of node.
  await sqlRejects(`UPDATE "OrgNode" SET kind = 'council' WHERE id = $1`, /foreign key|violates/i, org.scoutsA.id);
});

test("a group membership stays inside its own unit membership", async () => {
  const otherGroup = await createGroup(org.actor, { unitId: org.scoutsB.id, name: "طليعة أخرى" });
  // Group of another unit (composite FK on (groupId, unitId)).
  await sqlRejects(insertGm, /foreign key/i, id(), member.id, org.scoutsA.id, otherGroup.id, um.id, "2026-02-01");
  // Someone else's unit membership (composite FK on (unitMembershipId, memberId, unitId)).
  const g2 = await createGroup(org.actor, { unitId: org.scoutsA.id, name: "طليعة ثانية" });
  const other = await createMember(org.actor, { fullName: "عضو ثالث" });
  const otherUm = (await placeInUnit(org.actor, { memberId: other.id, unitId: org.scoutsA.id, startDate: "2026-01-10" })).unitMembership;
  await sqlRejects(insertGm, /foreign key/i, id(), member.id, org.scoutsA.id, g2.id, otherUm.id, "2026-02-01");
  // Starting before the unit membership.
  await sqlRejects(insertGm, /RF_GM_STARTS_BEFORE_UNIT_MEMBERSHIP/, id(), member.id, org.scoutsA.id, g2.id, um.id, "2026-01-01");
  // A second current period in the same group, or an overlapping past one.
  await sqlRejects(insertGm, /RF_GM_ALREADY_CURRENT/, id(), member.id, org.scoutsA.id, group.id, um.id, "2026-03-01");
});

test("appointments: anchor matches the level, belongs to the member, is current; limits hold", async () => {
  const groupLeader = await position("group_leader");
  const unitLeader = await position("unit_leader");
  const troopLeader = await position("troop_leader");
  // GROUP position without a group membership (CHECK on the anchor shape).
  await sqlRejects(insertOa, /OfficialAssignment_anchor_matches_level/, id(), member.id, groupLeader.id, "GROUP", um.id, null, "2026-02-01");
  // Claiming another level than the position's (FK on (positionId, level)).
  await sqlRejects(insertOa, /foreign key/i, id(), member.id, groupLeader.id, "UNIT", um.id, null, "2026-02-01");
  // TROOP position with an anchor.
  await sqlRejects(insertOa, /OfficialAssignment_anchor_matches_level/, id(), member.id, troopLeader.id, "TROOP", um.id, null, "2026-02-01");
  // Someone else's group membership.
  const other = await createMember(org.actor, { fullName: "عضو رابع" });
  await placeInUnit(org.actor, { memberId: other.id, unitId: org.scoutsA.id, startDate: "2026-01-10" });
  await sqlRejects(insertOa, /RF_OA_ANCHOR_OF_ANOTHER_MEMBER/, id(), other.id, groupLeader.id, "GROUP", null, gm.id, "2026-02-01");
  // Limit: one unit leader per unit, even through raw SQL.
  await appoint(org.actor, { memberId: member.id, positionId: unitLeader.id, startDate: "2026-02-01" });
  const otherUm = await prisma.unitMembership.findFirstOrThrow({ where: { memberId: other.id, endDate: null } });
  await sqlRejects(insertOa, /RF_OA_MAX_HOLDERS/, id(), other.id, unitLeader.id, "UNIT", otherUm.id, null, "2026-02-01");
  // A unit's own position can't be used in another unit.
  const own = await prisma.position.create({
    data: { key: `unit_${id()}`, titleAr: "مهمة خاصة", category: "LEADERSHIP", level: "UNIT", unitId: org.scoutsB.id },
  });
  await sqlRejects(insertOa, /RF_OA_POSITION_OF_ANOTHER_UNIT/, id(), member.id, own.id, "UNIT", um.id, null, "2026-02-01");
  // A troop-level position can't be scoped to a unit after the fact.
  await sqlRejects(`UPDATE "Position" SET "unitId" = $1 WHERE id = $2`, /RF_POSITION_SCOPE_IMMUTABLE|Position_unit_scope_level/, org.scoutsA.id, troopLeader.id);
  await sqlRejects(`DELETE FROM "Position" WHERE id = $1`, /RF_POSITION_SYSTEM_PROTECTED/, troopLeader.id);
});

test("ending follows the hierarchy, and history can't be reopened, re-pointed or deleted", async () => {
  // Ending the unit membership while a group membership (and an appointment) is current.
  await sqlRejects(`UPDATE "UnitMembership" SET "endDate" = '2026-06-01' WHERE id = $1`, /RF_UM_HAS_CURRENT_DEPENDANTS/, um.id);
  // A group membership with a current appointment.
  const groupLeader = await position("group_leader");
  await appoint(org.actor, { memberId: member.id, positionId: groupLeader.id, groupId: group.id, startDate: "2026-02-01" });
  await sqlRejects(`UPDATE "GroupMembership" SET "endDate" = '2026-06-01' WHERE id = $1`, /RF_GM_HAS_CURRENT_ASSIGNMENTS/, gm.id);

  // End an appointment properly, then try to tamper with it.
  const a = await prisma.officialAssignment.findFirstOrThrow({ where: { groupMembershipId: gm.id, endDate: null } });
  await prisma.$executeRawUnsafe(`UPDATE "OfficialAssignment" SET "endDate" = '2026-05-01' WHERE id = $1`, a.id);
  await sqlRejects(`UPDATE "OfficialAssignment" SET "endDate" = NULL WHERE id = $1`, /RF_HISTORY_REOPEN_FORBIDDEN/, a.id);
  await sqlRejects(`UPDATE "OfficialAssignment" SET "endDate" = '2026-07-01' WHERE id = $1`, /RF_HISTORY_REOPEN_FORBIDDEN/, a.id);
  await sqlRejects(`UPDATE "OfficialAssignment" SET "startDate" = '2026-01-20' WHERE id = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, a.id);
  await sqlRejects(`DELETE FROM "OfficialAssignment" WHERE id = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, a.id);
  await sqlRejects(`DELETE FROM "GroupMembership" WHERE id = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, gm.id);
  await sqlRejects(`UPDATE "UnitMembership" SET "unitId" = $1 WHERE id = $2`, /RF_HISTORY_IDENTITY_IMMUTABLE|foreign key/i, org.scoutsB.id, um.id);
  // A member with history can't be deleted either (foreign keys restrict).
  await sqlRejects(`DELETE FROM "Member" WHERE id = $1`, /foreign key/i, member.id);
  // A group with current members can't be archived.
  await sqlRejects(`UPDATE "ScoutGroup" SET "isActive" = false, "archivedAt" = now() WHERE id = $1`, /RF_GROUP_HAS_CURRENT_MEMBERS/, group.id);
});

test("statuses change only through their append-only history, starting from the current value", async () => {
  await sqlRejects(`UPDATE "Member" SET "membershipStatus" = 'SUSPENDED' WHERE id = $1`, /RF_STATUS_NEEDS_HISTORY/, member.id);
  await sqlRejects(`UPDATE "Member" SET "activityStatus" = 'AWAY' WHERE id = $1`, /RF_STATUS_NEEDS_HISTORY/, member.id);
  const insertChange = `INSERT INTO "MembershipStatusChange" (id, "memberId", "fromStatus", "toStatus", "endReason", "effectiveOn")
                        VALUES ($1, $2, $3::"MembershipStatus", $4::"MembershipStatus", $5::"MembershipEndReason", '2026-06-01')`;
  await sqlRejects(insertChange, /RF_STATUS_STALE/, id(), member.id, "SUSPENDED", "ACTIVE", null);
  // An end reason only goes with ENDED (and ENDED needs one).
  await sqlRejects(insertChange, /MembershipStatusChange_end_reason/, id(), member.id, "ACTIVE", "SUSPENDED", "WITHDREW");
  // Ending while still placed.
  await sqlRejects(insertChange, /RF_MEMBER_HAS_CURRENT_PLACEMENT/, id(), member.id, "ACTIVE", "ENDED", "WITHDREW");
  // A valid change goes through and updates the member in the same statement.
  await prisma.$executeRawUnsafe(insertChange, id(), member.id, "ACTIVE", "SUSPENDED", null);
  assert.equal((await prisma.member.findUniqueOrThrow({ where: { id: member.id } })).membershipStatus, "SUSPENDED");
  await sqlRejects(`UPDATE "MembershipStatusChange" SET reason = 'x' WHERE "memberId" = $1`, /RF_APPEND_ONLY/, member.id);
  await sqlRejects(`DELETE FROM "MembershipStatusChange" WHERE "memberId" = $1`, /RF_APPEND_ONLY/, member.id);
  // A new member starts ACTIVE.
  await sqlRejects(
    `INSERT INTO "Member" (id, "memberCode", "fullName", "membershipStatus", "updatedAt") VALUES ($1, 'RF-1234-5674', 'x', 'ENDED', now())`,
    /RF_MEMBER_MUST_START_ACTIVE/,
    id(),
  );
});

test("member codes: valid check digit, unique, never changed", async () => {
  const insert = `INSERT INTO "Member" (id, "memberCode", "fullName", "updatedAt") VALUES ($1, $2, 'x', now())`;
  await sqlRejects(insert, /Member_code_valid/, id(), "RF-1234-5675");
  await sqlRejects(insert, /Member_code_valid/, id(), "RF-0234-5678");
  const m = await prisma.member.findUniqueOrThrow({ where: { id: member.id } });
  await sqlRejects(insert, /already exists|unique/i, id(), m.memberCode);
  await sqlRejects(`UPDATE "Member" SET "memberCode" = 'RF-1234-5674' WHERE id = $1`, /RF_MEMBER_CODE_IMMUTABLE/, member.id);
});

test("the audit log is insert-only", async () => {
  const entry = await prisma.auditLog.findFirstOrThrow({ where: { targetId: member.id } });
  await sqlRejects(`UPDATE "AuditLog" SET action = 'x' WHERE id = $1`, /RF_APPEND_ONLY/, entry.id);
  await sqlRejects(`DELETE FROM "AuditLog" WHERE id = $1`, /RF_APPEND_ONLY/, entry.id);
});

test("every table has Row Level Security on (Supabase's public API roles see nothing)", async () => {
  const open = await prisma.$queryRawUnsafe<{ relname: string }[]>(
    `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity`,
  );
  assert.deepEqual(open.map((r) => r.relname), []);
});

test("every rf_* database function has a fixed search_path (also after CREATE OR REPLACE)", async () => {
  const unpinned = await prisma.$queryRawUnsafe<{ proname: string }[]>(
    `SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname LIKE 'rf\_%'
        AND (p.proconfig IS NULL OR NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=%'))`,
  );
  assert.deepEqual(unpinned.map((r) => r.proname), []);
});

test("reference data: four stages with their terms and ages (D110), the principal positions with their stage titles", async () => {
  const stages = await prisma.stageDefinition.findMany({ orderBy: { order: "asc" } });
  assert.deepEqual(
    stages.map((s) => [s.key, s.labelAr, s.unitTermAr, s.unitTermFemaleAr, s.groupTermAr, s.fromAge, s.untilAge, s.ageRange]),
    [
      ["cubs", "الجراميز والزهرات", "قطيع", "باقة", "سداسية", 7, 10, "7–10"],
      ["scouts", "الكشافة والمرشدات", "فرقة", null, "طليعة", 10, 14, "10–14"],
      ["advanced", "الكشاف المتقدّم", "فرقة", null, "طليعة", 14, 17, "14–17"],
      ["rovers", "الجوالة والدليلات", "عشيرة", null, "رهط", 17, 24, "17–24"],
    ],
  );
  const system = await prisma.position.findMany({ where: { isSystem: true }, include: { titles: { include: { stage: true } } } });
  // The offices of each level (D115, question 1), with the role each appointment gives.
  assert.deepEqual(
    Object.fromEntries(system.sort((a, b) => a.key.localeCompare(b.key)).map((p) => [p.key, [p.level, p.roleId, p.office]])),
    {
      assistant_moaawen: ["UNIT", "role_unit_assistant", null],
      assistant_mosaed: ["UNIT", "role_unit_assistant", null],
      deputy_troop_leader: ["TROOP", "role_deputy_troop_leader", null],
      group_leader: ["GROUP", "role_group_leader", null],
      group_quartermaster: ["GROUP", "role_group_quartermaster", "QUARTERMASTER"],
      group_secretary: ["GROUP", "role_group_secretary", "SECRETARY"],
      group_treasurer: ["GROUP", "role_group_treasurer", "TREASURER"],
      senior_patrol_leader: ["UNIT", "role_unit_assistant", null],
      troop_council_member: ["TROOP", "role_troop_council_member", null],
      troop_leader: ["TROOP", "role_troop_leader", null],
      troop_media: ["TROOP", "role_site_editor", null],
      troop_quartermaster: ["TROOP", "role_troop_quartermaster", "QUARTERMASTER"],
      troop_secretary: ["TROOP", "role_troop_secretary", "SECRETARY"],
      troop_training_leader: ["TROOP", "role_training_leader", null],
      troop_treasurer: ["TROOP", "role_troop_treasurer", "TREASURER"],
      unit_council_member: ["UNIT", "role_unit_council_member", null],
      unit_leader: ["UNIT", "role_unit_leader", null],
      unit_quartermaster: ["UNIT", "role_unit_quartermaster", "QUARTERMASTER"],
      unit_secretary: ["UNIT", "role_unit_secretary", "SECRETARY"],
      unit_treasurer: ["UNIT", "role_unit_treasurer", "TREASURER"],
    },
  );
  // The cubs' groups have a leader only (question 2).
  assert.deepEqual(stages.filter((s) => !s.groupOffices).map((s) => s.key), ["cubs"]);
  const unitLeader = system.find((p) => p.key === "unit_leader")!;
  assert.deepEqual(
    Object.fromEntries(unitLeader.titles.map((t) => [t.stage.key, t.titleAr])),
    { cubs: "أكيلا", scouts: "قائد", advanced: "قائد", rovers: "شيخ عشيرة" },
  );
  assert.equal(unitLeader.maxHolders, 1);
  assert.equal(system.find((p) => p.key === "troop_leader")?.level, "TROOP");
  assert.equal(system.find((p) => p.key === "group_leader")?.level, "GROUP");
});
