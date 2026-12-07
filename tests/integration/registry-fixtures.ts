import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { RegistryError, type Actor, type RegistryErrorCode } from "@/modules/registry";

/** Public stage pages the registry stages point at (as in production). */
const STAGE_PAGES = [
  { slug: "ashbal-zahrat", key: "cubs" },
  { slug: "kashafa-morshedat", key: "scouts" },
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

export type Org = Awaited<ReturnType<typeof createOrg>>;

/** An admin, a troop and units of each stage, with unique names per test file. */
export async function createOrg(prefix: string) {
  const pages = await linkStagePages();
  const admin = await prisma.admin.create({ data: { username: `${prefix}-${randomUUID().slice(0, 8)}`, passwordHash: "x" } });
  const actor: Actor = { adminId: admin.id };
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
