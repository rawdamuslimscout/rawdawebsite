import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import {
  appoint,
  changeMembershipStatus,
  createGroup,
  createMember,
  endMembership,
  exportReport,
  getReportsIndex,
  getWorkspace,
  joinGroup,
  placeInUnit,
  runReport,
  submitForReview,
  type Actor,
  type ReportResult,
  type ReportTable,
} from "@/modules/registry";
import { beirutToday } from "@/modules/registry/activities";
import { beirutDayOf, isoDay, nextScoutingYearStart, scoutingYear, scoutingYearOf } from "@/modules/registry/report-rules";
import { createOrg, position, rejectsWith, userWith, type Org } from "./registry-fixtures";

// Increment 10a: reports and exports (10, D111). Statistics and lists read
// when opened, limited to the reader's scope (reports.view and members.read);
// downloads need reports.export, which the migration gives the troop
// secretary too, and are logged without a value. Other test files share the
// database, so figures are read on this file's own units.

const DAY = 86_400_000;
const today = beirutToday();
const d = (offset: number) => new Date(today.getTime() + offset * DAY).toISOString().slice(0, 10);
/** A date of birth making someone `years` old exactly on `on`. */
const bornYearsBefore = (on: Date, years: number) => `${on.getUTCFullYear() - years}${isoDay(on).slice(4)}`;

let org: Org;
let admin: Actor;
let troopLeader: Actor;
let secretary: Actor;
let unitLeader: Actor; // unit leader of scoutsA
let groupViewer: Actor; // viewer of one group of scoutsA
let editor: Actor;

let c1: string; // cubs, boy, 10 at the next scouting year: past his stage then
let c2: string; // cubs, girl, 8 then
let c3: string; // cubs, boy, no date of birth
let s1: string; // scoutsA, suspended on d(-10)
let s2: string; // scoutsA, girl, membership ended on d(-2) (withdrew)
let s3: string; // scoutsA, joined on d(-3)
let leader: string; // scoutsA, unit leader
let b1: string; // scoutsB, suspended on d(-20), reactivated on d(-15)

const C1_BIRTH = bornYearsBefore(nextScoutingYearStart(today), 10);

async function member(name: string, unitId: string, start: string, extra: { gender?: "MALE" | "FEMALE"; dateOfBirth?: string } = {}) {
  const m = await createMember(admin, { fullName: name, gender: extra.gender ?? "MALE", dateOfBirth: extra.dateOfBirth ?? null });
  await placeInUnit(admin, { memberId: m.id, unitId, startDate: start });
  return m.id;
}

/** A table by its title. */
const table = (r: ReportResult, title: string): ReportTable => {
  const t = r.tables.find((x) => x.title === title);
  assert.ok(t, `table «${title}» in ${r.key}: ${r.tables.map((x) => x.title).join(", ")}`);
  return t;
};
/** The cell of the row whose first cell is `row`, in the column `column`. */
const cell = (t: ReportTable, row: string, column: string) => {
  const r = t.rows.find((x) => x[0] === row);
  assert.ok(r, `row «${row}» in «${t.title}»: ${t.rows.map((x) => x[0]).join(", ")}`);
  const i = t.columns.findIndex((c) => c.label === column);
  assert.ok(i >= 0, `column «${column}» in «${t.title}»`);
  return r[i];
};
const firstCells = (t: ReportTable) => t.rows.map((r) => r[0]);

