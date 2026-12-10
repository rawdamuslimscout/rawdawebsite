# فوج روضة الفيحاء — Rawda Al Fayhaa Scout Group

Official website. Next.js (App Router) + TypeScript + Tailwind CSS, RTL-first Arabic,
with a Prisma/Postgres (Supabase) backend, Cloudflare R2 for uploads, and an admin
panel for editing content. The planned scouting management system (member registry,
units, appointments…) is designed in [docs/platform/](docs/platform/README.md).

The package manager is **pnpm** (pinned via `packageManager` in `package.json`;
`corepack enable` picks the right version). Don't use `npm install` — there is no
`package-lock.json`.

## Run locally

```bash
pnpm install
cp .env.example .env   # then fill in the values (see below)
pnpm dev
```

Open http://localhost:3000. Every page reads its content from the database
through `src/lib/data*.ts` — there is **no static fallback**, so a database
connection is required (a local Postgres or a Supabase branch/staging project
is best for development; avoid pointing a dev machine at production).

`pnpm install` also runs `prisma generate` automatically (via `postinstall`) — this
needs internet access to download Prisma's query-engine binary the first time.

## Connecting Supabase (do this yourself — nothing here connects automatically)

1. Create a Supabase project and grab both connection strings from
   **Project Settings → Database → Connection string**.
2. `cp .env.example .env` and fill in:
   - `DATABASE_URL` — the **pooled** connection (port 6543, `pgbouncer=true`) — used by the running app.
   - `DIRECT_URL` — the **direct** connection (port 5432) — used only by migrations and the seed.
   - `NEXTAUTH_SECRET` — a random string of at least 32 characters (`openssl rand -hex 32`) that signs the admin session.
   - `NEXTAUTH_URL` — `http://localhost:3000` locally; the system's address, `https://mis.rawdamuslimscout.org`, in Vercel Production (unset on Preview).
   - `R2_*` and `NEXT_PUBLIC_R2_PUBLIC_URL` — Cloudflare R2 buckets and token for uploads
     (setup: [docs/platform/05-storage-r2.md](docs/platform/05-storage-r2.md)).
   - `NEXT_PUBLIC_SUPABASE_URL` / `SUPABASE_STORAGE_BUCKET` — only while old uploads still
     live in Supabase Storage, so their URLs keep displaying.
   - `SEED_ADMIN_USERNAME` / `SEED_ADMIN_PASSWORD` — the first account the seed creates,
     with the system administrator role (pick a non-obvious username, not `admin`).
3. Create the R2 buckets, custom domain, CORS rule and API token as described in
   [05-storage-r2.md](docs/platform/05-storage-r2.md). Admin uploads are stored under
   resource folders in the public bucket and their URLs are saved in the database.
4. Apply the migrations and seed the structural content:
   ```bash
   pnpm prisma migrate deploy
   pnpm db:seed
   ```
   The seed only **creates** missing rows (site settings, scout stages, activities,
   values and the admin login); re-running it never overwrites anything edited in
   `/admin` and never changes an existing admin's password. News, events, camps,
   blog posts, gallery, library, join pricing/schedule, stats and milestones are
   not seeded — add the real ones from `/admin`.
5. Restart `pnpm dev`. Anything you edit in `/admin` shows up on the site immediately.

## Migrations and deploys

Migrations — including `20261012100000_enable_rls`, which enables Row Level
Security (no policies) on every table so the Supabase API roles can't read or
write them — are **never applied automatically**. Apply them deliberately with

```bash
pnpm prisma migrate deploy
```

against the production `DIRECT_URL` **before** deploying code that depends on
them, then check **Supabase Dashboard → Advisors → Security**. Don't run
`prisma migrate dev` against production.

## Admin panel

Go to **`/admin`** (you are sent to **`/login`** first) and sign in with your
username (not case-sensitive) or your member code (`RF-1234-5678`), and password. Every
account has **حسابي** (its roles and, for a member, their own record, personal details
and scouting record, read-only; plus a password change); the menu shows the other
sections the account's roles open:

