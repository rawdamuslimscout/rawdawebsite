# 01 — Technical assessment

Status: written 2026-12-06 after reading the whole repository and running it against a
throwaway local PostgreSQL. Companion documents: [02 member registry](02-member-registry.md),
[03 form builder](03-form-builder.md), [04 authorization](04-authorization.md),
[05 storage (R2)](05-storage-r2.md), [questions for the troop (Arabic)](questions-ar.md).

## 1. Existing architecture

| Area | What exists today |
|---|---|
| Shape | One Next.js App Router application. Public pages under `src/app/(site)`, an admin area under `src/app/admin/(protected)`, a public read-only JSON API at `/api/[resource]`. |
| Data access | Prisma client singleton (`src/lib/prisma.ts`); public reads in `src/lib/data*.ts` with ISR (`revalidate`) and a bounded retry for transient connection errors (`db-retry.ts`). No static fallback: pages need the database. |
| Admin | A **registry-driven generic CRUD** (`src/lib/admin-resources.ts`, 20 resources): field configs drive the form UI (`ResourceManager`, `FieldInput`), validation (`coerceValues`), server actions (`[resource]/actions.ts`) and storage cleanup. Business validation hooks live in `resource-hooks.ts` (e.g. org-tree cycles, unit-only leaders). |
| Security | Server actions re-check the session; per-admin upload rate limit; magic-byte file validation; strict CSP + security headers in middleware; audit log for logins and edits; RLS enabled (no policies) so Supabase's API roles can't touch tables. |
| Tests | `node:test` + `tsx`, 76 unit tests (now 89), no database needed. |
| Ops | Vercel hosting, Supabase Postgres (pooled `DATABASE_URL`, direct `DIRECT_URL`), migrations applied manually (`prisma migrate deploy`), documented runbook (`docs/operations-runbook.md`). |

The code is careful and well commented; error messages are Arabic and written for
non-technical admins. The generic admin is a good fit for **website content** and a poor
fit for **domain records with history** (members, memberships, appointments), which need
dedicated services, transactions and invariants rather than row editing.

## 2. Technology stack