before(async () => {
  org = await createOrg("p10");
  admin = org.actor;
  troopLeader = (await userWith("tl10", { role: "troop_leader", org: true })).actor;
  secretary = (await userWith("ts10", { role: "troop_secretary", org: true })).actor;
  unitLeader = (await userWith("ul10", { role: "unit_leader", unitId: org.scoutsA.id })).actor;
  editor = (await userWith("ed10", { role: "site_editor", org: true })).actor;

  const next = nextScoutingYearStart(today);
  c1 = await member("كريم 10a", org.cubs.id, d(-400), { dateOfBirth: C1_BIRTH });
  c2 = await member("لمى 10a", org.cubs.id, d(-400), { gender: "FEMALE", dateOfBirth: bornYearsBefore(next, 8) });
  c3 = await member("مازن 10a", org.cubs.id, d(-400));
  s1 = await member("نادر 10a", org.scoutsA.id, d(-400));
  s2 = await member("هالة 10a", org.scoutsA.id, d(-400), { gender: "FEMALE" });
  s3 = await member("وسيم 10a", org.scoutsA.id, d(-3));
  leader = await member("يوسف 10a", org.scoutsA.id, d(-400), { dateOfBirth: "1990-05-05" });
  b1 = await member("زياد 10a", org.scoutsB.id, d(-400));

  await changeMembershipStatus(admin, { memberId: s1, toStatus: "SUSPENDED", effectiveOn: d(-10) });
  await endMembership(admin, { memberId: s2, effectiveOn: d(-2), endReason: "WITHDREW" });
  await changeMembershipStatus(admin, { memberId: b1, toStatus: "SUSPENDED", effectiveOn: d(-20) });
  await changeMembershipStatus(admin, { memberId: b1, toStatus: "ACTIVE", effectiveOn: d(-15) });
  await appoint(admin, { memberId: leader, positionId: (await position("unit_leader")).id, startDate: d(-100) });

  const group = await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة 10a" });
  await joinGroup(admin, { memberId: s3, groupId: group.id, startDate: d(-3) });
  groupViewer = (await userWith("gv10", { role: "viewer", groupId: group.id })).actor;
  await submitForReview(admin, { memberId: leader });
});

after(async () => {
  await prisma.$disconnect();
});

test("the migration: the troop secretary downloads reports too, logged; nobody else gained it", async () => {
  // The shipped roles (other test files make roles of their own in the shared database).
  const holders = (
    await prisma.rolePermission.findMany({ where: { permission: "reports.export", role: { isSystem: true } }, select: { role: { select: { key: true } } } })
  ).map((r) => r.role.key);
  assert.deepEqual(holders.sort(), ["troop_leader", "troop_secretary"]);
  const audit = await prisma.auditLog.findMany({ where: { id: { startsWith: "audit_d111_" } } });
  assert.equal(audit.length, 1);
  assert.equal(audit[0].action, "role.permissions");
  assert.equal(audit[0].targetId, "role_troop_secretary");
  assert.deepEqual(JSON.parse(audit[0].meta ?? "{}"), {
    key: "troop_secretary",
    added: "reports.export",
    by: "migration 20261215120000_reports_troop_secretary",
  });
  const role = await prisma.role.findUniqueOrThrow({ where: { key: "troop_secretary" } });
  assert.match(role.description, /وتنزيل التقارير\.$/);
});

test("who sees «التقارير»: reports.view in any scope; each report as the reader's permissions allow", async () => {
  assert.equal((await getWorkspace(troopLeader)).sections.reports, true);
  assert.equal((await getWorkspace(unitLeader)).sections.reports, true);
  assert.equal((await getWorkspace(groupViewer)).sections.reports, true);
  assert.equal((await getWorkspace(editor)).sections.reports, false);
  await rejectsWith(getReportsIndex(editor), "FORBIDDEN");
  await rejectsWith(runReport(editor, "troop"), "FORBIDDEN");

  const keys = (groups: Awaited<ReturnType<typeof getReportsIndex>>) => groups.flatMap((g) => g.reports.map((r) => r.key));
  const all = ["troop", "movement", "members", "moving-up", "files", "positions", "attendance", "applications"];
  assert.deepEqual(keys(await getReportsIndex(troopLeader)), all);
  // Readers of health data also find the activity's health sheet (10c), which opens from the activity.
  assert.deepEqual(keys(await getReportsIndex(secretary)), [...all, "health-sheet"]);
  // The applications are the troop's (applications.read at troop level): not a unit leader's.
  assert.deepEqual(keys(await getReportsIndex(unitLeader)), [...all.filter((k) => k !== "applications"), "health-sheet"]);
  await rejectsWith(runReport(unitLeader, "applications"), "FORBIDDEN");
  await rejectsWith(runReport(troopLeader, "nothing-here"), "REPORT_NOT_FOUND");
  await rejectsWith(runReport(troopLeader, "troop", { date: "2026-02-30" }), "INVALID_INPUT");
  await rejectsWith(runReport(troopLeader, "movement", { year: "26" }), "INVALID_INPUT");
});

