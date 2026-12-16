# 05 — Cloudflare R2 storage: setup and migration runbook

**Status: code built and tested (Phase 4a); the Cloudflare setup below is yours to do**
(about 20 minutes). Until the R2 variables are set, existing images keep working from
Supabase Storage, but new uploads in `/admin` fail with "Storage is not configured".

## How it works

| | Public bucket | Private bucket |
|---|---|---|
| Holds | site images and PDFs uploaded in `/admin` (news, events, library…) | member documents: identity, certificates, medical (registry, Phase 5) |
| Served | directly, from your custom domain (e.g. `https://media.rawdamuslimscout.org/news/<uuid>/full.jpg`), cached by Cloudflare | **never public**: the app checks permission, writes an audit entry, then redirects to a presigned URL valid for 60 seconds |
| App code | [src/lib/storage.ts](../../src/lib/storage.ts) (validated uploads, thumbnails, cleanup) | [src/lib/r2.ts](../../src/lib/r2.ts) `presignedPutUrl`, `getObjectBytes`, `presignedGetUrl`; [document-store.ts](../../src/modules/registry/document-store.ts) (member documents, increment 5a) |

The app talks to R2's S3-compatible API with signed requests (`aws4fetch`, no AWS SDK).
URLs saved before the move (`…supabase.co/storage/v1/object/public/uploads/…`) keep
working until you run the migration below.

## 1. Create the buckets

Cloudflare dashboard → **R2 Object Storage** → Create bucket. Location: Automatic, a
Europe location hint, or the **EU jurisdiction** (data guaranteed to stay in the EU; the
production buckets use this). EU-jurisdiction buckets have their own API address, so set
`R2_JURISDICTION=eu` (§5); without it every request is refused with 403.

* `rawda-public` (any name; production public files)
* `rawda-private` (production member documents). **Never** connect a custom domain or
  enable r2.dev public access on this bucket.

Recommended: a second pair (`rawda-public-dev`, `rawda-private-dev`) for local development
and Vercel Preview, so tests and previews can't touch production files.

## 2. Public custom domain

`rawda-public` → Settings → **Custom Domains** → Connect domain → `media.rawdamuslimscout.org`.
This requires the `rawdamuslimscout.org` zone to be on Cloudflare DNS. If it isn't, either
move the DNS to Cloudflare (free) or tell me and we'll pick another option; the `r2.dev`
address is rate-limited and not meant for production.

## 3. CORS on the public bucket

Needed because the "share PDF" button downloads the file with `fetch` before sharing. The
button is on the public website only, so the rule names the website's addresses, not the
system's ([06](06-decisions.md) D84). `rawda-public` → Settings → CORS policy:

```json
[
  {
    "AllowedOrigins": ["https://www.rawdamuslimscout.org", "https://rawdamuslimscout.org"],
    "AllowedMethods": ["GET", "HEAD"],
    "MaxAgeSeconds": 86400
  }
]
```

(Add `http://localhost:3000` on the dev bucket.)

### 3b. CORS and lifecycle on the private bucket (member documents, increment 5a)

Member documents go **from the browser straight to the private bucket** with a 5-minute
presigned PUT (the file never passes through the site; [02](02-member-registry.md) §7).
The browser asks R2 first (a CORS preflight), so `rawda-private` → Settings → CORS policy.
The upload form is on a page of the system, served only at its own address
([06](06-decisions.md) D84), so the rule names that address alone:

```json
[
  {
    "AllowedOrigins": ["https://mis.rawdamuslimscout.org"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["content-type"],
    "MaxAgeSeconds": 3600
  }
]
```

