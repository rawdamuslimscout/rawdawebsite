import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const SRC = join(process.cwd(), "src");

function sourceFiles(dir: string, out: string[] = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sourceFiles(path, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

const isClient = (path: string) => /^\s*["']use client["']/.test(readFileSync(path, "utf8"));

function resolveImport(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? join(SRC, spec.slice(2)) : spec.startsWith(".") ? resolve(dirname(from), spec) : null;
  if (!base) return null;
  for (const candidate of [base, `${base}.tsx`, `${base}.ts`, join(base, "index.tsx"), join(base, "index.ts")]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

// A server component may render a client component, but calling a plain
// function exported from a "use client" module fails at request time
// ("Attempted to call X() from the server"), which the build does not catch.
test("server files import only components (and types) from client modules", () => {
  const problems: string[] = [];
  for (const file of sourceFiles(SRC)) {
    if (isClient(file)) continue;
    const source = readFileSync(file, "utf8");
    for (const m of source.matchAll(/^import\s+(type\s+)?\{([^}]*)\}\s+from\s+["']([^"']+)["']/gm)) {
      if (m[1]) continue;
      const target = resolveImport(file, m[3]);
      if (!target || !isClient(target)) continue;
      for (const raw of m[2].split(",")) {
        const name = raw.trim();
        if (!name || name.startsWith("type ")) continue;
        const local = name.split(/\s+as\s+/)[0];
        if (!/^[A-Z]/.test(local)) problems.push(`${file.slice(SRC.length + 1)} imports ${local} from client module ${m[3]}`);
      }
    }
  }
  assert.deepEqual(problems, []);
});
