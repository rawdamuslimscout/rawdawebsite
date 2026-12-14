import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import {
  acceptJoinApplication,
  eraseJoinApplication,
  getJoinAcceptance,
  getJoinApplication,
  getMemberScreen,
  listJoinApplications,
  RAWDA_SCHOOL,
  receiveJoinApplication,
  setJoinApplicationStep,
  setJoinFee,
  setUnitGender,
  takeJoinApplication,
  updateJoinSettings,
  updateStageTerms,
  type Actor,
  type JoinFormInput,
} from "@/modules/registry";
import { beirutToday } from "@/modules/registry/activities";
import { suggestUnit } from "@/modules/registry/stage-ages";
import { createOrg, day, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// Increment 9b: accepting a join application (09 §3, D109) and the troop's
// four stages by age (D110). Accepting makes the member from the form's
// data and places them in the unit chosen, suggested by the stage of the
// child's age on the joining day and the unit's gender; then «الاشتراك» is
// followed up. The troop secretary accepts; nobody else does.
// Named to run after join-applications.int.ts, which expects an empty form.

const DAY = 86_400_000;
const today = beirutToday();
const d = (offset: number) => new Date(today.getTime() + offset * DAY).toISOString().slice(0, 10);

let org: Org;
let admin: Actor;
let secretary: { id: string; actor: Actor };
let troopLeader: Actor; // reads applications
let advancedLeader: Actor; // places members in the advanced unit, no applications

// One family: a boy of the troop's school, a girl of another; both accepted later.
let ref: string;
let boy: string;
let girl: string;
// A boy declined, then reopened; and a repeat of the first boy's application.
let declined: string;
let repeat: string;

const PERSONAL = ["يوسف", "ليلى", "الحلبي", "3456789", "71456789", "مدرسة الإيمان", "العاشر"];

const child = (over: Partial<JoinFormInput["children"][number]> = {}) => ({
  fullName: "يوسف سمير الحلبي",
  gender: "MALE" as const,
  dateOfBirth: "2016-09-20",
  isRawdaPupil: true,
  ...over,
});
const form = (over: Partial<JoinFormInput> = {}): JoinFormInput => ({
  fillerName: "سمير الحلبي",
  fillerRelation: "FATHER",
  fatherPhone: "03 456 789",
  motherPhone: "71 456 789",
  governorateId: "gov_north",
  district: "الميناء",
  heardFrom: "",
  notes: "",
  declaration: true,
  children: [child()],
  ...over,
});

const app = (id: string) => prisma.joinApplication.findUniqueOrThrow({ where: { id } });
const auditsOf = (resource: string, targetId: string) =>
  prisma.auditLog.findMany({ where: { resource, targetId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });

before(async () => {
  org = await createOrg("p9b");
  admin = org.actor;
  secretary = await userWith("ts9b", { role: "troop_secretary", org: true });
  troopLeader = (await userWith("tl9b", { role: "troop_leader", org: true })).actor;
  advancedLeader = (await userWith("ul9b", { role: "unit_leader", unitId: org.advanced.id })).actor;
  // The units' gender, as the troop sets them; the advanced unit's is not set.
  await setUnitGender(admin, { unitId: org.cubs.id, gender: "MALE" });
  await setUnitGender(admin, { unitId: org.brownies.id, gender: "FEMALE" });
  await setUnitGender(admin, { unitId: org.scoutsA.id, gender: "MALE" });
  await setUnitGender(admin, { unitId: org.scoutsB.id, gender: "FEMALE" });
  await updateJoinSettings(secretary.actor, { isOpen: true, replyDays: 7 });
});

after(async () => {
  try {
    await prisma.joinSettings.update({ where: { id: "join" }, data: { isOpen: false, closedMessage: "", replyDays: 7, updatedById: null } });
  } finally {
    await prisma.$disconnect();
  }
});

test("four stages by age (D110): the advanced stage with the scouts' terms and titles and the advanced guide; logged", async () => {
  const stages = await prisma.stageDefinition.findMany({ where: { isActive: true }, orderBy: { order: "asc" } });
  assert.deepEqual(
    stages.map((s) => [s.id, s.order, s.fromAge, s.untilAge, s.ageRange]),
    [
      ["stg_cubs", 1, 7, 10, "7–10"],
      ["stg_scouts", 2, 10, 14, "10–14"],
      ["stg_advanced", 3, 14, 17, "14–17"],
      ["stg_rovers", 4, 17, 24, "17–24"],
    ],
  );
  const cubs = stages[0];
  assert.deepEqual([cubs.labelAr, cubs.memberTermMaleAr], ["الجراميز والزهرات", "جراميز"]);
  const advanced = stages[2];
  assert.deepEqual([advanced.key, advanced.labelAr, advanced.memberTermMaleAr, advanced.memberTermFemaleAr], ["advanced", "الكشاف المتقدّم", "متقدّمون", "متقدّمات"]);
  const scoutsTitles = await prisma.positionTitle.findMany({ where: { stageId: "stg_scouts" }, orderBy: { positionId: "asc" } });
  const advancedTitles = await prisma.positionTitle.findMany({ where: { stageId: "stg_advanced" }, orderBy: { positionId: "asc" } });
  assert.ok(scoutsTitles.length > 0);
  assert.deepEqual(advancedTitles.map((t) => [t.positionId, t.titleAr]), scoutsTitles.map((t) => [t.positionId, t.titleAr]));
  assert.equal((await prisma.badgeGuide.findUniqueOrThrow({ where: { key: "advanced" } })).stageId, "stg_advanced");

  const logged = await prisma.auditLog.findMany({ where: { id: { startsWith: "audit_d110_" } } });
  const count = (action: string) => logged.filter((e) => e.action === action).length;
  assert.equal(count("stage.update"), 3);
  assert.equal(count("stage.create"), 1);
  assert.equal(count("position.update"), scoutsTitles.length);
  assert.equal(count("guide.update"), 1);
  for (const entry of logged) {
    assert.equal(entry.adminId, null);
    assert.match(entry.meta, /migration 20261215100000_four_stages/);
  }
});

test("a stage's ages: edited by those who manage reference data; never sharing an age with another stage", async () => {
  await rejectsWith(updateStageTerms(advancedLeader, { stageId: "stg_rovers", untilAge: 25 }), "FORBIDDEN");
  await rejectsWith(updateStageTerms(admin, { stageId: "stg_rovers", fromAge: 18, untilAge: 18 }), "STAGE_AGES_ORDER");
  await rejectsWith(updateStageTerms(admin, { stageId: "stg_rovers", fromAge: 16 }), "STAGE_AGES_OVERLAP");
  await rejectsWith(updateStageTerms(admin, { stageId: "stg_cubs", fromAge: 6, untilAge: 11 }), "STAGE_AGES_OVERLAP");
  await rejectsWith(updateStageTerms(admin, { stageId: "stg_rovers", untilAge: 101 }), "INVALID_INPUT");

  // The text follows the ages; the audit names the fields.
  const longer = await updateStageTerms(admin, { stageId: "stg_rovers", untilAge: 26 });
  assert.equal(longer.ageRange, "17–26");
  const [logged] = (await auditsOf("stage", "stg_rovers")).filter((e) => e.adminId !== null);
  assert.match(logged.meta, /untilAge/);
  assert.match(logged.meta, /ageRange/);
  const open = await updateStageTerms(admin, { stageId: "stg_rovers", untilAge: null });
  assert.equal(open.ageRange, "17+");
  // An open-ended stage still shares no age: a stage from 30 would overlap it.
  await sqlRejects(`UPDATE "StageDefinition" SET "fromAge" = 30, "untilAge" = 40 WHERE "id" = 'stg_scouts'`, /RF_STAGE_AGES_OVERLAP/);
  await updateStageTerms(admin, { stageId: "stg_rovers", untilAge: 24 });
  assert.equal((await prisma.stageDefinition.findUniqueOrThrow({ where: { id: "stg_rovers" } })).ageRange, "17–24");

  // The database's own rules.
  await sqlRejects(`UPDATE "StageDefinition" SET "fromAge" = 12, "untilAge" = 11 WHERE "id" = 'stg_scouts'`, /StageDefinition_ages/);
  await sqlRejects(`UPDATE "StageDefinition" SET "fromAge" = 2 WHERE "id" = 'stg_cubs'`, /StageDefinition_ages/);
  await sqlRejects(`UPDATE "StageDefinition" SET "fromAge" = 9 WHERE "id" = 'stg_scouts'`, /RF_STAGE_AGES_OVERLAP/);
});

test("receiving, then what the accepting part shows: stages, units, the suggestion; for those who accept only", async () => {
  const result = await receiveJoinApplication(
    form({
      children: [
        child(),
        child({ fullName: "ليلى سمير الحلبي", gender: "FEMALE", dateOfBirth: "2011-01-05", isRawdaPupil: false, school: "مدرسة الإيمان", schoolClass: "العاشر" }),
        child({ fullName: "مازن سمير الحلبي", dateOfBirth: "2013-02-02" }),
      ],
    }),
  );
  ref = result.reference;
  const s = await prisma.joinSubmission.findUniqueOrThrow({ where: { reference: ref }, include: { applications: { orderBy: { position: "asc" } } } });
  [boy, girl, declined] = s.applications.map((a) => a.id);

  // New: not yet acceptable.
  const fresh = await getJoinAcceptance(secretary.actor, boy);
  assert.deepEqual(fresh, { kind: "none", acceptable: false, allowed: true });
  await rejectsWith(acceptJoinApplication(secretary.actor, { id: boy, from: "IN_PROGRESS", unitId: org.cubs.id, joinedOn: d(0) }), "JOIN_STATUS_STALE");
  await takeJoinApplication(secretary.actor, { id: boy });
  await takeJoinApplication(secretary.actor, { id: girl });

  const part = await getJoinAcceptance(secretary.actor, boy);
  assert.equal(part.kind, "acceptable");
  if (part.kind !== "acceptable") return;
  assert.equal(part.from, "IN_PROGRESS");
  assert.deepEqual(part.child, { gender: "MALE", dateOfBirth: "2016-09-20" });
  assert.deepEqual(part.stages.map((st) => [st.id, st.agesText]), [
    ["stg_cubs", "7–10"],
    ["stg_scouts", "10–14"],
    ["stg_advanced", "14–17"],
    ["stg_rovers", "17–24"],
  ]);
  const ours = part.units.filter((u) => u.title.startsWith("p9b "));
  assert.deepEqual(
    ours.map((u) => [u.id, u.stageId, u.gender]),
    [
      [org.cubs.id, "stg_cubs", "MALE"],
      [org.brownies.id, "stg_cubs", "FEMALE"],
      [org.scoutsA.id, "stg_scouts", "MALE"],
      [org.scoutsB.id, "stg_scouts", "FEMALE"],
      [org.advanced.id, "stg_advanced", null],
      [org.rovers.id, "stg_rovers", null],
    ].sort((a, b) => ours.findIndex((u) => u.id === a[0]) - ours.findIndex((u) => u.id === b[0])),
  );
  // The suggestion the panel computes: 9 the day before his birthday, 10 on it.
  assert.equal(suggestUnit(part.stages, ours, part.child, "2026-09-19").suggested?.id, org.cubs.id);
  assert.equal(suggestUnit(part.stages, ours, part.child, "2026-09-20").suggested?.id, org.scoutsA.id);
  const girlPart = await getJoinAcceptance(secretary.actor, girl);
  assert.equal(girlPart.kind, "acceptable");
  if (girlPart.kind === "acceptable") {
    // 15: the advanced unit, its gender not set yet.
    assert.equal(suggestUnit(girlPart.stages, ours, girlPart.child, d(0)).suggested?.id, org.advanced.id);
  }

  // Readers see nothing to accept; others see nothing at all.
  assert.deepEqual(await getJoinAcceptance(troopLeader, boy), { kind: "none", acceptable: true, allowed: false });
  await rejectsWith(getJoinAcceptance(advancedLeader, boy), "FORBIDDEN");
});

test("only the troop secretary accepts: the troop leader and a unit leader are refused; never from a new or closed application", async () => {
  await rejectsWith(acceptJoinApplication(troopLeader, { id: boy, from: "IN_PROGRESS", unitId: org.cubs.id, joinedOn: d(0) }), "FORBIDDEN");
  await rejectsWith(acceptJoinApplication(advancedLeader, { id: girl, from: "IN_PROGRESS", unitId: org.advanced.id, joinedOn: d(0) }), "FORBIDDEN");
  // The plain step to «مقبول» is not the way.
  await rejectsWith(setJoinApplicationStep(secretary.actor, { id: boy, from: "IN_PROGRESS", to: "ACCEPTED" }), "JOIN_ACCEPT_VIA");
  // The step the reader saw, as for every step.
  await rejectsWith(acceptJoinApplication(secretary.actor, { id: boy, from: "WAITING", unitId: org.cubs.id, joinedOn: d(0) }), "JOIN_STATUS_STALE");
  // Declined: reopened first.
  await takeJoinApplication(secretary.actor, { id: declined });
  await setJoinApplicationStep(secretary.actor, { id: declined, from: "IN_PROGRESS", to: "DECLINED", reason: "لا مكان" });
  await rejectsWith(acceptJoinApplication(secretary.actor, { id: declined, from: "IN_PROGRESS", unitId: org.scoutsA.id, joinedOn: d(0) }), "JOIN_STATUS_STALE");
  // Not a unit; not a day.
  await rejectsWith(acceptJoinApplication(secretary.actor, { id: boy, from: "IN_PROGRESS", unitId: org.troop.id, joinedOn: d(0) }), "UNIT_NOT_FOUND");
  await rejectsWith(acceptJoinApplication(secretary.actor, { id: boy, from: "IN_PROGRESS", unitId: org.cubs.id, joinedOn: "2026-02-30" }), "INVALID_INPUT");
  // Nothing was made by the refused attempts.
  assert.equal((await app(boy)).status, "IN_PROGRESS");
  assert.equal(await prisma.member.count({ where: { fullName: "يوسف سمير الحلبي" } }), 0);
});

test("«قبول الطلب»: the member from the form's data, placed from the joining day; the application «مقبول» and linked; logged without the data", async () => {
  const result = await acceptJoinApplication(secretary.actor, { id: boy, from: "IN_PROGRESS", unitId: org.cubs.id, joinedOn: d(-1) });
  assert.match(result.memberCode, /^RF-\d{4}-\d{4}$/);
  assert.deepEqual(result.warnings, []);

  const member = await prisma.member.findUniqueOrThrow({
    where: { id: result.memberId },
    include: { family: true, addresses: true, education: true, unitMemberships: true },
  });
  assert.deepEqual([member.fullName, member.gender, day(member.dateOfBirth), member.membershipStatus], ["يوسف سمير الحلبي", "MALE", "2016-09-20", "ACTIVE"]);
  assert.equal(member.createdById, secretary.id);
  assert.deepEqual(
    [member.family?.fatherPhone, member.family?.fatherPhoneE164, member.family?.motherPhone, member.family?.motherPhoneE164],
    ["03 456 789", "+9613456789", "71 456 789", "+96171456789"],
  );
  assert.deepEqual(member.addresses.map((a) => [a.governorateId, a.district, a.isCurrent]), [["gov_north", "الميناء", true]]);
  assert.deepEqual(member.education.map((e) => [e.institutionName, e.currentLevel, e.isCurrent]), [[RAWDA_SCHOOL, null, true]]);
  assert.deepEqual(member.unitMemberships.map((m) => [m.unitId, day(m.startDate), m.endDate]), [[org.cubs.id, d(-1), null]]);

  const a = await app(boy);
  assert.deepEqual([a.status, a.memberId, a.unitMembershipId, a.statusChangedById], ["ACCEPTED", member.id, member.unitMemberships[0].id, secretary.id]);
  assert.ok(a.statusChangedAt);
  assert.deepEqual([a.feePaidOn, a.feeNote, a.feeUpdatedAt], [null, "", null]);

  // The log: the member's creation, phones, address, school and placement; the application's acceptance. No personal data in it.
  const memberLog = await auditsOf("member", member.id);
  assert.deepEqual(memberLog.map((e) => e.action), ["member.create", "member.personal.update", "member.address.add", "member.education.add", "placement.unit.join"]);
  assert.match(memberLog[0].meta, new RegExp(`"application":"${ref}"`));
  assert.match(memberLog[1].meta, /"fields":"fatherPhone,motherPhone"/);
  const [accepted] = (await auditsOf("join-application", boy)).filter((e) => e.action === "application.accept");
  assert.ok(accepted, "the acceptance is logged");
  assert.match(accepted.meta, new RegExp(`"member":"${result.memberCode}"`));
  const application = [...(await auditsOf("join-application", boy)), ...memberLog.slice(1)];
  for (const entry of application) for (const value of PERSONAL) assert.ok(!entry.meta.includes(value), `${entry.action}: ${value}`);

  // The member's file says where they came from; the application page links the member.
  const file = await getMemberScreen(secretary.actor, member.id);
  assert.deepEqual([file.joinedVia?.reference, file.joinedVia?.applicationId], [ref, boy]);
  const done = await getJoinAcceptance(troopLeader, boy);
  assert.equal(done.kind, "accepted");
  if (done.kind === "accepted") {
    assert.deepEqual([done.member.id, done.unit.id, done.joinedOn, done.fee.paidOn, done.canFee], [member.id, org.cubs.id, d(-1), null, false]);
  }
  assert.equal((await getJoinAcceptance(secretary.actor, boy)).kind, "accepted");
});

test("another unit than the one suggested, from the waiting list: the gender's warning in the log, never a block", async () => {
  await setJoinApplicationStep(secretary.actor, { id: girl, from: "IN_PROGRESS", to: "WAITING" });
  const result = await acceptJoinApplication(secretary.actor, { id: girl, from: "WAITING", unitId: org.scoutsA.id, joinedOn: d(0) });
  assert.deepEqual(result.warnings.map((w) => w.code), ["GENDER_MISMATCH"]);
  const member = await prisma.member.findUniqueOrThrow({ where: { id: result.memberId }, include: { education: true } });
  assert.deepEqual(member.education.map((e) => [e.institutionName, e.currentLevel]), [["مدرسة الإيمان", "العاشر"]]);
  const placed = (await auditsOf("member", member.id)).find((e) => e.action === "placement.unit.join");
  assert.match(placed!.meta, /GENDER_MISMATCH/);
  // Accepted once: never again, never another step.
  await rejectsWith(acceptJoinApplication(secretary.actor, { id: girl, from: "WAITING", unitId: org.scoutsB.id, joinedOn: d(0) }), "JOIN_STATUS_STALE");
  await rejectsWith(setJoinApplicationStep(secretary.actor, { id: girl, from: "ACCEPTED", to: "IN_PROGRESS" }), "JOIN_STEP_NOT_ALLOWED");
});

test("a repeat application: the member and the earlier application shown as possible duplicates; nothing merged", async () => {
  const result = await receiveJoinApplication(form({ fillerRelation: "MOTHER", children: [child()] }));
  repeat = (await prisma.joinSubmission.findUniqueOrThrow({ where: { reference: result.reference }, include: { applications: true } })).applications[0].id;
  await takeJoinApplication(secretary.actor, { id: repeat });
  const part = await getJoinAcceptance(secretary.actor, repeat);
  assert.equal(part.kind, "acceptable");
  if (part.kind !== "acceptable") return;
  const boyMember = (await app(boy)).memberId!;
  const girlMember = (await app(girl)).memberId!;
  const found = part.duplicates?.members.filter((m) => m.id === boyMember || m.id === girlMember) ?? [];
  assert.deepEqual(
    found.map((m) => [m.id, m.sameChild, m.samePhone]).sort(),
    [
      [boyMember, true, true],
      [girlMember, false, true],
    ].sort(),
  );
  assert.deepEqual(part.duplicates?.applications.map((a) => [a.id, a.reference, a.status]), [[boy, ref, "ACCEPTED"]]);
  // Declining it is up to the person following it up.
  await setJoinApplicationStep(secretary.actor, { id: repeat, from: "IN_PROGRESS", to: "DISCARDED", reason: "مكرّر" });
});

test("«الاشتراك»: paid on a day or not, with a note; accepted applications only; the list's filter; the note not logged", async () => {
  await rejectsWith(setJoinFee(secretary.actor, { id: declined, paid: true, paidOn: d(0) }), "JOIN_FEE_NOT_ACCEPTED");
  await rejectsWith(setJoinFee(troopLeader, { id: boy, paid: true, paidOn: d(0) }), "FORBIDDEN");
  await rejectsWith(setJoinFee(secretary.actor, { id: boy, paid: true }), "INVALID_INPUT");
  await rejectsWith(setJoinFee(secretary.actor, { id: boy, paid: true, paidOn: d(2) }), "JOIN_FEE_DATE");

  const unpaid = await listJoinApplications(secretary.actor, { filter: "UNPAID" });
  const ids = unpaid.rows.map((r) => r.id);
  assert.ok(ids.includes(boy) && ids.includes(girl));
  assert.ok(unpaid.unpaid >= 2);

  assert.deepEqual(await setJoinFee(secretary.actor, { id: boy, paid: true, paidOn: d(-1), note: "دفع نصف المبلغ نقدًا" }), { changed: true });
  assert.deepEqual(await setJoinFee(secretary.actor, { id: boy, paid: true, paidOn: d(-1), note: "دفع نصف المبلغ نقدًا" }), { changed: false });
  const a = await app(boy);
  assert.deepEqual([day(a.feePaidOn), a.feeNote, a.feeUpdatedById], [d(-1), "دفع نصف المبلغ نقدًا", secretary.id]);
  assert.ok(a.feeUpdatedAt);
  const after = await listJoinApplications(secretary.actor, { filter: "UNPAID" });
  assert.ok(!after.rows.some((r) => r.id === boy));
  assert.equal(after.unpaid, unpaid.unpaid - 1);
  const [logged] = (await auditsOf("join-application", boy)).filter((e) => e.action === "application.fee");
  assert.match(logged.meta, /"paid":true/);
  assert.ok(!logged.meta.includes("نصف"));
  const shown = await getJoinAcceptance(troopLeader, boy);
  if (shown.kind === "accepted") assert.deepEqual([shown.fee.paidOn, shown.fee.note, shown.fee.updatedBy], [d(-1), "دفع نصف المبلغ نقدًا", "ts9b"]);

  // Back to not paid: the note may stay.
  await setJoinFee(secretary.actor, { id: boy, paid: false, note: "دفع نصف المبلغ نقدًا" });
  assert.equal((await app(boy)).feePaidOn, null);
  await setJoinFee(secretary.actor, { id: boy, paid: true, paidOn: d(0), note: "" });
});

test("accepted applications stay: never erased, their member and placement never changed; the database holds the rules", async () => {
  await rejectsWith(eraseJoinApplication(secretary.actor, { id: boy }), "JOIN_ERASE_NOT_DECIDED");
  const a = await app(boy);
  const g = await app(girl);
  await sqlRejects(`UPDATE "JoinApplication" SET "erasedAt" = now(), "erasedById" = $2 WHERE "id" = $1`, /RF_JOIN_ERASE_NOT_DECIDED/, boy, secretary.id);
  await sqlRejects(`UPDATE "JoinApplication" SET "memberId" = $2 WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE|JoinApplication_memberId_key/, boy, g.memberId);
  await sqlRejects(`UPDATE "JoinApplication" SET "memberId" = NULL, "unitMembershipId" = NULL WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE|JoinApplication_accepted/, boy);
  await sqlRejects(`UPDATE "JoinApplication" SET "status" = 'IN_PROGRESS', "statusChangedById" = $2 WHERE "id" = $1`, /RF_JOIN_STEP_NOT_ALLOWED/, boy, secretary.id);
  await sqlRejects(`UPDATE "JoinApplication" SET "fullName" = 'غيره' WHERE "id" = $1`, /RF_JOIN_CLOSED/, boy);
  // A discarded one is never accepted.
  await sqlRejects(`UPDATE "JoinApplication" SET "status" = 'ACCEPTED', "statusChangedById" = $2 WHERE "id" = $1`, /RF_JOIN_STEP_NOT_ALLOWED/, repeat, secretary.id);
  // «مقبول» needs its member, placed now and active: its own, not another's.
  await setJoinApplicationStep(secretary.actor, { id: declined, from: "DECLINED", to: "IN_PROGRESS", reason: "عادت العائلة" });
  await sqlRejects(`UPDATE "JoinApplication" SET "status" = 'ACCEPTED', "statusChangedById" = $2 WHERE "id" = $1`, /JoinApplication_accepted|RF_JOIN_ACCEPT_MEMBER/, declined, secretary.id);
  await sqlRejects(
    `UPDATE "JoinApplication" SET "status" = 'ACCEPTED', "statusChangedById" = $2, "memberId" = $3, "unitMembershipId" = $4 WHERE "id" = $1`,
    /RF_JOIN_ACCEPT_MEMBER|JoinApplication_memberId_key/,
    declined,
    secretary.id,
    a.memberId,
    g.unitMembershipId,
  );
  // The fee: accepted only, with its author, never in the future.
  await sqlRejects(`UPDATE "JoinApplication" SET "feeNote" = 'x', "feeUpdatedById" = $2 WHERE "id" = $1`, /JoinApplication_fee/, declined, secretary.id);
  await sqlRejects(`UPDATE "JoinApplication" SET "feeNote" = 'x', "feeUpdatedById" = NULL, "feeUpdatedAt" = NULL WHERE "id" = $1`, /RF_JOIN_FEE_AUTHOR|JoinApplication_fee/, boy);
  await sqlRejects(`UPDATE "JoinApplication" SET "feePaidOn" = current_date + 5, "feeUpdatedById" = $2 WHERE "id" = $1`, /RF_JOIN_FEE_DATE/, boy, secretary.id);
  await sqlRejects(`UPDATE "JoinApplication" SET "feeNote" = repeat('x', 301), "feeUpdatedById" = $2 WHERE "id" = $1`, /JoinApplication_fee/, boy, secretary.id);
  // A member who came through an application is kept, as every member.
  await sqlRejects(`DELETE FROM "Member" WHERE "id" = $1`, /RF_|violates|foreign key/, a.memberId);
  // The step history shows the acceptance with its author.
  const screen = await getJoinApplication(secretary.actor, boy);
  assert.equal(screen.application.status, "ACCEPTED");
  assert.ok(screen.history.some((h) => h.from === "IN_PROGRESS" && h.to === "ACCEPTED" && h.by === "ts9b"));
});
