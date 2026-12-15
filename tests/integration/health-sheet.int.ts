import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import {
  addEmergencyContact,
  cancelActivity,
  changeActivityStatus,
  changeMembershipStatus,
  createActivity,
  createGroup,
  createMember,
  endMembership,
  exportReport,
  getActivityScreen,
  getHealthSheet,
  getReportsIndex,
  joinGroup,
  placeInUnit,
  recordAttendance,
  removeProfileEntry,
  runReport,
  updateHealthProfile,
  type Actor,
} from "@/modules/registry";
import { beirutToday } from "@/modules/registry/activities";
import { createOrg, rejectsWith, userWith, type Org } from "./registry-fixtures";

// Increment 10c: an activity's health sheet (10 §2 F1; D111 question 7 (أ);
// D114). For one day of the activity, the members on it (the attendance
// sheet's expected members, those added by name; not those set apart or
// marked absent), with the health answers of the troop's question and the
// emergency contacts. Only for readers of each member's health data; the
// contacts only with personal reading too. Each opening is logged per
// member; refusals log nothing; there is no download.

const DAY = 86_400_000;
const today = beirutToday();
const d = (offset: number) => new Date(today.getTime() + offset * DAY).toISOString().slice(0, 10);

let org: Org;
let admin: Actor; // system administrator: every permission but the protected health ones
let troopSecretary: Actor; // health and personal data of the whole troop
let troopLeader: Actor; // reads everything but health
let registry: Actor;
let unitLeaderA: Actor; // health and personal data of scouts A
let groupSecA: Actor; // health and personal data of the group in scouts A
let healthOfficer: Actor; // health of the troop, general data only (no personal)
let editor: Actor;

let hasan: string; // scouts A, in the group; every answer, a contact, a removed contact
let hala: string; // scouts A, health section never filled
let hisham: string; // scouts A, suspended
let hani: string; // scouts A, away
let haytham: string; // scouts A, marked absent on the trip's first day
let huda: string; // scouts B
let hammam: string; // cubs, added by name to the trip
let hashem: string; // scouts A, left the troop

let camp: string; // scouts A, in five to seven days
let trip: string; // the troop, scouts A and B, the last two days
let groupOuting: string; // the group, in three days
let otherUnit: string; // scouts B
let cancelled: string;

async function member(name: string, unitId: string) {
  const m = await createMember(admin, { fullName: name, gender: "MALE" });
  await placeInUnit(admin, { memberId: m.id, unitId, startDate: d(-60) });
  return m.id;
}

const typeId = async (key: string) => (await prisma.scoutingActivityType.findUniqueOrThrow({ where: { key } })).id;
const names = (s: { lines: { fullName: string }[] }) => s.lines.map((l) => l.fullName).sort();
const healthReads = (actor: Actor) => prisma.auditLog.count({ where: { action: "member.health.read", adminId: actor.userId } });

