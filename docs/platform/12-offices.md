# 12 — The troop's offices (الأمانات) and their records: design

**Status: answered 2026-12-15 (D115, [06-decisions.md](06-decisions.md)), being built, in four
increments (§14). 12a, structure and access, is live (2026-12-16, D116, §16); 12a2, the units'
secretaries' health edits, is live too (2026-12-16, D117, §17). 12b1, the letters, is live
(2026-12-16, D118, §18), and 12b2, the minutes (2026-12-16, D119, §19). 12b3, the
councils' details, is live too (2026-12-17, D120, §20). 12c1, the funds, is live
too (2026-12-17, D121, §21). 12c2, the dues, is live too (2026-12-17, D122 and D123, §22). 12d, the stores, is live too (2026-12-18, D124, §23).** The questions are in [questions-offices-ar.md](questions-offices-ar.md). The
user asked for this part on 2026-12-15, after postponing the import (11) to the very end.

Contents: [1 The request](#1-the-request) · [2 The troop's structure](#2-the-troops-structure) ·
[3 What exists today](#3-what-exists-today) · [4 Offices and access](#4-offices-and-access) ·
[5 Rules common to every register](#5-rules-common-to-every-register) ·
[6 The secretariat](#6-the-secretariat-أمانة-السر) · [7 The treasury](#7-the-treasury-أمانة-الصندوق) ·
[8 Equipment](#8-equipment-أمانة-التجهيزات) · [9 An activity's budget and report](#9-an-activitys-budget-and-report) ·
[10 Permissions](#10-permissions) · [11 Screens](#11-screens) · [12 Privacy, security and audit](#12-privacy-security-and-audit) ·
[13 Model](#13-model) · [14 Increments](#14-increments) · [15 Earlier decisions this changes](#15-earlier-decisions-this-changes) ·
[16 As built: 12a](#16-as-built-12a-structure-and-access) ·
[17 As built: 12a2](#17-as-built-12a2-the-units-secretaries-health-edits) ·
[18 As built: 12b1](#18-as-built-12b1-the-letters) ·
[19 As built: 12b2](#19-as-built-12b2-the-minutes) ·
[20 As built: 12b3](#20-as-built-12b3-the-councils-details) ·
[21 As built: 12c1](#21-as-built-12c1-the-funds) ·
[22 As built: 12c2](#22-as-built-12c2-the-dues) ·
[23 As built: 12d](#23-as-built-12d-the-stores)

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
| Unit (وحدة), units of every stage | قائد الوحدة | أمين سرّ، أمين صندوق، أمين تجهيزات | مجلس الوحدة: the above and council members; for the cubs' units «مجلس الصخرة»: the leaders from بالو up (D120) |
| Small group (مجموعة) | its leader | أمين سرّ، أمين صندوق، أمين تجهيزات | the whole group is its council (D120) |

The groups of «الجراميز والزهرات» (سداسيات) have their سادوس only, and no offices (D115,
question 2).

**Names by stage** (the user: "name the unit according to its stage"). The system already
holds these terms per stage (`StageDefinition`, seeded in increment 1, editable in
«المهامّ والمراحل»):

| Stage | Unit | Group |
|---|---|---|
| الجراميز والزهرات | قطيع، for girls باقة | سداسية |
| الكشافة والمرشدات | فرقة | طليعة |
| الكشاف المتقدّم | فرقة (as the scouts', D110; confirmed by D115) | طليعة (same) |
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

**Access follows the office** (question 5 (أ)). It replaces the rule that a position grants
nothing (04 §1), as the user asked:
- Each office position names the **role** its holders get. One role per office and level,
  for example «أمين صندوق الوحدة» with its permissions (§10).
- Appointing a member **who has an account** gives the office's role at the
  appointment's scope: the troop for a troop office, the unit for a unit office, the group
  for a group office. The scope comes from the stored appointment, never from the screen.
- The grant starts at once if the person appointing holds everything the role gives, at the
  appointment's own level (the no-escalation rule of 04 §5, applied to that level).
  Otherwise it waits in «صلاحيات بانتظار التأكيد» for someone who may grant the role. A role
  carrying health reading or writing needs a holder of `roles.grant.health`, as today.
- **Ending the appointment ends the access**, in the same transaction, done by the
  database: an ended appointment, a transfer, an ended group membership or an ended
  membership. No path can forget it.
- An account created or linked later is offered the access of the member's current
  offices, under the same confirmation.
- A grant that came from an appointment changes only through the appointment. Roles
  given by hand remain, for what no office covers (the system administrator).

**Roles that match no office** (question 7 (ب)): «أمين السجلّ» and «المسؤول الصحي» are
**retired**: kept with their history and not granted again. «مسؤول الوحدة» and «مُطّلع» stay,
given by hand. Nobody holds any of the four on production. The troop secretary already
holds every permission of «أمين السجلّ».

**Writing health data** (question 8, with the user's note), under every rule of D37 (own
page, each opening logged, four eyes on review):
- the **troop secretary** writes it, for the whole troop (`members.health.write`);
- the troop secretary has a **setting** that lets the units' secretaries edit their own
  members' health data. It is off until they turn it on;
- a unit secretary's edit **waits for the troop secretary's approval**. Until then the
  member's data is unchanged, and whoever opens the health page or an activity's health
  sheet sees that an edit is waiting, so that nobody relies on an answer about to change.

**Group offices** (question 6 (ب), as today): the group's secretary reads the personal and
health data of their group (D104 stands). Their role carries health reading, so it starts
only when a holder of `roles.grant.health` confirms it. The group's treasurer and equipment
officer read neither.

**What each office may do, chosen by the leader of its level** (question 9, with the user's
note: "make this editable, with many options, so the leader of the troop, the unit or the
group decides"). Each office starts with the defaults below. The level's leader then turns
options on or off for that level only, on «صلاحيات المهامّ»:
- نائب عميد الفوج reads what the troop leader reads, without accounts and roles;
- قائد التدريب keeps «الدورات والدراسات» and the members' courses;
- the unit leader's assistants (معاون، مساعد، عريف أوّل) read their unit's members, general
  and personal data, and its attendance;
- a council member reads their council's minutes, decisions and the tasks given, and
  nothing else (question 10).

The options are a fixed list per level (§10). Health data, accounts, roles and
appointments are never among them. A leader can't open data they don't read themselves.
The leaders' and the secretaries' own offices aren't options.

## 5. Rules common to every register

- **Each register belongs to a level**: the troop, one unit, or one group. A row carries
  its level and unit or group, checked by the database (composite keys, as for
  activities). A unit's offices never see another unit's registers.
- **Oversight** (questions 11 and 17): the troop leader reads every level;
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
- **Inside the troop**, a letter from one level to another, such as a unit's
  letter to the troop, reaches the receiver's incoming register by itself. Their secretary
  gives it an incoming number and records the decision. Each side keeps its own entry.
- A letter outside the troop (the commissionate, a school, a municipality) is recorded by
  hand, with its file.

**Meetings and minutes** (محضر الجلسة), question 12:
- **Bodies** (question 12): مجلس الفوج, each unit's council, and the groups' meetings. A
  body's members are the holders of its offices and its council members, read from the
  current appointments.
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
- **Signing**: the secretary closes the minutes, and they are then final: nothing in them
  changes, and a later correction goes into the next minutes. The signed scan may be
  attached. (As designed, and built in 12b2, the body's leader then approved them; the user
  dropped that approval on 2026-12-17, D120.)
- **Following up** (the book's task 7): a page of the open decisions and tasks per body,
  marked done by the secretary with a date and a note; late ones are flagged.

## 7. The treasury (أمانة الصندوق)

- **A fund per level** (question 13): the troop, each unit, each group where there are groups.
  Each entry is in US dollars or Lebanese pounds, with a balance per currency and no
  conversion (question 14).
- **The cash book** (سجلّ الصندوق), per entry:
  - serial, date, in or out, amount, currency;
  - description (البيان) and kind (dues, activity fee, donation, purchase, transport,
    food, other);
  - the activity it belongs to, if any;
  - for an expense, the invoice's file.

  The balance is computed, never stored: the book's «الرصيد السابق + (الداخل − الخارج)».
- **No signature in the system** for an expense (question 15 (ج)): the treasurer records it,
  with its invoice.
- **Dues** (question 16, with the user's note: "this must be very customizable"). Today: $15 a
  month for the troop, collected by the units' treasurers and handed to the troop's
  treasurer. A dues plan therefore sets, from a given date:
  - how often (weekly, monthly, yearly), the amount and its currency;
  - whose fund it is for (the troop's, a unit's, a group's) and who collects it;
  - the units or groups it concerns.

  A change is a new rate from its date; what was paid before stays as it was (D122). Then:
  - a grid, members by periods, where the collector marks who paid;
  - a member may be exempted, with a note only the treasurers concerned and the leader see;
  - what was collected goes into the collector's cash book by itself;
  - handing it over is one movement, out of the unit's fund and into the troop's, once
    the troop's treasurer receives it (§22).
- **The month's report** (تقرير حركة الصندوق), computed: the previous balance, total in,
  total out, the new balance, in figures and in words. The council members don't see it
  (question 17).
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

**Not built** (question 19, the user's note: "no need for this; these are considered ordinary
letters and are put in the outgoing register"). The secretary uploads a budget or a التقرير
الكشفي as an outgoing letter (§6), and the cash book's entries still name their activity
(§7). What follows is the proposal, kept for later.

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
| `offices.manage` (12a) | choosing what the offices of a level may do (§4) |
| `courses.write` (12a) | the lists of courses and studies, and the members' participations: the part of `records.write` that is the training leader's |
| `members.health.propose` 🔒 (12a2) | proposing changes to a member's health data, while the troop secretary's setting allows it (§17) |
| `letters.read`, `letters.oversee`, `letters.manage` (12b1) | letters: reading one's own level's; reading that one's and every level's below; recording, files, decisions and cancelling in one's own level's (§18) |
| `meetings.read`, `meetings.oversee`, `meetings.manage` (12b2) | minutes: reading one's own level's; reading that one's and every level's below; planning, writing or uploading, closing (which makes them final) and following up in one's own level (§19, §20). 12b2's `meetings.approve`, the leader's approval, was taken away in 12b3 (D120) |
| `funds.read`, `funds.manage`, `funds.audit` (12c) | the fund: reading; entries and dues; the troop treasurer's audit |
| `equipment.read`, `equipment.oversee`, `equipment.manage` (12d) | the stores: reading one's own level's; reading that one's and every level's below; keeping one's own level's, its lines, what leaves them, its loans and its stocktakes (§23, D124) |

The options a leader may turn on or off (§4):

| Level | Options |
|---|---|
| Troop | members' general, personal and restricted data; former members; reports and their downloads; join applications (reading); courses and studies; activities; attendance; letters (since 12b1: reading the troop's, every level's, keeping the troop's); minutes (since 12b2: the same three); the website's content |
| Unit | members' general and personal data; reports; activities; attendance; placing members in the unit's groups; its letters (since 12b1: reading, keeping) and its minutes (since 12b2: reading, writing) |
| Group | members' general and personal data; activities; attendance; its letters (since 12b1: reading, keeping) and its minutes (since 12b2: reading, writing) |

Roles, one per office (names by stage on screen):

| Role | Scope | Main permissions |
|---|---|---|
| عميد الفوج | troop | as today, plus every `*.read`, `offices.manage` |
| نائب عميد الفوج، قائد التدريب | troop | the defaults of §4, then the troop leader's options |
| أمين سرّ الفوج | troop | as today, plus letters and minutes of the troop, reading every level's, health writing and its setting (§4) |
| أمين صندوق الفوج | troop | `funds.manage` for the troop, `funds.read` and `funds.audit` for every level |
| أمين تجهيزات الفوج | troop | `equipment.manage` for the troop, reading every level's store (`equipment.oversee`) |
| قائد الوحدة | unit | as today, plus every `*.read` and `offices.manage` for the unit; reading its groups' letters and minutes (D120) |
| معاون، مساعد، عريف أوّل | unit | the defaults of §4, then the unit leader's options |
| أمين سرّ / صندوق / تجهيزات الوحدة | unit | the office's `*.manage` for the unit; the secretary as today (D104), plus health edits to approve when the setting is on (§4) |
| قائد المجموعة | group | as today, plus every `*.read` and `offices.manage` for the group |
| أمين سرّ / صندوق / تجهيزات المجموعة | group | the office's `*.manage` for the group; the secretary as today (D104) |
| عضو مجلس الفوج / الوحدة | troop / unit | `meetings.read` for their council |
| أمين الإعلام | troop | the website's content (`site.content`) |
| any other office the troop adds | its level | nothing by default, then its leader's options |

Health permissions keep their protection (04 §5): no grant from an appointment carries
health reading or writing without a holder of `roles.grant.health`.

## 11. Screens

- **«مكتبي»** (my office), on the home page: for each office the user holds, its level and
  its registers, the tasks due, the overdue loans, the letters waiting for a decision.
- **Under each level** (the troop's page, each unit's, each group's), tabs per office:
  - «السرّ»: الصادر، الوارد، المحاضر، المتابعة;
  - «الصندوق»: السجلّ، الاشتراكات، تقرير الشهر، البيان السنوي;
  - «التجهيزات»: المخزن، الإعارة، الجرد.
- **«صلاحيات المهامّ»**: each level's offices and their options, for the level's leader (§4).
- **«صلاحيات بانتظار التأكيد»** on the accounts page, for those who may confirm (§4).
- Built for phones first: the offices are kept by scouts and leaders between meetings.

## 12. Privacy, security and audit

- **Scope**: every query is limited by the reader's grants in the database
  (`memberScopeWhere`'s pattern), never filtered after loading.
- **Members' names** appear in the dues grid, the loans, the minutes and the reports. A
  member's dues and exemption are visible only to the readers of the funds concerned (the
  plan's and the collector's); an exemption's note only to the plan's fund's readers and the
  collector's treasurer (D122). A member's siblings are read with their personal data, and
  a sibling the reader doesn't read is only counted (D123). A borrower is shown to the store's
  readers by name and membership code, never with a link to the member's file (D124).
- **Health** never appears in these registers. The health sheet stays the only health
  report (10c).
- **Files** as member documents (§5). A letter or an invoice may hold personal data, so
  each opening is logged.
- **Money**: nothing deleted, cancellations with a reason, and the troop treasurer's audit
  locking what they audited.
- **Children**: most of a group's offices are held by scouts. The group secretary's reading
  of personal and health data (question 6 (ب)) starts only once a holder of
  `roles.grant.health` confirms it, and each health page opened is logged.

## 13. Model

About 20 new tables, each with RLS like every other table, nothing deleted (triggers),
amounts as `numeric(14,2)` with a currency:

| Part | Tables |
|---|---|
| Access (12a) | `Position.roleId` and `Position.office`; `RoleAssignment.officialAssignmentId` (one live grant per appointment); `OfficeOption` (the leaders' options); `Role.retiredAt`; `StageDefinition.groupOffices`; triggers: a grant must match its appointment, and ends with it. The waiting grants are computed: the current appointments of members with an account that have no live grant |
| Health edits (12a2) | `HealthChangeRequest` (the questions, the proposed answers while it waits, who and when), and the setting (`HealthSettings`, one row) |
| Letters (12b1) | `Letter` (level, direction, serial, year and number, subject, the other side, the level it is sent to, the letter it was sent as, reply, decision, cancellation), `RegisterFile`, `RegisterUpload` |
| Minutes (12b2) | `Meeting` (level, state, date, year and number, the two signatures), `MeetingAttendance`, `MeetingLetter`, `MeetingItem` (topic, decision, task, planned activity; follow-up); `RegisterFile` and `RegisterUpload` belong to a letter or to a meeting. No `Council`: the body is the level itself |
| Treasury (12c) | `FundEntry`, `FundAudit` (12c1; no `Fund`: a fund is its level); `DuesPlan`, `DuesRate` (with the siblings' and councils' options), `DuesPlanPlace`, `DuesExemption`, `DuesPayment` (with the standing it was paid at), `FundTransfer`, and the members' `SiblingGroup` and `SiblingLink` (12c2) |
| Equipment (12d) | `EquipmentItem` (a line: its store's serial, what it came with, the line it was made from), `EquipmentMovement` (out, moved or a change of condition; the line it made; the stocktake's line that found it), `EquipmentLoan`, `EquipmentLoanItem` (with its return), `EquipmentStocktake`, `EquipmentStocktakeLine`; no `Store`: a store is its level |

The level of a row reuses `PositionLevel` (TROOP, UNIT, GROUP) with the unit and group
under composite keys, as `ScoutingActivity` does.

## 14. Increments

Each is built, tested, rehearsed on a copy of production when it has a migration, and
approved before the next, in this order (question 20):
1. **12a: structure and access.** The missing office positions, names by stage, a role per
   office, access following the appointment, the leaders' options, two roles retired, the
   troop secretary writing health data.
   **12a2: the units' secretaries' health edits**: the troop secretary's setting, and the
   approval of each edit.
2. **12b: the secretariat**, in two parts: **12b1**, letters with their files, letters inside
   the troop (live 2026-12-16, §18); **12b2**, meetings and minutes, following up
   (live 2026-12-16, §19); then **12b3**, the councils' names and members and
   what a unit reads in its groups (live 2026-12-17, §20).
3. **12c: the treasury**, in two parts: **12c1**, the funds, the cash book with invoices,
   the month's report, the year's statement, the audit (live 2026-12-17, §21); **12c2**, the
   dues plans and handing money between funds (live 2026-12-17, §22).
4. **12d: equipment.** Stores, movements, loans, the stocktake and the month's report (live
   2026-12-18, §23).

12e, an activity's budget and report, isn't built (§9).

The import (11) stays last.

## 15. Earlier decisions this changes

With D115, these change:
- **04 §1**, "system roles ≠ scouting positions": access follows the office (§4).
- **D37**, health written by the health officer alone: the troop secretary writes it, and
  the units' secretaries when allowed, each edit approved (§4).
- **D100**, "no «أمين سرّ» position": the secretaries become positions, and their role
  comes with the appointment.
- **04 §6**, the shipped roles: two retired (question 7), new ones per office (§10).

## 16. As built: 12a, structure and access

Migration `20261215180000_offices_access`; code in `src/modules/access/office-options.ts`,
`src/modules/access/grants.ts` and `src/modules/registry/offices.ts`; the screens
«صلاحيات المهامّ» (`/admin/offices`) and «صلاحيات بانتظار التأكيد» (on «الحسابات», on each
account, and counted on the home page). The rules chosen while building are in D116.

**Positions.** Nine added: the group's three offices, the unit's secretary, treasurer and
council member, the troop's equipment officer, أمين الإعلام and the troop's council member.
Every position names a role. One the troop or a unit adds gets «صاحب مهمّة», which opens
nothing but the portal until its level's leader turns something on. A title that says
«الوحدة» or «المجموعة» is shown with the stage's own word («أمين سرّ الفرقة»، «أمين صندوق
الطليعة»، «أمين سرّ الباقة» for a girls' unit), unless the stage has its own title («أكيلا»).

**Access, step by step:**

| What happens | The office's access |
|---|---|
| A member with an active account is appointed, by someone who holds all the role gives there | starts at once |
| The same, by someone who doesn't | waits, in «صلاحيات بانتظار التأكيد» |
| The member has no account, or a deactivated one | starts (or waits) when the account is created, linked or reactivated, by the rights of whoever does that |
| The appointment starts on a later day | applies from that day, in Beirut |
| The appointment ends in any way; the account is unlinked or linked to someone else | ends in the same transaction, by the database, logged |
| An administrator withdraws the grant while the appointment lasts | ends, and waits again for a confirmation |

Waiting is computed, never stored, so it can't disagree with the appointments. Confirming
needs `users.manage` and all the role gives; health needs `roles.grant.health`. In practice:
- the unit leader's appointments of assistants, equipment officers and council members start
  at once; its treasurers' did too until 12c1, and wait since (§21);
- the secretaries of every level (health), the training leader and the unit leaders wait
  for the system administrator.

**The options.** Only the differences from the role are stored (`OfficeOption`), per
position and place. An option brings what it needs (downloads → reports → general data).
Turning off is always possible. Turning on needs holding it there, except for three kinds
of work a leader hands out without doing it (activities, attendance, courses and
studies). Two guards follow from that:
- **one's own office**: nobody turns on there what they don't hold, and appointing oneself
  to an office with more than one holds waits;
- **someone else's account**: what was turned on in an office (apart from that handed-out
  work) counts like its role for whoever gives the access, or manages its holder's
  account (a new password link, deactivation). An account administrator can't reach data
  they don't read by way of an office holder's account.

Fixed, with no options: the leader and the secretary of each level, and the council
members. Council members read their council's minutes since 12b2 (§19); treasurers keep
their fund since 12c1 (§21) and equipment officers their store since 12d (§23), beyond
letters, minutes and what their leader turns on.

**Health data** is written by the troop secretary, who can therefore also add medical
documents (04 §6). The units' secretaries' edits came with 12a2 (§17).

**The cubs' groups** have their سادوس only. It is a setting of the stage, in «المهامّ
والمراحل»: turning it off for a stage stops new appointments and leaves existing ones.

## 17. As built: 12a2, the units' secretaries' health edits

**Removed in 14b (06 D132):** whoever edits a member's personal data edits their health
data, so the proposals, their page and their setting are gone; the proposals kept and
the setting's history stay in the database. What follows is the record of 12a2.

Migration `20261216120000_health_change_requests`; code in
`src/modules/registry/health-rules.ts` (the questions and how answers are merged) and
`src/modules/registry/health-edits.ts`; the page «التعديلات الصحية» (`/admin/health-edits`)
and the member's health page. The rules chosen while building are in D117.

**The setting** is on «التعديلات الصحية», for the troop secretary: «السماح باقتراح التعديلات»,
off as shipped. While it is off, the units' secretaries see neither the page nor a form.

**A change, step by step:**

| What happens | The member's data | Who sees what |
|---|---|---|
| The unit's secretary fills «اقتراح تعديل» on the health page and sends it | unchanged | «تعديل بانتظار الموافقة» on the health page, with the current and proposed answers, for everyone who reads it; a mark on those questions on the health sheet; a card on the troop secretary's home page |
| They change it while it waits | unchanged | the newer proposal takes its place |
| They take it back («سحب التعديل») | unchanged | nothing waits any more |
| The troop secretary approves | the proposed answers replace those questions' | the health page shows them; the record stays below for those who propose or decide |
| The troop secretary refuses, with a reason | unchanged | a card on the author's home page for 30 days, or until a newer proposal for that member; the reason only on the health page |

**When things change meanwhile.** The page carries the state of the answers it showed. If
they changed since (an approval, a direct change by the troop secretary, another tab), a
proposal, an approval or a direct save is refused with a request to open the page again.
What is approved is therefore what was on the screen. Two people acting on the same member
at the same moment go one after the other.

**Held by the database, whatever the code does:** one waiting proposal per member; none
inserted while the setting is off; no decision by its author, and only the author takes it
back; a reason on every refusal; the proposed answers erased on closing; nothing changed
after that, and nothing deleted.

**What the pages and the log say.** «التعديلات الصحية» lists members and questions, never an
answer or a reason: those are on the health page, whose every opening is logged. The log
has `health.settings.update`, `member.health.propose`, `.withdraw`, `.approve` and
`.refuse`, with the questions' names and no answer. An approved change also writes
`member.health.update`, naming who proposed it.

**The groups' secretaries** read their group's health data as before and propose nothing:
the question was about the units. Giving it to them later is one line in their role.

## 18. As built: 12b1, the letters

Migration `20261216200000_letters`; code in `src/modules/registry/letter-rules.ts` (names and
small rules), `letters.ts` (who may, and every change), `letter-files.ts`, `letter-screens.ts`;
the pages «الصادر والوارد» (`/admin/letters`). The rules chosen while building are in D118.

**The pages**

| Page | Who | What |
|---|---|---|
| «الصادر والوارد» | whoever reads a register | the registers they read, with this year's letters and what waits in each; with one register, it opens at once |
| a register | its readers | الوارد or الصادر by year, a search, what arrived from inside the troop and waits for a number; printed as the book's table (pages 30–31), in order |
| «تسجيل كتاب» | who keeps it | the letter, and its files in the same step. If a file fails, the letter is saved and says so |
| a letter | its readers | what the register says, the decision, the files, the letter it answers and its answers; for who keeps it: edit, decide, add or withdraw a file, cancel, record the answer |

A register is also linked from its unit's page. The home page has two cards: «كتب تنتظر
التسجيل في الوارد» for who keeps a register, «كتب واردة تنتظر القرار» for them and for the
level's leader.

**A letter inside the troop, step by step**

| What happens | At the sender | At the receiver |
|---|---|---|
| The sender's secretary records it, to «الفوج», a unit or a group | «15/2026 ص», «لم يُسجَّل في واردهم بعد»; still theirs to correct | it waits above the register, with its files |
| The receiver's secretary records it | their number, date and decision; its subject, date and files are fixed | «3/2026 و», with the sender's subject, number and files |
| The receiver's secretary cancels their entry | waits again | the entry struck through, its number kept; the letter waits again |
| The sender's secretary cancels it | struck through, with the reason | before it was recorded: it no longer waits. After: the entry stays and shows the cancelling and its reason |
| The receiver answers («تسجيل ردّنا عليه») | the answer, once recorded, is linked to their letter | the answer is linked to the letter received |

**Held by the database, whatever the code does:**
- the numbers, one after the other under a lock per register and direction; the first letter's
  own numbers, and no others, from the request;
- a letter's register, direction, year and addressee inside the troop never change; a
  cancelled one changes in nothing; nothing is deleted;
- a letter is received once, only by the level it was sent to, with the sender's subject, not
  before it was sent; what was sent is then fixed;
- an answer and its letter are of the same register and of opposite directions;
- no letter dated in the future, none in an archived group;
- at most ten files in a letter, each once, none added to a cancelled letter.

**Files** follow member documents (02 §7, D71–D72): the private bucket, under
`letters/<letter>/<uuid>.<ext>`; a 5-minute address for the exact type and size; the first
bytes checked; opened through a 60-second link. The same code takes both in
(`upload-intake.ts`). The readers of the letter open them and, for a letter inside the troop,
the receiver's readers too: from the moment it waits there. A register's «new letter» page and
its letters' pages may send files to R2 (the page's security policy), as the member's
documents page does; the lists may not. They are opened by a full page load for that reason.

**What the log says**: `letter.create`, `.receive`, `.update`, `.decide`, `.cancel`,
`letter.file.upload`, `.open`, `.withdraw`, with the register, the number and the names of the
fields changed; never a subject, a name, a note or a reason.

**Answered since** (D120, §20): a unit's leader and secretary also read their groups' letters.

## 19. As built: 12b2, the minutes

Migration `20261217090000_meetings`; code in `src/modules/registry/meeting-rules.ts` (names,
dates, the invitation, small rules), `meetings.ts` (who may, and every change),
`meeting-files.ts`, `meeting-screens.ts`; the pages «محاضر الجلسات» (`/admin/meetings`). What
letters and minutes share is in `register-places.ts`, `register-rules.ts` and
`register-files.ts`. The rules chosen while building are in D119.

**The pages**

| Page | Who | What |
|---|---|---|
| «محاضر الجلسات» | whoever reads a body's minutes | the bodies they read, with what waits in each; with one body, it opens at once |
| a body's minutes | its readers | the meetings called, then the minutes by year, with a search; a view of what is being followed up |
| «الدعوة إلى جلسة» | the body's secretary | a meeting to call: its date, time, place and topics |
| «تسجيل محضر» | the body's secretary | a meeting already held, with its file in the same step: the minutes may be uploaded and closed at once |
| a meeting | its readers | the minutes, printed as the book's page 38; for the secretary each part is edited in place; for the leader, «اعتماد المحضر» or «إعادته للتصحيح» with a note |

A body's minutes are also linked from the unit's page. The home page shows the minutes that
wait for the leader's approval, those returned to their secretary, and what is late.

**A meeting, step by step**

| State | What happens | Who sees what it says |
|---|---|---|
| لم تُعقد بعد | date, time, place, topics; those invited, and the invitation's text to copy | its readers |
| قيد الكتابة | it has its number. The file, the attendance, the letters read, the topics, decisions, tasks and planned activities, in any order, each optional | its secretary and its leader; the others see that it is being written |
| ينتظر الاعتماد | closed by the secretary: fixed. Reopened by them, or returned by the leader with a note | its readers |
| معتمَد | approved by the leader: frozen. The signed copy may be added; what is followed up goes on | its readers |

Before the closing, a meeting that won't be held or minutes recorded by mistake are cancelled
with a reason: they stay, struck through, and their number stays taken.

**Held by the database, whatever the code does:**
- the steps above and no others; both signatures with their time and account;
- the numbers, one after the other under a lock per body and year; only a body's first
  minutes may name theirs, and correct it while they are the only ones; the date never moves
  to another year once there is a number;
- closing needs a file or a line; no minutes dated in the future; no meeting of an archived
  group;
- attendance, letters, lines and the meeting's own fields change only while the minutes are
  open; a cancelled or approved meeting changes in nothing; no meeting is deleted;
- the letters read are of the same level's incoming register, not cancelled; an activity
  created from a line is of the same level, and one per line;
- done only for what is followed up, after the closing, not before the meeting's day;
- a file belongs to a letter or to a meeting, never both; the files that were approved stay.

**Files** follow the letters' (§18): the private bucket, under `meetings/<meeting>/<uuid>.<ext>`,
ten at most, PDF or photos, opened through a 60-second link, each opening logged. Whoever
reads what the minutes say opens them; one withdrawn opens only for the secretary.

**What the log says**: `meeting.plan`, `.record`, `.start`, `.update`, `.attendance`,
`.letters`, `.close`, `.reopen`, `.return`, `.approve`, `.cancel`, `meeting.item.*` (add,
update, remove, done, undone, activity) and `meeting.file.*` (upload, open, withdraw), with the
body, the number and the names of the fields changed; never a topic, a decision, a name or a
note.

**Answered since** (D120, §20): a group's meeting is of all its members, and a unit's leader
and secretary also read their groups' minutes. **Changed since** (D120, §20): nobody approves
the minutes. The secretary's closing makes them final; the states «ينتظر الاعتماد» and
«معتمَد» above became one, «مُقفَل», and the leader's «اعتماد المحضر», «إعادته للتصحيح», the
secretary's «إعادة فتحه» and their home-page cards are gone.

## 20. As built: 12b3, the councils' details

Migration `20261217120000_councils_details`, data only: four role permissions given and
three taken, four roles' descriptions, one title. The answers it follows are in D120.

| Body | Called | Who is invited and listed in the attendance |
|---|---|---|
| The troop | «مجلس الفوج» | its offices and council members |
| A unit | «مجلس فرقة …»، «مجلس عشيرة …» | its leader and their assistants, its offices, its council members |
| A cubs' unit (قطيع، باقة) | «مجلس الصخرة (قطيع …)» | its leaders from بالو up, all its offices (سرّ، صندوق، تجهيزات), and whoever the unit names «عضو مجلس الصخرة»; not كا |
| A group (طليعة، رهط) | its own name | all its members: its leader, its offices, then the others |

- «مجلس الصخرة» is the unit's positions as for any unit's council, less the ranks of
  leadership below بالو (`assistant_moaawen`), in the order of «المهامّ والمراحل»: today
  أكيلا, باغيرا, بالو, then the offices and the council members. كا comes below بالو, and
  sits only if they also hold an office. Whoever else was there is written in «حضرها أيضًا».
- **The closing is final** (D120): the secretary's «إقفال المحضر» is their signature, and
  nothing changes after it; the leader reads the minutes once closed, like the body's other
  readers, and approves nothing. While the minutes are written, only the secretary sees what
  they say. Closed minutes show «مُقفَل»; the signed copy may still be added, and what is
  followed up goes on. In the database the closing is the two steps CLOSED and APPROVED at
  once, both in the secretary's name, so 12b2's rules still freeze them; minutes left CLOSED
  before this (production had none) are closed again by their secretary. The printed minutes
  keep a blank line for the leader's signature on paper. The home page keeps one card for the
  minutes: the secretary's late tasks.
- Who **reads** the minutes hasn't changed there: the unit's offices and assistants, كا among
  them. The unit's leader may turn it off for an office in «صلاحيات المهامّ», apart from the
  secretary's.
- **A unit's leader and secretary** read their groups' registers and minutes, beside their
  own: «الصادر والوارد» and «محاضر الجلسات» open on the list of what they read. They change
  nothing there, and don't see minutes still being written. The unit's other offices, its
  assistants and its council members read the unit's only, as before.
- The cubs' sixes have neither offices nor minutes, as before (D115, question 2).

## 21. As built: 12c1, the funds

Migration `20261217180000_funds`; code in `src/modules/registry/fund-rules.ts` (amounts in
cents, in figures and in words, months), `funds.ts` (who may, and every change),
`fund-files.ts`, `fund-screens.ts`; the pages «الصناديق» (`/admin/funds`). The rules chosen
while building are in D121. The dues (§7) came with 12c2 (§22).

**The pages**

| Page | Who | What |
|---|---|---|
| «الصناديق» | whoever reads a fund | the funds they read, by level, each with its balance per currency and its last audit; with one fund, it opens at once |
| a fund's book | its readers | a month at a time: the balance carried over, what came in and went out, each entry with the balance after it in its currency; printed as the book's columns. The audits, and for the troop's treasurer «تسجيل تدقيق» |
| «تسجيل قيد» | the fund's treasurer | in or out, the amount and currency, the kind, the date, the description, the activity, notes, the invoices; for the fund's first entry, where the paper book stopped |
| an entry | its readers | what it says and who recorded it; for the treasurer, «تعديل», «إلغاء القيد» and the invoices |
| «تقرير الشهر» | its readers | تقرير حركة الصندوق, as a letter with the troop's heading: per currency the previous balance, in, out and the new balance, in figures and in words, then the month's entries and two signature lines |
| «البيان السنوي» | its readers | the scouting year (September to August), month by month per currency, and by kind |

The home page shows «الصناديق» to whoever reads one, and to the troop's treasurer the funds
waiting for their audit.

**Who does what**

| Office | Reads | Keeps | Audits |
|---|---|---|---|
| عميد الفوج، نائب العميد | every fund | none | none |
| أمين صندوق الفوج | every fund | the troop's | the units' and the groups' |
| قائد الوحدة | the unit's | none | none |
| أمين صندوق الوحدة | the unit's | the unit's | none |
| قائد المجموعة، أمين صندوقها | the group's | its treasurer: the group's | none |

Nobody else reads a fund. A treasurer's appointment by a leader now waits for the system
administrator's confirmation (§16), as a secretary's does: no leader keeps a fund.

**Held by the database, whatever the code does:**
- each fund's serials, one after the other under a lock per fund; only a fund's first entry
  names its own, and corrects it while it is the only one;
- an amount above zero, the pounds whole; no date ahead of Beirut's today; «رصيد منقول» money
  in, once per currency while it stands; the activity of the fund's branch;
- the direction, amount and currency never change; a cancelled entry changes in nothing; no
  entry or audit is deleted; no new entry in an archived group's fund;
- an audit comes after the previous one and is never changed; its balances and its count are
  the database's own; nothing dated on or before it changes, its invoices included, and
  nothing is recorded there;
- an invoice belongs to one entry; a cancelled entry takes none, but one put there by mistake
  may still be withdrawn.

**Invoices** follow the letters' files (§18): the private bucket, under
`funds/<entry>/<uuid>.<ext>`, ten at most, PDF or photos, opened through a 60-second link,
each opening logged.

**What the log says**: `fund.entry.create` (the fund, the serial, in or out, the currency and
amount, the kind and the date), `.update` (the names of the fields changed), `.cancel`,
`fund.audit` (the day and the balances), `fund-entry.file.*` (upload, open, withdraw); never
a description, a note or a reason.

## 22. As built: 12c2, the dues

Migration `20261218120000_dues`; code in `src/modules/registry/dues-rules.ts` (periods,
amounts, collectors, handovers), `dues.ts` (who may, and every change), `fund-transfers.ts`
(handing over), `dues-screens.ts`, `siblings.ts` (siblings in the member file); the pages
under «الصناديق», and «الإخوة في الفوج» in the member file. The rules chosen while building
are in D122; the siblings' and the councils' amounts, from the troop's circular 2026/15, in D123.

**The pages**

| Page | Who | What |
|---|---|---|
| «الاشتراكات» | a fund's readers | the plans for this fund, and those it collects for another, each with its rate, who collects and whom it concerns; for the treasurer, «اشتراك جديد» |
| «اشتراك جديد» | the fund's treasurer | the name, the first rate (from, how often, the amount and currency, and under «حسم الإخوة والمجالس» its options), who collects, the units or groups it concerns, notes |
| a plan | the readers of its fund, or of a collector's | the grid of a scouting year: the members by periods, each paid, due, exempt or paid in another fund, and with a rate's options each member's standing under their name («عنصر، الأخ الثاني»); the collector ticks who paid and records them with the day. «الجمع والتسليم»: what each fund collected, received, waits to be received and still holds. The exemptions, the rates, the details; for the plan's treasurer a new rate, the details, stopping it |
| a member's dues | the same | the member's payments, each with its entry and the standing it was paid at, their standing now («حسم الإخوة والمجالس»), and their exemptions; the collector cancels a payment, the plan's treasurer records, changes, ends or cancels an exemption |
| «تسليم» | the fund's treasurer | to which fund of the branch, the amount and currency, the day, the plan it is for, a note; from a plan's page, filled with what is left to hand over |
| a fund's book | its readers | «تسليمات بانتظار الاستلام»: what it gave and wasn't received, which the giver may cancel, and what it is to receive, which its treasurer receives with the day |
| an entry | its readers | a collection's payments, or the handover it is, with the other side's entry |
| «الإخوة في الفوج», in the member file | the readers of the member's personal data; links by its writers | the member's siblings in the troop, those in a unit the reader doesn't read only counted; for a writer, those accepted from the same join form, a search by name or membership code among the members whose personal data they write, «أخ أو أخت» to link one (with their siblings), «ليس من إخوته» to take one out |

The home page shows a fund's treasurer the handovers they are to receive.

**Who does what**

| | The plan's treasurer | A collector's treasurer | Readers of the plan's fund | Readers of a collector's fund |
|---|---|---|---|---|
| a plan: create, change, stop, rates | yes | read | read | read, its grid there |
| exemptions | record, change, end, cancel | read, with the notes | read, with the notes | read, without the notes |
| payments | record and cancel, where their fund collects | record, cancel | read | read |
| handovers | send, receive, cancel what they sent | the same | read | read |

A plan's treasurer is the treasurer of the fund it is for, through `funds.manage` there; a
reader reads through `funds.read` or `funds.oversee` (D121). Siblings are linked by whoever
writes the members' personal data (`members.personal.write`), both of them. No permission was
added.

**The siblings' and the councils' amounts (D123).** A rate may carry five options, each empty
or set: the element's amount from the second sibling, the council member's amount, the council
member's amount from the second sibling, exempt from the sibling numbered N, and exempt from
the sibling numbered N when the first N are all of the councils. For each period, the siblings
the plan concerns are ordered: council members first (a position at the troop's or a unit's
level any day of the period; in a cubs' unit a leader's from بالو up), then the oldest. The
member's number among them and whether they are of the councils give the amount; a sibling
exempted otherwise keeps their place. The troop's circular 2026/15 is 15, 10 from the second,
10 for a council member, exempt from the fourth, and from the third when the first three are
of the councils.

**Held by the database, whatever the code does:**
- nothing is deleted: a plan, a rate, an exemption, a payment, a handover; a cancelled one
  changes in nothing;
- a rate never changes, and goes only while no period from its day is paid; a plan keeps one;
  a new rate starts after every period paid, and after a yearly rate where one of its years
  ends; a monthly or yearly rate on a month's first day;
- whom a plan concerns lies under its fund; its collector is fixed once anything is paid, and
  it stops only after its last period paid;
- a payment is for a period of the plan, of the rate in force on its first day and ending by
  the next rate's, at most a year ahead, once per member and period while it stands; of the
  rate's amount less the member's exemption, in the rate's currency; its member was, during the
  period, in a place the plan concerns and, unless the plan's own fund collects, in the
  collector's; into an entry of the collector's fund, money in, of the dues;
- at commit: an entry holding payments is the sum of those standing, and is cancelled only
  with all of them; a handover's entries are the giver's out and the receiver's in, of its
  amount, the giver's cancelled only with the handover, the receiver's never;
- a handover goes between two funds of one branch, one above the other, and is received or
  cancelled once;
- a rate's options are above nothing, whole pounds in pounds, the council member's sibling's
  amount only with the council member's, the numbers from 2 to 20;
- a payment's standing (of the councils or not, the sibling's number) is the one the database
  finds from the sibling links, the positions, the units and the stays, and its amount follows
  from it; a period the siblings' rule exempts is not paid;
- a sibling link is never deleted and is taken out once, a member has one standing, and a
  group of siblings never changes or goes.

**What the log says**: `dues.plan.create`, `.update` (the fields changed), `dues.rate.add`,
`.remove`, `dues.exemption.create`, `.update`, `.cancel` (the period and the share),
`dues.collect` (the plan, the fund, the entry's serial, the count of payments, the currency,
the amount and the day), `dues.payment.cancel` (the entry cancelled and the one recorded
again), `fund.transfer.send`, `.receive`, `.cancel` (the two funds, the currency, the amount,
the day, the entries), `member.siblings.link` (the sibling, the group, how many a merge
moved), `.unlink` (the sibling, the group); never a name, a note or a reason. `dues.rate.add`
and `dues.plan.create` carry the rate's options when it has them.

## 23. As built: 12d, the stores

Migration `20261219120000_equipment`; code in `src/modules/registry/equipment-rules.ts`
(conditions, sources, reasons, quantities, a loan's state), `equipment.ts` (who may, and every
change), `equipment-screens.ts`; the pages «التجهيزات» (`/admin/equipment`). The rules chosen
while building are in D124.

**The pages**

| Page | Who | What |
|---|---|---|
| «التجهيزات» | whoever reads a store | the stores they read, by level, each with its lines and pieces, what is lent and its last stocktake; with one store, it opens at once |
| a store | its readers | what it holds (lines, pieces, lent, the value recorded, the last stocktake), then its lines with their condition and what each holds; «كلّ الأسطر» adds those emptied or cancelled. For the keeper «صنف جديد», «إعارة» and «الجرد»; the overdue loans flagged |
| «صنف جديد» | the keeper | the name and kind, the quantity and condition, the day it came in, the source and from whom or where, the value of one and its currency, notes; for the store's first line, its serial |
| a line | its readers | its details and the line it came from; what it holds now, in the store and lent; what left it, its loans and the stocktakes that counted it. For the keeper «تعديل البيانات», «إلغاء الصنف», «خروج أو نقل أو تغيّر حالة» and «إلغاء الحركة» |
| «الإعارات» | its readers | the loans out, the overdue ones marked; every loan with «كلّ الإعارات» |
| «إعارة» | the keeper | the borrower (a member of the level, searched by name or code; another level; someone outside), the days lent and due, how many from each line in the store, notes |
| a loan | its readers | the borrower by name and membership code, the days, each line lent and what came back. For the keeper «تسجيل الرجوع» (each line once: how many, their condition, a note), «تمديد أو ملاحظة» and «إلغاء الإعارة» |
| «الجرد» | the keeper | today's stocktake: each line held, what should be in the store and what is lent; how many were found and their condition, a note |
| «تقارير الجرد», a report | its readers | تقرير الجرد, with the troop's heading: the totals (lines, expected, found, missing, lent, conditions changed, the value recorded), the lines, then since the previous stocktake what came in, what left, moved or changed, the loans made, what came back, what is out on loan, and two signature lines; printed |

The home page shows «التجهيزات» to whoever reads a store, and to a keeper «إعارات متأخرة»
with the count of their overdue loans.

**Who does what**

| Office | Reads | Keeps |
|---|---|---|
| عميد الفوج، نائب العميد | every store | none |
| أمين تجهيزات الفوج | every store | the troop's |
| قائد الوحدة | the unit's | none |
| أمين تجهيزات الوحدة | the unit's | the unit's |
| قائد المجموعة، أمين تجهيزاتها | the group's | its equipment officer: the group's |

Nobody else reads a store. An equipment officer's appointment by a leader now waits for the
system administrator's confirmation (§16), as a treasurer's does: no leader keeps a store.

**Held by the database, whatever the code does:**
- each store's lines and loans numbered one after the other under a lock per store; only a
  store's first line names its own number, and corrects it while it is the only one;
- what a line holds is computed (what it came with, less what left it, what a loan didn't bring
  back and what a stocktake didn't find); nothing leaves it or is lent from it beyond what is in
  the store;
- a line's day, quantity and condition never change; a line made by a move or a change of
  condition has the original's name, kind, value and source, the movement's quantity and day,
  and stands or is cancelled with its movement;
- nothing is deleted; a line, a movement or a loan is cancelled with a reason, once, while
  nothing depends on it and no stocktake saw it; a cancelled one changes in nothing;
- a value above nothing, the pounds whole; «أخرى» says what; no day ahead of Beirut's today or
  before the store's last stocktake, nor before the line's own day;
- a borrower is a member, another level (not the store's own) or a name; the day due not
  before the day lent; a loan's lines are of its store and lent in their condition; each comes
  back once, not before it was lent, with between none and all of it, and a condition if any;
- a stocktake is on its day, one a day per store, never changed; its lines are written with it
  and only then, each against what the database counts that moment; it counts every line the
  store holds; what it found in another condition is a line of its own, from a movement that
  can't be cancelled;
- nothing new in an archived group's store.

**What the log says**: `equipment.item.create` (the store, the serial, the quantity, the
condition, the day, the source's key), `.update` (the names of the fields changed; a serial
from and to), `.cancel`, `equipment.movement.create` (the line and its serial, the kind, the
quantity, the day, the reason's key or the new condition, the store moved to, the line made),
`.cancel`, `equipment.loan.create` (the store, the serial, the borrower's kind and a member's
id, the days, the count of lines and of pieces), `.update`, `.cancel`, `.return` (the day, the
count of lines, how many were lost, how many came back in another condition),
`equipment.stocktake` (the store, the day, the count of lines, how many were missing, the
conditions changed); never a name, a note or a reason.

## 24. Since 14a: what a leader may give an office (06 D130)

The user's review of the rules (2026-12-21) replaces §4's and §10's fixed list of options:

- **Only the leaders' own offices are fixed** (the troop's, a unit's, a group's leader).
  Every other office, the secretaries' and the council members' included, has its level's
  options.
- **The options are every permission**, except what never goes through an office (the
  database refuses it too): health, the roles, the offices and appointments, the audit log,
  and the public site's content, which is the media officer's (D129). The troop's own work
  (accounts, the form, the import, the lists, former members) is an option of the troop's
  offices only, and a group makes no groups.
- **A leader gives or takes away only what they hold there.** A unit's leader neither hands
  out nor takes away its treasurer's book, its quartermaster's store or its secretary's
  registers; the screen shows such a box ticked and locked. The troop leader, the top
  account (D126), changes anything.
- **Giving an office** (appointing someone to it, confirming its access, or managing its
  holder's account) needs everything it takes there: its role and everything turned on in
  it. The work a leader used to hand out without holding it no longer counts apart: an
  office given it waits for the troop leader, as a secretary's does.
- Nothing stored changes, except the site's content: an office that had it loses it, with a
  log entry each (migration `20261224120000_roles_review`).

## 25. Since 14b: health and former members (06 D132, D133)

- **Health is not an option any more**: it has no permission of its own and goes with the
  member's file (D132). An office that reads members reads their health; one that edits
  their personal data edits it. The offices' options for the removed permissions are
  deleted, each with a log entry (production had none).
- **Former members** (`members.former.read`) are an option of every level's offices, not
  only the troop's: at a unit or a group it opens, read only and without health, the
  members who left it (D133). Managing a departure (`members.former.manage`) stays an
  option of the troop's offices only.
