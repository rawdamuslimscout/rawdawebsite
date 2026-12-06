// One-time move of the public uploads from Supabase Storage to Cloudflare R2.
//
//   pnpm storage:migrate-to-r2            # dry run: reads only, writes nothing
//   pnpm storage:migrate-to-r2 --apply    # copies files to R2, then rewrites the URLs in the database
//
// What it does:
//   1. Scans EVERY text column of every app table for URLs of the legacy bucket
//      (NEXT_PUBLIC_SUPABASE_URL + SUPABASE_STORAGE_BUCKET), so URLs inside JSON
//      lists or article bodies are found too.
//   2. For each referenced file (plus its thumbnail), copies it to the R2 public
//      bucket under the SAME object path. Files already in R2 are skipped, so the
//      script can be re-run safely after an interruption.
//   3. Only if every original file was copied: rewrites the URL prefix to
//      NEXT_PUBLIC_R2_PUBLIC_URL in one database transaction, and records an audit entry.
//
// Unreferenced (orphan) files in the old bucket are deliberately not copied.
// The old bucket is never modified; delete it yourself once the site has run on
// R2 for a while. Back up the database first (docs/operations-runbook.md §1).

import { PrismaClient } from "@prisma/client";
import { legacySupabasePublicPrefix, r2PublicBase } from "../src/lib/image-url";
import { CONTENT_TYPES, storageObjectsToRemove } from "../src/lib/storage";
import { objectExists, putObject } from "../src/lib/r2";

try {
  process.loadEnvFile?.(); // .env, if present (shell variables take precedence)
} catch {}

const APPLY = process.argv.includes("--apply");
const SKIP_TABLES = new Set(["_prisma_migrations", "AuditLog", "RateLimit"]);
const IMMUTABLE_CACHE = "public, max-age=31536000, immutable";

const prisma = new PrismaClient();

function quoteIdent(name: string) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error(`Unexpected identifier: ${name}`);
  return `"${name}"`;
}

async function main() {
  const bucket = process.env.SUPABASE_STORAGE_BUCKET || "uploads";
  const legacy = legacySupabasePublicPrefix();
  const r2Base = r2PublicBase();
  if (!legacy) throw new Error("NEXT_PUBLIC_SUPABASE_URL is not set: nothing to migrate from.");
  if (!r2Base) throw new Error("NEXT_PUBLIC_R2_PUBLIC_URL is not set (https://…).");
  const oldPrefix = `${legacy}${bucket}/`;

  const db = new URL(process.env.DATABASE_URL ?? "postgresql://unknown");
  console.log(`Database : ${db.hostname}:${db.port || 5432}${db.pathname}`);
  console.log(`From     : ${oldPrefix}`);
  console.log(`To       : ${r2Base}  (bucket ${process.env.R2_PUBLIC_BUCKET})`);
  console.log(`Mode     : ${APPLY ? "APPLY (writes to R2 and the database)" : "dry run (no writes)"}\n`);

  // 1. Every text column of every app table.
  const columns = await prisma.$queryRaw<{ table_name: string; column_name: string }[]>`
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND data_type IN ('text', 'character varying')`;
  const urlPattern = new RegExp(`${oldPrefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^\\s"'<>\\])]+`, "g");
  const urls = new Set<string>();
  const hits: { table: string; column: string; rows: number }[] = [];
  for (const { table_name: table, column_name: column } of columns) {
    if (SKIP_TABLES.has(table)) continue;
    const rows = await prisma.$queryRawUnsafe<{ v: string }[]>(
      `SELECT ${quoteIdent(column)} AS v FROM ${quoteIdent(table)} WHERE ${quoteIdent(column)} LIKE $1`,
      `%${oldPrefix}%`,
    );
    if (rows.length === 0) continue;
    hits.push({ table, column, rows: rows.length });
    for (const { v } of rows) for (const m of v.match(urlPattern) ?? []) urls.add(m);
  }
  for (const h of hits) console.log(`  ${h.table}.${h.column}: ${h.rows} row(s)`);
  console.log(`\n${urls.size} distinct legacy URL(s) referenced.`);

  // 2. Objects to copy: each referenced file plus its thumbnail.
  const objects = storageObjectsToRemove([...urls]).filter((o) => o.provider === "supabase-legacy");
  const originals = new Set(
    [...urls].flatMap((u) => storageObjectsToRemove([u]).slice(0, 1).map((o) => o.path)),
  );
  let copied = 0, present = 0, missingThumbs = 0;
  const missingOriginals: string[] = [];
  for (const { path } of objects) {
    const ext = (path.split(".").pop() || "").toLowerCase();
    const contentType = CONTENT_TYPES[ext];
    if (!contentType) {
      console.warn(`  ! unsupported type, skipped: ${path}`);
      if (originals.has(path)) missingOriginals.push(path);
      continue;
    }
    if (await objectExists("public", path)) {
      present++;
      continue;
    }
    const source = `${oldPrefix}${path.split("/").map(encodeURIComponent).join("/")}`;
    const res = await fetch(source);
    if (!res.ok) {
      if (originals.has(path)) {
        missingOriginals.push(path);
        console.warn(`  ! original not found in the old bucket (${res.status}): ${path}`);
      } else missingThumbs++; // thumbnails are optional: SafeImage falls back to the original
      continue;
    }
    if (APPLY) {
      await putObject("public", path, await res.arrayBuffer(), { contentType, cacheControl: IMMUTABLE_CACHE });
      console.log(`  copied ${path}`);
    }
    copied++;
  }
  console.log(
    `\nObjects: ${objects.length} · ${APPLY ? "copied" : "to copy"} ${copied} · already in R2 ${present} · thumbnails absent ${missingThumbs} · originals missing ${missingOriginals.length}`,
  );

  if (!APPLY) {
    console.log("\nDry run finished. Re-run with --apply to copy the files and rewrite the URLs.");
    return;
  }
  if (missingOriginals.length > 0) {
    console.error("\nSome original files could not be copied, so the database was NOT changed. Fix them and re-run.");
    process.exitCode = 1;
    return;
  }

  // 3. Rewrite the URLs, all tables in one transaction.
  const updated = await prisma.$transaction(async (tx) => {
    let total = 0;
    for (const { table, column } of hits) {
      total += await tx.$executeRawUnsafe(
        `UPDATE ${quoteIdent(table)} SET ${quoteIdent(column)} = replace(${quoteIdent(column)}, $1, $2) WHERE ${quoteIdent(column)} LIKE $3`,
        oldPrefix,
        r2Base,
        `%${oldPrefix}%`,
      );
    }
    await tx.auditLog.create({
      data: {
        action: "storage.migrated",
        resource: "storage",
        meta: JSON.stringify({ urls: urls.size, objects: objects.length, copied, rows: total }).slice(0, 500),
      },
    });
    return total;
  });
  console.log(`\nDatabase updated: ${updated} row(s) now point at R2.`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