before(async () => {
  org = await createOrg("p10c");
  admin = org.actor;
  troopSecretary = (await userWith("ts10c", { role: "troop_secretary", org: true })).actor;
  troopLeader = (await userWith("tl10c", { role: "troop_leader", org: true })).actor;
  registry = (await userWith("ro10c", { role: "registry_officer", org: true })).actor;
  unitLeaderA = (await userWith("ul10c", { role: "unit_leader", unitId: org.scoutsA.id })).actor;
  healthOfficer = (await userWith("ho10c", { role: "health_officer", org: true })).actor;
  editor = (await userWith("ed10c", { role: "site_editor", org: true })).actor;
  const group = await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة 10c" });
  groupSecA = (await userWith("gs10c", { role: "group_secretary", groupId: group.id })).actor;

  hasan = await member("حسن 10c", org.scoutsA.id);
  await joinGroup(admin, { memberId: hasan, groupId: group.id, startDate: d(-60) });
  hala = await member("هالة 10c", org.scoutsA.id);
  hisham = await member("هشام 10c", org.scoutsA.id);
  hani = await member("هاني 10c", org.scoutsA.id);
  haytham = await member("هيثم 10c", org.scoutsA.id);
  huda = await member("هدى 10c", org.scoutsB.id);
  hammam = await member("همام 10c", org.cubs.id);
  hashem = await member("هاشم 10c", org.scoutsA.id);
  await changeMembershipStatus(admin, { memberId: hisham, toStatus: "SUSPENDED", effectiveOn: d(-20) });
  await changeActivityStatus(admin, { memberId: hani, toStatus: "AWAY", effectiveOn: d(-20) });
  await endMembership(admin, { memberId: hashem, effectiveOn: d(-30), endReason: "WITHDREW" });

  await updateHealthProfile(healthOfficer, {
    memberId: hasan,
    bloodType: "A_POS",
    chronicDiseases: "YES",
    chronicDiseasesDetails: "ربو 10c",
    regularMedication: "YES",
    regularMedicationDetails: "بخّاخ 10c",
    medicationAllergies: "NO",
    medicalGlasses: "UNKNOWN",
    surgery: "YES",
    surgeryDetails: "لا تظهر 10c",
  });
  await updateHealthProfile(healthOfficer, { memberId: huda, bloodType: "B_NEG" });
  await addEmergencyContact(admin, { memberId: hasan, fullName: "خالد 10c", relationship: "أخ", phone: "71 000 000", altPhone: "01 222 333" });
  const old = await addEmergencyContact(admin, { memberId: hasan, fullName: "قديم 10c", relationship: "عمّ", phone: "70 999 999" });
  await removeProfileEntry(admin, { kind: "emergencyContact", id: old.id, reason: "رقم خاطئ" });

  const campType = await typeId("camp");
  const outing = await typeId("outing");
  camp = (await createActivity(troopSecretary, { typeId: campType, level: "UNIT", unitId: org.scoutsA.id, startDate: d(5), endDate: d(7), title: "مخيّم 10c" })).id;
  trip = (await createActivity(troopSecretary, { typeId: outing, level: "TROOP", unitIds: [org.scoutsA.id, org.scoutsB.id], startDate: d(-2), endDate: d(-1), title: "رحلة 10c" })).id;
  groupOuting = (await createActivity(troopSecretary, { typeId: outing, level: "GROUP", groupId: group.id, startDate: d(3), title: "طلعة الطليعة 10c" })).id;
  otherUnit = (await createActivity(troopSecretary, { typeId: outing, level: "UNIT", unitId: org.scoutsB.id, startDate: d(5), title: "طلعة ب 10c" })).id;
  cancelled = (await createActivity(troopSecretary, { typeId: outing, level: "UNIT", unitId: org.scoutsA.id, startDate: d(10), title: "ملغى 10c" })).id;
  await cancelActivity(troopSecretary, { activityId: cancelled, reason: "الطقس" });
  await recordAttendance(admin, {
    activityId: trip,
    day: d(-2),
    entries: [
      { memberId: haytham, status: "ABSENT" },
      { memberId: hammam, status: "PRESENT" },
      { memberId: hasan, status: "PRESENT" },
    ],
  });
});
after(async () => {
  await prisma.$disconnect();
});

test("readers of health data open it; others are refused and nothing is logged", async () => {
  assert.equal((await getActivityScreen(troopSecretary, camp)).can.healthSheet, true);
  assert.equal((await getActivityScreen(unitLeaderA, camp)).can.healthSheet, true);
  assert.equal((await getActivityScreen(troopLeader, camp)).can.healthSheet, false);
  assert.equal((await getActivityScreen(admin, camp)).can.healthSheet, false);

  for (const actor of [troopLeader, registry, admin, editor]) {
    const before = await healthReads(actor);
    await rejectsWith(getHealthSheet(actor, camp), "FORBIDDEN");
    assert.equal(await healthReads(actor), before);
  }
  // A unit leader does not see another unit's activity.
  const before = await healthReads(unitLeaderA);
  await rejectsWith(getHealthSheet(unitLeaderA, otherUnit), "FORBIDDEN");
  assert.equal(await healthReads(unitLeaderA), before);
  await rejectsWith(getHealthSheet(troopSecretary, "no-such-activity"), "ACTIVITY_NOT_FOUND");

  // «التقارير» points to it for readers of health data; it is no report and has no download.
  const health = (await getReportsIndex(troopSecretary)).find((g) => g.key === "health");
  assert.deepEqual(health?.reports.map((r) => [r.key, r.href]), [["health-sheet", "/admin/scouting-activities"]]);
  assert.equal((await getReportsIndex(troopLeader)).some((g) => g.key === "health"), false);
  await rejectsWith(runReport(troopSecretary, "health-sheet"), "REPORT_NOT_FOUND");
  await rejectsWith(exportReport(troopSecretary, "health-sheet", {}, "xlsx"), "REPORT_NOT_FOUND");
});

