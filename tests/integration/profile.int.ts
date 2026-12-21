import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  addAddress,
  addEducation,
  addEmergencyContact,
  addEmployment,
  createGroup,
  createMember,
  createUser,
  getMemberHealthScreen,
  getMemberProfileScreen,
  getMemberScreen,
  getMyAccount,
  joinGroup,
  placeInUnit,
  removeProfileEntry,
  setFormerUnitVisibility,
  transferToUnit,
  updateAddress,
  updateEducation,
  updateEmergencyContact,
  updateEmployment,
  updateHealthProfile,
  updatePersonalDetails,
  updateRestrictedDetails,
  type Actor,
} from "@/modules/registry";
import { createOrg, day, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// Increment 4a: profile sections 1–5. Each class of data needs its own
// permission on the member (P personal, R restricted, H health); rows are
// reached by their own id and never deleted; health reads are audited.

let org: Org;
let admin: Actor; // system_admin: everything
let mA: string; // in scouts A, group A1
let mB: string; // in scouts B
let unitLeaderA: Actor; // P read (and so H read, D132) (unit A)
let unitAdminA: Actor; // P read and write (and so H) (unit A)
let groupLeaderA1: Actor; // general data (and health) only
let registry: Actor; // registry officer: P and R, troop-wide
let health: Actor; // the retired health officer's role: since 14b, members.read only (H read)

async function member(name: string, unitId: string, groupId?: string) {
  const m = await createMember(admin, { fullName: name, gender: "MALE" });
  await placeInUnit(admin, { memberId: m.id, unitId, startDate: "2026-01-10" });
  if (groupId) await joinGroup(admin, { memberId: m.id, groupId, startDate: "2026-01-15" });
  return m.id;
}

const ref = (model: "nationality" | "governorate" | "jobTitle" | "institutionType", key: string) =>
  // @ts-expect-error -- the four delegates share findUniqueOrThrow({ where: { key } })
  prisma[model].findUniqueOrThrow({ where: { key } }) as Promise<{ id: string }>;

const audits = (action: string, targetId: string) => prisma.auditLog.findMany({ where: { action, targetId }, orderBy: { createdAt: "asc" } });

before(async () => {
  org = await createOrg("p4");
  admin = org.actor;
  const gA1 = await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة الأرز" });
  mA = await member("سليم أ", org.scoutsA.id, gA1.id);
  mB = await member("نديم ب", org.scoutsB.id);
  unitLeaderA = (await userWith("ul4", { role: "unit_leader", unitId: org.scoutsA.id })).actor;
  unitAdminA = (await userWith("ua4", { role: "unit_admin", unitId: org.scoutsA.id })).actor;
  groupLeaderA1 = (await userWith("gl4", { role: "group_leader", groupId: gA1.id })).actor;
  registry = (await userWith("ro4", { role: "registry_officer", org: true })).actor;
  health = (await userWith("ho4", { role: "health_officer", org: true })).actor;
});
after(async () => {
  await prisma.$disconnect();
});

test("personal details: phones kept as typed plus E.164, audited by field name only, class P needed", async () => {
  await updatePersonalDetails(unitAdminA, {
    memberId: mA,
    placeOfBirth: "طرابلس",
    maritalStatus: "SINGLE",
    personalPhone: "03 123 456",
    personalPhoneSource: "OWN",
    email: "Salim.A@Example.com",
    isEmployed: "NO",
    motherMaidenName: "هدى سليم الأحمد",
    fatherPhone: "+961 70 123 456",
    motherPhone: "12",
  });
  const m = await prisma.member.findUniqueOrThrow({ where: { id: mA }, include: { family: true } });
  assert.equal(m.personalPhone, "03 123 456");
  assert.equal(m.personalPhoneE164, "+9613123456");
  assert.equal(m.email, "salim.a@example.com");
  assert.equal(m.isEmployed, "NO");
  assert.equal(m.family?.fatherPhoneE164, "+96170123456");
  assert.equal(m.family?.motherPhone, "12", "an unrecognisable number keeps its typed form");
  assert.equal(m.family?.motherPhoneE164, null);

  const [entry] = await audits("member.personal.update", mA);
  assert.ok(entry);
  const meta = entry.meta ?? "";
  assert.match(meta, /personalPhone/);
  assert.match(meta, /motherMaidenName/);
  for (const value of ["123 456", "example.com", "هدى", "طرابلس"]) assert.ok(!meta.includes(value), `the audit log holds no value (${value})`);

  // Nothing changed: no new audit entry.
  await updatePersonalDetails(unitAdminA, { memberId: mA, placeOfBirth: "طرابلس" });
  assert.equal((await audits("member.personal.update", mA)).length, 1);

  await rejectsWith(updatePersonalDetails(unitAdminA, { memberId: mB, placeOfBirth: "x" }), "FORBIDDEN"); // other unit
  await rejectsWith(updatePersonalDetails(unitLeaderA, { memberId: mA, placeOfBirth: "x" }), "FORBIDDEN"); // reads P, can't write
  await rejectsWith(updatePersonalDetails(groupLeaderA1, { memberId: mA, placeOfBirth: "x" }), "FORBIDDEN");
  await rejectsWith(updatePersonalDetails(health, { memberId: mA, placeOfBirth: "x" }), "FORBIDDEN");
  await rejectsWith(updatePersonalDetails(unitAdminA, { memberId: mA, email: "not-an-email" }), "INVALID_INPUT");
  await rejectsWith(updatePersonalDetails(unitAdminA, { memberId: mA, personalPhone: "03 123 456 ext 2" }), "INVALID_INPUT");
});

test("restricted data needs members.restricted.*; «other» needs its name; inactive options are refused unless already stored", async () => {
  const other = await ref("nationality", "other");
  const lebanese = await ref("nationality", "lebanese");
  await rejectsWith(updateRestrictedDetails(unitAdminA, { memberId: mA, nationalityId: lebanese.id }), "FORBIDDEN");
  await rejectsWith(updateRestrictedDetails(registry, { memberId: mA, nationalityId: other.id }), "NATIONALITY_OTHER_REQUIRED");

  await updateRestrictedDetails(registry, { memberId: mA, nationalityId: other.id, nationalityOther: "أردني", civilRegistryNumber: "125", civilRegistryPlace: "الميناء" });
  await updateRestrictedDetails(registry, { memberId: mA, nationalityId: lebanese.id });
  let m = await prisma.member.findUniqueOrThrow({ where: { id: mA } });
  assert.equal(m.nationalityId, lebanese.id);
  assert.equal(m.nationalityOther, null, "the free-text name goes with «other»");
  assert.equal(m.civilRegistryNumber, "125");

  // The civil registry number is not unique, not even with its place.
  await updateRestrictedDetails(registry, { memberId: mB, civilRegistryNumber: "125", civilRegistryPlace: "الميناء" });

  // An option taken out of use: refused for new answers, kept where already stored.
  const old = await prisma.nationality.create({ data: { key: `t_${randomUUID().slice(0, 6)}`, labelAr: "قديمة" } });
  await updateRestrictedDetails(registry, { memberId: mA, nationalityId: old.id });
  await prisma.nationality.update({ where: { id: old.id }, data: { isActive: false } });
  await updateRestrictedDetails(registry, { memberId: mA, civilRegistryPlace: "طرابلس" });
  m = await prisma.member.findUniqueOrThrow({ where: { id: mA } });
  assert.equal(m.nationalityId, old.id);
  await rejectsWith(updateRestrictedDetails(registry, { memberId: mB, nationalityId: old.id }), "OPTION_INACTIVE");
  await rejectsWith(updateRestrictedDetails(registry, { memberId: mB, nationalityId: "no-such-option" }), "INVALID_INPUT");

  // Who sees it.
  const asLeader = await getMemberProfileScreen(unitLeaderA, mA);
  assert.equal(asLeader.restricted, null);
  assert.ok(!JSON.stringify(asLeader).includes("125"), "no restricted value reaches a reader without the permission");
  const asRegistry = await getMemberProfileScreen(registry, mA);
  assert.equal(asRegistry.restricted?.civilRegistryNumber, "125");
  assert.ok(asRegistry.options.nationalities.some((n) => n.id === old.id), "the stored inactive option stays listed");
  assert.ok(!(await getMemberProfileScreen(registry, mB)).options.nationalities.some((n) => n.id === old.id));
});

test("addresses: a new one closes the current one; one current address, by the database too", async () => {
  const north = await ref("governorate", "north");
  const first = await addAddress(unitAdminA, { memberId: mA, governorateId: north.id, district: "طرابلس", startDate: "2025-03-01", landline: "06 123456" });
  await rejectsWith(addAddress(unitAdminA, { memberId: mA, district: "الكورة", startDate: "2025-01-01" }), "NEW_ADDRESS_BEFORE_CURRENT");
  const second = await addAddress(unitAdminA, { memberId: mA, district: "الميناء", startDate: "2026-06-01" });

  const rows = await prisma.memberAddress.findMany({ where: { memberId: mA }, orderBy: { createdAt: "asc" } });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].id, first.id);
  assert.equal(rows[0].isCurrent, false);
  assert.equal(day(rows[0].endDate), "2026-06-01", "closed the day the new one starts");
  assert.equal(rows[0].landlineE164, "+9616123456");
  assert.equal(rows[1].isCurrent, true);
  assert.ok((await audits("member.address.close", mA)).length === 1);

  await sqlRejects(
    `INSERT INTO "MemberAddress" ("id", "memberId", "isCurrent", "updatedAt") VALUES ($1, $2, true, now())`,
    /23505|already exists/,
    randomUUID(),
    mA,
  );
  await rejectsWith(updateAddress(unitAdminA, { addressId: first.id, endDate: "2020-01-01" }), "END_BEFORE_START");
  await sqlRejects(`UPDATE "MemberAddress" SET "endDate" = '2026-01-01' WHERE "id" = $1`, /MemberAddress_current_open/, second.id);

  // Moving out without a new address yet.
  await updateAddress(unitAdminA, { addressId: second.id, ended: true, endDate: "2026-11-30" });
  const ended = await prisma.memberAddress.findUniqueOrThrow({ where: { id: second.id } });
  assert.equal(ended.isCurrent, false);
  assert.equal(day(ended.endDate), "2026-11-30");
});

