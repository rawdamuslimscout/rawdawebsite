# Scouting management platform: design package

The public site at rawdamuslimscout.org grows into a public website **plus** a private
management system (registry, units and groups, appointments, records, documents,
reports). One troop, one deployment, same codebase, same design.

| Document | Content | Status |
|---|---|---|
| [01-assessment.md](01-assessment.md) | Repository analysis, problems found, target architecture, roadmap, open questions | done |
| [02-member-registry.md](02-member-registry.md) | Domain model, ERDs, field-by-field mapping of the official form, permissions matrix, documents, history, verification, import | **awaiting approval** |
| [03-form-builder.md](03-form-builder.md) | Configurable profile: core vs custom fields, versioning, publish workflow, conditions, safe type changes | **awaiting approval** |
| [04-authorization.md](04-authorization.md) | Permission catalog, scopes, protected health permissions, default roles | **awaiting approval** |
| [05-storage-r2.md](05-storage-r2.md) | Cloudflare R2 setup, migration of existing files, backups | code built; **setup is yours** |
| [questions-ar.md](questions-ar.md) | Business rules only the troop can decide (Arabic) | **to send to the leadership** |
| [proposed-schema.prisma](proposed-schema.prisma) | Proposed registry schema (62 tables), not applied | validated |
| [proposed-integrity.sql](proposed-integrity.sql) | Partial unique indexes, CHECKs, history triggers | validated |
| [proposed-integrity-scenarios.sql](proposed-integrity-scenarios.sql) | 31 raw-SQL attacks on those rules | all pass |

## What is built (Phase 4a) and what is not

**Built and tested:** sign-in with NextAuth.js (credentials, JWT session revocable from the
database, rate limiting, audit); Cloudflare R2 storage for uploads (public bucket) and
presigned access to a private bucket; a one-time script to move existing files from
Supabase Storage; an integration-test runner against a local throwaway database.

**Not built yet (needs your approval of 02–04 and answers to the blocking questions):**
any registry table or screen. No migration of the registry has been written or run.

## Decision log

| # | Decision | Why | Alternatives considered |
|---|---|---|---|
| D1 | NextAuth.js **v4**, credentials provider, **JWT** sessions with a database-checked session version, no adapter | v4 is the stable line for Next 15; a JWT session with a version check gives immediate sign-out everywhere without session tables; credentials matches how admins sign in today | Auth.js v5 (still beta); database sessions (an extra table and a query per request for the same guarantee) |
| D2 | Cloudflare **R2** (S3 API via `aws4fetch`), public bucket on a custom domain, private bucket via 60 s presigned URLs | Your request; no egress fees; private documents never get a public URL | AWS SDK v3 (much larger dependency for 4 calls) |
| D3 | Keep Supabase **PostgreSQL** as the database | Storage moves, data doesn't; no reason to migrate the database | — |
| D4 | Units stay `OrgNode` rows of kind `unit`; database "must be a unit" via composite FK `(id, kind)` | One source of truth for the public structure page and the registry | A separate `Unit` table (duplicate data that drifts) |
| D5 | Invariants enforced in PostgreSQL (partial unique indexes, composite FKs, triggers), proven by raw-SQL scenarios | The rules must hold even if a bug or a script bypasses the app | App-only checks (race conditions, scripts bypass them) |
| D6 | Modular monolith under `src/modules/*`; services authorise internally | Small team, one deployment; authorization can't be forgotten in a page | Microservices (no benefit at this size) |
| D7 | Keep `node:test` + `tsx`; add integration tests on a wiped local `*_test` database | One test runner already works; no duplicate frameworks | Jest/Vitest (a second runner for no gain) |
| D8 | **zod** for validation in the new modules | Your brief; schemas shared by client and server | — |
| D9 | Roll out the registry in phases, one migration per phase | Smaller, reviewable, reversible steps | One 62-table migration |

## Verify the design yourself

Requires a local PostgreSQL (never production; the commands refuse non-local databases
where it matters).

```sh
pnpm test                       # 89 unit tests
TEST_DATABASE_URL=postgresql://user@127.0.0.1:5432/rf_app_test pnpm test:integration
                                # wipes and migrates that *_test database, then runs tests/integration
npx tsc --noEmit
```

Validate the proposed schema: append it to a copy of `prisma/schema.prisma`, add the
back-relations listed at the top of `proposed-schema.prisma`, then:

```sh
npx prisma validate --schema combined.prisma
npx prisma migrate diff --from-schema-datamodel prisma/schema.prisma \
  --to-schema-datamodel combined.prisma --script > preview.sql   # expect no DROP / ALTER COLUMN / RENAME
```

Prove the database rules on a scratch database (after `prisma migrate deploy`):

```sh
psql -d <scratch> -v ON_ERROR_STOP=1 -f preview.sql
psql -d <scratch> -v ON_ERROR_STOP=1 -f docs/platform/proposed-integrity.sql
psql -d <scratch> -At -f docs/platform/proposed-integrity-scenarios.sql   # every line: PASS
```