test("who is on the sheet: the day's expected members, not those set apart, absent or gone", async () => {
  const sheet = await getHealthSheet(troopSecretary, camp);
  assert.deepEqual(sheet.days, [d(5), d(6), d(7)]);
  assert.equal(sheet.day, d(5), "before the camp: its first day");
  assert.deepEqual(names(sheet), ["حسن 10c", "هالة 10c", "هيثم 10c"].sort());
  assert.equal(sheet.apart, 2, "the suspended and the away member");
  assert.equal(sheet.others, 0);
  assert.equal((await getHealthSheet(troopSecretary, camp, d(6))).day, d(6));
  assert.equal((await getHealthSheet(troopSecretary, camp, "2020-01-01")).day, d(5), "a day outside the activity: the default");

  // After the trip: its last day by default; on its first, attendance was taken.
  assert.equal((await getHealthSheet(troopSecretary, trip)).day, d(-1));
  const first = await getHealthSheet(troopSecretary, trip, d(-2));
  assert.deepEqual(names(first), ["حسن 10c", "هالة 10c", "هدى 10c", "همام 10c"].sort(), "absent left out; added by name in");
  const added = first.lines.find((l) => l.memberId === hammam)!;
  assert.equal(added.addedByName, true);
  assert.equal(added.unit, org.cubs.title);
  assert.equal(first.lines.find((l) => l.memberId === hasan)!.addedByName, false);
});

test("the values: the troop's questions only, the answers as given, current contacts", async () => {
  const sheet = await getHealthSheet(troopSecretary, camp);
  const h = sheet.lines.find((l) => l.memberId === hasan)!;
  assert.deepEqual(
    {
      filled: h.filled,
      bloodType: h.bloodType,
      chronicDiseases: h.chronicDiseases,
      regularMedication: h.regularMedication,
      medicationAllergies: h.medicationAllergies,
      medicalGlasses: h.medicalGlasses,
      contacts: h.contacts,
      group: h.group,
    },
    {
      filled: true,
      bloodType: "A+",
      chronicDiseases: { text: "نعم: ربو 10c", flag: true },
      regularMedication: { text: "نعم: بخّاخ 10c", flag: true },
      medicationAllergies: { text: "لا", flag: false },
      medicalGlasses: { text: "غير معروف", flag: false },
      contacts: ["خالد 10c (أخ): 71 000 000 / 01 222 333"],
      group: "طليعة 10c",
    },
  );
  assert.equal(JSON.stringify(sheet).includes("لا تظهر 10c"), false, "surgery is not on the sheet");
  assert.equal(JSON.stringify(sheet).includes("قديم 10c"), false, "a removed contact is not");
  const empty = sheet.lines.find((l) => l.memberId === hala)!;
  assert.deepEqual([empty.filled, empty.bloodType, empty.chronicDiseases, empty.contacts], [false, null, null, []]);

  // The health officer reads health data, not personal data: the contacts are withheld.
  const officer = await getHealthSheet(healthOfficer, camp);
  const o = officer.lines.find((l) => l.memberId === hasan)!;
  assert.equal(o.bloodType, "A+");
  assert.equal(o.contacts, null);
});

test("each reader sees the members whose health data they read; the others are counted", async () => {
  const unit = await getHealthSheet(unitLeaderA, trip, d(-2));
  assert.deepEqual(names(unit), ["حسن 10c", "هالة 10c"].sort());
  assert.equal(unit.others, 2, "scouts B's member and the cubs' member");

  const groupSheet = await getHealthSheet(groupSecA, groupOuting);
  assert.deepEqual(names(groupSheet), ["حسن 10c"]);
  // On their unit's camp, a group secretary reads their group's members only.
  const campForGroup = await getHealthSheet(groupSecA, camp);
  assert.deepEqual(names(campForGroup), ["حسن 10c"]);
  assert.equal(campForGroup.others, 2);
});

test("each opening is logged per member shown, as the health page; a cancelled activity has none", async () => {
  const before = await healthReads(unitLeaderA);
  const sheet = await getHealthSheet(unitLeaderA, camp);
  const entries = await prisma.auditLog.findMany({
    where: { action: "member.health.read", adminId: unitLeaderA.userId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: sheet.lines.length,
  });
  assert.equal((await healthReads(unitLeaderA)) - before, sheet.lines.length);
  assert.deepEqual(entries.map((e) => e.targetId).sort(), sheet.lines.map((l) => l.memberId).sort());
  for (const e of entries) {
    assert.equal(e.resource, "member");
    assert.deepEqual(JSON.parse(e.meta ?? "{}"), { via: "health_sheet", activity: camp, day: d(5) });
  }
  await getHealthSheet(unitLeaderA, camp);
  assert.equal((await healthReads(unitLeaderA)) - before, 2 * sheet.lines.length, "every opening");

  const none = await healthReads(troopSecretary);
  const off = await getHealthSheet(troopSecretary, cancelled);
  assert.deepEqual([off.activity.cancelled, off.day, off.lines.length], [true, null, 0]);
  assert.equal(await healthReads(troopSecretary), none);
  assert.equal((await getActivityScreen(troopSecretary, cancelled)).can.healthSheet, false);
});
