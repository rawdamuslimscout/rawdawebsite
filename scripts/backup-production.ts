// Back up production in one command: the database and the legacy Supabase Storage bucket.
//
//   pnpm backup:production              # → ../rawda-backups/<date>/  (next to the project folder)
//   pnpm backup:production D:\backups   # → D:\backups\<date>\
//
// READ-ONLY: it never writes to the database or to the bucket.
// Reads from .env (shell variables take precedence):
//   DIRECT_URL                  session connection, port 5432 (not the 6543 pooler)
//   NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_STORAGE_BUCKET (default "uploads")
// pg_dump must be at least the server's major version. A local PostgreSQL install is
// used when it is new enough; otherwise Docker (postgres:<major>-alpine), so Docker
// Desktop must be running. Re-running on the same day resumes the file download.

import { spawnSync, type SpawnSyncOptions } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

try {
  process.loadEnvFile?.();
} catch {}

const fail = (message: string): never => {
  console.error(`\n✗ ${message}`);
  process.exit(1);
};

const repoRoot = path.resolve(__dirname, "..");
const date = new Date().toISOString().slice(0, 10);
const out = path.join(process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(repoRoot, "..", "rawda-backups"), date);
if ((out + path.sep).toLowerCase().startsWith(repoRoot.toLowerCase() + path.sep)) {
  fail("Choose a backup folder OUTSIDE the project, so backups can never be committed.");
}

const isLocalHost = (host: string) => host === "127.0.0.1" || host === "localhost";

// ---------------------------------------------------------------- database

type PgTool = { label: string; run: (tool: "pg_dump" | "pg_restore", args: (file: (name: string) => string) => string[], capture?: boolean) => ReturnType<typeof spawnSync> };

function pgEnv(url: URL): Record<string, string> {
  return {
    PGHOST: url.hostname,
    PGPORT: url.port || "5432",
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)) || "postgres",
    PGSSLMODE: isLocalHost(url.hostname) ? "prefer" : "require",
  };
}

async function serverMajor(url: string): Promise<number> {
  const prisma = new PrismaClient({ datasourceUrl: url });
  try {
    const rows = await prisma.$queryRawUnsafe<{ server_version_num: string }[]>("SHOW server_version_num");
    return Math.floor(Number(rows[0].server_version_num) / 10000);
  } finally {
    await prisma.$disconnect();
  }
}

function findTool(minMajor: number, env: Record<string, string>): PgTool | null {
  const exe = process.platform === "win32" ? ".exe" : "";
  const dirs: string[] = [""]; // "" = PATH
  const winRoot = "C:/Program Files/PostgreSQL";
  if (process.platform === "win32" && existsSync(winRoot)) {
    for (const v of readdirSync(winRoot)) dirs.push(path.join(winRoot, v, "bin"));
  }
  let best: { dir: string; major: number } | null = null;
  for (const dir of dirs) {
    const r = spawnSync(dir ? path.join(dir, `pg_dump${exe}`) : "pg_dump", ["--version"], { encoding: "utf8" });
    const m = r.status === 0 ? /(\d+)(?:\.\d+)+/.exec(String(r.stdout)) : null;
    if (m && Number(m[1]) >= minMajor && (!best || Number(m[1]) > best.major)) best = { dir, major: Number(m[1]) };
  }
  if (best) {
    const { dir, major } = best;
    const opts: SpawnSyncOptions = { env: { ...process.env, ...env } };
    return {
      label: `local pg_dump ${major}`,
      run: (tool, args, capture) =>
        spawnSync(dir ? path.join(dir, tool + exe) : tool, args((name) => path.join(out, name)), {
          ...opts,
          ...(capture ? { encoding: "utf8" } : { stdio: "inherit" }),
        }),
    };
  }
  if (spawnSync("docker", ["info"], { stdio: "ignore" }).status !== 0) return null;
  const image = `postgres:${minMajor}-alpine`;
  const passEnv = Object.keys(env).flatMap((k) => ["-e", k]); // values come from our env, not the command line
  return {
    label: `Docker ${image}`,
    run: (tool, args, capture) =>
      spawnSync("docker", ["run", "--rm", ...passEnv, "-v", `${out}:/out`, image, tool, ...args((name) => `/out/${name}`)], {
        env: { ...process.env, ...env },
        ...(capture ? { encoding: "utf8" } : { stdio: "inherit" }),
      }),
  };
}

