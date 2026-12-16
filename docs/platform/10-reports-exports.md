# 10 — Reports and exports: design

**Status: proposed 2026-12-14; the proposals adopted as the answers the same day (06 D111:
the user, "make what you see is better"). 10a built 2026-12-15 (§9), its migration
applied to production and deployed the same day, with the user's approval. 10b built
2026-12-15 (§10), without a migration, and deployed the same day with the user's
approval. 10c built 2026-12-15 (§11), without a migration; deployed only with the user's
approval.** This is the last of the four parts
the user chose to build before the import (06, increments 7–10).

Today every list in the system is on a screen, and nothing can be downloaded:
- the members list (search, unit, group, current or former, verification), general
  columns only;
- the attendance summary (7b), the badges follow-up (8b) and the applications' counts
  (9a);
- the home page's counts.

The permissions for reports and exports exist since increment 2 (`reports.view`,
`reports.export`, `members.export`, and the protected `members.export.health`), but no screen
uses them yet. The roadmap asks for "lists and statistics, exported with each field's
export permission" (06, item 10; D68's «يُصدَّر» switch on each custom field).

Until the import (6), production has one member, so most reports will show little; they are
built and tested on sample data, and become useful when the members are entered.

Contents: [1 Scope](#1-scope) · [2 The reports](#2-the-reports) · [3 Downloads](#3-downloads) ·
[4 Permissions](#4-permissions) · [5 Screens](#5-screens) · [6 Privacy and audit](#6-privacy-and-audit) ·
[7 Model](#7-model) · [8 Increments](#8-increments) · [9 10a as built](#9-10a-as-built-2026-12-15) ·
[10 10b as built](#10-10b-as-built-2026-12-15) · [11 10c as built](#11-10c-as-built-2026-12-15)

---

## 1. Scope

**In:**
- a «التقارير» page: each report with its filters, shown on the screen, printable from the
  browser, and downloadable as Excel or CSV by those allowed;
- statistics (counts, no names) for the troop and for what the association asks (question 2);
- member lists with columns chosen by the reader, among the fields they may read and that
  may be exported;
- downloads of the screens that already exist (the attendance summary, the badges
  follow-up, the applications).

**Out:**
- reports sent by email or on a schedule (the system sends no messages, D28);
- statistics on the public website (question 11);
- charts beyond simple bars on the screen;
- an API for other systems;
- health values anywhere except the health sheet of §2 F (04 §5), if the troop wants it
  (question 7);
- the import (6).

## 2. The reports

Each report reads the existing tables when it is opened; nothing is stored. Every report is
limited to the reader's scope, with the same query as the members list: a unit leader sees
their unit, a group leader their groups, the troop's roles the whole troop. Filters only
narrow it. The data classes are those of 02 §6: G general, P personal, R restricted, H health.

Which reports come first is question 1. Proposed:

**A. Statistics** (counts only; built from G data):
- **A1. The troop today**: current members by unit, stage and gender; leaders (members
  holding a position) and members; suspended members apart. On a chosen date, today by
  default.
- **A2. The year's movement**: joined, membership ended (by reason), suspended and
  reactivated, by stage and unit, over a scouting year (question 3) or two dates.
- **A3. Ages**: members by age in whole years on a date, and by stage.
- **A4. The association's census**, in the association's own columns, if it asks for one
  (question 2).

**B. Member lists** (one line per member):
- **B1. The members list**: the list of the «الأعضاء» screen, with its filters, and the
  columns the reader chooses (§3).
- **B2. Contacts**: per unit, each member with the parents' phones and the emergency
  contacts (P).
- **B3. Moving up**: members whose age on a date is past their stage's ages (or below),
  with their stage and age in years (G, as on the applications' list; not the date of
  birth). A list for the leaders to decide; the system moves nobody (question 9).
- **B4. Files to complete**: members whose file is not verified, by section missing or
  awaiting review (02 §9), to chase.

**C. Progression and training:**
- **C1. Ranks**: each member's latest rank in their stage, and members without one.
- **C2. Badges**: badges given in a period, by unit and badge (totals; the follow-up stays
  as it is).
- **C3. Leaders' training**: courses, studies and wood badge levels held by those with a
  position. Lists only: which training a position requires is not a rule the system knows.
- **C4. Positions**: who holds which position (troop, unit, group), since when; positions
  with nobody.

**D. Activities:**
- **D1. Attendance**: the summary of 7b, by unit and period, downloadable.
- **D2. An activity's sheet**: the names expected at an activity, to print and fill by hand
  where there is no phone or network.

**E. Join applications:**
- **E1. Applications**: by month received, step, stage, «كيف عرفتم بالفوج», accepted, and
  fees not paid. Erased applications are counted (their line is kept, 09 §8) without any
  personal data.

**F. Health** (H; question 7):
- **F1. An activity's health sheet**: for the members expected at an activity (a camp, a
  trip): blood type, chronic diseases, regular medication, medication allergies, glasses,
  and the emergency contacts. On the screen and printed, by those who read health data for
  those members (the unit leader for their unit, the troop secretary, the unit and group
  secretaries, a health officer); each opening logged per member, as for the health tab.
  Downloading it needs `members.export.health`, which no role holds and only a system
  administrator can grant, with a purpose written each time (04 §5).

## 3. Downloads

- **Formats**: Excel (`.xlsx`, the sheet right to left, a header row with the Arabic
  labels, dates as dates) and CSV (UTF-8 with a byte order mark, so Excel shows Arabic).
  No PDF: the screen's report prints from the browser with its own print style (question 4).
- **Columns of a member list**: chosen from the published profile, by each field's key
  (03 §3: relabelling a field never breaks a saved choice). A field is offered only if
  the reader may read it (its class, and its access rules, 03 §7) and if it may be exported:
  core fields always, custom fields when «يُصدَّر» is on. P and R columns also need
  `members.export`; H columns are never offered in a list (only F1).
- **Rows**: the reader's scope and the filters, as on the screen. Former members only for
  those who read them (`members.former.read`).
- **The file is made on request and sent straight to the browser**: never stored (not in
  R2, not on the server), no link to share, not cached (`Cache-Control: no-store`). Its name
  is the report and the date, never a person's name.
- **Inside the file**: an Excel file has a second sheet «معلومات»: the report, its filters,
  when it was made and by whom, the number of rows, and «يحتوي بيانات شخصية: لا تشاركه
  خارج الفوج» when it holds P or R columns (question 8). A CSV holds the table only.
- **Values a spreadsheet would run as a formula** (starting with `=`, `+`, `-` or `@`) are
  written as text.
- **No new dependency proposed**: an `.xlsx` is a zip of a few XML files, which the code
  can write with Node's own compression; tested by reading the files back. If that proves
  fragile, a maintained library (ExcelJS) instead, as a decision at build time.

## 4. Permissions

The existing permissions, with one meaning each:

| Permission | Allows | Holders today |
|---|---|---|
| `reports.view` | «التقارير»: the statistics and reports on the screen, in the reader's scope | troop leader, troop secretary, registry officer, unit leader, unit admin, viewer |
| `reports.export` | downloading statistics and reports without personal data (counts, G lists) | troop leader |
| `members.export` | downloading lists with personal (P) or restricted (R) columns, as far as the reader may read them | troop leader, troop secretary, registry officer |
| `members.export.health` 🔒 | downloading the health sheet, with a purpose | nobody (a system administrator may grant it) |

Each report also needs the reading permission of what it shows (`members.read`,
`members.personal.read`, `applications.read`; activities and attendance as their screens
already allow, 07 §5) in the reader's scope.
The system administrator holds all of them except the protected one.

Two gaps in today's roles (question 5 and 6):
- the troop secretary may download member lists but not the statistics (`reports.export`);
  probably an oversight of increment 2. **Proposed:** give it to them;
- unit leaders see their unit's reports but download nothing. 02 §6 proposed exports of their
  own unit (G and P) for the unit admin role; nobody holds that role on production.
  **Proposed:** unchanged until the troop says otherwise.

Any change to a role is a small configuration migration, logged as in 7a and 8b.

## 5. Screens

- **«التقارير»** (`/admin/reports`), in the menu and on the home page for `reports.view`:
  the reports grouped (الإحصاء، الأعضاء، التقدّم والتدريب، الأنشطة، الطلبات، الصحّة),
  each one offered only to those who may open it.
- **A report's page**: its filters at the top (date or period, unit, stage, gender…), the
  table, the totals, and the buttons «تنزيل Excel» and «تنزيل CSV» for those allowed; a
  print style without the menu.
- **The members list**: a «تنزيل» button (with `members.export` or `reports.export`) opening
  the column chooser: the fields grouped by section, P and R marked, the current filters
  kept.
- **The attendance summary, the badges follow-up and the applications**: a «تنزيل» button
  on each.
- Checked at a computer's and a phone's width, as before.

## 6. Privacy and audit

- Every download writes `report.export`: the report, the filters, the columns' keys, the
  number of rows and the format. **Never a value.** A health sheet also writes, per member,
  the health read of 04 §5 (who, when, which member) and the purpose given.
- No report, list, statistic or count shows health values, except F1.
- Counts are for the troop's users only; small numbers can point to a person (a unit with
  one girl), so no statistic leaves the system unless someone downloads it.
- An applicant's personal data never appears in a report once erased (09 §8).
- Downloads open only to signed-in users on `mis`; nothing public.

## 7. Model

**No table is needed**: reports read the existing tables, and the audit log records the
downloads. A migration only if the troop changes who may download (§4), or wants saved
column choices («قوالب التصدير», question 10: proposed not now).

Rules the code keeps, tested at the service level like the rest of the registry: the scope
of every query, the class of every column, the «يُصدَّر» switch, the former members, the
erased applications, the protected health permission.

## 8. Increments

- **10a, statistics and reports on the screen**: «التقارير» and the reports the troop
  chooses first (question 1), with their downloads of counts and G lists
  (`reports.export`); the downloads of the existing screens.
- **10b, member lists with chosen columns**: the column chooser, P and R columns
  (`members.export`), the «معلومات» sheet, the audit.
- **10c, the health sheet** (F1), if the troop wants it, as answered in question 7.

Each one as before: tests, a local smoke test, a rehearsal on a copy of production's data
(with the rollback, if there is a migration), the docs, then production only with the
user's approval. Then the import (6).

## 9. 10a as built (2026-12-15)

**The reports.** The starred reports of question 1 (D111), except the members list with
chosen columns, which is 10b:

| Report | Address | What it shows |
|---|---|---|
| A1 «الفوج اليوم» | `/admin/reports/troop` | on a day (today by default): each unit and each stage, boys, girls, the total, how many hold a position, and those whose membership is suspended apart |
| A2 «حركة السنة» | `/admin/reports/movement` | over a scouting year (the current one by default) or two days: joined, membership ended, suspended, reactivated, back after an end; by unit, by stage, and the reasons for ending |
| B3 «الانتقال بين المراحل» | `/admin/reports/moving-up` | the age in whole years on a day (by default the first day of the next scouting year) against the unit's stage; those out of range, the stage of their age, their position if any; those without a date of birth |
| B4 «الملفّات غير الموثّقة» | `/admin/reports/files` | current members whose file is not verified: its status, the sections sent back and those awaiting review; and the files of each unit by status |
| C4 «المهامّ» | `/admin/reports/positions` | who holds each position today and since when; the troop's and each unit's positions nobody holds |
| D1 «الحضور» | `/admin/reports/attendance` | the attendance summary of 7b (07 §7), the same figures, downloadable |
| E1 «طلبات الانتساب» | `/admin/reports/applications` | over a scouting year or two days, by the day received: a summary by step, by month, by the stage of the age on that day, «كيف عرفتم بالفوج» per form, accepted without the fee recorded, erased |

A4 waits for the association's form (question 2). The other reports of §2 (B2 contacts, C1
ranks, C2 badges, C3 training, D2 an activity's sheet) are not built; F1 is 10c.

**Rules chosen while building** (06 D112), each written under its report on the screen
(«طريقة الحساب») and in the downloaded file:
- a member counts on a day if they had joined by then and their membership had not ended,
  in the unit they were in that day; joining is the start of their first placement in a
  unit, or the day their file was created for a member never placed (at troop level);
  their status that day is read from the status history (a change counts from its
  effective day);
- each change of A2 counts in the unit the member was in on its day (the unit they just
  left, for an end);
- the stages are those of the units (the unit's stage page), as everywhere in the
  registry; members at troop level or in a unit without a stage are counted apart;
- «الانتقال» lists everyone out of range, leaders placed in units included, with their
  position so that they can be set aside; it never shows a date of birth;
- in B4, the sections are those the reader would see on the member's verification page
  (the health section only for those who read health data);
- C4 lists as vacant the troop's positions (for readers of the whole troop) and each
  unit's positions with no holder in that unit; group positions are not counted as
  vacant; a vacancy is a fact, not a rule that the position must be filled;
- E1 counts by the Beirut day the form was received; an erased application is counted
  with no personal data (its stage then «غير معروف»).

**Scope and permissions** (§4, D111):
- every report reads the members the reader may see with both `reports.view` and
  `members.read`, by the members list's own filter; the attendance report as «ملخّص
  الحضور» does (07 §5); the applications report needs `reports.view` and
  `applications.read` for the whole troop;
- «التقارير» is in the menu and on the home page for every holder of `reports.view`; a
  unit leader sees their unit, a group's viewer their group;
- a download needs `reports.export` over the same members (the attendance of one unit: for
  that unit; the troop's overview and the applications: for the whole troop). The
  migration `20261215120000_reports_troop_secretary` gives it to the troop secretary
  (question 6), as the troop leader has it; unit leaders download nothing (question 5).

**Downloads** (§3): «تنزيل Excel» (every table, each on its own sheet, right to left,
the header frozen, numbers as numbers and dates as dates, and the «معلومات» sheet: the
report, its filters, when (Beirut time) and by whom, the rows of each table, the notes,
«للاستعمال داخل الفوج») and «تنزيل هذا الجدول CSV» per table (UTF-8 with a byte order
mark). The workbook is written by the code (`src/lib/sheet-files.ts`, no new dependency:
a zip of XML parts, compressed with Node's zlib), checked by tests that read it back and
once with another program (Python's `openpyxl`). Text a spreadsheet would run as a
formula is written as text. The file goes straight to the browser
(`/admin/reports/<key>/download`): never stored, `Cache-Control: no-store`, named after
the report and the day (`report-troop-2026-12-15.xlsx`). Each download writes
`report.export` to the audit log: the report, the format, the table, the number of rows and
the filters; never a value. A refusal writes nothing.

**Printing**: «طباعة» prints the page from the browser, without the menu, the filters or
the buttons.

**Proven by** `tests/report-rules.test.ts` (the scouting year, the status on a day,
placements, joining, the period), `tests/sheet-files.test.ts` (the zip, CSV and workbook
read back) and `tests/integration/reports.int.ts` (the migration; who sees what; each
report's figures on sample members; the scopes of a unit leader and a group's viewer;
downloads refused, made and logged), with the updated `authorization.int.ts`,
`portal.int.ts` and `join-applications.int.ts`. Applying it is in the runbook (§4).

## 10. 10b as built (2026-12-15)

**The list.** «قائمة الأعضاء» (`/admin/reports/members`), first among the reports, for
every holder of `reports.view`, over the members they see with `members.read` (the members
list's own filter, as in 10a). The «الأعضاء» screen links to it («قائمة بأعمدة
تختارونها») for the same readers, keeping its filters. Its filters are the members
screen's: a name or member code, the unit, the group (when the reader sees any), current,
former or all members (former ones only for those who read them), and the file's status.
Members are listed by name.

**Columns** (06 D113). Every list starts with the full name and the member code; the
reader adds columns in «الأعمدة»:
- the list's own (G): the unit, the stage, the groups, the positions, the membership
  status, the activity status, the file's status, the day they joined the troop (10a's
  rule, D112) and the age in whole years today;
- the published profile's fields, by section and in the form's order, by their key (03 §3).
  A field is offered if it is enabled, is not a file, is not health data (in any section:
  health stays for 10c), may be exported (core fields always; the troop's own fields when
  «يُصدَّر» is on, so a field that may not be exported is absent from the screen too, and
  the screen and its file always match), and the reader may read its class through its
  access rules for some member. P and R columns are marked «شخصية» and «مقيّدة».

With no column chosen, the list shows the members screen's columns (unit, gender,
membership, file status) and the chooser is open; once columns are chosen it is folded.
The columns follow the order chosen. The address holds the keys (`c=` once per column, or
`cols=` separated by commas), so a list can be kept as a bookmark; a key the reader may
not choose, or no longer in the form, is dropped, with a note saying how many; a key that
is not a key is refused; 60 columns at most.

**Cells.** Each cell is checked again on its member. A reader whose roles differ from one
unit to another (the troop's general data, and the personal data of their own unit) sees
«غير متاح» where they may not read the field, explained under the table. Values read as on
the member's file: the options' labels, «غير معروف» and «لا ينطبق» as recorded, a field
that its conditions do not ask of this member left blank, dates as dates and numbers as
numbers. A phone shows where it comes from («03 123 456 (رقم الأب)»), or «لا يوجد رقم».
Records are summed up in one cell: the current address, each emergency contact as «name
(relationship): phone», the current job, the latest rank recorded (by the day attained),
degrees, courses and studies with their year, wood badge levels, the leadership bodies they sit on
today, languages and hobbies. A former member's unit reads «<unit> (سابقًا)»; one never
placed, «على مستوى الفوج (بلا وحدة)». Days, phones and member codes are isolated left to
right after Arabic text (the Unicode bidirectional rules), and a code never breaks at its
hyphens.

**Downloads** (§3, D111 question 5): Excel and CSV, as in 10a. A list of G columns needs
`reports.export` or `members.export`; a list with a P or R column needs `members.export`
(the troop leader, the troop secretary and the registry officer). The file holds the
members over whom the reader has that permission; unit leaders download nothing. A reader
who may download G lists but chose a P column is told to remove it to download. The
«معلومات» sheet adds the columns and, when the list holds P or R columns, «تنبيه: يحتوي
بيانات شخصية: لا تشاركه خارج الفوج.» (otherwise «للاستعمال داخل الفوج.»). Each download
writes `report.export` with the format, the number of rows, the filters and the columns'
keys; a search is written as «(بحث)» only, since it can be a name; never a value. A
refusal writes nothing.

**Not built**: saved column sets (question 10); B2 «جهات الاتصال» as its own report (this
list with the phone and emergency contact columns gives it); the health sheet (10c).

**Proven by** `tests/member-lists.test.ts` (which fields may be columns, by class, access
rules and «يُصدَّر»; the catalogue by section; a custom field's cell; the columns read
from the address and refused) and `tests/integration/member-lists.int.ts` (the list in
the index and from the members screen; the columns offered to each reader, never health
or a file; filters and scope; every kind of value, conditions, recorded answers, records,
health asked for and dropped; «غير متاح»; who may download what; the Excel file's sheet
and the audit without values), with the updated `reports.int.ts`. No migration; deploying
it is in the runbook (§4).

## 11. 10c as built (2026-12-15)

**The sheet** (F1; D111 question 7 (أ); 06 D114). «الورقة الصحية»
(`/admin/scouting-activities/<activity>/health`) opens from the activity's page, by a
button shown to readers of health data (`members.health.read`) on an activity that is not
cancelled. «التقارير» lists it under «الصحّة» for the same readers, pointing to the
activities, since it belongs to an activity and is not a report of its own.

**Who.** A reader of health data who sees the activity (07 §5): the troop secretary, a
unit leader, a unit or group secretary, a health officer. Each member's line only if the
reader reads that member's health data; the others are counted, without their names. The
troop leader, the registry officer and the system administrator (who holds every
permission but the protected ones, 04 §5) are refused.

**Which day.** One of the activity's days, chosen above the sheet: by default today during
the activity, its first day before it (a camp's sheet is printed beforehand) and its last
day after it.

**Who is on it.** The members expected that day as on the attendance sheet (07 §2: the
unit's, the group's, or the troop activity's units' members that day), and those added to
that day's sheet by name. Not those set apart there (suspended, «غير ناشط», «مسافر»),
counted under the sheet; nor former members; nor, once attendance is taken, those marked
absent or excused.

**What it shows**, as the troop's question lists it: the blood type, chronic diseases,
regular medication, medication allergies and glasses (each «نعم» with its details, in red;
«لا»; «غير معروف»; «—» when not given), and the current emergency contacts with their
phones. Not the vaccines, operations, the troop's own health fields or medical documents.
A member whose health section was never filled is marked «القسم الصحي لم يُملأ». Since 12a2
(06 D117) a member with a change waiting for the troop secretary is marked «تعديل صحي ينتظر
الموافقة», and so is each question concerned; the answer shown is the current one. The
emergency contacts are personal data (P): a reader who does not read that member's
personal data sees «غير متاح» (the health officer as shipped reads general data only).
Each line says the member's unit and group that day; one added by name is marked so.

**On the screen and printed only.** «طباعة» prints it from the browser without the menu,
the day's choice or the buttons; a computer shows a table, a phone a card per member. The
page warns «بيانات صحية سرّية: لا تُشارَك إلّا مع من يحتاجها في هذا النشاط…» and names who
opened it and when, on the screen and on paper. There is no download in any format, and
no address that makes a file of it; the page is never cached (`Cache-Control: no-store`).
`members.export.health` stays unused (D111 question 7 (أ) chose no download).

**The log.** Each opening writes `member.health.read` for each member shown, as the
member's health page does (04 §5), with `via: health_sheet`, the activity and the day; in
the same transaction, before anything is returned. Never a health value. A refusal, a
cancelled activity or a member not shown writes nothing. Printing is not a new opening.

**No migration**: the sheet reads the existing tables, and no role changes.

**Proven by** `tests/health-sheet.test.ts` (the activity's days, the day shown, who is on
the sheet, how an answer reads) and `tests/integration/health-sheet.int.ts` (who may open
it and the button; refusals logging nothing; no report and no download; who is on the
sheet before a camp and after a trip with attendance; the values, a removed contact and
the operations left out; the contacts withheld from the health officer; a unit leader's
and a group secretary's members; one entry per member shown and per opening; a cancelled
activity), with the updated `reports.int.ts`. Deploying it is in the runbook (§4).
