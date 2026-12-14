import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// Increment 8a: the catalogue the migration seeds is docs/platform/badges/
// catalogue.json, as scripts/badge-catalogue-sql.mjs writes it, and every
// picture it names is served from public/images/badges/.

const root = path.resolve(__dirname, "..");
const MIGRATION = path.join(root, "prisma/migrations/20261214120000_badge_catalogue/migration.sql");
const PUBLIC = path.join(root, "public/images/badges");

type Catalogue = {
  guides: {
    key: string;
    groups: { key: string; medal?: { picture: string } | null }[];
    badges: { key: string; picture: string | null; requirements: { n: number }[] }[];
  }[];
};
const catalogue = JSON.parse(readFileSync(path.join(root, "docs/platform/badges/catalogue.json"), "utf8")) as Catalogue;

test("the migration's seed is the generator's output from the catalogue, unchanged", () => {
  const seed = execFileSync(process.execPath, [path.join(root, "scripts/badge-catalogue-sql.mjs")], { encoding: "utf8" });
  const migration = readFileSync(MIGRATION, "utf8").replace(/\r\n/g, "\n");
  assert.ok(seed.length > 400_000);
  assert.ok(migration.includes(seed), "regenerate the seed: node scripts/badge-catalogue-sql.mjs");
});

test("every picture of the catalogue is served, and nothing else is there", () => {
  const named = new Set<string>();
  for (const g of catalogue.guides) {
    for (const b of g.badges) if (b.picture) named.add(b.picture.replace(/^pictures\//, ""));
    for (const gr of g.groups) if (gr.medal?.picture) named.add(gr.medal.picture.replace(/^pictures\//, ""));
  }
  assert.equal(named.size, 281);
  for (const p of named) {
    assert.match(p, /^[a-z][a-z0-9_]*\/[a-z0-9_-]+\.webp$/, p);
    assert.ok(existsSync(path.join(PUBLIC, p)), `missing public/images/badges/${p}`);
  }
  const served = readdirSync(PUBLIC).flatMap((dir) => readdirSync(path.join(PUBLIC, dir)).map((f) => `${dir}/${f}`));
  assert.deepEqual(served.sort(), [...named].sort());
});

test("the catalogue's counts and numbering", () => {
  const badges = catalogue.guides.flatMap((g) => g.badges);
  assert.equal(badges.length, 271);
  assert.equal(badges.reduce((n, b) => n + b.requirements.length, 0), 1778);
  for (const b of badges) assert.deepEqual(b.requirements.map((r) => r.n), b.requirements.map((_, i) => i + 1), b.key);
});
