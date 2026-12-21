import { test } from "node:test";
import assert from "node:assert/strict";
import {
  evaluate,
  isCheckable,
  isPermission,
  memberScopeWhere,
  PERMISSIONS,
  type Grant,
  type Grants,
  type Permission,
  type ResolvedTarget,
  type ScopeRef,
} from "@/modules/access";

// The authorization decision on resolved targets (04-authorization §3–5).
// The database side (resolving members, lists, grants) is in
// tests/integration/authorization.int.ts.

let n = 0;
function grant(scope: ScopeRef, permissions: Permission[], grantsAll = false): Grant {
  n++;
  return { assignmentId: `ra${n}`, roleId: `r${n}`, roleKey: `role${n}`, grantsAll, permissions: new Set(permissions), scope };
}
const user = (...grants: Grant[]): Grants => ({ userId: "u", grants });
const ORG: ScopeRef = { type: "ORGANIZATION" };
const UNIT_A: ScopeRef = { type: "UNIT", unitId: "unitA" };
const GROUP_A1: ScopeRef = { type: "GROUP", groupId: "gA1" };

const org: ResolvedTarget = { kind: "organization" };
const unitA: ResolvedTarget = { kind: "unit", unitId: "unitA" };
const unitB: ResolvedTarget = { kind: "unit", unitId: "unitB" };
const groupA1: ResolvedTarget = { kind: "group", unitId: "unitA", groupId: "gA1" };
const groupA2: ResolvedTarget = { kind: "group", unitId: "unitA", groupId: "gA2" };
const groupB1: ResolvedTarget = { kind: "group", unitId: "unitB", groupId: "gB1" };
const member = (over: Partial<Extract<ResolvedTarget, { kind: "member" }>> = {}): ResolvedTarget => ({
  kind: "member",
  ended: false,
  unitId: null,
  groupIds: [],
  formerUnitIds: [],
  leftUnitIds: [],
  leftGroupIds: [],
  ...over,
});
const inA1 = member({ unitId: "unitA", groupIds: ["gA1"] });
const inA2 = member({ unitId: "unitA", groupIds: ["gA2"] });
const inB1 = member({ unitId: "unitB", groupIds: ["gB1"] });
const unplaced = member();
// Left unit A (and its group A1) when the membership ended; the troop opened the departure, or not.
const formerOfA = member({ ended: true, leftUnitIds: ["unitA"], leftGroupIds: ["gA1"] });
const formerOfAOpen = member({ ended: true, formerUnitIds: ["unitA"], leftUnitIds: ["unitA"], leftGroupIds: ["gA1"] });
// Moved from unit A (group A1) to unit B: still a member, now unit B's.
const movedToB = member({ unitId: "unitB", groupIds: ["gB1"], leftUnitIds: ["unitA"], leftGroupIds: ["gA1"] });

test("deny by default: no grants, no access, anywhere", () => {
  for (const target of [org, unitA, groupA1, inA1, unplaced, formerOfA]) {
    assert.equal(evaluate(user(), "members.read", target), false);
  }
});

test("an unknown permission is refused even for 'all permissions'", () => {
  const admin = user(grant(ORG, [], true));
  assert.equal(isPermission("members.everything"), false);
  assert.equal(evaluate(admin, "members.everything" as Permission, org), false);
  assert.equal(memberScopeWhere(admin, "members.everything" as Permission), null);
});

test("'all permissions' includes every permission of the catalog, health with them (14b)", () => {
  const admin = user(grant(ORG, [], true));
  for (const p of PERMISSIONS) assert.equal(evaluate(admin, p, org), true, p);
  assert.equal(evaluate(admin, "members.health.read", inA1), true);
  assert.equal(evaluate(admin, "members.health.write", inA1), true);
});

test("health follows the member's file: read with members.read, written with members.personal.write (D132)", () => {
  const reader = user(grant(UNIT_A, ["members.read"]));
  assert.equal(evaluate(reader, "members.health.read", inA1), true);
  assert.equal(evaluate(reader, "members.health.write", inA1), false);
  assert.equal(evaluate(reader, "members.health.read", inB1), false, "only where the file opens");
  const writer = user(grant(ORG, ["members.read", "members.personal.read", "members.personal.write"]));
  assert.equal(evaluate(writer, "members.health.write", inB1), true);
  // Never granted: the two are checked, not stored.
  assert.equal(isPermission("members.health.read"), false);
  assert.equal(isCheckable("members.health.read"), true);
  assert.equal(evaluate(user(grant(ORG, ["members.health.read" as Permission])), "members.health.read", inA1), false, "a stored health permission grants nothing");
});

