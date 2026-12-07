# Scouting management platform: design package

The public site at rawdamuslimscout.org grows into a public website **plus** a private
management system (registry, units and groups, appointments, records, documents,
reports). One troop, one deployment, same codebase, same design.

| Document | Content | Status |
|---|---|---|
| [01-assessment.md](01-assessment.md) | Repository analysis, problems found, target architecture, roadmap, open questions | done |
| [02-member-registry.md](02-member-registry.md) | Domain model, ERDs, field-by-field mapping of the official form, permissions matrix, documents, history, verification, import | **approved** 2026-12-07 |
| [03-form-builder.md](03-form-builder.md) | Configurable profile: core vs custom fields, versioning, publish workflow, conditions, safe type changes | **approved** 2026-12-07 |
| [04-authorization.md](04-authorization.md) | Permission catalog, scopes, protected health permissions, default roles | **approved** 2026-12-07; built (increment 2) |
| [05-storage-r2.md](05-storage-r2.md) | Cloudflare R2 setup, migration of existing files, backups | live since 2026-12-07 |
| [06-decisions.md](06-decisions.md) | The troop's answers, member code format, email options, implementation decisions, increments | 2026-12-07 |
| [questions-ar.md](questions-ar.md) | Business rules only the troop can decide (Arabic) | **answered** 2026-12-07 |
| [proposed-schema.prisma](proposed-schema.prisma) | Proposed registry schema (62 tables); increment 1 now lives in `prisma/schema.prisma` | validated |
| [proposed-integrity.sql](proposed-integrity.sql) | Partial unique indexes, CHECKs, history triggers | validated |
| [proposed-integrity-scenarios.sql](proposed-integrity-scenarios.sql) | 31 raw-SQL attacks on those rules | all pass |

## What is built and what is not

**Phase 4a (live):** sign-in with NextAuth.js (credentials, JWT session revocable from the
database, rate limiting, audit); Cloudflare R2 storage for uploads (public bucket) and
presigned access to a private bucket; the move of existing files from Supabase Storage;
an integration-test runner against a local throwaway database.

**Registry increment 1, organization core (live on production since 2026-12-07):**
migration `20261207120000_registry_org_core` (11 new tables, purely additive, with its
database rules and reference data) and the services in `src/modules/registry` (members
with random codes, statuses with history, unit and group memberships, transfers, editable
positions with stage titles, appointments, member history, audit in the same
transaction). Proven by 27 integration tests, which cover the brief's scenarios 1–7 and
12, plus raw-SQL attacks.

**Registry increment 2, authorization (branch `feat/registry-authorization`, not yet on
production):** migration `20261207140000_accounts_and_roles` (`User`, `Role`,
`RolePermission`, `RoleAssignment`; today's admins copied into `User` with the same ids
and the system administrator role; the `Admin` table kept for rollback) and
`src/modules/access` (permission catalog, scopes, protected health permissions, the
decision function and the database filter for lists). Every registry service now asks it,
with the target read from the database; sign-in and the website-content pages use `User`
and `site.content`. Accounts and roles are managed through services with a no-escalation
rule; the database keeps role history, never deletes an account and always keeps one
active system administrator. Proven by 16 integration tests (the brief's scenarios 8, 9
and 10, former members, health, escalation, raw-SQL attacks) and 10 unit tests of the
decision function. The migration was rehearsed on a restored copy of the production
backup, rollback and re-apply included: every existing row unchanged. Decisions D17–D27 in
[06-decisions.md](06-decisions.md); applying it is in the runbook (§4).

**Not built yet:** admin screens and member accounts (3), profile sections, health and
verification (4), documents (5), import (6).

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
| D10–D16 | Stage derived from the unit's stage page; `[start, end)` periods; statuses only through history rows; holder limits under an advisory lock; suspension vs end of membership; interim authorization; schema aligned with production | See [06-decisions.md](06-decisions.md) | — |
| D17–D27 | Accounts copied from `Admin` with the same ids; former members at troop level only; the former-unit flag is read-only; unplaced members are troop-only; no escalation; always one system administrator; accounts never deleted; `site.content` for the website pages; `AuditLog.adminId` kept; shipped roles as approved; pinned `search_path` | See [06-decisions.md](06-decisions.md) | — |

## Verify the design yourself

Requires a local PostgreSQL (never production; the commands refuse non-local databases
where it matters).

```sh
pnpm test                       # 109 unit tests
TEST_DATABASE_URL=postgresql://user@127.0.0.1:5432/rf_app_test pnpm test:integration
                                # wipes and migrates that *_test database, then runs tests/integration
npx tsc --noEmit
```

`tests/integration/registry.int.ts` exercises the business rules through the services
(scenarios 1–7 and 12 of the brief, concurrency included); `registry-db.int.ts` attacks the
same rules with raw SQL that bypasses the services, and checks Row Level Security on every
table and the seeded reference data; `authorization.int.ts` covers scenarios 8–10, roles,
scopes, protected health permissions and the account rules; `auth.int.ts` covers sign-in
and session revocation. 50 integration tests in all.

The proposed files (`proposed-schema.prisma`, `proposed-integrity.sql` and its scenarios)
describe the **whole** registry as approved. The part built so far now lives in
`prisma/schema.prisma` and the `20261207120000_registry_org_core` and
`20261207140000_accounts_and_roles` migrations, which are authoritative where they differ (see the header of `proposed-schema.prisma`). The proposed
files are no longer meant to be appended to the current schema; each later increment
moves its part into a migration, with tests, the same way.
