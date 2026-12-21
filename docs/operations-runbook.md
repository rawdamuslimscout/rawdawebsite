# Operations runbook: backups, environments, migrations, seed

For whoever maintains rawdamuslimscout.org. Every step here is **manual and deliberate**; nothing in the app runs it automatically.

**Rules of thumb**

- Never paste connection strings, keys or passwords into chat, issues or commits. Commands below read them from environment variables.
- Never run `prisma migrate dev`, `prisma migrate reset`, `prisma db push` or `pnpm db:seed` against production.
- Production credentials belong in Vercel (and a password manager), **not** in the local `.env`.

Placeholders used below (set them in your shell; do not commit them):

| Variable | Meaning |
|---|---|
| `PROD_DIRECT_URL` | Production Postgres, **session** connection (port 5432) from Supabase → Connect |
| `DEV_DIRECT_URL` | The development project's session connection (port 5432) |
| `PROD_SUPABASE_URL`, `PROD_SERVICE_ROLE_KEY` | Production project URL and service-role key: only for backing up the **legacy** Supabase Storage bucket (§1b) until its files are moved to R2. The app no longer uses the key |

---

## 1. Back up production (database + files) — do this first, then weekly

Supabase Free has **no automatic backups and no point-in-time recovery**. Until you do this, a mistake cannot be undone.

### Easiest: one command

```sh
pnpm backup:production              # → ../rawda-backups/<date>/ next to the project folder
pnpm backup:production D:\backups   # or any folder outside the project
```

Read-only. It dumps the database (`database.dump` + readable `database.sql`, checked by reading the dump back) and downloads every file of the legacy Supabase bucket (`storage-uploads/`), using `DIRECT_URL`, `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` from `.env` or the shell. If the local `pg_dump` is older than the server, it uses Docker instead: open Docker Desktop first. Re-running on the same day resumes the file download. Then do §1c. Sections 1a and 1b below are the manual equivalent.

### 1a. Database

Needs PostgreSQL 15+ client tools (`pg_dump`, `psql`); the Supabase CLI (`supabase db dump`) is an alternative but needs Docker.

```sh
STAMP=$(date +%Y-%m-%d)
mkdir -p "backups/$STAMP"     # keep backups OUTSIDE the repo folder, e.g. an external/cloud drive
pg_dump "$PROD_DIRECT_URL" --schema=public --no-owner --no-privileges \
  --format=custom --file="backups/$STAMP/public.dump"
pg_dump "$PROD_DIRECT_URL" --schema=public --no-owner --no-privileges \
  --format=plain  --file="backups/$STAMP/public.sql"   # human-readable copy
```

- `--schema=public` covers every app table **including `_prisma_migrations`** (migration history travels with the backup).
- Supabase-managed schemas (`auth`, `storage`, …) are not needed: the app does not use Supabase Auth, and files are backed up separately below.
- Read-only: `pg_dump` takes a consistent snapshot and changes nothing.

### 1b. Files

**Cloudflare R2** (uploads since the move to R2, and member documents later): weekly `rclone copy` with a read-only token, as described in [platform/05-storage-r2.md](platform/05-storage-r2.md) §7. The private bucket holds confidential documents: its backup goes on an encrypted disk only.

**Legacy Supabase Storage** (the `uploads` bucket, ~145 files, ~43 MB): back it up once before running `pnpm storage:migrate-to-r2`, and keep that copy until the old bucket is deleted. Any tool that can list and download a Supabase bucket works (Supabase CLI `supabase storage cp -r --experimental`, or the dashboard for a one-off). A minimal read-only Node script; `@supabase/supabase-js` is no longer a dependency of the site, so run it in a separate empty folder after `npm init -y && npm i @supabase/supabase-js`:

```js
// save as backup-storage.mjs in that folder (OUTSIDE the repo), run: node backup-storage.mjs <targetDir>
import { createClient } from "@supabase/supabase-js";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
const s = createClient(process.env.PROD_SUPABASE_URL, process.env.PROD_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const bucket = "uploads", out = process.argv[2];
async function walk(prefix = "") {
  const { data, error } = await s.storage.from(bucket).list(prefix, { limit: 1000 });
  if (error) throw error;
  for (const e of data) {
    const path = prefix ? `${prefix}/${e.name}` : e.name;
    if (!e.id) { await walk(path); continue; }            // folder
    const { data: blob, error: err } = await s.storage.from(bucket).download(path);
    if (err) throw err;
    await mkdir(dirname(join(out, path)), { recursive: true });
    await writeFile(join(out, path), Buffer.from(await blob.arrayBuffer()));
    console.log("saved", path);
  }
}
await walk();
```

Afterwards, check the count: it should match the number of objects in the dashboard (Storage → uploads).

### 1c. Where to keep backups

At least two places, one of them off your computer (e.g. a cloud drive owned by the troop, not a personal account). Keep the last 4 weekly copies plus one monthly copy.

---

## 2. Verify a backup by restoring it (into the development project)

A backup you have never restored is not a backup.

```sh
pg_restore --no-owner --no-privileges --clean --if-exists \
  --dbname="$DEV_DIRECT_URL" "backups/$STAMP/public.dump"
```

Then check:

1. `DATABASE_URL="$DEV_DIRECT_URL" DIRECT_URL="$DEV_DIRECT_URL" pnpm prisma migrate status` → *Database schema is up to date*.
2. Row counts match production for a few tables (Supabase → Table editor, or `select count(*)` in both).
3. Run the site locally against the dev project (section 3) and open `/`, `/structure`, `/faq`, `/news`.
4. The restored rows still contain **production** file URLs, so the dev site shows production images (read-only). The admin panel only deletes files in the R2 bucket configured in `.env` (and never deletes legacy Supabase files), so a dev admin can't delete production files as long as `.env` names the **dev** buckets.

---

## 3. Separate development project (stop developing against production)

Today the local `.env` points at the production project: saving in the local admin panel edits the live site, and `prisma migrate dev` could offer to **reset** it.

1. Supabase dashboard → New project (Free allows 2 active projects), same region (eu-central-1) as production.
2. Create the **dev** R2 buckets and a dev-only token ([platform/05-storage-r2.md](platform/05-storage-r2.md) §1 and §4).
3. Restore the latest backup into it (section 2) — or start empty: `DATABASE_URL=... DIRECT_URL=... pnpm prisma migrate deploy`, then `pnpm db:seed` (the working-tree seed is create-only).
4. Rewrite the local `.env` with the **dev** values only (see `.env.example`):
   - `DATABASE_URL` = dev pooled (port 6543, `?pgbouncer=true`), `DIRECT_URL` = dev session (port 5432)
   - `R2_*` and `NEXT_PUBLIC_R2_PUBLIC_URL` = the **dev** buckets and token
   - `NEXT_PUBLIC_SUPABASE_URL` = the production project URL only while old uploads still live there (lets restored rows display their images; nothing writes to it)
   - a **new** `NEXTAUTH_SECRET` (`openssl rand -hex 32`), `NEXTAUTH_URL=http://localhost:3000`, and a dev-only admin password
5. Move the production values to a password manager. They stay set in Vercel → Settings → Environment Variables (Production).
6. Optional but recommended: in Vercel, give **Preview** deployments the dev project's variables, so preview builds never touch production.

Check: the project ref in `.env` (the part before `.supabase.co`) is no longer the production ref.

---

## 4. Migrations: reconcile history with the repository

### Current state (verified 2026-10-12, read-only)

- Production has 11 migrations applied, the last two on 2026-10-11 22:07 UTC: `20261012100000_enable_rls`, `20261012110000_content_dates_and_news_body`.
- Those two folders exist **only in the working tree** (untracked). Their files match the applied checksums exactly. **Do not edit them.**
- Line-ending mismatch (Git `core.autocrlf=true` converts files on checkout). Prisma stores a SHA-256 of each applied file:

| Migration | Applied as | Stored in Git | Checkout here | Matches production on… |
|---|---|---|---|---|
| `20260924195510_` | LF | LF | CRLF | Linux/CI only (**not** this PC) |
| `…26120000…`, `…26140000…`, `…1001120000…` | CRLF | LF | CRLF | this PC only (**not** Linux/CI) |
| `…0927120000…`, `…0927150000…` | single line | — | — | everywhere |
| `…1004141723_`, `…1004201050_`, `…1005190037_` | LF | LF | LF | everywhere |
| the two new ones | LF | untracked | LF | here now; **not** on a future Windows clone |

`prisma migrate status` does not flag this, `prisma migrate deploy` only applies pending migrations, but **`prisma migrate dev` treats a changed applied migration as drift and offers to reset the database.**

### Fix (one commit, review the diff before committing)

1. Stop Git from converting migration files — create `.gitattributes`:

   ```gitattributes
   # Prisma checksums every applied migration byte for byte: never convert line endings.
   prisma/migrations/**/migration.sql -text
   ```

2. Make each file's bytes equal what production applied:
   - `20260924195510_`: restore the LF version from Git: `git checkout -- prisma/migrations/20260924195510_/migration.sql`
   - the three CRLF-applied ones and the two new ones: keep the current working-tree bytes.
3. Stage exactly those bytes: `git add .gitattributes prisma/migrations` (with `-text`, Git stores the files as they are).
4. Verify **before committing** with a read-only checksum comparison against production (or the dev restore). Every line must say `MATCH`:

   ```sh
   node -e "
   const {PrismaClient}=require('@prisma/client');const fs=require('fs'),c=require('crypto');
   const p=new PrismaClient({datasources:{db:{url:process.env.CHECK_URL}}});
   p.\$queryRawUnsafe('select migration_name, checksum from _prisma_migrations where rolled_back_at is null').then(async rows=>{
     for(const r of rows){const f='prisma/migrations/'+r.migration_name+'/migration.sql';
       console.log((c.createHash('sha256').update(fs.readFileSync(f)).digest('hex')===r.checksum?'MATCH  ':'DIFFERS')+' '+r.migration_name)}
     await p.\$disconnect()})"
   ```

   (`CHECK_URL` = a session connection string; the query only reads `_prisma_migrations`.)
5. Commit; then, on a fresh clone, re-run step 4 to confirm.

### Applying the registry migrations (December 2026)

State found in the 2026-12-06 backup (read-only check, rehearsed locally on 2026-12-07):

- `20261015120000_library_onedrive_url` is **not recorded** in production's
  `_prisma_migrations`, although its column (`LibraryResource.oneDriveUrl`) exists: it was
  added by hand. `migrate deploy` would try to add the column again and stop with an error,
  so record it as applied first (step 2). That writes one row to `_prisma_migrations` and
  changes no table.
- The 14 recorded migrations match the repository files byte for byte.

Steps (from a clean checkout of the branch or of `main` after the merge, with
`PROD_DIRECT_URL` = the session connection string, port 5432):

1. Back up: `pnpm backup:production` (section 1).
2. One time only: `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate resolve --applied 20261015120000_library_onedrive_url`
3. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`.
   It applies `20261207110000_join_schedule_drop_legacy_leaders` (no change on
   production: the column is already gone) and `20261207120000_registry_org_core`
   (11 new tables and their rules; existing tables untouched, except that `AuditLog` becomes
   insert-only and `OrgNode` gets a unique index on `(id, kind)`).
4. Check: `pnpm prisma migrate diff --from-url "$PROD_DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`
   prints nothing and exits 0 (production matches the schema), and Supabase → Advisors →
   Security shows no "RLS disabled" error.
5. Smoke test the site (home, /structure, /join, admin login, one edit).

Rehearsal on a local restore of the backup: steps 2–4 passed; all 24 existing tables kept
their row counts; `OrgNode`, `JoinSchedule`, `ScoutStage` and `AuditLog` were identical
before and after. Rollback while the new tables hold no real data: see the header of the
registry migration.

**Done on production, 2026-12-07** (before: a read-only JSON snapshot of every table in
`../rawda-backups/2026-12-07-before-registry`, as Docker was not running for `pg_dump`):
steps 2–5 passed; no drift; content-table row counts unchanged; the 3 stages linked to the
3 stage pages; RLS on every table; 16 `rf_*` triggers; the audit log refuses updates;
the public pages answer 200.

### Applying increment 2: accounts and roles

Migration `20261207140000_accounts_and_roles` (rehearsed on a local restore of the
2026-12-06 backup on 2026-12-07; see below). It copies each `Admin` into `User` (same id,
lower-case username, same password hash and session version) and grants it the system
administrator role. The release that comes with it signs in with `User` and checks
permissions. The previous release keeps working on the migrated database (it still reads
`Admin`; a trigger copies its password changes and sign-outs into `User`). So **apply the
migration first, then deploy the release right away.**

1. Back up: `pnpm backup:production` (section 1), or the read-only JSON snapshot used on
   2026-12-07 if Docker isn't running.
2. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`
   applies only this migration. It stops, changing nothing, if two admins' usernames differ
   only by letter case.
3. Check: `pnpm prisma migrate diff --from-url "$PROD_DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`
   prints nothing and exits 0. In Supabase → Advisors → Security, the "function search
   path mutable" warnings are gone and no table has RLS disabled.
4. Merge to `main` (Vercel deploys it).
5. Smoke test: sign in with the existing admin account (the username is no longer
   case-sensitive), open the admin pages, make and undo one small edit, sign out. The
   public pages answer 200.

Rollback:

- **Code only:** Vercel → promote the previous deployment. It reads `Admin`, which still
  holds the same passwords. Sign-outs and password changes made under the new release are
  not copied back, so after such a rollback run
  `UPDATE "Admin" SET "sessionVersion" = "sessionVersion" + 1;` to end every open session.
- **Database:** only while no users or roles were created; the steps are in the header of
  the migration (drop the trigger, the 4 tables, the enum and the 5 functions, delete the
  `_prisma_migrations` row). The code must be rolled back first.

Rehearsal (local restore of the 2026-12-06 backup, with increment 1 applied first): no
drift; only the 4 new tables and one `AuditLog` row added (the bootstrap grant); every
existing table's contents identical; the one admin copied with its password hash and
session version; RLS on every table; every `rf_*` function has a fixed `search_path`;
22 `rf_*` triggers. Through the new code: an existing session token stayed valid, the
admin could edit website content and manage users and roles, and could **not** read
health data (protected; granted only explicitly). Rollback and re-apply were rehearsed
twice; the copy was deleted afterwards.

**Done on production, 2026-12-07** (before: a read-only JSON snapshot of every table in
`../rawda-backups/2026-12-07-before-accounts`, as Docker was not running): steps 2–4
passed, then `main` was deployed (merge `f0c851b`). No drift; every existing table's
contents unchanged (`AuditLog` +1, the bootstrap grant); the one admin copied exactly; 10
roles, 107 role permissions, 1 system administrator grant; RLS on every table; all 17
`rf_*` functions with a fixed `search_path`; 22 `rf_*` triggers. After the deploy the
public pages answer 200 and `/admin` redirects to the login page.

### Applying increment 3: admin screens and one-time password links

Migration `20261207160000_account_links` is additive: one enum, one table
(`AccountLink`) and its guard function; no existing table or row changes. The running
release ignores the new table, so **apply the migration first, then deploy**, as before.

1. Back up: `pnpm backup:production` (section 1), or the read-only JSON snapshot.
2. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`
   applies only this migration.
3. Check: `pnpm prisma migrate diff --from-url "$PROD_DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`
   prints nothing and exits 0; `AccountLink` has RLS enabled (Supabase → Advisors →
   Security shows nothing new).
4. Merge to `main` (Vercel deploys it).
5. Smoke test, as the system administrator: the admin home shows the registry sections;
   open الأعضاء, الوحدات والمجموعات, المهامّ والمراحل, الحسابات and الأدوار; on an
   account's page issue a link and cancel it. Sign in once with a member code if a member has an account. The public
   pages answer 200.

To give someone access: **الحسابات → حساب جديد** (link it to their member record if they
have one; or **إنشاء حساب للعضو** on the member's page), grant a role if they lead something (a
plain member needs none), then **إصدار رابط تفعيل الحساب** on the account's page and send
it to them yourself (WhatsApp, SMS). The
link is shown once, works once, for 24 hours. A forgotten password is handled the same way:
issue a new link.

Rollback:

- **Code only:** Vercel → promote the previous deployment. Nothing else is needed; links
  issued meanwhile simply stop working, and passwords already set stay set.
- **Database:** the steps are in the header of the migration (drop the table, the enum
  and the function, delete the `_prisma_migrations` row). Roll the code back first.

Rehearsal, 2026-12-07, on a local restore of the 2026-12-06 backup brought to
production's current state (`20261015120000_library_onedrive_url` recorded as applied,
then every migration up to increment 2): applying the migration, rolling it back as
written in its header, and re-applying it each left all 39 existing tables identical
(checksums of every row), with no drift; `AccountLink` has RLS and a pinned
`search_path`. Through the new code on that copy: the existing administrator saw every
section, a link for that account was a reset, set the password, ended the old sessions and
the new password signed in; the audit log recorded the issue and the change, never the
link. The copy was deleted afterwards. Separately, the built app ran locally on sample
data (troop, units, groups, members, appointments, accounts): every page loaded as an
administrator, a unit leader and a member, each saw only their scope, and the link,
password and permission flows behaved as specified.

**Done on production, 2026-12-07** (before: a read-only JSON snapshot of every table in
`../rawda-backups/2026-12-07-before-account-links`, as Docker was not running): steps
2–4 passed, then `main` was deployed (merge `af9e623`). No drift; every existing table's
contents identical to the snapshot (`_prisma_migrations` +1 row); 41 tables, RLS on every
one; `AccountLink` empty, with its one-live-link index; 23 `rf_*` triggers; every `rf_*`
function with a fixed `search_path`. After the deploy the public pages, `/login` (which
now mentions the member code) and `/activate` (no referrer, not indexed) answer 200, and
every `/admin` page redirects to the login page. The signed-in part of step 5 is for the
system administrator to do.

### Applying increment 4a: profile sections 1–5