async function backupDatabase() {
  const raw = process.env.DIRECT_URL;
  if (!raw) fail("DIRECT_URL is not set (the session connection string, port 5432).");
  const url = new URL(raw!);
  if (url.port === "6543") fail("DIRECT_URL points at the transaction pooler (port 6543); pg_dump needs the session connection on port 5432.");
  console.log(`Database: ${url.hostname}:${url.port || 5432}${url.pathname}`);

  const major = await serverMajor(raw!);
  const tool = findTool(major, pgEnv(url));
  if (!tool) {
    fail(
      `The server runs PostgreSQL ${major}; the local pg_dump is older (or missing).\n` +
        `  Easiest: open Docker Desktop, wait until it says "running", and run this again.\n` +
        `  Or install the PostgreSQL ${major} command line tools.`,
    );
  }
  console.log(`Using ${tool!.label} (server is PostgreSQL ${major})`);

  const common = ["--schema=public", "--no-owner", "--no-privileges"];
  for (const [format, name] of [["custom", "database.dump"], ["plain", "database.sql"]] as const) {
    const r = tool!.run("pg_dump", (file) => [...common, `--format=${format}`, `--file=${file(name)}`]);
    if (r.status !== 0) fail(`pg_dump (${format}) failed.`);
  }

  // Prove the dump is readable and see what it holds.
  const list = tool!.run("pg_restore", (file) => ["--list", file("database.dump")], true);
  if (list.status !== 0) fail(`The dump could not be read back: ${list.stderr}`);
  const tables = String(list.stdout).split("\n").filter((l) => / TABLE DATA public /.test(l)).length;
  const size = statSync(path.join(out, "database.dump")).size;
  console.log(`✓ database.dump (${(size / 1024).toFixed(0)} KB, ${tables} tables with data) + database.sql`);
  return { serverMajor: major, tables, dumpBytes: size };
}

// ----------------------------------------------------------------- storage

type ListedItem = { name: string; id: string | null; metadata: { size?: number } | null };

async function backupLegacyBucket() {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const bucket = process.env.SUPABASE_STORAGE_BUCKET || "uploads";
  if (!base || !key) {
    console.log("\nStorage: NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not set: legacy bucket skipped.");
    return null;
  }
  const origin = new URL(base);
  if (origin.protocol !== "https:" && !isLocalHost(origin.hostname)) fail("NEXT_PUBLIC_SUPABASE_URL must be https.");
  const api = `${origin.origin}/storage/v1`;
  const headers = { apikey: key, Authorization: `Bearer ${key}` };
  const dir = path.join(out, `storage-${bucket}`);
  console.log(`\nStorage: bucket "${bucket}" at ${origin.host}`);

  const files: { path: string; size: number }[] = [];
  async function walk(prefix: string) {
    for (let offset = 0; ; offset += 1000) {
      const res = await fetch(`${api}/object/list/${encodeURIComponent(bucket)}`, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: "name", order: "asc" } }),
      });
      if (!res.ok) fail(`Listing the bucket failed: HTTP ${res.status} ${await res.text()}`);
      const items = (await res.json()) as ListedItem[];
      for (const item of items) {
        const p = prefix ? `${prefix}/${item.name}` : item.name;
        if (item.id === null) await walk(p); // folder
        else files.push({ path: p, size: item.metadata?.size ?? -1 });
      }
      if (items.length < 1000) break;
    }
  }
  await walk("");

  let downloaded = 0, alreadyThere = 0, bytes = 0;
  const failed: string[] = [];
  const root = path.resolve(dir) + path.sep;
  for (const f of files) {
    const target = path.resolve(dir, ...f.path.split("/"));
    if (!target.startsWith(root)) {
      failed.push(`${f.path} (unsafe name)`);
      continue;
    }
    if (existsSync(target) && statSync(target).size === f.size) {
      alreadyThere++;
      bytes += f.size;
      continue;
    }
    const url = `${api}/object/${encodeURIComponent(bucket)}/${f.path.split("/").map(encodeURIComponent).join("/")}`;
    let body: Buffer | null = null;
    for (let attempt = 1; attempt <= 3 && !body; attempt++) {
      try {
        const res = await fetch(url, { headers });
        if (res.ok) body = Buffer.from(await res.arrayBuffer());
      } catch {}
    }
    if (!body) {
      failed.push(f.path);
      continue;
    }
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, body);
    downloaded++;
    bytes += body.length;
    process.stdout.write(`\r  ${downloaded + alreadyThere}/${files.length} files`);
  }
  console.log(`\n✓ ${files.length} files (${(bytes / 1024 / 1024).toFixed(1)} MB): ${downloaded} downloaded, ${alreadyThere} already in the backup`);
  if (failed.length) console.error(`✗ ${failed.length} file(s) failed:\n  ${failed.join("\n  ")}`);
  return { bucket, files: files.length, bytes, failed };
}

// -------------------------------------------------------------------- main

async function main() {
  await mkdir(out, { recursive: true });
  console.log(`Backup folder: ${out}\n`);
  const database = await backupDatabase();
  const storage = await backupLegacyBucket();
  await writeFile(
    path.join(out, "manifest.json"),
    JSON.stringify({ createdAt: new Date().toISOString(), database, storage }, null, 2),
  );
  if (storage?.failed.length) fail("Backup incomplete: re-run to retry the failed files.");
  console.log(`\nDone. Now copy ${out} to a second place (e.g. the troop's cloud drive).`);
  console.log("It contains personal data and password hashes: keep it private.");
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
