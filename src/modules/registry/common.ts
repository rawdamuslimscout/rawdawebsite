import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { Actor } from "./access";
import { fail, toRegistryError } from "./errors";

export type Tx = Prisma.TransactionClient;

/**
 * Runs a registry change as one transaction: validation, the change, its
 * history rows and its audit entry commit together or not at all. Database
 * rule violations come back as RegistryError with an Arabic message.
 */
export async function inTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    return await prisma.$transaction(fn, {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      maxWait: 5_000,
      timeout: 15_000,
    });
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
      adminId: actor.adminId,
      resource: target.resource,
      targetId: target.id,
      meta: JSON.stringify(clean),
    },
  });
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

export const sameOrAfter = (a: Date, b: Date) => a.getTime() >= b.getTime();
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);
