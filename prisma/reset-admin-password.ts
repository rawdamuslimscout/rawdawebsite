// Sets the password of a user account from SEED_ADMIN_USERNAME / SEED_ADMIN_PASSWORD
// and signs out every existing session of that user (sessionVersion + 1). If the
// account does not exist yet it is created with the troop leader role (first setup, D126).
// A deactivated account stays deactivated.
//
//   SEED_ADMIN_USERNAME=... SEED_ADMIN_PASSWORD=... pnpm admin:reset-password
//
// Values may also come from .env. Runs against whatever DATABASE_URL points at —
// double-check it before running.

import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/lib/password";

try {
  process.loadEnvFile?.(); // .env, if present (shell variables take precedence)
} catch {}

const prisma = new PrismaClient();

async function main() {
  const username = process.env.SEED_ADMIN_USERNAME?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!username || !password) {
    throw new Error("Set SEED_ADMIN_USERNAME and SEED_ADMIN_PASSWORD first.");
  }
  if (password.length < 12) {
    throw new Error("SEED_ADMIN_PASSWORD must be at least 12 characters.");
  }

  const passwordHash = await hashPassword(password);
  const existing = await prisma.user.findUnique({ where: { username }, select: { id: true, isActive: true } });
  if (existing) {
    await prisma.$transaction([
      prisma.user.update({ where: { id: existing.id }, data: { passwordHash, sessionVersion: { increment: 1 } } }),
      prisma.auditLog.create({
        data: { action: "user.password.reset", resource: "user", targetId: existing.id, meta: JSON.stringify({ by: "script" }) },
      }),
    ]);
    console.log(`Password set for "${username}". Existing sessions were signed out.`);
    if (!existing.isActive) console.warn("Note: this account is deactivated and still can't sign in.");
    return;
  }
  await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({ data: { username, displayName: username, passwordHash } });
    const role = await tx.role.findUniqueOrThrow({ where: { key: "troop_leader" }, select: { id: true } });
    const grant = await tx.roleAssignment.create({
      data: { userId: user.id, roleId: role.id, scopeType: "ORGANIZATION", note: "Created by admin:reset-password" },
    });
    await tx.auditLog.createMany({
      data: [
        { action: "user.create", resource: "user", targetId: user.id, meta: JSON.stringify({ username, by: "script" }) },
        {
          action: "role.grant",
          resource: "user",
          targetId: user.id,
          meta: JSON.stringify({ assignmentId: grant.id, role: "troop_leader", scope: "ORGANIZATION", by: "script" }),
        },
      ],
    });
  });
  console.log(`Created "${username}" as a system administrator.`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