test("the permissions 14b removed are out of the catalog (D132, D134)", () => {
  for (const p of ["members.health.propose", "members.export.health", "roles.grant.health", "members.verify", "documents.verify", "documents.purge"]) {
    assert.equal(isPermission(p), false, p);
    assert.equal(isCheckable(p), false, p);
  }
});

test("a unit grant covers its unit, its groups and its current members, nothing else", () => {
  const leader = user(grant(UNIT_A, ["members.read", "placement.manage"]));
  assert.equal(evaluate(leader, "members.read", unitA), true);
  assert.equal(evaluate(leader, "members.read", groupA1), true);
  assert.equal(evaluate(leader, "members.read", groupA2), true);
  assert.equal(evaluate(leader, "members.read", inA1), true);
  assert.equal(evaluate(leader, "members.read", inA2), true);

  assert.equal(evaluate(leader, "members.read", unitB), false);
  assert.equal(evaluate(leader, "members.read", groupB1), false);
  assert.equal(evaluate(leader, "members.read", inB1), false);
  assert.equal(evaluate(leader, "members.read", unplaced), false);
  assert.equal(evaluate(leader, "members.read", formerOfA), false);
  assert.equal(evaluate(leader, "members.read", org), false);
  assert.equal(evaluate(leader, "members.write", inA1), false, "only the permissions of the role");
});

test("a group grant covers its group and its current members, not the unit or sibling groups", () => {
  const groupLeader = user(grant(GROUP_A1, ["members.read"]));
  assert.equal(evaluate(groupLeader, "members.read", groupA1), true);
  assert.equal(evaluate(groupLeader, "members.read", inA1), true);
  assert.equal(evaluate(groupLeader, "members.read", groupA2), false);
  assert.equal(evaluate(groupLeader, "members.read", inA2), false);
  assert.equal(evaluate(groupLeader, "members.read", unitA), false);
  assert.equal(evaluate(groupLeader, "members.read", inB1), false);
  // A member in two groups is covered through either.
  assert.equal(evaluate(groupLeader, "members.read", member({ unitId: "unitA", groupIds: ["gA2", "gA1"] })), true);
});

test("a troop grant covers every current member, including those without a unit", () => {
  const officer = user(grant(ORG, ["members.read"]));
  for (const target of [org, unitA, groupB1, inA1, inB1, unplaced]) {
    assert.equal(evaluate(officer, "members.read", target), true);
  }
});

test("former members: troop level with members.former.read only (question 13)", () => {
  const officer = user(grant(ORG, ["members.read", "members.status"]));
  assert.equal(evaluate(officer, "members.read", formerOfA), false, "the registry officer alone doesn't see them");
  const secretary = user(grant(ORG, ["members.read", "members.status", "members.former.read"]));
  assert.equal(evaluate(secretary, "members.read", formerOfA), true);
  assert.equal(evaluate(secretary, "members.status", formerOfA), true, "re-admission is possible for them");
  assert.equal(evaluate(secretary, "members.health.read", formerOfA), true, "the troop's file, health with it");
});

