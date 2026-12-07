import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { getBlogPosts, getEvents, getNews, getSiteSettings } from "@/lib/data";

// setup.cjs points DATABASE_URL at an unreachable port. The getters must
// fail loudly so ISR keeps the last good page instead of caching an empty one.
test("public data getters throw when the database is unreachable", { timeout: 60_000 }, async () => {
  const silence = console.error;
  console.error = () => {};
  try {
    for (const getter of [getEvents, getNews, getBlogPosts, getSiteSettings]) {
      await assert.rejects(getter());
    }
  } finally {
    console.error = silence;
  }
});

test("the seed never overwrites existing rows", () => {
  const seed = readFileSync(join(process.cwd(), "prisma/seed.ts"), "utf8");
  const updates = [...seed.matchAll(/update:\s*(\{[^}]*\})/g)].map((m) => m[1].replace(/\s/g, ""));
  assert.ok(updates.length > 0, "expected upserts in the seed");
  for (const update of updates) assert.equal(update, "{}", `seed upsert overwrites data: ${update}`);
  assert.doesNotMatch(seed, /deleteMany/);
});

test("every admin page checks the session itself, not only through the layout", () => {
  const pages: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name === "page.tsx") pages.push(path);
    }
  };
  walk(join(process.cwd(), "src/app/admin/(protected)"));
  assert.ok(pages.length >= 3);
  for (const page of pages) {
    const source = readFileSync(page, "utf8");
    // Website-content pages check site.content. Registry pages pass the signed-in user
    // to services that authorise every read. Only data-free pages may check just the sign-in.
    const guard =
      /await requireAdminPage\(\)/.test(source) || /await requireSignedInPage\(\)/.test(source) || /await requireActor\(\)/.test(source);
    assert.ok(guard, `${page} must call requireAdminPage(), requireActor() or (if it shows no data) requireSignedInPage()`);
    if (/requireSignedInPage/.test(source)) assert.doesNotMatch(source, /prisma|@\/modules\//, `${page} loads data`);
    if (/requireActor/.test(source)) {
      // Never the database directly: every read goes through a service that decides who may see it.
      assert.doesNotMatch(source, /@\/lib\/prisma|prisma\.|getDelegate/, `${page} reads the database without a service`);
    }
  }
});

function adminActionFiles() {
  const actions: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name === "actions.ts") actions.push(path);
    }
  };
  walk(join(process.cwd(), "src/app/admin/(protected)"));
  return actions;
}
const isContentAction = (file: string) => /\[resource\]|site-settings/.test(file);

test("content server actions check the site.content permission, not just the sign-in", () => {
  const actions = adminActionFiles().filter(isContentAction);
  assert.equal(actions.length, 2);
  for (const file of actions) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /await getSiteEditorId\(\)/, file);
    assert.doesNotMatch(source, /getSessionUserId/, file);
  }
});

test("every registry server action runs through registryAction (actor from the session, the service decides)", () => {
  const actions = adminActionFiles().filter((f) => !isContentAction(f));
  assert.ok(actions.length >= 4);
  for (const file of actions) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /^"use server";/, file);
    const exported = source.match(/^export async function /gm)?.length ?? 0;
    const wrapped = source.match(/^  return registryAction\(/gm)?.length ?? 0;
    assert.ok(exported > 0, file);
    assert.equal(wrapped, exported, `${file}: every exported action must return registryAction(...)`);
    assert.doesNotMatch(source, /@\/lib\/prisma|getSessionUserId|getSiteEditorId/, file);
  }
});

test("the public password page's action is rate-limited and has no session to trust", () => {
  const source = readFileSync(join(process.cwd(), "src/app/(auth)/activate/actions.ts"), "utf8");
  assert.match(source, /^"use server";/);
  assert.match(source, /await rateLimit\(/);
  assert.match(source, /redeemAccountLink\(/);
  assert.doesNotMatch(source, /@\/lib\/prisma|getSessionUserId/);
});