test("the troop today: by unit and stage, boys and girls, leaders, suspended apart; on a past day as it was", async () => {
  const r = await runReport(troopLeader, "troop");
  assert.equal(r.filters.date, isoDay(today));
  const units = table(r, "حسب الوحدة");
  const A = org.scoutsA.title;
  // s3 and the leader; s1 suspended (apart), s2 ended.
  assert.equal(cell(units, A, "ذكور"), 2);
  assert.equal(cell(units, A, "إناث"), 0);
  assert.equal(cell(units, A, "المجموع"), 2);
  assert.equal(cell(units, A, "منهم يتولّون مهمّة"), 1);
  assert.equal(cell(units, A, "عضويتهم معلّقة"), 1);
  assert.equal(cell(units, org.cubs.title, "ذكور"), 2);
  assert.equal(cell(units, org.cubs.title, "إناث"), 1);
  assert.equal(cell(units, org.scoutsB.title, "المجموع"), 1);
  // Every unit of the troop is listed, even empty ones.
  assert.ok(firstCells(units).includes(org.rovers.title));
  assert.equal(units.total?.[0], "المجموع");
  // The stage table adds up to the same total.
  const stages = table(r, "حسب المرحلة");
  const totalColumn = stages.columns.findIndex((c) => c.label === "المجموع");
  assert.equal(stages.total?.[totalColumn], units.total?.[units.columns.findIndex((c) => c.label === "المجموع")]);

  // Four days ago: s3 had not joined, s2 was still a member, s1 already suspended.
  const past = await runReport(troopLeader, "troop", { date: d(-4) });
  const pastUnits = table(past, "حسب الوحدة");
  assert.equal(cell(pastUnits, A, "ذكور"), 1);
  assert.equal(cell(pastUnits, A, "إناث"), 1);
  assert.equal(cell(pastUnits, A, "عضويتهم معلّقة"), 1);
  // Before anyone of this file joined: nobody in its units.
  const before = await runReport(troopLeader, "troop", { date: d(-500) });
  assert.equal(cell(table(before, "حسب الوحدة"), A, "المجموع"), 0);
});

test("scope: a unit leader counts their unit's current members; a group's viewer their group's", async () => {
  const r = await runReport(unitLeader, "troop");
  const units = table(r, "حسب الوحدة");
  assert.deepEqual(firstCells(units), [org.scoutsA.title]);
  assert.equal(cell(units, org.scoutsA.title, "المجموع"), 2);
  assert.equal(r.canExport, false, "unit leaders download nothing (D111, question 5)");

  const g = await runReport(groupViewer, "troop");
  assert.deepEqual(firstCells(table(g, "حسب الوحدة")), [org.scoutsA.title]);
  assert.equal(cell(table(g, "حسب الوحدة"), org.scoutsA.title, "المجموع"), 1, "s3 only");
  // A unit outside their scope can't be asked for.
  await rejectsWith(runReport(unitLeader, "moving-up", { unit: org.cubs.id }), "FORBIDDEN");
  await rejectsWith(runReport(groupViewer, "files", { unit: org.scoutsB.id }), "FORBIDDEN");
});

test("the year's movement: joined, ended with its reason, suspended, reactivated, in the unit of the day", async () => {
  const r = await runReport(troopLeader, "movement", { from: d(-30), to: d(0) });
  assert.deepEqual(r.filters, { from: d(-30), to: d(0) });
  const units = table(r, "حسب الوحدة");
  const A = org.scoutsA.title;
  const B = org.scoutsB.title;
  assert.equal(cell(units, A, "انتسبوا"), 1);
  assert.equal(cell(units, A, "انتهت عضويتهم"), 1);
  assert.equal(cell(units, A, "عُلّقت عضويتهم"), 1);
  assert.equal(cell(units, A, "أُعيد تفعيل عضويتهم"), 0);
  assert.equal(cell(units, B, "عُلّقت عضويتهم"), 1);
  assert.equal(cell(units, B, "أُعيد تفعيل عضويتهم"), 1);
  assert.equal(cell(units, org.cubs.title, "انتسبوا"), 0);
  const reasons = table(r, "أسباب انتهاء العضوية");
  assert.ok((cell(reasons, "انسحب", "العدد") as number) >= 1);

  // A scouting year by default, the current one.
  const y = await runReport(troopLeader, "movement");
  assert.deepEqual(y.filters, { year: String(scoutingYearOf(today)) });
  assert.equal(y.options.years?.[0].value, String(scoutingYearOf(today)));
  // Before this file's members joined: nothing in its units.
  const old = await runReport(troopLeader, "movement", { year: String(scoutingYearOf(today) - 3) });
  assert.equal(cell(table(old, "حسب الوحدة"), A, "انتسبوا"), 0);

  // A unit leader doesn't read former members: the ended membership isn't counted for them.
  const mine = await runReport(unitLeader, "movement", { from: d(-30), to: d(0) });
  assert.equal(cell(table(mine, "حسب الوحدة"), A, "انتهت عضويتهم"), 0);
  assert.ok(mine.notes.some((n) => n.includes("الأعضاء السابقين")));
});