- **سجلّ الفوج**: members (list, registration, each member's record with statuses,
  placement, transfers, groups, appointments and history; their scouting profile, الملف
  الكشفي: scouting dates, previous troop, ranks, degrees, courses, tasks, leadership
  bodies, studies, wood badges, positions outside the troop, languages and hobbies; their
  profile, الملف الشخصي:
  personal and family details, nationality and civil registry, education, addresses, work,
  emergency contacts; their health page, الملف الصحي, for the roles allowed to see it,
  every opening logged; and التحقّق: missing required fields, sending the file for review,
  and verifying it section by section, never by the section's last editor; معلومات
  إضافية, the troop's own sections; and الوثائق: identity papers, certificates and medical
  documents, uploaded straight to private storage, each opening logged, verified by
  someone other than the uploader; the documents the form asks for, such as the identity
  PDF, count towards completion and are verified before their section), units and their
  groups and positions, principal
  positions and stage titles, and **استمارة الملف**: the profile's configuration (required
  fields, the troop's own sections and fields, documents to upload, conditions, who sees
  them), edited as a
  draft, previewed, checked for its impact on the members and published; and **إتلاف
  الوثائق الطبية**: the medical documents of members who left more than two years ago,
  purged by hand. A unit or group leader sees only their unit or group, and each part of a
  profile only if their role covers that kind of data.
- **الحسابات والصلاحيات**: accounts (create, link to a member, grant and revoke roles,
  deactivate, issue a one-time link to set a password) and roles.
- **محتوى الموقع العامّ**: the website content below.

New users get their password through a one-time link: an account administrator issues it
on the account's page and sends it themselves (no email is sent); it works once, for 24
hours ([06-decisions.md](docs/platform/06-decisions.md) D28). The content pages need the `site.content`
permission, which the system administrator, troop leader and site editor roles carry
(roles and scopes: [04-authorization.md](docs/platform/04-authorization.md)). From there you can
edit every piece of content on the site: site settings (name, tagline, contact
info, «عن الفوج» photos), stats, scout stages and their leaders, activities,
events, camps, the activities **map** (places), milestones, values, news, gallery
photos, blog posts, library files, join-us pricing/schedule, the **FAQ**, and the
**organisational structure** (units, people, assignments, qualifications).
Changes save straight to Supabase and appear on the site right away — no
redeploy needed.

Editing uses Next.js **server actions** (`src/app/admin/(protected)/**/actions.ts`).
Website-content actions check the session and the `site.content` permission, validate
input, write to the database, record an audit log entry and revalidate the affected
pages. Registry actions take the user from the session and call a service in
`src/modules/registry`, which checks the permission against stored data and audits the
change. Uploaded images and files go to the
public Cloudflare R2 bucket; files that an item no longer uses are removed from the
bucket (best effort) when the item is deleted or the file is replaced. Files still in
the old Supabase bucket are left alone until they are moved with
`pnpm storage:migrate-to-r2` ([05-storage-r2.md](docs/platform/05-storage-r2.md) §6).

## Tests

```bash
pnpm test               # unit tests; never touch a real database, bucket or secret
TEST_DATABASE_URL=postgresql://user@127.0.0.1:5432/rawda_test pnpm test:integration
```

Integration tests wipe and rebuild the given database from `prisma/migrations`; the
runner refuses anything that is not local or whose name doesn't end in `_test`.

### Resetting the admin password

Signed-in users change their password on **حسابي**; an account administrator can issue a
one-time link for anyone who forgot theirs. If nobody can sign in as an administrator, set
`SEED_ADMIN_USERNAME` / `SEED_ADMIN_PASSWORD` (in the shell or `.env`) and run:

```bash
pnpm admin:reset-password
```