PUT only: reading never needs CORS (a document opens as a page on R2's origin), and the
presigned URL fixes the key, the type and the length, so the rule gives a page of the
system nothing it isn't signed for. (On the dev bucket add `http://localhost:3000`.) While
the system moves to its own address, the rule lists the website's two addresses as well;
the [runbook](../operations-runbook.md) §7 says when to remove them.

`rawda-private` → Settings → **Object lifecycle rules** → Add rule: prefix `incoming/`,
**delete objects 1 day after upload**. The server deletes each temporary upload itself;
this only removes the ones abandoned mid-way (a closed tab). Never a rule on `members/`.

## 4. API token

R2 → **Manage API tokens** → Create API token:

* Permissions: **Object Read & Write**
* Specify bucket(s): `rawda-public` and `rawda-private` only (a separate token for the dev
  buckets)
* Copy the **Access Key ID** and **Secret Access Key** (shown once) and the **Account ID**
  (R2 overview page, 32 hex characters).

For backups, create a second token with **Object Read** only (§7).

## 5. Environment variables

Set in Vercel (Project → Settings → Environment Variables; Production with the production
buckets, Preview with the dev buckets) and in your local `.env`:

| Variable | Example | Notes |
|---|---|---|
| `R2_ACCOUNT_ID` | `0123456789abcdef0123456789abcdef` | |
| `R2_ACCESS_KEY_ID` | | server-only |
| `R2_SECRET_ACCESS_KEY` | | server-only; never prefix with `NEXT_PUBLIC_` |
| `R2_PUBLIC_BUCKET` | `rawda-public` | |
| `R2_PRIVATE_BUCKET` | `rawda-private` | |
| `R2_JURISDICTION` | `eu` | only for buckets created with the EU jurisdiction; empty otherwise |
| `NEXT_PUBLIC_R2_PUBLIC_URL` | `https://media.rawdamuslimscout.org` | https only; read **at build time** by the image optimizer and the CSP, so **redeploy** after setting or changing it |
| `R2_ENDPOINT` | *(never set in Vercel)* | tests and local smoke runs only: a stand-in S3 server; accepted only for `http(s)://127.0.0.1` or `localhost` |

Keep `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_STORAGE_BUCKET` until step 6 is finished and
verified: they let the site recognise and display the old URLs. `SUPABASE_SERVICE_ROLE_KEY`
is no longer used by the app; remove it from Vercel.

## 6. Move the existing files (one time)

1. **Back up** the database ([operations-runbook.md](../operations-runbook.md) §1) and the
   old bucket (§1b there).
2. Dry run (reads only, writes nothing), with the production **direct** connection:
   ```sh
   DATABASE_URL="<production direct URL, port 5432>" pnpm storage:migrate-to-r2
   ```
   It lists every database column that references old files, the files to copy, and any
   referenced file that is missing.
3. If the dry run looks right:
   ```sh
   DATABASE_URL="<production direct URL, port 5432>" pnpm storage:migrate-to-r2 --apply
   ```
   It copies each referenced file and its thumbnail to the same path in `rawda-public`
   (skipping files already there, so it can be re-run), then rewrites the URLs in one
   transaction **only if every original was copied**, and records an audit entry.
4. Run the dry run again: it should report **no** remaining legacy URLs.
5. Redeploy (or wait for pages to revalidate) and check a few pages with images and the
   library PDFs.
6. After a few weeks without problems: remove `NEXT_PUBLIC_SUPABASE_URL` and
   `SUPABASE_STORAGE_BUCKET` from Vercel, redeploy, and delete the old bucket.

The old bucket is never modified by the script, so rolling back is restoring the
database backup.

## 7. Backups of R2

R2 replicates data within Cloudflare, but that does not protect against deletion by the
app or a leaked token. Weekly copy with [rclone](https://rclone.org/) and the read-only
token:

```ini
# rclone config (~/.config/rclone/rclone.conf)
[r2]
type = s3
provider = Cloudflare
access_key_id = <read-only key>
secret_access_key = <read-only secret>
endpoint = https://<ACCOUNT_ID>.eu.r2.cloudflarestorage.com   # without ".eu" for non-EU buckets
```

```sh
rclone copy r2:rawda-public  ./backups/r2-public  --progress
rclone copy r2:rawda-private ./backups/r2-private --progress   # confidential: encrypted disk only
```

The private bucket contains identity and medical documents: keep its backup on an
encrypted disk (or use an rclone `crypt` remote), never in a shared folder.

## 8. Security checklist

* Token limited to the two buckets; separate dev token; read-only backup token.
* Private bucket: no custom domain, no r2.dev, no public listing. Document keys are
  generated by the server (`members/<memberId>/<uuid>.pdf`; a letter's since 12b1,
  `letters/<letterId>/<uuid>.pdf`; a meeting's since 12b2, `meetings/<meetingId>/<uuid>.pdf`),
  never from user input.
* Presigned URLs: 60 s default, hard cap 1 hour, `Content-Disposition: attachment` by
  default; files open on R2's origin, never on the site's.
* CSP allows the public media domain only. The R2 API endpoint is allowed in one place:
  `connect-src` of the pages that upload (a member's documents; since 12b1 a letter's and
  since 12b2 a meeting's pages), for a signed-in user, so the upload form can PUT the file; never as an image, frame or media source, never on another page
  (tested in `tests/middleware.test.ts`).
* Uploads: type allow-list, magic-byte check, size cap, immutable keys. R2 has no built-in
  malware scanning; see [02](02-member-registry.md) §7.
* Rotate the token if it ever leaks: create a new one, update Vercel, redeploy, delete the
  old one.

## 9. Troubleshooting

| Symptom | Cause |
|---|---|
| "Storage is not configured (…)" on upload | an R2 variable is missing or empty in that environment; the message lists the ones it needs |
| New images broken on the site | `NEXT_PUBLIC_R2_PUBLIC_URL` set after the last build: redeploy |
| "Share PDF" fails, download works | CORS rule missing or origin not listed (§3) |
| Uploading a member document fails with «تعذّر إرسال الملف إلى التخزين» | the private bucket's CORS rule is missing or doesn't list the system's address, `https://mis.rawdamuslimscout.org` (§3b); or the page was reached without a full load (e.g. right after signing in): reload it |
| 403 from R2 in the logs | `R2_JURISDICTION=eu` missing for EU-jurisdiction buckets; or token not scoped to that bucket; or wrong account id |
