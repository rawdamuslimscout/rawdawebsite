# Scouting management platform: design package

The public site at rawdamuslimscout.org grows into a public website **plus** a private
management system (registry, units and groups, appointments, records, documents,
reports). One troop, one deployment, same codebase, same design.

| Document | Content | Status |
|---|---|---|
| [01-assessment.md](01-assessment.md) | Repository analysis, problems found, target architecture, roadmap, open questions | done |
| [02-member-registry.md](02-member-registry.md) | Domain model, ERDs, field-by-field mapping of the official form, permissions matrix, documents, history, verification, import | **approved** 2026-12-07 |
| [03-form-builder.md](03-form-builder.md) | Configurable profile: core vs custom fields, versioning, publish workflow, conditions, safe type changes | **approved** 2026-12-07; first version built (4d) |
| [04-authorization.md](04-authorization.md) | Permission catalog, scopes, protected health permissions, default roles | **approved** 2026-12-07; built (increments 2 and 3) |
| [05-storage-r2.md](05-storage-r2.md) | Cloudflare R2 setup, migration of existing files, backups | live since 2026-12-07 |
| [06-decisions.md](06-decisions.md) | The troop's answers, member code format, email options, implementation decisions, increments | 2026-12-08 |
| [questions-ar.md](questions-ar.md) | Business rules only the troop can decide (Arabic) | **answered** 2026-12-07 |
| [07-activities-attendance.md](07-activities-attendance.md) | Activities (troop, unit, group) and each member's attendance: model, database rules, permissions, screens, statistics | **answered** 2026-12-10 (D99–D105); 7a and 7b live since 2026-12-11 |
| [questions-activities-ar.md](questions-activities-ar.md) | The troop's rules for activities and attendance (Arabic, 18 questions) | **answered** 2026-12-10 |
| [08-badges-progression.md](08-badges-progression.md) | Hobby badges and each member's progress: the Arab Scout Region's four guides, model, database rules, permissions, screens, reminders | essential questions answered 2026-12-12 (D106); 8a, the catalogue, live on production since 2026-12-14 (D107); 8b, members' badges, live on production since 2026-12-14 (D108) |
| [questions-badges-ar.md](questions-badges-ar.md) | The troop's rules for badges and progression (Arabic, 20 questions) | sent 2026-12-12; 1–4 and 12 answered the same day; 3 and 4 replaced by the user's rule of 2026-12-14 (D108) |
| [09-join-applications.md](09-join-applications.md) | Online join applications: the public form, following an application up, accepting it into the registry; model, database rules, permissions, screens, abuse and privacy | **answered** 2026-12-14 (D109, D110); 9a, receiving and following up, live on production since 2026-12-14 (the form closed until the troop opens it); 9b, accepting, and the four stages live since 2026-12-14 |
| [questions-join-ar.md](questions-join-ar.md) | The troop's rules for join applications (Arabic, 17 questions, 6 essential) | **answered** 2026-12-14 (D109; question 9 by the four stages, D110) |
| [10-reports-exports.md](10-reports-exports.md) | Reports and exports: statistics, member lists with chosen columns, progression, attendance, applications, the health sheet; downloads, permissions, privacy and audit | **answered** 2026-12-14 (D111: the proposals adopted); 10a, statistics and reports with downloads, built 2026-12-15 (D112) and live the same day; 10b, member lists with chosen columns, built 2026-12-15 (D113), no migration, live the same day; 10c, an activity's health sheet, built 2026-12-15 (D114), no migration |
| [questions-reports-ar.md](questions-reports-ar.md) | The troop's rules for reports and exports (Arabic, 12 questions, 5 essential) | **answered** 2026-12-14 by the user's delegation: each proposal stands (D111) |
| [11-import.md](11-import.md) | Importing the existing members: sources, mapping, checks, duplicates, preview, commit and undo; permissions, privacy and audit; updates 02 §10 | **proposed** 2026-12-15, waiting for the troop's answers |
| [questions-import-ar.md](questions-import-ar.md) | The troop's rules for the import (Arabic, 14 questions, 5 essential) | to send |
| [12-offices.md](12-offices.md) | The troop's offices (الأمانات) at troop, unit and group level: the structure, access following the appointment, the secretariat's letters and minutes, the treasury, equipment, an activity's budget and report (not built) | **answered** 2026-12-15 (D115); 12a, structure and access, live 2026-12-16 (D116); 12a2, the units' secretaries' health edits, live 2026-12-16 (D117); 12b1, the letters, live 2026-12-16 (D118); 12b2, the minutes, live 2026-12-16 (D119); 12b3, the councils' details, live 2026-12-17 (D120); 12c1, the funds, live 2026-12-17 (D121); 12c2, the dues, live 2026-12-17 (D122, D123); 12d, the stores, live 2026-12-18 (D124) |
| [questions-offices-ar.md](questions-offices-ar.md) | The troop's rules for the offices (Arabic, 20 questions, 6 essential) | **answered** 2026-12-15 (D115) |
| [13-form-builder-2.md](13-form-builder-2.md) | The form builder, second part: the official fields and sections renamed, reordered and hidden; default values; the troop's own fields on حسابي; sections and fields per member category; live conditions; the type conversion wizard | **chosen** 2026-12-18 (D125); 13a live 2026-12-18; 13b live 2026-12-18; 13c live 2026-12-19; 13d live 2026-12-19: complete |
| [badges/](badges/) | The badge catalogue from the four guides: 271 badges, 1,778 requirements, pictures, one review page per guide (Arabic), the guides' discrepancies | for the troop to review |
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

