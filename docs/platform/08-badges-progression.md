# 08 — Badges and progression: design

**Status: the essential questions of [questions-badges-ar.md](questions-badges-ar.md)
were answered on 2026-12-12 (06 D106); the other questions keep their proposals until
answered. 8a, the catalogue, is live on production since 2026-12-14 (06 D107); 8b, the
members' progress, is next.**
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

**The troop has three stages and the Region four.** The troop's «الكشافة والمرشدات»
(11–16) spans the Region's الفتيان and الكشاف المتقدم, and the troop has advanced scouts
(its «فرقة المتقدم»). So **each unit uses one guide** (D106, question 2): by default its
stage's (the cubs' for الأشبال والزهرات, the scouts' for الكشافة والمرشدات, the rovers' for
الجوالة والدليلات), and a unit of advanced scouts is set to the advanced guide.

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
| `MemberBadge` | member, badge, **chosen on**, status (`IN_PROGRESS` / `EARNED` / `STOPPED`), earned on, **presented on** and at what occasion, certificate reference, a note, who recorded each step and when, removal (when, by whom, why) | The member's unit and group on the day chosen and the day earned are filled by the database, as for attendance (07 §3.6), so a later transfer keeps the history |
| `MemberBadgeRequirement` | the member's badge, the requirement, **passed on**, examiner (a name: often someone outside the troop, question 6), **simplified** and how (question 9), who recorded it, removal | Composite key with the member's badge, so a requirement of another badge can't be attached |
| `MemberMedal` | member, group, earned on (the day of the fourth badge), presented on, removal | Created by the database when the fourth badge of a group is earned (question 11) |

## 4. Database rules

As for activities (07 §3), these hold even with a bug in the application, and an
integration test proves each:

1. **The catalogue is never deleted.** Guides, groups, badges and requirements are
   withdrawn (`active = false`). A requirement's text, number and «compulsory» flag can
   be corrected only while no member has passed it; after that a correction is a new
   requirement, and the old one is withdrawn.
2. **A badge's requirements belong to it.** A member's requirement row points at a
   requirement of the badge the member chose (composite foreign key).
3. **Earning follows the rule.** A badge becomes `EARNED` only if the passed, not removed,
   requirements number at least `passCount` (or all the active ones when there is none),
   with every compulsory one among them. A requirement that asks for a badge is one like
   the others (D106).
4. **Dates in order, none in the future**: chosen ≤ each passed ≤ earned ≤ presented ≤
   today (Beirut).
5. **One open choice per member and badge**: a badge in progress or earned can't be chosen
   again; a stopped one can.
6. **An earned badge is frozen.** Its requirement rows can't be removed or changed unless
   the earning itself is undone, with a reason.
7. **The unit's guide** (D106): a badge is chosen only from the guide of the member's
   unit on that day. Badges stay with the member after a transfer or moving up.
8. **Nothing is deleted**: choices are stopped or removed with a reason, requirement rows
   removed with a reason (kept, as for the scouting records, 06 D53). Every table has RLS.

## 5. Permissions

As the troop decided (D106, questions 3 and 4):

| Permission | Allows | Checked against |
|---|---|---|
| `badges.record` (new, 8b) | choosing a badge for a member, recording a requirement passed, simplifying one (question 9's proposal), stopping a badge, recording the presentation | the unit the badge was chosen under |
| `badges.award` (new, 8b) | marking a badge earned (the database checks the rule), or undoing it with a reason | the unit the badge was chosen under |
| `reference-data.manage` (existing) | correcting the catalogue's text before use, withdrawing and restoring a badge, adding the troop's own (question 17); setting a unit's guide | troop level; the unit, for its guide |

| Role | Change |
|---|---|
| أمين سرّ وحدة (unit secretary) | + `badges.record` (question 3) |
| قائد وحدة (unit leader) | + `badges.award` (question 4 (ب)); reads, records nothing else **(to confirm)** |
| أمين سرّ مجموعة، قادة المجموعات، قائد الفوج، أمين سرّ الفوج | nothing new: they read **(to confirm)** |
| مدير النظام | all permissions, as now |

Both roles already hold a protected permission (`members.health.read`), so only the system
administrator grants them (04 §5); adding these permissions changes nothing there.
`reference-data.manage` is held by the system administrator, the registry officer, the
troop secretary and the troop leader (question 17 proposed the first two; to confirm).

**Reading:** a member's badges are visible to those who read the member's general data
(`members.read`). They aren't personal or health data. The catalogue (names, pictures,
requirements) is visible to every account. The member sees their own badges in «حسابي»
(question 16).

## 6. Screens

- **«دليل الشارات»** (`/admin/badges`): the guides, each with its groups and the units
  that use it; a badge's page with its picture, rule, requirements and prerequisites; who
  earned it (8b, for those who may read the members). Those who manage reference data
  correct the text, withdraw and restore badges, and add the troop's own.
- **The unit's settings**: the guide the unit uses (by default its stage's).
- **The member's «الشارات» tab**: badges in progress (requirements ticked, with dates and
  examiners), earned (date, presented or not), stopped; medals.
- **The unit's «سجل التقدم الشخصي»**: one line per member: badges in progress and since
  when, earned, waiting to be presented. Printable.
- **Recording** (the unit secretary): choose a badge (from the guide of the member's
  unit), tick requirements (one or several on the same day and with the same examiner),
  record the presentation for several members at once (one occasion, one date).
  **Awarding** (the unit leader): mark earned, once the system finds the rule met.
- **«حسابي» → «شاراتي»**: the member's own badges and progress, without notes.

## 7. Reminders and figures

- **«شارات متأخّرة»**: badges chosen more than the guide's delay ago (2.5 or 2 months)
  and not earned, for the unit's leaders, like «غياب متكرّر» (07 §7). The guide asks the
  leader to encourage, involve the parents, or simplify; the system sends nothing (D28).
- **«بانتظار التسليم»**: badges earned more than a month ago and not presented.
- **Figures** (increment 10 may add more): badges earned per unit and period, the most
  chosen badges, members with no badge.

## 8. History, privacy and audit

- Every step is kept with who did it and when; corrections keep the previous value in
  the history, as for the scouting records.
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
- **8b, progress**: the tables for members' badges, requirements and medals; the rules of
  §4; the permissions and roles of §5; the member's tab, the unit's record, recording,
  reminders and «شاراتي». Integration tests for every rule and scope; a smoke test and a
  rehearsal on a restore of the production backup, rollback included.
- **Later, if the troop provides it**: the degrees' requirements, and «هاوي الثقافة
  المقدسية» checked when the first degree is recorded (question 14).

Then increment 9 (online join applications), 10 (reports and exports), and 6 (the
import) last, as the user decided on 2026-12-10.