test("entries are reached by their own id: the member comes from the stored row", async () => {
  const theirs = await addEducation(admin, { memberId: mB, institutionName: "ثانوية الميناء" });
  // A unit A administrator, naming unit B's entry: refused on the stored member.
  await rejectsWith(updateEducation(unitAdminA, { educationId: theirs.id, institutionName: "x" }), "FORBIDDEN");
  await rejectsWith(removeProfileEntry(unitAdminA, { kind: "education", id: theirs.id, reason: "x" }), "FORBIDDEN");
  await rejectsWith(updateEducation(unitAdminA, { educationId: "no-such-entry", institutionName: "x" }), "ENTRY_NOT_FOUND");
  // An address id given as an education id is not found, not mixed up.
  const address = await prisma.memberAddress.findFirstOrThrow({ where: { memberId: mA } });
  await rejectsWith(updateEducation(unitAdminA, { educationId: address.id, institutionName: "x" }), "ENTRY_NOT_FOUND");
  assert.equal((await prisma.memberEducation.findUniqueOrThrow({ where: { id: theirs.id } })).institutionName, "ثانوية الميناء");
});

test("removing a wrong entry: troop-level registry only, with a reason; the row is kept and frozen", async () => {
  const school = await ref("institutionType", "school");
  const entry = await addEducation(unitAdminA, { memberId: mA, institutionName: "مدرسة خطأ", institutionTypeId: school.id, notes: "ملاحظة داخلية" });
  await addEducation(unitAdminA, { memberId: mA, institutionName: "مدرسة الفيحاء", isCurrent: true, notes: "ملاحظة داخلية" });

  await rejectsWith(removeProfileEntry(unitAdminA, { kind: "education", id: entry.id, reason: "خطأ" }), "REMOVAL_NEEDS_TROOP_LEVEL");
  await rejectsWith(removeProfileEntry(registry, { kind: "education", id: entry.id, reason: "  " }), "INVALID_INPUT");
  await removeProfileEntry(registry, { kind: "education", id: entry.id, reason: "أُدخل لعضو آخر" });

  const row = await prisma.memberEducation.findUniqueOrThrow({ where: { id: entry.id } });
  assert.ok(row.removedAt);
  assert.equal(row.removeReason, "أُدخل لعضو آخر");
  await rejectsWith(updateEducation(unitAdminA, { educationId: entry.id, institutionName: "x" }), "ENTRY_REMOVED");
  await rejectsWith(removeProfileEntry(registry, { kind: "education", id: entry.id, reason: "مرة ثانية" }), "ENTRY_REMOVED");

  // The database keeps the same rules.
  await sqlRejects(`DELETE FROM "MemberEducation" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, entry.id);
  await sqlRejects(`UPDATE "MemberEducation" SET "removedAt" = NULL, "removedById" = NULL, "removeReason" = NULL WHERE "id" = $1`, /RF_HISTORY_REOPEN_FORBIDDEN/, entry.id);
  const live = await prisma.memberEducation.findFirstOrThrow({ where: { memberId: mA, removedAt: null } });
  await sqlRejects(`UPDATE "MemberEducation" SET "memberId" = $2 WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, live.id, mB);
  await sqlRejects(`UPDATE "MemberEducation" SET "removedAt" = now() WHERE "id" = $1`, /MemberEducation_removal/, live.id);
  await sqlRejects(
    `INSERT INTO "MemberEducation" ("id", "memberId", "institutionName", "updatedAt", "removedAt", "removedById", "removeReason") VALUES ($1, $2, 'x', now(), now(), 'u', 'r')`,
    /RF_PROFILE_INSERTED_REMOVED/,
    randomUUID(),
    mA,
  );
  await sqlRejects(`DELETE FROM "Member" WHERE "id" = $1`, /violates|RF_/, mA);

  // The registry sees the removed entry with its reason; the member's own page doesn't, nor any notes.
  const screen = await getMemberProfileScreen(registry, mA);
  const shown = screen.personal!.education.find((e) => e.id === entry.id);
  assert.equal(shown?.removed?.reason, "أُدخل لعضو آخر");
  assert.equal(shown?.removed?.by, "ro4");
  assert.equal(screen.can.removeEntries, true);
  assert.equal((await getMemberProfileScreen(unitAdminA, mA)).can.removeEntries, false);
});

