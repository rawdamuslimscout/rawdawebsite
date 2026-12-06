import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/password";
import { authOptions, authorizeCredentials } from "@/lib/auth-options";

// Runs only through `pnpm test:integration` (a wiped, local *_test database).
const USERNAME = "test-leader";
const PASSWORD = "correct horse battery staple";
const headers = (ip: string) => ({ "x-real-ip": ip });

before(async () => {
  await prisma.admin.create({ data: { username: USERNAME, passwordHash: await hashPassword(PASSWORD) } });
});
after(async () => {
  await prisma.$disconnect();
});

test("correct credentials sign in and carry the current session version", async () => {
  const user = await authorizeCredentials({ username: USERNAME, password: PASSWORD }, headers("198.51.100.1"));
  assert.ok(user);
  assert.equal(user.name, USERNAME);
  assert.equal(user.sessionVersion, 0);
  const log = await prisma.auditLog.findFirst({ where: { action: "login.success", adminId: user.id } });
  assert.ok(log, "successful logins are audited");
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

test("signing out revokes every session of the account (session version is bumped)", async () => {
  const admin = await prisma.admin.findUniqueOrThrow({ where: { username: USERNAME } });
  await authOptions.events!.signOut!({ token: { uid: admin.id, sv: admin.sessionVersion }, session: null as never });
  const after = await prisma.admin.findUniqueOrThrow({ where: { username: USERNAME } });
  assert.equal(after.sessionVersion, admin.sessionVersion + 1);
  assert.ok(await prisma.auditLog.findFirst({ where: { action: "logout", adminId: admin.id } }));
});
