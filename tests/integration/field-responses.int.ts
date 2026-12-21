import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import {
  clearFieldResponse,
  createGroup,
  createMember,
  getFieldResponses,
  joinGroup,
  placeInUnit,
  setFieldResponse,
  updatePersonalDetails,
  type Actor,
} from "@/modules/registry";
import { createOrg, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// Explicit answers («غير معروف / لا ينطبق», increment 4c, D56): given since 14b
// on the member's edit page (D134), the verification workflow being gone. The
// page lists the required fields without a value that accept such an answer and
// that the reader may edit.

let org: Org;
let admin: Actor; // system_admin
let mA: string;
let unitAdminA: Actor; // writes general and personal data (unit A)
let unitLeaderA: Actor; // reads; writes nothing of the file
let groupLeaderA1: Actor; // reads the file of the group's members
let registry: Actor; // writes personal and restricted data, the troop over

async function member(name: string, groupId?: string) {
  const m = await createMember(admin, { fullName: name, gender: "MALE", dateOfBirth: "2010-04-02" });
  await placeInUnit(admin, { memberId: m.id, unitId: org.scoutsA.id, startDate: "2026-01-10" });
  if (groupId) await joinGroup(admin, { memberId: m.id, groupId, startDate: "2026-01-15" });
  return m.id;
}

const keysOf = async (actor: Actor, memberId: string) => (await getFieldResponses(actor, memberId)).map((f) => f.key);
const fieldOf = async (actor: Actor, memberId: string, key: string) => (await getFieldResponses(actor, memberId)).find((f) => f.key === key);
const lastEditor = async (memberId: string, key: string) =>
  (await prisma.sectionState.findUnique({ where: { memberId_sectionKey: { memberId, sectionKey: key } } }))?.lastEditedById ?? null;

before(async () => {
  org = await createOrg("p14b-fr");
  admin = org.actor;
  const gA1 = await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة الصقور" });
  mA = await member("رامي أ", gA1.id);
  unitAdminA = (await userWith("ua14b", { role: "unit_admin", unitId: org.scoutsA.id })).actor;
  unitLeaderA = (await userWith("ul14bfr", { role: "unit_leader", unitId: org.scoutsA.id })).actor;
  groupLeaderA1 = (await userWith("gl14bfr", { role: "group_leader", groupId: gA1.id })).actor;
  registry = (await userWith("ro14b", { role: "registry_officer", org: true })).actor;
});
after(async () => {
  await prisma.$disconnect();
});

test("the edit page lists the required fields without a value that the reader may edit and answer", async () => {
  const personal = ["member.placeOfBirth", "member.email", "family.fatherPhone", "family.motherMaidenName", "family.motherPhone"];
  const restricted = ["member.nationality", "member.civilRegistryNumber", "member.civilRegistryPlace"];
  const forRegistry = await getFieldResponses(registry, mA);
  assert.deepEqual(forRegistry.map((f) => f.key), [...personal, ...restricted]);
  assert.ok(forRegistry.every((f) => f.state === "missing" && f.section === "المعلومات الشخصية"));
  // Each field offers only the answers it accepts: the place of birth is never «لا ينطبق».
  assert.deepEqual(forRegistry.find((f) => f.key === "member.placeOfBirth")!.responses, ["UNKNOWN"]);
  assert.deepEqual(forRegistry.find((f) => f.key === "member.email")!.responses, ["UNKNOWN", "NOT_APPLICABLE"]);
  // Fields with a value (name, birth date, gender) and fields that take no such answer are not listed.
  assert.ok(!forRegistry.some((f) => ["member.fullName", "member.dateOfBirth", "member.gender", "member.maritalStatus"].includes(f.key)));
  // Whoever edits only personal data answers only those; who edits nothing of the file has nothing to answer.
  assert.deepEqual(await keysOf(unitAdminA, mA), personal);
  assert.deepEqual(await keysOf(unitLeaderA, mA), []);
  assert.deepEqual(await keysOf(groupLeaderA1, mA), []);
  assert.deepEqual(await keysOf(admin, mA), [...personal, ...restricted]);
  // «لا يوجد رقم» answers the personal phone: it isn't asked again.
  await updatePersonalDetails(unitAdminA, { memberId: mA, personalPhoneSource: "NONE" });
  assert.ok(!(await keysOf(registry, mA)).includes("member.personalPhone"));
});

test("explicit answers: «unknown / not applicable» per field, with its class's write permission; a value clears them", async () => {
  await setFieldResponse(unitAdminA, { memberId: mA, fieldKey: "member.email", state: "NOT_APPLICABLE" });
  assert.equal(await lastEditor(mA, "personal"), unitAdminA.userId, "an explicit answer is an edit of its section");
  await rejectsWith(setFieldResponse(unitAdminA, { memberId: mA, fieldKey: "member.civilRegistryNumber", state: "NOT_APPLICABLE" }), "FORBIDDEN");
  await setFieldResponse(registry, { memberId: mA, fieldKey: "member.civilRegistryNumber", state: "NOT_APPLICABLE", originalValue: "N.A." });
  await rejectsWith(setFieldResponse(registry, { memberId: mA, fieldKey: "member.maritalStatus", state: "UNKNOWN" }), "RESPONSE_NOT_ALLOWED");
  await rejectsWith(setFieldResponse(registry, { memberId: mA, fieldKey: "member.dateOfBirth", state: "NOT_APPLICABLE" }), "RESPONSE_NOT_ALLOWED");
  await rejectsWith(setFieldResponse(registry, { memberId: mA, fieldKey: "member.fullName", state: "UNKNOWN" }), "RESPONSE_NOT_ALLOWED");
  await rejectsWith(setFieldResponse(registry, { memberId: mA, fieldKey: "member.dateOfBirth", state: "UNKNOWN" }), "FIELD_HAS_VALUE");
  await rejectsWith(setFieldResponse(groupLeaderA1, { memberId: mA, fieldKey: "member.email", state: "UNKNOWN" }), "FORBIDDEN");
  await rejectsWith(setFieldResponse(unitLeaderA, { memberId: mA, fieldKey: "member.email", state: "UNKNOWN" }), "FORBIDDEN");

  const civil = (await fieldOf(registry, mA, "member.civilRegistryNumber"))!;
  assert.equal(civil.state, "NOT_APPLICABLE");
  assert.equal(civil.originalValue, "N.A.");
  assert.equal((await fieldOf(registry, mA, "member.email"))!.state, "NOT_APPLICABLE");
  const entry = await prisma.auditLog.findFirstOrThrow({ where: { action: "member.field_response.set", targetId: mA }, orderBy: { createdAt: "desc" } });
  assert.match(entry.meta, /member\.civilRegistryNumber/);
  assert.ok(!entry.meta.includes("N.A."), "the audit log names the field, not the text");

  // Entering a value supersedes the explicit answer, and the field leaves the list.
  await updatePersonalDetails(unitAdminA, { memberId: mA, email: "rami@example.com" });
  assert.equal(await prisma.memberFieldResponse.count({ where: { memberId: mA, fieldKey: "member.email" } }), 0);
  assert.equal(await fieldOf(registry, mA, "member.email"), undefined);
  // Clearing one is also possible (and audited).
  await clearFieldResponse(registry, { memberId: mA, fieldKey: "member.civilRegistryNumber" });
  assert.equal((await fieldOf(registry, mA, "member.civilRegistryNumber"))!.state, "missing");
  await rejectsWith(clearFieldResponse(unitAdminA, { memberId: mA, fieldKey: "member.civilRegistryNumber" }), "FORBIDDEN");
  await sqlRejects(`INSERT INTO "MemberFieldResponse" ("memberId", "fieldKey", "state") VALUES ($1, 'bad key', 'UNKNOWN')`, /MemberFieldResponse_key/, mA);
  // The sections' history stays, as before 14b.
  await sqlRejects(`DELETE FROM "SectionState" WHERE "memberId" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, mA);
});

