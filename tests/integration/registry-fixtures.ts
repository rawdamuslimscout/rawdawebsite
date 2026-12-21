import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { RegistryError, type Actor, type RegistryErrorCode } from "@/modules/registry";

/** Public stage pages the registry stages point at (as in production). */
const STAGE_PAGES = [
  { slug: "ashbal-zahrat", key: "cubs" },
  { slug: "kashafa-morshedat", key: "scouts" },
  { slug: "kashaf-mutaqaddem", key: "advanced" },
  { slug: "jawwala-dalilat", key: "rovers" },
] as const;

/** Idempotent: several test files share one database. */
export async function linkStagePages() {
  const ids: Record<string, string> = {};
  for (const { slug, key } of STAGE_PAGES) {
    const page = await prisma.scoutStage.upsert({
      where: { slug },
      update: {},
      create: { slug, title: slug, ageRange: "", description: "", icon: "" },
    });
    await prisma.stageDefinition.updateMany({ where: { key, scoutStageId: null }, data: { scoutStageId: page.id } });
    ids[key] = page.id;
  }
  return ids as Record<(typeof STAGE_PAGES)[number]["key"], string>;
}

/** A role granted for the whole troop, a unit or a group. */
export type GrantSpec = { role: string } & ({ org: true } | { unitId: string } | { groupId: string });

/**
 * A user (no usable password) holding the given roles, created directly in
 * the database as the migration and the seed do. Returns its actor.
 */
export async function userWith(prefix: string, ...grants: GrantSpec[]) {
  const user = await prisma.user.create({
    data: { username: `${prefix}-${randomUUID().slice(0, 8)}`.toLowerCase(), displayName: prefix, passwordHash: "x" },
  });
  for (const grant of grants) {
    const role = await prisma.role.findUniqueOrThrow({ where: { key: grant.role } });
    await prisma.roleAssignment.create({
      data: {
        userId: user.id,
        roleId: role.id,
        ...("org" in grant
          ? { scopeType: "ORGANIZATION" as const }
          : "unitId" in grant
            ? { scopeType: "UNIT" as const, unitId: grant.unitId }
            : { scopeType: "GROUP" as const, groupId: grant.groupId }),
      },
    });
  }
  const actor: Actor = { userId: user.id };
  return { id: user.id, actor };
}

export type Org = Awaited<ReturnType<typeof createOrg>>;

/** A system administrator, a troop and units of each stage, with unique names per test file. */
export async function createOrg(prefix: string) {
  const pages = await linkStagePages();
  const { actor } = await userWith(prefix, { role: "system_admin", org: true });
  const troop = await prisma.orgNode.create({ data: { kind: "troop", title: `${prefix} troop` } });
  const unit = (title: string, stage: keyof typeof pages) =>
    prisma.orgNode.create({ data: { kind: "unit", title: `${prefix} ${title}`, parentId: troop.id, stageId: pages[stage] } });
  return {
    actor,
    troop,
    cubs: await unit("قطيع", "cubs"),
    brownies: await unit("باقة", "cubs"),
    scoutsA: await unit("فرقة أ", "scouts"),
    scoutsB: await unit("فرقة ب", "scouts"),
    advanced: await unit("فرقة متقدّمة", "advanced"),
    rovers: await unit("عشيرة", "rovers"),
  };
}

export const position = (key: string) => prisma.position.findUniqueOrThrow({ where: { key } });

/** Asserts a registry error with the given code (and that it carries an Arabic message). */
export async function rejectsWith(promise: Promise<unknown>, code: RegistryErrorCode) {
  await assert.rejects(promise, (err: unknown) => {
    assert.ok(err instanceof RegistryError, `expected RegistryError ${code}, got ${err instanceof Error ? err.stack : String(err)}`);
    assert.equal(err.code, code);
    assert.match(err.message, /[؀-ۿ]/);
    return true;
  });
}

/** Asserts that raw SQL is refused by the database, with a message matching `pattern`. */
export async function sqlRejects(sql: string, pattern: RegExp, ...values: unknown[]) {
  await assert.rejects(prisma.$executeRawUnsafe(sql, ...values), (err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    assert.match(message, pattern);
    return true;
  });
}

export const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

/**
 * A member's required fields and their state, as the form asks them (what the
 * verification page listed before 14b, D134): every class read.
 */
export async function completionOf(memberId: string, section?: string) {
  const { loadCompletion } = await import("@/modules/registry/completion");
  const items = await loadCompletion(prisma, memberId, { P: true, R: true, H: true });
  return section ? items.filter((i) => i.section === section) : items;
}
