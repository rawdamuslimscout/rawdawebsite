# 04 — Authorization: design for approval

**Status: built (increment 2, 2026-12-07).** Accounts (`User`), roles and scopes are in
migration `20261207140000_accounts_and_roles`; the permission catalog and the evaluation
in `src/modules/access`; the account and role services in
`src/modules/registry/accounts.ts`. Every registry service calls
`authorize(actor, permission, target)` with the target derived from stored data. Today's
admins became users with the same ids and the system administrator role (§6). The
implementation choices made along the way are D17–D26 in [06-decisions.md](06-decisions.md).

## 1. Principles

* **Authentication ≠ authorization.** NextAuth only answers "who is this user?" (session
  with the user id and a session version). What they may do is decided by this module on
  every request, from the database.
* **Deny by default.** No permission, no access; an unknown permission string fails
  closed.
* **Never trust the client** for user, member, unit, group or role ids, nor for scope. A
  service loads the target from the database, derives its scope from stored data
  (e.g. the member's *current* unit membership), then checks.
* **Middleware is not authorization.** It only keeps anonymous users out of `/admin`.
  Every page, server action and route handler calls the service, and every service checks
  inside itself, so a forgotten page check still can't leak data.
* **System roles ≠ scouting positions.** Being «قائد فرقة» grants nothing in the software.
  An administrator grants roles explicitly. (Suggesting a role when a position is
  assigned is possible later, but it will always need a human to confirm.)
  **Changed by D115 (2026-12-15), in increment 12a ([12-offices.md](12-offices.md) §4, §16):**
  each office position names a role. An appointment gives it at the appointment's scope, at
  once or after someone who may grant it confirms, and ending the appointment ends it.

## 2. Permission catalog (defined in code)

| Area | Permissions |
|---|---|
| Dashboard and reports | `dashboard.view`, `reports.view`, `reports.export` |
| Member data by sensitivity | `members.read` (G), `members.personal.read` (P), `members.restricted.read` (R); the same with `.write`. Health (H) has no permission of its own since 14b (06 D132): it is read with `members.read` and written with `members.personal.write`. Until 14b: `members.health.read` and `.write` 🔒, and since 12a2 `members.health.propose` 🔒 (a change that waited for the troop secretary's approval, 12 §17) |
| Member lifecycle | `members.create`, `members.status` (suspend, reactivate, end, re-admit; activity status), `members.archive`, `members.export`, `members.former.read` (at the troop, members whose membership ended; since 14b at a unit or a group too, those who left it, 06 D133), `members.former.manage` (per departure: may the unit still see them). Until 14b: `members.verify`, `members.export.health` 🔒 (06 D134) |
| Placement and appointments | `placement.manage` (unit/group memberships, transfers), `groups.manage`, `positions.manage`, `appointments.manage` |
| Records | `records.write` (ranks, degrees, courses, studies, wood badges, leadership bodies, tasks); `courses.write` (since 12a: courses and studies only, their lists and participants, the training leader's part of it) |
| Documents | `documents.upload` (reading follows the class: identity documents need R, medical H, which since 14b is the file's, 06 D132). Until 14b: `documents.verify`, `documents.purge` (06 D134) |
| Applications (Join page) | `applications.read`, `applications.process` |
| Activities (increment 7a) | `activities.manage`, `attendance.record` |
| Members' badges (increment 8b) | `badges.manage` (every step of a member's badges: choose, requirements, award, present, correct, stop, remove; 06 D108) |
| Funds (increment 12c1) | `funds.read` (the fund of exactly the level it is given at), `funds.oversee` (that one and every level's below), `funds.manage` (keeping the cash book of exactly that level), `funds.audit` (the troop treasurer's audit of the units' and groups' funds) (12 §21, 06 D121); since 12c2 the same four govern the dues and the handovers, with nothing added (12 §22, 06 D122) |
| Equipment (increment 12d) | `equipment.read` (the store of exactly the level it is given at), `equipment.oversee` (that one and every level's below), `equipment.manage` (keeping the store of exactly that level: its lines, what leaves them, its loans and its stocktakes) (12 §23, 06 D124) |
| Letters (increment 12b1) | `letters.read` (the register of exactly the level it is given at), `letters.oversee` (that one and every level's below), `letters.manage` (keeping the register of exactly that level) (12 §18, 06 D118) |
| Minutes (increment 12b2) | `meetings.read` (the minutes of exactly the level it is given at), `meetings.oversee` (that one's and every level's below), `meetings.manage` (planning, writing or uploading, closing and following up, in exactly that level; the closing makes them final, and nobody approves them since 12b3, 06 D120) (12 §19, 06 D119) |
| Configuration | `reference-data.manage`, `profile-config.edit`, `profile-config.publish`, `imports.run` |
| Administration | `users.manage`, `roles.manage`, `audit.read` (and until 14b `roles.grant.health` 🔒); `offices.manage` (since 12a: what the offices of a level may do, from a fixed list, 12 §4) |
| Public website content | `site.content` (the existing admin pages: news, events, structure, settings…) |

🔒 = protected until 14b (§5); since 14b no permission is. `RolePermission.permission` stores these strings; the service rejects
any value not in the catalog, so a typo can't create a silent grant, and a value that is
not in the catalog grants nothing even if written by hand.

## 3. Scopes

A role is granted to a user **at a scope** (`RoleAssignment`):

| Scope | Covers |
|---|---|
| `ORGANIZATION` | the whole troop: every member, current and former |
| `UNIT` (a unit `OrgNode`) | members whose **current** unit membership is in that unit, its groups, and its unit-level assignments |
| `GROUP` (a `ScoutGroup`) | members with a **current** membership in that group |

Former members and members without a current unit are visible at ORGANIZATION scope
(the troop leader and the troop secretary; question 13). For each ended unit membership,
they decide whether the unit the member left may still see them
(`UnitMembership.formerUnitMayView`, off by default, set by `members.former.manage` at
ORGANIZATION scope). Otherwise scope is evaluated on current data, so a transfer moves the
member out of the old unit leader's view immediately.

As built:

* **Former members** (membership ENDED) are covered at ORGANIZATION scope only together
  with `members.former.read` (troop leader, troop secretary; the system administrator
  through "all permissions"). The registry officer doesn't see them (question 13 narrowed
  the proposal to these two). Re-admitting a former member needs the same.
* **The per-departure flag** (`formerUnitMayView`) lets the unit **read** the member at
  the levels it read them before (general and personal data): never health, never changes.
  It works for any departure, a transfer included.
* **Since 14b (06 D133)** `members.former.read` held at a unit or a group opens, for that
  unit or group, the members whose membership there ended (they left the troop, moved to
  another unit, or left the group): read only, at the levels the reader's role reads
  there (general and personal data), never health, never a change. As shipped, every
  unit's and group's leader holds it, and any office may be given it. The members page's
  «السابقون» lists them with when and why they left; reports and downloads below the troop
  stay on current members.
* **A member with no current unit** is visible at troop level only. Placing them in a unit
  therefore needs placement rights at troop level (in practice the registry officer or
  the secretary), so a unit's leadership can't pull in someone it can't see. Adding a
  member to a group likewise needs rights on the member as well as on the group.

## 4. Evaluation

```
can(user, permission, target):
  user active and session valid (session version matches)        ← already built
  for each active RoleAssignment of the user (not revoked):
     role grants the permission (or grantsAll, except 🔒 permissions)
     and the assignment's scope covers the target (§3)
  → allowed if any assignment matches
```

Since 14b a check of health data is the check of the permission it follows
(`HEALTH_FOLLOWS`: reading `members.read`, writing `members.personal.write`, 06 D132), so
nothing is left out of `grantsAll`; health is never read through a departure.

A grant that came from an appointment (`officialAssignmentId`, since 12a) applies from the
appointment's first day, and its role's permissions are taken with what the level's leader
turned on or off in that office (`OfficeOption`, 12 §16).

* The decision is `evaluate(grants, permission, target)`, a pure function (unit-tested
  case by case), on a target resolved from the database (`resolveTarget`: the member's
  current unit and groups, the departures opened to their unit). Grants and placement are
  read inside each service's transaction, so a revoked role or a transfer applies to the
  very next call.
* Lists and searches don't load everything and then filter: the repository builds a
  Prisma `where` from the user's scopes (`memberScopeWhere(grants, permission)`), so data
  outside the scope never leaves the database. An integration test checks that lists and
  single reads agree for every reader and every member.
* **Field-level projection**: a member is turned into a view object by
  `projectMember(member, grants)`, which **selects** only the column groups the user may
  read (P, R, H are separate tables or column sets). Hidden data is never fetched to be
  hidden by the UI. Built so far for the core record: the date of birth (P) is selected
  only with `members.personal.read` and written only with `members.personal.write`; lists
  carry general columns only.
* Deactivation and password changes additionally bump `sessionVersion`, which signs the
  user out everywhere (the database does it on deactivation).

## 5. Protected health permissions (until 14b)

**Since 14b (06 D132), by the user's explicit choice, health is not protected**: it goes
with the member's file. Whoever opens the file reads it, whoever edits the personal data
edits it, and the protected permissions, the units' secretaries' proposals and the rule
that health needs its own grant are gone. The original brief's rules ("only specifically
authorized personnel may view medical information"; health keeps restrictions a form
administrator can't remove) are set aside, recorded in D132. What still holds below: no
escalation and the top account (third and fourth points), the log of every health read,
and no health values in lists, reports or downloads but an activity's health sheet (last
two points). The rest is kept as the record of how it was until 14b.

* `members.health.read/write`, `members.health.propose` (since 12a2), `members.export.health`
  and `roles.grant.health` are **not** included by `grantsAll`. The default unit-leader and troop-secretary roles carry
  health *read* (the troop's answer to question 9), and since 2026-12-11 the unit and group
  secretaries for their unit or group (06 D104); the grant of those roles is itself
  audited, and the rules below still apply. Whoever holds `roles.grant.health` (the system
  administrator until 14a, the troop leader since, 06 D126) can grant them (to others or to
  themselves), and that grant is a visible, audited act.
* They can't be added to a role by `roles.manage` alone: changing which roles contain a
  health permission requires `roles.grant.health`.
* **No escalation**: granting or revoking a role, changing a role's permissions, and
  (de)activating an account that holds roles are allowed only within what the acting
  user holds for the whole troop; a role with "all permissions" only by someone who holds
  one. So the troop leader (every permission except the protected ones) manages accounts
  and ordinary roles, but can't hand out health access, can't make anyone a system
  administrator, and can't deactivate one. Since 12a, an office's access given by an
  appointment is weighed at the appointment's own place rather than the whole troop, and
  what its leader turned on in it counts too (12 §16, 06 D116). **Since 14a (06 D126)**
  whoever manages the roles for the whole troop (`roles.manage`: the troop leader) gives
  any permission but health without holding it, as the system administrator did: they
  appoint, and confirm the access of, the secretaries, treasurers and quartermasters whose
  work their own role only reads. Everyone else stays within what they hold.
* The database keeps at least one active top account at all times (revoking the last
  grant or deactivating the last holder is refused, race-free): an "all permissions"
  grant for the troop or, since 14a, the troop leader's role given by hand for the troop.
* Every health read (profile view with the health tab, medical document access, an
  activity's health sheet, export) writes an audit entry: who, when, which member, and for
  exports the stated purpose (with the health section, increment 4; the health sheet since
  10c writes one entry per member shown, 06 D114). No export of health data exists: the
  health sheet is shown and printed only (06 D111, question 7 (أ)).
* No report, list, search or dashboard statistic shows health values unless it is the
  dedicated health report behind `members.health.read`: an activity's health sheet (10c,
  06 D114), each member's line behind that permission on that member.

## 6. Default roles (seeded; editable except system flags)

| Role | Scope | Permissions (summary) |
|---|---|---|
| مدير النظام (system administrator), **retired** since 14a (06 D126): its holders were given the troop leader's role by hand | ORGANIZATION | `grantsAll` (all except 🔒) |
| أمين السجل (registry officer), **retired** since 12a (06 D115): not granted any more | ORGANIZATION | members G/P/R read+write, create, archive, verify, export; placement; appointments; records; documents upload/verify; imports; reference data |
| مسؤول وحدة (unit administrator) | UNIT | members G/P read+write in the unit, placement within the unit, documents upload, reports of the unit (records: the secretariat's since 2026-12-08, 06 D45) |
| قائد مجموعة (group leader) | GROUP | members G read (attendance: the group's secretary, since 7a, 06 D100) |
| قائد وحدة (unit leader) | UNIT | members G/P read in the unit, **health read 🔒 and emergency contacts** for the unit (question 9, 11), positions of the unit (create/edit/archive its own, question 3), placement and appointments in the unit |
| أمين سرّ الفوج (troop secretary) | ORGANIZATION | registry officer's permissions + **health read 🔒 and emergency contacts** for the troop, former members, `members.former.manage`, `activities.manage` (since 7a), `badges.manage` (since 8b, 06 D108), `applications.read` and `applications.process` (since 9a, 06 D109): with the registry officer's `members.create`, `members.personal.write` and `placement.manage`, the one who accepts a join application into the registry (9b, 06 D110); `reports.export` (since 10a, 06 D111): downloads the statistics and reports, as the troop leader does |
| أمين سرّ الوحدة (unit secretary), since 7a | UNIT | `activities.manage`, `attendance.record` for the unit and its groups; since 2026-12-11 (06 D104) members G/P read and **health read 🔒** for the unit, emergency contacts included; since 12a2 `members.health.propose` 🔒 for the unit; no writing to member files |
| أمين سرّ المجموعة (group secretary), since 7a | GROUP | `activities.manage`, `attendance.record` for the group; since 2026-12-11 (06 D104) members G/P read and **health read 🔒** for the group, emergency contacts included; no writing to member files |
| عميد الفوج (troop leader) | ORGANIZATION | everything except 🔒 unless granted and except the secretariat's `records.write` (06 D45), `activities.manage` and `attendance.record` (06 D100), `badges.manage` (06 D108), `applications.process` (since 9a, 06 D109: the troop leader reads the join applications), and keeping a fund or a store (`funds.manage`, `funds.audit`, `equipment.manage`: the offices', 06 D121, D124); former members, `members.former.manage` |
| مسؤول صحي (health officer), **retired** since 12a (06 D115): not granted any more | ORGANIZATION or UNIT | optional: members G read, health read+write 🔒, medical documents |
| محرّر الموقع (site editor) | ORGANIZATION | `site.content` only |
| مُطّلع (viewer) | any | `dashboard.view`, `members.read`, `reports.view` |
| نائب عميد الفوج (deputy troop leader), since 12a | ORGANIZATION | reads what the troop leader reads: members G/P/R, former members, reports, join applications; then the troop leader's options |
| قائد تدريب الفوج (training leader), since 12a | ORGANIZATION | members G read, `courses.write`; then the troop leader's options |
| مساعدو قائد الوحدة (معاون، مساعد، عريف أوّل), since 12a | UNIT | members G/P read for the unit; then the unit leader's options |
| أمين صندوق of the troop, a unit or a group (three roles), since 12a | their level | `dashboard.view`, `letters.read` (since 12b1), `meetings.read` (since 12b2); since 12c1 (06 D121) `funds.read` and `funds.manage`, and for the troop's `funds.oversee` and `funds.audit`; then their leader's options |
| أمين تجهيزات of the troop, a unit or a group (three roles), since 12a | their level | `dashboard.view`, `letters.read` (since 12b1), `meetings.read` (since 12b2); since 12d (06 D124) `equipment.read` and `equipment.manage`, and for the troop's `equipment.oversee`; then their leader's options |
| عضو مجلس الفوج، عضو مجلس الوحدة, since 12a | ORGANIZATION, UNIT | `dashboard.view`, and since 12b2 `meetings.read` for their council; no options |
| صاحب مهمّة (office holder), since 12a | any | `dashboard.view`: the role of every position the troop or a unit adds; then its leader's options |

Today's admins become `User`s with the **same ids** (the audit trail and current sessions
stay valid) and get the system administrator role; no one loses access at the switch.

**Since increment 14a (06 D126–D131).** There is no system administrator: the troop leader
is the top account. Their role keeps what it reads and manages, and gains
`roles.grant.health` until 14b; they give any role (theirs too) and any office access but
health (§5). The troop secretary manages the accounts (`users.manage`, within what they
hold) and takes attendance anywhere (`attendance.record`). A unit's leader makes and
archives its groups (`groups.manage`), reads its groups' funds and stores
(`funds.oversee`, `equipment.oversee`) and downloads its members' lists
(`members.export`). A unit's secretary places the unit's members in its groups
(`placement.manage`); the unit's secretary and a group's leader and secretary see their
level's reports (`reports.view`, and `dashboard.view` for the secretaries) and download its
lists (`members.export`).

**Since increment 14b (06 D132–D134; migration `20261225120000_removals`).** Health goes
with the file: every role that reads a member's general data reads their health data, and
every role that edits their personal data edits it (as shipped: the troop leader, the troop
secretary, a unit's administrator). Eight permissions are taken off every role and every
office, each removal logged: `members.health.read`, `members.health.write`,
`members.health.propose`, `members.export.health`, `roles.grant.health`, `members.verify`,
`documents.verify` and `documents.purge`; the 🔒 marks and the verifying in the table
above are history. A unit's leader and a group's leader get `members.former.read` for
their unit or group (§3), and any level's office may be given it. The troop leader gives
any role and any office access; everyone else stays within what they hold (§5).

As shipped (exact lists: the migration, checked by an integration test): the system
administrator has "all permissions" plus `roles.grant.health`; the troop leader every
permission except the protected ones and `records.write` (since 2026-12-08, migration
`20261208120000_profile_sections_6_8`: the scouting records are the secretariat's, held by
the troop secretary and the registry officer only), and since increment 7a (migration
`20261210220000_activities_attendance`) except `activities.manage` and
`attendance.record` too, and since increment 8b (migration
`20261214180000_member_badges`) except `badges.manage`; the troop secretary the registry
officer's permissions plus `members.health.read`, `members.former.read`,
`members.former.manage`, `activities.manage`, since 10a (migration
`20261215120000_reports_troop_secretary`, 06 D111) `reports.export` and, since 8b, `badges.manage` (the only
role that gives members their badges, as shipped: the system administrator may add it to
the unit leader or unit secretary role in «من يمنح الشارات», 06 D108); the unit and group secretaries `activities.manage` and
`attendance.record` for their unit or group, and since 2026-12-11 (migration
`20261211120000_secretaries_read_members`, 06 D104) `members.read`,
`members.personal.read` and `members.health.read` there too, and nothing else (so, like
the unit leader's, their roles are granted only by a holder of `roles.grant.health`);
the unit leader general and personal read (emergency contacts are personal data),
`members.health.read`, `positions.manage`, `placement.manage` and `appointments.manage`
for their unit. Shipped roles keep their key, flags and scopes; their names and
permissions can be edited under the rules of §5.

Since increment 12a (migration `20261215180000_offices_access`, 06 D115–D116): these roles
come with the appointment to their position (12 §16) and can still be given by hand for
what no office covers; `offices.manage` for the troop leader, the unit leader and the group
leader; `members.health.write` for the troop secretary; `courses.write` for the training
leader (so, like the secretariat's permissions, not held by the troop leader).

Documents (increment 5a, 06 D70): uploading needs `documents.upload` **and** the write
permission of the document's class, reviewing `documents.verify` and its read permission,
purging a health document `documents.purge` and `members.health.read`. As shipped,
`documents.upload` is held by the registry officer, the troop secretary, the unit
administrator (their unit) and the troop leader; `documents.verify` by the registry
officer, the troop secretary and the troop leader; `documents.purge` by the troop leader;
the system administrator has all three but never the health permissions. So **no shipped
role can upload or purge a medical document**: the health officer's "medical documents"
above was never given `documents.upload`, and no role holds both `documents.purge` and
`members.health.read`. Until the troop decides (06 D70), an account can hold two roles.
**Since 12a** the troop secretary writes health data (06 D115, question 8), and holds
`documents.upload`, so they also add medical documents; purging one still takes two roles.
**Since 12a2** (migration `20261216120000_health_change_requests`, 06 D117) the units'
secretaries propose health changes while the troop secretary's setting allows it.
Deciding on them, and the setting, need `members.health.write` for the whole troop, and
nobody decides on their own proposal (12 §17).
**Since 14b** (06 D132, D134) there is no review, no purge and no proposal: a medical
document is added by whoever holds `documents.upload` and edits the member's personal data
(as shipped the troop leader, the troop secretary and a unit's administrator), and opened
by whoever opens the member's file, each opening logged. A document stays «مرفوعة»; one
reviewed before 14b keeps its state.

The **letters** (increment 12b1, migration `20261216200000_letters`, 06 D118): as shipped,
`letters.read` is held by each level's leader, secretary, treasurer and quartermaster and by
the deputy; `letters.oversee` by the troop leader, the deputy and the troop's secretary, and
since 12b3 (06 D120) by a unit's leader and secretary, for its groups;
`letters.manage` by the three secretaries. `letters.read` and `letters.manage` count only at
the level they are given at: a grant for the troop doesn't open a unit's register, and
nobody, the system administrator included, writes in another level's. A letter's file opens
for its register's readers and, for a letter inside the troop, for the receiver's (12 §18).

The **minutes** (increment 12b2, migration `20261217090000_meetings`, 06 D119) follow the same
rule of level. As shipped, `meetings.read` is held by each level's leader and offices, the
units' assistants, the training leader, the council members and the deputy; `meetings.oversee`
by the same as `letters.oversee`; `meetings.manage` by the three
secretaries. 12b2 also gave the three leaders `meetings.approve`, the approval of their
body's minutes; 12b3 took it away (06 D120): the secretary's closing makes the minutes
final. While minutes are being written, what they say and their files open only for
whoever writes them, their own leader included (12 §19, §20).

The **funds** (increment 12c1, migration `20261217180000_funds`, 06 D121) follow the same rule
of level, and are not an office's option. As shipped, `funds.read` is held by each level's
leader and treasurer and by the deputy; `funds.oversee` by the troop leader, the deputy and
the troop's treasurer; `funds.manage` by the three treasurers; `funds.audit` by the troop's
treasurer, for the units' and the groups' funds (never the troop's own). Nobody else reads a
fund: not the secretaries, the quartermasters or the council members, and a unit's leader not
its groups'. Since no leader keeps a fund, a treasurer appointed by a leader gets the office's
access once someone who holds all of it confirms it (the system administrator), as a
secretary does. An invoice opens for the fund's readers; one withdrawn, for its treasurer only
(12 §21).

The **dues** and the **handovers** (increment 12c2, migration `20261218120000_dues`, 06 D122)
add no permission: they follow the funds'. The treasurer of the fund a plan is for keeps the
plan and its exemptions; the treasurer of a collector's fund records and cancels what was paid
there; a plan is read by its fund's readers, and its grid at a collector's place by that
fund's readers. An exemption's note is read only by the plan's fund's readers and the
collector's treasurer. A handover is sent by the giver's treasurer, received by the
receiver's, and cancelled by the giver's until then (12 §22). A member's **siblings**, which
the dues' siblings' amounts read (06 D123), are linked and taken out by whoever holds
`members.personal.write` over both members, and read with the member's personal data
(`members.personal.read`); a sibling the reader doesn't read (`members.read`) is only
counted.

The **stores** (increment 12d, migration `20261219120000_equipment`, 06 D124) follow the funds'
rule of level, and are not an office's option. As shipped, `equipment.read` is held by each
level's leader and equipment officer and by the deputy; `equipment.oversee` by the troop
leader, the deputy and the troop's equipment officer; `equipment.manage` by the three
equipment officers. Nobody else reads a store: not the secretaries, the treasurers or the
council members, and a unit's leader not its groups'. Since no leader keeps a store, an
equipment officer appointed by a leader gets the office's access once someone who holds all of
it confirms it (the system administrator), as a treasurer does. A borrower is shown by name and
membership code to the store's readers, never with a link to the member's file (12 §23).

A document uploaded for a **file field** of the form (increment 5b, 06 D81) is also
governed by that field's access rules, as the field's value would be: VIEW to see, open
or review it, EDIT to upload, replace or withdraw it, on top of the permissions above
(rules only narrow; a reader outside them gets "not found").

A document uploaded for a **record** (increment 5c, 06 D88): uploading, replacing or
withdrawing it also needs the record's own permission: `records.write` on the member for
a rank, degree, course, study, wood badge, leadership body membership, position outside
the troop or task; `appointments.manage` in the appointment's scope (its group, its unit
or the troop) for an appointment. As shipped: the registry officer and the troop
secretary for both, the troop leader for appointments only; the unit administrator
(no `records.write`) and the unit leader (no `documents.upload`) for neither. Opening and
reviewing it need only what any document needs.

The **lists of courses and studies** (increment 4e, 06 D96–D97): adding, renaming,
annotating or withdrawing an entry, including typing a new name while adding a session,
needs `records.write` for the whole troop (held at troop level). As shipped, that is the
registry officer and the troop secretary; since 12a `courses.write` for the whole troop is
enough, as the training leader holds. Reading the lists and each entry's page needs
`members.read` somewhere. The participants shown are only the members the reader may
read, filtered in the database by the same member scope as the member list.

## 7. Account lifecycle (Phase 4b)

Invitation by an administrator (`users.manage`) → one-time activation link (hashed token,
24 h, single use) → user sets a password. Password reset uses the same token mechanism.
Deactivation keeps the user and their audit trail, revokes sessions, and never touches
the linked `Member`. Login stays rate-limited and audited (built).

Built in increment 2: creating an account (optionally with a password, otherwise it can't
sign in yet), linking it to a member (since 12a it gives the access of the member's current
offices, 12 §16; nothing otherwise), deactivation (sessions
end at once; the roles are kept and apply again on reactivation), reactivation. Accounts
are never deleted (the database refuses). Usernames are stored lower-case, sign-in is
case-insensitive, and a deactivated account or one without a password is answered like a
wrong password.

Built in increment 3: the invitation and reset links as described above, issued from the
account's page and sent by hand (no email service yet), with the rules in the database;
issuing one is subject to the no-escalation rule of §5, and to reading the linked member's
personal data. Members also sign in with their member code, see their own record
(read-only), and change their own password (the current one is required; every session
ends). Details and reasons: [06-decisions.md](06-decisions.md) D28–D34.

## 8. Tests that will guard this

Unit and integration tests (against the scratch PostgreSQL) for: deny by default; unknown
permission rejected; GROUP scope can't read a member of another group even with a forged
id; UNIT scope loses a member after transfer; P/R/H columns absent from the view object
without the permission; `grantsAll` can't read health; health reads audited; list queries
never return out-of-scope rows; revoked role effective on the next request.

Built: `tests/access.test.ts` (the decision, case by case) and
`tests/integration/authorization.int.ts` (scenarios 8, 9 and 10 of the brief, former
members, protected permissions and the no-escalation rule, the database rules on users,
roles and grants, the shipped roles), since 12a `tests/office-options.test.ts` and
`tests/integration/offices.int.ts` (access following the appointment, the options), since
12a2 `tests/health-rules.test.ts` and `tests/integration/health-edits.int.ts` (who proposes
and who decides), since 12b1 `tests/letter-rules.test.ts` and
`tests/integration/letters.int.ts` (who reads and keeps each register, and its files), since 12b2 `tests/meeting-rules.test.ts`
and `tests/integration/meetings.int.ts` (who reads, writes and closes the minutes), since 12c1
`tests/fund-rules.test.ts` and `tests/integration/funds.int.ts` (who reads, keeps and audits
each fund, and its invoices), since 12c2 `tests/dues-rules.test.ts` and
`tests/integration/dues.int.ts` (who keeps, collects and reads the dues, and hands over), since
12d `tests/equipment-rules.test.ts` and `tests/integration/equipment.int.ts` (who reads and
keeps each store, its loans and its stocktakes), plus
`tests/integration/auth.int.ts` for sign-in.
Health-read auditing is tested with the health section (increment 4).
