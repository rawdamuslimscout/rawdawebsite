import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import {
  createActivity,
  createGroup,
  createMember,
  getHealthSheet,
  getMemberHealthScreen,
  joinGroup,
  placeInUnit,
  updateHealthProfile,
  type Actor,
} from "@/modules/registry";
import { beirutToday } from "@/modules/registry/activities";
import { createOrg, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// Health goes with the member's file (14b, D132, the user's choice): whoever
// opens the file reads its health data; whoever edits its personal data edits
// its health data. No permission of its own, no proposals waiting for the
// troop secretary. Every read of the health page is still logged.

const today = beirutToday().toISOString().slice(0, 10);

let org: Org;
let admin: Actor; // system administrator: everything
let secretary: Actor; // troop secretary: reads and edits every file
let secretary2: Actor;
let unitAdminA: Actor; // edits scouts A's files
let secA: Actor; // scouts A's secretary: reads, edits nothing of the file
let groupLeaderA: Actor; // reads the group's members' files
let unitLeaderB: Actor; // another unit
let groupA: { id: string };

async function member(name: string, unitId = org.scoutsA.id) {
  const m = await createMember(admin, { fullName: name, dateOfBirth: "2011-04-04" });
  await placeInUnit(admin, { memberId: m.id, unitId, startDate: "2026-01-10" });
  return m.id;
}
const stored = (memberId: string) => prisma.memberHealthProfile.findUnique({ where: { memberId } });
const seenOf = async (memberId: string) => (await stored(memberId))?.updatedAt.toISOString() ?? "";

before(async () => {
  org = await createOrg("hfile");
  admin = org.actor;
  groupA = await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة النسر" });
  secretary = (await userWith("hf-ts", { role: "troop_secretary", org: true })).actor;
  secretary2 = (await userWith("hf-ts2", { role: "troop_secretary", org: true })).actor;
  unitAdminA = (await userWith("hf-ua", { role: "unit_admin", unitId: org.scoutsA.id })).actor;
  secA = (await userWith("hf-sa", { role: "unit_secretary", unitId: org.scoutsA.id })).actor;
  groupLeaderA = (await userWith("hf-gl", { role: "group_leader", groupId: groupA.id })).actor;
  unitLeaderB = (await userWith("hf-ulb", { role: "unit_leader", unitId: org.scoutsB.id })).actor;
});
after(async () => {
  await prisma.$disconnect();
});

test("whoever opens the file reads its health data; whoever edits its personal data edits it", async () => {
  const m = await member("صحة");
  await joinGroup(admin, { memberId: m, groupId: groupA.id, startDate: "2026-01-15" });
  await updateHealthProfile(unitAdminA, { memberId: m, bloodType: "A_POS", medicationAllergies: "YES", medicationAllergiesDetails: "البنسلين" });
  await updateHealthProfile(admin, { memberId: m, polioVaccine: "YES" });

  for (const [who, actor, edit] of [
    ["system administrator", admin, true],
    ["troop secretary", secretary, true],
    ["unit administrator", unitAdminA, true],
    ["unit secretary", secA, false],
    ["group leader", groupLeaderA, false],
  ] as const) {
    const screen = await getMemberHealthScreen(actor, m);
    assert.equal(screen.health?.medicationAllergiesDetails, "البنسلين", who);
    assert.equal(screen.can.edit, edit, who);
  }
  // Reading is logged, whoever reads.
  assert.ok(await prisma.auditLog.findFirst({ where: { action: "member.health.read", targetId: m, adminId: groupLeaderA.userId } }));

  // Those who don't edit the file are refused, and nothing waits for anyone.
  await rejectsWith(updateHealthProfile(secA, { memberId: m, bloodType: "B_POS" }), "FORBIDDEN");
  await rejectsWith(updateHealthProfile(groupLeaderA, { memberId: m, bloodType: "B_POS" }), "FORBIDDEN");
  assert.equal((await stored(m))?.bloodType, "A_POS");
  assert.equal(await prisma.healthChangeRequest.count({ where: { memberId: m } }), 0);

  // Another unit's leader doesn't open the file, so not its health data either.
  await rejectsWith(getMemberHealthScreen(unitLeaderB, m), "FORBIDDEN");
});

test("an activity's health sheet: for whoever reads its members' files, nothing marked as waiting", async () => {
  const m = await member("ورقة");
  await updateHealthProfile(secretary, { memberId: m, medicationAllergies: "NO" });
  const type = await prisma.scoutingActivityType.findFirstOrThrow({ where: { isActive: true } });
  const activity = await createActivity(secA, { title: "مخيّم", typeId: type.id, level: "UNIT", unitId: org.scoutsA.id, startDate: today });
  const { lines } = await getHealthSheet(secA, activity.id, today);
  const line = lines.find((l) => l.memberId === m)!;
  assert.equal(line.medicationAllergies?.text, "لا");
  assert.ok(!("waiting" in line));
});

test("a direct change refused when the answers moved since the page was opened", async () => {
  const m = await member("مباشر");
  await updateHealthProfile(secretary, { memberId: m, seen: "", bloodType: "A_POS" });
  await rejectsWith(updateHealthProfile(secretary2, { memberId: m, seen: "", bloodType: "B_POS" }), "HEALTH_STALE");
  await updateHealthProfile(secretary2, { memberId: m, seen: await seenOf(m), bloodType: "B_POS" });
  assert.equal((await stored(m))?.bloodType, "B_POS");
});

test("what was kept of the proposals stays: the setting is append-only, turned off", async () => {
  const settings = await prisma.healthSettings.findMany();
  assert.ok(settings.every((s) => !s.unitSecretariesPropose));
  await sqlRejects(`DELETE FROM "HealthSettings"`, /RF_APPEND_ONLY/);
});