test("a unit's or a group's leader reads those who left it, never their health nor changes (D133)", () => {
  const unitLeader = user(grant(UNIT_A, ["members.read", "members.personal.read", "members.personal.write", "members.former.read", "members.write"]));
  const groupLeader = user(grant(GROUP_A1, ["members.read", "members.former.read"]));
  for (const target of [formerOfA, movedToB]) {
    assert.equal(evaluate(unitLeader, "members.read", target), true);
    assert.equal(evaluate(unitLeader, "members.personal.read", target), true);
    assert.equal(evaluate(unitLeader, "members.health.read", target), false, "never health");
    assert.equal(evaluate(unitLeader, "members.write", target), false, "never changes");
    assert.equal(evaluate(unitLeader, "members.health.write", target), false);
    assert.equal(evaluate(groupLeader, "members.read", target), true);
    assert.equal(evaluate(groupLeader, "members.health.read", target), false);
  }
  // Without members.former.read, or for another unit or group, nothing.
  assert.equal(evaluate(user(grant(UNIT_A, ["members.read"])), "members.read", formerOfA), false);
  assert.equal(evaluate(user(grant({ type: "UNIT", unitId: "unitB" }, ["members.read", "members.former.read"])), "members.read", formerOfA), false);
  assert.equal(evaluate(user(grant({ type: "GROUP", groupId: "gA2" }, ["members.read", "members.former.read"])), "members.read", formerOfA), false);
  // members.former.read with a permission the leader doesn't hold there gives nothing.
  assert.equal(evaluate(user(grant(UNIT_A, ["members.former.read"])), "members.read", formerOfA), false);
  // Unit B's leader has the moved member as their own, health included.
  assert.equal(evaluate(user(grant({ type: "UNIT", unitId: "unitB" }, ["members.read"])), "members.health.read", movedToB), true);
});

test("a unit the troop allowed to keep seeing a departed member may read them, nothing more", () => {
  const leader = user(grant(UNIT_A, ["members.read", "members.personal.read", "members.write", "members.status"]));
  for (const target of [formerOfAOpen, member({ unitId: "unitB", formerUnitIds: ["unitA"] })]) {
    assert.equal(evaluate(leader, "members.read", target), true);
    assert.equal(evaluate(leader, "members.personal.read", target), true);
    assert.equal(evaluate(leader, "members.health.read", target), false, "never health");
    assert.equal(evaluate(leader, "members.write", target), false, "never changes");
    assert.equal(evaluate(leader, "members.status", target), false);
  }
  const otherUnit = user(grant({ type: "UNIT", unitId: "unitB" }, ["members.read"]));
  assert.equal(evaluate(otherUnit, "members.read", formerOfAOpen), false);
});

test("memberScopeWhere follows the same rules as evaluate", () => {
  assert.equal(memberScopeWhere(user(), "members.read"), null);
  assert.deepEqual(memberScopeWhere(user(grant(ORG, ["members.read"])), "members.read"), { membershipStatus: { not: "ENDED" } });
  assert.deepEqual(memberScopeWhere(user(grant(ORG, ["members.read", "members.former.read"])), "members.read"), {});
  assert.deepEqual(memberScopeWhere(user(grant(ORG, [], true)), "members.read"), {}, "all permissions include former members");
  assert.deepEqual(memberScopeWhere(user(grant(ORG, [], true)), "members.health.read"), {}, "health goes with the file");
  const where = memberScopeWhere(user(grant(UNIT_A, ["members.read"]), grant(GROUP_A1, ["members.read"])), "members.read");
  const unitNow = { membershipStatus: { not: "ENDED" }, unitMemberships: { some: { endDate: null, unitId: { in: ["unitA"] } } } };
  const groupNow = { membershipStatus: { not: "ENDED" }, groupMemberships: { some: { endDate: null, groupId: { in: ["gA1"] } } } };
  const opened = { unitMemberships: { some: { endDate: { not: null }, formerUnitMayView: true, unitId: { in: ["unitA"] } } } };
  assert.deepEqual(where, { OR: [unitNow, groupNow, opened] });
  // The leaders with members.former.read: those who left their unit or group (D133); never for health.
  const leaders = user(grant(UNIT_A, ["members.read", "members.former.read"]), grant(GROUP_A1, ["members.read", "members.former.read"]));
  assert.deepEqual(memberScopeWhere(leaders, "members.read"), {
    OR: [
      unitNow,
      groupNow,
      opened,
      { unitMemberships: { some: { endDate: { not: null }, unitId: { in: ["unitA"] } } } },
      { groupMemberships: { some: { endDate: { not: null }, groupId: { in: ["gA1"] } } } },
    ],
  });
  assert.deepEqual(memberScopeWhere(leaders, "members.health.read"), { OR: [unitNow, groupNow] });
  // `current`: only the members the reader has now («السابقون» are the rest).
  assert.deepEqual(memberScopeWhere(leaders, "members.read", { current: true }), { OR: [unitNow, groupNow] });
  assert.deepEqual(memberScopeWhere(user(grant(ORG, ["members.read", "members.former.read"])), "members.read", { current: true }), {
    membershipStatus: { not: "ENDED" },
  });
});