Next.js 15.5 (App Router; React 18.3 in `package.json`, Next's bundled React for the app
directory) · TypeScript 5.9 strict · Tailwind 3.4 with brand tokens (purple `#4B2A82`,
turquoise, gold, cream; El Messiri + Cairo fonts) · Prisma 5.22 · PostgreSQL (Supabase) ·
pnpm 10 · Vercel. Added in this phase: **next-auth 4.24.15** (latest stable; v5 is still
beta), **aws4fetch** (SigV4 signing for R2, Cloudflare's documented lightweight client).
Removed: `@supabase/supabase-js` (only Storage used it).

## 3. Existing database and data model

24 tables, all website content except three technical ones:

* **Technical**: `Admin` (username, scrypt hash, `sessionVersion`), `RateLimit`, `AuditLog`.
* **Content**: site settings, stats, `ScoutStage` (3 combined public stages), activities,
  events, camps, map places, milestones, values, news, gallery, blog, library, join
  pricing, FAQ.
* **Organisational structure (public)**: `OrgNode` (tree: association → governorate →
  troop → dean/council/unit; units carry stage, ages, weekly meeting), `OrgPerson`
  (public leader profiles), `OrgAssignment` (person ↔ node with a title),
  `OrgQualification`.
* **Legacy, kept for data safety**: `ScoutLeader`, `JoinSchedule`.

There are **no member records, memberships, appointments, users or roles** yet. `OrgPerson`
/ `OrgAssignment` are presentation records for the public structure page, not a registry.

Findings:
* **Schema drift (fixed in this phase):** the first migration created
  `JoinSchedule.leaders`, but `schema.prisma` did not declare it, so the next
  `prisma migrate dev` would have generated a destructive `DROP COLUMN`. The column is now
  declared (no database change); `prisma migrate diff` between the migrations and the
  schema is empty.
* All 15 migrations apply cleanly from scratch (verified on local PostgreSQL 13).
* Every deletion policy that matters is `Restrict` or `SetNull`, except
  `OrgAssignment`/`OrgQualification`, which cascade from their node/person (acceptable for
  presentation data; the registry must not copy this).

## 4. Authentication: assessment and NextAuth.js strategy

**Before:** a hand-written HMAC-signed cookie (`v2.<adminId>.<exp>.<version>.<mac>`),
checked at the edge (signature + expiry) and again on the server against
`Admin.sessionVersion` (so logout and password resets revoked all sessions). It was solid,
but bespoke, single-role, and without account lifecycle (activation, deactivation, reset).

**Done in this phase (no schema change):**
* NextAuth.js v4 with a **Credentials provider** and **JWT sessions** (`src/lib/auth-options.ts`,
  `src/app/api/auth/[...nextauth]/route.ts`). Credentials sign-ins can't use database
  sessions in NextAuth, so **no database adapter**; this is the documented combination.
* **Revocation is preserved**: the encrypted token carries `uid` and `sv` (session
  version). `getSessionAdminId()` compares `sv` with the database on every admin layout,
  page and server action; NextAuth's `signOut` event bumps the version, so every token of
  that account dies, not just the browser's. Verified end to end over HTTP: a cookie
  captured before logout is rejected afterwards.
* Same protections as before: scrypt hashes with transparent rehash, constant-time
  comparison against a dummy hash for unknown users, three-tier rate limits (IP,
  username+IP, username), audit entries, `__Host-` cookie, `SameSite=Strict`, absolute
  8-hour lifetime.
* Middleware decrypts the token at the edge (`getToken`) and redirects to
  `/login?callbackUrl=…` (same-site `/admin` paths only: no open redirect). `/admin/login`
  forwards to `/login`.
* New login page in the site's visual identity (deep-purple canvas band, crest, gold accent).

**Next (after approval):** `User` replaces `Admin` (rows copied with the same ids so the
audit trail stays continuous), linked optionally to a `Member`; activation and reset
through one-time links (hashed tokens, 1-hour expiry) that an administrator can hand over
by WhatsApp until an email provider is chosen; deactivation bumps `sessionVersion` and
never touches the member record; scoped roles ([04](04-authorization.md)).
*(Built in increment 2 on 2026-12-07, except the activation and reset links, which come
with the account screens in increment 3; see [06](06-decisions.md).)*

Environment change: `NEXTAUTH_SECRET` (≥ 32 random characters) and
`NEXTAUTH_URL=https://www.rawdamuslimscout.org` replace `SESSION_SECRET`. Everyone signs in
once more after the deploy (the old cookie name is simply ignored).

## 5. Public functionality that must be preserved

Home (hero, sections, map, gallery strip, news, salawat button), about, structure (public
org tree + units + leaders), news + article pages, blog, FAQ, gallery, library (OneDrive
previews), join (schedule from units, pricing, WhatsApp/phone CTAs), contact (WhatsApp
composer), scout letters (AR/EN), sitemap/robots/OG image/JSON-LD, the CSP and security
headers, ISR caching. All public URLs stay unchanged. The production build and the
public pages were verified after this phase's changes.

## 6. Architectural problems identified

1. **No domain layer.** Everything is either content CRUD or a page query. Registry rules
   (one current unit, history, scoped access) need services with transactions; putting them
   into the generic CRUD would bury them in field configs.
2. **Single all-powerful role.** Any admin can do everything. Fine for website content;
   unacceptable for minors' personal and health data.
3. **Public structure ≠ registry.** `OrgPerson`/`OrgAssignment` will overlap with members
   and appointments. Plan: the registry becomes the source of truth and the public
   structure page *publishes* selected registry data (Phase 7), instead of two lists drifting.
4. **Local `.env` points at production** (runbook §3). Any local `migrate dev` or seed is a
   production risk. This phase never touched it: all database work ran on a throwaway local
   cluster. A separate development database should come before the registry migrations.
5. **No private storage.** Everything uploaded was public. Identity, certificate and
   medical scans need a private bucket with authorised, audited, short-lived access (now
   built: R2 private bucket + presigned URLs).
6. **Audit log is best-effort and unstructured** (`meta` string, no before/after). The
   registry needs structured, transactional audit (written in the same transaction as the
   change) and append-only protection (trigger in [proposed-integrity.sql](proposed-integrity.sql)).
7. **Schema drift** (fixed, §3).

## 7. Target architecture

A **modular monolith** inside the same Next.js app, keeping the existing conventions:

```
src/
  app/(site)/            public website (unchanged)
  app/(auth)/login       NextAuth sign-in
  app/admin/(protected)/ management portal (registry pages + existing content pages)
  modules/               NEW — business domains, framework-free and testable
    identity/            users, activation/reset tokens
    authorization/       permission catalog, scoped policy, guards
    registry/            members and the 8 profile sections
    organization/        units (OrgNode), groups, memberships, transfers
    appointments/        positions, official assignments
    records/             ranks, degrees, courses, studies, wood badges, leadership
    documents/           private documents, verification, access log
    profile-config/      form builder (versions, fields, conditions)
    imports/             CSV/Excel import pipeline
    audit/               structured audit
  lib/                   infrastructure (prisma, r2, storage, rate limit…), as today
```

Rules: pages and server actions are thin (parse → call a service → revalidate); a
**service authorises inside itself** after loading the target from the database (the
scope comes from stored data, never from the client); every multi-step change is one
transaction with its audit entry; the database enforces the invariants that matter
(partial unique indexes, composite foreign keys, triggers), all proven on real PostgreSQL.
Validation: **zod** for new modules (added when the first module lands); the generic
content admin keeps its own working validator. Tests: keep `node:test` (one runner, no
duplicate frameworks) and add `pnpm test:integration` against a wiped local `*_test`
database (built in this phase).

## 8. Proposed domain model

Detailed in [02-member-registry.md](02-member-registry.md). In one paragraph: a `Member` is
the person, independent of any `User` account. A member has at most one current
`UnitMembership` (a unit is an existing `OrgNode` of kind `unit`, enforced by a composite
foreign key), any number of current `GroupMembership`s in groups *of that unit* (also
enforced by composite keys), and `OfficialAssignment`s anchored on the right membership by
level: group positions on a group membership, unit positions on the unit membership,
troop positions on neither. Ranks, degrees, courses, studies, wood badges, leadership-body
memberships, external positions and tasks are separate typed record tables, each with
its own history. System roles are a separate axis entirely.

## 9. Roadmap

| Phase | Content | State |
|---|---|---|
| 1 | Repository analysis | **done** (this document) |
| 2 | Domain discovery | **questions ready to send** ([questions-ar.md](questions-ar.md)) |
| 3 | Architecture and database design | **proposed, awaiting approval** (02–04, validated schema + SQL) |
| 4a | NextAuth.js, Cloudflare R2 storage, test infrastructure | **done** |
| 4b | `User`/roles migration, account lifecycle, scoped authorization, structured audit | after approval |
| 5 | Registry core: reference data, members (Section 1), private documents, units/groups/memberships/assignments with history, dashboard | after approval |
| 6 | Sections 2–8, records, verification workflow, reports with field-level export | |
| 7 | Imports (CSV/Excel); public integration (Join form → applications, structure page from registry); form builder | |
| 8 | Activities and attendance, progression (badge requirements), production hardening, backups of R2 | |

The reference product at ssm.scouthub.dev (read-only, public pages) reinforced three ideas
that fit later phases: per-requirement badge progress linked to attendance, bulk Excel
onboarding, and an annual report drafted from records. Nothing is copied from it.

## 10. Risks and open questions

**Confirmed requirements** (from your briefs): User ≠ Member; one unit at a time; many
groups in that unit; responsibilities never create memberships; group-level assignments
need a group membership; ranks ≠ assignments ≠ degrees; courses ≠ studies; leadership
memberships separate; multiple wood badges; restricted health data; private documents;
append-only history; everything auditable; NextAuth; Cloudflare storage; the site's design.

**Assumptions** (safe defaults, reversible, listed so you can correct them):
* "Unit" = the existing units (قطيع / فرقة / عشيرة …) stored as `OrgNode` kind `unit`;
  "group" = سداسية / طليعة / رهط or another team inside one unit.
* Troop-level positions (عميد فوج، نائب عميد، قائد تدريب فوج، أمين سر فوج) need no unit
  membership.
* A member may exist without a current unit (newly registered, troop-level leaders).
* Dates of internally managed records (memberships, assignments) are required and can't be
  in the future; dates of externally sourced history (old courses, commissionate posts)
  are optional.

**Needs your decision** (blocking the registry migration; full list with options in
[questions-ar.md](questions-ar.md)):
1. **Scope**: is the registry for Fawj Rawda's members only (using the commissionate's
   form), or for the whole North Commissionate (all troops in the form's list)? This
   changes the organization model and who the administrators are.
2. Which unit/group/troop level each listed position belongs to (e.g. «كا / عريف أول»).
3. Maximum holders per position (one أكيلا per unit?) and whether one person may hold
   two positions in the same group.
4. Values for membership status, graduation status and employment status.
5. Registry number format; whether an official association number exists.
6. Who may see health data (a health officer role? unit leaders during camps?) and the
   retention period for medical data and documents of members who left.
7. Whether emergency contacts count as health data or as ordinary personal data.
8. Whether data of minors needs guardian consent recorded in the system.

**Risks**: production `.env` on the developer machine (§6.4); migrating `OrgPerson` data
into members needs a manual matching pass; the registry is large (62 tables at full scope)
— it ships in phases, each with its own migration and tests; health data is a legal and
reputational risk, hence strict defaults; R2 has no built-in malware scanning (mitigations
in [05](05-storage-r2.md)).
