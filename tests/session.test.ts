import { test } from "node:test";
import assert from "node:assert/strict";
import { authOptions, authorizeCredentials, LOGIN_ERRORS } from "@/lib/auth-options";
import { SESSION_COOKIE_NAME, SESSION_TTL_SECONDS } from "@/lib/session-constants";

test("NextAuth uses JWT sessions with an absolute 8-hour lifetime and a strict, http-only cookie", () => {
  assert.equal(authOptions.session?.strategy, "jwt");
  assert.equal(authOptions.session?.maxAge, SESSION_TTL_SECONDS);
  assert.equal(SESSION_TTL_SECONDS, 8 * 60 * 60);
  const cookie = authOptions.cookies?.sessionToken;
  assert.equal(cookie?.name, SESSION_COOKIE_NAME);
  assert.equal(cookie?.options.httpOnly, true);
  assert.equal(cookie?.options.sameSite, "strict");
  assert.equal(authOptions.pages?.signIn, "/login");
});

test("the session token carries only the account id, display name and session version", async () => {
  const jwt = authOptions.callbacks!.jwt!;
  const token = await jwt({
    token: { email: "x@example.org", picture: "p", sub: "s" },
    user: { id: "clxadmin0000000000000001", name: "leader", sessionVersion: 4 } as never,
    account: null,
  } as never);
  assert.deepEqual(token, { uid: "clxadmin0000000000000001", name: "leader", sv: 4 });

  const session = await authOptions.callbacks!.session!({
    session: { expires: "2030-01-01T00:00:00.000Z", user: { email: "x@example.org" } },
    token,
  } as never);
  assert.deepEqual(session, {
    expires: "2030-01-01T00:00:00.000Z",
    user: { id: "clxadmin0000000000000001", name: "leader" },
    sv: 4,
  });
});

test("sign-in rejects missing or oversized credentials before touching the database", async () => {
  for (const credentials of [undefined, {}, { username: "a" }, { password: "x" }, { username: "a".repeat(65), password: "x" }]) {
    await assert.rejects(authorizeCredentials(credentials, {}), { message: LOGIN_ERRORS.missing });
  }
});

test("an unreachable database gives a friendly message, never a stack trace or a session", async () => {
  // tests/setup.cjs points Prisma at a closed local port (unless TEST_DATABASE_URL is set).
  if (process.env.TEST_DATABASE_URL) return;
  await assert.rejects(
    authorizeCredentials({ username: "someone", password: "a-long-password" }, { "x-real-ip": "203.0.113.9" }),
    { message: LOGIN_ERRORS.unavailable },
  );
});

test("without a strong NEXTAUTH_SECRET, sign-in fails with a clear message (no silent loop back to /login)", async () => {
  const saved = process.env.NEXTAUTH_SECRET;
  try {
    for (const value of [undefined, "too-short-secret"]) {
      if (value === undefined) delete process.env.NEXTAUTH_SECRET;
      else process.env.NEXTAUTH_SECRET = value;
      await assert.rejects(
        authorizeCredentials({ username: "someone", password: "a-long-password" }, {}),
        { message: LOGIN_ERRORS.misconfigured },
      );
    }
  } finally {
    process.env.NEXTAUTH_SECRET = saved;
  }
});