Migration `20261207180000_profile_sections_1_5` is additive: 11 new tables (the profile
sections and the form's reference lists, seeded), 6 enums, 3 guard functions, and 11 new
`Member` columns, all nullable except `isEmployed`, which every existing member gets as
`NOT_PROVIDED`. No existing value changes. The running release ignores the new columns and
tables, but **the new release needs them** (it fails on a database without them), so
**apply the migration first, then deploy right away**, as before.

1. Back up: `pnpm backup:production` (section 1), or the read-only JSON snapshot.
2. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`
   applies only this migration.
3. Check: `pnpm prisma migrate diff --from-url "$PROD_DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`
   prints nothing and exits 0; the 11 new tables have RLS enabled (Supabase → Advisors →
   Security shows nothing new).
4. Merge to `main` (Vercel deploys it).
5. Smoke test, as the system administrator: on a member's page the **الملف الشخصي** tab
   opens the profile; add and correct an address, then remove it with a reason (it stays,
   marked removed). The **الملف الصحي** tab does not appear for the system administrator
   (health is protected). To enter health data, grant **المسؤول الصحي** to the account that
   will do it (الحسابات → the account → منح دور), then open the tab from that account.
   The public pages answer 200.

Rollback:

- **Code only:** Vercel → promote the previous deployment. It ignores the new tables and
  columns; data entered in them stays for the next deploy.
- **Database:** the steps are in the header of the migration (in one transaction: the
  `Member` columns first, then the tables, enums and functions, then the
  `_prisma_migrations` row). Roll the code back first. Data entered in the profile
  sections is lost, so once they hold data, fix forward instead.

Rehearsal, 2026-12-07, on a local restore of the 2026-12-06 backup brought to
production's current state (every migration up to increment 3), with three members added
first so that existing `Member` rows were covered: applying the migration left all 40
existing tables identical (checksums of every row, on their existing columns), with no
drift, RLS on all 52 tables, 34 `rf_*` triggers and every `rf_*` function with a fixed
`search_path`; the existing members read `isEmployed = NOT_PROVIDED` and nothing else
new. The first rollback attempt, following the header as first written, was refused by
PostgreSQL (`Member.nationalityId` references `Nationality`) and changed nothing; the
header was corrected (columns first). The corrected rollback returned the schema exactly
to increment 3's; re-applying, rolling back again and re-applying each left every
existing table identical. Through the new code on that copy, the existing administrator
saw the profile, saved a phone (kept as typed, plus `+961…`) and an address (audited by
field name only), and was refused the health page. The new release, run against the
copy before the migration, fails on the missing columns: hence the order above. The copy
was deleted afterwards. Separately, the built app ran locally on sample data as six
accounts (system administrator, registry officer, unit leader, unit administrator, health
officer, member): each saw exactly the sections its roles allow, health details appeared
only on the health page, and refused changes (another unit's member, a read-only role,
restricted or health data without the permission, a removal below troop level) came back
with their Arabic message.

**Done on production, 2026-12-07** (before: a read-only JSON snapshot of every table in
`../rawda-backups/2026-12-07-before-profile`, as Docker was not running): steps 2–3
passed, then `main` was deployed. No drift; every existing table's contents identical to
the snapshot on their existing columns (`_prisma_migrations` +1 row); the one existing
member reads `isEmployed = NOT_PROVIDED` with every other new column empty; 52 tables,
RLS on every one; the reference lists seeded (4 nationalities, 8 governorates, 5
institution types, 6 qualifications, 14 job titles), the section tables empty; the
one-current-address index present; 34 `rf_*` triggers; every `rf_*` function with a fixed
`search_path`. The signed-in part of step 5 is for the system administrator to do.

### Applying increment 4b: profile sections 6–8

Migration `20261208120000_profile_sections_6_8` is additive for the data: 19 new tables
(the scouting, leadership and general sections, and the form's lists, seeded), 3 enums, 2
guard functions, and 4 new nullable `Member` columns (`firstScoutingDate`,
`associationJoinDate`, `previousTroopId`, `previousTroopOther`). No member data changes;
the seed links the list entry «فوج روضة الفيحاء - الضم والفرز» to our troop's node without
changing the node. **One configuration change**, the troop's answer of 2026-12-08: the
scouting records are the secretariat's work, so the shipped roles «مسؤول الوحدة» and
«عميد الفوج» lose `records.write` (2 `RolePermission` rows, written to the audit log) and
their descriptions say so; «أمين سرّ الفوج» and «أمين السجلّ» keep it. As a consequence of
the no-escalation rule, a troop leader can no longer grant the registry officer role; the
system administrator does. The running release ignores the new columns and tables, but **the new release
needs them** (it reads members, but fails to change one, on a database without them),
so **apply the migration first, then deploy right away**, as before.

1. Back up: `pnpm backup:production` (section 1), or the read-only JSON snapshot.
2. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`
   applies only this migration.
3. Check: `pnpm prisma migrate diff --from-url "$PROD_DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`
   prints nothing and exits 0; the 19 new tables have RLS enabled (Supabase → Advisors →
   Security shows nothing new).
4. Merge to `main` (Vercel deploys it).
5. Smoke test, as the system administrator: a member's page has the **الملف الكشفي** tab;
   set the scouting dates and the previous troop, add a rank (it shows as «الرتبة
   الأخيرة») and a course, then add a second member to the same course (choose it in
   «دورة مسجّلة»); remove a wrong record with a reason (it stays, marked removed). Under
   الحسابات → الأدوار, «مسؤول الوحدة» and «عميد الفوج» no longer list «تسجيل الشارات
   والدورات». The public pages answer 200.

Rollback:

- **Code only:** Vercel → promote the previous deployment. It ignores the new tables and
  columns; data entered in them stays for the next deploy.
- **Database:** the steps are in the header of the migration (in one transaction: the
  two `Member` constraints and 4 columns first, then the 19 tables, the 3 enums and the
  2 new functions, then `records.write` given back to the two roles with their previous
  descriptions, then the `_prisma_migrations` row; increment 4a's guard functions stay;
  the audit entries stay). Roll the code back first. Data entered in sections 6–8 is lost, so once they
  hold data, fix forward instead.

Rehearsal, 2026-12-08, on a local restore of the 2026-12-06 backup brought to
production's current state (every migration up to increment 4a), with three members, a
unit membership, an address, an education entry and family details added first so that
existing `Member` and 4a rows were covered: run before the migration, the new release
read a member but failed to change one (missing `Member.firstScoutingDate`): hence the
order above. Applying the migration left every existing table identical (checksums of
every row, on their existing columns) except, as intended, `RolePermission` (the two
`records.write` rows gone: only the troop secretary and the registry officer hold it),
`Role` (the two descriptions), `AuditLog` (the two entries of that change) and
`_prisma_migrations`; with no drift, RLS on all 71 tables, 58 `rf_*` triggers and every
`rf_*` function with a fixed `search_path`; the reference lists seeded
(14 troops, 6 ranks, 9 degrees, 6 wood badge levels, 6 leadership bodies, 3 languages, 12
hobbies), our troop's entry linked to the restored troop node, the existing members with
every new column empty. Through the new code on that copy, the existing administrator
opened the scouting page, saved the dates and the previous troop (audited by field name
only), added a rank, a course shared by two members and two languages; the member's unit
membership was unchanged. The rollback, as written in the header, worked at the first
attempt: it returned the roles, their permissions and the schema exactly to increment
4a's, leaving only the audit entries (the log is append-only); re-applying, rolling back
again and re-applying each left every existing table identical apart from new audit
entries. (The rehearsal was run twice, the second time after the troop's answers added
the role change and the rule that a rank record keeps its rank.)
The copy was deleted afterwards. Separately, the built app ran locally on sample data as
six accounts (system administrator, registry officer, unit leader, unit administrator,
health officer, member): each saw the forms its roles allow (unit and health readers
none; the unit administrator the dates, previous troop, languages and hobbies but no
record; the registry officer every record form), the latest rank marked «الرتبة
الأخيرة», the member's own page showed the records without notes or removed ones, and
refused changes (another unit's member or record named by id, a role without the
permission, a removal or course edit below troop level, a second participation in the
same course) came back with their Arabic message.

**Done on production, 2026-12-08** (before: a read-only JSON snapshot of every table in
`../rawda-backups/2026-12-08-before-scouting`, as Docker was not running): steps 2–3
passed, then `main` was deployed. No drift; every existing table's contents identical to
the snapshot on their existing columns except, as intended, `RolePermission` (107 → 105:
`records.write` now held by the troop secretary and the registry officer only), `Role`
(the two descriptions), `AuditLog` (+2: that change) and `_prisma_migrations` (+1); the
one existing member with every new column empty; 71 tables, RLS on every one; the lists
seeded (14 troops, 6 ranks, 9 degrees, 6 wood badge levels, 6 leadership bodies, 3
languages, 12 hobbies) and our troop's entry linked to its node; the section tables
empty; the 7 once-per-member indexes present; 58 `rf_*` triggers; every `rf_*` function
with a fixed `search_path`. The account holding «عميد الفوج» no longer records ranks and
courses, and can't grant «أمين السجلّ»; the system administrator can. The signed-in part
of step 5 is for the system administrator to do.

### Applying increment 4c: completion and four-eyes verification

Migration `20261208180000_profile_verification` is additive: 3 new tables
(`MemberFieldResponse`, `SectionState`, `SectionReview`), 2 enums, an index on
`Member.registryStatus` and 4 guard functions. No existing value changes; the members
keep their status «مسودّة»; `SectionState` is filled from the audit log (who changed each
section of each member last). The running release ignores the new tables, but **the new
release needs them** (it reads members, but fails to save any change on a database
without them, and the failed change leaves nothing behind), so **apply the migration
first, then deploy right away**, as before.

1. Back up: `pnpm backup:production` (section 1), or the read-only JSON snapshot.
2. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`
   applies only this migration.
3. Check: `pnpm prisma migrate diff --from-url "$PROD_DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`
   prints nothing and exits 0; the 3 new tables have RLS enabled.
4. Merge to `main` (Vercel deploys it).
5. Smoke test: a member's page has the **التحقّق** tab with the missing required fields;
   «إرسال الملف للمراجعة» makes the file «بانتظار المراجعة». Verifying needs a second
   account: the account that last changed a section can't verify it. The public pages
   answer 200.

**Who can verify:** `members.verify` with the section's read permissions: in the shipped
roles the troop secretary (every section, health included), the registry officer, the
troop leader and the system administrator (every section but health). Since nobody
verifies a section they changed last, the troop needs **at least two such accounts**
(for example a troop secretary and a registry officer).

Rollback:

- **Code only:** Vercel → promote the previous deployment. It ignores the new tables;
  reviews and answers recorded stay for the next deploy (edits made meanwhile don't
  update the last editor).
- **Database:** the steps are in the header of the migration (in one transaction: the
  `Member` trigger and index, every member back to «مسودّة», then the 3 tables, the 2
  enums and the 4 functions, then the `_prisma_migrations` row). Roll the code back
  first. Reviews and explicit answers are lost (the audit log keeps who did what), so
  once they exist, fix forward instead.

Rehearsal, 2026-12-08, on a local restore of the 2026-12-06 backup brought to
production's current state (every migration up to increment 4b), with three members and
an audit history added first (two editors; a change touching only «هل يعمل حاليًا؟»,
one touching personal fields and it, one with no field changed, a health reading): run
before the migration, the new release read a member but failed to save a change, which
left nothing behind: hence the order above. Applying the migration left every existing
table identical (checksums of every row, on their existing columns) apart from
`_prisma_migrations`, with no drift, RLS on all 74 tables, 62 `rf_*` triggers and every
`rf_*` function with a fixed `search_path`; the last editors taken from the audit log
were exactly the expected ones (the "working" change counted for employment, the empty
change and the health reading for nothing). Through the new code on that copy, the
existing administrator sent a file for review, verified a section someone else edited,
and was refused the section they had edited last (four eyes), the personal section with
missing fields, and health. The rollback, as written in the header, worked at the first
attempt and returned the schema exactly to increment 4b's and every file to «مسودّة»,
leaving only the audit entries and the member changed by the code run; rolling back
again gave the same tables, and re-applying filled the same last editors. The copy was
deleted afterwards. Separately, the built app ran locally on sample data as six accounts:
each saw the sections its roles allow (health only for health readers, restricted fields
only for restricted readers, none for the member's own account), and the refused actions
(before submission, without `members.write` or `members.verify`, health without its
permission, the section's last editor, an outdated view, a request for changes without a
note, a restricted answer without its permission) came back with their Arabic message.

**Done on production, 2026-12-08** (before: a read-only JSON snapshot of every table in
`../rawda-backups/2026-12-08-before-verification`, as Docker was not running): steps 2–3
passed, then `main` was deployed. No drift; every existing table's contents identical to
the snapshot (`_prisma_migrations` +1); the one member still «مسودّة», with its personal
section's last editor taken from the audit log (its creation) and no review or explicit
answer yet; 74 tables, RLS on every one; 62 `rf_*` triggers; every `rf_*` function with a
fixed `search_path`. Production has no account with «أمين سرّ الفوج» yet, so the health
section, and therefore a whole file, can't be verified until one is granted. The
signed-in part of step 5 is for the system administrator to do.

### Applying increment 4d: the configurable profile

Migration `20261209120000_profile_configuration` is additive for the data: 11 new tables
(the versioned configuration and the custom fields' values), 6 enums, 1 nullable column
on `SectionReview` (`schemaVersionId`), 10 guard functions. Seeded: version 1, published,
with the nine sections and 38 core fields carrying exactly increment 4c's required fields
and explicit answers, so completion and verification don't change at deploy. Two rules of
increment 4c become stricter or equivalent: the section keys of `SectionState` /
`SectionReview` and the field keys of `MemberFieldResponse` become foreign keys to the
configuration, and `rf_member_verified_guard()` checks the enabled sections of the
published configuration (version 1: the same nine). The running release ignores the new
tables, but **the new release needs them** (it reads members, but fails to save a change
without them, and the failed change leaves nothing behind), so **apply the migration
first, then deploy right away**, as before.

1. Back up: `pnpm backup:production` (section 1), or the read-only JSON snapshot.
2. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`
   applies only this migration.
3. Check: `pnpm prisma migrate diff --from-url "$PROD_DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`
   prints nothing and exits 0; the 11 new tables have RLS enabled.
4. Merge to `main` (Vercel deploys it).
5. Smoke test, as the system administrator: **استمارة الملف** shows version 1 and its 38
   core fields; «بدء مسودّة جديدة», add a field to a section, preview it, open «مراجعة
   المسودّة ونشرها» (no problem, the impact on the members) and publish, or cancel the
   draft. On a member's page the field appears in its section. The public pages answer
   200.

Rollback:

- **Code only:** Vercel → promote the previous deployment. It ignores the new tables;
  versions and custom values stay for the next deploy.
- **Database:** the steps are in the header of the migration (in one transaction: the
  new foreign keys and the `SectionReview` column, then increment 4c's CHECKs and the
  previous function body back, then the 11 tables, the functions, the 6 enums, then the
  `_prisma_migrations` row). Roll the code back first. Possible only while no section of
  the troop's own is referred to by a review or a last editor; versions and custom values
  are lost, so once they exist, fix forward instead.

Rehearsal, 2026-12-09, on a local restore of the 2026-12-06 backup brought to
production's current state (every migration up to increment 4c), with two members, last
editors, an explicit answer and a review added first, so that the new foreign keys met
existing rows. The first apply showed one `rf_*` function without its fixed
`search_path`: `CREATE OR REPLACE` had reset it. The migration and the rollback now pin
it again, an integration test checks every `rf_*` function, and the rollback, as written,
returned that copy exactly to its state before (every table identical, schema equal to
increment 4c's). Run before the migration, the new release read a member but failed to
save a change, which left nothing behind: hence the order above. Applying the corrected
migration left every existing table identical on its existing columns apart from
`_prisma_migrations`, with no drift, RLS on all 85 tables, 74 `rf_*` triggers and every
`rf_*` function with a fixed `search_path`; the existing explicit answer and review kept
working through the configuration. Through the new code on that copy, the existing
administrator opened the builder, made a draft with a required select field and its
option, was refused renaming a core field, saw the impact (2 members newly incomplete, 1
verified section now incomplete), published, set a member's value, and the section it
belongs to went back to review. The rollback worked at the first attempt and left only
the code run's own writes (audit entries, the members and last editors it changed);
rolling back again gave the same tables, re-applying the same configuration. The copy
was deleted afterwards. Separately, the built app ran locally on sample data: the builder,
its preview and its publish page as the system administrator; refused to the registry
officer and the unit administrator; the custom fields on the scouting page, the new
section on «معلومات إضافية» and in verification; refused changes (a core field renamed, a
role without `members.write`, a value outside the options) came back with their Arabic
message.

**Done on production, 2026-12-09** (before: a read-only JSON snapshot of every table in
`../rawda-backups/2026-12-09-before-configuration`, as Docker was not running): steps 2–3
passed, then `main` was deployed. No drift; every existing table's contents identical to
the snapshot on their existing columns (`_prisma_migrations` +1); version 1 published
with 9 sections, 38 core fields, 14 required, the 9 health fields at HEALTH; no custom
field or value yet; the 4 new foreign keys on increment 4c's tables in place; 85 tables,
RLS on every one; 74 `rf_*` triggers; every `rf_*` function with a fixed `search_path`.
The signed-in part of step 5 is for the system administrator to do.

### Applying increment 5a: member documents

Migration `20261209180000_member_documents` is additive: 2 new tables (`MemberDocument`,
`DocumentUpload`), 2 enums, 2 guard functions, RLS on both tables; no existing column,
row, role or rule changes. The running release ignores the new tables. The new release
needs them only for its two new pages (a member's **الوثائق** and **إتلاف الوثائق
الطبية**, which fail without them; every other page works), so **apply the migration
first, then deploy right away**, as before.

Two Cloudflare settings come first, on `rawda-private` ([05](platform/05-storage-r2.md)
§3b): the **CORS rule** allowing `PUT` from the site's two addresses with the
`content-type` header (without it every upload fails in the browser, and nothing is
recorded), and the **lifecycle rule** deleting `incoming/` objects after 1 day. No new
environment variable: the R2 variables already set are used (never set `R2_ENDPOINT` in
Vercel).

1. Back up: `pnpm backup:production` (section 1), or the read-only JSON snapshot.
2. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`
   applies only this migration. **Both** variables: with only `DATABASE_URL` overridden,
   Prisma takes `DIRECT_URL` from `.env` (see the note below).
3. Check: `pnpm prisma migrate diff --from-url "$PROD_DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`
   prints nothing and exits 0; the 2 new tables have RLS enabled and are empty.
4. Merge to `main` (Vercel deploys it).
5. Smoke test, signed in: a member's page shows the **الوثائق** tab, which opens (to an
   account that may upload: the upload form). The first real upload is the end-to-end
   check of the CORS rule: the progress bar reaches the end, the document appears
   «بانتظار التحقّق», and «عرض» opens it from R2's address for 60 seconds. A test upload
   can't be deleted afterwards (withdrawing it deletes the file but keeps its record), so
   prefer a real document. The public pages answer 200.

Rollback:

- **Code only:** Vercel → promote the previous deployment. It ignores the new tables;
  documents and their files stay for the next deploy.
- **Database:** the steps are in the header of the migration (one transaction: the two
  tables, the two enums, the two functions, then the `_prisma_migrations` row). Roll the
  code back first. The rehearsed script refuses to run once any document or upload
  exists: from then on, fix forward.

**Applied to production by mistake on 2026-12-09, then rolled back.** While preparing the
local smoke run, `prisma migrate deploy` was run with only `DATABASE_URL` pointing at the
local database; Prisma took `DIRECT_URL` from `.env`, which points at production, and
applied this migration there before review. It created only the two empty tables, enums
and functions; no existing row was touched and nothing was ever written to them. With the
owner's approval it was rolled back the same day with the steps above (in one
transaction, after checking both tables were empty); afterwards `migrate status` listed
this migration as pending and `migrate diff` against increment 4d's schema found no
difference. Since then every local Prisma command sets both variables, as step 2 does.

Rehearsal, 2026-12-09, on a local restore of the 2026-12-06 backup brought to production's
current state (every migration up to increment 4d), with two members and their placements, last
editors, an explicit answer and a review added first. Run before the migration, the new
release opened the home page, its menu and a member, and failed only on the two new pages:
hence the order above. Applying the migration left every existing table identical apart
from `_prisma_migrations`, with no drift, RLS on all 87 tables, 76 `rf_*` triggers (the two
new guards among them), 14 CHECKs on the new tables, `RESTRICT` towards `Member`, and
every `rf_*` function with a fixed `search_path`. The rollback returned the copy to
exactly its state before (every table identical, schema equal to increment 4d's, no
function or type left), and re-applying it gave the same result. Through the new code on
that copy, with an in-memory stand-in for R2, the existing administrator uploaded an
identity document (stored restricted; the same file again refused), was refused a medical
upload and the review of their own upload, which another officer verified; opened it (a
link on the private store); withdrew a pending certificate, and was refused withdrawing
the verified identity document; a health officer uploaded a medical document, which the
registry officer didn't see; its purge was refused while the member was active; once their
membership had ended on 2023-06-01 it appeared on the retention page and was purged. The
code's own writes were audit entries, the three accounts it created, and the member it
ended; the audit entries name no title, file name or note. A rollback attempted then was
refused («documents exist: roll forward instead») and changed nothing; deleting a document
or changing a purged one was refused by the database. The copy was deleted afterwards.
Separately, the built app ran locally on sample data against a stand-in S3 server that
checks every presigned signature: uploads as each role, a file longer or of another type
than signed refused by the storage, a disguised HTML file refused by the server, the
classes and permissions, four eyes, a single review, replacement and withdrawal (the file
deleted), 60-second links with the same bytes, inline or as a download, a class the
reader can't read answered "not found", signed-out users sent to sign in, the retention
page and the purge rules; at the end every live document had its file, every withdrawn or
purged one none, and nothing was left in `incoming/`.

**Done on production, 2026-12-09** (before: a read-only JSON snapshot of every table in
`../rawda-backups/2026-12-09-before-documents`; the two Cloudflare settings were added
first, and a CORS preflight from outside showed both site addresses allowed to `PUT` with
`content-type` and another origin refused): steps 2–3 passed, then `main` was deployed. No
drift; every existing table's contents identical to the snapshot (`_prisma_migrations`
+1); both new tables empty, their two guards and 14 CHECKs in place, every foreign key
`RESTRICT`; 87 tables, RLS on every one; 76 `rf_*` triggers; every `rf_*` function with a
fixed `search_path`. The first real upload (step 5) is for an account that may upload to
do. The bucket's CORS rule also allows `GET`, which uploads don't need: removing it is
recommended.

### Applying increment 5b: file fields and required documents

Two migrations, applied together by one `migrate deploy`:
`20261209210000_field_type_file` adds the value `FILE` to the field types (alone: a new
enum value can't be used in the transaction that adds it), and
`20261209210100_file_fields` adds 3 nullable columns (`FieldDefinition.documentCategory`,
`MemberDocument.fieldId`, `DocumentUpload.fieldId`), 1 CHECK, 1 helper function, the core
field `member.identityDocument` (the form's identity PDF) **in the field list only, in no
version**, links every existing identity document and unfinished identity upload to it,
and replaces 5 guard functions by the same functions with added rules. Nothing is
deleted; no other row changes. Completion and verification don't change at deploy: the
identity PDF is in force only once a draft that includes it is published (step 6).

The running release (5a) keeps working on the new schema: it never reads a field outside
a version, and an identity document it uploads is linked by the database. **The new
release reads the new columns**, so **apply the migrations first, then deploy right
away**, as before. No Cloudflare setting or environment variable changes.

1. Back up: `pnpm backup:production` (section 1), or the read-only JSON snapshot.
2. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`
   applies only these two migrations. **Both** variables (see 5a's note).
3. Check: `pnpm prisma migrate diff --from-url "$PROD_DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`
   prints nothing and exits 0; `member.identityDocument` exists, of type `FILE`, in no
   `FieldVersion`; no identity document or identity upload is left without `fieldId`.
4. Merge to `main` (Vercel deploys it).
5. Smoke test, signed in: a member's page and its **الوثائق** tab open; **استمارة الملف**
   shows the same published version as before. The public pages answer 200.
6. **The form administrator's step** (system administrator or troop leader), when the
   troop is ready to require the identity PDF: «بدء مسودّة جديدة». The identity PDF
   appears in المعلومات الشخصية, **required, as the form marks it**; make it optional
   first if the troop prefers to collect the files gradually. File fields of the troop's
   own can be added in the same draft. «مراجعة المسودّة ونشرها» shows the impact: the
   members newly incomplete (every sent file without a current identity document that
   isn't rejected); verified sections stay verified. Then publish. If a draft started
   before the deploy is still open, the builder says so and can't publish it until
   «إضافتها إلى المسودّة» adds the identity PDF to it.

Rollback:

- **Code only:** Vercel → promote the previous deployment, **only until step 6's draft is
  published**: 5a's code ignores the new columns, but its database client can't read a
  field of type `FILE` once a published version includes one. After that, fix forward.
- **Database:** the steps are in the headers of the two migrations (in one transaction:
  the 5 functions as the earlier migrations left them, re-pinned; the two `fieldId`
  columns; the identity definition, with its guard disabled for that statement; the
  `documentCategory` column and the helper; then the type recreated without `FILE`; then
  both `_prisma_migrations` rows). Roll the code back first. The rehearsed script refuses
  once a version includes a file field, or a file field of the troop's own exists: from
  then on, fix forward. The documents stay; their links to fields are lost.

Rehearsal, 2026-12-09, on a local restore of the 2026-12-06 backup brought to
production's current state (every migration up to increment 5a), with three members, six
documents and three uploads inserted first through 5a's database rules: identity
documents replaced, verified, rejected (one of the health class) and withdrawn, a
certificate, a medical document; one upload used, two still open. Applying the two
migrations gave no drift; every existing table identical on its existing columns apart
from the new field definition (38 → 39) and `_prisma_migrations`; the four identity
documents and the two identity uploads linked to the identity PDF, the others not; RLS
on every table; every `rf_*` function with a fixed `search_path`. The rollback, generated
from the migrations' headers, returned the copy exactly to its state before: every table
identical, and the schema (columns, constraints, indexes, triggers, function sources and
settings, enums, RLS, migration rows) identical line for line. Re-applying gave the
first apply's result again (apart from the new definition's creation time). Through the
new code on that copy, with an in-memory stand-in for R2: the documents page opened on
the 5a documents, with no upload by field before the identity PDF is in force; a new
identity upload was linked to it; an identity document inserted as 5a's code would (no
field) was linked by the database, a certificate not. The existing administrator started
a draft (the identity PDF in it, required, restricted), saw no problem and the impact
(1 of 3 members newly incomplete in the personal section: their current identity scan
was rejected), and published; the verified identity scan then showed «موثّقة», the rejected
one counted as missing, and upload by field offered the identity PDF. A rollback
attempted then was refused («file fields in use: roll forward instead») and changed
nothing. The copy was deleted afterwards. Separately, the built app ran locally on sample
data against the stand-in S3 server: the builder (a file field refused without a
category, a medical one outside the health section, and to the registry officer; created
required in the scouting section; published), uploads for a field (another category, a
non-file field and the unit administrator's restricted identity upload refused), the
field's link opening the upload form with it chosen, the state in the scouting and
profile pages, the unit leader not seeing the identity PDF, verification refused while a
document awaited review and allowed once reviewed, a newer scan reopening the section, a
draft made before 5b refused until the identity PDF was added; the audit log named
fields and sections, never a file name.

**Done on production, 2026-12-09** (before: a read-only JSON snapshot of every table in
`../rawda-backups/2026-12-09-before-file-fields`): steps 2–3 passed, then `main` was
deployed. No drift; every existing table's contents identical to the snapshot on their
existing columns, apart from `FieldDefinition` (+1: `member.identityDocument`, of type
`FILE`, identity category, restricted, in no version) and `_prisma_migrations` (+2); no
document or upload existed yet, so none needed linking; the new CHECK and the two
`RESTRICT` foreign keys in place; the 5 guard functions carry 5b's rules; 87 tables, RLS
on every one; 76 `rf_*` triggers; every `rf_*` function with a fixed `search_path`; the
configuration still version 1, published, no draft open. Step 5's smoke test and step 6
(the draft that brings the identity PDF into force) are for the system administrator to
do.

### Applying increment 5c: documents of the scouting records and of appointments

One migration, `20261210120000_record_documents`: 1 enum (`DocumentRecordKind`), 2
nullable columns on `MemberDocument` and 2 on `DocumentUpload` (`recordKind`,
`recordId`), 1 index, 2 CHECKs, 2 helper functions (`rf_record_section`,
`rf_document_record_open`), and 3 guard functions (`rf_member_document_guard`,
`rf_document_upload_guard`, `rf_section_review_guard`) replaced by the same functions
with added rules. **No row changes**, nothing is deleted; existing documents link no
record. Nothing for the form administrator to do afterwards: a record's documents are
required for nothing (06 D89).

The running release (5b) keeps working on the new schema: it never reads the new
columns and never sends a record. **The new release reads them**, so **apply the
migration first, then deploy right away**, as before. If the old release replaces a
record's document in between (only possible once the new one has uploaded one), the
database refuses it and the uploader tries again. No Cloudflare setting or environment
variable changes.

1. Back up: `pnpm backup:production` (section 1), or the read-only JSON snapshot.
2. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`
   applies only this migration. **Both** variables (see 5a's note).
3. Check: `pnpm prisma migrate diff --from-url "$PROD_DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`
   prints nothing and exits 0; no document and no upload links a record; the three
   guard functions call `rf_document_record_open`; RLS still on every table; every
   `rf_*` function with a fixed `search_path`; every existing table's contents identical
   to the backup on their existing columns.
4. Merge to `main` (Vercel deploys it).
5. Smoke test, signed in: a member's page, **الملف الكشفي** and **الوثائق** open; on a
   member with a record or an appointment, its «إرفاق وثيقة» link opens الوثائق on it,
   with the upload form open. The public pages answer 200.

Rollback:

- **Code only:** Vercel → promote the previous deployment. 5b's code ignores the new
  columns: a record's documents show as ordinary documents of their category, and the
  database keeps 5c's rules (replacing one keeps its record; a section still waits for
  its records' pending documents, which 5b's code shows as its usual refusal).
- **Database:** the steps are in the migration's header (in one transaction: the 3
  guard functions as `20261209210100` left them, re-pinned; the 4 columns, with their
  CHECKs and index; the 2 helpers and the type; the `_prisma_migrations` row). Roll the
  code back first. The rehearsed script refuses once a document or an upload links a
  record («record documents exist: roll forward instead»): from then on, fix forward.

Rehearsal, 2026-12-10, on a local restore of the 2026-12-06 backup brought to
production's current state (every migration up to increment 5b), with, inserted first
through 5b's database rules, 5b's rehearsal data (three members, six documents, three
uploads), one record of each of the eight scouting kinds and a removed rank, and an
appointment. Applying the migration gave no drift; every existing table identical on its
existing columns, apart from `_prisma_migrations`; the schema changed by exactly the
columns, CHECKs, index, functions and type above. The rollback, generated from the
migration's header, returned the copy exactly to its state before: every table
identical, and the schema (columns, constraints, indexes, triggers, function sources and
settings, enums, RLS, migration rows) identical line for line. Re-applying gave the
first apply's result again: 87 tables, RLS on every one, 76 `rf_*` triggers, every
`rf_*` function with a fixed `search_path`. Through the new code on that copy, with an
in-memory stand-in for R2, and a registry officer and a troop secretary created by the
existing administrator: the documents page showed the existing documents with no record
and offered the eight open records and the appointment (not the removed rank); a rank
certificate and an appointment letter were uploaded and linked; the removed rank, an
identity bundle for a record and another member's record were refused; a certificate
inserted as 5b's code would linked nothing, and replacing the rank's certificate that
way was refused by the database; الملف الكشفي and the member page showed both states;
the secretary's verification of the scouting section was refused while the rank's
certificate awaited review and accepted once it was verified (the appointment letter,
still pending, blocked nothing); the audit log named records and sections, never a file
name. A rollback attempted then was refused and changed nothing. The copy was deleted
afterwards. Separately, the built app ran locally on sample data against the stand-in S3
server: each record's state and link on الملف الكشفي and the member page (none for a
reader of general data only, the link without upload for the unit administrator, who
writes no record), the documents page opened from a rank with the form open on it,
uploads for a rank, a wood badge and an appointment, refusals (the unit administrator,
an identity bundle, another member's record, a replacement naming another record, a
removed record), the verification gate on both sections, a removed record's document
still shown and withdrawn, and the audit log naming records and sections, never a file
name.

**Done on production, 2026-12-10** (before: a read-only JSON snapshot of every table in
`../rawda-backups/2026-12-10-before-record-documents`; production then held 1 member, no
scouting record, 1 appointment, 1 document and 1 upload): steps 2–3 passed, then `main`
was deployed. No drift; every existing table's contents identical to the snapshot on
their existing columns, apart from `_prisma_migrations` (+1); no document or upload
links a record; the 4 columns (nullable), the 2 CHECKs, the index and the type in place;
the 3 guard functions carry 5c's rules and keep 5b's; 87 tables, RLS on every one; 76
`rf_*` triggers; every `rf_*` function with a fixed `search_path`. Step 5's smoke test is
for the system administrator to do.

### Applying increment 4e: ranks by stage, lists of courses and studies

One migration, `20261210180000_stage_ranks_and_course_lists`, which adds:

- 2 tables (`ScoutingCourseType`, `LeadershipStudyType`, with RLS);
- `Rank.stageId` (nullable);
- `typeId` and `year` on `ScoutingCourse` and on `LeadershipStudy` (filled for existing
  rows, then required);
- 2 indexes, 2 CHECKs, and 4 functions (`rf_list_name_key`, `rf_session_copy`,
  `rf_list_rename`, `rf_rank_record_stage`);
- triggers that reuse `rf_shared_row_guard` and `rf_fixed_columns_guard`;
- 18 ranks.

It also deactivates the six combined ranks of 4b. Nothing is dropped or deleted.

Existing courses and studies get a list entry and a year. A session spelled with other
spaces or case takes its entry's spelling. A session with no date at all makes the
migration **refuse** (06 D95), and nothing is applied. Production had none at the last
read; the precheck below says so again. Nothing for the form administrator to do
afterwards.

The running release (5c) keeps working on the new schema: it still reads the sessions'
names and tracks. Until the new release is deployed, the database refuses two things:

- creating a new course or study session, because 5c sends no list entry and no year;
- a rank record whose stage differs from its rank's.

Adding a member to an existing session keeps working. Apply the migration first, then
deploy right away, as before. No Cloudflare setting or environment variable changes.

1. Back up: `pnpm backup:production` (section 1), or the read-only JSON snapshot, into
   `../rawda-backups/2026-12-10-before-course-lists`.
2. Read-only precheck, counts only. Expect:
   - the last migration is `20261210120000_record_documents`, and no migration is
     unfinished;
   - every course and study has a start or end date, with a year between 1900 and 2100;
   - the six combined ranks are present (active);
   - none of the 18 new ids or keys is taken;
   - the three stages `stg_cubs`, `stg_scouts`, `stg_rovers` are present;
   - none of 4e's tables or functions exists yet.

   If a session has no date, give it one through the app before going on.
3. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`
   applies only this migration. Set **both** variables (see 5a's note).
4. Check:
   - `pnpm prisma migrate diff --from-url "$PROD_DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`
     prints nothing and exits 0;
   - every existing table's contents match the backup on their existing columns, except:
     `Rank` (6 → 24 rows; the six combined ranks now inactive), `_prisma_migrations`
     (+1), and any session whose spelling was cleaned;
   - 18 active ranks with a stage, 6 per stage, and 6 inactive ranks without one;
   - one list entry per distinct session name;
   - 89 tables, RLS on every one;
   - 85 `rf_*` triggers;
   - every `rf_*` function with a fixed `search_path`.
5. Merge to `main` (Vercel deploys it).
6. Smoke test, signed in:
   - **الدورات والدراسات** opens from the menu;
   - on a member's **الملف الكشفي**, the rank form offers the ranks grouped by stage, and
     the course and study forms offer their list and a year;
   - the public pages answer 200.

If step 3 refuses (a session with no date, or anything else), nothing was applied, since
the migration runs in one transaction. Mark it rolled back with
`DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate resolve --rolled-back 20261210180000_stage_ranks_and_course_lists`,
fix the cause, then run step 3 again. The 5c release keeps running meanwhile.

Rollback:

- **Code only:** Vercel → promote the previous deployment. 5c's code reads the sessions'
  names and tracks, which the database keeps in step with the lists. While 5c runs, it
  offers the 18 ranks in one flat list, and its new course or study sessions are refused,
  as during the deploy.
- **Database:** the steps are in the migration's header. They run in one transaction:
  - drop the 9 triggers, the 4 new session columns and the 2 tables;
  - reactivate the six combined ranks and delete the 18;
  - drop `Rank.stageId` and the 4 functions;
  - delete the `_prisma_migrations` row.

  Roll the code back first. The rehearsed script refuses, with «roll forward instead»,
  once something would be lost: a rank record using one of the 18 ranks, a session whose
  year its dates don't give, or a list entry with no session, with notes, or withdrawn.
  It keeps the sessions' cleaned spelling.

**Rehearsal, 2026-12-10.** The copy was a local restore of the 2026-12-06 backup, brought
to production's current state (every migration up to increment 5c). Data was inserted
first, through 5c's database rules:

- three courses: «دورة مساعد قائد» twice, in 2019 and 2022, the second spelled with
  extra spaces; and a first-aid course with an end date only;
- two studies of the same name, one per track;
- four course and two study participations;
- three rank records, one of them removed;
- a course certificate.

Applying the migration made one entry per course name and one per study name and track.
The sessions took their years (2019, 2022, 2018 from the end date; 2020, 2021). The
spaced name took its entry's spelling, and the rank records kept their ranks and stages.
Every other existing table was identical on its existing columns, apart from `Rank`
(6 → 24) and `_prisma_migrations`. The rollback, generated from the migration's header,
returned the schema to its state before line for line (columns, constraints, indexes,
triggers, function sources and settings, enums, RLS, migration rows). It returned the
data too, except the cleaned spelling, which it keeps. Re-applying gave the first apply's
result again. The new code on that copy:

- listed both courses with their sessions' years and participants;
- added a 2025 session of «دورة مساعد قائد» for a third member;
- refused a session with no year, and a combined rank for a new record;
- recorded the rovers' مساعد قائد with the rovers' stage;
- showed the member's courses and studies with their years, and the certificate's
  record as «دورة مساعد قائد (2019)»;
- renamed a study: its session took the new name, and the participant's leadership
  section was marked edited by whoever renamed it.

A rollback attempted then was refused and changed nothing. The copy was deleted
afterwards.

Separately, the built app ran locally on sample data, signed in as the registry officer,
the troop secretary, a unit leader, a viewer and a member without roles:

- the lists and each entry's page, with a unit leader seeing only their unit's
  participants;
- adding entries, refused for the unit leader, and renaming one, which renamed its
  sessions and reopened its participants' sections;
- the member without roles sent to the no-access page;
- duplicate names refused, ignoring spaces and case;
- the year rules, the rank stage rules, a withdrawn entry, and the studies by track;
- the audit log naming fields, never values.

**Done on production, 2026-12-10.** Before applying, a read-only JSON snapshot of every
table was taken in `../rawda-backups/2026-12-10-before-course-lists`. Production then
held:

- no course and no study;
- one rank record, of the combined rank «كا / عريف أول / رائد أكبر», with no stage and no
  document;
- the six combined ranks, all active.

The precheck passed and steps 3–4 passed, then `main` was deployed. Results:

- no drift;
- every existing table's contents identical to the snapshot on their existing columns,
  apart from `Rank` (6 → 24; the six earlier rows changed only in `isActive`, now false)
  and `_prisma_migrations` (+1);
- the rank record unchanged, its rank now inactive (06 D94);
- 18 active ranks with a stage (6 per stage), and the lists empty;
- the 5 columns (`Rank.stageId` nullable; `typeId` and `year` required), the CHECKs, the
  indexes and the triggers in place;
- 89 tables, RLS on every one;
- 85 `rf_*` triggers;
- every `rf_*` function with a fixed `search_path`.

Step 6's smoke test is for the system administrator to do.

### Applying increment 7a: activities and the attendance sheet

One migration, `20261210220000_activities_attendance`, which adds:

- 5 tables (`ScoutingActivityType`, `ScoutingActivity`, `ScoutingActivityUnit`,
  `AttendanceRecord`, `ActivityGuest`, with RLS) and 2 enums;
- 8 CHECKs, 2 unique indexes (one partial, one on the type's name), and 4 functions
  (`rf_activity_guard`, `rf_activity_unit_guard`, `rf_attendance_row`,
  `rf_activity_row_guard`);
- 10 triggers, some reusing `rf_profile_row_guard`, `rf_fixed_columns_guard`,
  `rf_shared_row_guard` and `rf_reference_key_guard`;
- the 10 types of activity;
- two shipped roles, أمين سرّ الوحدة (`unit_secretary`, UNIT) and أمين سرّ المجموعة
  (`group_secretary`, GROUP), each with `activities.manage` and `attendance.record`.

It also moves three permissions, with 8 audit entries (06 D100): the troop secretary
gains `activities.manage`; the troop leader loses `activities.manage` and
`attendance.record`; the group leader loses `attendance.record`. The three roles'
descriptions are updated where they still read as shipped. Nothing is dropped or deleted.

The running release (4e) keeps working on the new schema: it uses none of the new tables,
and none of its screens uses the three permissions moved. Apply the migration first, then
deploy right away, as before. No Cloudflare setting or environment variable changes.

Only the system administrator can grant the two new roles, because of the no-escalation
rule (04 §5).

1. Back up: `pnpm backup:production` (section 1), or the read-only JSON snapshot, into
   `../rawda-backups/2026-12-11-before-activities`.
2. Read-only precheck, counts only. Expect:
   - the last migration is `20261210180000_stage_ranks_and_course_lists`, and no
     migration is unfinished;
   - none of 7a's tables, functions, enums or roles exists yet;
   - the troop leader holds `activities.manage` and `attendance.record`, the group leader
     `attendance.record`, the troop secretary neither (what the migration moves);
   - the functions it relies on are present (`gen_random_uuid`, `rf_list_name_key` and
     the four guards).
3. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`
   applies only this migration. Set **both** variables (see 5a's note).
4. Check:
   - `pnpm prisma migrate diff --from-url "$PROD_DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`
     prints nothing and exits 0;
   - every existing table's contents match the backup on their existing columns, except:
     `Role` (+2; the three descriptions), `RolePermission` (+5, −3), `AuditLog` (+8) and
     `_prisma_migrations` (+1);
   - 10 types; the two new roles with their scopes; the activity permissions as above;
   - 8 CHECKs and 2 unique indexes of 7a, 10 triggers on its tables;
   - 94 tables, RLS on every one;
   - 95 `rf_*` triggers;
   - every `rf_*` function with a fixed `search_path`.
5. Merge to `main` (Vercel deploys it).
6. Smoke test, signed in as the system administrator:
   - **الأنشطة والحضور** opens from the menu;
   - give an account the unit secretary role for one unit (**الحسابات**);
   - signed in as that account, create the unit's weekly meeting for a day that has come,
     and mark attendance on its page;
   - the member's «الحضور» tab shows the day;
   - the public pages answer 200.

If step 3 refuses, nothing was applied, since the migration runs in one transaction. Mark
it rolled back with
`DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate resolve --rolled-back 20261210220000_activities_attendance`,
fix the cause, then run step 3 again. The 4e release keeps running meanwhile.

Rollback:

- **Code only:** Vercel → promote the previous deployment. 4e's code ignores the new
  tables; the three permissions stay moved, and nothing in 4e uses them.
- **Database:** the steps are in the migration's header. They run in one transaction:
  - drop the 5 tables, the 4 functions and the 2 enums;
  - give back the permissions the migration's audit entries say it removed, and take away
    those they say it added;
  - delete the two new roles, with `rf_role_guard` disabled for that one statement;
  - put back the three descriptions;
  - delete the `_prisma_migrations` row.

  The audit entries stay: the log is append-only. Roll the code back first. The
  rehearsed script refuses, with «roll forward instead», once something would be lost: an
  activity (even a cancelled one), a grant of a new role (even a revoked one), or a type
  added or changed.

**Rehearsal, 2026-12-10.** The copy was a local restore of the 2026-12-06 backup, brought
to production's current state (every migration up to 4e). Through 4e's services, it then
got a unit with a group, three members, and grants of the three roles the migration
changes (troop leader, troop secretary, group leader).

Applying the migration added the 10 types and the two roles, and moved the three
permissions with 8 audit entries. Every other existing table was identical, apart from
`Role` (10 → 12), `RolePermission` (105 → 107) and `AuditLog` (+8). It gave 94 tables,
all with RLS, and the 4 functions pinned.

The rollback returned the schema to its state before, line for line (columns,
constraints, indexes, triggers, function sources and settings, enums, RLS, migration
rows). It returned the data too, except the 8 audit entries, which stay, and it left
`rf_role_guard` enabled. Re-applying gave the first apply's schema again.

The new code on that copy:
- the troop leader could no longer grant the unit secretary role, and the system
  administrator could;
- the troop leader could no longer create an activity, nor the group leader mark
  attendance; both still read;
- the troop secretary created a troop activity;
- the unit secretary created the weekly meeting and marked its three members, each row
  stored with the unit;
- the group secretary corrected a member of their group;
- the group leader read only their group's lines.

A rollback attempted after a new role was granted was refused, as was one once
activities existed. Each changed nothing. The copy was deleted afterwards.

Separately, the built app ran locally on sample data, signed in as two unit secretaries,
a group secretary, the troop secretary, a unit leader, a viewer and a member without
roles:

- the menu, the list and «نشاط جديد», offering each user only their places;
- the weekly meeting taking the unit's meeting place and the type's name;
- the sheet, «الكلّ حاضر» and corrections, each secretary marking only their members;
- the unit leader reading the notes and the viewer not;
- another unit's secretary, and the member without roles, sent to the no-access page;
- the troop outing's members listed apart, guests, and a removed row shown with its
  reason;
- a camp's days, with tomorrow refused;
- cancelling refused once attendance existed, and final otherwise;
- the member's «الحضور» tab;
- the types, with duplicates refused and a withdrawn type no longer offered;
- the audit log naming no guest and no note.

**Done on production, 2026-12-11.** Before applying, a read-only JSON snapshot of every
table was taken in `../rawda-backups/2026-12-11-before-activities` (89 tables). The
precheck passed:
- the last migration was 4e's, none unfinished, and nothing of 7a present;
- the troop leader held `activities.manage` and `attendance.record`, the group leader
  `attendance.record`, the troop secretary neither;
- the three descriptions were as shipped;
- one active troop leader grant.

Steps 3–4 passed, then `main` was deployed. Results:
- no drift;
- every existing table's contents identical to the snapshot on their existing columns,
  apart from `AuditLog` (+8), `Role` (10 → 12; the three descriptions), `RolePermission`
  (105 → 107: +5, −3) and `_prisma_migrations` (+1);
- 10 types, no activity yet;
- the two new roles; `activities.manage` held by the three secretaries and
  `attendance.record` by the unit and group secretaries only;
- 8 CHECKs, 2 unique indexes and 10 triggers of 7a;
- 94 tables, RLS on every one;
- 95 `rf_*` triggers;
- every `rf_*` function with a fixed `search_path`.

Step 6's smoke test is for the system administrator to do: only they can grant the new
roles.

### Applying the secretaries' reading of their members' files (after 7a)

One migration, `20261211120000_secretaries_read_members` (06 D104): the user's answer of
2026-12-11. It is configuration only (no table, column, constraint, function or
trigger):

- the unit and group secretaries gain `members.read`, `members.personal.read` and
  `members.health.read`, for their unit or group: 6 rows of `RolePermission`, each with an
  audit entry (`role.permissions`, id starting `audit_7a2_`);
- the two roles' descriptions, where they still read as 7a wrote them.

Since the roles now hold a protected permission, only a holder of `roles.grant.health`
(the system administrator) may grant, revoke or edit them (04 §5). The running release
already reads these permissions as it reads the unit leader's, so no code depends on the
order: apply the migration, then merge (the merge carries the tests and the docs).

1. Back up: the read-only JSON snapshot into
   `../rawda-backups/2026-12-11-before-secretaries-read`.
2. Read-only precheck, counts only. Expect:
   - the last migration is `20261210220000_activities_attendance`, none unfinished;
   - the two secretary roles hold exactly `activities.manage` and `attendance.record`,
     with 7a's descriptions;
   - no `audit_7a2_` entry yet.
3. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`.
4. Check:
   - `pnpm prisma migrate diff --from-url "$PROD_DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`
     prints nothing and exits 0;
   - every table's contents match the snapshot, except `RolePermission` (+6), `Role`
     (the two descriptions), `AuditLog` (+6) and `_prisma_migrations` (+1);
   - `members.health.read` held by the health officer, the troop secretary, the unit
     leader and the two secretaries.
5. Merge to `main` (Vercel deploys it).
6. Smoke test, signed in as the system administrator: give an account the unit
   secretary role; signed in as that account, the members' list shows the unit's members
   only, and a member's page, profile and health page open; another unit's member goes to
   the no-access page.

Rollback (rehearsed; nothing is lost, it only takes reading away), in one transaction:
delete the permissions this migration's audit entries say it added
(`DELETE FROM "RolePermission" rp USING "AuditLog" a WHERE a.id LIKE 'audit\_7a2\_%' AND a.action = 'role.permissions' AND rp."roleId" = a."targetId" AND rp.permission = a.meta::json ->> 'added'`),
put back the two descriptions where they still read as it wrote them, and delete its
`_prisma_migrations` row. The audit entries stay. No code rollback is needed.

**Rehearsal, 2026-12-11.** On a local restore of the 2026-12-06 backup, brought to
production's state (every migration up to 7a), 7a's services added a unit's group, four
members (one in another unit), an emergency contact, a health profile, grants of both
secretary roles and a weekly meeting with three rows.

- Before the migration, the secretaries were refused every member page, profile, health
  page and attendance tab; their sheet worked; the troop leader's grant of the unit
  secretary role was refused (`PRIVILEGE_ESCALATION`).
- Applying it changed only `RolePermission` (107 → 113), the two descriptions and
  `AuditLog` (+6); the schema was identical apart from the migration row.
- The rollback gave back the schema and every table, apart from the 6 audit entries,
  which stay. Re-applying gave the first apply's state again (`AuditLog` +6).
- After it, the unit secretary opened their members' page, profile with the emergency
  contact, health page and attendance tab, in a group or not; the group secretary their
  group's members only. Neither opened another unit's member, nor wrote anything (basic
  data, emergency contact, health). The troop leader's grant of the role was refused
  (`HEALTH_GRANT_REQUIRED`); the system administrator's went through.
- Rolled back with those grants and reads present, every check returned to the "before"
  answers; the grants and the attendance stayed. The copy was deleted afterwards.

Separately, the built app ran locally on sample data, signed in as both unit secretaries
and a group secretary:
- the members' list showed each their own members only;
- the member's page, profile, health page, attendance tab and documents opened;
- another unit's or group's member went to the no-access page;
- each health page opened was logged;
- the activities and the public pages answered as before.

**Done on production, 2026-12-11.** Before applying, a read-only JSON snapshot of every
table was taken in `../rawda-backups/2026-12-11-before-secretaries-read` (94 tables). The
precheck passed:
- the last migration was 7a's, none unfinished, and this one not recorded;
- the two secretary roles held exactly `activities.manage` and `attendance.record`, with
  7a's descriptions;
- no `audit_7a2_` entry, and no secretary grant yet.

Steps 3–4 passed, then `main` was deployed. Results:
- no drift;
- every table's contents identical to the snapshot, apart from `AuditLog` (390 → 396),
  `Role` (the two descriptions), `RolePermission` (107 → 113) and `_prisma_migrations`
  (+1);
- the 6 audit entries, one per permission added;
- `members.health.read` held by the health officer, the troop secretary, the unit leader
  and the two secretaries;
- 94 tables, RLS on every one; 95 `rf_*` triggers.

Step 6's smoke test is for the system administrator to do: only they can grant the
roles.

### Deploying increment 7b: the attendance summaries

No migration: the screens read the tables of 7a, through its indexes. Deploying is
merging to `main`; nothing to apply to the database, no setting or variable to change.

What it adds (06 D105): «ملخّص الحضور» (`/admin/scouting-activities/summary`), the period
and the two rates on a member's «الحضور» tab, «حضوري» in «حسابي», and the home page's
«الأنشطة والحضور» and «غياب متكرّر» cards.

1. Merge to `main` (Vercel deploys it).
2. Check that signed-out visitors to `/admin/scouting-activities/summary` are sent to
   the sign-in page, and that the public pages answer 200.
3. Smoke test, once attendance has been taken: signed in as a secretary or leader,
   **ملخّص الحضور** opens from «الأنشطة والحضور» and lists only their units; a unit's
   table shows its members with their rates; a member's account shows «حضوري».

Rollback: Vercel → promote the previous deployment. Nothing was written, so nothing to
undo.

Checked before merging, 2026-12-11:
- 158 unit tests (3 new: the rates, the period, repeated absence) and 146 integration
  tests (4 new: a member's rates over a period with a removed row; each reader's units
  and rows; a unit's table with a member who moved and one never recorded; repeated
  absence skipping an outing, a meeting without attendance and a cancelled one; the
  home page's count; «حضوري» without notes); typecheck, lint, the production build.
- The built app ran locally on sample data with three new weekly meetings, signed in as
  both unit secretaries, a group secretary and a member without roles:
  - the summary showed each secretary their own unit only, with the expected rates
    (56% and 53% for the sample unit);
  - a unit's table, with only the group's members for the group secretary;
  - the repeated absence listing the one member absent at all three meetings;
  - another unit's table, and the summary for the member, sent to the no-access page;
  - the member's tab with its rates and period, the note shown to the secretary;
  - «حضوري» without the note;
  - the home page's «غياب متكرّر» card for unit A's readers only;
  - the public pages answering 200.

**Done on production, 2026-12-11.** Merged as `2c24c98`; the new build was live about
three minutes after the push. Signed-out visitors to the summary, «حسابي» and the home
page were sent to the sign-in page, and the public pages answered 200. Step 3 is for
the troop, once attendance has been taken.

### Applying increment 8a: the badge catalogue

One migration, `20261214120000_badge_catalogue` (06 D106, D107), which adds:

- 4 tables (`BadgeGuide`, `BadgeGroup`, `Badge`, `BadgeRequirement`, with RLS), 1 enum
  (`BadgeOrigin`) and one nullable column, `UnitProfile.badgeGuideId`;
- 10 CHECKs, 2 expression unique indexes (a badge's name and a group's label in a guide),
  1 function (`rf_badge_rule_guard`, checked at commit) and 12 triggers: two on that
  function, ten on `rf_reference_key_guard`, `rf_shared_row_guard` and
  `rf_fixed_columns_guard`;
- the catalogue of the Region's four guides: 4 guides (the cubs', scouts' and rovers'
  each the default of its stage, the advanced guide of none), 30 groups, 10 medals,
  271 badges, 1,778 requirements, 16 of them naming the badge they ask for.

No existing row changes, and no permission or role. The running release (7b) keeps
working on the new schema: it reads none of the new tables, and its queries name their
columns, so the new nullable column is unknown to them. Apply the migration first, then
merge. No Cloudflare setting or environment variable changes. The pictures are files of
the release (`public/images/badges/`), served once it is deployed.

1. Back up: the read-only JSON snapshot into
   `../rawda-backups/2026-12-14-before-badges`.
2. Read-only precheck, counts only. Expect:
   - the last migration is `20261211120000_secretaries_read_members`, none unfinished,
     and this one not recorded;
   - no table named `BadgeGuide`, `BadgeGroup`, `Badge` or `BadgeRequirement`, and no
     column `badgeGuideId` on `UnitProfile`;
   - the three stages `cubs`, `scouts` and `rovers` exist.
3. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`.
4. Check:
   - `pnpm prisma migrate diff --from-url "$PROD_DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`
     prints nothing and exits 0;
   - every existing table's contents match the snapshot, apart from `_prisma_migrations`
     (+1);
   - the catalogue: 4 guides, 30 groups, 10 medals, 271 badges, 1,778 requirements, 16
     naming a badge; the guides' stages `cubs=cubs scouts=scouts advanced=- rovers=rovers`;
   - 98 tables, RLS on every one; 107 `rf_*` triggers; every `rf_*` function with a fixed
     `search_path`.
5. Merge to `main` (Vercel deploys it).
6. Smoke test: signed out, `/admin/badges` goes to the sign-in page and a picture
   (`/images/badges/scouts/cyclist.webp`) answers 200; signed in, «دليل الشارات» shows the
   four guides, a guide its groups and pictures, a badge its requirements; on a unit's
   page, its guide (its stage's).

Rollback (rehearsed), in one transaction, only while nothing would be lost: refused once
a catalogue row was added or changed in the application (any `createdById` or
`updatedById` set) or a unit has a guide of its own (`UnitProfile.badgeGuideId` set);
afterwards, roll forward. Otherwise: `ALTER TABLE "UnitProfile" DROP COLUMN
"badgeGuideId"`; `DROP TABLE "BadgeRequirement", "Badge", "BadgeGroup", "BadgeGuide"`;
`DROP FUNCTION rf_badge_rule_guard()`; `DROP TYPE "BadgeOrigin"`; delete the migration's
`_prisma_migrations` row. Then promote the previous deployment on Vercel.

**Rehearsal, 2026-12-14.** On a local restore of the 2026-12-06 backup, brought to
production's state (every migration up to the secretaries' reading), with a gender set
on two units:
- applying the migration gave no drift; every existing table identical to before (the
  two unit profiles kept their gender, no guide); the schema changed only by additions
  (125 lines of the fingerprint, none removed); the catalogue's counts and stages as
  above; 98 tables with RLS, 107 `rf_*` triggers, no `rf_*` function without its
  `search_path`;
- the rollback gave back the schema and every table, identical; re-applying gave the
  first apply's schema and data again;
- through the new code, the troop's six units showed their stage's guide (the two cubs'
  units the cubs' guide, the four scouts' units the scouts' guide), and the guides'
  screen listed them under it; one scouts' unit was set to the advanced guide; a troop
  badge and a requirement were added, a rule of 2 of 1 refused; three audit entries;
- a rollback attempted then was refused and changed nothing. The copy was deleted
  afterwards.

Checked before merging, 2026-12-14:
- 161 unit tests (3 new: the migration holds the generator's output from the catalogue,
  every picture is served and nothing else, the catalogue's counts and numbering) and
  153 integration tests (7 new: the seed; every account reads, only keepers see withdrawn
  entries and units; who keeps; troop badges with their requirements and rule; a
  withdrawn badge; each unit's guide; the database rules); typecheck, lint, the
  production build.
- The built app ran locally on sample data, signed in as the administrator, the troop
  secretary, a unit leader, a unit secretary and a member without roles: the home card
  and menu for every account; the four guides, a guide's groups, medals and pictures, a
  badge's rule, compulsory requirements and the badge it asks for; unknown guides and
  badges not found; a unit's guide shown to its leader, set and reset by the troop
  secretary, refused to the leader; a troop badge added with two requirements, a rule
  of 3 of 2 refused and 1 of 2 accepted, the same name refused, a reader's addition
  refused, the badge hidden from readers and kept for the secretary; the audit entries;
  the public pages answering 200.

**Done on production, 2026-12-14.** Before applying, a read-only JSON snapshot of every
table was taken in `../rawda-backups/2026-12-14-before-badges` (94 tables). The
precheck passed:
- the last migration was `20261211120000_secretaries_read_members`, none unfinished,
  and this one not recorded;
- no badge table, column, enum or function yet; the stages `cubs`, `scouts` and
  `rovers` and the four guard functions the migration uses present;
- 6 units, no unit profile; 94 tables, RLS on every one; 95 `rf_*` triggers.

Steps 3–4 passed, then `main` was deployed. Results:
- no drift;
- every existing table's contents identical to the snapshot, apart from
  `_prisma_migrations` (+1);
- the catalogue: 4 guides, 30 groups, 10 medals, 271 badges, 1,778 requirements, 16
  naming a badge, 43 compulsory, no troop or withdrawn badge; the guides' stages
  `cubs=cubs scouts=scouts advanced=- rovers=rovers`;
- the units by guide, from their stage: 2 on the cubs' guide, 4 on the scouts'; none
  with a guide of its own;
- 98 tables, RLS on every one; 107 `rf_*` triggers; no `rf_*` function without its
  `search_path`.

Step 6 signed in is for the system administrator: «دليل الشارات», and on the advanced
scouts' unit page, setting its guide to the advanced guide (D106).

### Applying increment 8b: members' badges

One migration, `20261214180000_member_badges` (06 D108), which adds:

- 3 tables (`MemberBadge`, `MemberBadgeRequirement`, `MemberMedal`, with RLS), 10 CHECKs
  and 3 partial unique indexes (one open choice per member and badge, one row per
  requirement passed, one presentation per medal);
- 5 functions and 11 triggers: the badge's unit and guide, a requirement passed only
  while the badge is in progress, the badge's rule (checked at commit), a medal's
  presentation, and a catalogue requirement frozen once passed (on `BadgeRequirement`);
  the others on the existing `rf_profile_row_guard`, `rf_activity_row_guard` and
  `rf_fixed_columns_guard`;
- the permission `badges.manage`, given to the troop secretary and written to the audit
  log (one `audit_8b_` entry), and the troop secretary's description, where it still
  reads as 7a wrote it, gaining «، وشارات الأعضاء».

No other row changes. The running release (8a) keeps working on the new schema: it reads
none of the new tables, and it ignores a permission it doesn't know (it filters them
against its catalogue). Apply the migration first, then merge. Between the two, don't
edit the troop secretary's role on the roles page: the old page would save it without
the new permission. No Cloudflare setting or environment variable changes.

1. Back up: the read-only JSON snapshot into
   `../rawda-backups/2026-12-14-before-member-badges`.
2. Read-only precheck, counts only. Expect:
   - the last migration is `20261214120000_badge_catalogue`, none unfinished, and this
     one not recorded;
   - no table `MemberBadge`, `MemberBadgeRequirement` or `MemberMedal`, and none of the
     five functions; `rf_profile_row_guard`, `rf_activity_row_guard` and
     `rf_fixed_columns_guard` present;
   - the roles `role_troop_secretary`, `role_unit_leader` and `role_unit_secretary`
     present, the troop secretary's description as 7a wrote it, no role holding
     `badges.manage`, no `audit_8b_` entry;
   - the catalogue as 8a left it (4 guides, 30 groups, 271 badges, 1,778 requirements);
     98 tables with RLS, 107 `rf_*` triggers.
3. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`.
4. Check:
   - `pnpm prisma migrate diff --from-url "$PROD_DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`
     prints nothing and exits 0;
   - every existing table's contents match the snapshot, apart from `_prisma_migrations`
     (+1), `RolePermission` (+1), `AuditLog` (+1) and `Role` (one row changed: the
     troop secretary's description);
   - no member badge, requirement passed or medal yet; `badges.manage` held by
     `troop_secretary` alone, with its description updated and one `audit_8b_` entry;
     the rule's trigger deferred to commit;
   - 101 tables, RLS on every one; 118 `rf_*` triggers; every `rf_*` function with a
     fixed `search_path`.
5. Merge to `main` (Vercel deploys it).
6. Smoke test: signed out, `/admin/badges/follow-up` goes to the sign-in page; signed in
   as the system administrator, «من يمنح الشارات» on `/admin/badges` shows the troop
   secretary giving badges and the unit leader and unit secretary not allowed; a
   member's «الشارات» tab opens with the forms. Signed in as the troop secretary, the
   same tab and «متابعة الشارات» open.

Rollback (rehearsed), in one transaction, only while nothing would be lost: refused once
a member's badge, a requirement passed or a medal's presentation exists; afterwards, roll
forward. Otherwise: `DROP TABLE "MemberBadgeRequirement", "MemberMedal",
"MemberBadge"`; `DROP TRIGGER rf_badge_requirement_in_use ON "BadgeRequirement"`; `DROP
FUNCTION` the five functions; delete `badges.manage` from every role (it doesn't exist
before 8b); put back 7a's description of the troop secretary; delete the migration's
`_prisma_migrations` row (the audit entries stay: the log is append-only). Then promote
the previous deployment on Vercel.

**Rehearsal, 2026-12-14.** On a local restore of the 2026-12-06 backup, brought to
production's state (every migration up to the badge catalogue; 6 units, no member):
- applying the migration gave no drift; the existing tables changed only as expected
  (`AuditLog` +1, `RolePermission` +1, the troop secretary's `Role` row); the schema
  changed only by additions (113 lines of the fingerprint, none removed); 101 tables
  with RLS, 118 `rf_*` triggers, no `rf_*` function without its `search_path`;
- the rollback gave back the schema identical, and every table identical apart from
  `AuditLog` (the migration's entry stays); re-applying gave the first apply's schema
  again, with a second `audit_8b_` entry;
- through the new code, a troop secretary and a member placed in one of the troop's
  scouts' units: «راكب الدراجة» chosen (its unit filled in), refused with six
  requirements, earned with the compulsory ones, presented; three earlier badges entered
  and the sports medal presented; the member's tab, the unit's record and the settings
  read back; the unit secretaries allowed; eight audit entries;
- a rollback attempted then was refused and changed nothing. The copy was deleted
  afterwards. The precheck and verify scripts were also run on a second local copy,
  with the results listed above.

Checked before merging, 2026-12-14:
- 169 unit tests (8 new: the badge's rule with compulsory and withdrawn requirements,
  what is missing in a sentence, the guide's delay, a month to present, the medal's day)
  and 163 integration tests (10 new: the migration's permission and audit entry; only
  the troop secretary gives badges, the leaders read; the setting, refused to the troop
  leader and the troop secretary, each unit's members only; requirements and the rule,
  checked again at commit; presenting several, undoing an award; stopping, resuming,
  choosing again, removing; choosing from the unit's guide; badges entered later and
  the medals; the catalogue's frozen wording; the follow-up, the unit's record, who
  earned a badge and «شاراتي»), the updated `authorization.int.ts`; typecheck, lint,
  the production build.
- Found and fixed while testing: Prisma 5 logs a failed COMMIT of an interactive
  transaction without throwing it, so a refusal by a rule checked at commit was rolled
  back while the application reported success. Every registry transaction now checks
  those rules before committing (`SET CONSTRAINTS ALL IMMEDIATE`, in `inTransaction`),
  and a test proves the refusal reaches the caller. 8a's catalogue edits were covered by
  the application's own checks, so nothing was lost on production.
- The built app ran locally on sample data, signed in as the administrator, the troop
  secretary, a unit leader, both unit secretaries, a member and a viewer (66 checks):
  who opens a member's badges, and who is sent to «no access»; a badge chosen, refused
  twice, from another guide and in the future; requirements ticked on a day with an
  examiner, one simplified; the award refused with what is missing, then given, and a
  correction refused at commit reported; the follow-up with late and overdue badges,
  the home card, the presentation of two members at once; the unit's record, who earned
  a badge, «شاراتي» without notes or examiners; badges entered later and the sports
  medal; a badge removed with a reason and hidden from the leader; the setting turned on
  and off for the unit secretaries, and their unit only meanwhile.

**Done on production, 2026-12-14.** Before applying, a read-only JSON snapshot of every
table was taken in `../rawda-backups/2026-12-14-before-member-badges` (98 tables). The
precheck passed:
- the last migration was `20261214120000_badge_catalogue` (31 applied), none
  unfinished, and this one not recorded;
- none of the three tables or five functions yet; the three guard functions present;
- the three roles present, the troop secretary's description as 7a wrote it, no role
  holding `badges.manage`, no `audit_8b_` entry;
- the catalogue as 8a left it (4 guides, 30 groups, 271 badges, 1,778 requirements; no
  troop badge, no unit with a guide of its own); 1 member;
- 98 tables, RLS on every one; 107 `rf_*` triggers; no `rf_*` function without its
  `search_path`.

Steps 3–4 passed, then `main` was deployed. Results:
- no drift;
- every existing table's contents identical to the snapshot, apart from `AuditLog`
  (404 → 405), `Role` (the troop secretary's row), `RolePermission` (113 → 114) and
  `_prisma_migrations` (31 → 32);
- no member badge, requirement passed or medal; `badges.manage` held by
  `troop_secretary` alone, its description updated, one `audit_8b_` entry; the rule's
  trigger deferred to commit; the catalogue unchanged;
- 101 tables, RLS on every one; 118 `rf_*` triggers; no `rf_*` function without its
  `search_path`.

Step 6 signed in is for the system administrator. Nobody holds the troop secretary's
role on production yet, so until it is granted only the system administrator gives
badges.

### Applying increment 9a: join applications received and followed up

One migration, `20261214220000_join_applications` (06 D109), which adds:

- 3 enums and 5 tables (`JoinSettings`, `JoinSubmission`, `JoinApplication`,
  `JoinApplicationStatusChange`, `JoinApplicationNote`, with RLS), 17 CHECKs, 2 unique
  and 8 plain indexes;
- 5 functions and 7 triggers: the family's part and each child's application (what
  arrives, what changes and while which step, «حذف بيانات الطلب»), the step history
  (written by the database, append-only), the notes (removed with a reason, kept), and
  the existing `rf_append_only` on the settings and the step history;
- the settings' one row: the form **closed**, 7 days to reply, no message;
- the permissions of question 11 (أ): `applications.read` and `applications.process`
  given to the troop secretary, `applications.process` taken from the troop leader,
  each written to the audit log (`audit_9a_` entries: 2 added, 1 removed), and the two
  roles' descriptions, where they still read as shipped (8b, 7a).

No other row changes, nothing dropped. The running release (8b) keeps working on the new
schema: it reads none of the new tables, and it already knows both permissions (they are
in its catalogue), so the roles page is safe to use between the two steps. Apply the
migration first, then merge. No Cloudflare setting or environment variable changes. The
public form stays closed until someone with `applications.process` opens it from
«طلبات الانتساب».

1. Back up: the read-only JSON snapshot into
   `../rawda-backups/2026-12-14-before-join-applications`.
2. Read-only precheck, counts only. Expect:
   - the last migration is `20261214180000_member_badges`, none unfinished, and this one
     not recorded;
   - none of the five tables, five functions or three enums; `rf_append_only` and
     `gen_random_uuid` present;
   - the roles `role_troop_secretary` and `role_troop_leader` present, their descriptions
     as 8b and 7a wrote them; `applications.read` and `applications.process` held by the
     troop leader only, no `audit_9a_` entry;
   - 101 tables with RLS, 118 `rf_*` triggers, no `rf_*` function without its
     `search_path`.
3. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`.
4. Check:
   - `pnpm prisma migrate diff --from-url "$PROD_DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`
     prints nothing and exits 0;
   - every existing table's contents match the snapshot, apart from `_prisma_migrations`
     (+1), `AuditLog` (+3), `RolePermission` (+2 −1, so +1) and `Role` (two rows
     changed: the descriptions);
   - no form, application, step or note; the settings' one row closed, 7 days, no
     message, untouched; `applications.read` held by `troop_leader` and
     `troop_secretary`, `applications.process` by `troop_secretary` alone; 3 `audit_9a_`
     entries (2 added, 1 removed);
   - 106 tables, RLS on every one; 125 `rf_*` triggers; every `rf_*` function with a
     fixed `search_path`.
5. Merge to `main` (Vercel deploys it).
6. Smoke test, signed out: `www…/join/apply` answers 200 and says the form is closed;
   `www…/join` still offers WhatsApp and the phone, without the form's button;
   `mis…/admin/applications` goes to the sign-in page. Signed in as the system
   administrator: «طلبات الانتساب» in the menu, the list empty, the settings closed.

Rollback (rehearsed), in one transaction, only while nothing would be lost: refused once a
form has been received or the settings changed; afterwards, roll forward. Otherwise: `DROP
TABLE` the five tables; `DROP FUNCTION` the five functions; `DROP TYPE` the three enums;
take back the permissions the `audit_9a_` entries record as added and give back those
recorded as removed; put back both descriptions where they read as 9a wrote them; delete
the migration's `_prisma_migrations` row (the audit entries stay: the log is
append-only). Then promote the previous deployment on Vercel.

**Rehearsal, 2026-12-14.** On a local restore of the 2026-12-06 backup, brought to
production's state (every migration up to members' badges; 32 applied, the troop leader
holding both permissions):
- applying the migration gave no drift; the existing tables changed only as expected
  (`AuditLog` +3, `RolePermission` 114 → 115, two `Role` rows); the schema changed only
  by additions (141 lines of the fingerprint, none removed); 106 tables with RLS, 125
  `rf_*` triggers, no `rf_*` function without its `search_path`;
- the rollback gave back the schema identical, and every table identical apart from
  `AuditLog`; re-applying gave the first apply's schema again, with a second set of
  `audit_9a_` entries;
- through the new code, with the troop secretary's role granted to an account: a form
  refused while closed, then opened; a family of two children received with its
  reference; one taken, noted, refused a decline without a reason, declined and erased,
  the other keeping the family's phones; the second withdrawn and erased, then the
  family's part erased too; the 3 steps kept; nothing personal in the audit log;
- a rollback attempted then was refused and changed nothing. The copy was deleted
  afterwards. The precheck and verify scripts were also run on a second local copy (the
  numbers above), then deleted. The backup has no troop leader account, so the leader's
  reading was proven by the integration tests instead.

Checked before merging, 2026-12-14:
- 180 unit tests (11 new: the reference and its check digit, parsing it back, the steps
  and which need a reason, the open and erasable steps, the age on a day and its wording,
  the form token's timing, forgery and secret) and 174 integration tests (11 new: the
  migration's permissions, descriptions and closed settings; the settings and who changes
  them; receiving a family, its checks and refusals; who reads; the steps, their reasons
  and history; notes; corrections; the list and its search; erasing a child then the
  family; the database's own rules), the updated `authorization.int.ts` and
  `portal.int.ts`; typecheck, lint, the production build.
- The built app ran locally on sample data, signed in as the system administrator, the
  troop secretary, the troop leader and a unit leader, and signed out (74 checks, run
  twice; the second time on a fresh database, after the fixes below): the form closed,
  then opened; too fast, the hidden field, a forged token, no phone, a
  future birth date refused; a family of two received with its reference; the 6th form
  for one phone and the 21st from one connection refused, the blocked attempts logged
  without their content; the mother's own phone not kept as the filler's; the list and
  phone search, the leader reading without actions, the rovers' hint at 17, the home
  card; take, a stale step refused, a reason required, a note, a correction, a decline,
  an erasure keeping the line and the sibling's family part; nothing personal in any
  `application.*` audit entry; closing again refuses a form sent afterwards. Pages
  checked on a computer and a phone's width.
- Found and fixed while testing: the form's hidden field was placed far off-screen,
  which made the page about 10,000 pixels wide on phones in Arabic (right to left); it
  is now hidden in place. The limit per connection was raised from 5 to 20 an hour,
  since families on one mobile carrier or a school's network share an address.
- Worth knowing: `/join` is pre-rendered and kept for an hour (`revalidate = 3600`, as
  before 9a). Opening or closing the form from «طلبات الانتساب» refreshes it at once;
  a change made any other way (a rollback, by hand in the database) shows on `/join`
  within the hour, while `/join/apply` always reads the settings. The deploy's build
  reads them after the migration, so `/join` starts closed. The second local run showed
  this: its build had been made while an earlier copy had the form open, so `/join`
  offered the form until the first change through the screen refreshed it.

**Done on production, 2026-12-14.** Before applying, a read-only JSON snapshot of every
table was taken in `../rawda-backups/2026-12-14-before-join-applications` (101 tables).
The precheck passed:
- the last migration was `20261214180000_member_badges` (32 applied), none unfinished,
  and this one not recorded;
- none of the five tables, five functions or three enums yet; `rf_append_only`,
  `gen_random_uuid`, the governorates and the «other troop» rows present;
- both roles present, their descriptions as 8b and 7a wrote them; `applications.read`
  and `applications.process` held by the troop leader only; no `audit_9a_` entry;
  active grants: the system administrator and one troop leader;
- 101 tables, RLS on every one; 118 `rf_*` triggers; no `rf_*` function without its
  `search_path`.

Steps 3–4 passed, then `main` was deployed. Results:
- no drift;
- every existing table's contents identical to the snapshot, apart from `AuditLog`
  (406 → 409), `Role` (the two descriptions), `RolePermission` (114 → 115: two added,
  the troop leader's `applications.process` removed) and `_prisma_migrations`
  (32 → 33);
- no form, application, step or note; the settings' one row closed, 7 days, no message,
  untouched; `applications.read` held by `troop_leader` and `troop_secretary`,
  `applications.process` by `troop_secretary` alone; 3 `audit_9a_` entries (2 added,
  1 removed);
- 106 tables, RLS on every one; 125 `rf_*` triggers; no `rf_*` function without its
  `search_path`.

Step 6 signed in is for the system administrator. Nobody holds the troop secretary's
role on production yet, so until it is granted only the system administrator processes
applications and opens the form.

### Deploying the join applications' redesign (after 9a)

No migration: the same tables, rules and permissions as 9a. Deploying is merging to
`main`; nothing to apply to the database, no setting or variable to change.

What changes (06 D109, after 9a went live; 09 §2 and §7), at the user's request of
2026-12-14:
- the public form no longer asks «هل سبق له الانتساب إلى الكشافة؟». The three columns stay,
  unused; the form's action ignores them if sent, and correcting a child's data leaves
  them as they are;
- the form in three steps (the children, the family, a review), the date of birth as
  day, month and year lists with the age shown, choices as buttons, each step checked
  in Arabic beside the field, a clearer confirmation with a copy button;
- the system's list: the form's switch at the top, four counts (new, late, in progress,
  waiting), «متأخّر» on new applications older than the days promised to families, when
  each arrived, cards on phones; an application's page: the follow-up and its step
  buttons beside it, WhatsApp and call buttons for the family's phones (the message
  starts with a greeting, the child's name and the reference), notes written in place
  and shown as a timeline.

1. Merge to `main` (Vercel deploys it).
2. Signed out: `www…/join/apply` answers 200 and, while the form is closed, still shows
   the closed message; `mis…/admin/applications` goes to the sign-in page.
3. Signed in as the system administrator: «طلبات الانتساب» shows the form's state and
   the four counts; when the troop opens the form, `/join/apply` shows the three steps.

Rollback: Vercel → promote the previous deployment. Nothing was written, so nothing to
undo.

Checked before merging, 2026-12-14:
- 184 unit tests (4 new: the days and «منذ …» in words, whole days since a moment, and
  the age functions still offered by `join-rules`) and the 174 integration tests;
  typecheck, lint, the production build.
- The built app ran locally on sample data (74 checks, as for 9a, adapted: the settings
  behind «إعدادات النموذج», the form starting with «التالي», no troop list, earlier
  scouting ignored when sent), all passing. Then, in a headless browser at a computer's
  and a phone's width: each step empty (the messages beside the fields), filled (the
  messages gone, the age shown), the review and the confirmation, the page never wider
  than the phone; the list with two late applications; an application taken, a note
  added and a step chosen, its reason asked for.

Done on production, 2026-12-14: merged to `main` (242919a) and live after about two
minutes (the site's build changed). Signed out: `www…/join/apply` 200; the form was
open by then (the troop opened it at 16:06 Beirut time), so the page showed the three
steps, «التالي» and no earlier-scouting question; `/join` linked to the form;
`mis…/admin/applications` and `…/applications/x` went to the sign-in page;
`www…/admin/applications` went to `mis`, `mis…/join/apply` to `www`; the home page 200.
In a headless browser, only looking (nothing sent): the first step and its messages at
a phone's and a computer's width, the page never wider than the phone. The one
application already received (through the old form, being followed up) is unchanged:
the redesign wrote nothing. Not yet done: step 3, signed in.

Follow-up, found on the live form the same day (no migration, nothing written): on a
phone 360px wide (many Android phones) the date of birth's menus cut the chosen day and
year («015» for 2015) and the month's name, and the confirmation's reference broke at
its hyphen and read backwards. The menus now have less padding and widths that keep
«اليوم», «السنة», a year and «تشرين الثاني» whole at 360px; narrower, the year moves
under the others. The reference stays on one line (a size smaller on phones), the copy
button under it when there is no room. Checked: typecheck, lint, the 184 unit tests,
the production build; the menus measured at 320, 360, 375, 390 and 1280px, empty and
with the longest month; the whole form sent at 320, 360 and 390px, the confirmation
whole. Deploying: merge to `main`; then on a phone, `/join/apply`, pick 28 تشرين الثاني
2015 and see the three whole.

### Applying increment 9b and the four stages

Two migrations, applied together, in this order (06 D110; 09 §2 and §3):

1. `20261215100000_four_stages`. Schema, additive: two nullable columns on
   `StageDefinition` (`fromAge`, `untilAge`), the CHECK `StageDefinition_ages`, and the
   function and trigger `rf_stage_ages` (two active stages never share an age). Data, each
   change only where the value still reads as found, and each written to the audit log
   (`audit_d110_` entries, 19 on production's data):
   - the stages: «الأشبال والزهرات» renamed «الجراميز والزهرات» (members «جراميز»),
     7–10; the scouts 10–14; the rovers 17–24 and 4th; a new stage «الكشاف المتقدّم»
     (key `advanced`, 14–17, members «متقدّمون/متقدّمات») with the scouts' unit and
     group terms and the scouts' titles of the positions (3 copied); the advanced badge
     guide becomes its guide (until now it belonged to no stage);
   - the website: a page «الكشاف المتقدّم» after the scouts' page, the rovers' page moved
     after it; the first two pages' title and ages; the two units published
     «من ١٥ إلى ١٧ سنة» (فرقة مريم بنت عمران, فرقة أبي بكر الصديق) moved to the new page;
     the six units' own ages cleared, so each shows its stage's; «الأشبال (ذكور)» on
     قطيع الكوالا and «أشبال» in one website activity become «الجراميز (ذكور)» and
     «جراميز».
2. `20261215110000_join_accepting`. Schema only: six nullable columns on `JoinApplication`
   (the member and the placement it became, the fee's date, note, time and author), two
   unique indexes, two foreign keys that refuse deleting (`RESTRICT`); 9a's CHECK
   `JoinApplication_accepted_9b` replaced by `JoinApplication_accepted` and
   `JoinApplication_fee`; `rf_join_application_row` replaced: accepted only from «قيد
   المتابعة» or «قائمة الانتظار», together with its member and placement; the fee's
   author and date checked; an accepted application never erased. No row changes.

No table added or dropped, nothing deleted. The running release (the date menus' fix)
keeps working on the new schema: the new columns are nullable and it never writes them, it
cannot accept (it never offered to), and a stage it creates or edits has no ages, which
the trigger allows. Until the merge, the home page shows the four stage cards in its old
three-column grid and the old texts say «الأشبال». Apply the migrations first, then merge.
No Cloudflare setting or environment variable changes.

1. Back up: a fresh read-only JSON snapshot into
   `../rawda-backups/<date>-before-four-stages` (a new folder if the 2026-12-14 one
   exists; that one was taken for the rehearsal, and families may have sent forms since).
2. Read-only precheck, counts, ids and the public site's own values only. Expect:
   - the last migration `20261214220000_join_applications` (33 applied), none
     unfinished, neither of these recorded;
   - no stage ages columns, no accepting columns, 9a's CHECK present, no application
     accepted;
   - no stage `stg_advanced` or key `advanced`, no page `stage_kashaf_mutaqaddem` or slug
     `kashaf-mutaqaddem`, no `rf_stage_ages`, no `audit_d110_` entry;
   - the three stages as found (`الأشبال والزهرات` 7–10, `الكشافة والمرشدات` 11–16,
     `الجوالة والدليلات` 17+), the three pages as found (`من ٧ إلى ١١ سنة`,
     `من ١٢ إلى ١٦ سنة`, `من ١٧ إلى ٢٤ سنة`), two units on the scouts' page published
     `من ١٥ إلى ١٧ سنة`, one activity naming «أشبال», the advanced guide with no stage.
3. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`.
4. Check:
   - `pnpm prisma migrate diff --from-url "$PROD_DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`
     prints nothing and exits 0;
   - every table's contents match the snapshot apart from `_prisma_migrations` (+2),
     `AuditLog` (+19), `StageDefinition` (+1, 3 changed), `PositionTitle` (+3),
     `BadgeGuide` (1 row), `ScoutStage` (+1, 3 changed), `OrgNode` (the 6 units) and
     `Activity` (1 row). `JoinApplication`'s rows are unchanged (the new columns empty);
   - the four stages 1–4 with their ages; the four pages in order with their ages, the
     two advanced units on the new page; no unit's own age; the two new CHECKs in place of
     9a's, `StageDefinition_ages` and the trigger; 106 tables, RLS on every one; 126
     `rf_*` triggers; every `rf_*` function with a fixed `search_path`.
5. Merge to `main` (Vercel deploys it).
6. Signed out: the home page shows four stage cards, «الجراميز والزهرات» to «الجوّالة
   والدليلات», with their ages; `/structure` shows the two advanced units with
   «الكشاف المتقدّم · من ١٤ إلى ١٧ سنة»; `/join` shows each unit with its stage's ages;
   `mis…/admin/applications` goes to the sign-in page. Signed in as the system
   administrator: «المهام والمراحل» shows the four stages and their ages; an application
   being followed up shows «قبول الطلب وتسجيل العضو».
7. For the troop (not a deploy step): set each unit's gender in its settings
   («الوحدات والمجموعات»), so accepting suggests a unit by gender as well as age.

Rollback (rehearsed): two SQL scripts, 9b first, each in one transaction and refused
when it would lose something; then promote the previous deployment on Vercel.
- `join_accepting`: refused once an application was accepted or a fee recorded (roll
  forward instead). Otherwise: 9a's `rf_join_application_row` back as it was, the two
  CHECKs and six columns dropped, 9a's CHECK back, the migration's row deleted.
- `four_stages`: refused once anything was recorded on the advanced stage (ranks, rank or
  degree records), a unit was put on the new page by hand, or a leader is shown on it.
  Otherwise, from the audit log: the two units back on the scouts' page with
  «من ١٥ إلى ١٧ سنة», the other units' ages and section back, the activity's word back,
  the pages' title and ages back where unchanged since, the new page removed and the
  rovers' page back to 3rd; the guide back to no stage, the copied titles and the stage
  removed; the stages' names, ages and order back; the trigger, function, CHECK and two
  columns dropped; the migration's row deleted. The audit entries stay (the log is
  append-only), so a precheck run afterwards reports them; that one line is expected.

**Rehearsal, 2026-12-14.** On a local copy with production's 33 migrations and the data of
the read-only snapshot `../rawda-backups/2026-12-14-before-four-stages` (105 tables plus
the migrations, 3060 rows), run twice, the second time after the fix below:
- the precheck passed; applying gave no drift; the tables changed only as listed in step
  4; the schema changed by 21 lines added and 2 replaced (9a's CHECK, the function);
  verify passed, with 19 `audit_d110_` entries;
- rolling back both gave the schema identical to before and every table identical apart
  from `AuditLog` and `BadgeGuide`'s `updatedAt`; re-applying gave the first apply's
  schema again;
- through the new code, as a troop secretary: both applications on production offered
  for accepting (neither child's age falls in a stage: 26 and 0, so no unit is
  suggested); one accepted into a unit: the member as a draft, active, with the family,
  the address, the school and the placement, its file linked to the application, the
  unpaid count 1 then 0 once the fee was recorded, the step history kept; the website's
  four stages and the join page's units with their stages' ages;
- a rollback attempted then was refused and changed nothing. The copy was deleted.
- Found and fixed: the rovers' page moving from 3rd to 4th was the one change the
  migration did not log; it is logged now, and the rollback moves it back only where the
  log records it.

Checked before merging, 2026-12-14:
- 190 unit tests (6 new: the stage for an age, its edges, the ages in words, the unit
  suggested by age and gender) and 183 integration tests (9 new, in `joining-accepted.int.ts`:
  the migration and its audit, the stages' ages and who edits them, what the acceptance
  offers and to whom, accepting and its refusals, a second unit with the gender warning,
  possible duplicates, the fee, the database's own rules; and the updated 9a, badges and
  registry tests); typecheck, lint, the production build.
- The built app ran locally on sample data shaped like production's units, signed in as
  the troop secretary, the troop leader and a unit leader, and signed out (32 checks, on a
  fresh database): the four stages on the home page and in «المهام والمراحل»; the stage
  by age on the list and the page; a family of three, one already a member (same name,
  birth date and father's phone) shown as possibly registered, his brother and sister
  shown as family once accepted; the leader reads without accepting, the unit leader has
  no access; a stale step refused; accepted into the suggested unit, the member's file
  with its banner and «انتسب عبر», the fee unpaid then paid, the «لم يُدفع الاشتراك»
  list; a second child into a boys' unit saved with the gender warning; nothing personal
  in the applications' log, and `member.create` naming the member as for any member.
- In a headless browser at a computer's and a phone's width: the suggestion following the
  joining day (9 years old today, قطيع الكوالا; 10 on his birthday, فرقة عمر بن الخطاب),
  a unit picked by hand kept with a warning, the confirmation's text, the member's file
  after accepting, the accepted application. Fixed while looking: the member's code ran
  into the name, the list's tabs overflowed at 1280px, and the consent's date broke
  across lines.

**Done on production, 2026-12-14** (late evening). Before applying, a read-only JSON
snapshot of every table was taken in `../rawda-backups/2026-12-14-before-four-stages-apply`
(106 tables, 3093 rows: the same counts as the rehearsal's snapshot, so nothing had changed
since). The precheck passed, all as expected: 33 migrations, none unfinished; the three
stages, the three pages, the six units, the activity and the guide as found; the two
applications in progress, none accepted.

Steps 3–4 passed, then `main` was deployed (39e13f5). Results:
- no drift;
- every table's contents identical to the snapshot apart from `_prisma_migrations`
  (33 → 35), `AuditLog` (416 → 435: the 19 `audit_d110_` entries), `StageDefinition`
  (3 → 4, the three changed), `PositionTitle` (11 → 14), `BadgeGuide` (1 row),
  `ScoutStage` (3 → 4, the three changed), `OrgNode` (the 6 units) and `Activity`
  (1 row);
- verify passed: the four stages and pages with their ages, the two advanced units on the
  new page, no unit with an age of its own, the CHECKs and the trigger; 106 tables, RLS on
  every one; 126 `rf_*` triggers; every `rf_*` function with a fixed `search_path`.

Step 6 signed out, once the new build was serving: the home page 200 with the four stages
and their ages, «الأشبال والزهرات» gone; `/structure` with «الكشاف المتقدّم» and
«من ١٤ إلى ١٧ سنة», no unit's old ages; `/join` with the stages' ages; `/join/apply` 200;
`mis…/admin/applications`, `…/applications/x` and `…/positions` to the sign-in page;
`www…/admin/applications` to `mis`. «الأشبال» remains only in the names of past events:
a gallery photo «نشاط الأشبال» and «مبيت الأشبال» on `/about`. Not yet done: step 6
signed in.

Step 7, done the same evening at the user's request: each unit's gender set from its
section's name, by a script in one transaction, since nobody was signed in to do it from
the screen. Boys (MALE): قطيع الكوالا, فرقة عمر بن الخطاب, فرقة أبي بكر الصديق; girls
(FEMALE): باقة زهرة الكرز, فرقة خديجة بنت خويلد, فرقة مريم بنت عمران. The script refused
to change anything unless the units were exactly these six, each section still said
(ذكور) or (إناث), and none had a gender yet. It wrote what the screen writes (the unit's
settings row; none of the six had one yet) and logged each change as the screen does
(`unit.gender.set`, from nothing to the gender), without an author and with a note giving
the reason (6 `audit_genders_` entries). Rehearsed first on a local copy of production
(applied, then refused when run again; the copy deleted). On production, after a
read-only snapshot in `../rawda-backups/2026-12-14-before-unit-genders`: every table
identical to it apart from `UnitProfile` (0 → 6) and `AuditLog` (+6). To change a unit's
gender later: its page in «الوحدات والمجموعات».

### Applying increment 10a: reports and downloads

One migration, `20261215120000_reports_troop_secretary` (06 D111, question 6), data only:
- `reports.export` given to the troop secretary (as the troop leader has it), written to
  the audit log (one `audit_d111_` entry);
- the troop secretary role's description, where it still reads as 9a wrote it, ending
  «…، وطلبات الانتساب، وتنزيل التقارير.».

No table, column, constraint, trigger or function changes; nothing dropped. The reports
read the existing tables and store nothing; each download is logged by the application
(`report.export`). The running release (9b) keeps working after the migration: it already
knows `reports.export` (it is in its catalogue). Apply the migration first, then merge. No
Cloudflare setting or environment variable changes. Nobody holds the troop secretary's
role on production yet, so until it is granted, the migration changes nobody's access.

1. Back up: the read-only JSON snapshot into `../rawda-backups/<day>-before-reports`.
2. Read-only precheck (`checks-10a.cjs precheck`, counts and keys only). Expect:
   - the last migration `20261215110000_join_accepting` (35 applied), none unfinished, and
     this one not recorded;
   - the troop secretary's description as 9a wrote it; `reports.export` held by
     `troop_leader` only; no `audit_d111_` entry;
   - 106 tables, RLS on every one; 126 `rf_*` triggers.
3. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`.
4. Check (`checks-10a.cjs verify`):
   - `pnpm prisma migrate diff --from-url "$PROD_DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --exit-code`
     prints nothing and exits 0;
   - every table's contents match the snapshot, apart from `_prisma_migrations` (+1),
     `AuditLog` (+1), `RolePermission` (+1) and `Role` (one description);
   - `reports.export` held by `troop_leader` and `troop_secretary`; one `audit_d111_`
     entry; 106 tables with RLS; 126 `rf_*` triggers.
5. Merge to `main` (Vercel deploys it).
6. Smoke test, signed out: `mis…/admin/reports` and
   `mis…/admin/reports/troop/download?format=xlsx` go to the sign-in page. Signed in as the
   system administrator: «التقارير» in the menu and on the home page; each of the seven
   reports opens; «تنزيل Excel» gives a file that opens in Excel, right to left, with the
   «معلومات» sheet; the download is in the audit log as `report.export` with no value.

Rollback (rehearsed), in one transaction: take back `reports.export` from the troop
secretary, logged (`audit_d111_rb_`); put back the description where it reads as 10a
wrote it; delete the migration's `_prisma_migrations` row. The downloads already logged
stay (the log is append-only). Then promote the previous deployment on Vercel; the 10a
code without the migration still works, only the troop secretary cannot download.

**Rehearsal, 2026-12-15.** On a local copy: production's 35 migrations applied, then a
read-only snapshot of production taken that day (`../rawda-backups/2026-12-15-before-reports`,
106 tables, 3,129 rows) loaded into it:
- the precheck script passed; applying gave no drift; the tables changed only as expected
  (`AuditLog` +1, `Role` one description, `RolePermission` 115 → 116); the schema
  unchanged (its fingerprint differs only by the migration's row); the verify script
  passed;
- the rollback gave back the schema identical and every table identical apart from
  `AuditLog`; re-applying gave the same result, with a second `audit_d111_` entry;
- through the new code, as each of production's two role holders (the system
  administrator and the troop leader): the seven reports opened, each offering the
  download; an Excel file and a CSV file were made and both logged.
The copy was deleted afterwards.

Checked before merging, 2026-12-15:
- 201 unit tests (11 new: the scouting year and periods, the status on a day, placements
  and joining, grouping free answers; the zip, CSV and workbook read back) and 193
  integration tests (10 new in `reports.int.ts`: the migration; who sees which report; each
  report's figures on sample members, on a past day too; a unit leader's and a group
  viewer's scope; moving up without a date of birth; the files' sections with and without
  health reading; positions and vacancies; attendance and applications without personal
  data; downloads refused, made and logged without values), the updated
  `authorization.int.ts`, `portal.int.ts` and `join-applications.int.ts`; typecheck,
  lint, the production build.
- The built app ran locally on sample data, signed in as the troop leader, the troop
  secretary and a unit leader, and signed out (31 checks): the index and the menu by role;
  each report and its filters; a unit leader limited to their unit, without the
  applications and without downloads; moving up without any date of birth; health
  sections only for the secretary; no applicant's name; the downloads' headers (no-store,
  the file's name), an Excel file read back by another program (`openpyxl`: right to
  left, the header frozen, numbers as numbers), a CSV with its byte order mark; refusals
  logged nothing. Pages checked on a computer's and a phone's width.
- Found and fixed while testing: an ISO day written after Arabic words showed reversed
  (15-12-2026), by the Unicode bidirectional rules; the report pages now isolate each day
  left to right. A stage's ages no longer break across lines, and narrow tables fit a
  phone without scrolling sideways.

**Done on production, 2026-12-15**, with the user's approval. Before applying, a
read-only JSON snapshot of every table was taken in `../rawda-backups/2026-12-15-before-reports-apply`
(106 tables; the same counts as the rehearsal's snapshot, so nothing had changed since).
The precheck passed, all as expected: 35 migrations, none unfinished, this one not
recorded; the troop secretary's description as 9a wrote it; `reports.export` held by
`troop_leader` only; no `audit_d111_` entry; nobody holding the troop secretary's role;
106 tables with RLS; 126 `rf_*` triggers.

Steps 3–4 passed, then `main` was deployed. Results:
- no drift;
- every table's contents identical to the snapshot apart from `_prisma_migrations`
  (35 → 36), `AuditLog` (448 → 449: the one `audit_d111_` entry), `RolePermission`
  (115 → 116) and `Role` (the troop secretary's description);
- verify passed: `reports.export` held by `troop_leader` and `troop_secretary`; the
  description names the reports; no download logged yet; 106 tables, RLS on every one;
  126 `rf_*` triggers.

Step 6 signed out, after the deploy: `mis…/admin/reports`, `mis…/admin/reports/troop` and
the download addresses sent to the sign-in page; `www…/admin/reports` sent to `mis`; the
website's home page, `/join`, `/join/apply` and `mis`'s sign-in page answered 200. The
signed-in part is the system administrator's to do.

### Deploying increment 10b: member lists with chosen columns

No migration: the list reads the existing tables (the members, their records and the
published profile), and no role changes (06 D111, question 5 (أ)). Deploying is merging to
`main`; nothing to apply to the database, no setting or variable to change.

What it adds (06 D113): «قائمة الأعضاء» in «التقارير» (`/admin/reports/members`), with
the columns each reader chooses, its print and its downloads; «قائمة بأعمدة تختارونها» on
«الأعضاء», keeping the screen's filters.

1. Merge to `main` (Vercel deploys it).
2. Signed out: `mis…/admin/reports/members` and
   `mis…/admin/reports/members/download?format=xlsx` go to the sign-in page; the website's
   home page and `/join` answer 200.
3. Smoke test, signed in as the system administrator: «قائمة الأعضاء» in «التقارير», and
   the button on «الأعضاء»; no health field among the columns; choosing «رقم الهاتف
   الشخصي» shows it, marked «شخصية»; «تنزيل Excel» gives a file whose «معلومات» sheet
   lists the columns and warns «يحتوي بيانات شخصية: لا تشاركه خارج الفوج»; the download
   is in the audit log as `report.export` with the columns' keys and no value.

Rollback: Vercel → promote the previous deployment. Nothing is written apart from the
downloads' audit entries, which stay (the log is append-only).

Checked before merging, 2026-12-15:
- 206 unit tests (5 new: which fields may be columns, by class, access rules and
  «يُصدَّر»; the catalogue by section; a custom field's cell; the columns read from the
  address and refused) and 200 integration tests (7 new in `member-lists.int.ts`: the list
  in the index and from the members screen; the columns offered to each reader, never
  health or a file; filters and scope; every kind of value, conditions, recorded answers,
  records, health asked for and dropped; «غير متاح»; who may download what; the Excel
  file's sheet and the audit without values), with `reports.int.ts` updated (the index
  lists the new report; the migration's check counts the shipped roles only); typecheck,
  lint, the production build.
- The built app ran locally on sample data, signed in as the troop leader, the troop
  secretary and a unit leader, and signed out (21 checks): the index and the link from
  «الأعضاء» keeping its filters; the default columns and the chooser, without health;
  personal columns with phones left to right; a health field asked for in the address
  dropped; former members; a search; a unit leader limited to their unit, personal but not
  restricted columns, no download; another unit and a bad column key refused; the
  downloads (a unit leader refused; the troop leader's Excel file with personal columns,
  read back by `openpyxl`: right to left, the header frozen, the «معلومات» sheet with the
  columns and the warning; the troop secretary's CSV in the order asked); three downloads
  logged with the columns' keys, a search only as «(بحث)», no value or name; refusals
  logged nothing. Pages checked at a computer's width and at 400 and 360 pixels.
- Found and fixed while testing: the default columns came out in the form's order (now in
  the order asked, the members screen's by default); member codes broke at their hyphens
  on a phone (now isolated left to right, as days and phones are); the filters' line ran
  past a phone's width (now wraps); the chooser now folds once columns are chosen; the
  group filter is not named when there is no group to choose.

**Done on production, 2026-12-15**, with the user's approval: merged to `main` (`db50ad2`)
and deployed by Vercel; nothing applied to the database. Step 2 after the deploy:
`mis…/admin/reports/members`, its Excel and CSV download addresses, «التقارير» and
«الأعضاء» sent to the sign-in page; `www…/admin/reports/members` sent to `mis`; the
website's home page, `/join`, `/join/apply` and `mis`'s sign-in page answered 200. Step 3
is the system administrator's to do.

### Deploying increment 10c: an activity's health sheet

No migration: the sheet reads the existing tables (activities, attendance, memberships,
health profiles and emergency contacts), and no role changes. Deploying is merging to
`main`; nothing to apply to the database, no setting or variable to change.

What it adds (06 D114): «الورقة الصحية» (`/admin/scouting-activities/<activity>/health`)
with a button on the activity's page for readers of health data, and a «الصحّة» entry in
«التقارير» pointing to the activities. Shown and printed only: there is no download.

1. Merge to `main` (Vercel deploys it).
2. Signed out: `mis…/admin/scouting-activities/<any id>/health` goes to the sign-in page;
   the website's home page and `/join` answer 200.
3. Smoke test, once someone holds a role that reads health data (the troop secretary, a
   unit leader, a unit or group secretary, a health officer) and an activity exists: the
   button «الورقة الصحية» on the activity; the sheet lists the expected members with their
   answers, marks unfilled health sections, and prints without the menu; the audit log has
   one `member.health.read` per member shown, with `via` `health_sheet`. The system
   administrator does not see the button and is refused the sheet: as shipped they read no
   health data (04 §5).

Rollback: Vercel → promote the previous deployment. Nothing is written apart from the
openings' audit entries, which stay (the log is append-only).

Checked before merging, 2026-12-15:
- 210 unit tests (4 new: an activity's days, the day shown, who is on the sheet, how an
  answer reads) and 205 integration tests (5 new in `health-sheet.int.ts`: who may open it
  and the button, refusals logging nothing, no report and no download; who is on the sheet
  before a camp and after a trip with attendance; the values, a removed contact and the
  operations left out, the contacts withheld from the health officer; a unit leader's and
  a group secretary's members, the others counted; one entry per member shown and per
  opening, a cancelled activity), with `reports.int.ts` updated (the index's «الصحّة»
  entry); typecheck, lint, the production build.
- The built app ran locally on sample data (a winter camp of a unit in three days' time, a
  troop trip the day before with attendance), signed in as the troop leader, the troop
  secretary and a unit leader, and signed out (20 checks): the button only for readers of
  health data; the troop leader refused; the camp's first day by default and its three
  days offered; every answer, the unfilled sections, the contacts with their phones left to
  right; the operations and the suspended member left out; the trip without the absent
  member and with the one added by name; the unit leader's own members, the others counted;
  no download address (404), the page not cached; «التقارير» pointing to it; the openings
  logged per member with the activity and the day, refusals not, no value in the log.
  Pages checked at a computer's width and at 360 pixels, and printed to A4 (Chrome): no
  menu or buttons, the whole table, and every day, code and phone in its left-to-right
  order, measured on the screen and in print.
- Found and fixed while testing: on a phone, a member whose health section was never filled
  showed six empty lines (now the badge and the contacts only, each label beside its
  value); member codes now sit on their own line under the name.

**Done on production, 2026-12-15**, with the user's approval: merged to `main` (`542daf0`)
and deployed by Vercel; nothing applied to the database. Step 2 after the deploy:
`mis…/admin/scouting-activities/<id>/health` (and a download address under it, which does
not exist), the activities, «التقارير» and «قائمة الأعضاء» sent to the sign-in page;
`www…/admin/scouting-activities/<id>/health` sent to `mis`; the website's home page,
`/join`, `/join/apply` and `mis`'s sign-in page answered 200. Step 3 waits for someone
who reads health data: nobody holds such a role on production yet.

### Applying increment 12a: the troop's offices and their access

One migration, `20261215180000_offices_access` (06 D115–D116). It only adds:
- one table (`OfficeOption`), one enum, five columns (`Position.roleId`, `Position.office`,
  `RoleAssignment.officialAssignmentId`, `Role.retiredAt`, `StageDefinition.groupOffices`),
  four triggers; `rf_role_assignment_guard` and the index
  `RoleAssignment_no_duplicate_active` replaced by wider ones;
- 12 roles and 9 positions; a role named by every position;
- `offices.manage` for the troop, unit and group leaders, `members.health.write` for the
  troop secretary, `courses.write` for the training leader;
- «أمين السجلّ» and «المسؤول الصحي» retired; the cubs' groups without offices;
- 18 `audit_d115_` entries, and one more per position the troop had added.

It gives **nobody** access: existing appointments of members with an account only appear
as waiting for a confirmation. The running release keeps working after the migration.
Apply the migration first, then merge. No setting or variable changes.

1. Back up: the read-only JSON snapshot into `../rawda-backups/<day>-before-offices-apply`.
2. Read-only precheck (`checks-12a.cjs precheck`, counts and keys only). Expect: 36
   applied, the last one `20261215120000_reports_troop_secretary`, none unfinished; 11
   system positions and 12 system roles; no position with one of the new titles (an
   active one would stop the migration); 106 tables with RLS; 126 `rf_*` triggers.
3. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`.
4. Check (`checks-12a.cjs verify`): no drift; 20 positions, 24 roles, the permissions as
   above; no grant changed; 107 tables with RLS; 130 `rf_*` triggers; the other tables'
   contents identical to the snapshot.
5. Merge to `main` (Vercel deploys it).
6. Smoke test, signed out: `mis…/admin/offices` goes to the sign-in page. Signed in as the
   system administrator: «صلاحيات المهامّ» in the menu; «صلاحيات بانتظار التأكيد» on
   «الحسابات», with the troop secretary appointed since 2026-12-08, whose access starts when
   it is confirmed.

Rollback (rehearsed), in one transaction: `rollback-offices-access.sql`, kept with the
snapshot in `../rawda-backups/2026-12-16-before-offices`. It ends every access that came
from an appointment (logged), and takes back the permissions, the triggers, the columns
and the table, so what the leaders set in «صلاحيات المهامّ» is lost. Positions and roles
never used are deleted; a used position is archived and a used role kept, since history
names them. Appointments, members and accounts stay. Then promote the previous deployment
on Vercel at once: the 12a code doesn't run without the migration.

**Rehearsal, 2026-12-16.** On a local copy: production's 36 migrations applied, then a
read-only snapshot of production taken that day (`../rawda-backups/2026-12-16-before-offices`)
loaded into it:
- the precheck and the verify scripts passed; no drift; the tables changed only as
  expected (`AuditLog` +18, `Position` 11 → 20, `Role` 12 → 24, `RolePermission` 116 → 142);
- the rollback gave back the schema identical and every table identical apart from
  `AuditLog`; re-applying gave the same result;
- through the new code, as production's system administrator: the appointed troop
  secretary listed as waiting, with nothing open before and their work open after the
  confirmation; the six units' offices named by their stage; a made-up member appointed
  to two offices, an option turned on, an appointment ended and its access with it;
- rolled back once more after that use: the schema identical again, two used positions
  archived and one used role kept.
The copy was deleted afterwards.

Checked before merging, 2026-12-16:
- 216 unit tests (6 new) and 223 integration tests (18 new in `offices.int.ts`: at once or
  waiting, who confirms, the same confirmation three times at once, the five ways an
  appointment ends, a role also given by hand, the account created, linked, unlinked and
  reactivated, a later first day, the options and their limits, one's own office, an
  account administrator kept out, the cubs' groups, the training leader, the database's
  own refusals). The tests of older rules changed by D115 were rewritten to the new
  ones. Typecheck, lint, the production build.
- The built app ran locally on made-up data, in a browser, as ten people (69 checks):
  each office's menu and pages; an appointment made on the member's page; the options
  saved; the waiting access confirmed; the appointment ended; pages at a computer's and
  a phone's width.
- Found and fixed while testing: what a leader had added to an office did not count for
  an account administrator opening that office holder's account (D116); the reason given
  for a refusal depended on the order of the permissions.
- Seen once and not again: one hydration warning (React 418) in the browser's console
  during the first run, on a page not identified; none in about 300 later page loads.

**Done on production, 2026-12-16**, with the user's approval:
- backup `../rawda-backups/2026-12-16-before-offices-apply` (106 tables); the precheck as
  expected; the migration applied at 09:32 UTC; the checks as expected, no drift;
- compared with the backup: `AuditLog` 450 → 468, `Position` 11 → 20, `Role` 12 → 24 (two
  descriptions changed), `RolePermission` 116 → 142, `_prisma_migrations` +1; every other
  table identical. No grant changed; the troop secretary is listed as waiting;
- merged (476c994) and pushed at 09:34 UTC. **Vercel started no deployment for it**: no
  status on the commit after 18 minutes, with both companies' status pages green; the
  cause is not known. The old release ran on the new schema meanwhile. An empty commit
  (9024440), pushed with the user's approval, was deployed at 09:59 UTC (build
  `Ltu92vfwumjjpmFBJCzWF`);
- signed out: the system's pages go to the sign-in page, `www…/admin/offices` goes to
  `mis…`, the public pages answer. The signed-in checks of step 6 are the user's to do.

To know whether a push was deployed, read the commit's status on GitHub (Vercel writes it
there), every minute or two. Asking `mis…` every ten seconds made Vercel answer the
checking computer with its Security Checkpoint (403, `X-Vercel-Mitigated: challenge`) for
some minutes.

### Applying increment 12a2: the units' secretaries' health edits

One migration, `20261216120000_health_change_requests` (06 D117). It only adds:
- two tables (`HealthSettings`, one row, off; `HealthChangeRequest`), one enum, two triggers;
- `members.health.propose` for the role «أمين سرّ الوحدة», with the role's description
  updated where it still reads as shipped;
- one `audit_d117_` entry.

One check on `OfficeOption` is replaced by a stricter one: the new permission joins those a
leader can never hand out. **Nobody can change anything by the migration alone**: the
setting is off, and health data is untouched. The running release keeps working after the
migration. Apply the migration first, then merge. No setting or variable changes.

1. Back up: the read-only JSON snapshot into `../rawda-backups/<day>-before-health-edits-apply`.
2. Read-only precheck (`checks-12a2.cjs precheck`, counts and keys only). Expect: 37
   applied, the last one `20261215180000_offices_access`, none unfinished; neither table;
   142 role permissions; 107 tables with RLS; 130 `rf_*` triggers.
3. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`.
4. Check (`checks-12a2.cjs verify`): no drift; the setting off, no proposal; 143 role
   permissions, the new one for `unit_secretary` only; 109 tables with RLS; 132 `rf_*`
   triggers; the other tables' contents identical to the snapshot.
5. Merge to `main` (Vercel deploys it; read the commit's status on GitHub).
6. Smoke test, signed out: `mis…/admin/health-edits` goes to the sign-in page. Signed in as
   the troop secretary: «التعديلات الصحية» in the menu, the setting «غير مسموح». It is theirs
   to turn on.

Rollback (rehearsed), in one transaction: `rollback-health-change-requests.sql`, kept with
the snapshot in `../rawda-backups/2026-12-16-before-health-edits`. It takes back the
permission, the description and the check, and drops the two tables: the waiting
proposals, the record of past ones and the setting are lost (the audit log keeps who and
when). The members' health data stays, approved changes included. Then promote the previous
deployment on Vercel at once: the 12a2 code doesn't run without the migration.

**Rehearsal, 2026-12-16.** On a local copy: production's 37 migrations applied, then a
read-only snapshot of production taken that day
(`../rawda-backups/2026-12-16-before-health-edits`) loaded into it:
- the precheck and the verify scripts passed; no drift; the tables changed only as
  expected (`AuditLog` +1, `RolePermission` 142 → 143, one description in `Role`);
- the rollback gave back the schema identical and every table identical apart from
  `AuditLog`; re-applying gave the same result;
- through the new code, as production's troop secretary, with a made-up unit secretary and
  member: refused while the setting is off; the setting refused to the unit secretary and
  to the system administrator; a proposal that changed nothing until approved; refused,
  taken back, and one left waiting with the setting off again;
- rolled back once more after that use: the schema identical again, the approved health
  data kept.
The copy was deleted afterwards.

Checked before merging, 2026-12-16:
- 222 unit tests (6 new) and 236 integration tests (13 new in
  `health-edits.int.ts`: who proposes, decides and sets; the stale page; replaced, taken
  back, refused; two people at once; the health sheet's marks; the database's own
  refusals). Typecheck, lint, the production build.
- The built app ran locally on made-up data, in a browser, as eight people and signed out
  (68 checks): the setting; a proposal sent, changed, taken back, refused and approved; what
  each reader sees; an approval and a save from an old page refused; no medical word in the
  audit log; pages at a computer's and a phone's width.
- Found and fixed while testing: the new trigger function lacked the fixed `search_path`
  every function has; in the health form's list, the blood type «A+» was shown as «+A»
  (it was so since 4a).

**Done on production, 2026-12-16**, with the user's approval:
- backup `../rawda-backups/2026-12-16-before-health-edits-apply` (107 tables); the precheck
  as expected; the migration applied at 19:01 UTC; the checks as expected, no drift;
- compared with the backup: `AuditLog` 472 → 473, `RolePermission` 142 → 143, one
  description in `Role`, `_prisma_migrations` +1; every other table identical;
- merged (8f97862) and pushed at 19:02 UTC; deployed by 19:06 UTC (build
  `b5s_10c-cx7MZ_r5SLj-1`);
- signed out: the system's pages go to the sign-in page, `www…/admin/health-edits` goes to
  `mis…`, the public pages answer. The signed-in check of step 6 is the troop secretary's:
  their access, waiting when 12a was applied, has been confirmed since.

### Applying increment 12b1: the letters

One migration, `20261216200000_letters` (06 D118). It only adds:
- three tables (`Letter`, `RegisterFile`, `RegisterUpload`), empty, two enums, three triggers;
- `letters.read`, `letters.oversee` and `letters.manage` for 13 of the offices' roles (19 role
  permissions), and 12 of those roles' descriptions where they still read as shipped;
- 13 `audit_d118_` entries.

The running release keeps working after the migration (it ignores permissions it doesn't
know). Apply the migration first, then merge. No setting, variable or R2 change: the
letters' files go to the private bucket with the same token, address rules and lifecycle.

1. Back up: the read-only JSON snapshot into `../rawda-backups/<day>-before-letters-apply`.
2. Read-only precheck (`checks-12b1.cjs precheck`, counts and keys only). Expect: 38
   applied, the last one `20261216120000_health_change_requests`, none unfinished; none of
   the three tables; 143 role permissions; the 12 descriptions as shipped; 109 tables with
   RLS; 132 `rf_*` triggers.
3. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`.
4. Check (`checks-12b1.cjs verify`): no drift; 162 role permissions, each of the three with its
   roles; no letter; 112 tables with RLS; 135 `rf_*` triggers; the other tables' contents
   identical to the snapshot.
5. Merge to `main` (Vercel deploys it; read the commit's status on GitHub).
6. Smoke test, signed out: `mis…/admin/letters` goes to the sign-in page. Signed in as the
   troop secretary: «الصادر والوارد» in the menu, the troop's register and each unit's. The
   first letter asks where the paper register stopped: give it the real next number.

Rollback (rehearsed), in one transaction: `rollback-letters.sql`, kept with the snapshot in
`../rawda-backups/2026-12-16-before-letters`. It takes back the permissions (and what
leaders set for them), the descriptions, and drops the three tables: **the registers are
lost** (the letters' files stay in the private bucket; the audit log keeps who and when).
Once the troop records letters, fix forward instead. Then promote the previous deployment on
Vercel at once: the 12b1 code doesn't run without the migration.

**Rehearsal, 2026-12-16.** On a local copy: production's 38 migrations applied, then a
read-only snapshot of production taken that day (`../rawda-backups/2026-12-16-before-letters`)
loaded into it:
- the precheck and the verify scripts passed; no drift; the tables changed only as expected
  (`AuditLog` +13, `RolePermission` 143 → 162, 12 descriptions in `Role`);
- the rollback gave back the schema identical and every table identical apart from
  `AuditLog`; re-applying gave the same result;
- through the new code, as production's role holders, with a made-up unit secretary and files
  in memory: the troop secretary reads every register and keeps the troop's; the unit
  secretary theirs alone; a letter going on from the paper's number, with its file, sent to
  the troop, recorded there with a decision, then cancelled by the unit; each refused in the
  other's register; no letter's text in the audit log;
- rolled back once more after that use: the schema identical again.
The copy was deleted afterwards.

Checked before merging, 2026-12-16:
- 227 unit tests (5 new) and 257 integration tests (21 new in `letters.int.ts`: the numbers,
  eight letters at the same moment, the paper's first number, each role in each register, a
  letter inside the troop from sending to cancelling on both sides, answers, files, the
  database's own refusals). Typecheck, lint, the production build.
- The built app ran locally on made-up data, with a stand-in for R2, in a browser, as seven
  people and signed out (104 checks): letters recorded with their files, one refused; a
  letter from a unit to the troop and from a patrol to its unit, on both sides; the leader's
  reading without a button; the pages closed to others; the printed register; pages at a
  computer's and a phone's width.
- Found and fixed while testing: in every form of the system the fields were set with no
  space between them (the shared form's spacing never applied, since increment 3).

**Done on production, 2026-12-16**, with the user's approval:
- backup `../rawda-backups/2026-12-16-before-letters-apply` (109 tables); the precheck as
  expected; the migration applied at 20:40 UTC; the checks as expected, no drift;
- compared with the backup: `AuditLog` 475 → 488, `RolePermission` 143 → 162, 12
  descriptions in `Role`, `_prisma_migrations` +1; every other table identical;
- merged (5a18c0e) and pushed at 20:41 UTC; deployed by 20:46 UTC (build
  `znUz7-2jIE65TmH10SX6T`);
- signed out: the letters' pages and files go to the sign-in page, `www…/admin/letters` goes
  to `mis…`, the public pages answer. The signed-in check of step 6 is the troop
  secretary's.

### Applying increment 12b2: the minutes

One migration, `20261217090000_meetings` (06 D119). It adds:
- four tables (`Meeting`, `MeetingAttendance`, `MeetingLetter`, `MeetingItem`), empty, three
  enums, four triggers;
- to `RegisterFile` and `RegisterUpload` (12b1), a `meetingId` column; their `letterId` may be
  empty when it is set, and exactly one of the two must be. The letters' files aren't touched;
- `meetings.read`, `.oversee`, `.manage` and `.approve` for 17 of the offices' roles (26 role
  permissions), and 16 of those roles' descriptions where they still read as shipped;
- 17 `audit_d119_` entries.

The running release keeps working after the migration (letters and their files included).
Apply the migration first, then merge. No setting, variable or R2 change.

1. Back up: the read-only JSON snapshot into `../rawda-backups/<day>-before-minutes-apply`.
2. Read-only precheck (`checks-12b2.cjs precheck`, counts and keys only). Expect: 39 applied,
   the last one `20261216200000_letters`, none unfinished; none of the four tables; 162 role
   permissions; the 16 descriptions as shipped; 112 tables with RLS; 135 `rf_*` triggers.
3. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`.
4. Check (`checks-12b2.cjs verify`): no drift; 188 role permissions, each of the four with its
   roles; no meeting; 116 tables with RLS; 139 `rf_*` triggers; the other tables' contents
   identical to the snapshot.
5. Merge to `main` (Vercel deploys it; read the commit's status on GitHub).
6. Smoke test, signed out: `mis…/admin/meetings` goes to the sign-in page. Signed in as the
   troop secretary: «محاضر الجلسات» in the menu, the troop's council and each unit's. The first
   minutes ask where the paper register stopped: give them the real next number.

Rollback (rehearsed), in one transaction: `rollback-minutes.sql`, kept with the snapshot in
`../rawda-backups/2026-12-16-before-minutes`. It takes back the permissions (and what leaders
set for them) and the descriptions, gives the two file tables and their functions back to the
letters alone, and drops the four tables: **the minutes are lost** (their files stay in the
private bucket; the audit log keeps who and when; the letters and their files stay). Once the
troop records minutes, fix forward instead. Then promote the previous deployment on Vercel at
once: the 12b2 code doesn't run without the migration.

**Rehearsal, 2026-12-16.** On a local copy: production's 39 migrations applied, then a
read-only snapshot of production taken that day (`../rawda-backups/2026-12-16-before-minutes`)
loaded into it:
- the precheck and the verify scripts passed; no drift; the tables changed only as expected
  (`AuditLog` +17, `RolePermission` 162 → 188, 16 descriptions in `Role`); the letter
  recorded on production and its file unchanged;
- the rollback gave back the schema identical and every table identical apart from
  `AuditLog`; re-applying gave the same result;
- through the new code, as production's role holders, with a made-up unit secretary and files
  in memory: the troop secretary reads every body's minutes and writes the troop's; minutes
  going on from the paper's number, closed with a PDF alone and approved by the troop leader,
  their file then kept; a unit's meeting called, and its minutes hidden from the troop's
  secretary until closed; each refused in the other's; a letter's file as before; nothing the
  minutes say in the audit log;
- rolled back once more after that use: the schema identical again.
The copy was deleted afterwards.

Checked before merging, 2026-12-16:
- 234 unit tests (7 new) and 283 integration tests (26 new). Typecheck, lint, the production
  build. One integration test of 12a ("the account: created, linked or reactivated…", in
  `offices.int.ts`) fails now and then on the development computer: it grants and revokes
  within two milliseconds, and a check constraint sees the second time as before the first.
  The code it tests (`accounts.ts`) isn't changed by this increment.
- The built app ran locally on made-up data, with a stand-in for R2, in a browser, as seven
  people and signed out (143 checks): a meeting called and held; minutes uploaded as a PDF and
  closed in one step, a wrong file refused; minutes written part by part, returned by the
  leader, corrected, approved, the signed copy added; a task followed up; a planned activity
  created; the search; the pages closed to others; the printed minutes; pages at a computer's
  and a phone's width.

**Done on production, 2026-12-16**, with the user's approval:
- backup `../rawda-backups/2026-12-17-before-minutes-apply` (112 tables); the precheck as
  expected; the migration applied at 22:09 UTC; the checks as expected, no drift;
- compared with the backup: `AuditLog` 491 → 508, `RolePermission` 162 → 188, 16
  descriptions in `Role`, `_prisma_migrations` +1; every other table identical;
- merged (ed3f463) and pushed at 22:10 UTC; deployed by 22:14 UTC (build
  `BcgrV-w0pfq8glFp0fB9D`);
- signed out: the minutes' pages and files go to the sign-in page, `www…/admin/meetings` goes
  to `mis…`, the public pages answer. The signed-in check of step 6 is the troop
  secretary's.

### Applying increment 12b3: the councils' details

One migration, `20261217120000_councils_details` (06 D120), data only:
- `letters.oversee` and `meetings.oversee` for a unit's leader and secretary (four role
  permissions);
- `meetings.approve` taken from the troop's, the units' and the groups' leaders (three);
- four roles' descriptions where they still read as shipped (the three leaders' and the unit
  secretary's);
- the title «عضو مجلس الصخرة» for the cubs' stage;
- 6 `audit_d120_` entries. No table, column, type or function changes, and no meeting is
  changed.

Either order is safe. The new code runs before the migration: the leaders' `meetings.approve`
is then a permission it no longer knows, and grants nothing; the units' leaders and
secretaries read only their own unit's registers until it is applied. The previous code runs
after it: its leaders find no approval to give. So the code may be merged first, and the
migration applied once approved.

1. Back up: the read-only JSON snapshot into `../rawda-backups/<day>-before-councils-details-apply`.
2. Read-only precheck (`checks-12b3.cjs precheck`). Expect: 40 applied, the last one
   `20261217090000_meetings`; 188 role permissions; `meetings.approve` with the three
   leaders; 14 stage titles; the 4 descriptions as shipped; 116 tables with RLS; 139 `rf_*`
   triggers. It also counts the meetings by state.
3. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`.
4. Check (`checks-12b3.cjs verify`): no drift; 189 role permissions, none of them
   `meetings.approve`; 15 stage titles; the 4 new descriptions; 6 `audit_d120_` entries; the
   same tables and triggers; the other tables' contents identical to the snapshot
   (`compare-12b3.cjs`).
5. Signed in as the troop secretary, «محاضر الجلسات»: the cubs' units' councils read «مجلس
   الصخرة».

Rollback (rehearsed), in one transaction: `rollback-councils-details.sql`, kept with the
snapshot in `../rawda-backups/2026-12-17-before-councils-details`. It gives the leaders back
`meetings.approve` exactly where the migration's own audit entries say it was taken. Nothing
the troop recorded is lost. Putting back the previous deployment alone is also safe: it runs
with this data.

**Rehearsal, 2026-12-17.** On local copies: production's 40 migrations, then a read-only
snapshot of production taken that day (`../rawda-backups/2026-12-17-before-councils-details`;
no meeting yet, so none waiting for an approval):
- the precheck and the verify scripts passed; no drift; the schema unchanged; the tables
  changed only as expected (`AuditLog` +6, `RolePermission` 188 → 189, `PositionTitle` 14 →
  15, 4 descriptions in `Role`);
- the rollback, on a second copy, gave back the schema and the migrations identical, and every
  table identical apart from `AuditLog`; re-applied without error;
- through the new code, with a made-up group, a cubs' unit and twelve made-up people: the
  whole group listed under its own name; its minutes hidden from everyone but its secretary
  while written (its own leader included), closed by its secretary only, final at once, and
  then read by the unit's leader and secretary and the group's leader and offices; the unit's
  leader and secretary changing nothing in the group's; the home page asking a leader for
  nothing; «مجلس الصخرة» with أكيلا, باغيرا, بالو, the unit's secretary and treasurer, without
  كا.
The copies were deleted afterwards.

Checked before merging, 2026-12-17:
- 234 unit tests and 284 integration tests (the approval's tests replaced by the closing's,
  one for minutes left waiting before D120). Typecheck, lint, the production build.
- The built app ran locally on made-up data, with a stand-in for R2, in a browser (153
  checks): 12b2's steps with the closing final at once, the leader's pages with nothing to
  approve, the signed copy added after the closing, the unit's leader's and secretary's
  lists, a group's minutes being written as they see them, «مجلس الصخرة» with its offices in
  the attendance, and its invitation.

**Done on production, 2026-12-17**, with the user's approval, the code first:
- merged to `main` (`fc925c9`, the user: "finish and push to the main"), pushed at 11:28 UTC,
  deployed by 11:33 UTC; signed out, `mis…/admin/meetings` and `mis…/admin` go to the sign-in
  page, `www…/admin/meetings` goes to `mis…`, the public home page answers;
- then the migration (the user: "go ahead, apply the migration
  20261217120000_councils_details"): backup `../rawda-backups/2026-12-17-before-councils-details-apply`
  (read-only, with the rollback and the checks); precheck all OK (no meeting yet); applied at
  11:54 UTC; verify all OK, no drift; compared with the backup: `AuditLog` 508 → 514,
  `RolePermission` 188 → 189, `PositionTitle` 14 → 15, 4 descriptions in `Role`, the migration's
  own entry, every other table identical.
The signed-in check of step 5 is the troop secretary's.

### Applying increment 12c1: the funds

One migration, `20261217180000_funds` (06 D121). It adds:
- two tables (`FundEntry`, `FundAudit`), empty, three enums, two triggers;
- to `RegisterFile` and `RegisterUpload` (12b1, 12b2), a `fundEntryId` column: a file belongs to
  a letter, a meeting or an entry, exactly one. The letters' and minutes' files aren't touched;
- `funds.read`, `.oversee`, `.manage` and `.audit` for seven roles (14 role permissions), and six
  roles' descriptions where they still read as shipped;
- 7 `audit_d121_` entries.

Apply the migration first, then merge: the new code reads the new column of the file tables,
the letters' and minutes' too. The running release keeps working after the migration. No
setting, variable or R2 change.

1. Back up: the read-only JSON snapshot into `../rawda-backups/<day>-before-funds-apply`.
2. Read-only precheck (`checks-12c1.cjs precheck`, counts and keys only). Expect: 41 applied,
   the last one `20261217120000_councils_details`, none unfinished; no fund table; 189 role
   permissions, none of the funds and none as an office's option; the 6 descriptions as
   shipped; 116 tables with RLS; 139 `rf_*` triggers; every `rf_*` function naming its schema.
3. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`.
4. Check (`checks-12c1.cjs verify`): no drift; 203 role permissions, each of the four with its
   roles; the 6 new descriptions; 7 `audit_d121_` entries; the funds empty; 118 tables with
   RLS; 141 `rf_*` triggers; the other tables' contents identical to the snapshot
   (`compare-12c1.cjs`).
5. Merge to `main` (Vercel deploys it; read the commit's status on GitHub).
6. Smoke test, signed out: `mis…/admin/funds` goes to the sign-in page. Signed in as the
   troop leader: «الصناديق» in the menu, the troop's fund and each unit's, to read. The
   troop's treasurer, once appointed, records the troop's first entry: «رصيد منقول» with the
   paper book's next serial.

A treasurer appointed by a leader now waits in «صلاحيات بانتظار التأكيد» for the system
administrator (no leader keeps a fund); production had no treasurer's appointment.

Rollback (rehearsed), in one transaction: `rollback-funds.sql`, kept with the snapshot in
`../rawda-backups/2026-12-17-before-funds`. While no fund has an entry, an audit, an invoice
or an upload started, it takes back the permissions and the descriptions, gives the two file
tables and their functions back to the letters and the minutes, and drops the two tables.
Once anything was recorded in a fund it refuses, and changes nothing: fix forward instead.
Then promote the previous deployment on Vercel at once: the 12c1 code doesn't run without the
migration.

**Rehearsal, 2026-12-17.** On local copies: production's 41 migrations, then a read-only
snapshot of production taken that day (`../rawda-backups/2026-12-17-before-funds`):
- the precheck and the verify scripts passed; no drift; the tables changed only as expected
  (`AuditLog` +7, `RolePermission` 189 → 203, 6 descriptions in `Role`); the letter recorded
  on production and its file unchanged;
- the rollback, on a second copy, gave back the schema and the migrations identical, and every
  table identical apart from `AuditLog`; re-applied without error;
- through the new code, with four made-up people and files in memory: a unit's fund going on
  from the paper book's serial (41), an amount typed in Arabic digits, an invoice in the funds'
  folder opened by the unit's leader and not its secretary; the month's balances; the leader
  recording nothing; the troop's treasurer auditing the fund through the month's end, the
  database counting the balance, and every entry and invoice it covers then locked; the year's
  statement; of production's three active accounts, the one holding the troop leader's role
  sees «الصناديق»;
- on that used copy, the rollback refused («The funds are in use»).
The copies were deleted afterwards.

Checked before merging, 2026-12-17:
- 241 unit tests (7 new) and 303 integration tests (19 new). Earlier tests changed with it:
  a treasurer's appointment by the unit's leader now waits (`offices.int.ts`), the menu has
  «الصناديق» (`portal.int.ts`), the shipped roles hold the funds' permissions
  (`authorization.int.ts`). Typecheck, lint, the production build.
- The built app ran locally on made-up data, with a stand-in for R2, in a browser, as seven
  people and signed out (76 checks): a unit's first entries with an invoice, in dollars and
  pounds, one cancelled, one corrected, an invoice added later; the book, the month's report
  printed, the year's statement; the leader reading and changing nothing; the unit's
  secretary and quartermaster kept out; a group's treasurer and leader; the troop's treasurer
  listing every fund and auditing the unit's, its entries then locked; the pages at a
  computer's and a phone's width.

**Done on production, 2026-12-17**, with the user's approval ("go ahead, apply the migration
20261217180000_funds, merge and push"), the migration first:
- backup `../rawda-backups/2026-12-17-before-funds-apply` (read-only, with the rollback, the
  checks and the compare); precheck all as expected (no treasurer's appointment, one letter's
  file, no meeting's file); applied at 13:49 UTC; verify all OK, no drift; compared with the
  backup: `AuditLog` 515 → 522, `RolePermission` 189 → 203, 6 descriptions in `Role`, the
  migration's own entry, every other table identical;
- then merged to `main` (`7d62dd1`), pushed at 13:50 UTC, deployed by 13:52 UTC; signed out,
  `mis…/admin/funds` and `mis…/admin` go to the sign-in page, `www…/admin/funds` goes to
  `mis…`, the public home page answers.
The signed-in check of step 6 is the troop leader's; the first entry is the troop treasurer's,
once appointed.

### Applying increment 12c2: the dues

One migration, `20261218120000_dues` (06 D122, D123). It adds:
- eight tables (`DuesPlan`, `DuesRate`, `DuesPlanPlace`, `DuesExemption`, `DuesPayment`,
  `FundTransfer`, and the members' `SiblingGroup` and `SiblingLink`), empty, two enums, their
  guards, the functions that find a payment's standing among its siblings (the troop's
  circular 2026/15), and a check at commit that an entry holding payments or a handover agrees
  with them (13 `rf_*` triggers in all);
- the three treasurers' role descriptions rewritten, where they still read as 12c1 shipped them.

No permission is added and nothing that exists changes. Apply the migration first, then merge:
the running release reads none of the new tables and keeps working after the migration. No
setting, variable or R2 change.

1. Back up: the read-only JSON snapshot into `../rawda-backups/<day>-before-dues-apply`.
2. Read-only precheck (`checks-12c2.cjs precheck`, counts and keys only). Expect: 42 applied,
   the last one `20261217180000_funds`, none unfinished; 203 role permissions; the 3
   treasurers' descriptions as 12c1 shipped them; none of the dues' tables; 118 tables with
   RLS; 141 `rf_*` triggers; every `rf_*` function naming its schema.
3. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`.
4. Check (`checks-12c2.cjs verify`): no drift; 43 applied; 203 role permissions, unchanged; the
   3 new descriptions; the 8 tables, empty; 126 tables with RLS; 154 `rf_*` triggers; every
   `rf_*` function naming its schema; the other tables' contents identical to the snapshot but
   for the 3 descriptions (`compare-12c2.cjs`).
5. Merge to `main` (Vercel deploys it; read the commit's status on GitHub).
6. Smoke test, signed out: `mis…/admin/funds/troop/dues` and `mis…/admin/funds/troop/transfer`
   go to the sign-in page. Signed in as the troop leader: «الاشتراكات» on the troop's fund,
   with no plan yet; «الإخوة في الفوج» in a member's file. The first plan is the troop
   treasurer's, and the siblings are the troop secretary's to link.

Rollback (rehearsed), in one transaction: `rollback-dues.sql`, kept with the snapshot in
`../rawda-backups/2026-12-17-before-dues`. While no plan, no handover and no sibling link
exists, it gives the descriptions back and drops the triggers, the functions, the eight tables
and the two enums. Once one exists it refuses, and changes nothing: fix forward instead. Then
promote the previous deployment on Vercel at once: the 12c2 code doesn't run without the
migration.

**Rehearsal, 2026-12-17.** On local copies: production's 42 migrations, then a read-only
snapshot of production taken that day (`../rawda-backups/2026-12-17-before-dues`, 3287 rows in
117 tables):
- the precheck and the verify scripts passed; no drift; 252 lines of the schema differ, all
  the dues' and the siblings'; of the rows, only the 3 descriptions in `Role` changed;
- the rollback, on a second copy, gave back the schema, the migrations and every row identical;
  re-applied without error;
- through the new code, with made-up people: a unit's grid of its 4 members over 12 months, the
  unit collecting for the troop; one collection of 4 payments, one entry of 20 USD, corrected
  only through its payments; the unit's leader collecting nothing; a payment cancelled, the
  rest recorded again (15 USD) and the first entry cancelled; a member exempted by half owing
  half of November; the troop's treasurer with a handover to receive (0 → 1), received in the
  troop's book, nothing left to hand over; a treasurer linking no siblings; four siblings
  linked by the troop's secretary under a rate as the circular, the unit's leader first as a
  council member, then the oldest, the youngest fourth; their October 10 USD each and the
  fourth exempt; collected as one entry of 30 USD with the standings `c1, e2, e3`, accepted by
  the database; nothing collected from the fourth;
- on that used copy, the rollback refused («The dues or the siblings are in use»).
The copies were deleted afterwards.

Checked before merging, 2026-12-17:
- 258 unit tests (17 new) and 318 integration tests (15 new). One full run failed one test
  of the offices once (`offices.int.ts`, an account linked after the appointment); it passed
  alone and in a full run again. Earlier tests changed with it:
  the home page's count of funds now carries the handovers to receive (`funds.int.ts`), the
  dues' and the handover's paths in the middleware (`middleware.test.ts`). Typecheck, lint,
  the production build.
- The built app ran locally on made-up data, with a stand-in for R2, in a browser, as four
  people and signed out (94 checks): a troop's plan collected by the units, its grid ticked
  and recorded, a payment cancelled and the rest recorded again, a member exempted by half,
  the handover prefilled with what is left, waiting in the troop's book and on the troop
  treasurer's home page, received; the unit's leader reading the grid without boxes, without
  cancelling and without the exemption's note; the troop's secretary finding a member's
  brother by name and linking him, the search then saying he is one; a plan as the circular,
  its options listed and the new rate's form starting from them; the grid naming each
  standing («عنصر، أوّل الإخوة», «عنصر، الأخ الثاني»), the first brother owing 15 and the
  second 10, collected; the member's page with the standing; the pages at a computer's and a
  phone's width.

**Done on production, 2026-12-17**, with the user's approval ("go ahead, apply the migration
20261218120000_dues, merge and push"), the migration first:
- backup `../rawda-backups/2026-12-17-before-dues-apply` (read-only, 118 tables, 3329 rows with
  the migrations' own: the same counts as the rehearsal's snapshot, so nothing had changed
  since; with the rollback, the checks and the compare); precheck all as expected; applied at
  18:50 UTC; verify all OK (43 applied, the 8 tables empty, 126 tables with RLS, 154 `rf_*`
  triggers), no drift; compared with the backup: 3 descriptions in `Role`, the migration's own
  entry, every other table identical;
- then merged to `main` (`f8aa130`, which also carried 12c1's record), pushed at 18:51 UTC,
  deployed by 18:54 UTC; signed out, `mis…/admin/funds/troop/dues`,
  `mis…/admin/funds/troop/transfer` and a member's file go to the sign-in page.
The first plan is the troop treasurer's, and the siblings are the troop secretary's to link.

### Applying increment 12d: the stores

One migration, `20261219120000_equipment` (06 D124). It adds:
- six tables (`EquipmentItem`, `EquipmentMovement`, `EquipmentLoan`, `EquipmentLoanItem`,
  `EquipmentStocktake`, `EquipmentStocktakeLine`), empty, five enums, their guards and the
  functions that count what a line holds (9 `rf_*` triggers, 12 `rf_equipment_*` functions);
- three permissions, `equipment.read`, `equipment.oversee` and `equipment.manage`: 13 rows of
  `RolePermission` for the troop's leader and deputy, the units' and the groups' leaders and the
  three equipment officers, each logged in `AuditLog` (one row per role, ids `audit_d124_…`);
- six roles' descriptions rewritten (the troop's leader, the unit's and the group's leader, the
  three equipment officers), where they still read as shipped.

Nothing that exists changes otherwise. Apply the migration first, then merge: the running
release reads none of the new tables, and the new permissions mean nothing to it. No setting,
variable or R2 change. The one equipment officer's grant on production today, the troop's,
given by hand, keeps the troop's store from the migration on.

1. Back up: the read-only JSON snapshot into `../rawda-backups/<day>-before-equipment-apply`,
   with `rollback-equipment.sql`, `checks-12d.cjs` and `compare-12d.cjs`.
2. Read-only precheck (`checks-12d.cjs precheck`, counts and keys only). Expect: 43 applied,
   the last one `20261218120000_dues`, none unfinished; 203 role permissions, none of
   equipment; the 6 descriptions as shipped; none of the stores' tables; no office option of
   equipment; 126 tables with RLS; 154 `rf_*` triggers; every `rf_*` function naming its
   schema.
3. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`.
4. Check (`checks-12d.cjs verify`): no drift; 44 applied; 216 role permissions, 13 of them of
   equipment, logged in 7 rows; the 6 new descriptions; the 6 tables, empty; 132 tables with
   RLS; 163 `rf_*` triggers; every `rf_*` function naming its schema; the other tables'
   contents identical to the snapshot but for `Role`, `RolePermission` and `AuditLog`
   (`compare-12d.cjs`).
5. Merge to `main` (Vercel deploys it; read the commit's status on GitHub).
6. Smoke test, signed out: `mis…/admin/equipment` and `mis…/admin/equipment/troop` go to the
   sign-in page. Signed in as the troop leader: «التجهيزات» in the menu, the stores listed,
   empty, read only. The first lines are the equipment officers' to record.

Rollback (rehearsed), in one transaction: `rollback-equipment.sql`, kept with the snapshot.
While no store holds a line, a loan or a stocktake, it takes the three permissions away from
every role and option (logged), gives the descriptions back and drops the six tables, their
functions and the five enums. Once one exists it refuses, and changes nothing: fix forward
instead. Then promote the previous deployment on Vercel at once: the 12d code doesn't run
without the migration.

**Rehearsal, 2026-12-17, run again on 2026-12-18 with the same results.** On local copies:
production's 43 migrations, then a read-only snapshot of production taken on 2026-12-17
(`../rawda-backups/2026-12-17-before-equipment`, 3287 rows in 125 tables):
- the precheck and the verify scripts passed; no drift; 217 lines of the schema differ, all
  the stores'; of the rows, only `AuditLog` (the 7 grants logged), `Role` (the 6
  descriptions) and `RolePermission` (13 new) changed;
- the rollback, on a second copy, gave back the schema and the migrations identical, and every
  row but `AuditLog`'s, which keeps the 7 grants and the 7 removals logged; re-applied without
  error;
- through the new code, with made-up people: production's troop equipment officer's grant
  keeping the troop's store; the troop's first line numbered 25, going on from a paper
  register; 3 of its 8 tents moved to a unit's store, a line numbered 1 there; 1 changed
  condition; the unit's leader keeping nothing, the troop's keeper only reading the unit's
  store, the unit's treasurer reading none, the unit's leader reading it; a loan to a member
  of the unit, overdue on the keeper's home page; returned 1 of 2, worse, a line of its own
  and one lost; a stocktake of the 2 lines, its report with the loan and the movement; a
  second the same day refused; 6 rows logged (one line, two movements, a loan, a return, a
  stocktake), none with a name;
- on that used copy, the rollback refused («The stores are in use»).
The copies were deleted afterwards.

Checked before merging, 2026-12-17:
- 265 unit tests (7 new) and 331 integration tests (13 new). Earlier tests changed with it:
  since the equipment officers keep a store no leader keeps, the offices' tests use another
  office where an appointment's access had to go live at once (a council member, an
  assistant, an office the troop added), and a unit's equipment officer appointed by its
  leader now waits like its treasurer (`offices.int.ts`); the roles' permission lists
  (`authorization.int.ts`); the workspace's sections (`portal.int.ts`). Typecheck, lint, the
  production build.
- The built app ran locally on made-up data, in a browser, as five people (81 checks): a
  unit's equipment officer recording two lines (the first going on from 41), two tents changing
  condition, one moved to a group's store and a rope lost; a loan to a member of the unit,
  overdue, and one to another troop by name; the overdue loans on the home page; the return
  with a rope lost and the tents back worse; a stocktake with one tent missing and the ropes
  found in another condition, its report printed, no second that day, and nothing before it
  cancellable; the group's officer seeing the moved tent and not the unit's store; the troop's
  officer reading every store and keeping none of them; the unit's leader reading the unit's
  store only, the borrower without a link to their file; a treasurer with no store. The pages
  at a computer's and a phone's width.

**Done on production, 2026-12-18**, with the user's approval ("go ahead, apply the migration
20261219120000_equipment, merge and push"), the migration first:
- backup `../rawda-backups/2026-12-18-before-equipment-apply` (read-only, 126 tables, 3330 rows
  with the migrations' own: the same counts as the rehearsal's snapshot, so nothing had changed
  since; with the rollback, the checks and the compare); precheck all as expected (one equipment
  officer's grant, the troop's, given by hand; no current equipment officer's appointment);
  applied at 14:23 UTC; verify all OK (44 applied, 216 role permissions with 13 of equipment,
  logged in 7 rows, the 6 tables empty, 132 tables with RLS, 163 `rf_*` triggers), no drift;
  compared with the backup: `AuditLog` +7, `Role` 6 descriptions, `RolePermission` +13, the
  migration's own entry, every other table identical;
- then merged to `main` (`c56381d`, which also carried 12c2's record), pushed at 14:25 UTC.
  **Vercel's deployment of it failed** about three minutes later; its log couldn't be read from
  here, a clean clone of that commit installed and built without error, and Vercel's status
  page was green. The old release ran on the new schema meanwhile. An empty commit
  (`3a2c5a6`), pushed with the user's approval at 14:34 UTC, was deployed at 14:39 UTC;
- signed out, `mis…/admin/equipment`, `mis…/admin/equipment/troop` and its stocktakes go to the
  sign-in page, `www…/admin/equipment` goes to `mis…`, the home page answers.
The first lines are the equipment officers' to record; a leader's appointment of one waits for
the system administrator's confirmation.

### Applying increment 13a: the official form as the troop names it

One migration, `20261220120000_form_core_fields` (06 D125, 13 §1). No table, no column, no
row: it adds
- `rf_core_field_hideable(key)`, the 14 official fields that may be hidden (the code's list;
  a test compares them);
- a guard on `SectionVersion`, `rf_section_version_guard`: an official section's version stays
  enabled;

and replaces two functions:
- `rf_field_version_guard()`: an official field's version may be disabled when its key is one
  of the 14 (before: never);
- `rf_member_verified_guard()`: a file becomes VERIFIED when every section the published
  version asks a field in is verified (before: every enabled section).

Nothing that exists changes. Version 1, the one published, asks a field in each of its 9
sections and hides none, so both rules read it as before. Apply the migration first, then
merge: the running release never disables an official field or section (its service refuses
it), and counts the same 9 sections. No setting, variable or R2 change.

1. Back up: the read-only JSON snapshot into `../rawda-backups/<day>-before-form-core-apply`,
   with `rollback-form-core.sql`, `checks-13a.cjs` and `compare-13a.cjs`.
2. Read-only precheck (`checks-13a.cjs precheck`, counts and keys only). Expect: 44 applied,
   the last one `20261219120000_equipment`, none unfinished; one version, PUBLISHED; 39
   official fields, the 14 among them; none hidden and no official section disabled in any
   version; 13a's functions and trigger not there; the verified-file guard 4d's; every `rf_*`
   function naming its schema.
3. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`.
4. Check (`checks-13a.cjs verify`): no drift; 45 applied; 13a's functions and trigger there;
   the database lets hide 14 official fields; the field versions' guard keeps 5b's rules; the
   verified-file guard counts the sections with an asked field; every `rf_*` function naming
   its schema. `compare-13a.cjs`: every table identical to the snapshot but
   `_prisma_migrations` (+1); 132 tables, all with RLS; 164 `rf_*` triggers.
5. Merge to `main` (Vercel deploys it; read the commit's status on GitHub).
6. Smoke test, signed out: `mis…/admin/profile-config` goes to the sign-in page. Signed in as
   the system administrator: «استمارة الملف» lists the official fields; each «تعديل» holds the
   name, the English name, the help and the order, and for the 14 «يُطلب في الاستمارة». No
   draft is started: the troop's names and choices are the troop's to make, and nothing on
   the members' pages changes until a draft is published.

Rollback (rehearsed), in one transaction: `rollback-form-core.sql`, kept with the snapshot.
While no configuration (draft or published) hides an official field, it gives back both
guards as they were, drops the sections' guard and the list, and removes the migration's
entry; names and orders need nothing (the columns were always there). Once a configuration
hides one, it refuses and changes nothing: fix forward instead. Then promote the previous
deployment on Vercel at once, to keep the code and the database in step (the 13a code
without the migration couldn't hide a field: the old guard refuses it).

**Rehearsal, 2026-12-18.** On local copies: production's 44 migrations, then a read-only
snapshot of production taken that day (`../rawda-backups/2026-12-18-before-form-core`, 3307
rows in 131 tables):
- the precheck and the verify scripts passed; no drift; 9 lines of the schema differ (the
  two new functions, the trigger on insert and on update, the two replaced functions, the
  migration's entry); no table's rows changed;
- the rollback, on a second copy, gave back the schema and the migrations identical, and every
  row; re-applied without error;
- through the new code, with production's two members: no draft at first; gender refused, an
  official section's disabling refused; a draft renaming place of birth and the education
  section, moving them, and hiding place of birth, languages and «هل يعمل حاليًا؟» (the
  current job with it): no problem, the 4 fields listed as no longer asked, none with a
  value; version 2 published; on each member's pages the new name, order and section, place
  of birth no longer required, a value sent for it ignored. Then hobbies hidden too
  (version 3): «general» left each member's verification (6 sections listed for the system
  administrator, who reads no health: employment was empty too), the files' statuses
  unchanged (one sent, one draft); asked again (version 4): back. The members' rows
  unchanged; 12 configuration entries logged, keys only;
- on that used copy, the rollback refused («An official field is hidden in a configuration»).
The copies were deleted afterwards.

Checked before merging, 2026-12-18:
- 268 unit tests (3 new) and 336 integration tests (5 new). An earlier test changed with it:
  what an official field may change (`config.int.ts`: gender can't be hidden, in the service
  and in the database; the e-mail's sensitivity stays; the full name stays asked). Typecheck,
  lint, the production build.
- The built app ran locally on made-up data, in a browser, as three people (24 checks): a
  published version renaming place of birth (moved before the date of birth), the chronic
  diseases question (moved between the regular medicines and the drug allergies), the
  degrees (after the courses), the education section (after employment) and the general
  section («اهتمامات»), with the e-mail and languages hidden. The profile with «محلّ الولادة»
  first and the e-mail «(لم يعد يُطلب)» with its value and no input; the scouting page with
  «درجات كشفية» after the courses and the general part with hobbies only; verification
  without the e-mail; the health form (the troop secretary) with the renamed question in its
  place; حسابي (a member) with the same names; the builder's forms (a hidden field badged
  «لا يُطلب», without «مطلوب») and the review of a draft hiding marital status. The pages at a
  computer's and a phone's width.

**Done on production, 2026-12-18**, with the user's approval ("go ahead, apply the migration
20261220120000_form_core_fields, merge and push"), the migration first:
- backup `../rawda-backups/2026-12-18-before-form-core-apply` (read-only, 132 tables, 3351 rows
  with the migrations' own: the rehearsal snapshot's counts, so nothing had changed since; with
  the rollback, the checks and the compare); precheck all as expected; applied at 18:12 UTC;
  verify all OK (45 applied, 14 official fields the database lets hide, none hidden, both
  guards 13a's), no drift; compared with the backup: only the migration's own entry, every
  other table identical; 132 tables with RLS, 164 `rf_*` triggers;
- then merged to `main` (`68013e7`, which also carried the 13 design and 12d's record), pushed
  at 18:14 UTC, deployed by Vercel at 18:17 UTC;
- signed out, `mis…/admin/profile-config` and its review page go to the sign-in page,
  `www…/admin/profile-config` goes to `mis…`, the home page answers.
No draft was started: the names, the order and what to hide are the troop's to choose.

### Applying increment 13b: forms and default values

One migration, `20261221120000_field_defaults` (06 D125, 13 §2). No table, no row: it adds
- the column `FieldVersion.defaultValue`, empty (text, nullable);

replaces one function:
- `rf_field_version_guard()`: 13a's rules, and a default only on a custom field that is not a
  file, in its type's format (a number, a date, YES or NO, the field's own choices);

and widens one check:
- `MemberFieldResponse_key`: an explicit answer may be recorded on the troop's own fields,
  whose keys hold digits and underscores (4c's check refused them).

Nothing that exists changes. Version 1, the one published, has no default. Apply the
migration first, then merge: the running release (13a) never writes the new column (its drafts
copy the columns it knows, the new one stays empty) and the wider check refuses nothing it
accepted; the 13b code reads the column. No setting, variable or R2 change.

1. Back up: the read-only JSON snapshot into `../rawda-backups/<day>-before-field-defaults-apply`,
   with `rollback-field-defaults.sql`, `checks-13b.cjs` and `compare-13b.cjs`.
2. Read-only precheck (`checks-13b.cjs precheck`, counts and keys only). Expect: 45 applied,
   the last one `20261220120000_form_core_fields`, none unfinished; one version, PUBLISHED;
   the column not there; the field versions' guard 13a's, without a default rule; the
   explicit answers' key check 4c's, no answer on a key it refuses; every `rf_*` function
   naming its schema.
3. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`.
4. Check (`checks-13b.cjs verify`): no drift; 46 applied; the column there, no default; the
   guard checks defaults and keeps 13a's rules; the key check widened; every `rf_*` function
   naming its schema. `compare-13b.cjs`: every table identical to the snapshot but
   `_prisma_migrations` (+1); 132 tables, all with RLS; 164 `rf_*` triggers.
5. Merge to `main` (Vercel deploys it; read the commit's status on GitHub).
6. Smoke test, signed out: `mis…/admin/profile-config` and `mis…/admin/me` go to the sign-in
   page. No draft is started: which field has a default is the troop's to choose.

Rollback (rehearsed), in one transaction: `rollback-field-defaults.sql`, kept with the snapshot.
While no configuration (draft or published) gives a field a default and no explicit answer is
recorded on a key 4c's check refuses, it gives back the guard as 13a left it and 4c's check,
drops the empty column and removes the migration's entry. Otherwise it refuses and changes
nothing: fix forward instead. A default saved into a member's file is a value like any other
and stays. Then promote the previous deployment (13a) on Vercel at once: the 13b code reads the
column.

**Rehearsal, 2026-12-18.** On local copies: production's 45 migrations, then a read-only
snapshot of production taken that day (`../rawda-backups/2026-12-18-before-field-defaults`,
3307 rows in 131 tables):
- the precheck and the verify scripts passed; no drift; 6 lines of the schema differ (the
  column, the key check and the guard before and after, the migration's entry); no table's
  rows changed;
- the rollback, on a second copy, gave back the schema and the migrations identical, and every
  row; re-applied without error;
- through the new code, with production's two members: no draft at first; a draft with a
  section of the troop's own, a yes-no question defaulting to «نعم» and a text field shown
  when it is yes; «غير معروف» refused as a default, a default on an official field refused;
  no problem; published with its default; the values, the explicit answers and the members
  unchanged by publishing (0, 0, 2); a member's form starts with the default, not stored; the
  condition sent to the browser; حسابي of the account linked to a member: the section, read
  only, no default; nothing written in any file;
- on that used copy, the rollback refused («A configuration gives a field a default value»).
The copies were deleted afterwards.

Checked before merging, 2026-12-18:
- 270 unit tests (2 new) and 339 integration tests (3 new). One full run had a failure in
  `offices.int.ts` (an account unlinked just after it was linked), which 13b doesn't touch;
  it passed alone and on the next full run. Typecheck, lint, the production build.
- The built app ran locally on made-up data, in a browser, as two people (22 checks): a
  published section «النادي» with «في النادي؟» (default «نعم»), «اسم النادي» shown when it is yes
  (default «نادي الفوج»), a number (3) and colours (red). For a member with nothing stored: the
  read-only list shows no default; the form opens with the defaults and «قيمة مقترحة»;
  answering «لا» hides the club's name at once (disabled, not sent), «نعم» brings it back;
  saved with «لا»: «لا», 3 and red stored, no club name, and the hint gone. The builder's form
  of the yes-no question with «نعم» chosen, none on an official field, the badge; the preview
  with the defaults. حسابي of a member with values: «معلومات إضافية» with the member's values,
  a field without one «—», not its default, and no input. The pages at a computer's and a
  phone's width.

**Done on production, 2026-12-18**, with the user's approval ("go ahead, apply the migration
20261221120000_field_defaults, merge and push"), the migration first:
- backup `../rawda-backups/2026-12-18-before-field-defaults-apply` (read-only, 132 tables, 3352
  rows with the migrations' own: the rehearsal snapshot's, so nothing had changed since; with
  the rollback, the checks and the compare); precheck all as expected; applied at 18:59 UTC;
  verify all OK (46 applied, the column there with no default, the guard checking defaults
  and keeping 13a's rules, the key check widened), no drift; compared with the backup: only
  the migration's own entry, every other table identical; 132 tables with RLS, 164 `rf_*`
  triggers;
- then merged to `main` (`d59fa30`, which also carried 13a's record), pushed at 19:00 UTC,
  deployed by Vercel at 19:03 UTC;
- signed out, `mis…/admin/profile-config`, its preview and `mis…/admin/me` go to the sign-in
  page, `www…/admin/me` goes to `mis…`, the home page answers.
No draft was started: which field has a default is the troop's to choose.

### Applying increment 13c: sections and fields per member category

One migration, `20261222120000_form_categories` (06 D125, 13 §3). No row: it adds
- the enum `FormCategoryKind` (STAGE, LEADERS) and the table `FormCategory`, empty: the
  categories a section or a field is asked of, in one configuration version; its checks (one
  section or one field, a stage exactly for a stage's, once each), its foreign keys (the
  version's cascade, the others restrict), row level security;
- `rf_form_category_guard()` (only the troop's own sections, employment, leadership and general,
  and custom fields, of that version) and `rf_config_row_guard` on the table (frozen once
  published);
- `rf_section_limitable(key)`, `rf_member_stage(member)`, `rf_member_is_leader(member)` (a
  leadership position of the troop or of a unit held today, Beirut's day, the senior patrol
  leader's excepted) and `rf_form_category_holds(…)`;

and replaces one function:
- `rf_member_verified_guard()`: a file becomes VERIFIED when every section asked of its member
  is (in their categories, and asking them at least one field in theirs).

Nothing that exists changes. No version limits anything, so every section and field is asked of
every member as before, and the replaced guard counts the same sections as 13a's. Apply the
migration first, then merge: the running release (13b) never writes the new table (its drafts
copy the tables it knows; the new one stays empty); the 13c code reads it. No setting, variable
or R2 change.

1. Back up: the read-only JSON snapshot into `../rawda-backups/<day>-before-form-categories-apply`,
   with `rollback-form-categories.sql`, `checks-13c.cjs` and `compare-13c.cjs`.
2. Read-only precheck (`checks-13c.cjs precheck`, counts and keys only). Expect: 46 applied,
   the last one `20261221120000_field_defaults`, none unfinished; one version, PUBLISHED; the
   files by status; the members by their current unit's stage, none in two units; the leaders
   today and the senior patrol leader's position there; the table and its functions not
   there; the verified guard 13a's; every `rf_*` function naming its schema.
3. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`.
4. Check (`checks-13c.cjs verify`): no drift; 47 applied; the table there with no row, RLS on,
   its two triggers; its five functions; the verified guard counting the sections asked of
   the member; `rf_member_stage` and `rf_member_is_leader` agreeing with the plain counts of the
   precheck; the official sections that may be limited: employment, general, leadership.
   `compare-13c.cjs`: every table identical to the snapshot but `_prisma_migrations` (+1);
   133 tables, all with RLS; 166 `rf_*` triggers.
5. Merge to `main` (Vercel deploys it; read the commit's status on GitHub).
6. Smoke test, signed out: `mis…/admin/profile-config`, its preview and `mis…/admin/me` go to
   the sign-in page. No draft is started: which section or field is limited is the troop's to
   choose.

Rollback (rehearsed), in one transaction: `rollback-form-categories.sql`, kept with the
snapshot. While no configuration (draft or published) limits a section or a field, it gives
back the verified guard as 13a left it, drops the functions, the table and the enum, and
removes the migration's entry. Otherwise it refuses and changes nothing: fix forward instead.
Members' data are never touched: categories only decide what a form asks. Then promote the
previous deployment (13b) on Vercel at once: the 13c code reads the table.

**Rehearsal, 2026-12-18.** On local copies: production's 46 migrations, then a read-only
snapshot of production taken that day (`../rawda-backups/2026-12-18-before-form-categories`,
3307 rows in 131 tables):
- the precheck and the verify scripts passed; no drift; 31 lines of the schema differ (the
  enum, the table with its checks, index, keys, triggers and RLS, the five functions, the guard
  before and after, the migration's entry); no table's rows changed;
- the rollback, on a second copy, gave back the schema and the migrations identical, and every
  row; re-applied without error;
- through the new code, with production's two members (one in a unit of the advanced stage,
  one without a unit; no leader today): the code and the database read every member's
  categories the same; no draft at first; a draft with a section of the troop's own limited to
  the rovers and the leadership section to leaders; the personal section refused; no problem;
  published with its categories; the values, explicit answers, members, wood badges, positions
  outside the troop and languages unchanged (0, 0, 2, 0, 0, 0), and the files' statuses (one
  draft, one pending); every member's sections to review following their categories; the
  section not on the page of a member outside the rovers; nothing written in any file;
- on that used copy, the rollback refused («A configuration limits a section or a field to
  categories»).
The copies were deleted afterwards.

Checked before merging, 2026-12-18:
- 272 unit tests (2 new) and 343 integration tests (4 new). Typecheck, lint, the production
  build.
- The built app ran locally on made-up data, in a browser, as two people (18 checks): the
  section «النادي» limited to the cubs, its «عدد الإخوة» and the leadership section to leaders.
  The builder: the badges «يُطلب من: …», «من يُطلب منه» on «النادي», employment, general and
  leadership only (not on personal or health), the editor with the cubs ticked among the four
  stages, a stage added and saved; the preview naming the categories. A cub who doesn't lead:
  «عدد الإخوة» shown read only, marked «(لم يعد يُطلب)», and not in the form. A scout holding an
  office: «النادي» explained as not asked of him, his values shown, no form; no leadership part
  on his scouting page, nor on the cubs' «كا»'s; the scouts' unit leader has it, with its
  forms; neither «النادي» nor leadership on the scout's verification page, leadership on the
  leader's; his حسابي without «النادي». The pages at a computer's and a phone's width.

**Done on production, 2026-12-19**, with the user's approval ("yes go ahead", to applying
the migration 20261222120000_form_categories, then merging and pushing), the migration first:
- backup `../rawda-backups/2026-12-19-before-form-categories-apply` (read-only, 132 tables, 3353
  rows with the migrations' own: the rehearsal snapshot's, so nothing had changed since; with
  the rollback, the checks and the compare); precheck all as expected (46 applied; one draft
  file and one pending; one member in a unit of the advanced stage, one without a unit; no
  leader today); applied at 10:13 UTC; verify all OK (47 applied, the table there with no row,
  RLS on, its two triggers and five functions, the verified guard counting the sections asked
  of the member, the database's reading of the categories matching the plain counts), no
  drift; compared with the backup: only the migration's own entry, every other table
  identical; 133 tables with RLS, 166 `rf_*` triggers;
- then merged to `main` (`9957f79`, which also carried 13b's record), pushed at 10:15 UTC,
  deployed by Vercel at 10:18 UTC;
- signed out, `mis…/admin/profile-config`, its preview and `mis…/admin/me` go to the sign-in
  page, `www…/admin/me` goes to `mis…`, the home page answers.
No draft was started: which section or field is limited is the troop's to choose.

### Applying increment 13d: changing a field's type, and what changed

One migration, `20261223120000_field_conversion` (06 D125, 13 §4.1). No row is written. It
adds:
- the nullable column `FieldDefinition.convertedFromId`: the field a new one replaces with
  another type;
- its index and its foreign key (restrict on delete and on update).

It replaces one function:
- `rf_field_definition_guard()`: 5b's rules, plus two. The link is set when the field is
  made and never changes. It is allowed only between two custom fields, neither a file, of
  different types, in the same section, outside the health section, the new one at least as
  sensitive by its floor.

Nothing that exists changes: every field's link is empty. Apply the migration first, then
merge: the running release (13c) never reads or writes the column, and the 13d code reads
it. No setting, variable or R2 change.

1. Back up: the read-only JSON snapshot into
   `../rawda-backups/<day>-before-field-conversion-apply`, with
   `rollback-field-conversion.sql`, `checks-13d.cjs` and `compare-13d.cjs`.
2. Read-only precheck (`checks-13d.cjs precheck`, counts and keys only). Expect:
   - 47 applied, the last one `20261222120000_form_categories`, none unfinished;
   - one version, PUBLISHED;
   - the fields: 39 official, none of the troop's own; no custom value nor explicit answer;
   - the column not there, the field guard 5b's;
   - every `rf_*` function naming its schema.
3. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`.
4. Check (`checks-13d.cjs verify`):
   - no drift; 48 applied;
   - the column there, nullable, with its index and foreign key;
   - the field guard fixing the link and holding its rules;
   - no field replacing another.

   Then `compare-13d.cjs`: every table identical to the snapshot but `_prisma_migrations`
   (+1); 133 tables, all with RLS; 166 `rf_*` triggers.
5. Merge to `main` (Vercel deploys it; read the commit's status on GitHub).
6. Smoke test, signed out: `mis…/admin/profile-config`, its preview and `mis…/admin/me` go to
   the sign-in page. No draft is started: production has no field of the troop's own to
   convert.

Rollback (rehearsed), in one transaction: `rollback-field-conversion.sql`, kept with the
snapshot. While no field replaces another (in a draft or published), it:
- gives back the field guard as 5b left it;
- drops the foreign key, the index and the column;
- removes the migration's entry.

Otherwise it refuses and changes nothing: fix forward instead. Members' data are never
touched, since the column only links two fields of the form. Then promote the previous
deployment (13c) on Vercel at once, because the 13d code reads the column.

**Rehearsal, 2026-12-19.** On local copies: production's 47 migrations, then a read-only
snapshot of production taken that day (`../rawda-backups/2026-12-19-before-field-conversion`,
3354 rows in 133 tables with the migrations' own):
- the precheck and the verify scripts passed; no drift; 6 lines of the schema differ (the
  column, its index and key, the guard before and after, the migration's entry); no table's
  rows changed;
- the rollback, on a second copy, gave back the schema, the migrations and every row
  identical; re-applied without error;
- the new code ran on the copy with production's two members plus four made up there:
  - a draft added a section with two text fields, published; values given to the six,
    including «١٥», «حوالي ٣», «12.0» and one explicit answer;
  - the preview: 6 members, 1 value not converting;
  - a draft turned one field into a whole number and the other into a single choice; no
    problem; its changes named the two replacements; published;
  - the transfer moved 4 values and the explicit answer, and left «حوالي ٣»; the choice
    moved 5; run again, it moved nothing; «12» and «12.0» both became 12; the old field
    kept its 5 values;
  - the version's changes against the one before; 2 fields replacing another; the members,
    languages and documents unchanged; the sent file still pending;
- on that used copy, the rollback refused («A field replaces another with a new type»).

The copies were deleted afterwards.

Checked before merging, 2026-12-19:
- 281 unit tests (9 new) and 348 integration tests (5 new); typecheck, lint, the production
  build.
- The built app ran locally on made-up data, in a browser, as two people (27 checks), with a
  text field of «النادي» holding dates as people type them:
  - the builder: «تغيير النوع» on the troop's fields only, «ما الذي تغيّر» in the history;
  - the wizard: «12/3/2015» read as 12 آذار 2015, «١/٩/٢٠٢٠» as 1 أيلول 2020, «أوائل 2014»
    shown as not converting; the new date field made, the builder showing «بدل …» and
    «حلّ محلّه …»;
  - a text field previewed as a single choice, with its options from the values;
  - the publish page naming the replacement, with no problem, then published;
  - «نقل القيم»: 2 to move and 1 by hand, linked to the member's page; after the move,
    nothing left, 2 filled; the member's page with the new date and the old text kept;
  - the version's changes, and version 1 with nothing before it;
  - someone without the form's rights refused on the three new pages, with nothing shown;
  - the pages at a computer's and a phone's width.

**Done on production, 2026-12-19**, with the user's approval ("yes go ahead", to backing up
production, applying the migration 20261223120000_field_conversion, then merging and pushing),
the migration first:
- backup `../rawda-backups/2026-12-19-before-field-conversion-apply` (read-only, 133 tables, 3364
  rows with the migrations' own; since the rehearsal's snapshot only audit entries and rate
  limits had changed; with the rollback, the checks and the compare);
- precheck all as expected (47 applied; one version, published; 39 official fields, none of the
  troop's own; no custom value nor explicit answer);
- applied at 19:55 UTC; verify all OK (48 applied; the column there, nullable, with its index
  and foreign key; the field guard fixing the link and holding its rules; no field replacing
  another); no drift;
- compared with the backup: only the migration's own entry, every other table identical; 133
  tables with RLS, 166 `rf_*` triggers;
- then merged to `main` (`7674264`, which also carried 13c's record), pushed at 19:57 UTC,
  deployed by Vercel at 20:00 UTC;
- signed out, `mis…/admin/profile-config`, the three new pages (a type change, a transfer, a
  version's changes) and `mis…/admin/me` go to the sign-in page; `www…/admin/me` goes to
  `mis…`; the home page answers.

No draft was started: production has no field of the troop's own to convert.

### Applying increment 14a: who does what

One migration, `20261224120000_roles_review` (06 D126–D131). No table or column changes. It:
- gives the troop leader's role by hand, for the whole troop, to whoever holds the system
  administrator's role and lacks it (production: nobody, its one holder has it already);
- replaces `rf_keep_one_system_admin()`: at least one active account keeps an "all
  permissions" grant or the troop leader's role given by hand, for the troop;
- revokes the system administrator's grants, with a reason, and retires the role, renamed
  «كلّ الصلاحيات (أُلغي)»;
- adds 16 role permissions (the troop leader `roles.grant.health`; the troop secretary
  `users.manage`, `attendance.record`; a unit's leader `groups.manage`, `funds.oversee`,
  `equipment.oversee`, `members.export`; a unit's secretary `placement.manage`,
  `members.export`, `reports.view`, `dashboard.view`; a group's leader `members.export`,
  `reports.view`; a group's secretary those three);
- deletes the offices' `site.content` options (production: none) and replaces the
  `OfficeOption_never` check: `users.manage` leaves it, `site.content` enters it;
- updates six roles' descriptions where they still read as shipped.

Every change is in the log. Apply the migration first, then merge: the running release
(13d) keeps working with it; until the merge the former administrator, now only the troop
leader, gives only what they hold, as 13d's rule says. No setting, variable or R2 change.

1. Back up: the read-only JSON snapshot into
   `../rawda-backups/<day>-before-roles-review-apply`, with `rollback-roles-review.sql` and
   `checks-14a.cjs`.
2. Read-only precheck (`checks-14a.cjs precheck`, counts and keys only). Expect: 48
   applied, the last `20261223120000_field_conversion`; 3 accounts, one system
   administrator, active, who also holds the troop leader's role by hand; no office option
   of the site or the accounts; none of the 16 permissions there; no health change
   request waiting.
3. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`.
4. Check (`checks-14a.cjs verify`): 49 applied; no live system administrator grant, the
   role retired and renamed; every former holder a troop leader by hand; the guard and the
   check replaced; the 16 permissions there; the log entries.
5. Merge to `main` (Vercel deploys it; read the commit's status on GitHub).
6. Smoke test, signed out: `mis…/admin/users`, `mis…/admin/offices` and `mis…/login` (the
   sign-in page's hint).

Rollback (rehearsed), in one transaction: `rollback-roles-review.sql`, kept with the
snapshot. It gives the system administrator's role back (name, description, not retired)
and new grants of it to whoever the migration took it from, puts the guard back, revokes
the troop leader's grants the migration gave, removes the 16 permissions (as its log
entries list them), puts back the check and any site option it deleted, the descriptions
where they still read as it left them, and removes the migration's entry. The record of
grants is never deleted, so the grants and the log keep both steps. It refuses, and
changes nothing, if an office was given the accounts since. Then promote the previous
deployment (13d) on Vercel.

**Rehearsal, 2026-12-21.** On local copies: production's 48 migrations, then a read-only
snapshot of production taken that day (`../rawda-backups/2026-12-21-before-roles-review`,
3320 rows in 132 tables, with the migrations' own besides):
- the precheck and the verify scripts passed; no drift; 5 lines of the schema differ (the
  check and the guard, before and after, and the migration's entry); rows changed only in
  `AuditLog` (538 to 546), `RolePermission` (216 to 232), `Role` and `RoleAssignment`;
- the rollback, on a second copy, gave back the schema and the migrations identical; only
  `AuditLog` and `RoleAssignment` differ, which keep both steps; the system administrator
  live again, the migration's troop leader grants revoked; re-applied without error;
- the new code ran on the copy: the troop leader gives any role but the health ones, sees
  the 8 offices and every screen, and the retired role listed as such; the troop secretary
  manages accounts; the last top account cannot be deactivated (`RF_LAST_SYSTEM_ADMIN`);
- with an office given the accounts on that copy, the rollback refused and changed nothing.

The copies were deleted afterwards.

Checked before merging, 2026-12-21:
- 281 unit tests and 348 integration tests, rewritten where the rules changed; typecheck,
  lint, the production build.
- The built app ran locally on made-up data, in a browser and by request:
  - sign-in: a wrong password and an unknown account each say what went wrong; the hint
    «دون RF» shown;
  - every page of the accounts, roles and offices as the troop leader; a troop secretary on
    accounts and roles (the offices refused, as meant); a unit's leader on its offices,
    funds and equipment; a group's leader on its offices and reports; a unit's secretary on
    the reports and the home page;
  - the roles page listing «كلّ الصلاحيات (أُلغي)»; the offices page's new wording; a unit's
    leader sees each office's own work ticked and locked (7 boxes), the rest free; at a
    computer's and a phone's width.

**Done on production, 2026-12-21**, with the user's approval ("go ahead, apply the migration
20261224120000_roles_review, merge and push"), the migration first:
- backup `../rawda-backups/2026-12-21-before-roles-review-apply` (read-only, 133 tables; with
  the rollback, the checks and the compare);
- precheck all as expected (48 applied; 3 accounts, all active; one system administrator,
  active, already the troop leader by hand; no office option of the site or the accounts;
  none of the 16 permissions; no health change request waiting);
- applied at 10:23 UTC; verify all OK (49 applied; no live system administrator grant, the
  role retired and renamed; its one former holder the troop leader by hand; the guard and
  the check replaced; the 16 permissions there; the log entries); no drift;
- compared with the backup: `AuditLog` 538 to 546, `Role` (7 rows: the retired role and six
  descriptions), `RoleAssignment` (the grant revoked), `RolePermission` 216 to 232, and the
  migration's entry; every other table identical; 133 tables with RLS, 166 `rf_*` triggers;
- then merged to `main` (`5eab601`, which also carried 13d's record), pushed at 10:24 UTC,
  deployed by Vercel at 10:26 UTC;
- signed out, `mis…/admin/users`, `mis…/admin/offices` and `mis…/admin/roles` go to the
  sign-in page; `mis…/login` answers, its hint «دون RF» in the page's code; the home page
  answers.

### Applying increment 14b: what is removed, and former members

One migration, `20261225120000_removals` (06 D132–D134). No table or column changes, and no
data is deleted but role permissions and offices' options. It:
- refuses (`RF_HEALTH_PROPOSAL_WAITING`), and changes nothing, while a unit secretary's
  health proposal waits;
- takes eight permissions off every role, one log entry per role: `members.health.read`,
  `members.health.write`, `members.health.propose`, `members.export.health`,
  `roles.grant.health`, `members.verify`, `documents.verify`, `documents.purge`;
- deletes any office's option for them, one log entry each (production: none);
- turns the units' secretaries' proposals off if they were on, logged (production: off);
- gives `members.former.read` to the unit leader's and the group leader's roles, logged;
- updates five roles' descriptions where they still read as 14a left them.

The reviews, the sections' and documents' states, the proposals kept and their history
stay. Apply the migration first, then merge: the running release (14a) keeps working with
it, but finds no role with the eight permissions, so in the minutes until the merge nobody
verifies, purges or opens health data.
No setting, variable or R2 change.

1. Back up: the read-only JSON snapshot into `../rawda-backups/<day>-before-removals-apply`,
   with `rollback-removals.sql`, `checks-14b.cjs` and `compare-14b.cjs`.
2. Read-only precheck (`checks-14b.cjs precheck`, counts and keys only). Expect: 49
   applied, the last `20261224120000_roles_review`; no proposal waiting or kept; the eight
   permissions on eight roles (17 rows), 8 live grants of those roles, no office option of
   them; the proposals off; `members.former.read` on no unit or group role; the five
   descriptions as 14a left them.
3. `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`.
4. Check (`checks-14b.cjs verify`): 50 applied; none of the eight on any role or office;
   `members.former.read` on the unit leader's and the group leader's roles; the log entries
   (`audit_d132_` 8, `audit_d133_` 2); what is kept unchanged. Then `compare-14b.cjs` with
   the snapshot.
5. Merge to `main` (Vercel deploys it; read the commit's status on GitHub).
6. Smoke test, signed out: `mis…/admin/members`, `mis…/admin/roles` and `mis…/login`.

Rollback (rehearsed), in one transaction: `rollback-removals.sql`, kept with the snapshot,
with the previous release's code (14a) promoted on Vercel first. It puts back exactly what
the migration's log entries list (the permissions in their roles, any office's option, the
setting if it was on), takes `members.former.read` off the two roles, puts back the
descriptions where they still read as the migration left them, logs each step and removes
the migration's entry. The log keeps both steps.

**Rehearsal, 2026-12-21.** On local copies: production's 49 migrations, then a read-only
snapshot of production taken that day (`../rawda-backups/2026-12-21-before-removals`, 3344
rows in 132 tables, with the migrations' own besides):
- the precheck and the verify scripts passed; no drift; one line of the schema differs (the
  migration's entry); rows changed only in `AuditLog` (546 to 556), `RolePermission` (232 to
  217: 17 taken off, 2 added) and `Role` (the descriptions);
- the rollback, on a second copy, gave back the schema and the migrations identical and the
  precheck's state; only `AuditLog` differs (566), which keeps both steps; re-applied
  without error;
- the new code ran on the copy, for each active account and member: the list and the file
  agree; nobody reads health without the file, through a departure only, or edits it apart
  from personal data; the members page, «السابقون» and the unanswered fields open;
- with a proposal waiting on a third copy, the migration refused (`RF_HEALTH_PROPOSAL_WAITING`)
  and every role kept its permissions.

The copies were deleted afterwards.

Checked before merging, 2026-12-21:
- 279 unit tests and 337 integration tests, new ones for health with the file, former
  members and the unanswered fields, the rest rewritten where the rules changed; typecheck,
  lint, the production build.
- The built app ran locally on made-up data (a member who stays, one who left a group, one
  moved to another unit with a reason, one who left the troop), by request:
  - a unit's leader: «السابقون» lists the moved and the withdrawn with when and why; their
    file, profile and record pages open with no form and no health tab; their health page
    is refused;
  - a group's leader: «السابقون» lists all three who left the group; a current member's
    health opens, read only;
  - a unit's secretary: health read only, no proposal; the troop secretary: the health
    edit, the documents with no «بانتظار التحقّق» and no deletion, «حقول مطلوبة بلا قيمة» on
    the personal data page; the verification, proposals and retention pages gone;
  - the troop leader: the roles page with no protected marks, the home page.

**Done on production, 2026-12-21**, with the user's approval ("go ahead, apply the migration
20261225120000_removals, merge and push"), the migration first:
- backup `../rawda-backups/2026-12-21-before-removals-apply` (read-only, 133 tables; with
  the rollback, the checks and the compare);
- precheck all as expected (49 applied; no proposal waiting or kept; the eight permissions
  on eight roles, 8 live grants of them, no office option; the proposals off;
  `members.former.read` on no unit or group role; the five descriptions as 14a left them);
- applied at 12:26 UTC; verify all OK (50 applied; none of the eight on any role or
  office; `members.former.read` on the unit leader's and the group leader's roles; the log
  entries, `audit_d132_` 8 and `audit_d133_` 2; what is kept unchanged); no drift;
- compared with the backup: `AuditLog` 546 to 556, `Role` (the five descriptions),
  `RolePermission` 232 to 217, and the migration's entry; every other table identical; 133
  tables with RLS, 166 `rf_*` triggers;
- then merged to `main` (`91a6469`, which also carried 14a's record), pushed at 12:28 UTC,
  deployed by Vercel at 12:30 UTC;
- signed out, `mis…/admin/members`, `mis…/admin/roles` and `mis…/admin/health-edits` go to
  the sign-in page; `mis…/login` and the home page answer.

### Applying increment 15: speed and the admin's look

No migration, no setting, variable or R2 change (06 D135–D136). One new file, `vercel.json`,
moves the server's functions from Washington (`iad1`) to Frankfurt (`fra1`), next to the
database (eu-central-1) and the EU bucket. Vercel applies it with the deployment; the public
site's functions move too.

1. Merge to `main` (Vercel deploys it; read the commit's status on GitHub).
2. Signed out: `mis…/api/auth/csrf` answers with an `x-vercel-id` whose second part is
   `fra1` (it was `iad1`); `mis…/admin` goes to the sign-in page; `mis…/login` and the public
   home page answer.
3. Signed in: the menu, the page search (Ctrl+K), a filter on the members page.

Rollback: promote the previous deployment on Vercel, or revert the merge. Nothing in the
database to undo.

Checked before merging, 2026-12-21:
- 279 unit tests and 339 integration tests (two new: the published form read once per
  version and frozen; the page search finds exactly the members whose file the reader
  opens, for every reader and member); typecheck, lint, the production build.
- The built app ran locally on made-up data: 21 pages for the troop leader, a unit's leader
  and a unit's secretary, at 1280 and 390 pixels wide, with no error and nothing wider than
  the screen; a filter, the pager and a search on the users page change the page without
  reloading it; the progress bar shows on a click and goes when the page arrives; the
  site's block folds and opens; the search finds a member by name.
- Statements per page, counted in the local database's log over 44 page views: 1,384
  before, 1,068 after.

**Done on production, 2026-12-21**, with the user's approval ("go ahead, merge and push"):
- before: `mis…/api/auth/csrf` answered from `iad1` in 0.5 to 1.5 s;
- merged to `main` (`000ae84`, which also carried 14b's record), pushed at 16:46 UTC,
  deployed by Vercel at 16:48 UTC;
- after: `x-vercel-id` shows `fra1`; the same request answers in 0.35 to 0.5 s (about 0.2 s
  of it the connection's setup), once 22 s, the new deployment's first start;
- signed out, `mis…/admin`, `mis…/admin/members` and `mis…/admin/site` go to the sign-in
  page; `mis…/login` and the public home page answer.

### Future schema changes

1. Create the migration against the **dev** project: `pnpm prisma migrate dev --name <what_changed>`.
2. Review the SQL; prefer additive changes (new nullable columns / defaults) so the running code keeps working.
3. Back up production (section 1).
4. Apply to production from a clean checkout: `DATABASE_URL="$PROD_DIRECT_URL" DIRECT_URL="$PROD_DIRECT_URL" pnpm prisma migrate deploy`.
5. Commit the migration folder **in the same change** as the code that uses it, then deploy.
6. Vercel's build never runs migrations (`next build` only) — keep it that way.

---

## 5. Seed script: replace the destructive committed version

| | Committed on `main` (HEAD `1548e7b`) | Working tree (reviewed) |
|---|---|---|
| Admin | creates or **resets the admin password** | creates the admin **only if missing**; never changes a password (`pnpm admin:reset-password` does that, explicitly) |
| Stats, events, camps, milestones, news, gallery, blog, library, join pricing/schedule | **upserted with sample content** (overwrites real edits) | **not seeded at all** |
| Scout stages | `deleteMany` of legacy slugs (**cascades to their leaders**) + upsert with sample text | create-only (`update: {}`): existing stages are never touched |
| Activities, values, site settings | upsert (overwrites) | create-only |

Steps:

1. Review the diff: `git diff HEAD -- prisma/seed.ts prisma/reset-admin-password.ts package.json`.
2. Commit it together with the migrations fix (section 4) so `main` never again contains the destructive version.
3. Even the safe version **writes** (it creates missing rows): run it only against the dev project. Note that `prisma migrate reset` runs the seed automatically after wiping the database — never run `reset` against production.
4. The test `tests/data-integrity.test.ts` ("the seed never overwrites existing rows") guards the new behaviour; keep it passing.

---

## 6. Routine checks (monthly, ~10 minutes)

- Supabase → Usage: database size, egress (cached + uncached), storage size. Note the numbers; a trend matters more than one snapshot.
- Vercel → Usage: function invocations, fast data transfer, image optimization transformations.
- A free uptime monitor on `https://www.rawdamuslimscout.org/` plus one page that reads the database on revalidation (e.g. `/api/news`), which also keeps the Free Supabase project from pausing after 7 days without activity.
- If Supabase paused the project: dashboard → Restore project. Cached pages keep being served meanwhile; admin, new pages and deploys fail until it is restored.
- Restore-test one backup per quarter (section 2).

---

## 7. The system's own address: mis.rawdamuslimscout.org

The admin area (registry, accounts and roles, the website's content), sign-in (`/login`),
account links (`/activate`) and NextAuth (`/api/auth`) are served at
`https://mis.rawdamuslimscout.org`; `www` keeps the public website
([06](platform/06-decisions.md) D84). Same Vercel project, same deployment, same database:
content published in the system still updates the website at once. No migration.

How the two addresses behave (`src/lib/hosts.ts`, applied by the middleware):

| Request | Answer |
|---|---|
| `www` (or the apex): `/admin…`, `/login`, `/activate`, `/api/auth…` | `307` to the same path and query on `mis`: old bookmarks keep working, and so do account links already handed out (`www…/activate#…`: the browser keeps the part after `#` across a redirect) |
| `mis/` | `307` to `mis/admin` (then the sign-in page if signed out) |
| `mis`: any page of the website (`/about`, `/news`, `/sitemap.xml`, `/api/…`) | `307` to the same path and query on `www` |
| `mis/robots.txt` | `Disallow: /` for everyone; every `mis` response also says `X-Robots-Tag: noindex, nofollow` |
| A form or action (`POST` …) sent to the wrong address | `404`, never forwarded |
| Any other address (local development, Vercel previews) | everything, as before |

The redirects are temporary (`307`) on purpose: no browser remembers them, so a rollback
is never held back by one. Everyone signs in again once, on the new address: the session
cookie belongs to one host.

### Moving (in this order; nothing breaks between steps)

1. **Vercel** → the project → Settings → **Domains** → Add `mis.rawdamuslimscout.org`,
   environment *Production*, **not** a redirect. Vercel shows the DNS record it expects.
2. **Cloudflare** → `rawdamuslimscout.org` → DNS → Add record: type `CNAME`, name `mis`,
   target the value Vercel shows (the `www` record's target has the same form,
   `….vercel-dns-017.com`), **Proxy status: DNS only** (grey cloud, like `www`: Vercel
   issues the certificate itself). Wait until Vercel shows *Valid Configuration* and
   `https://mis.rawdamuslimscout.org/` opens with a valid certificate. Until step 5 it
   shows the whole site, served by the current release: expected.
3. **Cloudflare → R2 → `rawda-private`** → Settings → CORS policy: add the new address
   and remove `GET`, which uploads never needed (both old addresses stay until step 6, so
   uploads work whichever release is live):

   ```json
   [
     {
       "AllowedOrigins": ["https://mis.rawdamuslimscout.org", "https://www.rawdamuslimscout.org", "https://rawdamuslimscout.org"],
       "AllowedMethods": ["PUT"],
       "AllowedHeaders": ["content-type"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

   The public bucket's rule doesn't change: its "share PDF" button is on the website.
4. **Vercel** → Settings → Environment Variables → `NEXTAUTH_URL` (Production):
   `https://mis.rawdamuslimscout.org`. It takes effect with the next deployment (step 5).
   On Vercel, NextAuth takes its address from the request itself, so this keeps the
   setting true rather than fixing anything; no other variable changes.
5. **Merge to `main`** (Vercel deploys it). Checks:
   - `https://www.rawdamuslimscout.org/admin` arrives at the sign-in page on `mis`;
     `https://mis.rawdamuslimscout.org/` too; `https://mis.rawdamuslimscout.org/about`
     arrives at the same page on `www`;
   - `https://mis.rawdamuslimscout.org/robots.txt` reads `Disallow: /`; the website's
     `robots.txt` and `sitemap.xml` are unchanged;
   - sign in on `mis`: the menu, a member, «حسابي», a content page and its «شاهد في
     الموقع» link (it opens the page on `www`);
   - a new account link (الحسابات) starts with `https://mis.rawdamuslimscout.org/activate#`;
   - the first real document upload (pending since 5a): the progress bar reaches the
     end, the document shows «بانتظار التحقّق», «عرض» opens it;
   - the website's pages answer 200 on `www`, as before.
6. **After the checks**, `rawda-private`'s CORS rule keeps only
   `"AllowedOrigins": ["https://mis.rawdamuslimscout.org"]`
   ([05](platform/05-storage-r2.md) §3b). From then on an upload from any other address
   is refused by the storage itself.

Rollback: Vercel → promote the previous deployment. `www` serves the system again and
`mis` the whole site (harmless); everyone signs in again, on `www`. Set `NEXTAUTH_URL`
back to `https://www.rawdamuslimscout.org`, and if step 6 was done put the two `www`
addresses back in the CORS rule. The domain and its DNS record can stay. No data is
involved at any step.

Tested locally, 2026-12-09: the production build on a local database (one administrator,
from the seed) with a stand-in for R2, each request sent with the `Host` header Vercel
would send. On `www` and the apex, the system's pages were redirected to `mis` with
their path and query (Arabic in the query included), `HEAD` too; a sign-in, sign-out or
activation `POST` was refused (404); the website's pages, `robots.txt` and sitemap were
served as before, without `noindex`. On `mis`, the home went to `/admin`, the website's
pages and the sitemap to `www`, `robots.txt` disallowed everything, a `POST` to a
website page was refused; the sign-in and activation pages rendered with `noindex` and
a full link back to the website, the application's scripts loaded, and `/admin` signed
out went to `mis`'s own sign-in page. Signing in on `mis` set the host-only session
cookie (`__Host-`, Secure, SameSite=Strict, no Domain) and NextAuth answered with `mis`'s
address; the dashboard, «حسابي» and a content page rendered, its «شاهد في الموقع» link
pointing to the page on `www`; the same cookie sent to `www/admin` got only the redirect;
signing out on `mis` revoked the session. 44 checks, plus the unit tests in
`tests/hosts.test.ts` and `tests/middleware.test.ts`. The local database was deleted
afterwards.

**Done on production, 2026-12-10.** Steps 1–4 were checked from outside first: the `mis`
record points to the same Vercel target as `www`, with a valid certificate; a CORS
preflight to `rawda-private` allowed `PUT` from `mis` and both `www` addresses, and refused
another origin and `GET`. Then `main` was deployed (`7d966d7`). From outside: on `www` and
the apex the system's paths went to `mis` with their path and query, and a sign-in `POST`
was refused; on `mis` the home went to `/admin`, the website's pages and sitemap to `www`,
`robots.txt` disallowed everything, and every response carried `X-Robots-Tag: noindex,
nofollow` and the security headers; the website's pages, `robots.txt` and sitemap answered
as before, without `noindex`. The administrator then signed in on `mis`, issued account
links there, and made the first real upload: an identity document, linked to the identity
PDF field, awaiting review, opened once (checked read-only in the database, counts only).
Step 6 followed: a preflight now allows `PUT` from `mis` only (`www`, the apex, another
origin and `GET` refused).