test("jobs: an end date ends the job; schedules and «other» titles are kept consistent", async () => {
  const teacher = await ref("jobTitle", "teacher");
  const otherTitle = await ref("jobTitle", "other");
  const job = await addEmployment(unitAdminA, {
    memberId: mA,
    employerName: "مكتبة السلام",
    employerPhone: "06 444 555",
    jobTitleId: teacher.id,
    jobTitleOther: "ignored",
    startDate: "2024-09-01",
    scheduleStart: "08:00",
    scheduleEnd: "14:30",
    workdays: ["SAT", "MON", "MON", "TUE"],
  });
  let row = await prisma.memberEmployment.findUniqueOrThrow({ where: { id: job.id } });
  assert.equal(row.isCurrent, true);
  assert.equal(row.jobTitleOther, null, "the free-text title goes with «other» only");
  assert.deepEqual(row.workdays, ["MON", "TUE", "SAT"]);

  await updateEmployment(unitAdminA, { employmentId: job.id, jobTitleId: otherTitle.id, jobTitleOther: "أمين مكتبة", endDate: "2026-06-30" });
  row = await prisma.memberEmployment.findUniqueOrThrow({ where: { id: job.id } });
  assert.equal(row.isCurrent, false);
  assert.equal(row.jobTitleOther, "أمين مكتبة");
  assert.equal(day(row.endDate), "2026-06-30");

  await rejectsWith(updateEmployment(unitAdminA, { employmentId: job.id, scheduleStart: "25:00" }), "INVALID_INPUT");
  await rejectsWith(updateEmployment(unitAdminA, { employmentId: job.id, endDate: "2020-01-01" }), "END_BEFORE_START");
  await rejectsWith(addEmployment(unitAdminA, { memberId: mA, employerName: " " }), "INVALID_INPUT");
  await sqlRejects(`UPDATE "MemberEmployment" SET "scheduleEnd" = '8am' WHERE "id" = $1`, /MemberEmployment_times/, job.id);
  await rejectsWith(updateEducation(unitAdminA, {
    educationId: (await addEducation(unitAdminA, { memberId: mA, institutionName: "جامعة", startDate: "2024-10-01" })).id,
    graduationDate: "2023-06-01",
  }), "END_BEFORE_START");
});

