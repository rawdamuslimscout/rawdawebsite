# 07 — Activities and attendance: design

**Status: answered 2026-12-10; increment 7a live on production since 2026-12-11
(06 D103); 7b, the summaries, live since 2026-12-11 (06 D105).** This is the first of the four
parts the user chose to build before the import (06, increments 7–10). The user answered
the 18 questions of **[questions-activities-ar.md](questions-activities-ar.md)** on
2026-12-10, and clarified 4 and 5 the same day. The decisions are D99–D102 in
[06-decisions.md](06-decisions.md). Readings marked **(to confirm)** interpret an answer
that left room; each would be a small change.

Contents: [1 Scope](#1-scope) · [2 Domain model](#2-domain-model) · [3 Database rules](#3-database-rules) ·
[4 ERD](#4-entity-relationship-diagram) · [5 Permissions](#5-permissions) · [6 Screens](#6-screens) ·
[7 Statistics](#7-statistics) · [8 History, privacy, audit](#8-history-privacy-and-audit) ·
[9 Increments](#9-increments)

---

## 1. Scope

**In:**
- the troop's activities, at troop, unit or group level, on one day or over several;
- each member's attendance, **day by day** (question 10);
- guests, by name (question 9);
- the summaries: a member's attendance over a period, a unit's, and members who missed
  their unit's last three meetings.

**Out (question 18, confirmed):**
- fees and payments;
- parents' consent;
- transport and equipment;
- sending messages (the system sends none, D28);
- QR check-in;
- any link with the public website (question 17): its «الأحداث» (`EventItem`) and
  «نشاطاتنا» (`Activity`) stay website content.

## 2. Domain model

| Entity | Holds | Notes |
|---|---|---|
| `ScoutingActivityType` | key, Arabic label, order, active | Seeded with question 1's list. Editable (question 1) by `reference-data.manage`: add, rename, reorder, withdraw. The key is fixed and used entries are never deleted. Keys stay stable for progression (increment 8) |
| `ScoutingActivity` | type, title, **level** (`TROOP` / `UNIT` / `GROUP`), its unit or group, start date, optional end date, optional start and end times, place, description, cancellation (when, by whom, why), who created and last changed it | One row per occurrence: a weekly meeting is one activity each week, created with «نشاط جديد» (question 3). Named `Scouting…` to stay apart from the website's `Activity` and the member's `ActivityStatus` |
| `ScoutingActivityUnit` | the units a **troop** activity concerns | A unit or group activity concerns its own unit. A troop activity may name none, e.g. a leaders' meeting; its participants are added by name |
| `AttendanceRecord` | activity, **day**, member, **status** (`PRESENT` حاضر / `LATE` متأخّر / `ABSENT` غائب / `EXCUSED` بعذر, question 6), the member's unit and group **on that day**, an optional note, who recorded and last changed it and when, removal (when, by whom, why) | One per member, activity and day. The unit and group are filled by the database from the memberships valid that day, so a later transfer never rewrites them |
| `ActivityGuest` | activity, day, full name, optional note, who added it, removal | Someone attending before joining (question 9). Only the name: no other data about a non-member |

An activity is **held** once its start date has come and it isn't cancelled. A weekly
meeting of a unit created without a place takes the unit's published meeting place
(`OrgNode.meetingLocation`), confirmed by the user on 2026-12-11. It doesn't take the published meeting time:
that is free text (such as «كلّ سبت من 4 إلى 6»), not a time, so the form asks for one.
An activity created without a title takes its type's name.

**Who is on a day's sheet** (question 8):
- the members whose unit membership (or group membership, for a group activity) was
  current that day, leaders appointed in the unit included;
- members who are suspended, or whose activity status is «غير ناشط» or «مسافر», are
  listed apart and are not expected;
- anyone else may be added by name, by someone allowed to record their attendance.

The sheet is a proposal: only the rows saved exist.

## 3. Database rules

These rules hold even if the application has a bug, and each is proven by an integration
test:

1. **Level and place agree.** A `TROOP` activity has no unit and no group. A `UNIT`
   activity has a unit (an `OrgNode` of kind `unit`, through the composite key). A
   `GROUP` activity has a group of that unit (composite key `(groupId, unitId)`). Only
   troop activities have rows in `ScoutingActivityUnit`, and a unit stays on a troop
   activity while attendance is recorded under it. The level, unit and group never
   change.
2. **Dates.** The end date, when given, is on or after the start date, and its times are
   well formed. Once the activity has attendance or guests, its dates may change only if
   every recorded day stays within them.
3. **Attendance only for a held day.** A row's day lies within the activity's dates and
   isn't after today (the database's date in Beirut). No row on a cancelled activity.
4. **Cancelling** is refused once the activity has rows (attendance or guests) that
   aren't removed. Cancelling is final.
5. **One row per member, activity and day** (partial unique index on the rows not
   removed).
6. **The unit and group on that day**: the database fills them from the memberships
   valid on the row's day, and ignores the client's values. They never change, nor do the
   activity, member and day.
7. **No new row for a member whose membership has ended.** Rows recorded before stay,
   and can still be corrected.
8. **Nothing is deleted**: activities are cancelled, attendance rows and guests removed
   with a reason (kept and frozen, as for the scouting records, 06 D53), and types
   withdrawn. Every table has RLS, like every other table.

## 4. Entity-relationship diagram

```mermaid
erDiagram
    ScoutingActivityType ||--o{ ScoutingActivity : "kind"
    OrgNode ||--o{ ScoutingActivity : "unit activity"
    ScoutGroup ||--o{ ScoutingActivity : "group activity"
    ScoutingActivity ||--o{ ScoutingActivityUnit : "troop activity concerns"
    OrgNode ||--o{ ScoutingActivityUnit : ""
    ScoutingActivity ||--o{ AttendanceRecord : "sheet, day by day"
    Member ||--o{ AttendanceRecord : "attendance history"
    OrgNode ||--o{ AttendanceRecord : "unit that day"
    ScoutGroup ||--o{ AttendanceRecord : "group that day"
    ScoutingActivity ||--o{ ActivityGuest : "guests, day by day"
```

## 5. Permissions

**The secretaries do it** (questions 4 and 5, clarified): activities are created by the
secretary of their level, and attendance is taken by the unit's and the group's
secretaries. The leaders read.

| Permission | Allows | Checked against |
|---|---|---|
| `activities.manage` | creating, editing and cancelling an activity, and adding its guests | the activity's level: a group activity on its group (or its unit, or the troop); a unit activity on its unit (or the troop); a troop activity at troop level |
| `attendance.record` | marking, correcting and removing attendance | the member's current unit or group, **or** the unit or group the row was recorded under (question 12) |

A row for a member with **no unit** that day (a troop-level leader at a troop activity)
is recorded by whoever manages troop activities. Such members are visible at troop level
only (04 §3) **(to confirm)**.

**Roles** (the migration changes them, audited, as in 4b, D45):

| Role | Scope | Change |
|---|---|---|
| أمين سرّ وحدة (unit secretary), **new** | UNIT | `activities.manage`, `attendance.record`; since 2026-12-11 also `members.read`, `members.personal.read`, `members.health.read` 🔒 (06 D104) |
| أمين سرّ مجموعة (group secretary), **new** | GROUP | `activities.manage`, `attendance.record`; since 2026-12-11 also `members.read`, `members.personal.read`, `members.health.read` 🔒 (06 D104) |
| أمين سرّ الفوج (troop secretary) | ORGANIZATION | + `activities.manage` (troop activities) |
| عميد الفوج (troop leader) | ORGANIZATION | − `activities.manage`, − `attendance.record` |
| قائد مجموعة (group leader) | GROUP | − `attendance.record` |
| قائد وحدة, مسؤول وحدة, أمين السجل | | unchanged: they read |
| مدير النظام | ORGANIZATION | unchanged: all permissions |

Consequences:
- **Only the system administrator can grant the two new roles.** The no-escalation rule
  (04 §5) needs the granter to hold every permission of the role at troop level, and the
  troop leader no longer does, as for the registry officer since 4b **(to confirm)**.
  Since 2026-12-11 the roles also hold `members.health.read`, so only a holder of
  `roles.grant.health` (the system administrator) may grant, revoke or edit them.
- **The secretaries open their members' files** (the user, 2026-12-11, 06 D104; 7a
  shipped them without): general, personal (emergency contacts included) and health
  data, read only, for their unit or group, with the member's documents of those classes
  and the «الحضور» tab. Migration `20261211120000_secretaries_read_members`.
- The roles are software permissions, not scouting positions (04 §1). The troop can add
  «أمين سرّ» positions in «المهامّ» to record the appointments; the migration adds none
  **(to confirm)**.

**Reading:**
- an activity is visible to those whose `members.read`, `activities.manage` or
  `attendance.record` covers its unit or group; a group's readers also see their unit's
  own activities (the weekly meeting, for one);
- a troop activity's title, date and place are visible to every reader (not personal
  data);
- attendance rows are visible where the reader may read the member, or the row's unit or
  group (question 12), or may record the row;
- a row's note is visible only to those who may record that row, or who read the
  member's personal data (question 7);
- guests' names, to those who may see the activity's sheet.

**Writing** (built 2026-12-10): attendance is marked, corrected and removed only on an
activity the user can see. A unit's secretary therefore doesn't record their member's
visit to another unit's activity; the visit is recorded when the activity is the troop's,
or by the system administrator (confirmed by the user on 2026-12-11). Guests are added and removed by whoever
manages the activity, or records attendance for its unit or group (for a troop activity,
for one of its units).

## 6. Screens

All screens are in the site's design, in Arabic, and usable on a phone: secretaries mark
attendance during the meeting.

- **«الأنشطة والحضور»** (menu; `/admin/scouting-activities`, since `/admin/activities` is
  the website's «نشاطاتنا» editor): upcoming and past activities, the past ones filtered
  by unit, type and period; **«نشاط جديد»** for those who may create one, offering only
  the places they may use (question 3).
- **An activity's page**: its details, editing, «إلغاء النشاط» with a reason, and the
  sheet of one day (a day picker for activities over several days):
  - grouped by unit, then group;
  - four buttons per member (حاضر، متأخّر، غائب، بعذر) and «الكلّ حاضر»;
  - the counts;
  - «إضافة عضو» (only the members the user may record);
  - the members listed apart (suspended, inactive, away);
  - the guests, added by name.
- **Activity types** (`/admin/scouting-activities/types`): the list, for whoever manages
  reference data.
- **The member's attendance**: the «الحضور» tab on the member's page
  (`/admin/members/<id>/attendance`), listing their days and statuses, for the member's
  readers.
- **7b (built 2026-12-11, D105):**
  - **«ملخّص الحضور»** (`/admin/scouting-activities/summary`, linked from the list): each
    unit's counts and two rates over a period, with how many of its members missed its
    last 3 meetings; then a unit's table of members (those with rows recorded under it
    in the period, and its current members the reader may see, recorded or not; a
    member who moved away is kept, marked, with the unit's own rows only), and its
    repeated absences;
  - the member's «الحضور» tab: the period, the two rates and the counts above the rows;
  - **«حضوري»** in «حسابي»: the member's own days and statuses over a period, with the
    two rates, without notes or units (question 16);
  - the home page: a «الأنشطة والحضور» card, and a «غياب متكرّر» card with the number of
    members, for those who have any to see.

## 7. Statistics (7b)

Computed from the stored rows, never stored themselves (built in 7b,
`src/modules/registry/attendance-stats.ts` and `attendance-summary.ts`). Every figure
counts only the rows the reader may see (§5), so a group's leader or secretary counts
their group's rows; removed rows never count:

- a member's **two rates** over a period (question 14: both): one leaves excused absences
  out, the other counts them as absences. «متأخّر» counts as present, and each day of an
  activity counts once **(to confirm)**;
- a **unit's rates**: the same over the rows recorded under that unit;
- **repeated absence** (question 15): members absent without excuse from their unit's
  last 3 held weekly meetings. This is shown to the unit's readers; no message is sent.
  As built: the last 3 weekly meetings of the unit **whose attendance was taken** (a
  meeting with no row saved says nothing about anyone) **(to confirm)**; a member is
  listed if every row of theirs at each of the three is «غائب» (no row at one of them,
  or present, late or excused there: not listed), and only while still in the unit;
- rows recorded under no unit (members with no unit, at troop activities) count in the
  member's own rates, not in any unit's;
- **no scouting year** (question 13): any period may be chosen; the default is the last
  12 months **(to confirm)**.

## 8. History, privacy and audit

- Every change is in the audit log. As in the registry, the log names the activity, the
  member, the day and the fields changed, never their values (D40).
- **No health information in attendance.** An excused absence needs no reason. The note
  is short and optional, and its form says not to write health details: those belong on
  the protected health page (04 §5).
- Corrections are possible at any time, by whoever may record the row (question 11).
- After a transfer, the old unit keeps seeing and correcting its own rows, never the
  member's file (question 12).
- Attendance is never part of a member's verified sections (02 §9).
- Former members' rows stay, read like the rest of their file (04 §3).

## 9. Increments

- **7a, activities and the attendance sheet**:
  - one migration, `20261210220000_activities_attendance`: the 5 tables, 2 enums, the
    rules of §3, the types list, the two new roles, and the role changes of §5;
  - the services, the activities list, an activity's page with its day sheet and guests,
    the types list, and the member's attendance tab;
  - integration tests for every rule of §3 and the scopes of §5;
  - a smoke test, and a rehearsal on a local restore of the production backup, rollback
    included.
- **7b, summaries** (built 2026-12-11, D105): rates, the unit's table, repeated
  absences and حسابي. No migration: the indexes of 7a serve the queries.

Then increment 8 (badges and progression), 9 (online join applications), 10 (reports and
exports), and 6 (the import) last, as the user decided on 2026-12-10.
