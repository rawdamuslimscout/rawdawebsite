import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { Actor } from "./access";
import { fail, toRegistryError } from "./errors";
import { recordSectionEdit } from "./sections";

export type Tx = Prisma.TransactionClient;

/**
 * Runs a registry change as one transaction: validation, the change, its
 * history rows and its audit entry commit together or not at all. Database
 * rule violations come back as RegistryError with an Arabic message.
 *
 * The rules checked at commit (deferred: a badge's rule in the catalogue,
 * earning a member's badge) are checked before it instead, by SET CONSTRAINTS
 * ALL IMMEDIATE: Prisma 5 logs a failed COMMIT of an interactive transaction
 * without throwing it, so a refusal there would roll the change back while
 * the caller is told it succeeded (found in increment 8b).
 */
export async function inTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    return await prisma.$transaction(
      async (tx) => {
        const result = await fn(tx);
        await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
        return result;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        maxWait: 5_000,
        timeout: 15_000,
      },
    );
  } catch (err) {
    throw toRegistryError(err);
  }
}

/** Reads outside a transaction, with the same error translation. */
export async function read<T>(fn: (db: Tx) => Promise<T>): Promise<T> {
  try {
    return await fn(prisma);
  } catch (err) {
    throw toRegistryError(err);
  }
}

/**
 * Audit entry written INSIDE the change's transaction: if it can't be written,
 * the change doesn't happen. Meta holds ids, dates and codes, never health data.
 */
export async function auditTx(
  tx: Tx,
  actor: Actor,
  action: string,
  target: { resource: string; id: string },
  meta: Record<string, string | number | boolean | null | undefined> = {},
): Promise<void> {
  const clean = Object.fromEntries(Object.entries(meta).filter(([, v]) => v !== undefined));
  await tx.auditLog.create({
    data: {
      action,
      adminId: actor.userId,
      resource: target.resource,
      targetId: target.id,
      meta: JSON.stringify(clean),
    },
  });
  // The same change makes its author the section's last editor (four eyes, 02 §9).
  await recordSectionEdit(tx, actor, action, target, clean);
}

/** Validates input with zod; failures become INVALID_INPUT listing the fields. */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    fail("INVALID_INPUT", { fields: [...new Set(result.error.issues.map((i) => i.path.join(".") || "(input)"))] });
  }
  return result.data;
}

// ------------------------------------------------------------------ inputs

export const idSchema = z.string().trim().min(1).max(64);

/** A calendar date "YYYY-MM-DD" (no time, no time zone) → Date at UTC midnight, as Prisma stores @db.Date. */
export const dateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .transform((s, ctx) => {
    const d = new Date(`${s}T00:00:00.000Z`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) {
      ctx.addIssue({ code: "custom", message: "invalid date" });
      return z.NEVER;
    }
    return d;
  });

export const textSchema = (max: number) => z.string().trim().max(max);
export const requiredTextSchema = (max: number) => z.string().trim().min(1).max(max);

// Optional profile fields: "" clears the value, an absent field leaves it unchanged.
export const nullableText = (max: number) => textSchema(max).nullable().optional();
export const nullableId = idSchema.nullable().optional();
export const nullableDate = z.union([z.literal(""), dateSchema]).nullable().optional();

/** "" and whitespace become NULL; undefined stays undefined ("not changed"). */
export function blank<T>(value: T | "" | null | undefined): T | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  return typeof value === "string" && value.trim() === "" ? null : value;
}

/** Field names whose value differs between two snapshots (the audit log names fields, never values). */
export function changedFields(before: Record<string, unknown> | null, after: Record<string, unknown>, keys: string[]) {
  return keys.filter((k) => JSON.stringify(before?.[k] ?? null) !== JSON.stringify(after[k] ?? null));
}

export const sameOrAfter = (a: Date, b: Date) => a.getTime() >= b.getTime();
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);
