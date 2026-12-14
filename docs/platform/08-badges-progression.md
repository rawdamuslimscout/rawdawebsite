# 08 — Badges and progression: design

**Status: the essential questions of [questions-badges-ar.md](questions-badges-ar.md)
were answered on 2026-12-12 (06 D106); the other questions keep their proposals until
answered. 8a, the catalogue, is live on production since 2026-12-14 (06 D107). 8b, the
members' progress, is live on production since 2026-12-14 (06 D108): that day the user gave the troop secretary
every step, with a setting that lets the unit leaders or the unit secretaries do it for
their own unit's members (§5).**
This is the second of the four parts the user chose to build before the import (06,
increments 7–10).

The user sent the Arab Scout Region's four hobby-badge guides on 2026-12-11 and asked for
every badge's name, picture and requirements. The catalogue built from them is in
[badges/](badges/): `catalogue.json` (the data the migration will seed), one review page
per guide in Arabic, and the pictures.

Contents: [1 Scope](#1-scope) · [2 The guides](#2-the-guides) · [3 Domain model](#3-domain-model) ·
[4 Database rules](#4-database-rules) · [5 Permissions](#5-permissions) · [6 Screens](#6-screens) ·
[7 Reminders and figures](#7-reminders-and-figures) · [8 History, privacy, audit](#8-history-privacy-and-audit) ·
[9 The catalogue files](#9-the-catalogue-files) · [10 Increments](#10-increments)

---

## 1. Scope

**In (proposed):**
- the catalogue of hobby badges (شارات الهواية) of the four guides: their groups (مجموعات),
  badges, requirements, pass rules, prerequisites, medals (أوسمة) and pictures, with the
  troop's own badges added and those it doesn't use withdrawn (D106);
- each member's progress, as the guides describe it: the badge the member chose and when,
  each requirement passed (when, and who tested it), the badge earned, and the day it and
  its certificate were presented;
- medals, for the stage whose guide has them;
- the unit's personal progress record (سجل التقدم الشخصي), which the guides ask the unit
  leader to keep;
- the reminders the guides imply: a badge chosen long ago and not earned, and an earned
  badge not yet presented.

**Not in it (to confirm, question 20):**
- the requirements of the degrees (المبتدئ، الثانية، الأولى…): the guides contain none.
  The degrees stay as 4e records them (date, certificate) until the troop provides its
  progression programme;
- printing certificates, ordering badges, costs;
- any link with the public website.

## 2. The guides

The Arab Scout Region's (الإقليم الكشفي العربي) hobby-badge guides, 2020 editions. Their
colophon allows Arab scout associations to reprint and use them.

| Guide | Region's stage | Pages | Badges | Requirements | Groups | Medals | Shape of the badge |
|---|---|---|---|---|---|---|---|
| دليل شارات الأشبال والفراشات | الأشبال | 105 | 74 | 399 | 10 | none | equilateral triangle, 4.5 cm, yellow ground, blue frame |
| دليل شارات فتيان وفتيات الكشافة | الفتيان | 130 | 87 | 570 | 10 | 10 | circle, 2 cm, olive ground, green frame |
| دليل شارات فتيان وفتيات الكشاف المتقدم | الكشاف المتقدم | 110 | 90 | 662 | 10 | none | pentagon, 4.5 cm side, dark purple ground, white frame |
| دليل شارات الجوالة والدليلات | الجوالة | 28 | 20 | 147 | none | none | hexagon, 3 cm side, white ground, red frame |

In all, 271 badges and 1,778 requirements. Most badges of the same name recur from
stage to stage (راكب الدراجة, السباح, المسعف…) with different requirements. The rovers'
are their own (الإعلامي, الإغاثي, المبرمج, المواطنة…).

**The troop had three stages and the Region four.** The troop's «الكشافة والمرشدات»
(11–16) spanned the Region's الفتيان and الكشاف المتقدم, and the troop has advanced scouts
(its «فرقة المتقدم»). So **each unit uses one guide** (D106, question 2): by default its
stage's (the cubs' for الأشبال والزهرات, the scouts' for الكشافة والمرشدات, the rovers' for
الجوالة والدليلات), and a unit of advanced scouts is set to the advanced guide. **Since D110**
(2026-12-14) the troop has the Region's four stages, «الكشاف المتقدّم» (14–17) among them: the
advanced guide is that stage's, and its units use it by default.

**Rules common to the four guides** (scouts guide pp. 4–8, and the same pages of the
others):
1. Each badge has its own requirements. A badge is earned by passing all of them, or a
   given number «N متطلبات مما يلي», sometimes «على أن يكون من ضمنها رقم …» (some of them
   compulsory). The cubs' and scouts' guides use both (56 and 48 badges «N of M»; 4 and 33
   with compulsory requirements); every advanced and rovers badge needs all its
   requirements.
2. Requirements may be passed in any order.
3. The member chooses the badge, «دون تدخّل القائد».
4. Requirements are passed through exercises, practice, reading, research or shared work,
   parents included.
5. The unit leader (قائد الفرقة / قائد العشيرة) keeps a personal progress record for each
   member: the member's details and photo in uniform, the badges, and when the member
   started each.
6. The approved certificate and the badge are presented at an occasion of the unit, the
   commission or the association, **no later than one month** after the badge is earned.
7. If the member has not earned the badge some time after choosing it, the leader steps in:
   encourages, involves the parents, or **simplifies some requirements**. The time is
   **two and a half months** for the cubs and the scouts, **two months** for the advanced
   scouts and the rovers.
8. Badges are awarded by the association's badge committee, or by the unit leader at unit
   level.

**Only in the scouts guide:**
- **medals**: a medal (وسام) of a group after **4 badges of that group**. The ten medals:
  الرياضة، البيئة، الثقافة، حياة الخلاء، الخدمة العامة، العلوم، فنون البحر، فنون الجو،
  الفنون، المهن;
- «هاوي الثقافة المقدسية» is required to pass from the second degree to the first
  (question 14). The advanced guide says the same on the badge's page.

**Prerequisites** (the scouts guide's rules cite الغواص, which needs السباح) are written in
the cubs', scouts' and advanced guides as a requirement of the badge: «يحصل على شارة
سباح». 17 such requirements: الغواص needs السباح (and المنقذ, for the scouts and the
advanced scouts), قائد شراع needs المجدف, and the navigators need المجدف and قائد شراع.
They are ticked by hand like any other requirement (D106, question 12 (ج)); the screen
shows whether the member holds the badge named.

**Discrepancies in the guides** are listed in [badges/README.md](badges/README.md), and
those that change a rule are put to the troop (question 13).

## 3. Domain model

The catalogue and the progress are separate: the catalogue is reference data, edited
rarely; the progress is the member's history, never rewritten.

| Entity | Holds | Notes |
|---|---|---|
| `BadgeGuide` | key, title, issuer, edition (2020), the Region's stage name, the troop's stage whose units use it by default (`StageDefinition`; none for the advanced guide), the reminder delay (2 or 2.5 months), whether it has medals, order, active | One row per guide; at most one default guide per stage |
| `UnitProfile.badgeGuideId` | the guide a unit uses, when it isn't its stage's default | Set in the unit's settings, with `reference-data.manage` for that unit, like the unit's gender (D106) |
| `BadgeGroup` | guide, key, Arabic label, order, the medal's name and picture (scouts only), the number of badges a medal needs (4) | The rovers' guide has no groups: its badges have none |
| `Badge` | guide, group, key, Arabic name, picture, **pass rule** (`passCount`: a number, or none for «all»), the guide's page, **origin** (the Region's guide or the troop), order, active | Named as printed. A badge of the same name in two guides is two badges (their requirements differ). A troop badge has no page and may have no picture (D106) |
| `BadgeRequirement` | badge, number, the number as printed, text, sub-points (ordered list), **compulsory** (the «من ضمنها رقم …» of the rule), and the **badge it asks for**, if any («يحصل على شارة سباح») | The text as printed, the guide's own mistakes included (§9). A requirement that asks for a badge is ticked by hand like any other (D106, question 12 (ج)) |
| `MemberBadge` | member, badge, **chosen on**, earned on and by whom, stopped on and why, **presented on** and at what occasion, certificate reference, a note, **entered later** (earned before the system, question 18), who created and last changed it, removal (when, by whom, why) | The status is derived: earned, else stopped, else in progress. The member's unit on the day chosen (else the current one) is filled by the database, as for attendance (07 §3.6), so a later transfer keeps the history (D108) |
| `MemberBadgeRequirement` | the member's badge, the requirement, **passed on**, examiner (a name: often someone outside the troop, question 6), **simplified** and how (question 9), who recorded it, removal | Composite keys with the member's badge and with the requirement, so a requirement of another badge can't be attached |
| `MemberMedal` | member, group, **presented on** and at what occasion, removal | The medal itself is earned automatically, on the day of the group's fourth earned badge, and computed, not stored (question 11 (أ)); this row records its presentation, accepted only once it is earned (D108) |

## 4. Database rules

As for activities (07 §3), these hold even with a bug in the application, and an
integration test proves each:

1. **The catalogue is never deleted.** Guides, groups, badges and requirements are
   withdrawn (`active = false`). A requirement's text, number and «compulsory» flag can
   be corrected only while no member has passed it; after that a correction is a new
   requirement, and the old one is withdrawn.
2. **A badge's requirements belong to it.** A member's requirement row points at a
   requirement of the badge the member chose (composite foreign key).
3. **Earning follows the rule.** A badge becomes earned only if the passed, not removed,
   active requirements number at least `passCount` (or all the active ones when there is
   none), with every active compulsory one among them; checked at commit. A requirement
   that asks for a badge is one like the others (D106). A badge entered later (earned
   before the system, question 18) has its day earned only, and no requirements.
4. **Dates in order, none in the future**: chosen ≤ each passed ≤ earned ≤ presented ≤
   today (Beirut); stopped ≥ chosen; a badge is earned or stopped, never both.
5. **One open choice per member and badge**: a badge in progress or earned can't be chosen
   again; a stopped one can, and is then not resumed.
6. **An earned, stopped or removed badge is frozen.** Its requirement rows can't be
   added, removed or changed unless the earning is undone (with a reason) or the badge
   resumed.
7. **The unit's guide** (D106): a badge is chosen only from the guide of the member's
   unit, for a current member who has a unit, and only while the badge and its guide are
   active. Badges stay with the member after a transfer or moving up.
8. **Nothing is deleted**: badges, requirement rows and medals' presentations are removed
   with a reason, kept and frozen (as for the scouting records, 06 D53). Every table has
   RLS.
9. **A medal's presentation** is recorded only once the medal is earned (the group's
   number of earned badges), and not before the day it was.

## 5. Permissions

As the user decided on 2026-12-14 (D108, replacing D106's answers to questions 3 and 4):

| Permission | Allows | Checked against |
|---|---|---|
| `badges.manage` (new, 8b) | every step of a member's badges: choosing, ticking requirements and simplifying one, awarding (the database checks the rule) and undoing it with a reason, presenting (several members at once), correcting, stopping and resuming, removing with a reason; medals' presentations; «متابعة الشارات» | the member, in their current unit |
| `reference-data.manage` (existing) | correcting the catalogue's text before use, withdrawing and restoring a badge, adding the troop's own (question 17); setting a unit's guide | troop level; the unit, for its guide |

| Role | Change |
|---|---|
| أمين سرّ الفوج (troop secretary) | + `badges.manage`, for the whole troop (given by the migration, logged) |
| قائد الوحدة، أمين سرّ الوحدة | nothing, as shipped; the system administrator may give it to either role in «من يمنح الشارات» (`/admin/badges`), and take it back. It then applies to every holder of the role, for their own unit's members (**reading: per role; to confirm**) |
| قائد الفوج، أمين سرّ مجموعة، قادة المجموعات، المشاهد | nothing new: they read |
| مدير النظام | all permissions, as now |

The switches edit the two roles' permissions, as the roles page does: only someone who
manages roles **and** holds `badges.manage` for the whole troop may change them (the
no-escalation rule, 04 §5), that is the system administrator; the troop leader manages
roles but doesn't give badges. Each change is logged as a change of the role's
permissions. `reference-data.manage` is held by the system administrator, the registry
officer, the troop secretary and the troop leader (question 17 proposed the first two; to
confirm).

**Reading:** a member's badges are visible to those who read the member's general data
(`members.read`) or give them badges (question 5). They aren't personal or health data.
Removed entries are shown only to those who give badges. The catalogue (names, pictures,
requirements) is visible to every account; who earned a badge, only among the members the
reader may see. The member sees their own badges in «حسابي», without notes, examiners or
removed entries (question 16).

## 6. Screens

- **«دليل الشارات»** (`/admin/badges`): the guides, each with its groups and the units
  that use it; a badge's page with its picture, rule, requirements and prerequisites, and
  «حصلوا عليها» (8b: who earned it and how many are working on it, among the members the
  reader may see). Those who manage reference data correct the text, withdraw and restore
  badges, and add the troop's own. For the system administrator, «من يمنح الشارات»: the
  two switches of §5. For those who give badges, a link to «متابعة الشارات».
- **The unit's page**: the guide the unit uses (by default its stage's), and a link to its
  record.
- **The member's «الشارات» tab** (`/admin/members/<id>/badges`): badges in progress
  (requirements ticked, with dates, examiners and simplifications, and what is missing),
  earned (presented or not), stopped; medals. For those who give badges, every form of
  §5 and the removed entries.
- **The unit's «سجلّ التقدّم الشخصي»** (`/admin/units/<id>/badges`): one line per current
  member: badges in progress and since when (past the guide's delay marked), earned and
  whether presented, stopped.
- **«متابعة الشارات»** (`/admin/badges/follow-up`): §7's two lists, among the members the
  reader gives badges to, with the presentation of several badges at one occasion; a card
  on the home page when something is waiting.
- **«حسابي» → «شاراتي»**: the member's own badges and progress, and medals earned, without
  notes or examiners.

## 7. Reminders and figures

- **«تجاوزت مدّة الدليل»**: badges chosen more than the guide's delay ago (75 or 60 days)
  and not earned, for those who give badges, like «غياب متكرّر» (07 §7); the unit's record
  marks them too. The guide asks the leader to encourage, involve the parents, or
  simplify; the system sends nothing (D28).
- **«بانتظار التسليم»**: badges earned and not presented, «تأخّر التسليم» after a month.
  Badges entered later are not followed.
- **Figures** (increment 10 may add more): badges earned per unit and period, the most
  chosen badges, members with no badge.

## 8. History, privacy and audit

- Every step is kept with who did it and when: the rows keep who created, earned, last
  changed and removed them, and the audit log names each change and the fields corrected
  (never their text; the reason for undoing an award is logged, as for revoked roles).
  A correction replaces the value, as for the scouting records.
- The examiner is a name, not an account: the system stores no other data about a
  non-member (as for guests, 07 §2).
- Pictures are the Region's published insignia, not personal data: they are served as
  static files. A member's photo for the progress record is the member's existing photo,
  not a new upload.

## 9. The catalogue files

[badges/](badges/) holds:
- `catalogue.json`: the four guides, their groups, badges (key, name, pass rule,
  compulsory requirements, page, picture), requirements and sub-points, the scouts'
  medals, and the prerequisites found. The migration of 8a will seed from it;
- `pictures/<guide>/<key>.webp`: each badge's picture (256 px, transparent background),
  and the scouts' medals. The application serves the same files from
  `public/images/badges/<guide>/<key>.webp`;
- `<guide>-ar.md`: one review page per guide, in Arabic, with each badge's picture, rule
  and requirements, for the troop to check;
- `README.md`: how the catalogue was made, and the discrepancies found in the guides.

**How it was made**: the text was taken from the PDFs' text layer (with its broken
lam-alef ligatures repaired) and checked line by line against the rendered pages, which
fix the order of numbers and brackets. The text is as printed, the guides' own spelling
included. The pictures are the images embedded in the PDFs; white margins were made
transparent.

## 10. Increments

- **8a, the catalogue** (live on production since 2026-12-14, 06 D107): migration `20261214120000_badge_catalogue`
  with the tables of §3 for the catalogue and the unit's guide, seeded from
  `catalogue.json` by `scripts/badge-catalogue-sql.mjs`; the pictures; «دليل الشارات»;
  editing the catalogue (D106); the unit's guide on its page. Tests in
  `tests/integration/badges.int.ts` (rules 1 and 8, the rule that can be met, who reads
  and who keeps) and `tests/badge-catalogue.test.ts` (the seed is the catalogue, every
  picture served).
- **8b, progress** (live on production since 2026-12-14, 06 D108): migration `20261214180000_member_badges`
  with the three tables of §3 for members' badges, requirements passed and medals'
  presentations; the rules of §4; `badges.manage` for the troop secretary and the
  setting of §5; the screens of §6. Tests in `tests/integration/member-badges.int.ts`
  (every rule, raw SQL included, every scope, the setting, the screens) and
  `tests/badge-progress.test.ts` (the rule, the follow-up, the medals); a smoke test of the
  built application and a rehearsal on a restore of the production backup, rollback
  included.
- **Later, if the troop provides it**: the degrees' requirements, and «هاوي الثقافة
  المقدسية» checked when the first degree is recorded (question 14).

Then increment 9 (online join applications), 10 (reports and exports), and 6 (the
import) last, as the user decided on 2026-12-10.
