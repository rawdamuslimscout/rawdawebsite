import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/password";
import { authOptions, authorizeCredentials } from "@/lib/auth-options";
import { activeSessionUser } from "@/lib/session";

// Runs only through `pnpm test:integration` (a wiped, local *_test database).
const USERNAME = "test-leader";
const PASSWORD = "correct horse battery staple";
const headers = (ip: string) => ({ "x-real-ip": ip });

before(async () => {
  await prisma.user.create({
    data: { username: USERNAME, displayName: "قائد الاختبار", passwordHash: await hashPassword(PASSWORD) },
  });
});
after(async () => {
  await prisma.$disconnect();
});

test("correct credentials sign in and carry the current session version", async () => {
  const user = await authorizeCredentials({ username: USERNAME, password: PASSWORD }, headers("198.51.100.1"));
  assert.ok(user);
  assert.equal(user.name, "قائد الاختبار");
  assert.equal(user.sessionVersion, 0);
  const log = await prisma.auditLog.findFirst({ where: { action: "login.success", adminId: user.id } });
  assert.ok(log, "successful logins are audited");
  assert.ok((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).lastLoginAt, "last sign-in is recorded");
});

test("a wrong password or unknown user is rejected without saying which", async () => {
  assert.equal(await authorizeCredentials({ username: USERNAME, password: "wrong-password" }, headers("198.51.100.2")), null);
  assert.equal(await authorizeCredentials({ username: "nobody-here", password: PASSWORD }, headers("198.51.100.2")), null);
  assert.equal(await prisma.auditLog.count({ where: { action: "login.failed" } }), 2);
});

test("repeated failures from one source are rate limited, while the real user elsewhere still gets in", async () => {
  for (let i = 0; i < 8; i++) {
    await authorizeCredentials({ username: USERNAME, password: `wrong-${i}` }, headers("203.0.113.50"));
  }
  await assert.rejects(
    authorizeCredentials({ username: USERNAME, password: PASSWORD }, headers("203.0.113.50")),
    /محاولات كثيرة/,
  );
  assert.ok(await authorizeCredentials({ username: USERNAME, password: PASSWORD }, headers("198.51.100.77")));
});

test("usernames are case-insensitive (stored lower-case)", async () => {
  assert.ok(await authorizeCredentials({ username: "  Test-LEADER ", password: PASSWORD }, headers("198.51.100.80")));
});

test("a deactivated account, or one without a password yet, can't sign in (answered like a wrong password)", async () => {
  const passwordHash = await hashPassword(PASSWORD);
  const gone = await prisma.user.create({ data: { username: "gone-leader", displayName: "سابق", passwordHash } });
  await prisma.user.update({ where: { id: gone.id }, data: { isActive: false } });
  assert.equal(await authorizeCredentials({ username: "gone-leader", password: PASSWORD }, headers("198.51.100.81")), null);

  await prisma.user.create({ data: { username: "not-activated", displayName: "جديد" } });
  assert.equal(await authorizeCredentials({ username: "not-activated", password: PASSWORD }, headers("198.51.100.82")), null);
});

test("signing out revokes every session of the account (session version is bumped)", async () => {
  const user = await prisma.user.findUniqueOrThrow({ where: { username: USERNAME } });
  assert.equal(await activeSessionUser(user.id, user.sessionVersion), user.id);
  await authOptions.events!.signOut!({ token: { uid: user.id, sv: user.sessionVersion }, session: null as never });
  const after = await prisma.user.findUniqueOrThrow({ where: { username: USERNAME } });
  assert.equal(after.sessionVersion, user.sessionVersion + 1);
  assert.ok(await prisma.auditLog.findFirst({ where: { action: "logout", adminId: user.id } }));
  assert.equal(await activeSessionUser(user.id, user.sessionVersion), null, "the old token no longer passes");
  assert.equal(await activeSessionUser(user.id, after.sessionVersion), user.id);
});

test("deactivation ends open sessions at once, even a token with the current version", async () => {
  const user = await prisma.user.create({
    data: { username: "soon-gone", displayName: "مؤقت", passwordHash: await hashPassword(PASSWORD) },
  });
  assert.equal(await activeSessionUser(user.id, 0), user.id);
  await prisma.user.update({ where: { id: user.id }, data: { isActive: false } });
  assert.equal(await activeSessionUser(user.id, 0), null);
  // The database bumps the version on deactivation, so reactivating doesn't revive old tokens.
  const reactivated = await prisma.user.update({ where: { id: user.id }, data: { isActive: true } });
  assert.equal(reactivated.sessionVersion, 1);
  assert.equal(reactivated.deactivatedAt, null);
  assert.equal(await activeSessionUser(user.id, 0), null);
  assert.equal(await activeSessionUser("forged-user-id", 0), null);
  assert.equal(await activeSessionUser(user.id, "1"), null);
});
