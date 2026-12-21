import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { inflateRawSync } from "node:zlib";
import { prisma } from "@/lib/prisma";
import {
  addEmergencyContact,
  addAddress,
  addOption,
  createField,
  createGroup,
  createMember,
  createRole,
  discardDraft,
  endMembership,
  exportReport,
  getMembersScreen,
  getReportsIndex,
  joinGroup,
  placeInUnit,
  publishDraft,
  runReport,
  setAccessRules,
  setConditions,
  setCustomFieldValues,
  setFieldResponse,
  startDraft,
  submitForReview,
  updateField,
  updateHealthProfile,
  updatePersonalDetails,
  updateRestrictedDetails,
  type Actor,
  type ReportResult,
} from "@/modules/registry";
import { loadConfig } from "@/modules/registry/config";
import { beirutToday } from "@/modules/registry/activities";
import { ageOn } from "@/modules/registry/join-age";
import { createOrg, rejectsWith, userWith, type Org } from "./registry-fixtures";

// Increment 10b: «قائمة الأعضاء» with the columns the reader chooses (10 §2
// B1, §3; D113). Offered columns follow the reader's classes and each field's
// access rules and «يُصدَّر»; health never. Each cell is checked on its member;
// a download needs members.export for personal or restricted columns, and is
// logged with the columns' keys, never a value or the search text. Other test
// files share the database: the rows are read on this file's own units, and
// the fields made here are disabled again at the end.

let org: Org;
let admin: Actor;
let troopLeader: Actor;
let secretary: Actor;
let registry: Actor; // registry officer: members.export, not reports.export
let unitLeader: Actor; // unit leader of scoutsA: reads P and H there, downloads their lists (D131)
let statsOnly: Actor; // reads P, downloads with reports.export only
let mixed: Actor; // reads the troop's general data, and P in scoutsA only
let editor: Actor;

let anwar: string; // scoutsA, every kind of data
let bushra: string; // scoutsA, date of birth «unknown»
let jad: string; // cubs, membership ended
let dana: string; // scoutsB
const fields: Record<string, string> = {};

const BIRTH = "2012-03-04";
const today = beirutToday();

async function member(name: string, unitId: string, gender: "MALE" | "FEMALE", dateOfBirth: string | null = null) {
  const m = await createMember(admin, { fullName: name, gender, dateOfBirth });
  await placeInUnit(admin, { memberId: m.id, unitId, startDate: "2025-09-01" });
  return m.id;
}

const keysOf = (r: ReportResult) => (r.options.columns ?? []).flatMap((g) => g.columns.map((c) => c.key));
const header = (r: ReportResult) => r.tables[0].columns.map((c) => c.label);
const names = (r: ReportResult) => r.tables[0].rows.map((row) => row[0]);
/** The cell of a member's row (by name) under a column's label. */
function cellOf(r: ReportResult, name: string, label: string) {
  const t = r.tables[0];
  const row = t.rows.find((x) => x[0] === name);
  assert.ok(row, `row «${name}»: ${names(r).join(", ")}`);
  const i = t.columns.findIndex((c) => c.label === label);
  assert.ok(i >= 0, `column «${label}»: ${header(r).join(", ")}`);
  return row[i];
}
const scoutsA = (extra: Record<string, unknown> = {}) => ({ unit: org.scoutsA.id, ...extra });

/** A CSV file back as rows (UTF-8 with its byte order mark, quoted cells). */
function csvRows(body: Buffer): string[][] {
  assert.deepEqual([...body.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const text = body.subarray(3).toString("utf8");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") row.push(cell), (cell = "");
    else if (ch === "\r" && text[i + 1] === "\n") row.push(cell), rows.push(row), (row = []), (cell = ""), i++;
    else cell += ch;
  }
  return rows;
}

/** The text of every part of a workbook (a zip). */
function unzip(buf: Buffer): Map<string, string> {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const out = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10);
    const packedSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = method === 8 ? inflateRawSync(buf.subarray(start, start + packedSize)) : buf.subarray(start, start + packedSize);
    out.set(name, data.toString("utf8"));
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return out;
}

