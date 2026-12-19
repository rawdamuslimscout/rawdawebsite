# 03 — Configurable profile (form builder): design for approval

**Status: approved 2026-12-07; first version built in increment 4d** (migration
`20261209120000_profile_configuration`, decisions D61–D68 in [06](06-decisions.md)). Built
as below, except: core fields change only their required rule, accepted explicit answers
and help (§1's relabel / reorder / hide: **increment 13a**, D125, [13](13-form-builder-2.md)
§1, which renames and reorders them and hides 14 of them; default values and live
conditions: **increment 13b**, 13 §2; sections and fields per member category: **increment
13c**, 13 §3); a field's section is fixed at
creation; the conversion wizard (§6) and exports wait for exports; English labels are
stored, not yet shown. **File fields: increment 5b** (migrations
`20261209210000_field_type_file` and `20261209210100_file_fields`, decisions D78–D83),
as in §8 below.
Models: the "Configurable profile" block of [proposed-schema.prisma](proposed-schema.prisma)
(validated together with the rest).

## 1. What it may change, and what it may never change

The registry has two kinds of fields:

| | **CORE** fields | **CUSTOM** fields |
|---|---|---|
| Examples | full name, date of birth, phones, nationality, civil registry, health answers, unit/group placement, ranks… | anything the troop adds later: T-shirt size, school bus route, a new medical question |
| Stored in | typed columns and tables ([02](02-member-registry.md) §4) | `CustomFieldValue` (one typed value per member and field) |
| Builder may | relabel (Arabic/English), add help text, reorder within the section, make an optional field required, raise its sensitivity, hide it if it is not domain-required | everything in the left column, plus: create, choose a data type at creation, add/deactivate options, add conditions, archive |
| Builder may **never** | change the data type or the column it is bound to, delete it, make a `lockedRequired` field optional, lower its sensitivity below its floor, remove health restrictions | change the type once values exist (§6), reuse a key, delete an option or field that has values |

**Protected entities** are never editable through the builder, only through their own
screens and rules: `Member` identity, `UnitMembership`, `GroupMembership`,
`OfficialAssignment`, `Position`, records (ranks, degrees, courses, studies, wood badges,
leadership bodies), documents, users and roles. The builder controls how the profile
*looks and what it asks*; it can't change the placement or history rules.

**Health is pinned**: every field of the health section has `sensitivityFloor = HEALTH`.
A form administrator can't lower it, can't move health fields to another section, and
can't grant access to them; access is controlled only by the health permissions
([04](04-authorization.md) §5).

## 2. Data model

| Table | Role |
|---|---|
| `ProfileSchemaVersion` | One configuration snapshot: DRAFT → PUBLISHED → SUPERSEDED. At most one DRAFT and one PUBLISHED (partial unique index). |
| `ProfileSection` / `SectionVersion` | Stable section identity (`key`, `isCore` for the eight official sections) / its label, description, order, enabled flag in one version. |
| `FieldDefinition` / `FieldVersion` | Stable field identity (`key`, source, data type, core binding, sensitivity floor, locked-required) / its presentation and rules in one version (label, help, section, order, enabled, required, allow unknown / not applicable, limits, sensitivity, exportable). |
| `FieldOption` / `OptionVersion` | Stable option identity (`key`) / label, order, active flag per version. |
| `FieldCondition` | "Show this field only when…" rules, per version (§5). |
| `FieldAccessRule` | Optional per-field role allow-list, per version (§7). |
| `CustomFieldValue` (+ `…Option`) | The member's value for a custom field: one row per member and field, exactly one typed column used (CHECK), multi-select through a join table to `FieldOption`. |

Values are keyed by the **stable** field and option identities, not by version, so
publishing a new configuration never rewrites or copies member data.

## 3. Keys

* `^[a-z][a-z0-9_]{1,62}$`, e.g. `health.blood_type`, `custom.tshirt_size` (dot separates
  section prefix). Core fields ship with fixed keys; custom keys get the `custom.` prefix.
* Immutable once created; never reused, even after archiving.
* Imports, exports, reports and the API map columns by key, so relabelling a field never
  breaks a saved import mapping or report.

## 4. Draft → preview → validate → impact → publish

1. **Draft**: "Edit configuration" copies the published version into a new DRAFT (only
   one exists; a second editor works on the same draft, and every change is audited).
2. **Preview**: the profile and registration forms render from the draft, for a sample
   member or an empty form, without saving anything.
3. **Validate** (publish is blocked until clean):
   * keys valid and unique; every enabled field is in an enabled section;
   * conditions: target and source exist and are enabled in the draft, the operator suits
     the source's type, the referenced option belongs to the source field, no cycles
     (graph check), a required field with a condition is required only when shown;
   * select fields have at least one active option; number/length limits consistent;
   * every protected rule of §1 holds (computed against `FieldDefinition`, not trusted from
     the client).
