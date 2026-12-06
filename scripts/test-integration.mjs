// Integration tests against a throwaway LOCAL PostgreSQL database.
//
//   TEST_DATABASE_URL=postgresql://user@127.0.0.1:5432/rf_app_test pnpm test:integration
//
// Safety: refuses anything that is not on 127.0.0.1/localhost or whose database
// name does not end in "_test". The database is WIPED (prisma migrate reset)
// and rebuilt from prisma/migrations, so the tests run against the exact schema
// production gets, including raw-SQL constraints and triggers.

import { spawnSync } from "node:child_process";

const raw = process.env.TEST_DATABASE_URL;
if (!raw) {
  console.error("Set TEST_DATABASE_URL to a local throwaway database (name ending in _test).");
  process.exit(1);
}
const url = new URL(raw);
if (!["127.0.0.1", "localhost"].includes(url.hostname) || !/_test$/.test(url.pathname.slice(1))) {
  console.error("Refusing: TEST_DATABASE_URL must be local and its database name must end in _test.");
  process.exit(1);
}

const env = { ...process.env, DATABASE_URL: raw, DIRECT_URL: raw };
// Windows needs a shell to run npx.cmd; give it one quoted command line (the
// arguments are fixed strings from this file, never user input).
const run = (cmd, args) => {
  const res =
    process.platform === "win32"
      ? spawnSync([cmd, ...args.map((a) => `"${a}"`)].join(" "), { stdio: "inherit", env, shell: true })
      : spawnSync(cmd, args, { stdio: "inherit", env });
  if (res.status !== 0) process.exit(res.status ?? 1);
};

console.log(`Resetting ${url.hostname}:${url.port}${url.pathname} from prisma/migrations…`);
run("npx", ["prisma", "migrate", "reset", "--force", "--skip-seed", "--skip-generate"]);
run("node", ["--require", "./tests/setup.cjs", "--import", "tsx", "--test", "--test-concurrency=1", "tests/integration/**/*.int.ts"]);
