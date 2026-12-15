# 12 — The troop's offices (الأمانات) and their records: design

**Status: proposed 2026-12-15, waiting for the troop's answers to
[questions-offices-ar.md](questions-offices-ar.md).** Nothing is built until they answer.
The user asked for it on 2026-12-15, after postponing the import (11) to the very end.

Contents: [1 The request](#1-the-request) · [2 The troop's structure](#2-the-troops-structure) ·
[3 What exists today](#3-what-exists-today) · [4 Offices and access](#4-offices-and-access) ·
[5 Rules common to every register](#5-rules-common-to-every-register) ·
[6 The secretariat](#6-the-secretariat-أمانة-السر) · [7 The treasury](#7-the-treasury-أمانة-الصندوق) ·
[8 Equipment](#8-equipment-أمانة-التجهيزات) · [9 An activity's budget and report](#9-an-activitys-budget-and-report) ·
[10 Permissions](#10-permissions) · [11 Screens](#11-screens) · [12 Privacy, security and audit](#12-privacy-security-and-audit) ·
[13 Model](#13-model) · [14 Increments](#14-increments) · [15 Earlier decisions this changes](#15-earlier-decisions-this-changes)

---

## 1. The request

The user, 2026-12-15 (translated): the troop has a structure of leaders and offices at
three levels, and "what matters is that each one, according to their task, can manage it
in the best way in the system". There is no «أمين السجلّ» and no «أمين الصحّة» in the
troop. The offices' work is described in the association's book «كتاب العريف ونظام
الطلائع» (جمعية الكشاف المسلم في لبنان), pages 30–39, written for paper. The user wants "the
same concept, made modern". For example, the secretary uploads each incoming and outgoing
letter's file and manages it. The tasks are about the same at every level.

## 2. The troop's structure

| Level | Leadership | Offices | Council |
|---|---|---|---|
| Troop (فوج) | عميد الفوج، نائب عميد الفوج، قائد التدريب | أمين سرّ، أمين صندوق، أمين تجهيزات; other offices such as الإعلام and نادي الفوج | مجلس الفوج: the above and council members |
| Unit (وحدة), units of every stage | قائد الوحدة | أمين سرّ، أمين صندوق، أمين تجهيزات | مجلس الوحدة: the above and council members |
| Small group (مجموعة) | its leader | أمين سرّ، أمين صندوق، أمين تجهيزات | — |

The user said the «الجراميز والزهرات» units have no small groups, then named «سداسية» as
their group's term. Question 2 asks which reading is right.

**Names by stage** (the user: "name the unit according to its stage"). The system already
holds these terms per stage (`StageDefinition`, seeded in increment 1, editable in
«المهامّ والمراحل»):

| Stage | Unit | Group |
|---|---|---|
| الجراميز والزهرات | قطيع، for girls باقة | سداسية |
| الكشافة والمرشدات | فرقة | طليعة |
| الكشاف المتقدّم | فرقة (copied from the scouts', D110; question 3) | طليعة (same) |
| الجوّالة والدليلات | عشيرة | رهط |

Every screen of this part names a unit or group by its stage's term: «أمين سرّ الفرقة»,
«صندوق الطليعة», «سجلّ وارد القطيع». Today only the unit's page does (`unitTerm`).

## 3. What exists today

**Positions** (seeded in increment 1, 02 §1):
- troop: عميد الفوج، نائب عميد الفوج، قائد تدريب الفوج، أمين سرّ الفوج، أمين صندوق الفوج;
- unit: قائد الوحدة (أكيلا / قائد / شيخ عشيرة)، عريف أوّل، معاون، مساعد، أمين تجهيزات الوحدة;
- group: its leader (سادوس / عريف / رائد رهط).

The troop can add its own, troop-wide or for one unit. **Missing:** the troop's أمين
تجهيزات, the unit's أمين سرّ and أمين صندوق, the three offices of a group, the council
members, and the troop's other offices.

**Access** comes only from roles given by hand (04 §6). "Being «قائد فرقة» grants nothing in
the software" (04 §1). Roles that match no office in the troop: «أمين السجلّ», «المسؤول
الصحي», «مسؤول الوحدة» and «مُطّلع». On production only the system administrator and the
troop leader hold roles (2026-12-15).

**Health data** is written only with `members.health.write`, held only by «المسؤول الصحي»
(D37). Nobody holds that role, so nobody can write health data on the live system today.

**The book's registers against the system:**

| Office | Register (the book) | In the system |
|---|---|---|
| السرّ | سجلّ الحضور | attendance per activity and day (7a), summaries (7b) |
| السرّ | سجلّ الطليعة (name, class, birth, joining, address, phones, task) | the member files; printed with «قائمة الأعضاء» and those columns (10b) |
| السرّ | السجلّ الصحي | the health page (D37) and an activity's health sheet (10c) |
| السرّ | سجلّ النشاطات | the activities (7a) |
| السرّ | سجلّ الصادر، سجلّ الوارد | **new** (§6) |
| السرّ | محضر الجلسة, following the decisions up | **new** (§6) |
| الصندوق | الاشتراكات الأسبوعية، سجلّ الصندوق، تقرير حركة الصندوق، البيان السنوي، الموازنة، التدقيق الفصلي | **new** (§7, §9); 9b records only the day the joining fee was paid, no amount |
| التجهيزات | سجلّ الممتلكات، سجلّ الإعارة، التقرير الشهري | **new** (§8) |
| all three | التقرير الكشفي (a part per office) | **new** (§9) |

## 4. Offices and access

**Offices are positions.** The missing ones are seeded as system positions at their level
(§3), named by stage (§2). An office in the troop that isn't seeded is added as today, in
«المهامّ». Appointing someone stays what it is: an appointment in the member's file
(`OfficialAssignment`), with its dates, its authority and its reference, kept forever.

**Access follows the office** (question 5 (أ), proposed). It replaces the rule that a
position grants nothing (04 §1), as the user asked:
- Each office position names the **role** its holders get. One role per office and level,
  for example «أمين صندوق الوحدة» with its permissions (§10).
- Appointing a member **who has an account** gives the office's role at the
  appointment's scope: the troop for a troop office, the unit for a unit office, the group
  for a group office. The scope comes from the stored appointment, never from the screen.
- The grant starts at once if the person appointing may grant that role under the
  no-escalation rule (04 §5). Otherwise it waits in «صلاحيات بانتظار التأكيد» for someone
  who may. A role carrying health reading or writing needs a holder of
  `roles.grant.health`, as today.
- **Ending the appointment ends the access**, in the same transaction, done by the
  database: an ended appointment, a transfer, an ended group membership or an ended
  membership. No path can forget it.
- An account created or linked later is offered the access of the member's current
  offices, under the same confirmation.
- A grant that came from an appointment changes only through the appointment. Roles
  given by hand remain, for what no office covers (the system administrator).

**Roles that match no office** (question 7): «أمين السجلّ», «المسؤول الصحي», «مسؤول الوحدة»
and «مُطّلع» are **retired**: kept with their history, not granted again, hidden from the
roles page. Nobody holds them on production. The troop secretary already holds every
permission of «أمين السجلّ».

**Writing health data** (question 8): the book gives the health register to the
secretary. Proposed: `members.health.write` for the troop secretary (the troop) and the
unit secretary (their unit), with every rule of D37 (own page, each opening logged, four
eyes on review).

**Group offices are held by scouts** (question 6), children of 10 to 17 in the book's
patrol system. Proposed: a group's offices see their group's registers (§6–§9) and its
members' names, and **no personal or health data**. The group's health register stays with
the unit's secretary. This narrows D104 for the group secretary. A child signs in as any
member does (their member code, 04 §7).

**Leadership** (questions 9 and 10), proposed:
- نائب عميد الفوج reads what the troop leader reads, without accounts and roles;
- قائد التدريب keeps «الدورات والدراسات» and the members' courses;
- the unit leader's assistants (معاون، مساعد، عريف أوّل) read their unit's members, general
  and personal data, and its attendance;
- a council member reads their council's minutes, decisions and the tasks given, and
  nothing else.

## 5. Rules common to every register

- **Each register belongs to a level**: the troop, one unit, or one group. A row carries
  its level and unit or group, checked by the database (composite keys, as for
  activities). A unit's offices never see another unit's registers.
- **Oversight** (proposed in questions 11 and 17): the troop leader reads every level;
  the troop's secretary reads every level's letters and minutes; the troop's treasurer
  every level's funds; the troop's equipment officer every store.
- **Nothing is deleted** (database). A wrong entry is **cancelled** with a reason. It stays
  visible, struck through, out of every total, and its number is never given again.
- **Numbers come from the database**: a serial per register and level that never restarts
  (the book's «متسلسل لا يعود إلى الصفر»), and for letters and minutes a number per year,
  «7/2026». Two people saving at the same time can't get the same number.
- **Files** (letters, invoices, signed minutes) go to the **private bucket**, as member
  documents do (D71–D72):
  - the server authorizes and records the upload, then signs a 5-minute PUT for the
    exact type and size;
  - PDF, JPEG, PNG or WebP, up to 10 MB;
  - opened through a 60-second link after the permission check, each opening logged;
  - never a public address.
- **Printing**: every register prints on A4 as the book's tables. The reports (a fund's
  month, an activity's report) print as letters, with the association's and the troop's
  header. No downloads in this part; they can be added if the troop asks.
- **Dates** in the Gregorian calendar. The minutes also show the Hijri date, computed
  (Umm al-Qura) and correctable by a day (question 12).
- **Audit**: every change, by whom and when; never a value of personal data.

## 6. The secretariat (أمانة السرّ)

**Outgoing and incoming letters** (سجلّ الصادر والوارد), question 11:
- **Outgoing**: serial, «رقم/سنة ص», subject, to whom, the date sent, notes, the signed
  letter's file.
- **Incoming**: serial, «رقم/سنة و», subject, from whom, the date received, the sender's
  number («…/… ص»), the decision (موافقة، رفض، للعلم), the file, notes, our reply (an
  outgoing letter).
- **Inside the troop** (proposed), a letter from one level to another, such as a unit's
  letter to the troop, reaches the receiver's incoming register by itself. Their secretary
  gives it an incoming number and records the decision. Each side keeps its own entry.
- A letter outside the troop (the commissionate, a school, a municipality) is recorded by
  hand, with its file.

**Meetings and minutes** (محضر الجلسة), question 12:
- **Bodies** (proposed): مجلس الفوج and each unit's council; the groups' meetings too if the
  troop wants them. A body's members are the holders of its offices and its council members, read
  from the current appointments.
- **Before**: the secretary sets the date and place. The system lists those invited and
  prepares the invitation's text to paste into WhatsApp. It sends nothing itself (D28).
- **The minutes**, as the book's page 38:
  - the heading: number «رقم/سنة», place, Gregorian and Hijri dates, opening time, chair;
  - attendance: present, excused, absent without excuse, from the body's members;
  - the previous minutes approved;
  - the incoming letters read, chosen from the incoming register;
  - the topics, the decisions and the **tasks given**, each with its person and due date;
  - the **planned activities**, each turned into a draft activity (7a) in one click;
  - the closing time.
- **Signing**: the secretary closes the minutes, then the body's leader approves them in
  the system. Both act as signatures, and the minutes are then frozen. A later correction
  goes into the next minutes. The signed scan may be attached.
- **Following up** (the book's task 7): a page of the open decisions and tasks per body,
  marked done by the secretary with a date and a note; late ones are flagged.

## 7. The treasury (أمانة الصندوق)

- **A fund per level** (question 13): the troop, each unit, each group where there are groups.
  Currency: question 14. Proposed: each entry in US dollars or Lebanese pounds, a balance
  per currency, no conversion.
- **The cash book** (سجلّ الصندوق), per entry:
  - serial, date, in or out, amount, currency;
  - description (البيان) and kind (dues, activity fee, donation, purchase, transport,
    food, other);
  - the activity it belongs to, if any;
  - for an expense, the invoice's file.

  The balance is computed, never stored: the book's «الرصيد السابق + (الداخل − الخارج)».
- **The leader's signature** (question 15, proposed (أ)): the treasurer records an
  expense, and the level's leader countersigns it in the system. Unsigned expenses show on
  the month's report.
- **Weekly dues** (question 16):
  - the book's grid, members by weeks;
  - the treasurer marks who paid;
  - the amount per week is set per unit;
  - a member may be exempted, with a note only the treasurer and the leader see;
  - each collection day's total goes into the cash book as one entry, by itself.
- **The month's report** (تقرير حركة الصندوق), computed: the previous balance, total in,
  total out, the new balance, in figures and in words. The treasurer submits it and the
  leader approves it.
- **The year's statement** (البيان السنوي) over the scouting year (1 September to 31
  August, D111).
- **The troop treasurer's audit**, every three months (the book's task 9): they review a
  unit's or group's fund and record «دُقِّق حتى …» with a note. What they audited is
  locked; a later correction is a new entry.

## 8. Equipment (أمانة التجهيزات)

- **A store per level** (question 18):
  - the inventory (سجلّ الممتلكات): serial, item, kind, quantity, value per unit and
    currency, condition (ممتاز، جيد جدًّا، جيد، سيّئ), source (bought, donated by whom,
    from the troop), date acquired, notes;
  - items in different conditions are separate lines;
  - an item never disappears: it **leaves** the store with a date and a reason (تلف،
    فقدان، إهداء، نقل);
  - moving items to another level's store is one movement, recorded in both.
- **Lending** (سجلّ الإعارة):
  - the item, quantity, borrower, the dates lent, due and returned, the condition when
    lent and when returned, notes (late, damaged);
  - the borrower is a member, another level of the troop, or someone outside it, by name;
  - overdue loans are listed.
- **The month's report**: a stocktake. The equipment officer confirms each item's
  quantity and condition, and the report shows what changed and what is out on loan.

## 9. An activity's budget and report

**The budget** (الموازنة, the book's page 34), on an activity's page (7a), before it:
1. the equipment officer lists what the activity needs, marking what the store has;
2. the treasurer prices the rest and adds transport and other costs;
3. the expected number of participants gives the cost per scout;
4. the proposed fee is that cost plus a margin the treasurer sets.

**The activity report** (التقرير الكشفي, page 39, question 19), after the activity, in three parts, each
written and signed by its office at the activity's level:
- **the secretariat**:
  - filled in: the place and time, and the participants from the attendance;
  - written: the leadership (for courses), the programme, a summary, the evaluation of
    the parts and of the leadership;
- **the treasury**: the fee, the paying participants, the income, the expenses with their
  invoices (the cash book's entries for the activity), the final balance, against the
  budget;
- **equipment**: what was used and the condition it came back in.

Then the activity's leader approves the report. It takes an outgoing number, goes into the
outgoing register, and is sent to the level above (a unit's to the troop) as in §6. It
prints on the association's paper.

## 10. Permissions

New permissions, each granted at a scope like the others (04 §3):

| Permission | Allows |
|---|---|
| `letters.read`, `letters.manage` | the level's letters: reading; recording, numbering, files, cancelling |
| `meetings.read`, `meetings.manage`, `meetings.approve` | minutes: reading; writing and following up; the leader's approval |
| `funds.read`, `funds.manage`, `funds.approve`, `funds.audit` | the fund: reading; entries, dues, budgets; countersigning and approving reports; the troop treasurer's audit |
| `equipment.read`, `equipment.manage` | the store and its loans |
| `activity-reports.approve` | approving an activity's report |

Roles, one per office (names by stage on screen):

| Role | Scope | Main permissions |
|---|---|---|
| عميد الفوج | troop | as today, plus every `*.read`, `meetings.approve`, `funds.approve`, `activity-reports.approve` |
| نائب عميد الفوج، قائد التدريب | troop | question 9 |
| أمين سرّ الفوج | troop | as today, plus letters and minutes of the troop, reading every level's, health writing (question 8) |
| أمين صندوق الفوج | troop | `funds.manage` for the troop, `funds.read` and `funds.audit` for every level |
| أمين تجهيزات الفوج | troop | `equipment.manage` for the troop, `equipment.read` for every level |
| قائد الوحدة | unit | as today, plus every `*.read` and the approvals for the unit |
| أمين سرّ / صندوق / تجهيزات الوحدة | unit | the office's `*.manage` for the unit; the secretary as today (D104), plus health writing (question 8) |
| قائد المجموعة | group | as today, plus every `*.read` and the approvals for the group |
| أمين سرّ / صندوق / تجهيزات المجموعة | group | the office's `*.manage` for the group, the members' names; the secretary's personal and health reading removed (question 6) |
| عضو مجلس الفوج / الوحدة | troop / unit | `meetings.read` for their council |
| أمين الإعلام | troop | the website's content (`site.content`), question 4 |

Health permissions keep their protection (04 §5): no grant from an appointment carries
health reading or writing without a holder of `roles.grant.health`.

## 11. Screens

- **«مكتبي»** (my office), on the home page: for each office the user holds, its level and
  its registers, the tasks due, the expenses waiting for the leader's signature, the
  overdue loans, the letters waiting for a decision.
- **Under each level** (the troop's page, each unit's, each group's), tabs per office:
  - «السرّ»: الصادر، الوارد، المحاضر، المتابعة;
  - «الصندوق»: السجلّ، الاشتراكات، تقرير الشهر، البيان السنوي;
  - «التجهيزات»: المخزن، الإعارة، الجرد.
- **On an activity's page**: «الموازنة» before, «التقرير» after.
- **«صلاحيات بانتظار التأكيد»** on the accounts page, for those who may confirm (§4).
- Built for phones first: the offices are kept by scouts and leaders between meetings.

## 12. Privacy, security and audit

- **Scope**: every query is limited by the reader's grants in the database
  (`memberScopeWhere`'s pattern), never filtered after loading.
- **Members' names** appear in the dues grid, the loans, the minutes and the reports. A
  member's dues and exemption are visible only to the fund's treasurer, its leader, and
  the troop's treasurer and leader.
- **Health** never appears in these registers. The health sheet stays the only health
  report (10c).
- **Files** as member documents (§5). A letter or an invoice may hold personal data, so
  each opening is logged.
- **Money**: nothing deleted, cancellations with a reason, the leader's countersignature
  and the troop treasurer's audit locking what they audited. A treasurer can't sign their
  own expense as leader: the database refuses the same person.
- **Children**: a group office holder never sees another member's personal or health data
  (question 6).

## 13. Model

About 25 new tables, each with RLS like every other table, nothing deleted (triggers),
amounts as `numeric(14,2)` with a currency:

| Part | Tables |
|---|---|
| Access (12a) | `Position.roleId`; `RoleAssignment.officialAssignmentId` (unique); `OfficeGrantRequest` (waiting grants); a trigger revoking the grant when the appointment ends |
| Letters (12b) | `Letter` (level, direction, serial, year and number, subject, counterpart, internal twin, reply, decision, cancellation), `RegisterFile`, `RegisterUpload` |
| Minutes (12b) | `Council`, `Meeting`, `MeetingAttendance`, `MeetingLetter`, `MeetingItem` (topic, decision, task, planned activity; follow-up) |
| Treasury (12c) | `Fund`, `FundEntry`, `DuesPlan`, `DuesPayment`, `DuesExemption`, `FundMonthReport`, `FundAudit` |
| Equipment (12d) | `InventoryItem`, `InventoryMovement`, `Loan`, `Stocktake`, `StocktakeLine` |
| Activity (12e) | `ActivityBudget`, `BudgetLine`, `ActivityReport`, `ActivityReportPart` |

The level of a row reuses `PositionLevel` (TROOP, UNIT, GROUP) with the unit and group
under composite keys, as `ScoutingActivity` does.

## 14. Increments

Each is built, tested, rehearsed on a copy of production when it has a migration, and
approved before the next (question 20 for the order):
1. **12a: structure and access.** The missing office positions, names by stage, a role per
   office, access following the appointment, the four roles retired, health writing.
2. **12b: the secretariat.** Letters with their files, internal letters, meetings and
   minutes, following up.
3. **12c: the treasury.** Funds, the cash book with invoices, weekly dues, the month's
   report, the year's statement, countersigning, the audit.
4. **12d: equipment.** Stores, movements, loans, the stocktake and the month's report.
5. **12e: the activity.** The budget with its equipment list, and the report in three
   parts, numbered as an outgoing letter.

The import (11) stays last.

## 15. Earlier decisions this changes

If the troop agrees, these change:
- **04 §1**, "system roles ≠ scouting positions": access follows the office (§4).
- **D37**, health written by the health officer alone: the secretaries write it
  (question 8).
- **D100**, "no «أمين سرّ» position": the secretaries become positions, and their role
  comes with the appointment.
- **D104**, a group secretary reads personal and health data: narrowed (question 6).
- **04 §6**, the shipped roles: four retired (question 7), new ones per office (§10).