const lastExport = async () => {
  const entry = await prisma.auditLog.findFirstOrThrow({ where: { action: "report.export" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
  return { entry, meta: JSON.parse(entry.meta ?? "{}") as Record<string, unknown> };
};

const sectionId = async (key: string) => (await prisma.profileSection.findUniqueOrThrow({ where: { key } })).id;

before(async () => {
  org = await createOrg("p10b");
  admin = org.actor;
  troopLeader = (await userWith("tl10b", { role: "troop_leader", org: true })).actor;
  secretary = (await userWith("ts10b", { role: "troop_secretary", org: true })).actor;
  registry = (await userWith("ro10b", { role: "registry_officer", org: true })).actor;
  unitLeader = (await userWith("ul10b", { role: "unit_leader", unitId: org.scoutsA.id })).actor;
  editor = (await userWith("ed10b", { role: "site_editor", org: true })).actor;
  const health = (await userWith("ho10b", { role: "health_officer", org: true })).actor;
  const stats = await createRole(admin, {
    key: "stats_10b",
    nameAr: "إحصاء 10b",
    scopeTypes: ["ORGANIZATION"],
    permissions: ["members.read", "members.personal.read", "reports.view", "reports.export"],
  });
  statsOnly = (await userWith("st10b", { role: stats.key, org: true })).actor;
  const general = await createRole(admin, { key: "general_10b", nameAr: "اطّلاع عامّ 10b", scopeTypes: ["ORGANIZATION"], permissions: ["members.read", "reports.view"] });
  mixed = (await userWith("mx10b", { role: general.key, org: true }, { role: "unit_leader", unitId: org.scoutsA.id })).actor;

  // The troop's own fields: exportable, not exportable, limited to the troop secretary, shown on a condition, and health.
  if (await loadConfig(prisma, "draft")) await discardDraft(admin);
  await startDraft(admin);
  const shirt = await createField(admin, { sectionId: await sectionId("general"), keyName: "list10b_shirt", dataType: "SINGLE_SELECT", labelAr: "مقاس القميص 10b" });
  await addOption(admin, { fieldId: shirt.id, keyName: "s", labelAr: "صغير" });
  await addOption(admin, { fieldId: shirt.id, keyName: "m", labelAr: "وسط" });
  const secret = await createField(admin, { sectionId: await sectionId("general"), keyName: "list10b_secret", dataType: "TEXT", labelAr: "لا يُصدَّر 10b", isExportable: false });
  const ruled = await createField(admin, { sectionId: await sectionId("personal"), keyName: "list10b_ruled", dataType: "TEXT", labelAr: "لأمين السرّ 10b" });
  const secretaryRole = await prisma.role.findUniqueOrThrow({ where: { key: "troop_secretary" } });
  await setAccessRules(admin, { fieldId: ruled.id, rules: [{ roleId: secretaryRole.id, access: "VIEW" }] });
  const cond = await createField(admin, { sectionId: await sectionId("general"), keyName: "list10b_cond", dataType: "TEXT", labelAr: "للمقاس الوسط 10b" });
  await setConditions(admin, { fieldId: cond.id, conditions: [{ dependsOnKey: "custom.list10b_shirt", operator: "EQUALS", values: ["m"] }] });
  const allergy = await createField(admin, { sectionId: await sectionId("health"), keyName: "list10b_allergy", dataType: "TEXT", labelAr: "حساسية 10b" });
  Object.assign(fields, { shirt: shirt.id, secret: secret.id, ruled: ruled.id, cond: cond.id, allergy: allergy.id });
  await publishDraft(admin, { notes: "10b list fields" });

  anwar = await member("أنور 10b", org.scoutsA.id, "MALE", BIRTH);
  bushra = await member("بشرى 10b", org.scoutsA.id, "FEMALE");
  jad = await member("جاد 10b", org.cubs.id, "MALE");
  dana = await member("دانة 10b", org.scoutsB.id, "FEMALE", "2011-01-01");
  await endMembership(admin, { memberId: jad, effectiveOn: "2026-06-01", endReason: "WITHDREW" });
  const group = await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة 10b" });
  await joinGroup(admin, { memberId: anwar, groupId: group.id, startDate: "2025-10-01" });

  await updatePersonalDetails(admin, {
    memberId: anwar,
    personalPhone: "03 123 456",
    personalPhoneSource: "FATHER",
    email: "anwar10b@example.org",
    fatherPhone: "70 111 222",
    motherMaidenName: "سعاد 10b",
  });
  await updatePersonalDetails(admin, { memberId: dana, personalPhone: "76 555 444", personalPhoneSource: "OWN" });
  await updateRestrictedDetails(admin, { memberId: anwar, civilRegistryNumber: "4567", civilRegistryPlace: "بيروت" });
  const governorate = await prisma.governorate.findFirstOrThrow({ where: { isActive: true }, orderBy: { order: "asc" } });
  await addAddress(admin, { memberId: anwar, governorateId: governorate.id, district: "الطريق الجديدة", building: "النور", floor: "3" });
  await addEmergencyContact(admin, { memberId: anwar, fullName: "خالد 10b", relationship: "أخ", phone: "71 000 000" });
  await updateHealthProfile(health, { memberId: anwar, bloodType: "O_NEG" });
  await setCustomFieldValues(admin, { memberId: anwar, sectionKey: "general", values: { "custom.list10b_shirt": "s", "custom.list10b_secret": "سرّ 10b" } });
  // Limited to the troop secretary (rules narrow viewing, so editing too).
  await setCustomFieldValues(secretary, { memberId: anwar, sectionKey: "personal", values: { "custom.list10b_ruled": "مقيّد 10b" } });
  await setCustomFieldValues(health, { memberId: anwar, sectionKey: "health", values: { "custom.list10b_allergy": "حساسية البنسلين 10b" } });
  await setCustomFieldValues(admin, { memberId: bushra, sectionKey: "general", values: { "custom.list10b_shirt": "m", "custom.list10b_cond": "ظاهر 10b" } });
  await setFieldResponse(admin, { memberId: bushra, fieldKey: "member.dateOfBirth", state: "UNKNOWN" });
  await submitForReview(admin, { memberId: anwar });
});

after(async () => {
  if (await loadConfig(prisma, "draft")) await discardDraft(admin);
  await startDraft(admin);
  for (const id of Object.values(fields)) await updateField(admin, { fieldId: id, isEnabled: false });
  await publishDraft(admin, { notes: "10b test cleanup" });
  await prisma.$disconnect();
});

test("«قائمة الأعضاء» is a report: offered to readers of reports, and from the members screen", async () => {
  const keys = (await getReportsIndex(troopLeader)).flatMap((g) => g.reports.map((r) => r.key));
  assert.ok(keys.includes("members"));
  assert.ok((await getReportsIndex(unitLeader)).some((g) => g.reports.some((r) => r.key === "members")));
  await rejectsWith(runReport(editor, "members"), "FORBIDDEN");
  assert.equal((await getMembersScreen(troopLeader)).can.listReport, true);
  assert.equal((await getMembersScreen(unitLeader)).can.listReport, true);
});

test("the columns offered follow the reader's classes, the access rules and «يُصدَّر»; never health or a file", async () => {
  const forLeader = keysOf(await runReport(unitLeader, "members"));
  assert.ok(forLeader.includes("member.dateOfBirth") && forLeader.includes("emergency.contacts") && forLeader.includes("custom.list10b_shirt"));
  assert.equal(forLeader.includes("member.civilRegistryNumber"), false, "restricted: not a unit leader's");
  assert.equal(forLeader.includes("custom.list10b_ruled"), false, "limited to the troop secretary");
  const forSecretary = keysOf(await runReport(secretary, "members"));
  assert.ok(forSecretary.includes("member.civilRegistryNumber") && forSecretary.includes("custom.list10b_ruled"));
  for (const keys of [forLeader, forSecretary, keysOf(await runReport(admin, "members"))]) {
    assert.equal(keys.some((k) => k.startsWith("health.")), false);
    assert.equal(keys.includes("custom.list10b_allergy"), false);
    assert.equal(keys.includes("custom.list10b_secret"), false, "«يُصدَّر» off");
    assert.equal(keys.includes("member.identityDocument"), false, "a file field");
    assert.equal(keys.includes("member.fullName"), false, "always the first column");
  }
  const classes = new Map((await runReport(secretary, "members")).options.columns!.flatMap((g) => g.columns.map((c) => [c.key, c.cls])));
  assert.equal(classes.get("member.dateOfBirth"), "P");
  assert.equal(classes.get("member.civilRegistryNumber"), "R");
  assert.equal(classes.get("list.unit"), "G");
});

test("the list: the members screen's filters and the reader's scope; default columns; the members' order", async () => {
  const r = await runReport(troopLeader, "members", scoutsA());
  assert.deepEqual(header(r), ["الاسم الكامل", "رقم العضو", "الوحدة", "الجنس", "وضع العضوية", "حالة الملفّ"]);
  assert.deepEqual(names(r), ["أنور 10b", "بشرى 10b"]);
  assert.equal(r.filters.cols, "list.unit,member.gender,list.membershipStatus,list.registryStatus");
  assert.equal(cellOf(r, "أنور 10b", "الوحدة"), org.scoutsA.title);
  assert.equal(cellOf(r, "بشرى 10b", "الجنس"), "أنثى");
  assert.equal(cellOf(r, "أنور 10b", "حالة الملفّ"), "بانتظار المراجعة");

  // Former members for those who read them; the ended member's unit «(سابقًا)».
  const former = await runReport(troopLeader, "members", { unit: undefined, status: "former", q: "10b" });
  assert.deepEqual(names(former), ["جاد 10b"]);
  assert.equal(cellOf(former, "جاد 10b", "الوحدة"), `${org.cubs.title} (سابقًا)`);
  assert.equal(cellOf(former, "جاد 10b", "وضع العضوية"), "عضوية منتهية");
  // Search by name or member code; the group; the file's status.
  const code = (await prisma.member.findUniqueOrThrow({ where: { id: dana } })).memberCode;
  assert.deepEqual(names(await runReport(troopLeader, "members", { q: code })), ["دانة 10b"]);
  assert.deepEqual(names(await runReport(troopLeader, "members", { q: "بشرى 10b" })), ["بشرى 10b"]);
  const group = await prisma.scoutGroup.findFirstOrThrow({ where: { name: "طليعة 10b" } });
  assert.deepEqual(names(await runReport(troopLeader, "members", { group: group.id })), ["أنور 10b"]);
  assert.deepEqual(names(await runReport(troopLeader, "members", scoutsA({ verification: "DRAFT" }))), ["بشرى 10b"]);

  // A unit leader: their unit only; another unit or group refused.
  assert.deepEqual(names(await runReport(unitLeader, "members", { q: "10b" })), ["أنور 10b", "بشرى 10b"]);
  assert.deepEqual(names(await runReport(unitLeader, "members", { q: "10b", status: "former" })), []);
  await rejectsWith(runReport(unitLeader, "members", { unit: org.scoutsB.id }), "FORBIDDEN");
  await rejectsWith(runReport(troopLeader, "members", { group: "no-such-group" }), "FORBIDDEN");
  await rejectsWith(runReport(troopLeader, "members", { cols: "member.gender;DROP" }), "INVALID_INPUT");
});

test("values: as the member's page shows them; explicit answers; conditions; records; health never", async () => {
  const cols = [
    "member.dateOfBirth",
    "list.age",
    "member.personalPhone",
    "member.email",
    "family.fatherPhone",
    "family.motherMaidenName",
    "member.civilRegistryNumber",
    "residence.currentAddress",
    "emergency.contacts",
    "list.groups",
    "custom.list10b_shirt",
    "custom.list10b_cond",
    "custom.list10b_ruled",
    "health.bloodType",
    "custom.list10b_allergy",
  ].join(",");
  const r = await runReport(troopLeader, "members", scoutsA({ cols }));
  const at = (name: string, label: string) => cellOf(r, name, label);
  assert.deepEqual(at("أنور 10b", "تاريخ الميلاد"), new Date(`${BIRTH}T00:00:00.000Z`));
  assert.equal(at("أنور 10b", "العمر بالسنوات"), ageOn(new Date(`${BIRTH}T00:00:00.000Z`), today));
  assert.equal(at("أنور 10b", "رقم الهاتف الشخصي"), "03 123 456 (رقم الأب)");
  assert.equal(at("أنور 10b", "البريد الإلكتروني"), "anwar10b@example.org");
  assert.equal(at("أنور 10b", "رقم هاتف الأب"), "70 111 222");
  assert.equal(at("أنور 10b", "رقم السجل"), "4567");
  assert.match(String(at("أنور 10b", "العنوان الحالي")), /الطريق الجديدة، بناية النور، طابق 3/);
  assert.equal(at("أنور 10b", "جهات الاتصال في الطوارئ"), "خالد 10b (أخ): 71 000 000");
  assert.equal(at("أنور 10b", "المجموعات"), "طليعة 10b");
  assert.equal(at("أنور 10b", "مقاس القميص 10b"), "صغير");
  // Hidden by its condition for the small size, shown for the middle one.
  assert.equal(at("أنور 10b", "للمقاس الوسط 10b"), null);
  assert.equal(at("بشرى 10b", "للمقاس الوسط 10b"), "ظاهر 10b");
  // «غير معروف» as recorded; no date, no age.
  assert.equal(at("بشرى 10b", "تاريخ الميلاد"), "غير معروف");
  assert.equal(at("بشرى 10b", "العمر بالسنوات"), null);
  // Not asked for: the field limited to the troop secretary, and health, are dropped, not shown.
  assert.equal(header(r).includes("لأمين السرّ 10b"), false);
  assert.equal(header(r).some((h) => /فئة الدم|حساسية/.test(h)), false);
  assert.ok(r.notes.some((n) => n.startsWith("أُهمل 3 من الأعمدة")));
  assert.equal(JSON.stringify(r).includes("O_NEG") || JSON.stringify(r).includes("البنسلين"), false);
  // The troop secretary reads the limited field.
  assert.equal(cellOf(await runReport(secretary, "members", scoutsA({ cols: "custom.list10b_ruled" })), "أنور 10b", "لأمين السرّ 10b"), "مقيّد 10b");
});

test("a cell the reader may not read on that member is «غير متاح», never its value", async () => {
  const r = await runReport(mixed, "members", { q: "10b", cols: "member.personalPhone,list.unit" });
  assert.deepEqual(names(r), ["أنور 10b", "بشرى 10b", "دانة 10b"]);
  // P read in scoutsA only: Dana's phone (scoutsB) is withheld.
  assert.equal(cellOf(r, "أنور 10b", "رقم الهاتف الشخصي"), "03 123 456 (رقم الأب)");
  assert.equal(cellOf(r, "دانة 10b", "رقم الهاتف الشخصي"), "غير متاح");
  assert.equal(cellOf(r, "دانة 10b", "الوحدة"), org.scoutsB.title);
  assert.equal(JSON.stringify(r).includes("76 555 444"), false);
  assert.ok(r.notes.some((n) => n.includes("«غير متاح»")));
});

test("downloads: personal and restricted columns need members.export; general ones reports.export or members.export", async () => {
  const personal = { q: "10b", cols: "member.personalPhone,list.unit" };
  const general = { q: "10b", cols: "list.unit,member.gender" };
  // A unit's leader downloads their unit's lists (D131; D111 question 5 had said nothing).
  assert.equal((await runReport(unitLeader, "members", general)).canExport, true);
  assert.ok((await exportReport(unitLeader, "members", general, "csv")).body);
  // reports.export alone: the general list, not the personal one.
  assert.equal((await runReport(statsOnly, "members", general)).canExport, true);
  const p = await runReport(statsOnly, "members", personal);
  assert.equal(p.canExport, false);
  assert.ok(p.notes.some((n) => n.includes("أزيلوا هذه الأعمدة")));
  await rejectsWith(exportReport(statsOnly, "members", personal, "xlsx"), "FORBIDDEN");
  // members.export alone (the registry officer): both.
  assert.equal((await runReport(registry, "members", personal)).canExport, true);
  const csv = csvRows((await exportReport(registry, "members", personal, "csv")).body);
  // The columns in the order asked for.
  assert.deepEqual(csv[0], ["الاسم الكامل", "رقم العضو", "رقم الهاتف الشخصي", "الوحدة"]);
  assert.deepEqual(
    csv.slice(1).map((row) => row[0]),
    ["أنور 10b", "بشرى 10b", "دانة 10b"],
  );
  assert.equal(csv[1][2], "03 123 456 (رقم الأب)");
});

test("a download: the workbook warns of personal data; logged with the columns' keys, without a value or the search text", async () => {
  const file = await exportReport(troopLeader, "members", { q: "أنور 10b", cols: "member.personalPhone,emergency.contacts,health.bloodType" }, "xlsx");
  assert.match(file.filename, /^report-members-\d{4}-\d{2}-\d{2}\.xlsx$/);
  const parts = unzip(file.body);
  const sheet = parts.get("xl/worksheets/sheet1.xml")!;
  const info = parts.get("xl/worksheets/sheet2.xml")!;
  assert.match(sheet, /03 123 456 \(رقم الأب\)/);
  assert.match(sheet, /خالد 10b/);
  assert.equal(/O_NEG|فئة الدم/.test(sheet), false);
  assert.match(info, /يحتوي بيانات شخصية: لا تشاركه خارج الفوج\./);
  assert.match(info, /الاسم الكامل، رقم العضو، رقم الهاتف الشخصي، جهات الاتصال في الطوارئ/);

  const { entry, meta } = await lastExport();
  assert.equal(entry.targetId, "members");
  assert.equal(meta.format, "xlsx");
  assert.equal(meta.rows, 1);
  assert.equal(meta.columns, "member.personalPhone,emergency.contacts");
  assert.deepEqual(JSON.parse(String(meta.filters)), { q: "(بحث)" });
  // Never a value, a name or the words searched for.
  assert.equal(/أنور|03 123|خالد/.test(entry.meta ?? ""), false);

  // A general list: «للاستعمال داخل الفوج», no personal warning.
  const plain = unzip((await exportReport(troopLeader, "members", scoutsA(), "xlsx")).body).get("xl/worksheets/sheet2.xml")!;
  assert.match(plain, /للاستعمال داخل الفوج\./);
  assert.equal(plain.includes("يحتوي بيانات شخصية"), false);
  const refusedBefore = await prisma.auditLog.count({ where: { action: "report.export" } });
  await rejectsWith(exportReport(statsOnly, "members", { cols: "member.dateOfBirth" }, "csv"), "FORBIDDEN");
  assert.equal(await prisma.auditLog.count({ where: { action: "report.export" } }), refusedBefore, "a refusal logs nothing");
});
