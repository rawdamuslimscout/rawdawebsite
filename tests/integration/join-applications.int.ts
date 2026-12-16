import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import {
  addJoinNote,
  correctJoinApplication,
  correctJoinFamily,
  countNewJoinApplications,
  eraseJoinApplication,
  getJoinApplication,
  getJoinSettings,
  getPublicJoinSettings,
  getWorkspace,
  listJoinApplications,
  receiveJoinApplication,
  removeJoinNote,
  setJoinApplicationStep,
  takeJoinApplication,
  updateJoinSettings,
  type Actor,
  type JoinFormInput,
} from "@/modules/registry";
import { beirutToday } from "@/modules/registry/activities";
import { createOrg, day, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// Increment 9a: online join applications, received and followed up (09, D109).
// Anyone may fill the form, saying who they are to the applicant; one form
// for up to five children, one application each. The troop secretary
// processes them (applications.process), the troop leader reads them. The
// form is closed until someone who processes applications opens it.
// «حذف بيانات الطلب» erases a decided application's personal data by hand,
// and the audit log never holds it.

const DAY = 86_400_000;
const today = beirutToday();
const d = (offset: number) => new Date(today.getTime() + offset * DAY).toISOString().slice(0, 10);

let org: Org;
let admin: Actor;
let secretary: { id: string; actor: Actor }; // processes applications
let troopLeader: Actor; // reads them
let unitLeader: Actor; // nothing here
let editor: Actor; // site content only

// A family of two children (test 3); followed up and erased later.
let familyRef: string;
let ahmad: string; // child 1
let sara: string; // child 2
// A second form, from a friend of the family.
let friendRef: string;
let omar: string;

const child = (over: Partial<JoinFormInput["children"][number]> = {}) => ({
  fullName: "أحمد محمد الأيوبي",
  gender: "MALE" as const,
  dateOfBirth: "2015-03-01",
  isRawdaPupil: true,
  ...over,
});
const form = (over: Partial<JoinFormInput> = {}): JoinFormInput => ({
  fillerName: "محمد الأيوبي",
  fillerRelation: "FATHER",
  fatherPhone: "03 123 456",
  governorateId: "gov_north",
  district: "طرابلس",
  heardFrom: "أصدقاء في الفوج",
  notes: "يفضّل التواصل مساءً",
  declaration: true,
  children: [child()],
  ...over,
});

/** Personal data of the first family: none of it may ever reach the audit log. */
const PERSONAL = ["أحمد", "سارة", "الأيوبي", "3123456", "70123456", "مساءً", "فوج المستقبل", "سبب الاعتذار السرّي", "اتصلت بالأمّ"];

const auditsOf = (resource: string, targetId: string) =>
  prisma.auditLog.findMany({ where: { resource, targetId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
const app = (id: string) => prisma.joinApplication.findUniqueOrThrow({ where: { id } });
const submissionOf = async (id: string) => prisma.joinSubmission.findUniqueOrThrow({ where: { id: (await app(id)).submissionId } });

before(async () => {
  org = await createOrg("p9a");
  admin = org.actor;
  secretary = await userWith("ts9a", { role: "troop_secretary", org: true });
  troopLeader = (await userWith("tl9a", { role: "troop_leader", org: true })).actor;
  unitLeader = (await userWith("ul9a", { role: "unit_leader", unitId: org.scoutsA.id })).actor;
  editor = (await userWith("ed9a", { role: "site_editor", org: true })).actor;
});

after(async () => {
  // Shared by every test file: the form goes back to closed, as shipped.
  try {
    await prisma.joinSettings.update({ where: { id: "join" }, data: { isOpen: false, closedMessage: "", replyDays: 7, updatedById: null } });
  } finally {
    await prisma.$disconnect();
  }
});

test("the migration: the troop secretary processes applications, the troop leader reads them; logged; the form starts closed", async () => {
  const holders = async (permission: string) =>
    (await prisma.rolePermission.findMany({ where: { permission }, select: { roleId: true }, orderBy: { roleId: "asc" } })).map((h) => h.roleId);
  assert.deepEqual(await holders("applications.process"), ["role_troop_secretary"]);
  // The deputy reads what the troop leader reads (D115).
  assert.deepEqual(await holders("applications.read"), ["role_deputy_troop_leader", "role_troop_leader", "role_troop_secretary"]);
  const logged = await prisma.auditLog.findMany({ where: { id: { startsWith: "audit_9a_" } }, orderBy: { id: "asc" } });
  assert.equal(logged.length, 3);
  for (const entry of logged) {
    assert.equal(entry.action, "role.permissions");
    assert.match(entry.meta, /migration 20261214220000_join_applications/);
  }
  assert.equal(logged.filter((e) => /"removed" ?: ?"applications\.process"/.test(e.meta)).length, 1);
  assert.equal(logged.filter((e) => /"added" ?: ?"applications\.(read|process)"/.test(e.meta)).length, 2);
  const secretaryRole = await prisma.role.findUniqueOrThrow({ where: { id: "role_troop_secretary" } });
  // Since 10a (D111): «…، وطلبات الانتساب، وتنزيل التقارير.»
  assert.match(secretaryRole.description, /وشارات الأعضاء، وطلبات الانتساب[،.]/);
  const leaderRole = await prisma.role.findUniqueOrThrow({ where: { id: "role_troop_leader" } });
  assert.match(leaderRole.description, /معالجة طلبات الانتساب/);
  assert.match(leaderRole.description, /الاطّلاع على طلبات الانتساب/);
  const settings = await prisma.joinSettings.findUniqueOrThrow({ where: { id: "join" } });
  assert.equal(settings.isOpen, false);
  assert.equal(settings.replyDays, 7);
  assert.deepEqual(await getPublicJoinSettings(), { isOpen: false, closedMessage: "", replyDays: 7 });
});

test("a closed form receives nothing; only those who process applications open it; the log holds no message", async () => {
  await rejectsWith(receiveJoinApplication(form()), "JOIN_FORM_CLOSED");
  assert.equal(await prisma.joinSubmission.count(), 0);

  for (const actor of [troopLeader, unitLeader, editor]) {
    await rejectsWith(updateJoinSettings(actor, { isOpen: true, replyDays: 5 }), "FORBIDDEN");
  }
  assert.equal((await getJoinSettings(troopLeader)).canEdit, false);
  await rejectsWith(getJoinSettings(unitLeader), "FORBIDDEN");
  await rejectsWith(getJoinSettings(editor), "FORBIDDEN");
  await rejectsWith(updateJoinSettings(secretary.actor, { isOpen: true, replyDays: 0 }), "INVALID_INPUT");
  await rejectsWith(updateJoinSettings(secretary.actor, { isOpen: true, replyDays: 61 }), "INVALID_INPUT");

  await updateJoinSettings(secretary.actor, { isOpen: false, closedMessage: "يُفتح الانتساب في أيلول", replyDays: 7 });
  assert.deepEqual(await getPublicJoinSettings(), { isOpen: false, closedMessage: "يُفتح الانتساب في أيلول", replyDays: 7 });
  await updateJoinSettings(secretary.actor, { isOpen: true, closedMessage: "يُفتح الانتساب في أيلول", replyDays: 5 });
  const settings = await getJoinSettings(secretary.actor);
  assert.equal(settings.isOpen, true);
  assert.equal(settings.canEdit, true);
  assert.equal(settings.updatedBy, "ts9a");

  const logged = await prisma.auditLog.findMany({ where: { action: "application.settings" }, orderBy: { createdAt: "asc" } });
  assert.equal(logged.length, 2);
  assert.match(logged[1].meta, /"opened":true/);
  assert.match(logged[0].meta, /"message":true/);
  for (const entry of logged) assert.ok(!entry.meta.includes("أيلول"), "the message is not logged");
  assert.equal(logged[1].adminId, secretary.id);
});

test("a family's form: one submission, one application per child, a reference; the database's clock; nothing personal logged", async () => {
  const before = Date.now();
  const result = await receiveJoinApplication(
    form({
      motherPhone: "70 123 456",
      children: [
        child(),
        child({
          fullName: "سارة محمد الأيوبي",
          gender: "FEMALE",
          dateOfBirth: "2018-05-05",
          isRawdaPupil: false,
          school: "مدرسة النور",
          schoolClass: "الثاني",
          previousTroopId: "troop_other",
          previousTroopOther: "فوج المستقبل",
          scoutingSinceYear: 2024,
          relativesInTroop: "ابن عمّها في الكشافة",
        }),
      ],
    }),
  );
  assert.match(result.reference, /^[1-9]\d{3}-\d{4}$/);
  assert.equal(result.replyDays, 5);
  familyRef = result.reference;

  const s = await prisma.joinSubmission.findUniqueOrThrow({ where: { reference: familyRef }, include: { applications: { orderBy: { position: "asc" } } } });
  assert.equal(s.fillerRelation, "FATHER");
  assert.equal(s.fatherPhoneE164, "+9613123456");
  assert.equal(s.motherPhoneE164, "+96170123456");
  assert.equal(s.fillerPhone, null, "a parent filling it gives no third number");
  assert.equal(s.governorateId, "gov_north");
  assert.equal(s.declarationVersion, "2026-12-14");
  assert.ok(Math.abs(s.receivedAt.getTime() - before) < 60_000, "received now, by the database's clock");
  assert.equal(s.declaredAt.getTime(), s.receivedAt.getTime());
  assert.equal(s.applications.length, 2);
  [ahmad, sara] = s.applications.map((a) => a.id);
  const [a1, a2] = s.applications;
  assert.deepEqual([a1.position, a1.status, a1.birthYear, a1.assignedToId, a1.previousTroopId, a1.scoutingSinceYear], [1, "NEW", 2015, null, null, null]);
  assert.deepEqual([a2.position, a2.gender, a2.birthYear, a2.isRawdaPupil], [2, "FEMALE", 2018, false]);
  assert.deepEqual([a2.previousTroopId, a2.previousTroopOther, a2.scoutingSinceYear], ["troop_other", "فوج المستقبل", 2024]);
  assert.equal(a1.createdAt.getTime(), s.receivedAt.getTime());

  const [logged] = await auditsOf("join-submission", s.id);
  assert.equal(logged.action, "application.receive");
  assert.equal(logged.adminId, null, "no account sends the form");
  assert.match(logged.meta, new RegExp(`"reference":"${familyRef}"`));
  assert.match(logged.meta, /"children":2/);
  for (const value of PERSONAL) assert.ok(!logged.meta.includes(value), value);
});

test("the form's checks: a parent's phone, the relation, the dates, the troop, five children, the declaration", async () => {
  const count = await prisma.joinSubmission.count();
  await rejectsWith(receiveJoinApplication(form({ fatherPhone: undefined })), "JOIN_PHONE_REQUIRED");
  await rejectsWith(receiveJoinApplication(form({ fillerRelation: "FRIEND", fillerPhone: "03 999 999", fatherPhone: undefined })), "JOIN_PHONE_REQUIRED");
  await rejectsWith(receiveJoinApplication(form({ fatherPhone: "612345678" })), "JOIN_PHONE_INVALID");
  await rejectsWith(receiveJoinApplication(form({ fatherPhone: "03-ABC" })), "INVALID_INPUT");
  await rejectsWith(receiveJoinApplication(form({ fillerRelation: "OTHER" })), "INVALID_INPUT");
  await rejectsWith(receiveJoinApplication(form({ fillerRelation: "UNCLE" as never })), "INVALID_INPUT");
  await rejectsWith(receiveJoinApplication(form({ children: [child({ dateOfBirth: d(1) })] })), "JOIN_BIRTH_DATE");
  await rejectsWith(receiveJoinApplication(form({ children: [child({ dateOfBirth: "1899-12-31" })] })), "JOIN_BIRTH_DATE");
  await rejectsWith(receiveJoinApplication(form({ children: [child({ dateOfBirth: "2015-02-30" })] })), "INVALID_INPUT");
  await rejectsWith(receiveJoinApplication(form({ children: [child({ previousTroopId: "troop_other" })] })), "INVALID_INPUT");
  await rejectsWith(receiveJoinApplication(form({ children: [child({ previousTroopId: "troop_nowhere" })] })), "INVALID_INPUT");
  await rejectsWith(receiveJoinApplication(form({ children: [child({ previousTroopId: "troop_music", scoutingSinceYear: 2010 })] })), "INVALID_INPUT");
  await rejectsWith(receiveJoinApplication(form({ children: [child({ fullName: "أ" })] })), "INVALID_INPUT");
  await rejectsWith(receiveJoinApplication(form({ children: [] })), "INVALID_INPUT");
  await rejectsWith(receiveJoinApplication(form({ children: Array.from({ length: 6 }, () => child()) })), "INVALID_INPUT");
  await rejectsWith(receiveJoinApplication(form({ declaration: false as never })), "INVALID_INPUT");
  await rejectsWith(receiveJoinApplication(form({ governorateId: "gov_atlantis" })), "INVALID_INPUT");
  assert.equal(await prisma.joinSubmission.count(), count, "nothing kept from a refused form");

  // A friend fills it, with their own number; a troop's name only for «فوج آخر», a year only with a troop.
  const result = await receiveJoinApplication(
    form({
      fillerName: "خالد صديق العائلة",
      fillerRelation: "FRIEND",
      fillerPhone: "81 123 456",
      fatherPhone: undefined,
      motherPhone: "76 555 444",
      governorateId: undefined,
      notes: undefined,
      children: [
        child({ fullName: "عمر خالد الحسن", dateOfBirth: "2009-01-10", previousTroopId: "troop_music", previousTroopOther: "لا يُحفظ", scoutingSinceYear: 2020 }),
        child({ fullName: "علي خالد الحسن", dateOfBirth: "2012-01-10", previousTroopId: "troop_none", scoutingSinceYear: 2020 }),
      ],
    }),
  );
  friendRef = result.reference;
  const s = await prisma.joinSubmission.findUniqueOrThrow({ where: { reference: friendRef }, include: { applications: { orderBy: { position: "asc" } } } });
  assert.deepEqual([s.fillerRelation, s.fillerPhoneE164, s.fatherPhone, s.motherPhoneE164], ["FRIEND", "+96181123456", null, "+96176555444"]);
  omar = s.applications[0].id;
  assert.deepEqual([s.applications[0].previousTroopOther, s.applications[0].scoutingSinceYear], ["", 2020]);
  assert.deepEqual([s.applications[1].previousTroopId, s.applications[1].scoutingSinceYear], ["troop_none", null]);
});

test("readers of applications read them; those who process them act; nobody else sees anything", async () => {
  const list = await listJoinApplications(troopLeader);
  assert.equal(list.canProcess, false);
  assert.equal(list.total, 4);
  assert.deepEqual(list.counts, { NEW: 4, IN_PROGRESS: 0, WAITING: 0, ACCEPTED: 0, DECLINED: 0, WITHDRAWN: 0, DISCARDED: 0 });
  assert.equal((await listJoinApplications(secretary.actor)).canProcess, true);
  for (const actor of [unitLeader, editor]) {
    await rejectsWith(listJoinApplications(actor), "FORBIDDEN");
    await rejectsWith(getJoinApplication(actor, ahmad), "FORBIDDEN");
    assert.equal(await countNewJoinApplications(actor), null);
  }
  const read = await getJoinApplication(troopLeader, ahmad);
  assert.equal(read.canProcess, false);
  assert.equal(read.lookups, null);
  assert.equal(read.submission.reference, familyRef);
  assert.deepEqual(read.siblings.map((s) => s.fullName), ["سارة محمد الأيوبي"]);
  assert.equal(read.application.age, Number(d(0).slice(0, 4)) - 2015 - (d(0).slice(5) < "03-01" ? 1 : 0));
  await rejectsWith(takeJoinApplication(troopLeader, { id: ahmad }), "FORBIDDEN");
  await rejectsWith(setJoinApplicationStep(troopLeader, { id: ahmad, from: "NEW", to: "WAITING" }), "FORBIDDEN");
  await rejectsWith(addJoinNote(troopLeader, { applicationId: ahmad, day: d(0), kind: "NOTE", text: "x" }), "FORBIDDEN");
  await rejectsWith(correctJoinApplication(troopLeader, { id: ahmad, fullName: "x y" }), "FORBIDDEN");
  await rejectsWith(eraseJoinApplication(troopLeader, { id: ahmad }), "FORBIDDEN");
  await rejectsWith(getJoinApplication(troopLeader, "join_unknown"), "JOIN_APPLICATION_NOT_FOUND");
  const count = await countNewJoinApplications(troopLeader);
  assert.deepEqual(count, { count: 4, oldestDays: 0 });
  assert.equal((await getWorkspace(troopLeader)).sections.applications, true);
  assert.equal((await getWorkspace(secretary.actor)).sections.applications, true);
  assert.equal((await getWorkspace(unitLeader)).sections.applications, false);
});

test("taking one and its steps: dated by the database, in the history, a stale step refused, reasons where needed", async () => {
  await takeJoinApplication(secretary.actor, { id: ahmad });
  let row = await app(ahmad);
  assert.deepEqual([row.status, row.assignedToId, row.statusChangedById], ["IN_PROGRESS", secretary.id, secretary.id]);
  assert.ok(row.statusChangedAt);
  // A second reader acting on what they saw before: refused, not overwritten.
  await rejectsWith(setJoinApplicationStep(secretary.actor, { id: ahmad, from: "NEW", to: "WAITING" }), "JOIN_STATUS_STALE");
  await rejectsWith(setJoinApplicationStep(secretary.actor, { id: ahmad, from: "IN_PROGRESS", to: "IN_PROGRESS" }), "JOIN_UNCHANGED");
  await rejectsWith(setJoinApplicationStep(secretary.actor, { id: ahmad, from: "IN_PROGRESS", to: "ACCEPTED" }), "JOIN_ACCEPT_VIA");
  await rejectsWith(setJoinApplicationStep(secretary.actor, { id: ahmad, from: "IN_PROGRESS", to: "NEW" }), "JOIN_STEP_NOT_ALLOWED");
  await rejectsWith(setJoinApplicationStep(secretary.actor, { id: ahmad, from: "IN_PROGRESS", to: "DECLINED" }), "JOIN_REASON_REQUIRED");
  await rejectsWith(setJoinApplicationStep(secretary.actor, { id: ahmad, from: "IN_PROGRESS", to: "DISCARDED", reason: "  " }), "JOIN_REASON_REQUIRED");

  await setJoinApplicationStep(secretary.actor, { id: ahmad, from: "IN_PROGRESS", to: "WAITING" });
  await setJoinApplicationStep(secretary.actor, { id: ahmad, from: "WAITING", to: "DECLINED", reason: "سبب الاعتذار السرّي" });
  row = await app(ahmad);
  assert.deepEqual([row.status, row.statusReason], ["DECLINED", "سبب الاعتذار السرّي"]);
  await rejectsWith(takeJoinApplication(secretary.actor, { id: ahmad }), "JOIN_CLOSED");
  await rejectsWith(setJoinApplicationStep(secretary.actor, { id: ahmad, from: "DECLINED", to: "WAITING" }), "JOIN_STEP_NOT_ALLOWED");
  await rejectsWith(setJoinApplicationStep(secretary.actor, { id: ahmad, from: "DECLINED", to: "IN_PROGRESS" }), "JOIN_REASON_REQUIRED");
  // Reopened, then declined again: the family called back, then changed their mind.
  await setJoinApplicationStep(secretary.actor, { id: ahmad, from: "DECLINED", to: "IN_PROGRESS", reason: "عادت العائلة وطلبت المتابعة" });
  await setJoinApplicationStep(secretary.actor, { id: ahmad, from: "IN_PROGRESS", to: "DECLINED", reason: "سبب الاعتذار السرّي" });

  const screen = await getJoinApplication(secretary.actor, ahmad);
  assert.deepEqual(
    screen.history.map((h) => [h.from, h.to, h.by]),
    [
      ["NEW", "IN_PROGRESS", "ts9a"],
      ["IN_PROGRESS", "WAITING", "ts9a"],
      ["WAITING", "DECLINED", "ts9a"],
      ["DECLINED", "IN_PROGRESS", "ts9a"],
      ["IN_PROGRESS", "DECLINED", "ts9a"],
    ],
  );
  assert.deepEqual(screen.application.nextSteps, ["IN_PROGRESS"]);
  assert.equal(screen.application.erasable, true);
  assert.equal(screen.application.open, false);
  assert.equal(screen.submission.open, true, "the sister's application is still open");

  const logged = await auditsOf("join-application", ahmad);
  assert.deepEqual(logged.map((e) => e.action), ["application.take", "application.step", "application.step", "application.step", "application.step"]);
  assert.match(logged[2].meta, /"from":"WAITING","to":"DECLINED","reason":true/);
  for (const e of logged) assert.match(e.meta, new RegExp(`"reference":"${familyRef}"`));
});

test("notes: dated, never in the future nor before the application; removed with a reason, kept for those who process", async () => {
  // The sister's application, taken from the list by another way: a step straight from «جديد».
  await setJoinApplicationStep(secretary.actor, { id: sara, from: "NEW", to: "WAITING" });
  const { id: note } = await addJoinNote(secretary.actor, { applicationId: sara, day: d(0), kind: "CONTACT", text: "اتصلت بالأمّ، تنتظر الموعد" });
  await rejectsWith(addJoinNote(secretary.actor, { applicationId: sara, day: d(1), kind: "NOTE", text: "غدًا" }), "JOIN_NOTE_FUTURE");
  await rejectsWith(addJoinNote(secretary.actor, { applicationId: sara, day: d(-1), kind: "NOTE", text: "قبل الطلب" }), "JOIN_NOTE_BEFORE");
  await rejectsWith(addJoinNote(secretary.actor, { applicationId: sara, day: d(0), kind: "NOTE", text: "   " }), "INVALID_INPUT");
  await rejectsWith(removeJoinNote(troopLeader, { noteId: note, reason: "خطأ" }), "FORBIDDEN");
  await addJoinNote(secretary.actor, { applicationId: sara, day: d(0), kind: "TRIAL", text: "حضرت اجتماعًا تجريبيًا" });
  await rejectsWith(removeJoinNote(secretary.actor, { noteId: note, reason: " " }), "INVALID_INPUT");
  await removeJoinNote(secretary.actor, { noteId: note, reason: "كُتبت في الطلب الخطأ" });
  await rejectsWith(removeJoinNote(secretary.actor, { noteId: note, reason: "مرة أخرى" }), "HISTORY_IMMUTABLE");

  const forLeader = await getJoinApplication(troopLeader, sara);
  assert.deepEqual(forLeader.notes.map((n) => n.kind), ["TRIAL"], "a removed note is for those who process");
  const forSecretary = await getJoinApplication(secretary.actor, sara);
  const removed = forSecretary.notes.find((n) => n.id === note)!;
  assert.deepEqual([removed.removeReason, removed.removedBy, removed.text], ["كُتبت في الطلب الخطأ", "ts9a", "اتصلت بالأمّ، تنتظر الموعد"]);

  const logged = await auditsOf("join-application", sara);
  assert.deepEqual(logged.map((e) => e.action), ["application.step", "application.note", "application.note", "application.note.remove"]);
  for (const e of logged) for (const value of PERSONAL) assert.ok(!e.meta.includes(value), value);
});

test("corrections while open: the child's and the family's data; the log names the fields, never the values", async () => {
  await correctJoinApplication(secretary.actor, { id: sara, fullName: "سارة محمد الأيوبي ", dateOfBirth: "2018-06-05" });
  let row = await app(sara);
  assert.deepEqual([row.fullName, day(row.dateOfBirth), row.birthYear], ["سارة محمد الأيوبي", "2018-06-05", 2018]);
  // Another troop than «فوج آخر»: its name is not kept.
  await correctJoinApplication(secretary.actor, { id: sara, previousTroopId: "troop_music", previousTroopOther: "فوج المستقبل" });
  row = await app(sara);
  assert.deepEqual([row.previousTroopId, row.previousTroopOther, row.scoutingSinceYear], ["troop_music", "", 2024]);
  await rejectsWith(correctJoinApplication(secretary.actor, { id: sara, dateOfBirth: d(2) }), "JOIN_BIRTH_DATE");
  await rejectsWith(correctJoinApplication(secretary.actor, { id: ahmad, fullName: "أحمد آخر" }), "JOIN_CLOSED");

  await correctJoinFamily(secretary.actor, { applicationId: sara, fatherPhone: "", motherPhone: "70 123 457" });
  const s = await submissionOf(sara);
  assert.deepEqual([s.fatherPhone, s.fatherPhoneE164, s.motherPhoneE164], [null, null, "+96170123457"]);
  await rejectsWith(correctJoinFamily(secretary.actor, { applicationId: sara, motherPhone: "" }), "JOIN_PHONE_REQUIRED");
  await rejectsWith(correctJoinFamily(troopLeader, { applicationId: sara, district: "الميناء" }), "FORBIDDEN");

  const logged = (await auditsOf("join-application", sara)).filter((e) => e.action.endsWith("correct"));
  assert.deepEqual(
    logged.map((e) => [e.action, JSON.parse(e.meta).fields]),
    [
      ["application.correct", "dateOfBirth"],
      ["application.correct", "previousTroopId,previousTroopOther"],
      ["application.family.correct", "fatherPhone,motherPhone"],
    ],
  );
  for (const e of logged) for (const value of PERSONAL) assert.ok(!e.meta.includes(value), value);
});

test("list, search and the home card's count", async () => {
  const byRef = await listJoinApplications(secretary.actor, { filter: "ALL", q: familyRef.replace("-", " ") });
  assert.deepEqual(byRef.rows.map((r) => r.fullName).sort(), ["أحمد محمد الأيوبي", "سارة محمد الأيوبي"]);
  const byPhone = await listJoinApplications(secretary.actor, { filter: "ALL", q: "76/555444" });
  assert.deepEqual(byPhone.rows.map((r) => r.id).sort(), (await prisma.joinApplication.findMany({ where: { submission: { reference: friendRef } }, select: { id: true } })).map((r) => r.id).sort());
  const byName = await listJoinApplications(secretary.actor, { filter: "ALL", q: "الحسن" });
  assert.equal(byName.total, 2);
  const open = await listJoinApplications(secretary.actor);
  assert.equal(open.filter, "OPEN");
  assert.deepEqual(open.rows.map((r) => r.status).sort(), ["NEW", "NEW", "WAITING"]);
  const declined = await listJoinApplications(secretary.actor, { filter: "DECLINED" });
  assert.deepEqual(declined.rows.map((r) => r.id), [ahmad]);
  assert.deepEqual((await countNewJoinApplications(secretary.actor))?.count, 2);
  await rejectsWith(listJoinApplications(secretary.actor, { filter: "LOST" as never }), "INVALID_INPUT");
});

test("«حذف بيانات الطلب»: by hand, decided applications only, the child first and the family last; the line stays; nothing in the log", async () => {
  await rejectsWith(eraseJoinApplication(secretary.actor, { id: sara }), "JOIN_ERASE_NOT_DECIDED");
  await rejectsWith(eraseJoinApplication(secretary.actor, { id: omar }), "JOIN_ERASE_NOT_DECIDED");

  // The note written on Ahmad's application before the erasure.
  await setJoinApplicationStep(secretary.actor, { id: ahmad, from: "DECLINED", to: "IN_PROGRESS", reason: "اتصلت بالأمّ مجددًا" });
  await addJoinNote(secretary.actor, { applicationId: ahmad, day: d(0), kind: "CONTACT", text: "اتصلت بالأمّ: لا يناسبهم الموعد" });
  await setJoinApplicationStep(secretary.actor, { id: ahmad, from: "IN_PROGRESS", to: "WITHDRAWN" });
  await eraseJoinApplication(secretary.actor, { id: ahmad });
  const erased = await app(ahmad);
  assert.deepEqual(
    [erased.fullName, erased.dateOfBirth, erased.school, erased.statusReason, erased.status, erased.gender, erased.birthYear, erased.isRawdaPupil, erased.erasedById],
    ["", null, "", "", "WITHDRAWN", "MALE", 2015, true, secretary.id],
  );
  assert.ok(erased.erasedAt);
  const notes = await prisma.joinApplicationNote.findMany({ where: { applicationId: ahmad } });
  assert.ok(notes.length > 0 && notes.every((n) => n.text === "" && n.erasedAt), "the notes' text goes with it");
  let s = await submissionOf(ahmad);
  assert.equal(s.erasedAt, null, "the sister's application still needs the family's part");
  assert.equal(s.motherPhoneE164, "+96170123457");

  for (const step of [
    () => takeJoinApplication(secretary.actor, { id: ahmad }),
    () => setJoinApplicationStep(secretary.actor, { id: ahmad, from: "WITHDRAWN", to: "IN_PROGRESS", reason: "x" }),
    () => addJoinNote(secretary.actor, { applicationId: ahmad, day: d(0), kind: "NOTE", text: "x" }),
    () => eraseJoinApplication(secretary.actor, { id: ahmad }),
  ]) {
    await rejectsWith(step(), "JOIN_ERASED");
  }
  const screen = await getJoinApplication(secretary.actor, ahmad);
  assert.deepEqual([screen.application.nextSteps, screen.application.erasable, screen.application.open], [[], false, false]);
  assert.equal(screen.history.length, 7, "the steps stay");

  // The sister's application is set aside, then erased: the family's part goes with it.
  await setJoinApplicationStep(secretary.actor, { id: sara, from: "WAITING", to: "DISCARDED", reason: "سبب الاعتذار السرّي" });
  await rejectsWith(correctJoinFamily(secretary.actor, { applicationId: sara, district: "الميناء" }), "JOIN_CLOSED");
  await eraseJoinApplication(secretary.actor, { id: sara });
  s = await submissionOf(sara);
  assert.ok(s.erasedAt);
  assert.deepEqual(
    [s.fillerName, s.fatherPhone, s.motherPhone, s.motherPhoneE164, s.governorateId, s.district, s.heardFrom, s.notes, s.reference, s.fillerRelation],
    ["", null, null, null, null, "", "", "", familyRef, "FATHER"],
  );
  assert.equal((await listJoinApplications(secretary.actor, { filter: "ALL", q: "الأيوبي" })).total, 0);
  assert.equal((await listJoinApplications(secretary.actor, { filter: "ALL", q: "70 123 457" })).total, 0);
  const counted = await listJoinApplications(secretary.actor, { filter: "ALL", q: familyRef });
  assert.deepEqual(counted.rows.map((r) => [r.erased, r.birthYear]).sort(), [[true, 2015], [true, 2018]], "the lines stay for the figures");

  // Nothing personal anywhere in the log, for either form.
  const all = await prisma.auditLog.findMany({ where: { action: { startsWith: "application." } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  for (const e of all) for (const value of PERSONAL) assert.ok(!e.meta.includes(value), `${e.action}: ${value}`);
  const erasures = all.filter((e) => e.action === "application.erase").map((e) => JSON.parse(e.meta).family);
  assert.deepEqual(erasures, [false, true]);
});

test("the database holds the rules", async () => {
  const s = await prisma.joinSubmission.findUniqueOrThrow({ where: { reference: friendRef }, include: { applications: true } });
  await sqlRejects(`DELETE FROM "JoinSubmission" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, s.id);
  await sqlRejects(`DELETE FROM "JoinApplication" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, omar);
  await sqlRejects(`DELETE FROM "JoinSettings"`, /RF_APPEND_ONLY/);
  await sqlRejects(`INSERT INTO "JoinSettings" ("id", "updatedAt") VALUES ('other', now())`, /JoinSettings_one/);
  await sqlRejects(`UPDATE "JoinSettings" SET "replyDays" = 0`, /JoinSettings_values/);
  // A child added to a form received earlier.
  await sqlRejects(
    `INSERT INTO "JoinApplication" ("id", "submissionId", "position", "fullName", "gender", "dateOfBirth", "birthYear", "isRawdaPupil", "updatedAt")
     VALUES ('join_late', $1, 3, 'متأخّر', 'MALE', '2014-01-01', 2014, true, now())`,
    /RF_JOIN_LATE_CHILD/,
    s.id,
  );
  await sqlRejects(`UPDATE "JoinSubmission" SET "reference" = '1111-1111' WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, s.id);
  await sqlRejects(`UPDATE "JoinSubmission" SET "receivedAt" = now() - interval '1 day' WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, s.id);
  await sqlRejects(`UPDATE "JoinSubmission" SET "fatherPhone" = NULL, "motherPhone" = NULL, "motherPhoneE164" = NULL WHERE "id" = $1`, /JoinSubmission_required/, s.id);
  await sqlRejects(`UPDATE "JoinSubmission" SET "fatherPhoneE164" = '+9613000000' WHERE "id" = $1`, /JoinSubmission_phones/, s.id);
  // The family's part is erased last, and only through the children.
  await sqlRejects(
    `UPDATE "JoinSubmission" SET "erasedAt" = now(), "erasedById" = $2, "fillerName" = '', "fillerPhone" = NULL, "fillerPhoneE164" = NULL,
       "motherPhone" = NULL, "motherPhoneE164" = NULL, "district" = '', "heardFrom" = '' WHERE "id" = $1`,
    /RF_JOIN_ERASE_ORDER/,
    s.id,
    secretary.id,
  );
  // Steps: those of 09 §3, with their author; a new application is never accepted straight away (9b).
  await sqlRejects(`UPDATE "JoinApplication" SET "status" = 'WAITING' WHERE "id" = $1`, /RF_JOIN_STEP_AUTHOR/, omar);
  await sqlRejects(`UPDATE "JoinApplication" SET "status" = 'ACCEPTED', "statusChangedById" = $2 WHERE "id" = $1`, /RF_JOIN_STEP_NOT_ALLOWED/, omar, secretary.id);
  await sqlRejects(`UPDATE "JoinApplication" SET "status" = 'DECLINED', "statusChangedById" = $2 WHERE "id" = $1`, /JoinApplication_reason/, omar, secretary.id);
  await sqlRejects(`UPDATE "JoinApplication" SET "statusReason" = 'بلا مرحلة' WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, omar);
  await sqlRejects(`UPDATE "JoinApplication" SET "position" = 4 WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, omar);
  await sqlRejects(`UPDATE "JoinApplication" SET "dateOfBirth" = $2::date WHERE "id" = $1`, /RF_JOIN_BIRTH_DATE/, omar, d(3));
  await sqlRejects(
    `UPDATE "JoinApplication" SET "erasedAt" = now(), "erasedById" = $2, "fullName" = '', "dateOfBirth" = NULL, "previousTroopId" = NULL, "scoutingSinceYear" = NULL WHERE "id" = $1`,
    /RF_JOIN_ERASE_NOT_DECIDED/,
    omar,
    secretary.id,
  );
  // An erased application is frozen; its history and notes too.
  await sqlRejects(`UPDATE "JoinApplication" SET "isRawdaPupil" = false WHERE "id" = $1`, /RF_JOIN_ERASED/, ahmad);
  await sqlRejects(`UPDATE "JoinApplicationStatusChange" SET "toStatus" = 'WAITING' WHERE "applicationId" = $1`, /RF_APPEND_ONLY/, ahmad);
  await sqlRejects(
    `INSERT INTO "JoinApplicationStatusChange" ("id", "applicationId", "fromStatus", "toStatus", "changedById", "changedAt")
     VALUES ('jstep_forged', $1, 'NEW', 'DISCARDED', $2, now())`,
    /RF_JOIN_STEP_FORGED/,
    omar,
    secretary.id,
  );
  await sqlRejects(`UPDATE "JoinApplicationNote" SET "text" = 'مستعاد' WHERE "applicationId" = $1`, /RF_JOIN_ERASED/, ahmad);
  await sqlRejects(`DELETE FROM "JoinApplicationNote" WHERE "applicationId" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, sara);
  // A note is removed, never rewritten, and never erased before its application.
  const { id: note } = await addJoinNote(secretary.actor, { applicationId: omar, day: d(0), kind: "NOTE", text: "ملاحظة أولى" });
  await sqlRejects(`UPDATE "JoinApplicationNote" SET "text" = 'ملاحظة معدّلة' WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, note);
  await sqlRejects(`UPDATE "JoinApplicationNote" SET "text" = '', "erasedAt" = now() WHERE "id" = $1`, /RF_JOIN_ERASE_ORDER/, note);
  await sqlRejects(`UPDATE "JoinApplicationNote" SET "day" = $2::date WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, note, d(-1));
});