test("moving up: ages on the next scouting year's first day, compared with the unit's stage; never a date of birth", async () => {
  const r = await runReport(troopLeader, "moving-up", { unit: org.cubs.id });
  assert.equal(r.filters.date, isoDay(nextScoutingYearStart(today)));
  const out = table(r, "خارج أعمار مرحلتهم");
  assert.deepEqual(firstCells(out), ["كريم 10a"]);
  assert.equal(cell(out, "كريم 10a", "العمر"), 10);
  assert.equal(cell(out, "كريم 10a", "الملاحظة"), "تجاوز أعمار مرحلته");
  assert.match(String(cell(out, "كريم 10a", "مرحلة عمره")), /\(10–14\)/);
  assert.deepEqual(out.memberIds, [c1]);
  assert.deepEqual(firstCells(table(r, "لا يُعرف عمرهم")), ["مازن 10a"]);
  assert.ok(!JSON.stringify(r).includes(C1_BIRTH), "the date of birth is never shown");
  assert.ok(!JSON.stringify(r).includes(c2) && !JSON.stringify(r).includes("لمى 10a"), "in her stage's ages");

  // Today he is still 9: nobody out of range in the cubs.
  const now = await runReport(troopLeader, "moving-up", { unit: org.cubs.id, date: d(0) });
  assert.equal(table(now, "خارج أعمار مرحلتهم").rows.length, 0);
  // A leader in a unit shows with their task, to set aside.
  const scouts = await runReport(troopLeader, "moving-up", { unit: org.scoutsA.id });
  const row = table(scouts, "خارج أعمار مرحلتهم").rows.find((x) => x[0] === "يوسف 10a");
  assert.ok(row && typeof row[7] === "string" && row[7].length > 0);
});

test("files to complete: drafts, and each sent file's sections by state, health only for its readers", async () => {
  const r = await runReport(troopLeader, "files", { unit: org.scoutsA.id });
  const files = table(r, "الملفّات غير الموثّقة");
  assert.deepEqual([...firstCells(files)].sort(), ["نادر 10a", "وسيم 10a", "يوسف 10a"].sort());
  assert.equal(cell(files, "وسيم 10a", "حالة الملفّ"), "مسودّة");
  assert.equal(cell(files, "يوسف 10a", "حالة الملفّ"), "بانتظار المراجعة");
  const pending = String(cell(files, "يوسف 10a", "أقسام بانتظار التحقّق"));
  assert.match(pending, /المعلومات الشخصية/);
  assert.doesNotMatch(pending, /الوضع الصحي/, "the troop leader doesn't read health data");
  const forSecretary = await runReport(secretary, "files", { unit: org.scoutsA.id });
  assert.match(String(cell(table(forSecretary, "الملفّات غير الموثّقة"), "يوسف 10a", "أقسام بانتظار التحقّق")), /الوضع الصحي/);
  const byUnit = table(r, "حسب الوحدة");
  assert.deepEqual(firstCells(byUnit), [org.scoutsA.title]);
  assert.equal(cell(byUnit, org.scoutsA.title, "مسودّة"), 2);
  assert.equal(cell(byUnit, org.scoutsA.title, "بانتظار المراجعة"), 1);
  assert.equal(cell(byUnit, org.scoutsA.title, "المجموع"), 3);
});

test("positions: who holds what since when, and the positions nobody holds", async () => {
  const r = await runReport(troopLeader, "positions", { unit: org.scoutsA.id });
  const held = table(r, "من يتولّى المهامّ");
  assert.equal(held.rows.length, 1);
  const [level, unit, , title, name, , since] = held.rows[0];
  assert.deepEqual([level, unit, name], ["الوحدة", org.scoutsA.title, "يوسف 10a"]);
  assert.equal(isoDay(since as Date), d(-100));
  const vacant = table(r, "مهامّ لا يتولّاها أحد");
  assert.ok(vacant.rows.every((v) => v[1] === org.scoutsA.title), "one unit chosen: its vacancies only");
  assert.ok(!vacant.rows.some((v) => v[2] === title), "the unit leader is there");
  // The other units of the same stage have it vacant; the troop's own positions show to the troop.
  const all = await runReport(troopLeader, "positions");
  const allVacant = table(all, "مهامّ لا يتولّاها أحد");
  assert.ok(allVacant.rows.some((v) => v[1] === org.scoutsB.title && v[2] === title));
  assert.ok(allVacant.rows.some((v) => v[0] === "الفوج") || (await prisma.officialAssignment.count({ where: { level: "TROOP", endDate: null } })) > 0);
  // A unit leader: their unit, no troop positions.
  const mine = await runReport(unitLeader, "positions");
  assert.ok(table(mine, "مهامّ لا يتولّاها أحد").rows.every((v) => v[1] === org.scoutsA.title));
});

