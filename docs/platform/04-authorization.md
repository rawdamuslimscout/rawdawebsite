# 04 — Authorization: design for approval

**Status: authentication is built (NextAuth.js, Phase 4a); this authorization model is
approved (2026-12-07)** and lands in increment 2 with the `User` / role tables. Until then
every registry service already calls `authorize(actor, permission, scope)` with the scope
derived from stored data (`src/modules/registry/access.ts`); today's admins pass it as
system administrators (§6).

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

## 2. Permission catalog (defined in code)

| Area | Permissions |
|---|---|
| Dashboard and reports | `dashboard.view`, `reports.view`, `reports.export` |
| Member data by sensitivity | `members.read` (G), `members.personal.read` (P), `members.restricted.read` (R), `members.health.read` 🔒 (H); the same with `.write` |
| Member lifecycle | `members.create`, `members.archive`, `members.verify`, `members.export`, `members.export.health` 🔒 |
| Placement and appointments | `placement.manage` (unit/group memberships, transfers), `groups.manage`, `appointments.manage` |
| Records | `records.write` (ranks, degrees, courses, studies, wood badges, leadership bodies, tasks) |
| Documents | `documents.upload`, `documents.verify`, `documents.purge` (reading follows the class: identity documents need R, medical need H) |
| Applications (Join page) | `applications.read`, `applications.process` |
| Activities (later) | `activities.manage`, `attendance.record` |
| Configuration | `reference-data.manage`, `profile-config.edit`, `profile-config.publish`, `imports.run` |
| Administration | `users.manage`, `roles.manage`, `roles.grant.health` 🔒, `audit.read` |
| Public website content | `site.content` (the existing admin pages: news, events, structure, settings…) |

🔒 = protected (§5). `RolePermission.permission` stores these strings; the service rejects
any value not in the catalog, so a typo can't create a silent grant.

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

## 4. Evaluation

```
can(user, permission, target):
  user active and session valid (session version matches)        ← already built
  for each active RoleAssignment of the user (not revoked):
     role grants the permission (or grantsAll, except 🔒 permissions)
     and the assignment's scope covers the target (§3)
  → allowed if any assignment matches
```

* Lists and searches don't load everything and then filter: the repository builds a
  Prisma `where` from the user's scopes (`memberScopeWhere(user, permission)`), so data
  outside the scope never leaves the database.
* **Field-level projection**: a member is turned into a view object by
  `projectMember(member, grants)`, which **selects** only the column groups the user may
  read (P, R, H are separate tables or column sets). Hidden data is never fetched to be
  hidden by the UI.
* Grants are loaded once per request (React `cache`), so role changes apply on the next
  request; deactivation and password changes additionally bump `sessionVersion`, which
  signs the user out everywhere (built).

## 5. Protected health permissions

* `members.health.read/write`, `members.export.health` and `roles.grant.health` are
  **not** included by `grantsAll`. The default unit-leader and troop-secretary roles carry
  health *read* (the troop's answer to question 9); the grant of those roles is itself
  audited, and the rules below still apply. A system administrator can grant them (to others or
  to themselves), and that grant is a visible, audited act.
* They can't be added to a role by `roles.manage` alone: changing which roles contain a
  health permission requires `roles.grant.health`.
* Every health read (profile view with the health tab, medical document access, export)
  writes an audit entry: who, when, which member, and for exports the stated purpose.
* No report, list, search or dashboard statistic shows health values unless it is the
  dedicated health report behind `members.health.read`.

## 6. Default roles (seeded; editable except system flags)

| Role | Scope | Permissions (summary) |
|---|---|---|
| مدير النظام (system administrator) | ORGANIZATION | `grantsAll` (all except 🔒) |
| أمين السجل (registry officer) | ORGANIZATION | members G/P/R read+write, create, archive, verify, export; placement; appointments; records; documents upload/verify; imports; reference data |
| مسؤول وحدة (unit administrator) | UNIT | members G/P read+write in the unit, placement within the unit, records, documents upload, reports of the unit |
| قائد مجموعة (group leader) | GROUP | members G read, attendance (later) |
| قائد وحدة (unit leader) | UNIT | members G/P read in the unit, **health read 🔒 and emergency contacts** for the unit (question 9, 11), positions of the unit (create/edit/archive its own, question 3), placement and appointments in the unit |
| أمين سرّ الفوج (troop secretary) | ORGANIZATION | registry officer's permissions + **health read 🔒 and emergency contacts** for the troop, former members, `members.former.manage` |
| عميد الفوج (troop leader) | ORGANIZATION | everything except 🔒 unless granted; former members, `members.former.manage` |
| مسؤول صحي (health officer) | ORGANIZATION or UNIT | optional: members G read, health read+write 🔒, medical documents |
| محرّر الموقع (site editor) | ORGANIZATION | `site.content` only |
| مُطّلع (viewer) | any | `dashboard.view`, `members.read`, `reports.view` |

Today's admins become `User`s with the **same ids** (the audit trail and current sessions
stay valid) and get the system administrator role; no one loses access at the switch.

## 7. Account lifecycle (Phase 4b)

Invitation by an administrator (`users.manage`) → one-time activation link (hashed token,
24 h, single use) → user sets a password. Password reset uses the same token mechanism.
Deactivation keeps the user and their audit trail, revokes sessions, and never touches
the linked `Member`. Login stays rate-limited and audited (built).

## 8. Tests that will guard this

Unit and integration tests (against the scratch PostgreSQL) for: deny by default; unknown
permission rejected; GROUP scope can't read a member of another group even with a forged
id; UNIT scope loses a member after transfer; P/R/H columns absent from the view object
without the permission; `grantsAll` can't read health; health reads audited; list queries
never return out-of-scope rows; revoked role effective on the next request.
