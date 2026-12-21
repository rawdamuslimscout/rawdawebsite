import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { isPermission, isProtected, PERMISSIONS, userCan } from "@/modules/access";
import {
  appoint,
  archiveGroup,
  archivePosition,
  changeMembershipStatus,
  createGroup,
  createMember,
  createPosition,
  createRole,
  createUser,
  deactivateUser,
  endAssignment,
  endMembership,
  findMemberByCode,
  getMemberRecord,
  grantRole,
  joinGroup,
  leaveGroup,
  linkUserToMember,
  listMembers,
  listRoles,
  placeInUnit,
  reactivateUser,
  revokeRole,
  setFormerUnitVisibility,
  setRolePermissions,
  transferToUnit,
  updateMemberBasics,
  updatePosition,
  type Actor,
} from "@/modules/registry";
import { createOrg, position, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// Authorization (04-authorization.md), through the services and against the
// database. #8, #9 and #10 are the brief's critical test scenarios.

let org: Org;
let admin: Actor;
let gA1: { id: string };
let gA2: { id: string };
let gB1: { id: string };
type Placed = { id: string; memberCode: string; unitMembershipId: string; groupMembershipId: string | null };
let mA1: Placed; // scouts A, group A1, with a date of birth
let mA2: Placed; // scouts A, group A2
let mB1: Placed; // scouts B, group B1
let mU: { id: string; memberCode: string }; // in the troop, no unit yet
let unitLeaderA: Actor;
let unitAdminA: Actor;
let groupLeaderA1: Actor;
let viewerB: Actor;
let officer: Actor; // registry officer (troop)
let secretary: Actor; // troop secretary
let troopLeader: Actor;

const roleId = async (key: string) => (await prisma.role.findUniqueOrThrow({ where: { key }, select: { id: true } })).id;
const asMember = (memberId: string) => ({ kind: "member", memberId }) as const;

async function placed(name: string, unitId: string, group: { id: string } | null, dateOfBirth: string | null = null): Promise<Placed> {
  const member = await createMember(admin, { fullName: name, dateOfBirth });
  const { unitMembership } = await placeInUnit(admin, { memberId: member.id, unitId, startDate: "2026-01-10" });
  const gm = group ? await joinGroup(admin, { memberId: member.id, groupId: group.id, startDate: "2026-01-15" }) : null;
  return { id: member.id, memberCode: member.memberCode, unitMembershipId: unitMembership.id, groupMembershipId: gm?.id ?? null };
}

/** Whether `actor` finds the member in the list (searched by code, so other test files' members don't matter). */
async function listed(actor: Actor, member: { memberCode: string }, status: "current" | "former" | "all" = "all") {
  const { rows } = await listMembers(actor, { search: member.memberCode, status });
  return rows.length === 1;
}

before(async () => {
  org = await createOrg("authz");
  admin = org.actor;
  gA1 = await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة النسور" });
  gA2 = await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة الصقور" });
  gB1 = await createGroup(admin, { unitId: org.scoutsB.id, name: "طليعة الفهود" });
  mA1 = await placed("سامر من الفرقة أ", org.scoutsA.id, gA1, "2013-04-02");
  mA2 = await placed("رامي من الفرقة أ", org.scoutsA.id, gA2);
  mB1 = await placed("وسيم من الفرقة ب", org.scoutsB.id, gB1);
  mU = await createMember(admin, { fullName: "عضو بلا وحدة" });

  unitLeaderA = (await userWith("ul-a", { role: "unit_leader", unitId: org.scoutsA.id })).actor;
  unitAdminA = (await userWith("ua-a", { role: "unit_admin", unitId: org.scoutsA.id })).actor;
  groupLeaderA1 = (await userWith("gl-a1", { role: "group_leader", groupId: gA1.id })).actor;
  viewerB = (await userWith("viewer-b", { role: "viewer", unitId: org.scoutsB.id })).actor;
  officer = (await userWith("officer", { role: "registry_officer", org: true })).actor;
  secretary = (await userWith("secretary", { role: "troop_secretary", org: true })).actor;
  troopLeader = (await userWith("troop-leader", { role: "troop_leader", org: true })).actor;
});
after(async () => {
  await prisma.$disconnect();
});

// ---------------------------------------------------------------- #8

test("#8 deactivating a user keeps the member, their record and the account's history", async () => {
  const member = await placed("عضو له حساب", org.scoutsA.id, gA1, "2012-09-09");
  const account = await createUser(admin, {
    username: "  Member.Account ",
    displayName: "حساب عضو",
    password: "a-long-enough-password",
    memberId: member.id,
  });
  assert.equal(account.username, "member.account");
  assert.ok(!("passwordHash" in account), "the hash never leaves the service");
  await grantRole(admin, { userId: account.id, roleId: await roleId("viewer"), scopeType: "UNIT", unitId: org.scoutsA.id });
  const accountActor: Actor = { userId: account.id };
  await getMemberRecord(accountActor, member.id);

  const recordBefore = await getMemberRecord(admin, member.id);
  const { sessionVersion } = await prisma.user.findUniqueOrThrow({ where: { id: account.id } });
  await deactivateUser(admin, { userId: account.id, reason: "ترك القيادة" });

  assert.deepEqual(await getMemberRecord(admin, member.id), recordBefore, "the member is untouched");
  const after = await prisma.user.findUniqueOrThrow({ where: { id: account.id } });
  assert.equal(after.isActive, false);
  assert.equal(after.memberId, member.id, "the link to the member is kept");
  assert.equal(after.sessionVersion, sessionVersion + 1, "every open session ends");
  assert.ok(after.deactivatedAt);
  assert.equal(after.deactivatedById, admin.userId);
  assert.ok(await prisma.auditLog.findFirst({ where: { action: "user.deactivate", targetId: account.id } }));

  await rejectsWith(getMemberRecord(accountActor, member.id), "FORBIDDEN");
  await rejectsWith(listMembers(accountActor), "FORBIDDEN");
  await rejectsWith(deactivateUser(admin, { userId: account.id }), "STATUS_UNCHANGED");

  // Never deleted, by any route.
  await sqlRejects(`DELETE FROM "User" WHERE id = $1`, /RF_USER_DELETE_FORBIDDEN/, account.id);
  await assert.rejects(prisma.user.delete({ where: { id: account.id } }), /RF_USER_DELETE_FORBIDDEN/);

  // The roles were kept: reactivation restores access.
  await reactivateUser(admin, { userId: account.id });
  await getMemberRecord(accountActor, member.id);
  await rejectsWith(deactivateUser(admin, { userId: admin.userId }), "CANNOT_DEACTIVATE_SELF");
});

// ---------------------------------------------------------------- #9

test("#9 a unit leader reads only their own unit's members, whatever ids are sent", async () => {
  const own = await getMemberRecord(unitLeaderA, mA1.id);
  assert.equal(own.access.personal, true);
  assert.equal(own.member.dateOfBirth?.toISOString().slice(0, 10), "2013-04-02");
  await getMemberRecord(unitLeaderA, mA2.id);

  await rejectsWith(getMemberRecord(unitLeaderA, mB1.id), "FORBIDDEN");
  await rejectsWith(getMemberRecord(unitLeaderA, mU.id), "FORBIDDEN");
  await rejectsWith(findMemberByCode(unitLeaderA, mB1.memberCode), "FORBIDDEN");
  assert.equal((await findMemberByCode(unitLeaderA, mA1.memberCode))?.id, mA1.id);

  // The list is exactly the unit's current members.
  const { rows, total } = await listMembers(unitLeaderA, { status: "all", take: 100 });
  const expected = await prisma.member.findMany({
    where: { unitMemberships: { some: { unitId: org.scoutsA.id, endDate: null } } },
    select: { id: true },
  });
  assert.equal(total, expected.length);
  assert.deepEqual(rows.map((r) => r.id).sort(), expected.map((m) => m.id).sort());
  assert.ok(rows.every((r) => !("dateOfBirth" in r)), "lists carry general data only");
  assert.equal((await listMembers(unitLeaderA, { unitId: org.scoutsB.id })).total, 0, "a filter can't widen the scope");
  assert.equal((await listMembers(unitLeaderA, { groupId: gB1.id })).total, 0);
});

test("#9 a unit leader can't change another unit, its groups or its members, even with forged ids", async () => {
  const groupLeader = await position("group_leader");
  const { id: bAppointment } = await appoint(admin, { memberId: mB1.id, positionId: groupLeader.id, groupId: gB1.id, startDate: "2026-02-01" });
  const bPosition = await createPosition(admin, { unitId: org.scoutsB.id, titleAr: "أمين مكتبة الفرقة ب", category: "ADMINISTRATIVE", level: "UNIT" });
  const auditBefore = await prisma.auditLog.count();

  await rejectsWith(transferToUnit(unitLeaderA, { memberId: mB1.id, toUnitId: org.scoutsA.id, date: "2026-03-01" }), "FORBIDDEN");
  await rejectsWith(transferToUnit(unitLeaderA, { memberId: mA2.id, toUnitId: org.scoutsB.id, date: "2026-03-01" }), "FORBIDDEN");
  await rejectsWith(placeInUnit(unitLeaderA, { memberId: mU.id, unitId: org.scoutsA.id, startDate: "2026-03-01" }), "FORBIDDEN");
  await rejectsWith(joinGroup(unitLeaderA, { memberId: mB1.id, groupId: gA1.id, startDate: "2026-03-01" }), "FORBIDDEN");
  await rejectsWith(leaveGroup(unitLeaderA, { groupMembershipId: mB1.groupMembershipId!, date: "2026-03-01" }), "FORBIDDEN");
  await rejectsWith(appoint(unitLeaderA, { memberId: mB1.id, positionId: groupLeader.id, groupId: gB1.id, startDate: "2026-03-01" }), "FORBIDDEN");
  // Their own member into another unit's group: refused on the group's scope.
  await rejectsWith(appoint(unitLeaderA, { memberId: mA1.id, positionId: groupLeader.id, groupId: gB1.id, startDate: "2026-03-01" }), "FORBIDDEN");
  await rejectsWith(endAssignment(unitLeaderA, { assignmentId: bAppointment, date: "2026-03-01" }), "FORBIDDEN");
  await rejectsWith(changeMembershipStatus(unitLeaderA, { memberId: mB1.id, toStatus: "SUSPENDED", effectiveOn: "2026-03-01" }), "FORBIDDEN");
  await rejectsWith(createGroup(unitLeaderA, { unitId: org.scoutsB.id, name: "طليعة دخيلة" }), "FORBIDDEN");
  await rejectsWith(createPosition(unitLeaderA, { unitId: org.scoutsB.id, titleAr: "مهمة دخيلة", category: "ADMINISTRATIVE", level: "UNIT" }), "FORBIDDEN");
  await rejectsWith(archivePosition(unitLeaderA, { positionId: bPosition.id }), "FORBIDDEN");
  // The principal positions are edited by troop administrators only (question 3).
  await rejectsWith(createPosition(unitLeaderA, { titleAr: "مهمة للفوج", category: "LEADERSHIP", level: "TROOP" }), "FORBIDDEN");
  await rejectsWith(updatePosition(unitLeaderA, { positionId: (await position("unit_leader")).id, titleAr: "قائد" }), "FORBIDDEN");

  assert.equal(await prisma.auditLog.count(), auditBefore, "nothing was changed or logged");
  const stillA = await prisma.unitMembership.findFirstOrThrow({ where: { memberId: mA2.id, endDate: null } });
  assert.equal(stillA.unitId, org.scoutsA.id);

  // Within their unit, the same actions work.
  const mA3 = await placed("زياد من الفرقة أ", org.scoutsA.id, null);
  await joinGroup(unitLeaderA, { memberId: mA3.id, groupId: gA2.id, startDate: "2026-03-01" });
  await appoint(unitLeaderA, { memberId: mA2.id, positionId: groupLeader.id, groupId: gA2.id, startDate: "2026-03-01" });
  const ownPosition = await createPosition(unitLeaderA, { unitId: org.scoutsA.id, titleAr: "أمين مكتبة الفرقة أ", category: "ADMINISTRATIVE", level: "UNIT" });
  await updatePosition(unitLeaderA, { positionId: ownPosition.id, titleAr: "أمين المكتبة" });
});

test("#9 a group leader sees their group's members, general data only, and nothing else", async () => {
  const record = await getMemberRecord(groupLeaderA1, mA1.id);
  assert.equal(record.access.personal, false);
  assert.ok(!("dateOfBirth" in record.member), "the date of birth is not even fetched");
  await rejectsWith(getMemberRecord(groupLeaderA1, mA2.id), "FORBIDDEN");
  await rejectsWith(getMemberRecord(groupLeaderA1, mB1.id), "FORBIDDEN");
  await rejectsWith(joinGroup(groupLeaderA1, { memberId: mA1.id, groupId: gA2.id, startDate: "2026-03-01" }), "FORBIDDEN");
  await rejectsWith(updateMemberBasics(groupLeaderA1, { memberId: mA1.id, fullName: "تعديل" }), "FORBIDDEN");

  const { rows } = await listMembers(groupLeaderA1, { status: "all", take: 100 });
  const expected = await prisma.member.findMany({ where: { groupMemberships: { some: { groupId: gA1.id, endDate: null } } }, select: { id: true } });
  assert.deepEqual(rows.map((r) => r.id).sort(), expected.map((m) => m.id).sort());
  assert.ok(!rows.some((r) => r.id === mA2.id || r.id === mB1.id));
});

test("#9 personal data needs its own permission, to read and to change", async () => {
  const editorRole = await createRole(admin, { nameAr: "محرّر البيانات العامة", scopeTypes: ["UNIT"], permissions: ["members.read", "members.write"] });
  const editor = (await userWith("general-editor")).actor;
  await grantRole(admin, { userId: editor.userId, roleId: editorRole.id, scopeType: "UNIT", unitId: org.scoutsA.id });

  const renamed = await updateMemberBasics(editor, { memberId: mA2.id, fullName: "رامي (معدّل)" });
  assert.ok(!("dateOfBirth" in renamed));
  await rejectsWith(updateMemberBasics(editor, { memberId: mA2.id, dateOfBirth: "2014-01-01" }), "FORBIDDEN");
  await rejectsWith(updateMemberBasics(editor, { memberId: mA2.id, fullName: "اسم", dateOfBirth: "2014-01-01" }), "FORBIDDEN");
  await rejectsWith(updateMemberBasics(editor, { memberId: mB1.id, fullName: "اسم" }), "FORBIDDEN");

  // The unit administrator writes personal data in their unit only.
  const updated = await updateMemberBasics(unitAdminA, { memberId: mA2.id, dateOfBirth: "2014-01-01" });
  assert.equal(updated.dateOfBirth?.toISOString().slice(0, 10), "2014-01-01");
  await rejectsWith(updateMemberBasics(unitAdminA, { memberId: mB1.id, dateOfBirth: "2014-01-01" }), "FORBIDDEN");
});

test("#9 a transfer takes the member out of the old unit's and group's view at once", async () => {
  const mover = await placed("منقول", org.scoutsA.id, gA1);
  await getMemberRecord(unitLeaderA, mover.id);
  await getMemberRecord(groupLeaderA1, mover.id);
  await rejectsWith(getMemberRecord(viewerB, mover.id), "FORBIDDEN");

  await transferToUnit(admin, { memberId: mover.id, toUnitId: org.scoutsB.id, date: "2026-04-01" });

  await rejectsWith(getMemberRecord(unitLeaderA, mover.id), "FORBIDDEN");
  await rejectsWith(getMemberRecord(groupLeaderA1, mover.id), "FORBIDDEN");
  assert.equal(await listed(unitLeaderA, mover), false);
  await getMemberRecord(viewerB, mover.id);
  assert.equal(await listed(viewerB, mover), true);
});

test("#9 lists and single reads agree for every reader and every member", async () => {
  const former = await placed("سابق للمقارنة", org.scoutsA.id, gA1);
  await endMembership(admin, { memberId: former.id, effectiveOn: "2026-05-01", endReason: "WITHDREW" });
  const members = [mA1, mA2, mB1, mU, former];
  for (const actor of [admin, unitLeaderA, unitAdminA, groupLeaderA1, viewerB, officer, secretary, troopLeader]) {
    for (const member of members) {
      const can = await userCan(prisma, actor.userId, "members.read", asMember(member.id));
      assert.equal(await listed(actor, member), can, `${actor.userId} / ${member.memberCode}`);
    }
  }
});

test("former members: the troop leader and secretary see them; the registry officer and the old unit don't, unless the troop opens that departure", async () => {
  const leaver = await placed("غادر الفوج", org.scoutsA.id, gA1, "2011-06-06");
  await endMembership(admin, { memberId: leaver.id, effectiveOn: "2026-05-01", endReason: "WITHDREW" });

  await getMemberRecord(secretary, leaver.id);
  await getMemberRecord(troopLeader, leaver.id);
  await getMemberRecord(admin, leaver.id);
  await rejectsWith(getMemberRecord(officer, leaver.id), "FORBIDDEN");
  await rejectsWith(getMemberRecord(unitLeaderA, leaver.id), "FORBIDDEN");
  assert.equal(await listed(secretary, leaver, "former"), true);
  assert.equal(await listed(officer, leaver, "former"), false);
  assert.equal(await listed(unitLeaderA, leaver, "former"), false);

  // Only the troop decides, per departure.
  await rejectsWith(setFormerUnitVisibility(officer, { unitMembershipId: leaver.unitMembershipId, visible: true }), "FORBIDDEN");
  await rejectsWith(setFormerUnitVisibility(unitLeaderA, { unitMembershipId: leaver.unitMembershipId, visible: true }), "FORBIDDEN");
  await setFormerUnitVisibility(secretary, { unitMembershipId: leaver.unitMembershipId, visible: true });

  const seen = await getMemberRecord(unitLeaderA, leaver.id);
  assert.equal(seen.access.personal, true);
  assert.equal(await listed(unitLeaderA, leaver, "former"), true);
  assert.equal(await userCan(prisma, unitLeaderA.userId, "members.health.read", asMember(leaver.id)), false, "never health");
  await rejectsWith(changeMembershipStatus(unitLeaderA, { memberId: leaver.id, toStatus: "ACTIVE", effectiveOn: "2026-06-01" }), "FORBIDDEN");
  await rejectsWith(getMemberRecord(groupLeaderA1, leaver.id), "FORBIDDEN");
  await rejectsWith(getMemberRecord(viewerB, leaver.id), "FORBIDDEN");

  // Re-admission is for those who see former members.
  await rejectsWith(changeMembershipStatus(officer, { memberId: leaver.id, toStatus: "ACTIVE", effectiveOn: "2026-06-01" }), "FORBIDDEN");
  await changeMembershipStatus(secretary, { memberId: leaver.id, toStatus: "ACTIVE", effectiveOn: "2026-06-01" });
  await getMemberRecord(officer, leaver.id); // a current member again (not placed yet: troop level)
});

// ------------------------------------------------- protected permissions

test("health data: 'all permissions' can't read it; the unit leader (own unit) and the secretary can", async () => {
  const can = (actor: Actor, memberId: string) => userCan(prisma, actor.userId, "members.health.read", asMember(memberId));
  assert.equal(await can(admin, mA1.id), false);
  assert.equal(await can(troopLeader, mA1.id), false);
  assert.equal(await can(officer, mA1.id), false);
  assert.equal(await can(unitLeaderA, mA1.id), true);
  assert.equal(await can(unitLeaderA, mB1.id), false);
  assert.equal(await can(unitAdminA, mA1.id), false);
  assert.equal(await can(secretary, mB1.id), true);
  assert.equal(await can(secretary, mU.id), true);
});

test("only roles.grant.health confers health permissions, and nobody but the troop leader can grant more than they hold", async () => {
  // The troop secretary manages accounts (D127)…
  const target = await createUser(secretary, { username: "new-unit-leader", displayName: "قائد جديد" });
  await grantRole(secretary, { userId: target.id, roleId: await roleId("viewer"), scopeType: "UNIT", unitId: org.scoutsA.id });
  // …within what they hold: not the site, not the roles…
  await rejectsWith(grantRole(secretary, { userId: target.id, roleId: await roleId("site_editor"), scopeType: "ORGANIZATION" }), "PRIVILEGE_ESCALATION");
  // …nor roles that carry health data.
  await rejectsWith(grantRole(secretary, { userId: target.id, roleId: await roleId("unit_leader"), scopeType: "UNIT", unitId: org.scoutsA.id }), "HEALTH_GRANT_REQUIRED");
  await rejectsWith(grantRole(secretary, { userId: target.id, roleId: await roleId("troop_secretary"), scopeType: "ORGANIZATION" }), "HEALTH_GRANT_REQUIRED");
  // The troop leader is the top account (D126): they give any role, the secretariat's too, though their own role
  // only reads its work (2026-12-08), and the health roles (roles.grant.health, until 14b).
  const scoutingRecords = await createRole(admin, { nameAr: "السجلّ الكشفي", scopeTypes: ["ORGANIZATION"], permissions: ["members.read", "records.write"] });
  await grantRole(troopLeader, { userId: target.id, roleId: scoutingRecords.id, scopeType: "ORGANIZATION" });
  assert.equal(await userCan(prisma, troopLeader.userId, "records.write", { kind: "organization" }), false);
  await grantRole(troopLeader, { userId: target.id, roleId: await roleId("unit_admin"), scopeType: "UNIT", unitId: org.scoutsA.id });
  // Nobody grants the roles no office of the troop matches (D115), nor the retired system administrator's (D126).
  for (const key of ["registry_officer", "health_officer", "system_admin"]) {
    await rejectsWith(grantRole(admin, { userId: target.id, roleId: await roleId(key), scopeType: "ORGANIZATION" }), "ROLE_RETIRED");
  }
  await rejectsWith(grantRole(troopLeader, { userId: troopLeader.userId, roleId: await roleId("system_admin"), scopeType: "ORGANIZATION" }), "ROLE_RETIRED");
  assert.equal(await userCan(prisma, officer.userId, "members.create", { kind: "organization" }), true, "kept by whoever holds it");
  // Whoever manages the roles without roles.grant.health can't put health into a role, or take it out.
  const rolesOnly = (await userWith("roles-only")).actor;
  await grantRole(admin, { userId: rolesOnly.userId, roleId: (await createRole(admin, { nameAr: "إدارة الأدوار", scopeTypes: ["ORGANIZATION"], permissions: ["roles.manage"] })).id, scopeType: "ORGANIZATION" });
  const viewerPermissions = (await listRoles(admin)).find((r) => r.key === "viewer")!.permissions;
  await rejectsWith(setRolePermissions(rolesOnly, { roleId: await roleId("viewer"), permissions: [...viewerPermissions, "members.health.read"] }), "HEALTH_GRANT_REQUIRED");
  const unitLeaderPermissions = (await listRoles(admin)).find((r) => r.key === "unit_leader")!.permissions;
  await rejectsWith(
    setRolePermissions(rolesOnly, { roleId: await roleId("unit_leader"), permissions: unitLeaderPermissions.filter((p) => p !== "members.health.read") }),
    "HEALTH_GRANT_REQUIRED",
  );
  await rejectsWith(createRole(rolesOnly, { nameAr: "اطّلاع صحي", scopeTypes: ["ORGANIZATION"], permissions: ["members.health.read"] }), "HEALTH_GRANT_REQUIRED");
  // A registry officer can't hand out what they don't hold.
  const officerAccount = await prisma.user.findUniqueOrThrow({ where: { id: officer.userId } });
  await grantRole(admin, { userId: officerAccount.id, roleId: (await createRole(admin, { nameAr: "إدارة الحسابات", scopeTypes: ["ORGANIZATION"], permissions: ["users.manage"] })).id, scopeType: "ORGANIZATION" });
  await rejectsWith(grantRole(officer, { userId: target.id, roleId: await roleId("site_editor"), scopeType: "ORGANIZATION" }), "PRIVILEGE_ESCALATION");

  // The troop leader holds roles.grant.health: the grant is visible and audited.
  const grant = await grantRole(troopLeader, { userId: target.id, roleId: await roleId("unit_leader"), scopeType: "UNIT", unitId: org.scoutsA.id });
  const entry = await prisma.auditLog.findFirstOrThrow({ where: { action: "role.grant", targetId: target.id, meta: { contains: grant.id } } });
  assert.equal(JSON.parse(entry.meta).protected, true);
  assert.equal(await userCan(prisma, target.id, "members.health.read", asMember(mA1.id)), true);
  // Revoking it needs the same right, and takes effect on the next request.
  await rejectsWith(revokeRole(secretary, { assignmentId: grant.id }), "HEALTH_GRANT_REQUIRED");
  await revokeRole(troopLeader, { assignmentId: grant.id, reason: "انتهت المهمة" });
  assert.equal(await userCan(prisma, target.id, "members.health.read", asMember(mA1.id)), false);
  await rejectsWith(revokeRole(admin, { assignmentId: grant.id }), "ROLE_ALREADY_REVOKED");
  // Nor can anyone without "all permissions" deactivate whoever still holds that old role.
  await rejectsWith(deactivateUser(troopLeader, { userId: admin.userId }), "PRIVILEGE_ESCALATION");
  // The secretary can't take over the troop leader's account.
  await rejectsWith(deactivateUser(secretary, { userId: troopLeader.userId }), "HEALTH_GRANT_REQUIRED");
});

test("roles: catalog only, granted at their own scopes, never twice, history kept", async () => {
  await rejectsWith(createRole(admin, { nameAr: "خطأ إملائي", scopeTypes: ["UNIT"], permissions: ["members.raed"] }), "UNKNOWN_PERMISSION");
  const target = await createUser(admin, { username: "scope-test", displayName: "اختبار النطاق" });
  const unitLeaderRole = await roleId("unit_leader");
  await rejectsWith(grantRole(admin, { userId: target.id, roleId: unitLeaderRole, scopeType: "ORGANIZATION" }), "ROLE_SCOPE_NOT_ALLOWED");
  await rejectsWith(grantRole(admin, { userId: target.id, roleId: unitLeaderRole, scopeType: "UNIT", unitId: org.troop.id }), "UNIT_NOT_FOUND");
  await rejectsWith(grantRole(admin, { userId: target.id, roleId: unitLeaderRole, scopeType: "UNIT" }), "INVALID_INPUT");
  const archived = await createGroup(admin, { unitId: org.scoutsB.id, name: "طليعة مؤرشفة" });
  await archiveGroup(admin, { groupId: archived.id });
  await rejectsWith(grantRole(admin, { userId: target.id, roleId: await roleId("group_leader"), scopeType: "GROUP", groupId: archived.id }), "GROUP_ARCHIVED");

  const viewerRole = await roleId("viewer");
  const grant = await grantRole(admin, { userId: target.id, roleId: viewerRole, scopeType: "UNIT", unitId: org.scoutsB.id });
  await rejectsWith(grantRole(admin, { userId: target.id, roleId: viewerRole, scopeType: "UNIT", unitId: org.scoutsB.id }), "ROLE_ALREADY_GRANTED");
  await getMemberRecord({ userId: target.id }, mB1.id);
  await revokeRole(admin, { assignmentId: grant.id });
  await rejectsWith(getMemberRecord({ userId: target.id }, mB1.id), "FORBIDDEN");
  // Granted again later: a new row, the old one stays as history.
  await grantRole(admin, { userId: target.id, roleId: viewerRole, scopeType: "UNIT", unitId: org.scoutsB.id });
  assert.equal(await prisma.roleAssignment.count({ where: { userId: target.id, roleId: viewerRole } }), 2);

  // The same rules hold against raw SQL.
  await sqlRejects(`DELETE FROM "RoleAssignment" WHERE id = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, grant.id);
  await sqlRejects(`UPDATE "RoleAssignment" SET "revokedAt" = NULL WHERE id = $1`, /RF_HISTORY_REOPEN_FORBIDDEN/, grant.id);
  await sqlRejects(`UPDATE "RoleAssignment" SET "userId" = $2 WHERE id = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, grant.id, admin.userId);
  const insert = `INSERT INTO "RoleAssignment" (id, "userId", "roleId", "scopeType", "unitId", "groupId") VALUES ($1, $2, $3, $4::"ScopeType", $5, $6)`;
  await sqlRejects(insert, /RF_RA_SCOPE_NOT_ALLOWED/, randomUUID(), target.id, unitLeaderRole, "ORGANIZATION", null, null);
  await sqlRejects(insert, /RoleAssignment_scope_shape/, randomUUID(), target.id, viewerRole, "UNIT", null, null);
  await sqlRejects(insert, /foreign key/i, randomUUID(), target.id, viewerRole, "UNIT", org.troop.id, null);
  await sqlRejects(insert, /RF_RA_GROUP_ARCHIVED/, randomUUID(), target.id, viewerRole, "GROUP", null, archived.id);
});

test("account administration is troop-level, and accounts are checked when created or linked", async () => {
  await rejectsWith(createUser(unitLeaderA, { username: "intruder", displayName: "دخيل" }), "FORBIDDEN");
  await rejectsWith(grantRole(unitLeaderA, { userId: unitAdminA.userId, roleId: await roleId("viewer"), scopeType: "UNIT", unitId: org.scoutsA.id }), "FORBIDDEN");
  await rejectsWith(listRoles(unitLeaderA), "FORBIDDEN");
  await rejectsWith(createRole(unitLeaderA, { nameAr: "دور", scopeTypes: ["UNIT"], permissions: ["members.read"] }), "FORBIDDEN");

  await createUser(admin, { username: "Same.Name", displayName: "أول" });
  await rejectsWith(createUser(admin, { username: "SAME.NAME", displayName: "ثانٍ" }), "USERNAME_TAKEN");
  for (const username of ["ab", "has space", "RF-1234-5674", "12345674", "-dash"]) {
    await rejectsWith(createUser(admin, { username, displayName: "x" }), "INVALID_INPUT");
  }
  await rejectsWith(createUser(admin, { username: "weak-password", displayName: "x", password: "short" }), "INVALID_INPUT");

  // This member leads their group: the account they are linked to has that office's access (D115), and only while linked.
  const ofB1 = { kind: "group", unitId: org.scoutsB.id, groupId: gB1.id } as const;
  const first = await createUser(admin, { username: "linked-one", displayName: "مرتبط", memberId: mB1.id });
  assert.equal(await userCan(prisma, first.id, "members.read", ofB1), true);
  const second = await createUser(admin, { username: "linked-two", displayName: "مرتبط ثانٍ" });
  await rejectsWith(linkUserToMember(admin, { userId: second.id, memberId: mB1.id }), "MEMBER_HAS_ACCOUNT");
  await linkUserToMember(admin, { userId: first.id, memberId: null });
  await rejectsWith(getMemberRecord({ userId: first.id }, mB1.id), "FORBIDDEN");
  await linkUserToMember(admin, { userId: second.id, memberId: mB1.id });
  assert.equal(await userCan(prisma, second.id, "members.read", ofB1), true);
  assert.equal(await userCan(prisma, second.id, "members.read", { kind: "unit", unitId: org.scoutsB.id }), false, "their group only");
  // Linking an account to a member with no office gives it nothing.
  await linkUserToMember(admin, { userId: first.id, memberId: mU.id });
  await rejectsWith(getMemberRecord({ userId: first.id }, mU.id), "FORBIDDEN");
});

// ---------------------------------------------------------------- #10

test("#10 anonymous, forged and deactivated actors are refused by every service", async () => {
  const gone = await userWith("gone", { role: "registry_officer", org: true });
  await prisma.user.update({ where: { id: gone.id }, data: { isActive: false } });
  const actors = [undefined, null, {}, { userId: "" }, { userId: 42 }, { userId: "forged-user-id" }, { adminId: admin.userId }, gone.actor];
  for (const actor of actors as Actor[]) {
    await rejectsWith(listMembers(actor), "FORBIDDEN");
    await rejectsWith(getMemberRecord(actor, mA1.id), "FORBIDDEN");
    await rejectsWith(findMemberByCode(actor, mA1.memberCode), "FORBIDDEN");
    await rejectsWith(createMember(actor, { fullName: "دخيل" }), "FORBIDDEN");
    await rejectsWith(placeInUnit(actor, { memberId: mU.id, unitId: org.scoutsA.id, startDate: "2026-03-01" }), "FORBIDDEN");
    await rejectsWith(createUser(actor, { username: "x-intruder", displayName: "x" }), "FORBIDDEN");
    await rejectsWith(grantRole(actor, { userId: unitAdminA.userId, roleId: await roleId("viewer"), scopeType: "ORGANIZATION" }), "FORBIDDEN");
    assert.equal(await userCan(prisma, (actor as { userId?: string } | null)?.userId as string, "members.read", { kind: "organization" }), false);
  }
});

// ------------------------------------------------------------- database

test("there is always an active top account (the database refuses to remove the last one; D126)", async () => {
  // The top account: "all permissions" for the troop, or the troop leader's role given by hand.
  const top = `"revokedAt" IS NULL AND "scopeType" = 'ORGANIZATION' AND "officialAssignmentId" IS NULL
               AND "roleId" IN ('role_system_admin', 'role_troop_leader')`;
  await sqlRejects(`UPDATE "RoleAssignment" SET "revokedAt" = CURRENT_TIMESTAMP WHERE ${top}`, /RF_LAST_SYSTEM_ADMIN/);
  await sqlRejects(`UPDATE "User" SET "isActive" = false WHERE "isActive" AND id IN (SELECT "userId" FROM "RoleAssignment" WHERE ${top})`, /RF_LAST_SYSTEM_ADMIN/);
  const live = await prisma.roleAssignment.count({ where: { roleId: { in: ["role_system_admin", "role_troop_leader"] }, revokedAt: null } });
  assert.ok(live >= 2, "nothing was changed");
  // Any one of several may go: a troop leader given by hand.
  const extra = await userWith("extra-leader", { role: "troop_leader", org: true });
  await deactivateUser(troopLeader, { userId: extra.id });
});

test("users, roles and the transition from Admin, in the database", async () => {
  const user = await userWith("db-rules");
  await prisma.user.update({ where: { id: user.id }, data: { sessionVersion: 3 } });
  await sqlRejects(`UPDATE "User" SET "sessionVersion" = 1 WHERE id = $1`, /RF_SESSION_VERSION_DECREASE/, user.id);
  await sqlRejects(
    `INSERT INTO "User" (id, username, "displayName", "updatedAt") VALUES ($1, 'Upper.Case', 'x', CURRENT_TIMESTAMP)`,
    /User_username_normalized/,
    randomUUID(),
  );
  await sqlRejects(`DELETE FROM "Role" WHERE key = 'viewer'`, /RF_ROLE_SYSTEM_PROTECTED/);
  await sqlRejects(`UPDATE "Role" SET "grantsAll" = true WHERE key = 'viewer'`, /RF_ROLE_SYSTEM_PROTECTED/);
  await sqlRejects(`UPDATE "Role" SET "scopeTypes" = '{ORGANIZATION}' WHERE key = 'unit_leader'`, /RF_ROLE_SYSTEM_PROTECTED/);
  await sqlRejects(`UPDATE "Role" SET key = 'renamed' WHERE key = 'viewer'`, /RF_ROLE_SYSTEM_PROTECTED/);
  await sqlRejects(
    `INSERT INTO "Role" (id, key, "nameAr", "grantsAll", "scopeTypes", "updatedAt") VALUES ($1, 'sneaky_all', 'x', true, '{ORGANIZATION}', CURRENT_TIMESTAMP)`,
    /Role_grants_all_system_only/,
    randomUUID(),
  );
  await sqlRejects(`INSERT INTO "RolePermission" ("roleId", permission) VALUES ('role_viewer', 'Members Read!')`, /RolePermission_format/);

  // A well-formed permission the catalog doesn't know grants nothing.
  const role = await createRole(admin, { nameAr: "دور فارغ", scopeTypes: ["ORGANIZATION"], permissions: [] });
  await prisma.$executeRawUnsafe(`INSERT INTO "RolePermission" ("roleId", permission) VALUES ($1, 'members.everything')`, role.id);
  await grantRole(admin, { userId: user.id, roleId: role.id, scopeType: "ORGANIZATION" });
  for (const p of PERMISSIONS) assert.equal(await userCan(prisma, user.id, p, { kind: "organization" }), false, p);

  // Until the Admin table is dropped, the previous release's password and logout changes reach User.
  await prisma.admin.create({ data: { id: user.id, username: `legacy-${user.id}`, passwordHash: "old", sessionVersion: 3 } });
  await prisma.admin.update({ where: { id: user.id }, data: { passwordHash: "changed-by-old-release", sessionVersion: 4 } });
  const mirrored = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  assert.equal(mirrored.passwordHash, "changed-by-old-release");
  assert.equal(mirrored.sessionVersion, 4);
});

test("the shipped roles match 04-authorization §6 and the catalog", async () => {
  const roles = new Map((await listRoles(admin)).filter((r) => r.isSystem).map((r) => [r.key, r]));
  assert.deepEqual(
    [...roles.keys()].sort(),
    [
      "deputy_troop_leader",
      "group_leader",
      "group_quartermaster",
      "group_secretary",
      "group_treasurer",
      "health_officer",
      "office_holder",
      "registry_officer",
      "site_editor",
      "system_admin",
      "training_leader",
      "troop_council_member",
      "troop_leader",
      "troop_quartermaster",
      "troop_secretary",
      "troop_treasurer",
      "unit_admin",
      "unit_assistant",
      "unit_council_member",
      "unit_leader",
      "unit_quartermaster",
      "unit_secretary",
      "unit_treasurer",
      "viewer",
    ],
  );
  // No office of the troop matches these two (D115, question 7), and there is no system administrator (D126):
  // kept for their history, not granted again.
  assert.deepEqual([...roles.values()].filter((r) => r.retiredAt).map((r) => r.key).sort(), ["health_officer", "registry_officer", "system_admin"]);
  assert.ok(!roles.get("system_admin")!.nameAr.includes("مدير النظام"));
  for (const role of roles.values()) {
    for (const p of role.permissions) assert.ok(isPermission(p), `${role.key}: ${p}`);
    assert.equal(role.grantsAll, role.key === "system_admin");
  }
  const get = (key: string) => roles.get(key)!;
  const withProtected = [...roles.values()].filter((r) => r.permissions.some(isProtected)).map((r) => r.key).sort();
  // The unit and group secretaries read their members' health data too (the user, 2026-12-11; D104).
  assert.deepEqual(withProtected, [
    "group_secretary",
    "health_officer",
    "system_admin",
    "troop_leader",
    "troop_secretary",
    "unit_leader",
    "unit_secretary",
  ]);
  assert.deepEqual(get("system_admin").permissions, ["roles.grant.health"]);
  // Everything except the protected permissions and what is the secretariat's: the scouting records
  // (2026-12-08), the activities and the attendance (increment 7a, D100), the members' badges (8b, D108),
  // processing join applications (9a, D109: the troop leader keeps reading them), keeping the letters (12b1, D118: the
  // troop leader reads every register) and writing the minutes (12b2, D119; nobody approves them, D120); and the training leader's: courses.write (D115);
  // and the treasurers': keeping a fund's book and the audit (12c1, D121: the troop leader reads every fund); and the
  // quartermasters': keeping a store (12d, D124: the troop leader reads every store).
  const secretariat = new Set([
    "records.write",
    "courses.write",
    "activities.manage",
    "attendance.record",
    "badges.manage",
    "applications.process",
    "letters.manage",
    "meetings.manage",
    "funds.manage",
    "funds.audit",
    "equipment.manage",
  ]);
  // The troop leader grants the health roles too, until health stops being protected (14b; D126).
  assert.deepEqual(
    [...get("troop_leader").permissions].sort(),
    [...PERMISSIONS.filter((p) => !isProtected(p) && !secretariat.has(p)), "roles.grant.health"].sort(),
  );
  // The activities are created by the secretaries (troop, unit, group); attendance is taken by them too, the troop's when needed (D131).
  assert.deepEqual(
    [...roles.values()].filter((r) => r.permissions.includes("activities.manage")).map((r) => r.key).sort(),
    ["group_secretary", "troop_secretary", "unit_secretary"],
  );
  assert.deepEqual(
    [...roles.values()].filter((r) => r.permissions.includes("attendance.record")).map((r) => r.key).sort(),
    ["group_secretary", "troop_secretary", "unit_secretary"],
  );
  // ...and they open their members' files: general, personal (emergency contacts included) and health (D104).
  // Health data is edited by the troop secretary (D115, question 8) — and by whoever still holds the retired role.
  assert.deepEqual(
    [...roles.values()].filter((r) => r.permissions.includes("members.health.write")).map((r) => r.key).sort(),
    ["health_officer", "troop_secretary"],
  );
  // The leader of each level sets what its offices may do (D115, question 9).
  assert.deepEqual(
    [...roles.values()].filter((r) => r.permissions.includes("offices.manage")).map((r) => r.key).sort(),
    ["group_leader", "troop_leader", "unit_leader"],
  );
  // The letters (12b1, D115 question 11, D118): each level's secretary keeps its register; its leader and its offices
  // read it; the troop leader, the deputy and the troop's secretary read every level's, a unit's leader and secretary their groups' (D120).
  const holding = (p: string) => [...roles.values()].filter((r) => r.permissions.includes(p)).map((r) => r.key).sort();
  assert.deepEqual(holding("letters.manage"), ["group_secretary", "troop_secretary", "unit_secretary"]);
  assert.deepEqual(holding("letters.oversee"), ["deputy_troop_leader", "troop_leader", "troop_secretary", "unit_leader", "unit_secretary"]);
  assert.deepEqual(holding("letters.read"), [
    "deputy_troop_leader",
    ...["leader", "quartermaster", "secretary", "treasurer"].flatMap((o) => ["group", "troop", "unit"].map((level) => `${level}_${o}`)),
  ].sort());
  // The minutes (12b2, D115 questions 10 and 12, D119): written and closed by each body's secretary, read by those who
  // sit in it, and every body's by the troop leader, the deputy and the troop's secretary. Nobody approves them (D120).
  assert.deepEqual(holding("meetings.manage"), ["group_secretary", "troop_secretary", "unit_secretary"]);
  assert.deepEqual(holding("meetings.approve"), []);
  assert.deepEqual(holding("meetings.oversee"), holding("letters.oversee"));
  assert.deepEqual(holding("meetings.read"), [...holding("letters.read"), "training_leader", "troop_council_member", "unit_assistant", "unit_council_member"].sort());
  // The funds (12c1, D115 question 17, D121): each level's treasurer keeps its fund; its leader and treasurer read it; the
  // troop leader, the deputy and the troop's treasurer read every level's, a unit's leader its groups' (D131); the troop's
  // treasurer alone audits. No other office.
  assert.deepEqual(holding("funds.manage"), ["group_treasurer", "troop_treasurer", "unit_treasurer"]);
  assert.deepEqual(holding("funds.audit"), ["troop_treasurer"]);
  assert.deepEqual(holding("funds.oversee"), ["deputy_troop_leader", "troop_leader", "troop_treasurer", "unit_leader"]);
  assert.deepEqual(holding("funds.read"), ["deputy_troop_leader", "group_leader", "group_treasurer", "troop_leader", "troop_treasurer", "unit_leader", "unit_treasurer"]);
  // The stores (12d, D115 question 18, D124), as the funds: each level's quartermaster keeps its store; its leader and
  // quartermaster read it; the troop leader, the deputy and the troop's quartermaster read every level's. No other office.
  assert.deepEqual(holding("equipment.manage"), ["group_quartermaster", "troop_quartermaster", "unit_quartermaster"]);
  assert.deepEqual(holding("equipment.oversee"), ["deputy_troop_leader", "troop_leader", "troop_quartermaster", "unit_leader"]);
  assert.deepEqual(holding("equipment.read"), [
    "deputy_troop_leader",
    "group_leader",
    "group_quartermaster",
    "troop_leader",
    "troop_quartermaster",
    "unit_leader",
    "unit_quartermaster",
  ]);
  // The new offices start with what 12-offices.md §10 says, and nothing more.
  const starts: Record<string, string[]> = {
    deputy_troop_leader: [
      "applications.read",
      "dashboard.view",
      "equipment.oversee",
      "equipment.read",
      "funds.oversee",
      "funds.read",
      "letters.oversee",
      "letters.read",
      "meetings.oversee",
      "meetings.read",
      "members.former.read",
      "members.personal.read",
      "members.read",
      "members.restricted.read",
      "reports.view",
    ],
    training_leader: ["courses.write", "dashboard.view", "meetings.read", "members.read"],
    unit_assistant: ["dashboard.view", "meetings.read", "members.personal.read", "members.read"],
    office_holder: ["dashboard.view"],
    ...Object.fromEntries(["troop_council_member", "unit_council_member"].map((key) => [key, ["dashboard.view", "meetings.read"]])),
    ...Object.fromEntries(
      ["unit_quartermaster", "group_quartermaster"].map((key) => [key, ["dashboard.view", "equipment.manage", "equipment.read", "letters.read", "meetings.read"]]),
    ),
    troop_quartermaster: ["dashboard.view", "equipment.manage", "equipment.oversee", "equipment.read", "letters.read", "meetings.read"],
    ...Object.fromEntries(
      ["unit_treasurer", "group_treasurer"].map((key) => [key, ["dashboard.view", "funds.manage", "funds.read", "letters.read", "meetings.read"]]),
    ),
    troop_treasurer: ["dashboard.view", "funds.audit", "funds.manage", "funds.oversee", "funds.read", "letters.read", "meetings.read"],
  };
  for (const [key, permissions] of Object.entries(starts)) assert.deepEqual([...get(key).permissions].sort(), permissions, key);
  const secretaryOfUnitOrGroup = [
    "activities.manage",
    "attendance.record",
    "letters.manage",
    "letters.read",
    "meetings.manage",
    "meetings.read",
    "members.health.read",
    "members.personal.read",
    "members.read",
  ];
  // A unit's secretary alone also proposes health edits, while the troop secretary's setting allows it (D115 question 8, D117), reads its groups' letters and minutes (D120),
  // and places the unit's members in its groups (D131). Both see their level's reports and download its lists (D131).
  const reportsAndLists = ["dashboard.view", "members.export", "reports.view"];
  assert.deepEqual(
    [...get("unit_secretary").permissions].sort(),
    [...secretaryOfUnitOrGroup, ...reportsAndLists, "letters.oversee", "meetings.oversee", "members.health.propose", "placement.manage"].sort(),
  );
  assert.deepEqual([...roles.values()].filter((r) => r.permissions.includes("members.health.propose")).map((r) => r.key), ["unit_secretary"]);
  assert.deepEqual([...get("group_secretary").permissions].sort(), [...secretaryOfUnitOrGroup, ...reportsAndLists].sort());
  // Accounts are the troop secretary's, and the troop leader's (D127); a unit's leader makes its groups (D131).
  assert.deepEqual(holding("users.manage"), ["troop_leader", "troop_secretary"]);
  assert.deepEqual(holding("groups.manage"), ["troop_leader", "unit_leader"]);
  assert.deepEqual(holding("members.export"), ["group_leader", "group_secretary", "registry_officer", "troop_leader", "troop_secretary", "unit_leader", "unit_secretary"]);
  assert.deepEqual(get("unit_secretary").scopeTypes, ["UNIT"]);
  assert.deepEqual(get("group_secretary").scopeTypes, ["GROUP"]);
  assert.deepEqual(
    [...roles.values()].filter((r) => r.permissions.includes("records.write")).map((r) => r.key).sort(),
    ["registry_officer", "troop_secretary"],
  );
  // Only the troop secretary gives badges, as shipped; the troop leader may add the unit leaders or secretaries (D108, D126).
  assert.deepEqual(
    [...roles.values()].filter((r) => r.permissions.includes("badges.manage")).map((r) => r.key),
    ["troop_secretary"],
  );
  // Join applications (9a, D109): the troop secretary processes them, the troop leader and their deputy (D115) read them.
  assert.deepEqual(
    [...roles.values()].filter((r) => r.permissions.includes("applications.process")).map((r) => r.key),
    ["troop_secretary"],
  );
  assert.deepEqual(
    [...roles.values()].filter((r) => r.permissions.includes("applications.read")).map((r) => r.key).sort(),
    ["deputy_troop_leader", "troop_leader", "troop_secretary"],
  );
  assert.ok(get("unit_leader").permissions.includes("members.health.read"));
  assert.ok(get("unit_leader").permissions.includes("members.personal.read"), "emergency contacts (question 11)");
  assert.deepEqual(get("unit_leader").scopeTypes, ["UNIT"]);
  assert.deepEqual(get("group_leader").scopeTypes, ["GROUP"]);
  const officerSet = new Set(get("registry_officer").permissions);
  assert.ok(!officerSet.has("members.former.read"), "question 13: not the registry officer");
  const secretarySet = new Set(get("troop_secretary").permissions);
  for (const p of officerSet) assert.ok(secretarySet.has(p), `secretary has the officer's ${p}`);
  assert.deepEqual(
    [...secretarySet].filter((p) => !officerSet.has(p)).sort(),
    [
      "activities.manage",
      "applications.process",
      "applications.read",
      // Attendance anywhere, when needed (D131).
      "attendance.record",
      "badges.manage",
      "letters.manage",
      "letters.oversee",
      "letters.read",
      "meetings.manage",
      "meetings.oversee",
      "meetings.read",
      "members.former.manage",
      "members.former.read",
      "members.health.read",
      // Editing health data (D115, question 8).
      "members.health.write",
      // Downloading the statistics and reports (10a, D111 question 6).
      "reports.export",
      // The accounts (D127).
      "users.manage",
    ],
  );
  // Reports are downloaded by the troop leader and the troop secretary (D111).
  assert.deepEqual(
    [...roles.values()].filter((r) => r.permissions.includes("reports.export")).map((r) => r.key).sort(),
    ["troop_leader", "troop_secretary"],
  );
});
