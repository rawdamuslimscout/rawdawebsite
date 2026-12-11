# 06: Decisions of 2026-12-07 (answers to the troop's questions)

The design package (02–05) was **approved** on 2026-12-07, together with answers to the 17
questions in [questions-ar.md](questions-ar.md). This page records each answer, what it
means for the system, and where it is implemented. Where an answer left room for
interpretation, the reading used was marked and then confirmed by the troop on
2026-12-07 **(confirmed: …)**.

## Answers and their consequences

| # | Question | Decision | Implemented |
|---|---|---|---|
| 1 | Scope | **The troop only** (فوج روضة الفيحاء). People who came from other troops keep that information (previous troop). The troop has units (وحدات / فرق), each unit has groups (طليعة or another name, by stage). | Increment 1 (units = existing `OrgNode` units; groups = `ScoutGroup`). Previous troop: with Section 6 (increment 4) |
| 2 | Position levels and limits | **Confirmed as proposed**: group / unit / troop levels; at most 1 group leader per group, 1 unit leader per unit, 1 troop training leader, 1 troop leader; the others unlimited. Two different positions for one person: allowed; the same one twice: not. | Increment 1 (DB-enforced, race-safe) |
| 3 | Positions list | **Editable.** The principal positions are seeded and are the same in every unit, with stage-specific titles. **A unit's leadership can create, edit and archive its unit's own positions** (confirmed: the principal positions themselves are edited by troop administrators only). | Increment 1: 11 principal positions + unit-specific positions; increment 2 enforces who edits which |
| 4 | Stage | **Derived from the unit**, terminology from the troop's table (below). | Increment 1 (`StageDefinition`, linked to the public stage pages) |
| 5 | Gender vs unit | **Warning only**, never a block. | Increment 1 (`UnitProfile.gender`, warning on placement) |
| 6 | Membership statuses | **ACTIVE / SUSPENDED / ENDED**, ENDED with a reason (withdrew, moved to another troop, deceased, other + text). Separate from the activity status (active / inactive / away). | Increment 1 (append-only histories) |
| 7 | Member number | **No association number yet** (a field is kept for it). The system generates a **random** code for everyone: `RF-1234-5678` (below). | Increment 1 |
| 8 | Graduation / employment values | **Proposed defaults accepted.** | Section 2/4 (increment 4) |
| 9 | Who sees health data | **The unit leader (their unit's members) and the secretary (أمين السر)** (confirmed: the troop secretary, for the whole troop). Still protected: granted explicitly, every read audited, never included in "all permissions". | Increment 2 (health read in the unit leader and troop secretary roles, protected-permission rules) + health section with read auditing (increment 4) |
| 10 | Retention | Not answered: the proposed default stands. Health data and medical documents are purged **2 years after membership ends**; the scouting record (ranks, degrees, courses) is kept. Configurable. | Documents (increment 5) |
| 11 | Emergency contacts | **Both**: the unit leader (their unit) and the secretary. | Increment 2 (personal-data read in both roles); the contacts themselves with their section (increment 4) |
| 12 | Guardian consent | **Not needed** in the system. | — |
| 13 | Former members | Visible to the **troop leader and the troop secretary**. For each departure they decide whether **the unit the member left can still see them** (off by default). | Flag: increment 1 (`UnitMembership.formerUnitMayView`); enforced in increment 2 (D18, D19) |
| 14 | Four-eyes verification | **Yes**: the reviewer must not be the last editor of the section. | Verification workflow (increment 4) |
| 15 | Member accounts | **Yes**: members get their own sign-in. Plus a free way to have `name@rawdamuslimscout.org` addresses (below). | Accounts, roles, link to a member: increment 2; members' own sign-in and invitations: increment 3 |
| 16 | Files | **Best practice**: PDF, JPEG, PNG, WebP; **10 MB** per file; uploaded straight to the private R2 bucket with a 5-minute presigned URL, checked by signature, served only through 60-second links after an authorization check. | Documents (increment 5) |
| 17 | Data | About **150 members**. | Import (increment 6) |

### Stage terminology (from the troop's table)

| | الأشبال والزهرات (7–10) | الكشافة والمرشدات (11–16) | الجوالة والدليلات (17+) |
|---|---|---|---|
| Unit | قطيع (باقة for girls) | فرقة | عشيرة |
| Unit named after | an animal | a Companion | a battle |
| Group | سداسية | طليعة | رهط |
| Groups named after | colours | animals | Companions |
| Unit leader | أكيلا | قائد | شيخ عشيرة |
| Assistants | بالو / باغيرا | معاون قائد / مساعد قائد | معاون قائد / مساعد قائد |
| Senior patrol leader | كا | عريف أول | رائد أكبر |
| Group leader | سادوس | عريف | رائد رهط |

Naming conventions are shown as guidance and never enforced. Every term is editable.

### Seeded principal positions

| Key | Generic title | Level | Category | Max holders | Stage titles |
|---|---|---|---|---|---|
| `group_leader` | عريف | GROUP | leadership | 1 per group | سادوس / عريف / رائد رهط |
| `senior_patrol_leader` | عريف أول | UNIT | leadership | — | كا / عريف أول / رائد أكبر |
| `assistant_moaawen` | معاون قائد | UNIT | leadership | — | بالو / – / – |
| `assistant_mosaed` | مساعد قائد | UNIT | leadership | — | باغيرا / – / – |
| `unit_leader` | قائد الوحدة | UNIT | leadership | 1 per unit | أكيلا / قائد / شيخ عشيرة |
| `unit_quartermaster` | أمين تجهيزات الوحدة | UNIT | administrative | — | |
| `troop_training_leader` | قائد تدريب الفوج | TROOP | leadership | 1 | |
| `deputy_troop_leader` | نائب عميد الفوج | TROOP | leadership | — | |
| `troop_leader` | عميد الفوج | TROOP | leadership | 1 | |
| `troop_secretary` | أمين سر الفوج | TROOP | administrative | — | |
| `troop_treasurer` | أمين صندوق الفوج | TROOP | administrative | — | |

Titles, limits, category and order are editable; the key and level of these principal
positions are fixed (appointments already given keep their meaning). A position with
appointments is archived, never deleted.

## Member code (question 7)

**`RF-1234-5678`**: 7 random digits (the first never 0) and a check digit (Luhn).

* **Random, not sequential**: it reveals neither join order nor troop size.
* **Digits only**: identical on Arabic and Latin keyboards (Arabic-Indic digits are accepted
  when typed), easy to read aloud, no 0/O or 1/I confusion, kept as text by spreadsheets
  thanks to the prefix.
* **Check digit**: a mistyped digit or two swapped neighbouring digits are caught before
  any lookup, so a typo never silently opens someone else's record.
* **Permanent**: unique, never changed, never reused (enforced by the database). Room for 9
  million codes; at 150 members a new code collides with an existing one about once in
  60,000 draws, and the system simply draws again.
* The association's official number, once it exists, goes in its own field
  (`associationNumber`), which is not assumed to be unique.
* The code is an identifier, **not a secret**: knowing it grants nothing.

## Email addresses on rawdamuslimscout.org (question 15)

Accounts don't need a mailbox: members sign in with their code (or a username) and a
password, and invitations and password resets go to an address they already use, or as a
one-time link an admin shares. For addresses on the troop's domain, the free options are:

1. **Cloudflare Email Routing (free, recommended for now).** The domain is already on
   Cloudflare (it serves media.rawdamuslimscout.org). `ahmad@rawdamuslimscout.org` forwards to
   Ahmad's Gmail or Outlook. Limits: 200 routing rules per domain and 200 verified destination
   addresses per account; each person confirms their destination once. It **receives
   only**: replying *as* the troop address needs an outgoing service (point 2), so start
   with **role addresses** (`leader@`, `secretary@`, one per unit) and add personal ones for
   leaders who want them; 150 members plus roles would approach the 200-rule cap.
2. **Resend (free tier) for the system's own emails**: invitations and password resets from
   `noreply@rawdamuslimscout.org`, 100 per day / 3,000 per month, after adding its DNS
   records (SPF/DKIM) in Cloudflare. Enough for 150 members.
3. **Real mailboxes for everyone**: Google Workspace for Nonprofits (free for registered
   non-profits) or Microsoft's non-profit offer. Eligibility in Lebanon and the
   association's registration documents must be checked first; worth applying to if
   members should send and receive from their troop address.

## Other decisions made while implementing increment 1

| # | Decision | Why |
|---|---|---|
| D10 | A unit's stage is derived through the public stage page the unit already points at (`OrgNode.stageId` → `ScoutStage` ← `StageDefinition.scoutStageId`) | One source of truth; nothing to keep in sync by hand |
| D11 | Periods are `[startDate, endDate)`: on its end date the member is already out. A transfer on day D ends the old unit on D and starts the new one on D | No double membership on the transfer day; one date to enter |
| D12 | Statuses change only by inserting a history row; a trigger updates the member in the same statement, and refuses a change that doesn't start from the current value | No status without history; two admins can't overwrite each other silently |
| D13 | Holder limits are enforced in the database under an advisory lock | Two simultaneous appointments can't both take the last seat |
| D14 | Suspension keeps the placement; ending the membership ends every placement and appointment on that date (one transaction); re-admission starts unplaced | Placement can't outlive membership; suspension is temporary (confirmed by the troop on 2026-12-07) |
| D15 | Until roles exist (increment 2), every existing admin acts as system administrator, as 04 §6 already planned; each service already passes its permission and the scope derived from stored data | The next increment changes one function, not every call site (done: superseded by increment 2) |
| D16 | The stray `JoinSchedule.leaders` declaration (added by mistake on 2026-12-06) is removed, and a migration drops that legacy column where it still exists. Production doesn't have it, so there it does nothing | The schema, the migration history and production agree again |

## Decisions made while implementing increment 2 (authorization)

| # | Decision | Why |
|---|---|---|
| D17 | Accounts are `User` rows, separate from `Member`. Today's admins were **copied** into `User` with the same ids, lower-cased usernames, the same password hash and session version, and the system administrator role (audited). The `Admin` table stays, unused, until a later migration drops it; meanwhile a trigger copies password and logout changes made by the previous release into `User` | Nobody loses access or their open session at the switch; the deploy has no window where a logout is lost; rollback stays possible |
| D18 | Former members (membership ENDED) are visible only with `members.former.read` at troop level: the troop leader and the troop secretary (and the system administrator, through "all permissions"). The registry officer doesn't see them. Re-admission needs the same | Question 13 named these two, narrowing the proposal (troop administration and registry officer) |
| D19 | The per-departure flag lets the unit the member left **read** general and personal data; never health, never changes. It applies to any departure, a transfer included | "Can still see them"; health stays with the member's current unit leader and the secretary (question 9) |
| D20 | A member with no current unit is visible at troop level only, so placing them needs troop-level placement rights; adding a member to a group needs rights on the member as well as on the group | A unit or group leader can't take in, and then see, someone outside their scope by sending an id |
| D21 | No escalation: granting or revoking a role, changing a role's permissions, (de)activating an account that holds roles: only within what the acting user holds for the whole troop; protected permissions only with `roles.grant.health`; an "all permissions" role only by someone who holds one. The system administrator holds `roles.grant.health` (04 §5) | Otherwise anyone who manages accounts could give themselves, or others, health access or full control |
| D22 | The database always keeps one active system administrator (revoking the last grant or deactivating its last holder is refused, under a lock) | The troop can't lock itself out, even by two simultaneous changes |
| D23 | Accounts are never deleted (the database refuses); deactivation signs the user out everywhere (the database bumps the session version), keeps their roles for a later reactivation, and never touches the member. Nobody deactivates their own account | The audit trail stays attributable; a member's record never depends on their account |
| D24 | The website-content pages need `site.content` (system administrator, troop leader, site editor). A signed-in user without it sees a "no access" page | The admin area will also serve unit leaders and members (increment 3), who don't edit the website |
| D25 | `AuditLog.adminId` keeps its column name and now holds the acting user's id | Renaming it would break the running release during the deploy; the ids are the same |
| D26 | The shipped roles follow 04 §6 as approved. Two consequences, each a one-line change to a role if the troop prefers otherwise: unit leaders don't create, rename or archive their unit's groups (`groups.manage` is with the troop leader and the system administrator), and they don't edit their members' data (that is the unit administrator role) | Nothing is granted beyond what was approved |
| D27 | Every `rf_*` database function has a fixed `search_path` | Hardening flagged by Supabase's security advisor |

## Decisions made while implementing increment 3 (admin screens and member accounts)

Readings marked **(to confirm)** interpret an answer that left room; each is a small
change if the troop prefers otherwise.

| # | Decision | Why |
|---|---|---|
| D28 | Passwords are set through a **one-time link** that an account administrator issues on the account's page and sends by hand (WhatsApp, SMS…); the site sends no email yet **(to confirm)**. The link is shown once; it is an invitation when the account has no password yet and a reset otherwise; it works once, for 24 hours; issuing a new one cancels the previous one. The secret is after `#` in the address (`/activate#…`), so it never reaches the server's logs or another site; the page removes it from the address bar. Only its SHA-256 is stored, and the audit log records who issued, cancelled or used a link, never the link itself. Setting the password ends every session of the account | No email service is set up yet; a link that is never stored, works once and dies within a day is safe to send by hand. An email service (e.g. Resend) can send the same link later without changing the rules |
| D29 | Issuing a link takes over the account, so it needs `users.manage` for the whole troop **and** the no-escalation rule on the account's roles (D21) **and**, when the account belongs to a member, the right to read that member's personal data. Linking an account to a member (when creating it or later) needs the same personal-data right; unlinking needs only `users.manage` | Otherwise someone who manages accounts could sign in as a leader with wider rights, or give an account of their own a view of a member's personal data that they themselves may not read |
| D30 | A member's own page (**حسابي**) is **read-only** and shows their general and personal data, current unit, groups and appointments, and past ones, with dates. It does not show the reasons, notes and status history the administration records, nor the former-unit visibility flags. Corrections go through the leaders **(to confirm)** | Question 15 asked for members' own sign-in; what they see of the administration's own notes was not specified, so the narrower reading is used. Whether members see their own health data is decided with that section (increment 4) |
| D31 | Members sign in with their username **or their member code** (`RF-1234-5678`; dashes, spaces, letter case and Arabic-Indic digits are accepted) **(to confirm)**. Every failure, including an account that has no password yet or is deactivated, gets the same answer, under the same rate limits | Members know their code; usernames can't look like a code, so the two never collide |
| D32 | The admin area's home page and **حسابي** are open to every signed-in account. The menu and the home cards show only the sections the account's roles open; every page and every change still asks the services, whatever the menu shows. Website content still needs `site.content` (D24) | Members and unit leaders use the same area as administrators, without seeing what they can't use |
| D33 | Passwords: at least 12 characters, at most 256, no composition rules; changing one's own password needs the current one, ends every session (including the current one), and is limited to 5 tries in 15 minutes. The public link page is limited to 10 tries in 15 minutes per network address | Length is what makes a password strong (NIST SP 800-63B); a stolen session can't silently change the password |
| D34 | The database enforces the link rules, whatever the application does: a link row is never deleted and what it was issued for never changes; at most one unused link per account; at most 24 hours; a used or cancelled link can't be reopened; an expired link can't be used (checked against the database clock) | The same "rules hold even if the code has a bug" principle as the rest of the registry (D5) |

## Decisions made while implementing increment 4a (profile sections 1–5)

Readings marked **(to confirm)** interpret an answer that left room; each is a small
change if the troop prefers otherwise.

| # | Decision | Why |
|---|---|---|
| D35 | Increment 4 is delivered in four parts, each with its own migration, tests and rehearsal: **4a** sections 1–5 (personal, education, address, employment, health, emergency contacts); **4b** sections 6–8 (scouting information, leadership information, general information); **4c** completion (required fields, conditional rules, "unknown / not applicable" answers) and four-eyes verification (question 14); **4d** the form builder (03) | Smaller migrations are easier to review, rehearse and roll back; health ships with its controls from the first day |
| D36 | The classes of 02 §6 as approved: **P** personal: place of birth, marital status, phones, email, family, addresses, education, employment, and the emergency contacts (question 11); **R** restricted: nationality, civil registry number and place; **H** health. The profile page (الملف الشخصي) shows each section only to readers holding its class's read permission on the member, and its forms only with the write permission. A column the reader may not see is never read from the database | The same "hidden means never selected" rule as the core record (increment 1) |
| D37 | Health has its own page (الملف الصحي). Opening it writes `member.health.read` to the audit log, in the same transaction, before the data is returned; a refused opening reads nothing and isn't logged as a read. Health appears nowhere else: not on the member's page, the profile page, lists or the member's own page. Only `members.health.write` changes it: in the shipped roles, the **health officer** alone (granted explicitly, by the system administrator who holds `roles.grant.health`). The unit leader and the troop secretary read it (question 9) but don't change it **(to confirm: who enters health data?)** | Question 9 named who reads health data, not who writes it; adding `members.health.write` to a role is a one-line change |
| D38 | The member's own page (**حسابي**) adds their personal sections (contact details, family, addresses, education, work, emergency contacts), read-only, without the administration's notes or removed entries; **not** their restricted data (nationality, civil registry) nor their health data **(to confirm)** | Extends D30's narrower reading; question 15 didn't say whether members see their own restricted or health data |
| D39 | Audit entries of profile changes name the fields that changed, never their values (02 §8 proposed before/after values) | The audit log is read with `audit.read`, a different permission from the data's class: copying values into it would show personal and health data to audit readers. A class-protected change history can be added later if the troop needs the old values |
| D40 | Entries of the multi-row sections (addresses, education, jobs, emergency contacts) are corrected in place (audited by field). A wrong entry is **removed**: kept, marked with who, when and why, and frozen; it stays visible to registry staff and disappears from the member's own page. Removing needs `members.personal.write` for the whole troop (registry officer, troop secretary, troop leader, system administrator) and a reason; a unit administrator adds and corrects but doesn't remove **(to confirm)**. The database refuses deleting these rows, moving them to another member, inserting them already removed, or changing a removed one | 02 §8: "removal only by the registry officer, with a mandatory reason"; nothing in a member's file is ever silently destroyed |
| D41 | Moving house: adding an address closes the current one on the new address's start date (a new address can't start before the current one); an address can also be marked "no longer current" without a new one. At most one current address per member (database). The address type (نوع العنوان) is free text until the troop fixes its values **(to confirm)** | 02 §4 section 3; the form names the field but not its values |
| D42 | Phone numbers are stored as typed and, when recognisable, normalized to E.164 for matching (02 §3): Lebanese numbers with or without 0, +961 or 00961, Arabic-Indic digits included; other countries only with + or 00. An unrecognisable number keeps its typed form with no normalized value: nothing is guessed. The employer's phone is stored as typed only | Duplicate detection (import, increment 6) needs one form; the typed form is what people recognise |
| D43 | The form's lists are reference tables (nationality, governorate, institution type, qualification, job title): keys never change (database), an option is deactivated rather than deleted, and an answer already stored keeps an option that was deactivated. The 8 governorates of Lebanon are seeded **(to confirm against the form)**. Qualifications have **no ranking** yet, so "highest qualification" isn't derived until the troop orders the list (02 §4 proposed one). Graduation status uses the values accepted for question 8 (studying, graduated, discontinued); job category and employment type stay free text until their values are fixed **(to confirm)** | No scouting or education rule is invented; the lists stay editable (4d) |
| D44 | An unanswered question is "not provided", never "no" (whether working, vaccines, health questions; an empty blood type). A YES to a health question needs its details, and the details are erased when the answer changes (also a database rule). Choosing "other" nationality needs its name. The form's conditional requirements (employer fields only when working) and the required fields come with completion (4c), so partial data can be saved meanwhile | 02 §4–§5; a form half filled in by a leader must not turn into "no" answers |