4. **Impact analysis** (shown before publishing, computed on real data):
   * members whose completion changes (newly missing required fields per section);
   * verified sections that would need re-review (only if a required rule tightens);
   * values hidden by disabled fields, deactivated options or new conditions (they stay
     stored, §6);
   * saved import mappings, reports and exports that reference archived fields.
5. **Publish** (permission `profile-config.publish`, separate from editing): one
   transaction marks the old version SUPERSEDED, the draft PUBLISHED, and writes an audit
   entry with the impact summary. Section verifications keep the version they were done
   against, so "verified under v3" remains true after v4 is published.

## 5. Conditions

* A field is shown when **all** its conditions hold (AND). OR is expressed by `IN` with
  several options. No formulas or scripting.
* Operators: `EQUALS`, `NOT_EQUALS`, `IN` (select options), `IS_ANSWERED`, `IS_YES`, `IS_NO`
  (for `ANSWER` fields such as «هل تعمل حاليًا؟»).
* A field may depend on fields in the same or an earlier section only, which keeps forms
  linear and cycles impossible in practice (validated anyway).
* Built-in examples, shipped as core conditions: employer fields ← `isEmployed IS_YES`;
  each «…Details» medical field ← its question `IS_YES`; «nationality other» ← nationality
  `EQUALS other`; «previous troop name» ← troop `EQUALS other`.
* The server evaluates the same conditions when saving: a hidden field is not required,
  and values submitted for hidden fields are ignored (never trusted from the client).

## 6. Changing a field safely

| Change | Effect on stored values |
|---|---|
| Label, help, order, section (non-health) | None. |
| Optional → required | Impact analysis lists affected members; nothing is changed or invented. |
| Required → optional | Allowed unless `lockedRequired`. |
| Disable / archive a field | Values kept, hidden from forms, still visible to the registry officer under "archived fields" and in the audit log. |
| Add option | None. |
| Deactivate option | Existing selections kept and displayed as «(قديم)»; not offered for new answers. |
| Delete option / field with values | Not possible (FK `Restrict`). |
| **Change data type** | **Never in place.** A conversion wizard creates a *new* field with the new type, converts values one by one with a preview (e.g. text → date: "12/3/2015" converts, "صيف 2015" doesn't), writes converted values to the new field, leaves every original value in the archived old field, and lists unconvertible values for manual handling. Nothing is silently reinterpreted. |

The type conversion was built as increment 13d (2026-12-19; [13](13-form-builder-2.md) §4.1).
It works in two steps:
1. In a draft, the new field takes the old one's place and the old one is disabled.
2. Once published, a person moves the values, after a preview. A value already in the new
   field is never replaced, and moves happen only for members whose old value that person
   may read.

Files and health fields don't change type.
## 7. Field permissions

Effective access to a field = **sensitivity permission AND (no access rules OR the user
holds an allowed role)**, evaluated on the server when building the member view and when
saving. Field rules can only narrow access, never widen it.

* Sensitivity: GENERAL / PERSONAL / RESTRICTED / HEALTH map to the permissions of
  [04](04-authorization.md) §2. A field's sensitivity can be raised above its floor and
  lowered back to the floor, never below it.
* Changing access rules or sensitivity of RESTRICTED or HEALTH fields needs
  `roles.manage` (a system administrator), not just `profile-config.edit`.
* `isExportable = false` keeps a field out of exports and report downloads regardless of
  role.

## 8. Rendering and validation

* Server components render the published version; the client gets only the fields the
  user may see (values of hidden-by-permission fields are never sent).
* A zod schema is built from the configuration at runtime and used on both sides; the
  server's check is authoritative and also re-checks domain rules of core fields.
* Typed storage per data type: text, number (Decimal), date, datetime, `Answer`, options
  (join table), file (a `MemberDocument` in the private bucket).

*Increment 5b (06 D79–D83):* a **file field** has a document category chosen at creation
and fixed (any but the identity bundle; medical only in the health section), a
sensitivity at least its category's class (never general), no explicit answers, and is
never a condition's source. It holds the member's current documents uploaded for it on
the documents page, not a value; its section shows their state and dates, never a title
or file name. It is complete with a current document that isn't rejected, and its
section is verified only once its documents are reviewed (a required one verified). The
form's identity PDF is the core file field `member.identityDocument`; a draft made
before a core field was added can't be published until the builder adds it.

## 9. Out of scope for the first version

Repeating groups of custom fields (e.g. a custom multi-row section), calculated fields,
per-unit form variants, and public (unauthenticated) forms built with the builder. The
Join page keeps its own form until the applications module (Phase 7) maps it to fields.
