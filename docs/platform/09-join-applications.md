# 09 — Online join applications: design

**Status: the troop answered on 2026-12-14 ([questions-join-ar.md](questions-join-ar.md),
decision D109). 9a (receiving and following up) is live on production since 2026-12-14
(migration `20261214220000_join_applications`), the form closed until the troop opens it;
9b (accepting) is next.** Still open: the units' ages (question 9), so the system suggests no unit yet. This is
the third of the four parts the user chose to build before the import (06, increments 7–10).

Today the public page `/join` explains the steps and opens WhatsApp or the phone. With this
increment a family can send an application from the page, the troop follows it up in the
system, and (9b) an accepted application becomes a member without anything typed twice (the
brief's scenario 11, "application → member").

Contents: [1 Scope](#1-scope) · [2 The form](#2-the-form) · [3 An application's steps](#3-an-applications-steps) ·
[4 Domain model](#4-domain-model) · [5 Database rules](#5-database-rules) ·
[6 Permissions](#6-permissions) · [7 Screens](#7-screens) ·
[8 Abuse, privacy and audit](#8-abuse-privacy-and-audit) · [9 Increments](#9-increments)

---

## 1. Scope

**In:**
- a form reached from `/join`, filled by anyone, who says who they are to the applicant
  (question 1 (ج)), with one application per child, up to five children in one form
  (question 3);
- in the system, the list of applications and each one's follow-up: taken by someone,
  family contacted, trial meeting, waiting list, declined, withdrawn or set aside, with a
  reason where one is needed;
- «حذف بيانات الطلب»: by hand, the personal data of an application declined, withdrawn or
  set aside is erased, its line kept for the figures (question 14 (ج));
- a switch to open or close the form, with the troop's message when closed; **closed at
  deploy** until the troop opens it;
- (9b) accepting: the member is created («مسودّة»), placed in the unit chosen from the date
  chosen, with the form's data copied into their file; the fee followed up (question 12).

**Out** (question 17):
- payments and amounts (9b records only whether «الاشتراك» was paid, and when);
- documents, identity numbers, photos and health data: never on a public form; they are
  entered after acceptance by those allowed (identity R, health H, as for every member);
- messages to families: the system sends none (D28); the application's page has «اتصال»
  and «واتساب» links;
- an online status check for the family (they have no account);
- the yearly re-registration of current members;
- adults volunteering as leaders (question 2).

## 2. The form

Every field proposed was kept (question 4), except earlier scouting: on 2026-12-14 the
user removed «هل سبق له الانتساب إلى الكشافة؟» from the form (D109). Its three columns stay
in the database, unused, and an application that gave it still shows it. "Goes to" is where
the value lands on acceptance (9b); the application itself keeps what was sent.

| For | Field | Required | Goes to (class) |
|---|---|---|---|
| Each child | full name (first, father's, family) | yes | `Member.fullName` (G) |
| | gender | yes | `Member.gender` (G) |
| | date of birth | yes | `Member.dateOfBirth` (P) |
| | pupil of مدرسة روضة الفيحاء? | yes | the application only |
| | school, and class this year | no | `MemberEducation` (P), current |
| | relatives or friends in the troop | no | the application only |
| Who fills it | name, and relation: الأب، الأمّ، الوصيّ، المنتسب نفسه، أخ أو أخت، قريب، صديق، غير ذلك (with what) | yes | the application only |
| | their own mobile, when not the father or the mother | no | the application only |
| The family | father's mobile, mother's mobile | at least one | `MemberFamily` (P), normalised as every phone |
| | area: governorate and district | no | `MemberAddress` (P), current |
| | how they heard of the troop | no | the application only |
| | notes | no | the application only |
| | declaration (question 5) | yes | the application: when, and the text's version |

The declaration, worded for anyone filling the form (question 1 (ج)): «أقرّ بأنّ المعلومات
صحيحة، وبأنّ وليّ أمر المنتسب (أو المنتسب نفسه إن كان راشدًا) على علم بهذا الطلب وموافق عليه،
وأوافق على أن يحتفظ الفوج بهذه المعلومات لدراسة الطلب والتواصل مع العائلة.» Its version
(`2026-12-14`) is kept with the form.

Never asked: civil registry number, identity documents, health, emergency contacts (they
are read with health, 04 §6), photos.

The form suggests nothing to the family about units; the troop decides. In the system, the
application shows the age today; an applicant of 17 or more is shown as for the rovers'
stage (question 9, the troop's answer). No unit is suggested until the units' ages are
answered: they are published three ways (stage settings 7–10 / 11–16 / 17+, the unit
pages 9–11 / 12–14 / 15–17, the join schedule 9–11 / 12–16 / advanced 14–16).

## 3. An application's steps

| Status | Meaning | Next (9a) |
|---|---|---|
| جديد (`NEW`) | received | in progress, waiting, declined, withdrawn, set aside |
| قيد المتابعة (`IN_PROGRESS`) | someone took it: the family contacted, a trial meeting | waiting, declined, withdrawn, set aside; (9b) accepted |
| قائمة الانتظار (`WAITING`) | no place now (question 8) | in progress, declined, withdrawn, set aside; (9b) accepted |
| مقبول (`ACCEPTED`) | became a member (9b) | final |
| معتذَر عنه (`DECLINED`) | with a reason, for the troop only | reopened (in progress), with a reason |
| انسحب (`WITHDRAWN`) | the family no longer wants it, or never answered | reopened (in progress), with a reason |
| مُستبعَد (`DISCARDED`) | duplicate, a test, not serious; with a reason | final |

«استلام الطلب» assigns the application to whoever takes it; a new one moves to «قيد
المتابعة». Each step is dated by the database with its author and written to the step
history (from, to, who, when; no text). The application keeps the last step's reason. A
step is sent with the step the reader saw: if someone else changed it meanwhile, it is
refused, not overwritten.

The follow-up keeps dated notes: «تواصل مع العائلة», «اجتماع تجريبي», «ملاحظة» (questions 7
and 8 (أ)). A note written by mistake is removed with a reason and kept. A trial meeting may
also be recorded on the activity's sheet as a guest, by name (7a's `ActivityGuest`).

**Accepting (9b)** (questions 9, 10, 12):
- the person accepting chooses the unit and the date of joining (today by default);
- the page shows possible duplicates: a member, current or former, with the same name and
  date of birth, or the same parent's mobile; and other applications for the same child.
  Nothing is merged by itself. A former member is re-admitted from their own file (the
  existing «إعادة قبول العضو», `members.status`), and the application is then set aside as a
  duplicate naming them;
- in one transaction: the member is created («مسودّة», active), with a new member code, the
  data of §2 copied, and placed in the unit from the date chosen; the application becomes
  «مقبول» and links to the member, and the member's file shows «انتسب عبر الطلب …»;
- the fee (question 12 (أ)): «الاشتراك» not paid, or paid on a day with an optional note,
  recorded by whoever processes applications, with a list of accepted members not paid. No
  amount and no payment are held;
- no account is created: accounts stay a separate step (D28, D31).

## 4. Domain model

| Entity | Holds | Notes |
|---|---|---|
| `JoinSettings` | one row (`join`): open or closed, the message shown when closed, the reply delay told after sending (question 6, 7 days by default), who changed it and when | Not part of `SiteSettings`: that is website content (`site.content`); this belongs to whoever processes applications |
| `JoinSubmission` | one form as sent: a **reference**, received at (database clock), who filled it, their relation and own mobile, the parents' mobiles (as typed and in E.164), governorate, district, how heard, notes, the declaration (version, when); erased at and by | The reference is 7 random digits and a check digit, `1234-5678`, without the «RF-» of member codes: it reveals neither order nor count. The family sees it once, after sending |
| `JoinApplication` | the submission and the child's position in it (1–5), the child's data (§2), year of birth, status, the last step's reason, step date and author, who took it, erased at and by | One per child. Siblings share the submission. The year of birth is kept from the date for the figures |
| `JoinApplicationStatusChange` | application, from, to, who, when | Written by the database on every step; append-only |
| `JoinApplicationNote` | application, day, kind (`CONTACT` / `TRIAL` / `NOTE`), text, who, removal (when, by whom, why), erased at | The follow-up log |

## 5. Database rules

As for activities and badges (07 §3, 08 §4), these hold even with a bug in the
application, and each is proven by an integration test, raw SQL included
(`tests/integration/join-applications.int.ts`):
- nothing is deleted; a note is removed with a reason and kept; the step history and the
  settings' row are never deleted;
- a form arrives with its children in one transaction, on the database's clock; an
  application arrives as «جديد», with nobody assigned, no reason and nothing erased;
- the steps of §3 only, each dated by the database with its author and written to the
  step history; declining and setting aside need a reason, and so does reopening; accepting
  is refused until 9b;
- an application's data, and who took it, change only while it is open (new, in progress,
  waiting); the family's part while one of its children's is;
- «حذف بيانات الطلب»: only for an application declined, withdrawn or set aside; it erases
  the child's data, the step's reason and its notes' text, keeping the step, the dates, the
  gender, the year of birth and whether a pupil of the school; then the family's part, once
  no child in the form keeps data. Afterwards nothing changes;
- dates: born neither in the future nor before 1900; a note's day neither in the future nor
  before the application arrived (Beirut);
- RLS on every table, as everywhere.

(9b) «مقبول» if and only if a member is linked, with the unit chosen and the joining date,
checked at commit; an accepted application's child data frozen, corrections then going to
the member's file; a member from one application at most.

## 6. Permissions

The catalogue already had `applications.read` and `applications.process` (04 §2); before
9a only the troop leader held them (and the system administrator, through «كلّ
الصلاحيات»). Question 11 (أ):
- the **troop secretary** gets both: receives, follows, (9b) accepts;
- the **troop leader** keeps `applications.read` and loses `applications.process`;
- the unit leaders and secretaries see no application;
- (9b) accepting also needs `members.create` and `placement.manage` on the unit chosen
  (the troop secretary holds both); no health permission is needed, since the form holds
  no health data.

An application's data is personal (P): its readers see the phones and the date of birth.
The migration writes the permission changes to the audit log, as when they are made in the
application, and updates the two roles' descriptions.

## 7. Screens

**Website (www):**
- `/join`: while the form is open, the first step becomes «قدّموا طلب الانتساب» and a button
  opens `/join/apply`; WhatsApp and the phone stay for questions (question 15). While it is
  closed, the page is as before. `/join` stays pre-rendered for an hour, as before;
  opening or closing the form from the settings refreshes it at once;
- `/join/apply` (redesigned 2026-12-14 at the user's request), in three steps with a
  progress bar: «المنتسب» (one block per child, «إضافة أخ أو أخت», up to 5; the date of
  birth as day, month and year lists, the age shown as it is chosen; the school asked only
  of those who aren't pupils of the school), «العائلة» (who fills it, as buttons; the
  parents' phones; where they live, how they heard of the troop, as buttons with «غير ذلك»,
  and notes), then «المراجعة والإرسال» (everything read back, each part with «تعديل», then
  the declaration). Each step is checked before the next, in Arabic beside the field; the
  server checks everything again. Beside the form on wide screens: what to have ready, what
  happens after sending, and WhatsApp for questions. Arabic, right to left, phone first;
  needs JavaScript, like the account activation page; nothing typed is lost going back and
  forth or when something must be corrected;
- after sending: «وصل طلبكم، شكرًا لكم», the children's first names, the reference (with a
  copy button), the delay of question 6 and the steps that follow;
- when closed: the troop's message (or a general one), with WhatsApp and the phone.

**System (mis):**
- «طلبات الانتساب» (`/admin/applications`), for readers of applications: at the top, the
  form's state on the website with one button to open or close it and its settings behind
  «إعدادات النموذج» (for those who process applications); four counts (new, with how long
  the oldest has waited; late: new for longer than the days promised to families; in
  progress; waiting); tabs by step with counts (open ones first), search by reference,
  phone (any of the form's three) or part of a name; one card per application on phones,
  a table on wider screens, the whole row opening it, with when it arrived («منذ 3 أيّام»)
  and «متأخّر» when late;
- an application's page: beside it (above it on phones) the follow-up (step, who has it,
  when it arrived and last changed, the reason), «استلام الطلب», and the step changes as
  buttons, each asking for its reason where one is needed; then the family's phones, each
  with WhatsApp (opening a greeting with the child's name and the reference, to edit) and
  call buttons. Then the child (empty optional fields left out), the family's part, the
  other children of the same form, the notes (written in place: kind, text, day; shown as a
  timeline) and the step history; correcting the child's or the family's data while open;
  erasing, set apart in red;
- a home card «طلبات انتساب جديدة» while some wait, with how long the oldest has;
- (9b) the suggested unit, possible duplicates, accepting, the fee, and «انتسب عبر الطلب …»
  on the member's file.

## 8. Abuse, privacy and audit

- The form only receives: it answers «وصل طلبكم» and the reference, and never says whether
  a child or a phone is already known (that would leak the registry).
- Against abuse, without a CAPTCHA unless it is abused: server-side validation and lengths;
  a hidden field that people don't fill; the time the page was served, signed by the
  server, so that a form sent within 4 seconds, or more than 12 hours later, is refused (a
  fresh time comes back with the refusal, nothing typed is lost); at most 20 attempts an
  hour from one connection (mobile carriers and a school's network put many families
  behind one address) and 5 a day with one parent's mobile, using the existing `RateLimit`
  table. The connection's address is never stored with an application; it is logged only
  with a blocked attempt («application.blocked»).
- The data is only in the system, for readers of applications; no public API, no export
  until increment 10 (with its permissions).
- **The audit log never holds an application's personal data** (question 14 (ج): erasing
  must leave nothing behind). Entries name the reference, the step, the fields changed and
  whether a reason was given, never values or texts. The form's settings are logged without
  the message.
- Applications are kept until erased by hand (question 14 (ج)); no timer.

## 9. Increments

- **9a, receiving and following up** (built): the tables, the public form and its
  confirmation, the list and the application's page, the steps and notes (except
  accepting), corrections, «حذف بيانات الطلب», the settings, the home card, the permissions
  of question 11. Migration `20261214220000_join_applications`.
- **9b, accepting**: the member created and placed, the data copied, the duplicates, the
  link both ways, the fee's follow-up; the unit suggested once the units' ages are
  answered.

Each one as before: migration, tests, a local smoke test, a rehearsal on a restore of the
production backup with its rollback, the docs, then production only with the user's
approval naming the migration. Then increment 10 (reports and exports), and 6 (the import)
last.