## Decisions made while implementing increment 4b (profile sections 6–8)

Readings marked **(to confirm)** interpret an answer that left room; each is a small
change if the troop prefers otherwise. The troop answered on 2026-12-08 **(confirmed: …)**:
the records are the secretariat's work, «روضة الفيحاء - الضم والفرز» is our troop, the last
rank is the latest by date and the history of ranks must be kept, and creating a course is
the secretariat's work.

| # | Decision | Why |
|---|---|---|
| D45 | Sections 6–8 are class **G** (02 §6): whoever opens a member reads them, on their own page **الملف الكشفي** (a tab next to السجلّ). They are written with `members.write` (the two scouting dates, the previous troop, languages, hobbies; the unit administrator for their unit, as for the rest of the general data) or `records.write` (ranks, degrees, courses, studies, wood badges, leadership bodies, positions outside the troop, tasks), as in 04's catalog. **(confirmed: the records are the secretariat's work.)** In the shipped roles `records.write` is with the **troop secretary and the registry officer** only (and the system administrator, who holds every permission): the 4b migration takes it from the unit administrator and the troop leader (audited) and updates their descriptions. Everyone else who reads the member reads the records. A consequence of the no-escalation rule (D21): the troop leader, no longer holding `records.write`, can't grant the registry officer role nor manage an account that holds it; the system administrator does | The troop's answer; giving the permission back to a role is a one-line change in the roles screen |
| D46 | The current stage is **derived from the unit** (question 4): no stage history table (the proposal's `MemberStageRecord` is not built), and the form's extra values (موسيقى، قيادة، أخرى) are not stored **(to confirm: whether leaders need a stage of their own)**. The current unit and groups (8.4), the leadership appointment (8.6) and the troop's own administrative tasks (8.7: أمين سر، أمين صندوق، أمين تجهيزات) are the placement and appointments of increment 1: the scouting page shows them read-only and they are managed on the record page. Administrative roles at commissionate level (8.7, e.g. أمين العلاقات العامة في مجلس المفوضية) and previous commissionate positions (9.6) are **positions outside the troop** | The form asks not to duplicate placement or appointments as text; one place to change each fact |
| D47 | The previous troop uses the form's 14 options. It is a historical reference and never places anyone in a unit. «لم أنتمِ مسبقاً لأي فوج» is a choice of its own; the "unlisted troop" option needs the troop's name, kept only while that option is chosen. «فوج روضة الفيحاء - الضم والفرز» is linked to our troop's node in the structure (when there is exactly one troop node, as on production) **(confirmed: it is our troop)** | 8.2 asks to link the troop to the organization record where possible, and never to move the member |
| D48 | Ranks (the form's 6) are **attained**, not assigned: a member has as many rank records as they were consecrated in, each with its registry stage (cubs / scouts / rovers), date and reference. No seniority is derived from the list's order. **(confirmed: «الرتبة الأخيرة» is the latest by date, and the history of ranks is kept.)** Each rank is its own record and **keeps its rank** (database): a new rank is added as a new record, never written over the previous one; a wrong one is removed with its reason and entered again. The page shows the whole history, newest first, and marks the latest as «الرتبة الأخيرة» (by date, then by entry, among records not removed); the member sees the same on حسابي. Degrees (the form's 9) are distinct from ranks, each with its stage, date, issuer and certificate reference; the list doesn't tie a degree to a stage, so neither does the system | The form separates rank, assignment and degree; ordering ranks by seniority would be a scouting rule nobody stated |
| D49 | Courses and studies are **shared rows**. Recording a participation picks an existing course (or study) or describes a new one in the same step; a member takes part once per course or study (database). The course's own details are shared by all its participants, so only troop-level records staff correct them; adding a new course is part of recording a participation **(confirmed: the secretariat's work)**. Courses carry the form's levels (فوج، مفوضية، مفوضية عامة, plus غير ذلك); studies have their track (commissionate, general commissionate, Lebanon Scouts Federation with its trainer qualification) and are listed apart from courses. Two people entering the same course twice get two courses: there is no automatic merge yet | 8.9: "identify all participating members in the same course"; a unit administrator shouldn't rename a course for another unit's members |
| D50 | Wood badges: one record per level held (database); «لا أملك» stores nothing; a badge may name the study it was earned through, which must be one of the same member's studies (database). Leadership bodies: a membership is current or previous by an explicit flag (old memberships are often recorded without an end date); an end date makes it previous, and a current one has no end date (database); «لا يوجد» stores nothing. The bodies carry no level and no link to our council node: the form doesn't give them **(to confirm)**. Tasks: a new record each time, never overwritten | 9.1–9.5, 8.11; no level is invented for bodies the troop didn't describe |
| D51 | Languages and hobbies are ticked from the form's lists or named ("other" is stored by name, not as a list entry). Language proficiency is not stored, as the form doesn't ask for it. Each hobby may carry a short note. Unticking keeps the row, marked removed («أُلغي الاختيار»), shown nowhere; the audit log records how many were added, removed or annotated | 10.1–10.2; nothing in a member's file is silently destroyed, even a hobby |
| D52 | Scanned certificates come with documents (increment 5): a record keeps the certificate's reference meanwhile. A per-record verification status comes with four-eyes verification (4c), so nothing claims to be verified before that exists | Columns without a working process would look like verified data |
| D53 | A wrong record is removed as in D40: kept, marked with who, when and why, frozen, visible to whoever reads the scouting page and absent from the member's own page. Removing needs `records.write` for the whole troop: in the shipped roles, the secretariat (troop secretary, registry officer) and the system administrator. A unit-scoped role given `records.write` later would add and correct, not remove. The database refuses deleting these records, moving them to another member, moving a participation to another course or study, inserting one already removed, or changing a removed one; courses and studies are never deleted | 02 §8; the same rule as sections 1–5 |
| D54 | The member's own page (**حسابي**) adds their scouting sections, read-only (general data, as D30), without the administration's notes, course or study notes, removed records or unticked choices; only sections with entries are shown | Most members have few records; empty headings would crowd the page |

## Decisions made while implementing increment 4c (completion and four-eyes verification)

Readings marked **(to confirm)** interpret an answer that left room; each is a small
change if the troop prefers otherwise.

| # | Decision | Why |
|---|---|---|
| D55 | **Completion is computed, never stored** (02 §9), from rules built in until the form builder (4d) makes them configurable: the 13 fields the official form marks required in section 1 (full name, gender, date and place of birth, marital status, personal phone, email, father's phone, mother's maiden name, mother's phone, nationality, civil registry number and place); the personal phone is answered by a number (own or a parent's) or «لا يوجد رقم»; "other" nationality needs its name; when «هل يعمل حاليًا؟» is YES, a current job is required **(to confirm: which other employment fields the form requires)**. The other sections have no required field until the troop marks some in the form builder. The identity PDF comes with documents (5) | The form's own list; nothing invented. The form's contradiction on employment is resolved as 02 §4 proposed |
| D56 | **"Unknown / not applicable"** are explicit answers, never values ("N.A." is never stored in a field). Accepted per field **(to confirm)**: unknown only for the date and place of birth, the mother's maiden name and the nationality; unknown or not applicable for the email, the parents' phones and the civil registry number and place; neither for the name, gender, marital status, and the personal phone (which has «لا يوجد رقم»). Recording one needs the field's write permission (restricted fields: `members.restricted.write`), only while the field is empty; entering a value clears it. The original text (e.g. "N.A." in an imported sheet) is kept; the audit log names the field, not the text | 02 §9, form §12: not answered, unknown, not applicable and verified must stay distinct |
| D57 | **Nine verified sections**: the form's eight, with section 5 split into health and emergency contacts, so that health is reviewed only by someone who reads it. Reviewing a section needs `members.verify` and the read permission of every class in it (section 1: personal and restricted; health: `members.health.read`). In the shipped roles: the **troop secretary** verifies every section, health included; the registry officer, the troop leader and the system administrator every section but health; unit roles and the health officer don't verify **(to confirm: 04's matrix suggested unit administrators for their unit and the health officer for health; the shipped roles never had `members.verify`, a one-line change)** | Health stays with the people question 9 named; no role gains a permission |
| D58 | **Four eyes** (question 14): the reviewer must not be the **last editor of the section**, a database rule. Every audited change records its section's last editor and time (database clock), including explicit answers, removals, and the correction of a shared course or study, for each of its participants; for existing data the migration takes them from the audit log. A review of a section changed since the reviewer opened the page is refused (database). Placement, appointments and statuses are not part of the verified sections: they have their own history and permissions **(to confirm)** | The rule holds even if the application has a bug, and no review can approve data the reviewer didn't see |
| D59 | **Workflow**: a file starts as «مسودّة»; «إرسال للمراجعة» (`members.write`; completeness not required, reviewers see what is missing) makes it «بانتظار المراجعة»; each section is verified, or sent back with a note, which makes the file «مطلوب تعديلات»; a section with missing required fields can't be verified; the file is «موثّق» only when all nine sections are (a database rule). An edit reopens its section, and the file returns to «بانتظار المراجعة» (from «مطلوب تعديلات» too, once no section remains sent back): no second submission. Reviews are kept, never changed (who, when, decision, note). Required documents join the rule with increment 5 | 02 §9's diagram; "filling every field does not approve a profile" |
| D60 | The member's page gets an **التحقّق** tab for every reader of the member: per section they may see, its state, its required fields of the classes they read (restricted fields only for restricted readers, health only for health readers), the last edit (who, when) and the review history, with the forms the reader may use. The member list filters and shows the verification status. The member's own page (حسابي) is unchanged: review notes are the administration's (D30) | Form §12 "show completed sections, missing required fields, pending verification, last update and by whom" |

## Decisions made while implementing increment 4d (the configurable profile)

Readings marked **(to confirm)** interpret an answer that left room; each is a small
change if the troop prefers otherwise.

| # | Decision | Why |
|---|---|---|
| D61 | The profile's configuration is **versioned** (03 §2, §4): one draft at a time, previewed, validated, its impact computed, then published; a published version is frozen and kept (database). **Version 1** is the official form with increment 4c's rules: nothing changed at deploy. Editing needs `profile-config.edit`, publishing `profile-config.publish` (in the shipped roles: system administrator and troop leader); the sensitivity and access rules of restricted or health fields also `roles.manage` | Changes reach members only after review; "verified under version 3" stays true after version 4 |
| D62 | **Core fields** (38: the 13 required fields of section 1, one "at least one entry" field per multi-row section, the health questions, the scouting dates and previous troop, «هل يعمل حاليًا؟») change only what 03 allows in this first version: whether they are required (never the full name), which explicit answers they accept, and their help text. Their labels, order and place stay as the member pages show them, and the official sections can't be renamed, reordered or disabled **(to confirm: relabelling or hiding core fields needs the dedicated pages to read the configuration; a later step)**. The employment rule (a current job when working) stays built in | The dedicated pages carry domain rules a generic form would lose |
| D63 | **Custom fields**: 12 types (short and long text, integer, decimal, date, date and time, phone, email, link, yes / no, one or several choices); file fields come with documents (5). Stable keys (`custom.<name>`, generated when not given), never reused; type, section and sensitivity floor never change (database): a different type is a new field, and the old one is disabled. Disabled fields keep their values, shown read-only on «معلومات إضافية»; options are deactivated, never deleted, and a stored answer keeps its option. The guided type conversion with a preview (03 §6) comes when a field with values needs it **(none exists yet)** | 03 §6: nothing is silently reinterpreted |
| D64 | **Sensitivity**: a custom field's floor is its section's class (health: HEALTH; personal, education, residence, employment, emergency contacts: PERSONAL; others: GENERAL); it may be raised (RESTRICTED: with `roles.manage`), never lowered. Health fields stay HEALTH in the health section (database) and appear only on the health page, whose every opening is audited. **Access rules** per field (roles that may view / edit) only narrow: the sensitivity's permission is always needed too, through a grant of a listed role covering the member | 03 §7; spec §8: "a general form administrator must not be able to remove" health restrictions |
| D65 | **Conditions** (03 §5): all of a field's conditions must hold; operators: equals, not equals, one of, answered, yes, no; on custom fields and on three core fields (gender, marital status, «هل يعمل حاليًا؟»); the source is in the same or an earlier section and never more sensitive than the field (showing the field would reveal the answer); no cycles. The server evaluates them when showing and saving: a value sent for a hidden field is ignored and the stored one kept. A form shows the fields its answers open after saving **(to confirm: live updating within the form needs a small client step)** | Never trust what the browser sends; no leak through visibility |
| D66 | **Where they appear**: custom fields of the official sections inside those sections (profile, scouting and health pages); the troop's own sections on a new tab «معلومات إضافية», verified like the others (their reviewer needs the read permission of every class their fields use). Changes are audited by field key, never by value; they make the editor the section's last editor (four eyes) and clear an explicit answer. The member's own page (حسابي) doesn't show custom fields yet **(to confirm)** | One place per section; the same rules as the core data |
| D67 | **Completion and verification** follow the published configuration: required custom fields count; each field's accepted explicit answers come from it; a review records the configuration version it was made under; publishing a version that adds a section returns verified files to review (they can't be verified without it); a tightened required rule leaves verified sections verified, and the impact lists them | 03 §4: impact shown, nothing invented or silently changed |
| D68 | **Impact before publishing**, on every member's real data: members newly missing required fields per section, verified sections now incomplete, stored values no longer shown (field or option disabled, condition), files returning to review; recorded in the audit log with the publication. **Not in this version (to confirm the order)**: file fields (with documents), the type conversion wizard, exports (the "exportable" flag is stored for them), sections per member category (spec §1: which categories?), relabelling core fields, default values, English labels on the pages (stored) | A first version that is complete for custom fields, with the rest named |

## Decisions made while implementing increment 5a (member documents)

Readings marked **(to confirm)** interpret an answer that left room; each is a small
change if the troop prefers otherwise.

| # | Decision | Why |
|---|---|---|
| D69 | **The eight categories of the approved design**: «الهوية وإخراج القيد والإقامة» (the form's identity PDF), degree certificates (scouting, leadership), training and study certificates, «قرار تكليف», «وثيقة طبية», «وثيقة رسمية أخرى». Every document has a **class**, never general: identity at least restricted, medical always and only health, the others at least personal; it may be raised, never lowered, and a replacement never has a lower class than the scan it replaces (database). Title, issue and expiry dates are optional; an expired current document is flagged «منتهية الصلاحية» | 02 §7 and the approved schema; the class decides who sees a file, as for fields (D36): the design's "confidential" is the registry's "personal" |
| D70 | **Who**: uploading needs `documents.upload` and the class's write permission; opening, the class's read permission; reviewing, `documents.verify` and the read permission; purging, `documents.purge` and `members.health.read`; for each member, in the grant's scope. A document of a class the reader can't read is "not found": its existence isn't revealed. In the shipped roles, **nobody can upload a medical document** (the health officer writes health data but lacks `documents.upload`; those who upload lack `members.health.write`), and **nobody can purge one** (the troop leader holds `documents.purge` without the health read; the troop secretary the reverse). **(to confirm: who uploads and who purges medical documents; e.g. `documents.upload` for the health officer, as 04 §6 already describes, and `documents.purge` for the troop secretary, one line each.)** Until then, an account can hold two roles (e.g. health officer and registry officer). The member's own page (حسابي) doesn't show documents yet **(to confirm)** | No role gains a permission silently; health stays with the people question 9 named |
| D71 | **Uploading** (question 16): the server authorizes the upload and records it (single use, for its uploader, 30 minutes, database), then signs a **5-minute PUT** to `incoming/<uuid>` on the private bucket with the file's exact type and length (R2 refuses anything else); the browser sends the file straight there, never through the site. The server then reads it back (≤ 10 MB), checks the length, that its first bytes are the declared type (PDF, JPEG, PNG, WebP), computes its SHA-256, refuses the same file twice for a member, writes it to `members/<memberId>/<uuid>.<ext>` (`private, no-store`) and records the document; the temporary object is always deleted, and a lifecycle rule removes abandoned ones after a day. The original file name is kept cleaned (no control or direction characters) and shown only to readers. Only the member's documents page may connect to R2 (its security policy; the page always loads in full) | 02 §7. Read whole rather than a ranged read: the SHA-256 needs every byte, and 10 MB fits a function's memory |
| D72 | **Opening**: every opening is checked (session, class, not purged), **audited** (`member.document.access`: which document, its category and class, viewed or downloaded) and answered with a **60-second link** on R2's own origin, inline or as a download, never cached; the links send no Referer. Listing a member's health documents is audited like the health page. The audit log never holds a title, a file name or a note | 02 §7: files never on the site's origin; reads of health data are audited (D37) |
| D73 | **Review**: a document starts «بانتظار التحقّق» and is reviewed **once**: «موثّقة», or «مرفوضة» with a reason; never by its uploader (database, as question 14 asked for sections). A rejected document stays in the history; a new scan replaces it. Documents are not yet part of the member file's verification: required documents come with 5b | Four eyes, the same rule as D58; decisions are never rewritten |
| D74 | **Replacement**: a new scan replaces a current document of the same category; the older one stays, marked «استُبدلت بنسخة أحدث», readable by the same people; a document has at most one live replacement (database). Withdrawing a replacement makes the older scan current again | 02 §7 "superseded"; history kept |
| D75 | **Nothing is deleted** (database). A wrong upload, pending or rejected, is **withdrawn** with a reason by someone who may upload its class: the file is deleted, the record kept, marked «سُحبت». A verified document can't be withdrawn, only replaced | The registry's history rule (02 §8) |
| D76 | **Retention** (question 10): a **health** document is purged once the member's membership has ended at least **2 years** ago (its latest end date); purging is done by hand on «إتلاف الوثائق الطبية», which lists the documents due (to whoever holds `documents.purge` and the health read for their members): the file is deleted, the record kept, marked purged, and the audit entry names no content. The database refuses an earlier purge and any purge of another class; scouting certificates are kept. **(to confirm: a scheduled purge instead of a manual one; the period as a setting, as question 10's answer allowed: it is fixed at 2 years for now, in the code and the database; the health data on the health page, purged at the same time, a later step)** | The proposed default the troop kept; nothing is deleted without a person deciding it |
| D77 | **Not in 5a**: file fields in the form builder, the identity PDF and other required documents in completion and verification (**5b**, D78–D83); certificates and appointment decisions linked from the scouting records (**5c**, D78). Later, if the troop wants them: malware scanning (an external service at the "finish" step, a cost decision, 02 §7), reminders before expiry | One reviewable step at a time |

## Decisions made while implementing increment 5b (file fields and required documents)

Readings marked **(to confirm)** interpret an answer that left room; each is a small
change if the troop prefers otherwise.

| # | Decision | Why |
|---|---|---|
| D78 | **5b and 5c**: D77's next step is split in two. **5b** (this one): file fields in the form builder, the form's identity PDF as a core field, required documents in completion and in each section's verification. **5c** (next): a document linked from a scouting record (a degree, a course, a study, an appointment's «قرار تكليف»), shown with the record and replacing its free-text certificate reference (**corrected by D90**: the references stay; 5c's scope is D85) | Each step stays reviewable on its own; 5c touches the scouting records and their pages, 5b the form builder and verification |
| D79 | **The file field** (a 13th type, 03 §8): it holds documents, not a value. Its **document category** is chosen at creation and never changes (any category but the identity bundle, which is the core field's; medical only in the health section); its sensitivity is at least its section's and its category's class (medical HEALTH, others PERSONAL): a document is never general. It accepts **no explicit answer** («غير معروف» / «لا ينطبق»): a document that doesn't apply is a field made optional or conditional **(to confirm: whether a required document may be marked "not applicable" instead)**. It is never a condition's source (a document is not an answer, and its review state would leak). The database keeps all of this | 03 §6–§8; health stays pinned; nothing reinterpreted |
| D80 | **The identity PDF** of the official form (02 §4, section 1: «ملف PDF: الهوية + إخراج القيد الفردي + الإقامة») is a core field, `member.identityDocument`, in the personal section, restricted, of the identity category; **required, as the form marks it (to confirm)**: the builder can make it optional, as other core fields. The migration adds it to the field list only; the next draft includes it, and it is in force once that draft is published, so the form administrator sees its impact first. Every identity document, those uploaded since 5a included, belongs to it (database) | The form asks for it; publishing it is a decision with a visible impact, not a side effect of the deploy |
| D81 | **A file field's documents** are uploaded on the member's **الوثائق** page, for the field (the field's link opens the form with it chosen): its category is the field's, its class at least the field's sensitivity; the link to the field never changes, and a newer scan keeps it (database). Documents of other categories stay as in 5a. The **field's access rules govern its documents** (VIEW to see, open and review them; EDIT to upload, replace and withdraw), on top of the class's permission: rules only narrow. **Uploading or withdrawing** a field's document is an edit of the field's section (its last editor, four eyes, a verified section reopened); a review or a purge is not. The section shows each file field's state («لا وثيقة», «بانتظار التحقّق», «موثّقة», «مرفوضة»), upload and expiry dates, never a title or a file name | One home for files (D71–D72); the section's rules apply to everything that completes it |
| D82 | **Completion and verification**: a required file field is complete with a current document (not withdrawn, purged or replaced) that isn't rejected: one awaiting review counts, the reviewer sees it. A section is **verified only when** none of its file fields' current documents still awaits review, and every required file field in force (its conditions holding) has a current **verified** document; sending a section back needs neither. The database checks the same for fields without conditions. The file's status follows the sections as before (D58). The التحقّق page lists each section's documents with their state and says why «تحقّق» isn't offered | 02 §9: "all sections VERIFIED + required documents VERIFIED"; documents are verified one by one (D73), sections then |
| D83 | **Deploy and older drafts**: a core field added to the form later (the identity PDF now) can't be missing from a published version: a draft made before it can't be published until the builder adds it («إضافتها إلى المسودّة»). During the deploy, the running release keeps working: it never reads the new field (in no version yet), and an identity document it uploads is linked to the field by the database | No step of the deploy depends on timing; nothing is published without being seen |

## The system's own address (between 5b and 5c)

| # | Decision | Why |
|---|---|---|
| D84 | **The system on `mis.rawdamuslimscout.org`**: that address serves the admin area (the registry, accounts and roles, and the website's content **(to confirm: one place to sign in for both)**), sign-in, account links and NextAuth's endpoints; `www` serves the public website. One application, one Vercel project, one database: published content still updates the website at once. Each address sends the other's pages to it with a **temporary** redirect (307), path and query kept, so old bookmarks and account links already handed out keep working, and a rollback is never held back by a redirect a browser remembered; a form or action sent to the wrong address is refused, never forwarded. The system's home (`mis…/`) is the admin area. The system is never indexed (its `robots.txt` disallows everything, every response says `noindex`). Any other address (local development, Vercel previews) serves everything, as before. This is routing, not authorization: every page, layout and action still checks the session and the roles. The private bucket's CORS rule names the system's address only (05 §3b); the public bucket's stays the website's | The session cookie (`__Host-`, one host) is never sent to the public website, and the website no longer serves `/admin`; the system has its own address to give members. Done before the first real upload (the CORS rule names one address) and before the import (step 6), while there are 2 accounts and 1 open account link |

## Decisions made while implementing increment 5c (documents of the scouting records and of appointments)

Readings marked **(to confirm)** interpret an answer that left room; each is a small
change if the troop prefers otherwise.

| # | Decision | Why |
|---|---|---|
| D85 | **Which records hold documents**: the eight kinds of الملف الكشفي's records (rank, degree, course, study, wood badge, leadership body membership, position outside the troop, task) and the appointments (`OfficialAssignment`, whose «قرار تكليف» D78 named). The other lists of sections 6–8 (languages, hobbies, the previous troop) hold none | D78's 5c; each of these records is something a certificate or a decision attests |
| D86 | **The link**: a document (or an upload) names its record by kind and id, `MemberDocument.recordKind`/`recordId`, the same on `DocumentUpload`. The link is fixed when the document is uploaded and never changes; a newer scan keeps its predecessor's. A new document links only a record **of its own member** that exists and **is not removed**; an appointment only needs to exist and be the member's (an ended appointment's decision can still be filed). A document belongs to a file field (D81) or to a record, never both. The database keeps all of this | Records are never deleted and never change member (02 §8), so the link stays valid; a link that could move would rewrite what was verified |
| D87 | **Category and class**: a record's document may have any category but the identity bundle and the medical document; its class is at least personal, as in 5a (D69), and may be raised to restricted. The upload form proposes a category per kind, which the uploader can change: rank «وثيقة رسمية أخرى», degree «شهادة درجة كشفية», course «شهادة دورة تدريبية», study «شهادة دراسة», wood badge «شهادة درجة قيادية», and «قرار تكليف» for a leadership body, a position outside the troop, a task and an appointment **(to confirm: these defaults)** | A certificate or a decision is never health data, and identity documents have their own field (D80); the defaults spare a choice, they decide nothing |
| D88 | **Who**: uploading, replacing or withdrawing a record's document needs what 5a asks (`documents.upload` and the class's write permission) **and** the record's own permission: `records.write` on the member for the scouting records, `appointments.manage` in the appointment's scope (its group, its unit or the troop). In the shipped roles that is the registry officer and the troop secretary for the records (not the unit administrator nor the troop leader, who lost `records.write` in 4b, D45), and those two plus the troop leader for appointments; the unit leader appoints but uploads nothing; the system administrator holds every permission but the protected ones. Opening and reviewing are as in 5a (the class's read permission; `documents.verify`, never the uploader). A **removed** record takes no new document and no replacement; its documents stay readable, reviewable and withdrawable | Rules only narrow: whoever may change a record's documents may change the record; whoever may read a class reads its documents, as for every other document |
| D89 | **Sections**: uploading or withdrawing a record's document is an **edit of the record's section** (its last editor, four eyes, a verified section reopened), as for a file field (D81): ranks, degrees, courses and tasks belong to «المعلومات الكشفية», studies, wood badges, leadership bodies and positions outside the troop to «المعلومات القيادية»; an appointment belongs to no section. A section is **verified only when** no current document of one of its records (records not removed) still awaits review; a rejected one doesn't block, as for file fields. No record document is required: a record without one is complete **(to confirm: whether some kinds, e.g. a wood badge, should require their certificate)**. The database checks the same | 02 §9: documents are verified one by one (D73), sections then (D82); an appointment is not part of the profile's verification |
| D90 | **The free-text references stay**: `RankRecord.certificationRef`, the degrees' and courses' `certificateRef` and the appointments' `appointmentRef` are kept as they are, shown and editable as before: they hold the number written on a paper the troop may not have scanned. This corrects D78's "replacing" | Nothing is silently reinterpreted or dropped; a reference and a scan are different facts |
| D91 | **Where they show**: on الملف الكشفي, each record shows its documents' state («بانتظار التحقّق», «موثّقة», «مرفوضة», with a count) and a link to its documents, or «إرفاق وثيقة» for whoever may upload; on the member page, each appointment (current or ended) does the same. The link opens **الوثائق** on that record (`?record=KIND:id`): only its documents, with the upload form open on it. The documents page names each document's record («تخصّ رتبة: …»), and says when the record was removed or the appointment ended. States are shown only to readers of the documents' class; titles and file names only on the documents page. **حسابي shows no documents (to confirm, as D70)** | One home for files (D71–D72), reached from where the record is read |
| D92 | **Deploy and rollback**: the migration only adds (1 enum, 4 nullable columns, 1 index, 2 CHECKs, 2 helper functions, 3 guard functions with added rules); no row changes, no existing document links a record. The running release (5b) never reads the new columns and never sends a record, so it keeps working during the deploy; if it replaces a record's document in that window, the database refuses (the link would be lost) and the uploader tries again on the new release. The database rollback is possible **only while no document and no upload links a record**: afterwards, roll forward | Additive, rehearsed on a copy of production; the refusal protects the link rather than guessing it |

## Decisions made while implementing increment 4e (ranks by stage, lists of courses and studies)

The troop's answers of 2026-12-10: each rank is its own entry, with no grouping; بالو
and باغيرا are the cubs' names, and معاون قائد and مساعد قائد exist for both the scouts
and the rovers; courses and studies are named lists, with a session each year. Readings
marked **(to confirm)** interpret an answer that left room. Each is a small change if
the troop prefers otherwise.

| # | Decision | Why |
|---|---|---|
| D93 | **Each rank its own entry, of one stage**: 18 ranks, six per stage. The cubs: جرموز، سادوس، كا، بالو، باغيرا، أكيلا. The scouts: كشاف، عريف طليعة، عريف أول، معاون قائد، مساعد قائد، قائد. The rovers: جوال، رائد رهط، رائد أكبر، معاون قائد، مساعد قائد، شيخ عشيرة. معاون قائد and مساعد قائد are two ranks each, one for the scouts and one for the rovers. A rank's stage never changes once set. A record of such a rank takes its stage: the database fills it when missing and refuses a different one. The form offers the active ranks grouped by stage and asks for no stage of its own. **(to confirm: the order within each stage, which is the 4b form's order)** | The troop's answer: each name is a rank. The stage is part of the rank, so a cubs' rank can never be recorded as a rovers' one |
| D94 | **The six combined ranks of 4b are kept, inactive**: no new record can use them. They stay valid where stored: such a record keeps its rank and its own stage, and can still be corrected. They are not converted to the new ranks automatically. When 4e was applied, production held one such record, of «كا / عريف أول / رائد أكبر», with no stage; it keeps that rank. A record's rank can't be changed (D48), so to move it to one of the new ranks, the registry officer removes it, with a reason, and the right rank is recorded **(to confirm: whether the troop wants this)** | Nothing is silently reinterpreted; a combined rank names two or three ranks, and only the record's stage could choose between them |
| D95 | **Named lists, a session each year**: courses (`ScoutingCourseType`) and studies (`LeadershipStudyType`, with its track) each have a list of names. A course or study as stored before (`ScoutingCourse`, `LeadershipStudy`) is now one **session** of a list entry, held in a given year. The year is required, between 1900 and 2100. Left blank, it is taken from the start date, and it must equal the start date's year when there is one; the database enforces this too. Names are unique, ignoring spaces and case (per track for studies), and a study's track is fixed with its entry. A session keeps its name (and a study's track) as columns, copies of its entry's that the database keeps in step. Existing sessions (none on production) are converted: one entry per distinct name, and the year from the start date (or the end date). The migration refuses a session with neither date rather than guess its year | The troop's question: everyone who did a given course (e.g. دورة مساعد قائد), the year they did it and the details. A name typed differently each time would split one course into several |
| D96 | **Who keeps the lists**: records staff for the whole troop (`records.write` at troop level: the registry officer and the troop secretary in the shipped roles). They add, rename, annotate and withdraw entries on the lists page. While adding a session they can also type a new name: it wins over the chosen entry, and a name already on the list reuses that entry. Everyone else chooses from the list. Entries are never deleted, only withdrawn: a withdrawn entry is offered for no new session, but its sessions stay and still take participants. A rename renames its sessions and reopens their participants' sections («المعلومات الكشفية» for a course, «المعلومات القيادية» for a study), as an edit would. Notes and withdrawal change no profile and reopen nothing **(to confirm)** | One spelling per course across the troop. A rename changes what verified profiles say, so they are reviewed again |
| D97 | **Pages**: **«الدورات والدراسات»** in the admin menu lists the courses and the studies (by track), each with its number of sessions, its first and last years and its number of participants. Each entry has its own page: its sessions, newest first, each with its details and its participants (completion, certificate reference), linked to their الملف الكشفي. Whoever reads members can open these pages. They show only the participants the reader may read **(to confirm: a unit leader sees only their unit's participants)**; the names and years of the lists are visible to every such reader. Profiles, الملف الكشفي and حسابي show each course and study with its year | The troop's question is answered in one place, without opening each profile. The member scope that limits the member list also limits the participants |
| D98 | **Deploy and rollback**: the migration adds 2 tables, 5 columns (`Rank.stageId`, nullable; `typeId` and `year` on both session tables, filled for existing rows, then required), 2 indexes, 2 CHECKs, 4 functions and 18 ranks, and deactivates the six combined ranks. Nothing is dropped or deleted. The running release (5c) keeps working: the sessions' names and tracks are still there for it to read. Until the new release is deployed, two things are refused by the database: creating a **new** course or study session (no list entry, no year), and a rank record whose stage differs from its rank's. Adding a member to an existing session keeps working. The database rollback is possible **only while nothing would be lost**: no rank record uses one of the 18 ranks, every session's year is the one its dates give, and every list entry has a session, no notes, and is active. The rehearsed script checks all three and refuses otherwise; then roll forward. The rollback keeps the sessions' cleaned spelling (production has no session) | Additive, and rehearsed on a copy of production. A refusal is safer than a session with no entry or a guessed year |

## Decisions made while designing increment 7 (activities and attendance)

The user answered the 18 questions of
[questions-activities-ar.md](questions-activities-ar.md) on 2026-12-10, and clarified 4
and 5 the same day: the secretary creates the activities at every level, and the unit's
and the group's secretaries take attendance. Readings marked **(to confirm)** interpret an
answer that left room. Design: [07-activities-attendance.md](07-activities-attendance.md).

| # | Decision | Why |
|---|---|---|
| D99 | **Activities**: one row per occurrence, at troop, unit or group level (question 2). A troop activity names the units it concerns, or none (participants added by name). Each is created with «نشاط جديد» (question 3), including the weekly meeting; a weekly meeting of a unit created without a place takes the unit's published meeting place (confirmed 2026-12-11) (not its time: the published time is free text, so the form asks for one), and an activity without a title takes its type's name. The types (question 1): اجتماع أسبوعي، طلعة أو رحلة، مخيّم، مسير، خدمة عامة، احتفال أو تكريس، تدريب داخلي، مسابقة، اجتماع قيادة، أخرى, editable by whoever manages reference data (key fixed, never deleted). An activity is cancelled with a reason, never deleted, and only while it has no attendance or guests. Its level, unit and group never change. Nothing links it to the public website (question 17) | The troop's answers. A weekly meeting is a dated fact like any other activity |
| D100 | **The secretaries do it** (questions 4, 5): two new roles, أمين سرّ وحدة (unit scope) and أمين سرّ مجموعة (group scope), each with `activities.manage` and `attendance.record`. The troop secretary gains `activities.manage` for troop activities, and records the rows of members with no unit at them **(to confirm)**. The troop leader loses `activities.manage` and `attendance.record`, and the group leader `attendance.record`; leaders read. Hence only the system administrator can grant the new roles (no-escalation, 04 §5), as for the registry officer since D45 **(to confirm)**. The new roles open no member profile: a secretary sees the sheet's names, codes and groups only (superseded by D104 on 2026-12-11: they read their members' general, personal and health data). No «أمين سرّ» position is added: the troop can create them in «المهامّ» **(to confirm)** | The troop's answers; roles are permissions, positions are scouting facts (04 §1) |
| D101 | **Attendance**: day by day for activities over several days (question 10). Statuses حاضر، متأخّر، غائب، بعذر (question 6). No reason for an excused absence; an optional note, visible only to whoever may record the row or reads the member's personal data, whose form warns against health details (question 7). The sheet lists the unit's (or group's) members that day, leaders included, with suspended, inactive and away members apart (question 8). Guests are kept by name only, with an optional note (question 9). The database fills each row's unit and group from the memberships of that day. After a transfer, the old unit keeps seeing and correcting its own rows (question 12). Corrections at any time, audited (question 11). Rows are removed with a reason, never deleted | The troop's answers; no health data outside the protected page; history never rewritten |
| D103 | **Built in 7a (2026-12-10)**. Attendance is marked, corrected and removed only on an activity the user can see (07 §5): a unit's secretary doesn't record their member's visit to another unit's activity; such a visit is recorded at a troop activity or by the system administrator (confirmed by the user on 2026-12-11). Guests are managed by whoever manages the activity or records attendance for its unit or group (for a troop activity, one of its units); a group's secretary doesn't add guests to a troop activity. The troop secretary takes no unit's attendance, only that of members with no unit. A withdrawn type is no longer offered for new activities, but stays in the filter of past ones. The member's «الحضور» tab links to an activity only where the reader can open it. **Deploy**: apply migration `20261210220000_activities_attendance`, then deploy, since the running 4e release uses none of the new tables and none of the three permissions it moves. **Rollback**: in one transaction, refused once an activity exists, a new role has been granted (even if revoked since), or a type was added or changed. It restores the moved permissions from the migration's own audit entries, and sets `rf_role_guard` aside for the one statement that deletes the two new roles. Rehearsed on a restore of the production backup (runbook §4) | Writing where one cannot read would leave rows no screen shows to their writer; the rollback gives back exactly what the migration took |
| D102 | **Summaries (7b)**: two rates per member and per unit, one leaving excused absences out and one counting them as absences (question 14). «متأخّر» counts as present and each day once **(to confirm)**. Repeated absence: absent without excuse from the unit's last 3 held weekly meetings, shown to the unit's readers, no message sent (question 15). No scouting year (question 13): any period, by default the last 12 months **(to confirm)**. حسابي shows the member's own attendance, without notes (question 16). Out of scope confirmed (question 18): fees, consent, transport, equipment, messages, QR | The troop's answers |
| D104 | **The unit and group secretaries open their members' files** (the user, 2026-12-11, answering D100's third reading: "general + personal + health"). The roles أمين سرّ الوحدة and أمين سرّ المجموعة gain `members.read`, `members.personal.read` and `members.health.read`, for their unit (with its groups) or their group, as every grant is scoped. So a secretary opens the member's page, the profile with the emergency contacts, the health page (each opening logged, 04 §5), the member's documents of those classes (medical ones included: 5a reads a document by its class's read permission) and the «الحضور» tab; the members' list and the unit's page appear in their menu. Reading only: no write permission, no restricted data, no export, no former members. Since the roles now hold a protected permission, only a holder of `roles.grant.health` (the system administrator) may grant, revoke or edit them, as for the unit leader; that was already so in practice (D100). **Deploy**: migration `20261211120000_secretaries_read_members`, configuration only (6 rows of "RolePermission", each logged as `role.permissions` with an id starting `audit_7a2_`, and the two descriptions where they still read as 7a wrote them); the running release needs no change, so the order does not matter. **Rollback**: in one transaction, delete the permissions the migration's audit entries say it added and put back the two descriptions; nothing is lost. Rehearsed on a restore of the production backup (runbook §4) | The user's decision; a secretary who keeps the unit's attendance also follows up on its members, and the health data is needed on outings and camps |
| D105 | **Built in 7b (2026-12-11)**: the summaries of D102, with no migration. Every figure counts the rows the reader may see (07 §5), so a group's leader or secretary counts their group's rows only; removed rows never count. The two rates: present (with late) ÷ (present + absent), and present ÷ every recorded day; nothing recorded shows a dash, not 0%. The period: any dates, by default the 12 months ending today; dates the wrong way round are swapped, unreadable ones fall back to the default. Repeated absence: the unit's last 3 weekly meetings **whose attendance was taken** (a meeting with no row saved, or cancelled, is skipped) **(to confirm)**; a member is listed when every row of theirs at each of the three is «غائب», and only while still in the unit. A unit's table lists the members with rows recorded under it in the period and its current members the reader may see; one who moved away stays, marked, with the unit's rows only (question 12). Rows recorded under no unit count in the member's own rates only. «حضوري» shows the member's days, activities and statuses, with the two rates, never a note or a unit. Screens: «ملخّص الحضور» (`/admin/scouting-activities/summary`), the rates on the member's «الحضور» tab, «حضوري» in «حسابي», and the home page's «غياب متكرّر» card | The troop's answers (questions 13–16); a skipped sheet is no evidence of absence |

## Increments (updated)

1. **Organization core** (built; live on production since 2026-12-07): stages and
   terminology, unit gender, groups, positions, members (core identity, code, statuses),
   unit and group memberships, transfers, appointments, history, audit. Database rules, 27
   integration tests (registry) and 4 unit tests (member code).
2. **Authorization** (built; live on production since 2026-12-07): `User` (today's admins
   keep their ids), roles, scopes, protected health permissions, former-member visibility,
   member list filtered in the database; tests 8, 9, 10 of the brief
   (`tests/integration/authorization.int.ts`, `tests/access.test.ts`).
3. **Admin screens and member accounts** (built; live on production since 2026-12-07):
   screens in the site's design for members, units and groups, positions and stage titles,
   accounts and roles; one-time links to set or reset a password; sign-in with the member
   code; the member's own page; password change. Migration
   `20261207160000_account_links` (one new table). Decisions D28–D34; tests in
   `tests/integration/portal.int.ts`.
4. **Profile sections** (D35):
   - **4a** sections 1–5 (built; live on production since 2026-12-07): personal and family
     details, nationality and civil registry, education, addresses, employment, emergency
     contacts, and the health page with audited reads. Migration
     `20261207180000_profile_sections_1_5` (11 new tables, 11 new nullable or defaulted
     `Member` columns, reference lists). Decisions D35–D44; tests in
     `tests/integration/profile.int.ts` and `tests/phone.test.ts`.
   - **4b** sections 6–8 (built; live on production since 2026-12-08): the scouting
     information (two dates, previous troop, ranks, degrees, courses, tasks, with the
     current placement shown from the record), the leadership information (leadership
     bodies, studies by track, wood badges, positions outside the troop) and the general
     information (languages, hobbies), on the page الملف الكشفي and on حسابي. The records
     are the secretariat's (`records.write`: troop secretary, registry officer). Migration
     `20261208120000_profile_sections_6_8` (19 new tables, 4 new nullable `Member`
     columns, reference lists, `records.write` taken from the unit administrator and the
     troop leader). Decisions D45–D54; tests in `tests/integration/scouting.int.ts`.
   - **4c** completion and four-eyes verification (built; live on production since
     2026-12-08): required fields with explicit "unknown / not applicable" answers,
     nine sections verified one by one by someone other than their last editor, the
     file's status (draft, pending review, changes requested, verified), the التحقّق
     page and the list filter. Migration `20261208180000_profile_verification` (3 new
     tables, last editors filled from the audit log). Decisions D55–D60; tests in
     `tests/integration/verification.int.ts` and `tests/sections.test.ts`.
   - **4d** the configurable profile (built; live on production since 2026-12-09): a
     versioned configuration (draft, preview, validation, impact, publication), the
     required rule of core fields, custom sections and fields (12 types, options,
     conditions, access rules, typed values), shown in their sections and on
     «معلومات إضافية»; completion and verification follow the published version.
     Migration `20261209120000_profile_configuration` (11 new tables, version 1 = 4c's
     rules). Decisions D61–D68; tests in `tests/integration/config.int.ts` and
     `tests/form-builder.test.ts`.
5. **Documents**:
   - **5a** the document store (built; live on production since 2026-12-09): member
     documents in the private R2 bucket, by category and class, uploaded straight from
     the browser with a 5-minute signed URL and checked by the server, opened through
     audited 60-second links, reviewed once by someone other than the uploader,
     replaced (history kept), withdrawn (file deleted, record kept), and health
     documents purged 2 years after the membership ended. Migration
     `20261209180000_member_documents` (2 new tables, 2 enums, 2 guard functions).
     Decisions D69–D77; tests in `tests/integration/documents.int.ts` and
     `tests/documents.test.ts`.
   - **5b** file fields and required documents (built; live on production since
     2026-12-09): the file field type in the form builder (a document category fixed
     at creation, never general, no explicit answers, never a condition's source), the
     form's identity PDF as a core field (in force once the next draft is published),
     uploads for a field on the documents page, the field's access rules applied to its
     documents, the state of each file field in its section, and documents in
     completion and in each section's verification. Migrations
     `20261209210000_field_type_file` (the enum value) and `20261209210100_file_fields`
     (3 nullable columns, 1 CHECK, the identity field, identity documents linked to it,
     5 guard functions with added rules). Decisions D78–D83; tests in
     `tests/integration/file-fields.int.ts`, `tests/documents.test.ts`,
     `tests/form-builder.test.ts` and `tests/sections.test.ts`.
   - **Between 5b and 5c** (live on production since 2026-12-10), no migration: the
     system moves to its own address,
     `mis.rawdamuslimscout.org` (D84); routing in `src/lib/hosts.ts` and the
     middleware, tests in `tests/hosts.test.ts` and `tests/middleware.test.ts`.
   - **5c** documents of the scouting records and of appointments (built; live on
     production since 2026-12-10): a document uploaded for a rank, degree, course, study,
     wood badge, leadership body membership, position outside the troop, task or
     appointment, linked to it for good; the record's permission needed on top of the
     class's; uploading or withdrawing one edits the record's section, and a section
     waits for its records' pending documents; each record's state on الملف الكشفي and
     the member page, with a link to its documents. The free-text certificate
     references stay (D90). Migration `20261210120000_record_documents` (1 enum, 4
     nullable columns, 1 index, 2 CHECKs, 2 helper functions, 3 guard functions with
     added rules). Decisions D85–D92; tests in `tests/integration/record-documents.int.ts`,
     `tests/documents.test.ts` and `tests/sections.test.ts`.
   - **4e** ranks by stage, lists of courses and studies (built after 5c; live on
     production since 2026-12-10), on the records of sections 6–7: each rank its own entry of one stage (18,
     the six combined ranks of 4b kept, inactive); courses and studies chosen from named
     lists kept by troop-level records staff, each session in a year; the page
     «الدورات والدراسات», with every entry's sessions by year and their participants,
     within the reader's member scope. Migration
     `20261210180000_stage_ranks_and_course_lists` (2 new tables, 5 new columns, 2
     indexes, 2 CHECKs, 4 functions, 18 ranks). Decisions D93–D98; tests in
     `tests/integration/course-lists.int.ts` and `tests/integration/scouting.int.ts`.
6. **Import** of the existing ~150 members; application → member workflow (test 11).
   **Postponed by the user on 2026-12-10** until the parts below are built: the system is
   finished before the members are entered.
7. **Activities and attendance** (design answered 2026-12-10, D99–D102:
   [07-activities-attendance.md](07-activities-attendance.md)): 7a the activities and the
   attendance sheet (built, D103; live on production since 2026-12-11:
   migration `20261210220000_activities_attendance`, 5 tables, 2 enums, 8 CHECKs, 2
   unique indexes, 4 functions, 10 types, 2 roles; tests in
   `tests/integration/activities.int.ts`); then the secretaries' reading of their
   members' files (D104; live on production since 2026-12-11: migration
   `20261211120000_secretaries_read_members`, 6 role permissions, configuration only);
   7b the summaries (built, D105; live on production since 2026-12-11: no migration; tests in
   `tests/attendance-stats.test.ts` and `tests/integration/attendance-summary.int.ts`).
8. **Badges and progression**: each stage's requirements and every member's progress.
   Design proposed 2026-12-12 from the Arab Scout Region's four hobby-badge guides
   ([08-badges-progression.md](08-badges-progression.md), questions
   [questions-badges-ar.md](questions-badges-ar.md), catalogue in [badges/](badges/)):
   8a the catalogue, 8b members' progress. Waiting for the troop's answers.
9. **Online join applications**: the join page sends an application, reviewed by the
   troop; an accepted one becomes a member (test 11).
10. **Reports and exports**: lists and statistics, exported with each field's export
    permission (D68's "exportable" flag).