test("attendance and applications: the existing summaries, in reports", async () => {
  const overview = await runReport(troopLeader, "attendance");
  assert.equal(overview.tables[0].title, "الوحدات");
  assert.ok(overview.tables[0].columns.some((c) => c.kind === "percent"));
  const unit = await runReport(unitLeader, "attendance", { unit: org.scoutsA.id });
  assert.deepEqual(unit.tables.map((t) => t.title), [org.scoutsA.title, "غياب متكرّر"]);

  const year = scoutingYear(scoutingYearOf(today));
  const received = (await prisma.joinApplication.findMany({ select: { erasedAt: true, submission: { select: { receivedAt: true } } } })).filter((a) => {
    const day = beirutDayOf(a.submission.receivedAt);
    return day >= year.from && day <= year.to;
  });
  const r = await runReport(secretary, "applications");
  const summary = table(r, "ملخّص");
  assert.equal(cell(summary, "الطلبات المستلمة", "العدد"), received.length);
  assert.equal(cell(summary, "حُذفت بياناتها", "العدد"), received.filter((a) => a.erasedAt).length);
  const byStage = table(r, "حسب المرحلة");
  assert.equal(byStage.total?.[3] ?? 0, received.length);
  // No applicant's personal data: the names never appear.
  const names = (await prisma.joinApplication.findMany({ where: { fullName: { not: "" } }, select: { fullName: true } })).map((a) => a.fullName);
  for (const name of names) assert.ok(!JSON.stringify(r).includes(name), name);
});

test("downloads: reports.export over the rows; Excel with «معلومات», CSV per table; logged without a value", async () => {
  await rejectsWith(exportReport(unitLeader, "troop", {}, "xlsx"), "FORBIDDEN");
  await rejectsWith(exportReport(unitLeader, "attendance", { unit: org.scoutsA.id }, "csv"), "FORBIDDEN");
  await rejectsWith(exportReport(groupViewer, "files", {}, "xlsx"), "FORBIDDEN");
  await rejectsWith(exportReport(editor, "troop", {}, "xlsx"), "FORBIDDEN");

  const before = await prisma.auditLog.count({ where: { action: "report.export" } });
  const xlsx = await exportReport(troopLeader, "moving-up", { unit: org.cubs.id }, "xlsx");
  assert.equal(xlsx.body.subarray(0, 2).toString("latin1"), "PK");
  assert.equal(xlsx.filename, `report-moving-up-${isoDay(today)}.xlsx`);
  assert.match(xlsx.contentType, /spreadsheetml/);
  const csv = await exportReport(secretary, "troop", { date: d(-4) }, "csv", 1);
  const text = csv.body.toString("utf8");
  assert.equal(text.charCodeAt(0), 0xfeff, "a byte order mark, for Excel");
  assert.ok(text.split("\r\n")[0].includes("المرحلة"));
  assert.equal(csv.filename, `report-troop-2-${isoDay(today)}.csv`);
  await rejectsWith(exportReport(troopLeader, "troop", {}, "csv", 9), "INVALID_INPUT");

  const logged = await prisma.auditLog.findMany({ where: { action: "report.export" }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  assert.equal(logged.length, before + 2, "refusals log nothing");
  const [first, second] = logged.slice(-2);
  assert.equal(first.resource, "report");
  assert.equal(first.targetId, "moving-up");
  assert.deepEqual(JSON.parse(first.meta ?? "{}"), {
    format: "xlsx",
    table: null,
    rows: 2,
    filters: JSON.stringify({ date: isoDay(nextScoutingYearStart(today)), unit: org.cubs.id }),
  });
  assert.equal(second.targetId, "troop");
  assert.deepEqual(JSON.parse(second.meta ?? "{}").table, 1);
  for (const entry of [first, second]) {
    for (const value of ["كريم 10a", "مازن 10a", C1_BIRTH, "10a"]) assert.ok(!(entry.meta ?? "").includes(value), value);
  }
});