test("emergency contacts are personal data (question 11): readers with members.personal.read only", async () => {
  const c = await addEmergencyContact(unitAdminA, { memberId: mA, fullName: "خالد أ", relationship: "خال", phone: "03 999 888" });
  await rejectsWith(addEmergencyContact(unitAdminA, { memberId: mA, fullName: "x", relationship: "أخ", phone: "" }), "INVALID_INPUT");
  await updateEmergencyContact(unitAdminA, { contactId: c.id, altPhone: "70 999 888" });
  const row = await prisma.emergencyContact.findUniqueOrThrow({ where: { id: c.id } });
  assert.equal(row.phoneE164, "+9613999888");
  assert.equal(row.altPhoneE164, "+96170999888");

  const leader = await getMemberProfileScreen(unitLeaderA, mA);
  assert.equal(leader.personal?.emergencyContacts[0]?.fullName, "خالد أ");
  assert.equal(leader.can.editPersonal, false);
  const group = await getMemberProfileScreen(groupLeaderA1, mA);
  assert.equal(group.personal, null);
  assert.ok(!JSON.stringify(group).includes("خالد"), "no personal value reaches a general-data reader");
  await rejectsWith(getMemberProfileScreen(unitLeaderA, mB), "FORBIDDEN");
});

test("health: written by whoever edits personal data (D132); a YES needs details; values never reach the audit log", async () => {
  for (const actor of [unitLeaderA, groupLeaderA1, health]) {
    await rejectsWith(updateHealthProfile(actor, { memberId: mA, bloodType: "O_POS" }), "FORBIDDEN");
  }
  await rejectsWith(updateHealthProfile(unitAdminA, { memberId: mB, bloodType: "O_POS" }), "FORBIDDEN"); // other unit
  await rejectsWith(updateHealthProfile(unitAdminA, { memberId: mA, chronicDiseases: "YES" }), "DETAILS_REQUIRED");
  await updateHealthProfile(unitAdminA, { memberId: mA, bloodType: "O_POS", chronicDiseases: "YES", chronicDiseasesDetails: "ربو خفيف", tripleVaccine: "YES" });
  let h = await prisma.memberHealthProfile.findUniqueOrThrow({ where: { memberId: mA } });
  assert.equal(h.chronicDiseasesDetails, "ربو خفيف");
  assert.equal(h.polioVaccine, "NOT_PROVIDED", "an unanswered question is «not provided», never «no»");

  const [entry] = await audits("member.health.update", mA);
  assert.match(entry.meta ?? "", /chronicDiseases/);
  assert.ok(!(entry.meta ?? "").includes("ربو"));
  assert.ok(!(entry.meta ?? "").includes("O_POS"));

  // Changing the answer clears the details.
  await updateHealthProfile(registry, { memberId: mA, chronicDiseases: "NO", chronicDiseasesDetails: "ربو خفيف" });
  h = await prisma.memberHealthProfile.findUniqueOrThrow({ where: { memberId: mA } });
  assert.equal(h.chronicDiseasesDetails, null);

  await sqlRejects(`UPDATE "MemberHealthProfile" SET "surgeryDetails" = 'x' WHERE "memberId" = $1`, /MemberHealthProfile_details_need_yes/, mA);
  await sqlRejects(`DELETE FROM "MemberHealthProfile" WHERE "memberId" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, mA);
});

test("health: every reading is audited; readers of another member's file get nothing and leave no read entry", async () => {
  await updateHealthProfile(admin, { memberId: mA, medicationAllergies: "YES", medicationAllergiesDetails: "بنسلين" });
  const before = (await audits("member.health.read", mA)).length;

  const asLeader = await getMemberHealthScreen(unitLeaderA, mA);
  assert.equal(asLeader.health?.medicationAllergiesDetails, "بنسلين");
  assert.equal(asLeader.can.edit, false);
  assert.equal(asLeader.can.viewProfile, true);
  const reads = await audits("member.health.read", mA);
  assert.equal(reads.length, before + 1);
  assert.equal(reads.at(-1)?.adminId, unitLeaderA.userId);

  const asEditor = await getMemberHealthScreen(unitAdminA, mA);
  assert.deepEqual([asEditor.can.edit, asEditor.can.viewProfile], [true, true]);
  const asReader = await getMemberHealthScreen(health, mA);
  assert.deepEqual([asReader.can.edit, asReader.can.viewProfile], [false, false]);

  // Whoever opens the file reads it (D132).
  for (const actor of [admin, registry, groupLeaderA1]) await getMemberHealthScreen(actor, mA);
  await rejectsWith(getMemberHealthScreen(unitLeaderA, mB), "FORBIDDEN");
  await rejectsWith(getMemberHealthScreen(unitAdminA, mB), "FORBIDDEN");
  assert.equal((await audits("member.health.read", mA)).length, before + 6, "refused readings are not logged as reads");

  // Health never appears outside its page.
  for (const actor of [admin, registry, unitLeaderA]) {
    const screen = JSON.stringify(await getMemberProfileScreen(actor, mA));
    assert.ok(!screen.includes("بنسلين"));
    assert.ok(!JSON.stringify(await getMemberScreen(actor, mA)).includes("بنسلين"));
  }
  assert.equal((await getMemberScreen(unitLeaderA, mA)).can.viewHealth, true);
  assert.equal((await getMemberScreen(admin, mA)).can.viewHealth, true);
  assert.equal((await getMemberScreen(groupLeaderA1, mA)).can.viewHealth, true);
  assert.equal((await getMemberScreen(groupLeaderA1, mA)).can.viewProfile, false);
});

test("a unit the member left reads personal sections, never health or restricted data: its leader (D133), others when the troop allows it", async () => {
  const mC = await member("رامي ج", org.scoutsA.id);
  await addEmergencyContact(admin, { memberId: mC, fullName: "أم رامي", relationship: "أم", phone: "03 111 222" });
  await updateHealthProfile(unitAdminA, { memberId: mC, surgery: "YES", surgeryDetails: "الزائدة" });
  await transferToUnit(admin, { memberId: mC, toUnitId: org.scoutsB.id, date: "2026-09-01" });
  const assistantA = (await userWith("as4", { role: "unit_assistant", unitId: org.scoutsA.id })).actor;
  await rejectsWith(getMemberProfileScreen(assistantA, mC), "FORBIDDEN");

  const left = await prisma.unitMembership.findFirstOrThrow({ where: { memberId: mC, unitId: org.scoutsA.id } });
  await setFormerUnitVisibility(admin, { unitMembershipId: left.id, visible: true });
  for (const reader of [unitLeaderA, assistantA]) {
    const screen = await getMemberProfileScreen(reader, mC);
    assert.equal(screen.personal?.emergencyContacts[0]?.fullName, "أم رامي");
    assert.equal(screen.can.viewHealth, false);
    assert.equal(screen.can.editPersonal, false);
    await rejectsWith(getMemberHealthScreen(reader, mC), "FORBIDDEN");
  }
});

test("the member's own page: personal sections without notes, removed entries, restricted or health data", async () => {
  const user = await createUser(admin, { username: `self-${randomUUID().slice(0, 6)}`, displayName: "سليم", memberId: mA });
  const self: Actor = { userId: user.id };
  const { record } = await getMyAccount(self);
  assert.ok(record);
  const profile = record.profile;
  assert.equal(profile.details.personalPhone, "03 123 456");
  assert.ok(profile.education.every((e) => e.removed === null && e.notes === ""));
  assert.ok(!profile.education.some((e) => e.institutionName === "مدرسة خطأ"), "removed entries are left out");
  const json = JSON.stringify(record);
  for (const hidden of ["ملاحظة داخلية", "أُدخل لعضو آخر", "125", "civilRegistry", "بنسلين", "medication"]) {
    assert.ok(!json.includes(hidden), `the member's own page doesn't show ${hidden}`);
  }
  // Their own account gives them no way into the admin profile pages.
  await rejectsWith(getMemberProfileScreen(self, mA), "FORBIDDEN");
  await rejectsWith(getMemberHealthScreen(self, mA), "FORBIDDEN");
});

test("reference lists: keys never change, and an option in use can't be deleted", async () => {
  const lebanese = await ref("nationality", "lebanese");
  await sqlRejects(`UPDATE "Nationality" SET "key" = 'lebanon' WHERE "id" = $1`, /RF_REFERENCE_KEY_IMMUTABLE/, lebanese.id);
  await sqlRejects(`INSERT INTO "Governorate" ("id", "key", "labelAr") VALUES ($1, 'Bad Key', 'x')`, /Governorate_key_format/, randomUUID());
  const north = await ref("governorate", "north");
  await sqlRejects(`DELETE FROM "Governorate" WHERE "id" = $1`, /foreign key|MemberAddress_governorateId_fkey/, north.id);
  await sqlRejects(`UPDATE "Member" SET "personalPhoneE164" = '03123456' WHERE "id" = $1`, /Member_phone_e164/, mA);
  // Labels may still be corrected.
  await prisma.governorate.update({ where: { id: north.id }, data: { labelEn: "North" } });
});
