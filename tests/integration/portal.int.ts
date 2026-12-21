import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { authorizeCredentials, LOGIN_ERRORS } from "@/lib/auth-options";
import { activeSessionUser } from "@/lib/session";
import {
  cancelAccountLink,
  changeOwnPassword,
  createGroup,
  createMember,
  createRole,
  createUser,
  deactivateUser,
  getMemberRecord,
  getMemberScreen,
  getMembersScreen,
  getMyAccount,
  getRolesScreen,
  getUnitScreen,
  getUnitsScreen,
  getUserScreen,
  getUsersScreen,
  getWorkspace,
  grantRole,
  issueAccountLink,
  joinGroup,
  linkUserToMember,
  placeInUnit,
  redeemAccountLink,
  type Actor,
} from "@/modules/registry";
import { createOrg, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// Increment 3: passwords by one-time link, sign-in with a member code, the
// member's own page, and the read models behind the admin screens.

const PASSWORD = "a long enough pass phrase";
let ipCounter = 0;
const headers = () => ({ "x-real-ip": `198.51.100.${(ipCounter++ % 250) + 1}` });
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const says = (message: string) => (e: unknown) => e instanceof Error && e.message === message;

let org: Org;
let admin: Actor;
let adminId: string;
let gA1: { id: string };
let gA2: { id: string };
let mA1: { id: string; memberCode: string };
let mB1: { id: string; memberCode: string };
let unitLeaderA: Actor;
let groupLeaderA1: Actor;
let troopLeader: Actor;
let secretaryId: string;

async function member(name: string, unitId: string, groupId: string | null, dateOfBirth: string | null = null) {
  const m = await createMember(admin, { fullName: name, gender: "MALE", dateOfBirth });
  await placeInUnit(admin, { memberId: m.id, unitId, startDate: "2026-01-10" });
  if (groupId) await joinGroup(admin, { memberId: m.id, groupId, startDate: "2026-01-15" });
  return { id: m.id, memberCode: m.memberCode };
}

before(async () => {
  org = await createOrg("p3");
  admin = org.actor;
  adminId = admin.userId;
  gA1 = await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة النسور" });
  gA2 = await createGroup(admin, { unitId: org.scoutsA.id, name: "طليعة الصقور" });
  const gB1 = await createGroup(admin, { unitId: org.scoutsB.id, name: "طليعة الذئاب" });
  mA1 = await member("سامي أ", org.scoutsA.id, gA1.id, "2012-05-04");
  mB1 = await member("باسل ب", org.scoutsB.id, gB1.id);
  unitLeaderA = (await userWith("ul", { role: "unit_leader", unitId: org.scoutsA.id })).actor;
  groupLeaderA1 = (await userWith("gl", { role: "group_leader", groupId: gA1.id })).actor;
  troopLeader = (await userWith("tl", { role: "troop_leader", org: true })).actor;
  secretaryId = (await userWith("sec", { role: "troop_secretary", org: true })).id;
});
after(async () => {
  await prisma.$disconnect();
});

test("one-time links: an invitation sets the first password, works once, and only its hash is stored", async () => {
  const user = await createUser(admin, { username: "new-leader", displayName: "قائد جديد" });
  await assert.rejects(authorizeCredentials({ username: "new-leader", password: PASSWORD }, headers()), says(LOGIN_ERRORS.noPassword), "no password yet");

  const link = await issueAccountLink(admin, { userId: user.id });
  assert.equal(link.purpose, "INVITE");
  assert.match(link.token, /^[A-Za-z0-9_-]{43}$/);
  const row = await prisma.accountLink.findFirstOrThrow({ where: { userId: user.id } });
  assert.equal(row.tokenHash, sha(link.token));
  assert.ok(!JSON.stringify(row).includes(link.token), "the token itself is not stored");
  const issued = await prisma.auditLog.findFirstOrThrow({ where: { action: "user.link.issue", targetId: user.id } });
  assert.ok(!(issued.meta ?? "").includes(link.token), "the token never reaches the audit log");
  assert.ok(row.expiresAt.getTime() - row.createdAt.getTime() === 24 * 60 * 60 * 1000);

  await rejectsWith(redeemAccountLink({ token: link.token, password: "short" }), "PASSWORD_INVALID");
  const done = await redeemAccountLink({ token: link.token, password: PASSWORD });
  assert.equal(done.username, "new-leader");
  assert.ok(await authorizeCredentials({ username: "new-leader", password: PASSWORD }, headers()));
  await rejectsWith(redeemAccountLink({ token: link.token, password: `${PASSWORD} again` }), "LINK_INVALID");
  await rejectsWith(redeemAccountLink({ token: "not-a-token", password: PASSWORD }), "LINK_INVALID");
  assert.ok(await prisma.auditLog.findFirst({ where: { action: "user.password.set", targetId: user.id, adminId: user.id } }));

  // With a password, the next link is a reset.
  assert.equal((await issueAccountLink(admin, { userId: user.id })).purpose, "RESET");
});

test("a new link cancels the previous one; links can be cancelled; expired links are refused, by the database too", async () => {
  const user = await createUser(admin, { username: "relinked", displayName: "روابط" });
  const first = await issueAccountLink(admin, { userId: user.id });
  const second = await issueAccountLink(admin, { userId: user.id });
  await rejectsWith(redeemAccountLink({ token: first.token, password: PASSWORD }), "LINK_INVALID");
  await redeemAccountLink({ token: second.token, password: PASSWORD });

  const third = await issueAccountLink(admin, { userId: user.id });
  await cancelAccountLink(admin, { userId: user.id });
  await rejectsWith(redeemAccountLink({ token: third.token, password: PASSWORD }), "LINK_INVALID");
  await rejectsWith(cancelAccountLink(admin, { userId: user.id }), "LINK_NONE");

  // An expired link (issued 25 hours ago), written directly in the database.
  const token = "E".repeat(43);
  await prisma.$executeRawUnsafe(
    `INSERT INTO "AccountLink" (id, "userId", purpose, "tokenHash", "expiresAt", "createdById", "createdAt")
     VALUES ('expired-link', $1, 'RESET', $2, now() - interval '1 hour', $3, now() - interval '25 hours')`,
    user.id,
    sha(token),
    adminId,
  );
  await rejectsWith(redeemAccountLink({ token, password: PASSWORD }), "LINK_INVALID");
  await sqlRejects(`UPDATE "AccountLink" SET "usedAt" = now() WHERE id = 'expired-link'`, /RF_LINK_EXPIRED/);
});

test("setting a password ends open sessions; links of a deactivated account don't work", async () => {
  const { id } = await userWith("sessions");
  const before = await prisma.user.findUniqueOrThrow({ where: { id } });
  const link = await issueAccountLink(admin, { userId: id });
  await redeemAccountLink({ token: link.token, password: PASSWORD });
  const after = await prisma.user.findUniqueOrThrow({ where: { id } });
  assert.equal(after.sessionVersion, before.sessionVersion + 1);
  assert.equal(await activeSessionUser(id, before.sessionVersion), null);

  const pending = await issueAccountLink(admin, { userId: id });
  await deactivateUser(admin, { userId: id });
  await rejectsWith(redeemAccountLink({ token: pending.token, password: PASSWORD }), "LINK_INVALID");
  await rejectsWith(issueAccountLink(admin, { userId: id }), "USER_INACTIVE");
});

test("no escalation: a link (a way into the account) needs the same rights as managing its roles and seeing its member", async () => {
  // The troop secretary manages accounts (D127) but holds neither "all permissions" nor the right to grant health.
  const secretary: Actor = { userId: secretaryId };
  await rejectsWith(issueAccountLink(secretary, { userId: adminId }), "PRIVILEGE_ESCALATION");
  await rejectsWith(issueAccountLink(secretary, { userId: troopLeader.userId }), "HEALTH_GRANT_REQUIRED");
  // The troop leader gives any role, and so reaches the secretary's account (D126); not the old "all permissions".
  await rejectsWith(issueAccountLink(troopLeader, { userId: adminId }), "PRIVILEGE_ESCALATION");
  assert.ok(await issueAccountLink(troopLeader, { userId: secretaryId }));
  const plain = await createUser(admin, { username: "plain-one", displayName: "عادي" });
  assert.equal((await issueAccountLink(troopLeader, { userId: plain.id })).purpose, "INVITE");
  await rejectsWith(issueAccountLink(unitLeaderA, { userId: plain.id }), "FORBIDDEN");

  // An account administrator who may read members but not their personal data.
  const role = await createRole(admin, { nameAr: "مسؤول حسابات محدود", scopeTypes: ["ORGANIZATION"], permissions: ["users.manage", "members.read"] });
  const limited = await userWith("limited");
  await grantRole(admin, { userId: limited.id, roleId: role.id, scopeType: "ORGANIZATION" });
  await rejectsWith(createUser(limited.actor, { username: "for-member", displayName: "س", memberId: mA1.id }), "FORBIDDEN");
  await rejectsWith(linkUserToMember(limited.actor, { userId: plain.id, memberId: mA1.id }), "FORBIDDEN");
  await rejectsWith(linkUserToMember(limited.actor, { userId: limited.id, memberId: mA1.id }), "FORBIDDEN"); // not even their own account
  const linked = await createUser(admin, { username: "member-acct", displayName: "حساب عضو", memberId: mB1.id });
  await rejectsWith(issueAccountLink(limited.actor, { userId: linked.id }), "FORBIDDEN");
  await issueAccountLink(limited.actor, { userId: plain.id });
});

test("changing one's own password needs the current one and ends every session", async () => {
  const user = await createUser(admin, { username: "changer", displayName: "مغيّر", password: PASSWORD });
  const me: Actor = { userId: user.id };
  await rejectsWith(changeOwnPassword(me, { currentPassword: "wrong password!!", newPassword: `${PASSWORD} 2` }), "WRONG_PASSWORD");
  await rejectsWith(changeOwnPassword(me, { currentPassword: PASSWORD, newPassword: "short" }), "PASSWORD_INVALID");
  const pending = await issueAccountLink(admin, { userId: user.id });
  const sv = (await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).sessionVersion;
  await changeOwnPassword(me, { currentPassword: PASSWORD, newPassword: `${PASSWORD} 2` });
  assert.equal(await activeSessionUser(user.id, sv), null, "sessions end");
  await rejectsWith(redeemAccountLink({ token: pending.token, password: PASSWORD }), "LINK_INVALID");
  await assert.rejects(authorizeCredentials({ username: "changer", password: PASSWORD }, headers()), says(LOGIN_ERRORS.wrongPassword));
  assert.ok(await authorizeCredentials({ username: "changer", password: `${PASSWORD} 2` }, headers()));
});

test("members sign in with their member code, however they type it", async () => {
  const account = await createUser(admin, { username: "sami-a", displayName: "سامي", memberId: mA1.id, password: PASSWORD });
  const digits = mA1.memberCode.replace(/\D/g, "");
  const arabic = digits.replace(/\d/g, (d) => String.fromCharCode(0x0660 + Number(d)));
  for (const typed of [mA1.memberCode, mA1.memberCode.toLowerCase(), `rf ${digits.slice(0, 4)} ${digits.slice(4)}`, digits, arabic]) {
    const signedIn = await authorizeCredentials({ username: typed, password: PASSWORD }, headers());
    assert.equal(signedIn?.id, account.id, typed);
  }
  // An account without a password yet, a wrong password, or a code with no account: refused, saying which (D128).
  await assert.rejects(authorizeCredentials({ username: mB1.memberCode, password: PASSWORD }, headers()), says(LOGIN_ERRORS.noPassword));
  await assert.rejects(authorizeCredentials({ username: mA1.memberCode, password: "not the password" }, headers()), says(LOGIN_ERRORS.wrongPassword));
  await assert.rejects(authorizeCredentials({ username: "RF-0000-0001", password: PASSWORD }, headers()), says(LOGIN_ERRORS.noAccount));
});

test("my account: a member sees their own record (personal data included), without the administration's notes", async () => {
  const account = await prisma.user.findFirstOrThrow({ where: { memberId: mA1.id } });
  const me: Actor = { userId: account.id };
  const mine = await getMyAccount(me);
  assert.ok(mine.record);
  assert.equal(mine.record.member.id, mA1.id);
  assert.equal(mine.record.member.dateOfBirth?.toISOString().slice(0, 10), "2012-05-04");
  assert.equal(mine.record.current.unit?.title, org.scoutsA.title);
  assert.deepEqual(mine.record.current.groups.map((g) => g.name), ["طليعة النسور"]);
  const keys = new Set<string>();
  JSON.stringify(mine, (k, v) => (keys.add(k), v));
  for (const hidden of ["reason", "endReason", "notes", "formerUnitMayView", "membershipChanges", "passwordHash", "appointmentRef"]) {
    assert.ok(!keys.has(hidden), `${hidden} is not shown to the member`);
  }
  assert.deepEqual(mine.roles, []);
  // No roles: the member's own page is the only way in; the registry itself stays closed.
  await rejectsWith(getMemberRecord(me, mA1.id), "FORBIDDEN");
  await rejectsWith(getMembersScreen(me), "FORBIDDEN");
  const workspace = await getWorkspace(me);
  assert.ok(workspace.hasMemberRecord);
  // Every section closed, except the badge catalogue every account reads (increment 8a).
  const { badges, ...registrySections } = workspace.sections;
  assert.equal(badges, true);
  assert.deepEqual(Object.entries(registrySections).filter(([, open]) => open), []);
  assert.equal(registrySections.offices, false, "offices are set by the leaders (D115)");

  const noMember = await getMyAccount(troopLeader);
  assert.equal(noMember.record, null);
  assert.deepEqual(noMember.roles.map((r) => r.scope), ["الفوج"]);
});

test("the screens show only what the reader's roles cover, and offer only the actions the services accept", async () => {
  // Members list: a unit leader gets their unit, with their unit as the only filter.
  const list = await getMembersScreen(unitLeaderA);
  assert.ok(list.rows.length > 0 && list.rows.every((r) => r.unit?.id === org.scoutsA.id));
  assert.deepEqual(list.filters.units.map((u) => u.id), [org.scoutsA.id]);
  assert.equal(list.can.create, false);
  assert.equal((await getMembersScreen(admin)).can.create, true);
  const groupList = await getMembersScreen(groupLeaderA1);
  assert.deepEqual(groupList.rows.map((r) => r.id), [mA1.id]);
  assert.deepEqual(groupList.filters.groups.map((g) => g.id), [gA1.id]);

  // Units.
  await rejectsWith(getUnitsScreen(groupLeaderA1), "FORBIDDEN");
  assert.deepEqual((await getUnitsScreen(unitLeaderA)).map((u) => u.id), [org.scoutsA.id]);
  await rejectsWith(getUnitScreen(unitLeaderA, org.scoutsB.id), "FORBIDDEN");
  const unitA = await getUnitScreen(unitLeaderA, org.scoutsA.id);
  assert.deepEqual(unitA.can, { manageGroups: true, managePositions: true, setOffices: true, readLetters: true, readMeetings: true, setGender: false, setBadgeGuide: false });

  // A member's page.
  await rejectsWith(getMemberScreen(unitLeaderA, mB1.id), "FORBIDDEN");
  const page = await getMemberScreen(unitLeaderA, mA1.id);
  assert.equal(page.record.access.personal, true);
  assert.equal(page.can.place, false, "already placed");
  assert.equal(page.can.transfer, false, "needs rights on another unit too");
  assert.equal(page.can.leaveUnit, true);
  assert.deepEqual(page.options.joinGroups.map((g) => g.id), [gA2.id]);
  assert.ok(page.options.appointOptions.length > 0);
  assert.ok(page.options.appointOptions.every((o) => o.level !== "TROOP"), "no troop-level appointments for a unit leader");
  assert.equal(page.can.manageAccount, false);
  assert.equal(page.account, null);
  const groupPage = await getMemberScreen(groupLeaderA1, mA1.id);
  assert.equal(groupPage.record.access.personal, false);
  assert.equal(groupPage.record.member.dateOfBirth, undefined, "personal columns are not even read");
  assert.equal(groupPage.can.appoint || groupPage.can.joinGroup || groupPage.can.leaveUnit, false);

  // Accounts.
  await rejectsWith(getUsersScreen(unitLeaderA), "FORBIDDEN");
  const users = await getUsersScreen(troopLeader, { status: "all" });
  assert.ok(users.total > 0);
  assert.doesNotMatch(JSON.stringify(users), /passwordHash|"\$scrypt/);
  const adminPage = await getUserScreen(troopLeader, adminId);
  assert.equal(adminPage.can.manage, false);
  assert.equal(adminPage.can.setPassword, false);
  assert.equal(adminPage.can.deactivate, false);
  const offered = new Set(adminPage.options.roles.map((r) => r.id));
  // The retired roles aren't offered; the troop leader gives every other, health ones too (D126).
  for (const key of ["troop_secretary", "unit_leader"]) assert.ok(offered.has((await prisma.role.findUniqueOrThrow({ where: { key } })).id), key);
  for (const key of ["system_admin", "health_officer"]) {
    const role = await prisma.role.findUniqueOrThrow({ where: { key } });
    assert.ok(!offered.has(role.id), `${key} is not offered to the troop leader`);
  }
  assert.ok(adminPage.grants.every((g) => !g.revocable));

  // Roles.
  await rejectsWith(getRolesScreen(unitLeaderA), "FORBIDDEN");
  const roles = await getRolesScreen(troopLeader);
  assert.equal(roles.can.manageRoles, true);
  // The troop leader confers anything, health too until 14b (D126); the secretary what they hold (D127).
  assert.ok(roles.can.confer.includes("members.health.read") && roles.can.confer.includes("records.write"));
  const secretaryRoles = await getRolesScreen({ userId: secretaryId });
  assert.ok(!secretaryRoles.can.confer.includes("members.health.read") && !secretaryRoles.can.confer.includes("site.content"));
  assert.ok(secretaryRoles.can.confer.includes("records.write"));
  assert.ok((await getRolesScreen(admin)).can.confer.includes("members.health.read"));

  // The navigation.
  assert.deepEqual((await getWorkspace(admin)).sections, {
    members: true,
    courses: true,
    activities: true,
    units: true,
    positions: true,
    users: true,
    roles: true,
    offices: true,
    site: true,
    profileConfig: true,
    documentRetention: true,
    badges: true,
    applications: true,
    letters: true,
    meetings: true,
    funds: true,
    equipment: true,
    // Health edits are the troop secretary's and the units' secretaries' (12a2): the system administrator holds no health permission.
    healthEdits: false,
    reports: true,
  });
  assert.deepEqual((await getWorkspace(groupLeaderA1)).sections, {
    members: true,
    courses: true,
    activities: true,
    units: false,
    positions: false,
    users: false,
    roles: false,
    offices: true, // their group's (D115)
    site: false,
    profileConfig: false,
    documentRetention: false,
    badges: true,
    letters: true, // their group's (12b1)
    meetings: true, // and its meetings' minutes (12b2)
    funds: true, // and its fund (12c1)
    equipment: true, // and its store (12d)
    // Join applications are read for the whole troop only (9a).
    applications: false,
    healthEdits: false,
    // A group's leader sees its reports since 14a (D131).
    reports: true,
  });
});

test("database rules on one-time links", async () => {
  const user = await createUser(admin, { username: "db-links", displayName: "قواعد" });
  await issueAccountLink(admin, { userId: user.id });
  const live = await prisma.accountLink.findFirstOrThrow({ where: { userId: user.id, usedAt: null, revokedAt: null } });
  await sqlRejects(`DELETE FROM "AccountLink" WHERE id = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, live.id);
  await sqlRejects(`UPDATE "AccountLink" SET "tokenHash" = $2 WHERE id = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, live.id, sha("other"));
  await sqlRejects(`UPDATE "AccountLink" SET "expiresAt" = "expiresAt" + interval '1 day' WHERE id = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, live.id);
  await sqlRejects(
    `INSERT INTO "AccountLink" (id, "userId", purpose, "tokenHash", "expiresAt", "createdById") VALUES ('second-live', $1, 'INVITE', $2, now() + interval '1 hour', $1)`,
    /23505|already exists/, // unique violation on the partial index AccountLink_one_live_per_user
    user.id,
    sha("second"),
  );
  await sqlRejects(
    `INSERT INTO "AccountLink" (id, "userId", purpose, "tokenHash", "expiresAt", "createdById", "createdAt") VALUES ('too-long', $1, 'INVITE', $2, now() + interval '3 days', $1, now())`,
    /AccountLink_lifetime/,
    user.id,
    sha("long"),
  );
  await sqlRejects(
    `INSERT INTO "AccountLink" (id, "userId", purpose, "tokenHash", "expiresAt", "createdById") VALUES ('bad-hash', $1, 'INVITE', 'plain-token', now() + interval '1 hour', $1)`,
    /AccountLink_token_hash_format/,
    user.id,
  );
  await prisma.$executeRawUnsafe(`UPDATE "AccountLink" SET "usedAt" = now() WHERE id = $1`, live.id);
  await sqlRejects(`UPDATE "AccountLink" SET "usedAt" = NULL WHERE id = $1`, /RF_HISTORY_REOPEN_FORBIDDEN/, live.id);
  await sqlRejects(`UPDATE "AccountLink" SET "revokedAt" = now(), "revokedById" = $2 WHERE id = $1`, /RF_HISTORY_REOPEN_FORBIDDEN|AccountLink_used_or_revoked/, live.id, adminId);
  const rls = await prisma.$queryRawUnsafe<{ relrowsecurity: boolean }[]>(`SELECT relrowsecurity FROM pg_class WHERE relname = 'AccountLink'`);
  assert.equal(rls[0]?.relrowsecurity, true);
});