It sets the password of that account and signs out every existing session of it; if
the account doesn't exist yet, it is created as a system administrator (first setup). A
deactivated account stays deactivated. Re-running the seed does **not** change passwords.

## Adding the real logo

Place the official crest at:

```
public/images/logo.png
```

`src/components/ui/Logo.tsx` already renders it with a white circular backing so
the purple linework stays legible on dark sections (navbar, footer).

## Where content lives

- **The database**, edited via `/admin`. `prisma/schema.prisma` defines every table.
- `src/data/content.ts` holds the starting values the seed uses for structural
  content (and some static UI data); it is not read as a fallback at runtime.

## Structure

```
docs/
  platform/                 # design of the scouting management system + R2 runbook
  operations-runbook.md     # backups, environments, migrations
scripts/
  migrate-storage-to-r2.ts  # one-time move of uploads from Supabase Storage to R2
  test-integration.mjs      # `pnpm test:integration` (local *_test database only)
prisma/
  schema.prisma             # content tables, registry, User / Role / RoleAssignment, AuditLog, RateLimit
  migrations/               # applied with `prisma migrate deploy`
  seed.ts                   # create-only seed of structural content + first system administrator
  reset-admin-password.ts   # `pnpm admin:reset-password`
src/
  app/
    (site)/         # public pages (home, blog, library, join, faq, structure)
    (auth)/login/   # sign-in page (NextAuth credentials)
    (auth)/activate/  # one-time link page: choose a password
    admin/          # home, حسابي, registry screens, accounts and roles, website content + server actions
    api/            # public read route (/api/[resource]) + NextAuth (/api/auth/*)
  components/
    layout/         # Navbar, Footer
    home/           # one component per homepage section
    map/            # Leaflet map (OpenStreetMap tiles) and location picker
    ui/             # reusable cards, section headings, logo, page header
  lib/
    data*.ts        # database reads used by the pages
    prisma.ts       # Prisma client singleton
    auth-options.ts # NextAuth configuration (credentials, JWT session, rate limits, audit)
    session.ts      # server-side session check against the database (revocation)
    password.ts     # scrypt password hashing
    rate-limit.ts   # Postgres-backed rate limiting (login, uploads)
    r2.ts           # signed requests to Cloudflare R2 (put, delete, read, presigned GET/PUT)
    r2-endpoint.ts  # R2's API address (shared with the middleware's CSP)
    storage.ts      # validated uploads + cleanup (R2; recognises legacy Supabase URLs)
    admin-resources.ts  # registry driving the generic admin UI
  modules/
    access/         # permissions, scopes, the authorization decision
    registry/       # members, profiles, units, positions, accounts, links: services that authorise every call
  data/content.ts   # seed source for structural content
```

## Security notes

- Sign-in uses NextAuth.js: an encrypted HTTP-only `__Host-` cookie
  (SameSite=strict, 8 hours, signed with `NEXTAUTH_SECRET`). Middleware only keeps
  anonymous visitors out of `/admin`; every admin page, layout and server action
  re-checks the session against the database, so signing out, password resets and
  deactivating an account revoke every old cookie (session version).
- What a signed-in user may do comes only from their roles, granted at a scope (the
  troop, a unit, a group) and evaluated on the server for every request
  (`src/modules/access`). Deny by default; health permissions are never part of "all
  permissions" and only `roles.grant.health` can confer them
  ([04-authorization.md](docs/platform/04-authorization.md)).
- Login is rate limited per IP, per username+IP, and with a higher per-username
  backstop, so guessing stays bounded without letting anyone lock the admin out.
- A Content-Security-Policy limits remote content to this site, the R2 public
  domain (plus the legacy Supabase bucket until migrated) and OpenStreetMap; only a
  member's documents page may also send files to R2's API.
- Member documents go to a private R2 bucket, straight from the browser with a 5-minute
  URL signed for the file's exact type and length, are checked again by the server, and
  are only ever served through 60-second presigned links after a permission check, each
  opening written to the audit log.