**Registry increment 2, authorization (live on production since 2026-12-07):** migration `20261207140000_accounts_and_roles` (`User`, `Role`,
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

**Registry increment 3, admin screens and member accounts (live on production since
2026-12-07):** pages in the site's design under
`/admin` for members (list with filters, registration, the member's record with every
change: data, statuses, placement, transfer, groups, appointments, history), units and
their groups and positions, principal positions and stage titles, accounts and roles. Each
page reads through a "screen" service that returns only what the reader may see and which
changes they may make (`src/modules/registry/screens.ts`); each change is a server action
that takes the actor from the session and calls the service, which checks again. Members
and leaders sign in with their username or member code, and see their own record on
**حسابي** (read-only) where they change their password. Passwords are set through
one-time links issued by an account administrator (migration
`20261207160000_account_links`, one new table; the token is never stored). Proven by 9
integration tests (links, member-code sign-in, the member's own page, what each screen
shows to whom, no escalation through a link, the database rules on links), unit tests that
every page and action follows the pattern above, and a check of every page as an
administrator, a unit leader and a member on a local copy of the app. The migration was
rehearsed on a local restore of the production backup, rollback and re-apply included:
every existing row unchanged. Decisions D28–D34 in
[06-decisions.md](06-decisions.md); applying it is in the runbook (§4).

**Registry increment 4a, profile sections 1–5 (live on production since 2026-12-07):** migration `20261207180000_profile_sections_1_5` (11 new tables, 11 new
`Member` columns that are nullable or have a default, the form's reference lists, with
database rules: no deletion, one current address, E.164 formats, health details only with
a YES, fixed reference keys). Under each member, a **profile page** (personal and family
details, nationality and civil registry, education, addresses, work, emergency contacts),
each section shown only with its class's permission, and a separate **health page** whose
every opening is written to the audit log. Entries are corrected in place or removed (kept,
with a reason) by troop-level registry staff; the member sees their personal sections on
**حسابي**. Services in `src/modules/registry/profile.ts` and `profile-screens.ts`. Proven
by 12 integration tests (who reads and writes each class, audited health reads, entries
reached by their own id, removal rules, the member's own view, raw-SQL attacks) and phone
normalization unit tests; checked as six roles on a local copy of the app; rehearsed on a
local restore of the production backup, rollback and re-apply included: every existing row
unchanged. Decisions D35–D44 in [06-decisions.md](06-decisions.md); applying it is in the
runbook (§4).

**Registry increment 4b, profile sections 6–8 (live on production since 2026-12-08):** migration `20261208120000_profile_sections_6_8` (19 new tables, 4 new
nullable `Member` columns, the form's lists: previous troops, ranks, degrees, wood badge
levels, leadership bodies, languages, hobbies), with database rules: no deletion, one
participation per course or study and member, one record per wood badge level, a badge's
study belongs to the same member, a participation never moves to another course, fixed
reference keys. Under each member, a **scouting page** (الملف الكشفي) for every reader of
the member: the two scouting dates and the previous troop (a historical reference that
never places anyone), the current unit, stage and appointments shown from the record,
ranks (attained, not assigned), degrees, courses (shared by their participants), tasks,
leadership bodies (current and previous), leadership studies and federation studies,
wood badges, positions outside the troop, languages and hobbies. The records are the
secretariat's (the troop's answer): `records.write` stays with the troop secretary and the
registry officer and is taken from the unit administrator and the troop leader (audited);
dates, troop, languages and hobbies need `members.write`. Each rank is its own record and
keeps its rank, so the history of ranks is never overwritten; the latest by date is
marked «الرتبة الأخيرة». Wrong records are removed (kept, with a reason) by troop-level
staff, who alone edit a shared course or study. The member sees these sections on **حسابي**. Services in
`src/modules/registry/scouting.ts` and `scouting-screens.ts`. Proven by 14 integration
tests (who writes what, the history of ranks, records reached by their own id, removal,
shared courses and studies, wood badges, current and previous periods, languages and
hobbies, the screens, the member's own view, raw-SQL attacks) and the shipped-roles test; checked as six roles on a local copy of the app;
rehearsed on a local restore of the production backup, rollback and re-apply included:
every existing row unchanged. Decisions D45–D54 in [06-decisions.md](06-decisions.md);
applying it is in the runbook (§4).

**Registry increment 4c, completion and four-eyes verification (live on production since
2026-12-08; the verification no longer shown or used since 14b, D134):** migration `20261208180000_profile_verification` (3 new tables: explicit
"unknown / not applicable" answers, each section's last editor, the review history; the
last editors filled from the audit log). The official form's required fields are checked
per section (computed, never stored), each only for readers of its class; a member's file
is sent for review, then each of nine sections is verified or sent back with a note by
someone holding `members.verify` and the section's read permissions, **never by the
section's last editor**, never on a view the section changed since, and never while
required fields are missing; the file is «موثّق» only when every section is; an edit
reopens its section. The database enforces the four-eyes rule, the stale-view rule, the
append-only reviews and "verified only when every section is". A new **التحقّق** tab under
each member, and a verification filter on the member list. Services in
`src/modules/registry/verification.ts`, `completion.ts` and `sections.ts`. Proven by 6
integration tests (required fields per class, explicit answers, the whole workflow with
four eyes and stale views, a shared course reopening its participants, raw-SQL attacks,
the page and list per role) and 3 unit tests (every audited change mapped to its section,
the file's status); checked as six roles on a local copy of the app; rehearsed on a local
restore of the production backup, rollback and re-apply included: every existing row
unchanged. Decisions D55–D60 in [06-decisions.md](06-decisions.md); applying it is in the
runbook (§4).

**Registry increment 4d, the configurable profile (live on production since 2026-12-09):** migration `20261209120000_profile_configuration` (11 new tables: the
versioned configuration and the custom fields' typed values; version 1 published with
increment 4c's rules, so nothing changes at deploy). Under **استمارة الملف** (for
`profile-config.edit`), the troop edits a draft: whether core fields are required and
which explicit answers they accept; its own sections and fields (12 types, options,
conditions, access rules that only narrow, sensitivity never below the section's);
previews it; sees its problems and its impact on every member; and publishes it
(`profile-config.publish`). Custom fields appear in their sections on the member pages
(health ones only on the audited health page) and on a new tab «معلومات إضافية»; the
server checks each value's type, permission and conditions. Completion and verification
follow the published version. The database keeps published versions frozen, keys, types,
sections and floors fixed, health pinned, values in the column their type uses. Services
in `src/modules/registry/config.ts`, `config-admin.ts`, `config-rules.ts`,
`custom-fields.ts`, `field-values.ts`. Proven by 10 integration tests and 4 unit tests,
plus a check that every `rf_*` function keeps a fixed `search_path`; checked on a local
copy of the app; rehearsed on a local restore of the production backup, rollback and
re-apply included: every existing row unchanged. Decisions D61–D68 in
[06-decisions.md](06-decisions.md); applying it is in the runbook (§4).

**Registry increment 5a, member documents (built; live on production since 2026-12-09):**
migration `20261209180000_member_documents` (2 new tables, `MemberDocument` and
`DocumentUpload`, 2 enums, 2 guard functions; nothing existing changes). A member's
**الوثائق** tab lists their documents by category and class (personal, restricted, health),
as far as the reader may see them. Uploading: the server authorizes it and signs a
5-minute URL for that exact type and length; the browser sends the file straight to the
private R2 bucket; the server checks length, real type and duplicates, then records it.
Opening: checked, audited, a 60-second link on R2's origin. Review once, never by the
uploader; replacement keeps the older scan; a wrong upload is withdrawn (file deleted,
record kept); health documents are purged by hand on «إتلاف الوثائق الطبية» once the
membership ended 2 years ago. The database keeps every record, the review and four-eyes
rules, the classes and the retention rule. Services in
`src/modules/registry/documents.ts` (with `document-rules.ts`, `document-files.ts`,
`document-store.ts`). Proven by 10 integration tests and 10 unit tests; checked on a local
copy of the app against a stand-in S3 server that verifies the signatures; rehearsed on a
local restore of the production backup, rollback and re-apply included: every existing
row unchanged. Decisions D69–D77 in [06-decisions.md](06-decisions.md); applying it,
with the two Cloudflare settings it needs, is in the runbook (§4).

**Registry increment 5b, file fields and required documents (built; live on production
since 2026-12-09):** migrations `20261209210000_field_type_file` (the enum value FILE) and
`20261209210100_file_fields` (3 nullable columns, 1 CHECK, the core field
`member.identityDocument`, existing identity documents linked to it, 5 guard functions
with added rules; nothing deleted). The form builder gains the **file field**: a
document category fixed at creation, never general, no explicit answers, never a
condition's source. The form's identity PDF becomes a core file field, required as the
form marks it, in force once the first draft after the deploy is published. Documents
are uploaded for a field on **الوثائق** (the field's link opens the form with it
chosen); the field's access rules govern its documents; uploading or withdrawing one is
an edit of its section. Each section shows its file fields' state; a required one is
complete with a document that isn't rejected, and a section is verified only once its
documents are reviewed. The database keeps the categories, classes, links and the
verification rule. Services in `src/modules/registry/file-fields.ts`, `documents.ts`,
`config-admin.ts`, `completion.ts` and `verification.ts`. Proven by 7 integration tests
and 6 unit tests; checked on a local copy of the app against the stand-in S3 server;
rehearsed on a local restore of the production backup, rollback and re-apply included:
every existing row unchanged apart from the identity documents' and uploads' new link
(and the new field definition). Decisions
D78–D83 in [06-decisions.md](06-decisions.md); applying it, with the form
administrator's step after the deploy, is in the runbook (§4).

**The system's own address (live on production since 2026-12-10; no migration):** the admin area,
sign-in, account links and NextAuth's endpoints move to `mis.rawdamuslimscout.org`; `www`
keeps the public website. One application and one Vercel project; each address sends the
other's pages to it (temporary redirects, path and query kept), refuses forms sent to it
by mistake, and the system is never indexed. Routing in `src/lib/hosts.ts`, applied by
the middleware; tests in `tests/hosts.test.ts` and `tests/middleware.test.ts`. Decision
D84 in [06-decisions.md](06-decisions.md); the Vercel, DNS and R2 steps, in order, are in
the runbook (§7).

**Registry increment 5c, documents of the scouting records and of appointments (built;
live on production since 2026-12-10):** migration `20261210120000_record_documents` (1 enum,
4 nullable columns, 1 index, 2 CHECKs, 2 helper functions, 3 guard functions with added
rules; no row changes, nothing deleted). A document may be uploaded for one record of
the member: a rank, degree, course, study, wood badge, leadership body membership,
position outside the troop, task or appointment, linked for good (a newer scan keeps
the link), never an identity or medical document. Changing a record's documents also
needs the record's permission (`records.write`, or `appointments.manage` in the
appointment's scope); a removed record takes no new document. Uploading or withdrawing
one is an edit of the record's section, and a section is verified only once its records'
documents are reviewed. **الملف الكشفي** and the member page show each record's state and
link to its documents on **الوثائق**, which names each document's record. The free-text
certificate references stay. The database keeps the link, its record and the
verification rule. Services in `src/modules/registry/record-documents.ts`, `documents.ts`,
`verification.ts`, `scouting-screens.ts` and `screens.ts`. Proven by 5 integration tests
and 5 unit tests (plus 3 cases in `tests/sections.test.ts`); checked on a local copy of
the app against the stand-in S3 server; rehearsed on a local restore of the production
backup, rollback and re-apply included: every existing row unchanged. Decisions D85–D92
in [06-decisions.md](06-decisions.md); applying it is in the runbook (§4).

**Registry increment 4e, ranks by stage and the lists of courses and studies (built;
live on production since 2026-12-10):** migration `20261210180000_stage_ranks_and_course_lists` (2 new
tables, 5 new columns, 2 indexes, 2 CHECKs, 4 functions, 18 new ranks, the six combined
ranks of 4b deactivated; nothing dropped or deleted). Each rank is its own entry of one
stage (the cubs' جرموز to أكيلا, the scouts' كشاف to قائد, the rovers' جوال to شيخ عشيرة),
and a record takes its rank's stage. Courses and studies are chosen from named lists,
kept by troop-level records staff (who can also type a new name while adding one), and
each course or study is a session held in a year. The new page **الدورات والدراسات**
lists them; each entry's page shows its sessions by year and their participants, within
the reader's member scope. Renaming an entry renames its sessions and reopens its
participants' sections. The database keeps the names unique, the sessions' copies of
their entry's name, the years and the ranks' stages. Services in
`src/modules/registry/course-lists.ts` and `scouting.ts`, pages under
`src/app/admin/(protected)/courses` and `studies`. Proven by 6 integration tests in
`tests/integration/course-lists.int.ts` and the updated `scouting.int.ts`. Checked on a
local copy of the app on sample data, and rehearsed on a local restore of the production
backup, rollback and re-apply included: no existing row changed except the deactivated
ranks and sessions' cleaned spellings. Decisions D93–D98 in
[06-decisions.md](06-decisions.md); applying it is in the runbook (§4).

**Registry increment 7a, activities and the attendance sheet (built; live on production
since 2026-12-11):** migration `20261210220000_activities_attendance`
(5 new tables, 2 enums, 8 CHECKs, 2 unique indexes, 4 functions, 10 activity types, 2 new
roles; nothing dropped or deleted). Activities are held at troop, unit or group level
and created by the secretaries: two new roles, أمين سرّ الوحدة and أمين سرّ المجموعة,
and the troop secretary. Attendance is taken day by day by the unit's and the group's
secretaries: حاضر، متأخّر، غائب، بعذر, with an optional note, and guests by name. The
troop leader and the group leader now read and no longer record; the migration moves
three permissions, audited. The database keeps an activity's place fixed, attendance to
the days that have come, one row per member and day, each row's unit and group as they
were that day, and nothing deleted. The new page **الأنشطة والحضور**
(`/admin/scouting-activities`), each activity's page with its day sheet, the types list,
and the «الحضور» tab on a member's page. Services in `src/modules/registry/activities.ts`
and `activity-screens.ts`. Proven by 10 integration tests in
`tests/integration/activities.int.ts` and the updated `authorization.int.ts` and
`portal.int.ts`. Checked on a local copy of the app on sample data with seven accounts,
and rehearsed on a local restore of the production backup, rollback and re-apply
included. Decisions D99–D103 in [06-decisions.md](06-decisions.md); applying it is in the
runbook (§4).

**The secretaries read their members' files (built; live on production since 2026-12-11):**
migration `20261211120000_secretaries_read_members`, configuration only. On the user's
answer of 2026-12-11, the unit and group secretaries gain `members.read`,
`members.personal.read` and `members.health.read` for their unit or group: the member's
page, profile with the emergency contacts, health page (each opening logged), documents
and attendance tab, read only. Only the system administrator may grant these roles now.
Tests in `tests/integration/activities.int.ts` and `authorization.int.ts`; rehearsed on a
local restore of the production backup, rollback included. Decision D104; applying it is
in the runbook (§4).

**Registry increment 7b, the attendance summaries (built; live on production since 2026-12-11):**
no migration. «ملخّص الحضور» (`/admin/scouting-activities/summary`): each unit's two rates
over a period (question 14: present ÷ (present + absent), and present ÷ every recorded
day; «متأخّر» counts as present), then a unit's table of members and who missed its last
3 weekly meetings without excuse (question 15). The member's «الحضور» tab gains the
period and the rates; «حسابي» gains «حضوري», the member's own days without notes
(question 16); the home page shows a «غياب متكرّر» card. Every figure counts the rows the
reader may see. Services in `src/modules/registry/attendance-stats.ts` (pure) and
`attendance-summary.ts`. Proven by `tests/attendance-stats.test.ts` and
`tests/integration/attendance-summary.int.ts`, and checked on a local copy of the app on
sample data. Decision D105; deploying it is in the runbook (§4).

**Registry increment 8a, the badge catalogue (built; live on production since 2026-12-14):**
migration `20261214120000_badge_catalogue` (4 new tables, 1 enum, 1 new nullable column,
the Arab Scout Region's four guides seeded: 271 badges, 1,778 requirements, the scouts'
10 medals, with their pictures). «دليل الشارات» (`/admin/badges`) for every account; those
who manage reference data correct, withdraw and add the troop's own badges; each unit uses
its stage's guide unless set otherwise on its page. Decision D107; design in
[08-badges-progression.md](08-badges-progression.md); applying it is in the runbook (§4).

**Registry increment 8b, members' badges (built; live on production since 2026-12-14):**
migration `20261214180000_member_badges` (3 new tables, 10 CHECKs, 3 partial unique
indexes, 5 functions, 11 triggers, one new permission; nothing dropped or deleted). On
the user's rule of 2026-12-14, only the troop secretary gives members their badges
(`badges.manage`): choosing, ticking requirements, awarding, presenting, correcting,
stopping and removing with a reason; «من يمنح الشارات» on `/admin/badges` lets the system
administrator give the same to the unit leaders or the unit secretaries, for their own
unit's members, and take it back. The database holds the badge's rule, the unit's guide,
dates in order, frozen requirements once earned and nothing deleted. A member's
«الشارات» tab, the unit's «سجلّ التقدّم الشخصي», «متابعة الشارات» with a home card, who
earned each badge, and «شاراتي» in «حسابي». Every registry transaction now checks the
rules deferred to commit before committing (Prisma 5 doesn't report a failed commit).
Proven by `tests/integration/member-badges.int.ts`, `tests/badge-progress.test.ts` and
the updated `authorization.int.ts`; checked on a local copy of the app with seven
accounts, and rehearsed on a local restore of the production backup, rollback and
re-apply included. Decision D108; applying it is in the runbook (§4).

**Registry increment 9a, join applications received and followed up (built; live on
production since 2026-12-14, the form closed until the troop opens it):** migration `20261214220000_join_applications` (3 enums,
5 new tables with RLS, 17 CHECKs, 5 functions, 7 triggers, the settings' one row closed;
nothing dropped). On the troop's answers of 2026-12-14 (D109): anyone may fill the form
(`/join/apply`), stating their relation to the child, for up to 5 children of one family;
the troop secretary receives and follows applications up (`applications.read`,
`applications.process`), the troop leader reads them and no longer processes them. The
form is closed until the troop opens it from «طلبات الانتساب» (`/admin/applications`),
which also holds the list, each application's page (take it, steps with a reason where
needed, dated notes, corrections, the family's phones as links), and «حذف بيانات الطلب»
by hand once an application is declined, withdrawn or set aside. A home card counts the
new ones. Against abuse: a hidden field, a signed form token (4 seconds to 12 hours), 20
forms per hour per connection and 5 per day per phone; blocked attempts are logged
without their content, and the audit log never holds an applicant's personal data. The
database holds the steps, who changes what and when, and nothing deleted. Proven by
`tests/join-rules.test.ts` and `tests/integration/join-applications.int.ts`, with the
updated `authorization.int.ts`; checked on a local copy of the app, and rehearsed on a
local restore of the production backup, rollback and re-apply included. Design in
[09-join-applications.md](09-join-applications.md); applying it is in the runbook (§4).
Afterwards, at the user's request (2026-12-14, no migration): the form no longer asks
about earlier scouting, and the form and both system screens were redesigned (09 §7; the
runbook's "Deploying the join applications' redesign").

**Registry increment 9b, accepting a join application, and the troop's four stages (built;
live on production since 2026-12-14):** migrations `20261215100000_four_stages`
and `20261215110000_join_accepting`. On the user's answers of 2026-12-14 (D110): four
stages by age, «الجراميز والزهرات» (the cubs renamed) 7–10, «الكشافة والمرشدات» 10–14, the new
«الكشاف المتقدّم» 14–17 (the two 15–17 units move to it) and «الجوّالة والدليلات» 17–24, a
birthday moving the child to the next stage; the ages are the stages' own (edited in
«المهام والمراحل», never two stages sharing an age) and the website follows them (stage
pages, a new page for the advanced stage, four cards on the home page). Accepting
(«قبول الطلب», troop secretary) creates the member («مسودّة») from the form's data and
places them in the unit chosen from the joining day, suggested by the stage of the age on
that day and the unit's gender (any unit allowed); possible duplicates are shown first;
the application is «مقبول» and linked to the member, whose file then opens to be completed;
«الاشتراك» is followed up (paid on a day or not, with a note; the list's «لم يُدفع
الاشتراك»). Proven by `tests/stage-ages.test.ts` and
`tests/integration/joining-accepted.int.ts`, with the updated stage and badge tests;
checked on a local copy of the app (HTTP and a headless browser). Design in
[09-join-applications.md](09-join-applications.md); applying it is in the runbook (§4).

**Registry increment 10a, reports and downloads (live 2026-12-15):**
migration `20261215120000_reports_troop_secretary`. «التقارير» for every holder of
`reports.view`, in their scope: the troop on a day, the year's movement, moving up between
stages, files to complete, positions and vacancies, attendance, join applications; each
printable, and downloadable as Excel (every table and an «معلومات» sheet) or CSV by those
with `reports.export` (the troop leader and, with the migration, the troop secretary, D111
question 6). Nothing is stored; each download is logged without a value. Counting rules
in D112 and [10-reports-exports.md](10-reports-exports.md) §9. Proven by
`tests/report-rules.test.ts`, `tests/sheet-files.test.ts` and
`tests/integration/reports.int.ts`; checked on a local copy of the app and rehearsed on a
local copy of production's data, rollback and re-apply included; applying it is in the
runbook (§4).

**Registry increment 10b, member lists with chosen columns (live 2026-12-15; no
migration):** «قائمة الأعضاء» in «التقارير», and from the «الأعضاء» screen with its
filters: the members a reader sees, with the columns they choose among the fields they may
read that may be exported (core fields always, the troop's own when «يُصدَّر» is on; never
health data or a file); each cell checked again on its member. Printable, and downloadable
by those with `reports.export` or `members.export` (a P or R column: `members.export`
only); the Excel file's «معلومات» sheet names the columns and warns when it holds personal
data; each download logged with the columns' keys, without a value. Rules in D113 and
[10-reports-exports.md](10-reports-exports.md) §10. Proven by `tests/member-lists.test.ts`
and `tests/integration/member-lists.int.ts`; checked on a local copy of the app. Deploying
it is in the runbook (§4).

**Registry increment 10c, an activity's health sheet (built 2026-12-15; no migration):**
«الورقة الصحية» from an activity's page (and pointed to from «التقارير»): for one day of
the activity, the members expected as on the attendance sheet and those added by name,
with their blood type, chronic diseases, regular medication, medication allergies, glasses
and emergency contacts. Only for readers of each member's health data (the contacts also
need personal reading); on the screen and printed only, never downloaded; each opening
logged per member as the health page is. Rules in D114 and
[10-reports-exports.md](10-reports-exports.md) §11. Proven by `tests/health-sheet.test.ts`
and `tests/integration/health-sheet.int.ts`; checked on a local copy of the app, printed
included. Deploying it is in the runbook (§4).

**Registry increment 12a, the troop's offices and their access (built and live on production 2026-12-16):**
migration `20261215180000_offices_access` (1 new table, 1 enum, 5 new columns, 4 new
triggers, 12 roles, 9 positions; nothing dropped). The missing offices of the troop, of
each unit and of each group, named with their stage's words; each position names a role,
and appointing a member who has an account gives it where the appointment is, at once or
after a confirmation, until the appointment ends; the leader of each level sets what its
offices may do in «صلاحيات المهامّ»; the training leader keeps the courses and studies; the
troop secretary writes health data; «أمين السجلّ» and «المسؤول الصحي» are retired. The
migration gives nobody access by itself. Rules in D115–D116 and
[12-offices.md](12-offices.md) §16. Proven by `tests/office-options.test.ts` and
`tests/integration/offices.int.ts`; checked on a local copy of the app and rehearsed on a
local copy of production's data, rollback and re-apply included; how it was applied is in
the runbook (§4).

**Registry increment 12a2, the units' secretaries' health edits (built and live on production 2026-12-16; removed in 14b, D132):**
migration `20261216120000_health_change_requests` (2 new tables, 1 enum, 2 triggers, one
permission for the unit secretary's role; one check made stricter; nothing dropped). The
troop secretary may let the units' secretaries propose changes to their members' health
data, in «التعديلات الصحية»; the setting is off as shipped. A proposal changes nothing until
the troop secretary approves it; until then the health page and the activities' health
sheets show that it waits. Closed proposals keep no medical answer. Rules in D117 and
[12-offices.md](12-offices.md) §17. Proven by `tests/health-rules.test.ts` and
`tests/integration/health-edits.int.ts`; checked on a local copy of the app and rehearsed on
a local copy of production's data, rollback and re-apply included; how it was applied is
in the runbook (§4).

**Registry increment 12b1, the letters (built and live on production 2026-12-16):**
migration `20261216200000_letters` (3 new tables, 2 enums, 3 triggers, three permissions for
the offices' roles; nothing dropped). «الصادر والوارد»: the troop, each unit and each group
keep a register of the letters they send and receive, numbered by the database as in the
book, with the letters' files in the private bucket. A letter from one level to another
waits at the receiver until their secretary gives it a number; each side then sees the
other's. Rules in D118 and [12-offices.md](12-offices.md) §18. Proven by
`tests/letter-rules.test.ts` and `tests/integration/letters.int.ts`; checked on a local copy
of the app and rehearsed on a local copy of production's data, rollback and re-apply
included; how it was applied is in the runbook (§4).

**Registry increment 12b2, the minutes (built and live on production 2026-12-16):** migration
`20261217090000_meetings` (4 new tables, 3 enums, 4 triggers, four permissions for the
offices' roles; the registers' file tables may now belong to a meeting; nothing dropped).
«محاضر الجلسات»: the troop's council, each unit's and each group call their meetings and keep
their minutes, written in the system, uploaded as a file, or both. The secretary closes them,
the leader approves them, and they are frozen (since 12b3 the closing alone makes them final,
D120); the tasks and decisions are followed up. Rules
in D119 and [12-offices.md](12-offices.md) §19. Proven by `tests/meeting-rules.test.ts` and
`tests/integration/meetings.int.ts`; checked on a local copy of the app and rehearsed on a
local copy of production's data, rollback and re-apply included; how it was applied is in the
runbook (§4).

**Registry increment 12b3, the councils' details (live 2026-12-17: the code at 11:33 UTC,
the migration at 11:54 UTC):** migration `20261217120000_councils_details` (data only:
four role permissions given, the leaders' `meetings.approve` taken, four descriptions, a
title). Nobody approves the minutes: the secretary's closing makes them final. A unit's
leader and secretary read their groups' letters and minutes; the council of a cubs' unit is
«مجلس الصخرة», its leaders from بالو up and all its offices, not كا; a group is its own
council. Rules in D120 and
[12-offices.md](12-offices.md) §20. Proven by `tests/meeting-rules.test.ts`,
`tests/integration/meetings.int.ts` and `letters.int.ts`; how to apply it is in the runbook
(§4).

**Registry increment 12c1, the funds (live 2026-12-17: the migration at 13:49 UTC, the code
at 13:52 UTC):** migration
`20261217180000_funds` (2 new tables, 3 enums, 2 triggers; the registers' file tables may now
belong to an entry; four permissions for seven roles; nothing dropped). «الصناديق»: the troop,
each unit and each group keep a cash book in dollars and in pounds, numbered by the database,
with its invoices in the private bucket, the month's report in figures and in words, and the
year's statement. The troop's treasurer audits the units' and the groups' funds, and what they
audited is locked. Rules in D121 and [12-offices.md](12-offices.md) §21. Proven by
`tests/fund-rules.test.ts` and `tests/integration/funds.int.ts`; checked on a local copy of the
app and rehearsed on a local copy of production's data, rollback and re-apply included; how
it was applied is in the runbook (§4).

**Registry increment 12c2, the dues (live 2026-12-17: the migration at 18:50 UTC, the code
at 18:54 UTC):** migration
`20261218120000_dues` (8 new tables, 2 enums, their guards; no permission added; nothing
dropped). «الاشتراكات»: a fund's treasurer keeps dues plans, each with its rates (weekly,
monthly or yearly, in dollars or pounds), whom it concerns and who collects (the fund itself,
each unit or each group); the collectors tick a grid of members by periods, and each
collection is one entry of their cash book. Exemptions in whole or in part, payments cancelled
and recorded again, and «تسليم», handing money to another fund of the branch, received by its
treasurer. The troop's circular 2026/15, editable: a rate may give siblings and council
members their own amounts and exempt the later siblings; siblings are linked once in the
members' files («الإخوة في الفوج»), and council members are those holding a position at the
troop's or a unit's level. Rules in D122, D123 and [12-offices.md](12-offices.md) §22. Proven by
`tests/dues-rules.test.ts` and `tests/integration/dues.int.ts`; checked on a local copy of the
app and rehearsed on a local copy of production's data, rollback and re-apply included; how
it was applied is in the runbook (§4).

**Registry increment 12d, the stores (live 2026-12-18: the migration at 14:23 UTC, the code
at 14:39 UTC):** migration
`20261219120000_equipment` (6 new tables, 5 enums, their guards; 3 permissions,
`equipment.read`, `equipment.oversee` and `equipment.manage`, given to the leaders, the deputy
and the equipment officers; nothing dropped). «التجهيزات»: each level's equipment officer keeps
its store, سجلّ الممتلكات: a line per thing and condition, with its serial, quantity, value and
source; what leaves a line (lost, damaged, given), moves to another level's store or changes
condition is a movement, and a new line where it lands. سجلّ الإعارة: loans to a member, another
level or someone outside, each line returned once, what didn't come back lost, the overdue ones
on the keeper's home page. The month's report is a stocktake, recorded on its day, never
changed, printed for the keeper's and the leader's signatures. Rules in D124 and
[12-offices.md](12-offices.md) §23. Proven by `tests/equipment-rules.test.ts` and
`tests/integration/equipment.int.ts`; checked on a local copy of the app and rehearsed on a
local copy of production's data, rollback and re-apply included; how it was applied is in
the runbook (§4).

**Registry increment 13a, the official form as the troop names it (live 2026-12-18: the
migration at 18:12 UTC, the code at 18:17 UTC):** migration `20261220120000_form_core_fields` (no table, no column, no data:
two functions and a trigger added, two functions replaced; version 1 stays as published).
Under «استمارة الملف», a draft renames and reorders the official fields and sections, and
hides the 14 official fields nothing else reads (place of birth, marital status, the
personal phone, the e-mail, the mother's maiden name, the nationality and civil registry,
«هل يعمل حاليًا؟» with the current job, the two scouting dates, languages, hobbies); the
review before publishing counts the members with a value in each. Once published, every
page that names the member's data follows the names and the order: the member's profile,
scouting and health pages, «معلومات إضافية», verification, حسابي, the health sheet, the
proposed health changes, the member lists. A hidden field is no longer asked nor required;
a value already stored stays, read only, marked «(لم يعد يُطلب)», and a value sent for it is
ignored. A section left with nothing asked needs no review. The database refuses hiding any
other official field, disabling an official section, and a verified file missing a section
that asks a field. Rules in D125 and [13-form-builder-2.md](13-form-builder-2.md) §1.
Proven by `tests/form-builder.test.ts` and `tests/integration/form-core.int.ts`; checked on a
local copy of the app and rehearsed on a local copy of production's data, rollback and
re-apply included; how it was applied is in the runbook (§4).

**Registry increment 13b, forms and default values (live 2026-12-18: the migration at
18:59 UTC, the code at 19:03 UTC):** migration `20261221120000_field_defaults` (one empty column, one function
replaced, one check widened; no table, no data). Under «استمارة الملف», a custom field that is
not a file may have a default value, of its type and among its active choices (never «غير
معروف»), checked when set, by the database and before publishing. A member's form starts
with it when the member has no value and no explicit answer, under «قيمة مقترحة», and stores
it only when saved; publishing writes nothing. While a form is filled, the troop's fields
that depend on its other answers appear and disappear; the server still decides when saving,
and a field hidden then keeps its stored value. حسابي shows, read only, the troop's own
fields a member may read of themselves (general or personal, without access rules, not
health). The explicit answers («غير معروف», «لا ينطبق») can now be recorded on the troop's own
fields: 4c's key check refused the keys the builder makes. Rules in D125 and
[13-form-builder-2.md](13-form-builder-2.md) §2. Proven by `tests/form-builder.test.ts` and
`tests/integration/form-defaults.int.ts`; checked on a local copy of the app and rehearsed
on a local copy of production's data, rollback and re-apply included; how it was applied is
in the runbook (§4).

**Registry increment 13c, sections and fields per member category (live 2026-12-19: the
migration at 10:13 UTC, the code at 10:18 UTC):** migration `20261222120000_form_categories` (one enum, one
empty table, five functions, one function replaced; no data). Under «استمارة الملف», a section
of the troop's own, the employment, leadership and general sections, and a custom field may be
limited to member categories, «من يُطلب منه»: the stage of the member's current unit, and the
leaders (a leadership position of the troop or of a unit held today, the senior patrol leader
excepted). Several combine with "or"; none asks everyone. Outside them a section or field isn't
asked of the member: not in their forms, its required fields not counted, nothing to review;
what they stored stays, shown read only, and their lists of jobs, leadership records and
languages keep their entries, read only. A member who changes unit or position has the form of
their new category; nothing is written or removed. The database reads the categories the same
way before a file becomes verified. Rules in D125 and [13-form-builder-2.md](13-form-builder-2.md)
§3. Proven by `tests/form-builder.test.ts` and `tests/integration/form-categories.int.ts`;
checked on a local copy of the app and rehearsed on a local copy of production's data, rollback
and re-apply included; how it was applied is in the runbook (§4).

**Registry increment 13d, changing a field's type, and what changed (live 2026-12-19: the
migration at 19:55 UTC, the code at 20:00 UTC):** migration `20261223120000_field_conversion` (one nullable column and its
index and key, one function replaced; no data). Under «استمارة الملف», a field of the troop's
own changes type only through a new field that replaces it:
- **in a draft, «تغيير النوع».** The new field takes the old one's place and rules. Before
  it is made, a preview shows what each stored value would become, and which values
  wouldn't. The old field is disabled, with every value kept;
- **once published, «نقل القيم».** Each member's value is converted into the new field, by
  someone who may read the old value and write the new one. A value already there is never
  replaced. What doesn't convert is listed by member, for a person to enter by hand. Each
  move is an audited edit of the member's section.

Dates are read day first. Files, official fields and health fields don't change type. Each
version of the form shows what changed since the one before, and the publish page shows the
draft's changes. Rules in D125 and [13-form-builder-2.md](13-form-builder-2.md) §4.1. Proven
by `tests/field-conversion.test.ts` and `tests/integration/form-conversion.int.ts`; checked on
a local copy of the app and rehearsed on a local copy of production's data, rollback and
re-apply included; how it was applied is in the runbook (§4).

**Registry increment 14a, who does what (live 2026-12-21: the migration at 10:23 UTC, the
code at 10:26 UTC):** migration `20261224120000_roles_review` (no table or column; role rows, one
check and one guard replaced). From the user's review of every rule:
- **no system administrator.** The troop leader is the top account: they give any role
  (theirs too) and any office access but health, and confirm the offices whose work their own
  role only reads (D126);
- **the accounts** are the troop secretary's, within what they hold (D127);
- **sign-in says what is wrong**: no such account, wrong password, suspended, no password
  yet; the member code works without «RF» (D128);
- **the site's content** is the media officer's, never an office's (D129);
- **a leader gives an office anything they hold there**, and takes away only that; only the
  leaders' own offices are fixed (D130);
- the troop secretary takes attendance anywhere; a unit's secretary places members in its
  groups; a unit's leader makes its groups and reads its groups' funds and stores; every
  level's leader and secretary download their lists; scopes read «الفوج» and «مجموعة
  صغيرة» (D131).

Proven by `tests/office-options.test.ts` and the integration tests (authorization, offices,
portal, auth, activities, funds, equipment, letters, member lists, badges); rehearsed on a
local copy of production's data, rollback and re-apply included (runbook §4).

**Registry increment 14b, what is removed and former members (live 2026-12-21: the migration
at 12:26 UTC, the code at 12:30 UTC):** migration `20261225120000_removals` (no table or column;
role permissions, office options, one setting and five roles' descriptions). From the
user's review:
- **health goes with the file**, by the user's explicit choice against the original rule:
  whoever opens a member's file reads their health data, whoever edits their personal data
  edits it; no health permission, no health download, no units' secretaries' proposals;
  every opening still logged (D132);
- **former members for the units' and groups' leaders**: «السابقون» lists who left their
  unit or group, when and why; their file opens read only, without health (D133);
- **no verification** of files or documents, **no deletion** of documents; nothing stored
  is removed. «غير معروف / لا ينطبق» move to the personal data page (D134).

Proven by `tests/health-rules.test.ts`, `tests/office-options.test.ts` and the integration
tests (`health-follows-file`, `former-members`, `field-responses`, authorization, profile,
documents, reports, member lists and the rest rewritten where the rules changed);
rehearsed on a local copy of production's data, rollback and re-apply included (runbook
§4).

**Increment 15, speed and the admin's look (live 2026-12-21 at 16:48 UTC; no migration):** asked for by the
user ("enhance the UI/UX to the max, and enhance the speed of the system"):
- **speed** (D135): the server's functions move to Frankfurt (`fra1`, in `vercel.json`), next
  to the database, which they reached across the Atlantic; a page reads a reader's grants
  and a member's place once; the published form is kept in memory per version, frozen.
  Measured locally over 44 page views: 1,384 statements before, 1,068 after (a member's
  profile 97 to 48, the troop leader's home 41 to 22);
- **look** (D136): the menu grouped by work, with icons, the site's content folded into one
  block with its own page; a page search (Ctrl+K) for pages and for members within the
  reader's scope; a progress bar; the home page with what waits first; filters without a
  reload, the member list as cards on phones; headers, tables, tabs and empty states
  restyled.

Proven by the integration tests (`config`: the published form read once per version and
frozen; `former-members`: the search finds exactly the members whose file the reader
opens), the rest unchanged; checked in the built app at desktop and phone widths (runbook
§4).

**Not built yet**, in the order the user chose (2026-12-10, 2026-12-15, 2026-12-18, then
2026-12-21):
- the import (6), last.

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
| D28–D34 | One-time password links sent by hand (token after `#`, only its hash stored); issuing one follows the no-escalation rule; the member's own page is read-only; sign-in with the member code; menu by role, checks in the services; 12-character passwords; link rules in the database | See [06-decisions.md](06-decisions.md) | An email service now (none set up yet; can be added without changing the rules) |
| D35–D44 | Increment 4 in four parts; profile sections by sensitivity class; health on its own audited page, written by the health officer only; the member sees their personal sections, not restricted or health data; the audit log names changed fields, never values; wrong entries removed (kept, with a reason) by troop-level registry staff; one current address; phones typed + E.164; editable reference lists without an invented ranking; "not provided" is never "no" | See [06-decisions.md](06-decisions.md) | Before/after values in the audit log (would show personal and health data to audit readers) |
| D61–D68 | A versioned configuration (draft, preview, validation, impact, publication; published versions frozen); version 1 = 4c's rules; core fields change only their required rule and explicit answers; custom fields with fixed key, type, section and floor; health pinned; access rules only narrow; conditions evaluated by the server, never revealing a more sensitive answer; completion and verification follow the published version | See [06-decisions.md](06-decisions.md) | Rendering every page from the configuration now (would rewrite the core pages and their domain rules); a JSON blob per member (no typing, no integrity) |
| D69–D77 | Member documents by category and class (never general; identity restricted, medical health); upload straight to the private bucket with a signed URL for the exact type and length, checked again by the server; every opening audited, 60-second links on R2's origin; reviewed once, never by the uploader; replaced, withdrawn or purged, never deleted; health documents purged 2 years after the membership ended | See [06-decisions.md](06-decisions.md) | Uploads through the site (Vercel's 4.5 MB request limit; the file would pass through the app); deleting withdrawn documents' records (loses the history) |
| D55–D60 | Completion computed from the form's required fields; explicit "unknown / not applicable" answers, never "N.A." values; nine verified sections (health apart); four eyes on the section's last editor and no review of a changed view, both in the database; verified only when every section is; an edit reopens its section; an التحقّق page and a list filter | See [06-decisions.md](06-decisions.md) | A stored "complete" flag (goes stale); four eyes on the file's last editor (too coarse: one edit anywhere would block the whole review) |
| D45–D54 | Sections 6–8 are general data; the records are the secretariat's (`records.write` for the troop secretary and the registry officer only); each rank its own record (history kept); the stage stays derived from the unit and the current placement is shown, not copied; the previous troop never places anyone; ranks attained, not assigned, with no invented seniority; courses and studies shared by their participants, edited at troop level; one record per wood badge level; current or previous leadership memberships by explicit flag; unticked languages and hobbies kept, hidden; certificates with documents (5) and verification with 4c; removal at troop level; the member sees their scouting sections | See [06-decisions.md](06-decisions.md) | Copying the current unit, stage or appointment into the scouting section (two places to keep in sync) |

## Verify the design yourself

Requires a local PostgreSQL (never production; the commands refuse non-local databases
where it matters).

```sh
pnpm test                       # 134 unit tests
TEST_DATABASE_URL=postgresql://user@127.0.0.1:5432/rf_app_test pnpm test:integration
                                # wipes and migrates that *_test database, then runs tests/integration
npx tsc --noEmit
```

`tests/integration/registry.int.ts` exercises the business rules through the services
(scenarios 1–7 and 12 of the brief, concurrency included); `registry-db.int.ts` attacks the
same rules with raw SQL that bypasses the services, and checks Row Level Security on every
table and the seeded reference data; `authorization.int.ts` covers scenarios 8–10, roles,
scopes, protected health permissions and the account rules; `auth.int.ts` covers sign-in
and session revocation; `portal.int.ts` covers the one-time links, member-code sign-in, the
member's own page and the screens' read models; `profile.int.ts` covers the profile
sections and the health page (who reads and writes each class, audited health reads, entries
reached by their own id, removal, the member's own view, raw-SQL attacks); `scouting.int.ts`
covers sections 6–8 (who writes each kind of record, the history of ranks, records reached by their own id,
removal, shared courses and studies, wood badges, current and previous periods, languages
and hobbies, the screens, the member's own view, raw-SQL attacks); `verification.int.ts`
covers completion and four-eyes verification (required fields per class, explicit answers,
the whole workflow, stale views, shared courses, raw-SQL attacks, the page and list);
`config.int.ts` covers the configurable profile (drafts and frozen versions, core and
custom fields, validation, impact and publication, custom values with their permissions
and conditions, access rules, custom sections in verification, raw-SQL attacks);
`documents.int.ts` covers member documents (who uploads, opens, reviews and purges each
class, the upload checks, four eyes, replacement, withdrawal, retention, the screens,
raw-SQL attacks). 112 integration tests in all.

The proposed files (`proposed-schema.prisma`, `proposed-integrity.sql` and its scenarios)
describe the **whole** registry as approved. The part built so far now lives in
`prisma/schema.prisma` and the `20261207120000_registry_org_core` and
`20261207140000_accounts_and_roles`, `20261207160000_account_links`,
`20261207180000_profile_sections_1_5`, `20261208120000_profile_sections_6_8` and
`20261208180000_profile_verification`, `20261209120000_profile_configuration` and
`20261209180000_member_documents` migrations (the proposal's `PasswordToken` became
`AccountLink`), which are authoritative where they differ (see the header of `proposed-schema.prisma`). The proposed
files are no longer meant to be appended to the current schema; each later increment
moves its part into a migration, with tests, the same way.
