# 02 — Member registry: design for approval

**Status: approved 2026-12-07** with the troop's answers ([06-decisions.md](06-decisions.md)).
Increment 1 (organization core) is built: migration `20261207120000_registry_org_core`
and `src/modules/registry`. Everything below is
grounded in the official eight-section form and your briefs; where the form is silent, the
design leaves the rule configurable or lists it as a question instead of inventing it.

Artifacts behind this document:

* [proposed-schema.prisma](proposed-schema.prisma): the complete proposed schema (62 new
  tables). **Validated**: `prisma validate` passes on the current schema plus this file,
  and `prisma migrate diff` shows the change is **purely additive** (no DROP, ALTER or
  RENAME; the only statement on an existing table is a new unique index on `OrgNode(id, kind)`).
* [proposed-integrity.sql](proposed-integrity.sql): the database rules Prisma can't express.
* [proposed-integrity-scenarios.sql](proposed-integrity-scenarios.sql): 31 raw-SQL attacks
  on those rules; **all pass** on PostgreSQL 13 (run 2026-12-06 on a scratch database).

Contents: [1 Domain model](#1-domain-model) · [2 ERD](#2-entity-relationship-diagrams) ·
[3 Prisma schema](#3-proposed-prisma-schema) · [4 Field mapping](#4-field-by-field-mapping-of-the-official-form) ·
[5 Entities](#5-normalized-entities-and-relationships) · [6 Permissions](#6-permissions-matrix-for-sensitive-information) ·
[7 Documents](#7-document-storage-design) · [8 History](#8-historical-record-strategy) ·
[9 Completion & verification](#9-profile-completion-and-verification-workflow) ·
[10 Import](#10-migration-and-import-plan) · [11 Open rules](#11-unresolved-business-rules)

---

## 1. Domain model

Four separate axes describe a person, and none is stored inside another:

| Axis | Entities | Question it answers |
|---|---|---|
| **Identity** | `Member` + 1:1 `MemberFamily`, `MemberHealthProfile` | Who is this person? |
| **Account** | `User` (optional, at most one per member) | Can they sign in? |
| **Placement** | `UnitMembership` → `GroupMembership` → `OfficialAssignment` | Where do they belong in the troop now, and where did they belong before? |
| **Record** | ranks, degrees, courses, studies, wood badges, leadership bodies, external positions, tasks, stage history, status histories | What have they attained and done? |

The system role a user holds (what they may do in the software) is a fifth, unrelated axis
([04-authorization.md](04-authorization.md)). Holding «قائد فرقة» never grants a permission
by itself.

### Placement rules (enforced by the database, not only by the UI)

1. A member has **at most one current unit membership**. A unit is an existing `OrgNode`
   of kind `unit` (the same rows the public site shows); a composite foreign key
   `(unitId, 'unit') → OrgNode(id, kind)` makes it impossible to place a member in a troop,
   council or other node, and blocks turning a unit with members into another kind.
2. A member can hold **any number of current group memberships, all in groups of their
   current unit**. A group membership hangs from the unit membership it belongs to; two
   composite foreign keys make "group of another unit" and "someone else's unit
   membership" unrepresentable.
3. An **official assignment never creates a membership**. Its position has a level:
   * `GROUP` positions (سادوس / عريف طليعة / رائد رهط…) require a current group membership,
   * `UNIT` positions (أكيلا / قائد فرقة، معاون، مساعد، أمين تجهيزات فرقة) require the current unit membership,
   * `TROOP` positions (عميد فوج، نائب عميد، قائد تدريب فوج، أمين سر فوج) require neither.

   The level is copied from the position under a `(positionId, level)` foreign key, so an
   assignment can't claim a different level than its position.
4. Several assignments are allowed (different positions; the same person in different
   groups). The same position twice for the same member and anchor is rejected.
   Per-position limits (`Position.maxHolders`, e.g. one أكيلا per unit) are configuration
   (confirmed by the troop and seeded), enforced by the service and again by the database
   under a lock, so simultaneous appointments can't exceed them.
5. Ending follows the hierarchy: assignments end before their membership, group
   memberships before their unit membership. A **transfer** to another unit is one
   transaction that ends the assignments, the group memberships and the unit membership
   (keeping all of them as history) and opens the new unit membership. The new unit's
   groups are then chosen explicitly; nothing is copied automatically.
6. Ranks (attained) ≠ assignments (current tasks) ≠ degrees (curriculum awards); courses ≠
   studies; leadership-body memberships ≠ group memberships. Each has its own table.
7. Three statuses never mix: **account** (`User.isActive`), **membership**
   (`Member.membershipStatus`), **scouting activity** (`Member.activityStatus`: ناشط /
   غير ناشط / مسافر). None of them deletes or ends anything by itself.

### Member lifecycle

```
registration (form, import or approved application)
   → Member [registryStatus DRAFT, membershipStatus ACTIVE]
   → placed in a unit, then groups → assignments over time
   → data completed section by section → PENDING_REVIEW → sections verified → VERIFIED
   → transfers / status changes / end of membership: periods closed, never deleted
   → ARCHIVED registry record (left the troop): still searchable by authorised staff
```

---

## 2. Entity-relationship diagrams

### 2a. Placement, appointments, accounts

```mermaid
erDiagram
    OrgNode ||--o{ OrgNode : "parent of"
    OrgNode ||--o{ UnitMembership : "unit (kind=unit)"
    OrgNode ||--o{ ScoutGroup : "unit (kind=unit)"
    GroupType ||--o{ ScoutGroup : classifies
    Member ||--o{ UnitMembership : "one current, many past"
    UnitMembership ||--o{ GroupMembership : "periods inside it"
    ScoutGroup ||--o{ GroupMembership : "members"
    Member ||--o{ GroupMembership : ""
    Position ||--o{ OfficialAssignment : "level GROUP/UNIT/TROOP"
    GroupMembership ||--o{ OfficialAssignment : "anchors GROUP positions"
    UnitMembership ||--o{ OfficialAssignment : "anchors UNIT positions"
    Member ||--o{ OfficialAssignment : ""
    MemberDocument ||--o{ OfficialAssignment : "appointment letter"
    Member ||--o| User : "optional account"
    User ||--o{ RoleAssignment : "system roles"
    Role ||--o{ RoleAssignment : ""
    Role ||--o{ RolePermission : ""
    OrgNode ||--o{ RoleAssignment : "unit scope"
    ScoutGroup ||--o{ RoleAssignment : "group scope"
```

### 2b. Profile sections, records and documents

```mermaid
erDiagram
    Member ||--o| MemberFamily : "section 1"
    Member ||--o{ EmergencyContact : "section 5"
    Member ||--o| MemberHealthProfile : "section 5 (HEALTH)"
    Member ||--o{ MemberAddress : "section 3, one current"
    Governorate ||--o{ MemberAddress : ""
    Member ||--o{ MemberEducation : "section 2"
    Member ||--o{ MemberEmployment : "section 4"
    Member ||--o{ MemberLanguage : "section 8"
    Member ||--o{ MemberHobby : "section 8"
    Nationality ||--o{ Member : ""
    Troop ||--o{ Member : "previous troop"
    Member ||--o{ MemberStageRecord : "stage history"
    StageDefinition ||--o{ MemberStageRecord : ""
    Member ||--o{ RankRecord : "official ranks"
    Rank ||--o{ RankRecord : ""
    StageDefinition ||--o{ Rank : "one stage per rank (4e)"
    Member ||--o{ DegreeRecord : "degrees"
    DegreeType ||--o{ DegreeRecord : ""
    ScoutingCourseType ||--o{ ScoutingCourse : "held year after year (4e)"
    ScoutingCourse ||--o{ CourseParticipation : "one course, many members"
    Member ||--o{ CourseParticipation : ""
    LeadershipStudyType ||--o{ LeadershipStudy : "held year after year (4e)"
    LeadershipStudy ||--o{ StudyParticipation : "track: commissionate / general / federation"
    Member ||--o{ StudyParticipation : ""
    Member ||--o{ WoodBadgeQualification : "many levels"
    StudyParticipation ||--o{ WoodBadgeQualification : "earned through"
    LeadershipBody ||--o{ LeadershipMembership : ""
    Member ||--o{ LeadershipMembership : "current + previous"
    Member ||--o{ ExternalPosition : "commissionate posts"
    Member ||--o{ ScoutingTask : "tasks"
    Member ||--o{ MemberDocument : "private files"
    MemberDocument ||--o{ RankRecord : "evidence"
    MemberDocument ||--o{ DegreeRecord : "evidence"
    Member ||--o{ ActivityStatusChange : "append-only"
    Member ||--o{ MembershipStatusChange : "append-only"
    Member ||--o{ SectionVerification : "per section"
    Member ||--o{ MemberFieldResponse : "unknown / not applicable"
    Member ||--o{ CustomFieldValue : "form-builder fields"
```

---

## 3. Proposed Prisma schema

See [proposed-schema.prisma](proposed-schema.prisma); every model carries comments on its
purpose and rules. Notable decisions:

| Decision | Why |
|---|---|
| Units stay in `OrgNode` (no new `Unit` table); "must be a unit" via composite FK on `(id, kind)` | One source of truth: the public schedule, structure page and registry read the same unit rows. The FK is enforced by PostgreSQL, unlike an application check. |
| Group membership references `(unitMembershipId, memberId, unitId)` and `(groupId, unitId)` | Makes cross-unit group membership structurally impossible, and keeps every group period tied to the unit period it happened in (accurate history across transfers). |
| Separate small tables per reference list (nationality, governorate, rank, degree type…) | Real foreign keys and list-specific attributes (rank level, stage gender, position level) instead of one generic lookup table whose foreign keys can't tell lists apart. |
| Phones stored twice: as entered and normalized E.164 | "Validation without removing leading zeros", "separate normalization and display" (§4). Matching and duplicate detection use E.164; display uses what was entered. |
| `Answer` enum (YES / NO / UNKNOWN / NOT_PROVIDED), default NOT_PROVIDED | An unanswered medical question is never stored as "no". |
| Only `fullName` is NOT NULL on `Member` | Imports and drafts must be storable; "required" is enforced by completeness and verification (§9), never by inventing placeholder values. |
| Current status columns + append-only history tables | Fast reports on current state; the history tables can't be edited (trigger). |
| `Json` used only for import configuration and raw imported rows | Member data is always relational and typed. |

Rollout is **not one migration**: each implementation phase adds only the tables it uses
(identity first, then reference data and members, then placement, then sections…), each
with its own tests.

---

## 4. Field-by-field mapping of the official form

Legend: **Form req.** = required on the official form. **DB** = column nullability (✱ = NOT
NULL). **Class** = sensitivity class (§6): G general, P personal, R restricted, H health.

### Section 1 — المعلومات الشخصية

| Form field | Form req. | Stored in | DB | Class | Notes |
|---|---|---|---|---|---|
| الاسم الكامل بالعربية | yes | `Member.fullName` | ✱ | G | As written; Arabic text NFC-normalized; a search key without diacritics/tatweel is derived for matching. |
| رقم الهاتف الشخصي | yes | `Member.personalPhone` + `personalPhoneE164` + `personalPhoneSource` | null | P | Source = OWN / FATHER / MOTHER / NONE: the form allows a parent's number, and the source keeps the distinction explicit. |
| البريد الإلكتروني | yes | `Member.email` | null | P | Validated format; not assumed unique (siblings share parents' emails). |
| رقم هاتف الأب | yes | `MemberFamily.fatherPhone` (+E164) | null | P | |
| اسم الأم الثلاثي قبل الزواج | yes | `MemberFamily.motherMaidenName` | null | P | |
| رقم هاتف الأم | yes | `MemberFamily.motherPhone` (+E164) | null | P | |
| تاريخ الولادة | yes | `Member.dateOfBirth` (date) | null | P | Age group (not the date) can be shown to general readers. |
| مكان الولادة | yes | `Member.placeOfBirth` | null | P | |
| الجنسية (لبناني، سوري، فلسطيني، أخرى) | yes | `Member.nationalityId` → `Nationality` + `nationalityOther` | null | R | "Other" requires the free-text name. List is configurable. |
| رقم السجل | yes | `Member.civilRegistryNumber` | null | R | **Not unique** (unique only together with the place, and not even then guaranteed); indexed for duplicate detection. |
| محل السجل | yes | `Member.civilRegistryPlace` | null | R | |
| الوضع العائلي (أعزب، متأهل، مطلق، أرمل) | yes | `Member.maritalStatus` | null | P | Enum. |
| الجنس | yes | `Member.gender` | null | G | Needed for unit placement (units are single-gender); the system does **not** enforce gender ↔ unit (not confirmed). |
| ملف PDF: الهوية + إخراج القيد الفردي + الإقامة | yes | `MemberDocument` category `IDENTITY_BUNDLE`, class RESTRICTED | — | R | One PDF as the form asks; `expiresOn` for residence permits; verification status/by/at. *Increment 5b: the core file field `member.identityDocument`, required as the form marks it, in force once the first draft after the deploy is published (06 D80).* |

### Section 2 — الوضع العلمي والأكاديمي

| Form field | Stored in | Class | Notes |
|---|---|---|---|
| اسم المؤسسة التعليمية | `MemberEducation.institutionName` | P | One row per institution/period; rows are added, never overwritten. |
| نوع المؤسسة | `institutionTypeId` → `InstitutionType` (مدرسة، ثانوية، جامعة، معهد مهني، أخرى) | P | |
| المستوى / الصف الحالي | `currentLevel` | P | |
| الاختصاص | `specialization` | P | |
| أعلى شهادة / الشهادة | `qualificationTypeId` → `QualificationType` (ثانوية عامة، شهادة فنية، إجازة جامعية، دبلوم، ماستر، أخرى) | P | `QualificationType.rank` lets the system **derive** the highest qualification. *Increment 4a: no ranking until the troop orders the list (06 D43).* |
| حالة التخرج / تاريخ التخرج / تاريخ البدء | `graduationStatus`, `graduationDate`, `startDate` | P | Values accepted with question 8: studying, graduated, discontinued. |
| ملاحظات | `notes` | P | |
| (current vs previous) | `isCurrent` | P | |

### Section 3 — بيانات السكن

| Form field | Stored in | Class | Notes |
|---|---|---|---|
| المحافظة | `MemberAddress.governorateId` → `Governorate` (8 governorates; configurable, not North-only) | P | Reports by governorate use this. |
| المنطقة / القضاء، الحي، الشارع، البناية، الطابق | `district`, `neighborhood`, `street`, `building`, `floor` | P | Free text now; can become reference data later without losing values. |
| هاتف المنزل الأرضي | `landline` (+E164) | P | |
| نوع العنوان، عنوان حالي، تاريخ البدء/الانتهاء | `addressType`, `isCurrent` (one current per member, partial unique index), `startDate`, `endDate` | P | Moving house adds a row and closes the previous one. |

### Section 4 — الوضع المهني

| Form field | Stored in | Class | Notes |
|---|---|---|---|
| هل تعمل حاليًا؟ | `Member.isEmployed` (`Answer`) | P | **Resolves the form's contradiction**: employer fields are required only when the answer is YES (conditional rule), never for students or unemployed members. |
| اسم المؤسسة، عنوانها، هاتفها | `MemberEmployment.employerName`, `employerAddress`, `employerPhone` | P | One row per job; history kept. |
| المسمّى الوظيفي (إداري، محاسب، سكرتير، فني، IT، عامل، مشرف، مدرب، مبيعات، حارس، سائق، مربية، معلم، أخرى) | `jobTitleId` → `JobTitle` + `jobTitleOther` | P | |
| فئة الوظيفة، الوضع الوظيفي | `jobCategory`, `employmentType` | P | Meaning/values to confirm. |
| تاريخ بدء العمل | `startDate` (`endDate` when it ends) | P | |
| دوام العمل | `scheduleStart` / `scheduleEnd` (time) and/or `scheduleNote` | P | Both structured and free description, as the brief asks. |
| أيام العمل (multi) | `workdays Weekday[]` | P | Fixed set of seven days. |

### Section 5 — الوضع الصحي

| Form field | Stored in | Class |
|---|---|---|
| فئة الدم | `MemberHealthProfile.bloodType` (8 types + UNKNOWN; NULL = not provided) | H |
| اللقاح الثلاثي، شلل الأطفال، لقاحات الأمراض المعدية الأخرى | `tripleVaccine`, `polioVaccine`, `otherVaccines` (`Answer`) | H |
| أمراض مزمنة / نظارات طبية / عمليات جراحية / أدوية بشكل دائم / حساسية من أدوية (+ التفاصيل) | `chronicDiseases`, `medicalGlasses`, `surgery`, `regularMedication`, `medicationAllergies` (`Answer`) + `…Details` (required when YES) | H |
| جهة اتصال في حالات الطوارئ | `EmergencyContact` rows (name, relationship, phone, alternative phone, notes; several allowed) | P by default — **question 11** |

Health rules: the profile is a separate table readable only with `members.health.read`;
it never appears in lists, search results or general reports; every read is written to the
audit log; health exports need their own permission and a stated purpose; medical
documents are class HEALTH; health fields are never used for statistics beyond what an
authorised health report explicitly needs; retention per **question 10**.

### Section 6 — المعلومات الكشفية

| Form field | Stored in | Class | Notes |
|---|---|---|---|
| تاريخ أول انتساب للحركة الكشفية | `Member.firstScoutingDate` | G | Separate from the next one. |
| تاريخ الانتساب لجمعية الكشاف المسلم | `Member.associationJoinDate` | G | |
| الفوج السابق / الأصلي (14 options) | `Member.previousTroopId` → `Troop` (+ `previousTroopOther`) | G | Historical reference only: `Troop.orgNodeId` links «فوج روضة الفيحاء» to our structure, but **no unit placement is ever derived** from it. "لم أنتمِ" = `Troop.isNone`; "غير مذكور" = `isOther` + free text. *Increment 4b: as proposed (06 D47).* |
| المرحلة الكشفية الحالية (زهرات، أشبال، مرشدات، كشافة، متقدم إناث/ذكور، دليلات، جوالة، موسيقى، قيادة، أخرى) | `MemberStageRecord` (history; one current) → `StageDefinition` | G | Configurable list with optional gender and optional link to the public stage page. Default suggestion from the unit's stage, never forced (question 4). *Increment 4b: question 4 answered "derived from the unit": no stage record is stored; the scouting page shows the unit's stage (06 D46).* |
| المجموعة / الوحدة الحالية | `UnitMembership` + `GroupMembership` | G | The placement model of §1. |
| الرتبة الأخيرة المكرّس بها رسميًا (6 levels) | `RankRecord` → `Rank` (+ stage, date, certification ref, document, verification) | G | Attained, not assigned; the current rank is the latest record. *Increment 4b: each rank its own record, which keeps its rank (database): the history is never overwritten; the latest by date is «الرتبة الأخيرة» (confirmed by the troop); verification with 4c, the document with increment 5 (06 D48, D52). Increment 4e: each rank its own entry of one stage, 18 in all (بالو and باغيرا are the cubs'; معاون قائد and مساعد قائد exist for the scouts and for the rovers); a record takes its rank's stage (database); the six combined ranks of 4b are kept, inactive (06 D93, D94).* |
| المهمة الكشفية القيادية الحالية (9 options) | `OfficialAssignment` with a `LEADERSHIP` `Position` | G | No separate text field. Position levels in §5 table, to confirm. |
| مهمة إدارية (أمين سر فوج، أمين تجهيزات فرقة، أمين صندوق، …) | troop-internal: `OfficialAssignment` with an `ADMINISTRATIVE` `Position`; commissionate-level (e.g. «أمين العلاقات العامة في مجلس المفوضية»): `ExternalPosition` | G | Same lifecycle and history as leadership assignments. |
| الدرجات الكشفية مع المرحلة وتاريخ البراءة | `DegreeRecord` → `DegreeType` (ناعم الظفر، نجم أول، نجم ثاني، المبتدئ، الثانية، الأولى، إعداد، تدريب، خدمة عامة) | G | Multiple per member; certificate ref, issuer, document, verification. *Increment 4b: `DegreeType` has no stage (the form doesn't say which degree belongs to which stage); the record has its own stage (06 D48).* |
| الدورات (فوج / مفوضية / مفوضية عامة) | `ScoutingCourse` (reusable: one row per course run) + `CourseParticipation` | G | "Who attended the same course" is one query. *Increment 4b: as proposed, plus a certificate reference; levels فوج / مفوضية / مفوضية عامة / غير ذلك; course details edited at troop level only (06 D49). Increment 4e: each course is a session of a named list (`ScoutingCourseType`), held in a year; the list is kept by troop-level records staff; «الدورات والدراسات» shows every session of a course by year, with its participants (06 D95–D97).* |
| شهادات الدراسات والدرجات (PDF) | `MemberDocument` (SCOUTING_DEGREE, LEADERSHIP_DEGREE, TRAINING_CERTIFICATE, STUDY_CERTIFICATE, OTHER_OFFICIAL), linked from the record it proves | P (CONFIDENTIAL) | Several allowed; verification per document. |
| المهام التي كُلّفت بها | `ScoutingTask` | G | Never overwritten; later linkable to activities. |
| هل أنت ناشط كشفيًا حاليًا؟ | `Member.activityStatus` + `ActivityStatusChange` (append-only) | G | Does not affect account access or memberships. |

### Section 7 — معلومات قيادية

| Form field | Stored in | Class | Notes |
|---|---|---|---|
| العضوية الحالية (multi; 6 bodies + "لا يوجد") | `LeadershipMembership` (`isCurrent = true`) → `LeadershipBody` (level, optional link to our council node) | G | "لا يوجد" stores **no row**; when needed as an explicit answer it is a `MemberFieldResponse` (§9). |
| العضوية السابقة (multi) | `LeadershipMembership` (`isCurrent = false`) | G | Explicit flag because imported history often has no end date. |
| الدراسات القيادية (مفوضية / مفوضية عامة) | `LeadershipStudy` (track COMMISSIONATE / GENERAL_COMMISSIONATE) + `StudyParticipation` | G | Separate from courses. *Increment 4e: each study is a session of a named list (`LeadershipStudyType`, track fixed with the entry), held in a year, as for courses (06 D95–D97).* |
| دراسات اتحاد كشاف لبنان | `LeadershipStudy` track FEDERATION (+ `trainerQualification`) | G | Same shape, tracked and reported separately by track. *Increment 4e: the same list, its entries of track FEDERATION.* |
| الشارات الخشبية (multi; 6 levels + "لا أملك") | `WoodBadgeQualification` → `WoodBadgeLevel` (+ date, issuer, related study, document, verification) | G | One row per level held; "لا أملك" = no row. |
| مناصب سابقة في المفوضية | `ExternalPosition` (title, level, dates, appointing authority, description, document) | G | |

*Increment 4b:* leadership bodies carry no level and no link to our council node (the
form gives neither); memberships add a scope (e.g. مفوضية الشمال); wood badges may name
one of the same member's studies (composite foreign key); `ExternalPosition` also holds
commissionate-level administrative roles of section 6 (06 D46, D50).

### Section 8 — معلومات عامة

| Form field | Stored in | Class |
|---|---|---|
| اللغات (العربية، الإنكليزية، الفرنسية، أخرى) | `MemberLanguage` → `Language` (+ `customName` for other; optional proficiency, not required) | G |
| الهوايات (12 examples + أخرى) | `MemberHobby` → `Hobby` or `customName`, + notes | G |

*Increment 4b:* "other" languages and hobbies are stored by name (`customName`, no list
entry); proficiency is not stored (the form doesn't ask); each hobby may carry a note;
unticking keeps the row, marked removed (06 D51).

### Reference data seeded from the form

Nationalities (4) · marital statuses (enum, 4) · governorates (8) · institution types (5) ·
qualification types (6) · job titles (14) · weekdays (7) · blood types (9) · troops (14) ·
stages (11) · ranks (18, one per name and stage; 4e) · leadership assignment positions (8 + other) · administrative
positions (examples, 4) · degree types (9) · leadership bodies (6) · wood badge levels (6) ·
languages (3 + other) · hobbies (12). All editable in the admin (labels in Arabic and
English, order, active flag); a used entry is deactivated, never deleted.

---

## 5. Normalized entities and relationships

| Group | Entities | Cardinality and ownership |
|---|---|---|
| Identity | `Member`; `MemberFamily` 1:1; `MemberHealthProfile` 1:1 | Family and health split out so they can be restricted, audited and purged separately. |
| Account | `User` 0..1 per member; `PasswordToken`; `Role`, `RolePermission`, `RoleAssignment` | Deactivating a user never touches `Member`. |
| Contact & background | `EmergencyContact` *, `MemberAddress` * (one current), `MemberEducation` *, `MemberEmployment` *, `MemberLanguage` *, `MemberHobby` * | All with history (rows, not overwrites). |
| Placement | `UnitMembership` *, `ScoutGroup`, `GroupType`, `GroupMembership` *, `Position`, `OfficialAssignment` * | §1 rules; database-enforced. |
| Scouting record | `MemberStageRecord`, `RankRecord`, `DegreeRecord`, `ScoutingCourse` + `CourseParticipation`, `LeadershipStudy` + `StudyParticipation`, `WoodBadgeQualification`, `LeadershipMembership`, `ExternalPosition`, `ScoutingTask` | Courses and studies are shared events with per-member participations. |
| Status | `ActivityStatusChange`, `MembershipStatusChange` | Append-only. |
| Evidence | `MemberDocument` (private) referenced by records | A record's document must belong to the same member (trigger). |
| Quality | `MemberFieldResponse`, `SectionVerification`, `ImportBatch`, `ImportRow` | §9, §10. |
| Configuration | `ProfileSchemaVersion`, `ProfileSection`, `SectionVersion`, `FieldDefinition`, `FieldVersion`, `FieldOption`, `OptionVersion`, `FieldCondition`, `FieldAccessRule`, `CustomFieldValue`, `CustomFieldValueOption` | [03-form-builder.md](03-form-builder.md). |

Entities deliberately **not** created (no independent lifecycle): a separate `MemberContact`
table (the form has exactly one personal phone and email, kept on `Member`); a `Guardian`
table (the form records the father's and mother's phones; a legal guardian who is not a
parent is an open question); separate tables for "previous" vs "current" leadership
memberships (one table, `isCurrent` flag); a generic "achievement" table (ranks, degrees and
wood badges must stay distinct).

---

## 6. Permissions matrix for sensitive information

Sensitivity classes, each tied to a permission. Field-level configuration may **raise** a
field's class, never lower it below its built-in floor ([03](03-form-builder.md) §8).

| Class | Data | Read permission | Write permission |
|---|---|---|---|
| **G** general | name, registry number, photo, gender, age group, unit/groups/assignments, stage, ranks, degrees, courses, studies, wood badges, leadership bodies, tasks, activity status, languages, hobbies | `members.read` | `members.write` (records: `records.write`) |
| **P** personal | phones, email, family, date and place of birth, marital status, addresses, education, employment, emergency contacts, certificates | `members.personal.read` | `members.personal.write` |
| **R** restricted | nationality, civil registry number and place, identity documents | `members.restricted.read` | `members.restricted.write` |
| **H** health | health profile, medical documents | `members.health.read` (audited on every read); since 14b `members.read`, still audited (06 D132) | `members.health.write`; since 12a2 the unit secretary's proposals, once approved (12 §17); since 14b `members.personal.write`, and no proposals |

Default roles (illustrative; configurable except where marked 🔒):

| | System admin | Registry officer | Unit admin (unit scope) | Group leader (group scope) | Health officer | Viewer |
|---|---|---|---|---|---|---|
| G | ✔ all | ✔ all | ✔ own unit | ✔ own group | ✔ | ✔ (scope) |
| P | ✔ | ✔ | ✔ own unit | — | contacts only | — |
| R | ✔ | ✔ | — | — | — | — |
| H 🔒 | grant only | — | — | — | ✔ (scope) | — |
| Verify sections / documents | ✔ | ✔ | own unit (G/P) | — | health section | — |
| Export | ✔ | G/P/R | G/P own unit | — | H with purpose | — |

🔒 Health permissions can only be granted by a system administrator, are never part of
the "registry officer" role, and every health read, edit, export or medical-document access
is audited (who, when, which member, purpose for exports). **Decided (questions 9, 11):**
the unit leader (own unit) and the troop secretary read health data and emergency contacts.
**Since 14b (06 D132, D134), by the user's choice**, health is not protected: it is read by
whoever reads the member's file and written by whoever edits their personal data; nothing
is verified, and health is never exported. The tables above are the original design.

---

## 7. Document storage design

* **Where:** Cloudflare R2 **private** bucket (`R2_PRIVATE_BUCKET`, built in this phase).
  PostgreSQL stores only metadata (`MemberDocument`): category, classification, owner,
  object key, original name, MIME type, size, SHA-256, issue/expiry dates, verification
  (status, by, at, note), uploader and time, `supersededAt` when a newer scan replaces it.
* **Key layout:** `members/<memberId>/<uuid>.<ext>`: server-generated; no user input in
  keys. Never a public URL.
* **Accepted files:** PDF, JPEG, PNG, WebP, validated by magic bytes, ≤ 10 MB per file
  (decided, question 16). Identity bundles are often larger than Vercel's 4.5 MB request limit, so large
  files go **directly from the browser to R2** with a presigned PUT (5-minute expiry,
  fixed content type, `incoming/` prefix). A server "finalize" step then checks size and
  signature (ranged read), copies the object to its final key, records the row and audit
  entry, and removes the temporary object; a bucket lifecycle rule deletes abandoned
  `incoming/` objects after a day.
* **Download / preview:** `GET /admin/members/<id>/documents/<docId>` → load the document,
  check the member scope + the permission for its classification, write
  `document.accessed` to the audit log, then redirect to a **60-second presigned URL**
  (attachment for download, inline for preview in a new tab). The file is served from R2's
  own origin, never from the site's origin, so a malicious PDF can't reach the site's
  cookies.
* **Malware scanning:** R2 has no built-in scanner. Mitigations now: allow-listed types,
  signature checks, size caps, no inline rendering on our origin. An external scanning step
  can be added at "finalize" later if the troop wants one (cost decision).
* **Retention:** documents of members who left are kept for the period the troop decides
  (question 10); a purge operation deletes the R2 object, keeps the metadata row marked
  purged, and writes an audit entry without content.

*Increment 5a (built 2026-12-09, 06 D69–D77): as above, with these readings. The
finish step reads the whole object (≤ 10 MB) to compute the SHA-256, then writes it to
its final key instead of copying it. `supersededAt` became `replacesId` on the new
scan, and a scan is "replaced" while a live newer one points at it. The audit action is
`member.document.access`. Documents are never deleted: a wrong upload is withdrawn
(file deleted, record kept), and only health documents are purged, 2 years after the
membership ended (question 10), by hand.*

*Increment 5b (built 2026-12-09, 06 D78–D83): a document may belong to a **file field**
of the form (`MemberDocument.fieldId`, fixed; a newer scan keeps it): the identity PDF
of section 1, or a field the troop adds in the form builder. Its category is the
field's and its class at least the field's sensitivity; the field's access rules govern
its documents too; uploading or withdrawing one is an edit of the field's section.
Links from the scouting records and appointments are increment 5c.*

*Increment 5c (built 2026-12-10, 06 D85–D92): a document may instead support one
**record** of its member (`MemberDocument.recordKind` + `recordId`, fixed; a newer scan
keeps it): a rank, degree, course, study, wood badge, leadership body membership,
position outside the troop or task of sections 6–7, or an appointment. Never a field's
and a record's at once, never an identity bundle or a medical document; a new one only
for a record that exists, is the member's and isn't removed (an appointment: ended or
not). Changing a record's documents also needs the record's permission (`records.write`,
or `appointments.manage` in the appointment's scope); uploading or withdrawing one is an
edit of the record's section (appointments: none). Each record shows its documents' state
and links to them on the documents page. The free-text certificate references stay.*

---

## 8. Historical record strategy

| Kind of data | Strategy | Enforced by |
|---|---|---|
| Placement periods: unit membership, group membership, official assignment | Start/end dates + who/when; **never deleted**; an ended period can't be reopened or re-pointed; corrections are new records with a reason | partial unique indexes + triggers `rf_*_guard`, `rf_history_guard` ([SQL](proposed-integrity.sql)) |
| Status (membership, scouting activity) | Current value on `Member` + insert-only history row, same transaction | service + `rf_append_only` |
| Multi-row sections (addresses, education, employment, stage, ranks, degrees, courses, studies, wood badges, leadership bodies, external positions, tasks) | New facts add rows; "current" is a flag or derived; typo corrections allowed with audit before/after; removal only by the registry officer with a mandatory reason, the full row snapshot kept in the audit log. *Increment 4a: the removed row itself is kept, frozen, with who/when/why; the audit log names changed fields, not values (06 D39, D40). Increment 4b: the same for the scouting records, removed with `records.write` for the whole troop (06 D53).* | service + audit |
| Single values (name, phone, …) | Overwritten; the structured audit entry keeps before/after | audit |
| Health values | Overwritten; the audit records *which* health fields changed, **not their values** (no medical data copied into the log) | audit |
| Audit log | Append-only, written in the same transaction as the change; actor, action, entity type/id, before/after (changed fields only), reason, IP | `rf_append_only` on `AuditLog` |

Proof: [proposed-integrity-scenarios.sql](proposed-integrity-scenarios.sql) attacks each rule
with raw SQL (bypassing the application). On PostgreSQL 13, all 31 checks pass:
second current unit rejected, group of another unit rejected, someone else's unit
membership rejected, group position without a group membership rejected, wrong level
rejected, ending a unit with current groups rejected, reopening/deleting history rejected,
turning a unit into another node kind rejected, audit tampering rejected, and a correct
transfer A → B accepted while keeping 2 unit periods, 2 group periods and 2 assignments.

---

## 9. Profile completion and verification workflow

**Since 14b (06 D134)** there is no verification: completion still shows what a file
lacks, the explicit answers are recorded on the member's personal data page, and the
review data below is kept in the database but no longer shown or used.

**Completion is computed, never stored**, from the published profile configuration
([03](03-form-builder.md)):

* a required field is complete when it has a value, or an explicit
  `MemberFieldResponse` (UNKNOWN / NOT_APPLICABLE) **and** the field allows that answer;
* conditional fields count only when their condition holds (employer fields only if
  `isEmployed = YES`; surgery details only if `surgery = YES`; "other nationality" only for
  "Other");
* multi-row sections are complete with at least one row **or** an explicit "none" answer
  (e.g. "لا أملك" wood badges, "لم أنتمِ" previous troop, "no courses");
* "N.A." is never stored as a value: dates, booleans, numbers and references are NULL, and
  the explicit state lives in `MemberFieldResponse` with the original text kept in
  `originalValue` (traceability).

The profile shows per section: progress, missing required fields, unverified documents,
pending verification, last update and by whom (from the audit log).

**Verification is a separate decision.** Filling every field does not approve a profile.

```
DRAFT ──submit──▶ PENDING_REVIEW ──all sections VERIFIED + required documents VERIFIED──▶ VERIFIED
                       │  ▲                                                                │
            CHANGES_REQUESTED (note per section)                     an edit to a verified section
                       └──┘                                          ▶ that section back to PENDING,
                                                                       record back to PENDING_REVIEW
```

* Each section is reviewed separately (`SectionVerification`: status, reviewer, time, note,
  configuration version it was checked against). Health is reviewed only by someone with
  the health permission.
* Documents are verified one by one (VERIFIED / REJECTED with a reason).
* Four-eyes by default: the reviewer must not be the last editor of that section
  (configurable).

*Increment 4c (06 D55–D60):* built as above with nine sections (section 5 split into
health and emergency contacts), the required fields of the official form built in until
the form builder (4d), the section's last editor recorded with every audited change (and
taken from the audit log for existing data), and these database rules: no review by the
section's last editor, none on a view the section changed since, none before the file is
sent for review, reviews append-only, and «موثّق» only while every section is verified.
`schemaVersionId` comes with the form builder; required documents with increment 5.

*Increment 5b (06 D82):* a required file field is complete with a current document that
isn't rejected (one awaiting review counts); a section is verified only when none of its
file fields' current documents awaits review and each required file field in force has a
current verified document (the database checks fields without conditions). The file's
status still follows the sections; "required documents VERIFIED" above is that rule,
section by section.

*Increment 5c (06 D89):* a record's documents are required for nothing, but a section is
verified only when no current document of one of its records (records not removed) still
awaits review: ranks, degrees, courses and tasks for «المعلومات الكشفية», studies, wood
badges, leadership bodies and positions outside the troop for «المعلومات القيادية».
Appointments belong to no section.

---

## 10. Migration and import plan

> **Updated 2026-12-15** by [11-import.md](11-import.md), which reflects the configurable
> form, the four stages and the reports; where the two differ, 11 is the current plan.

**Sources:** the official form's response sheet (CSV/XLSX export), any existing troop lists,
and the current `OrgPerson` leader profiles.

1. **Upload** the sheet into the private bucket → `ImportBatch` (status UPLOADED). The raw
   file is kept.
2. **Map** columns to stable field keys (auto-suggested from the form's question labels;
   saved per batch, reusable). Labels can change later without breaking mappings.
3. **Normalize** per cell: Unicode NFC, trimming, Arabic-Indic digits → Latin digits, Lebanese
   local phone numbers kept as entered + E.164 (`+961…`) derived, dates in `d/m/yyyy`
   validated (no 31/02), "N.A." and its variants → explicit response state with the original
   preserved, multi-select answers split on the form's separator.
4. **Validate** each row: required fields, formats, reference values (unknown troop or
   stage names are flagged, not created silently). Errors per cell → downloadable report.
5. **Detect duplicates** (never auto-merge): exact match on civil registry number + place;
   strong match on normalized name (diacritics, tatweel, alef/ya/ta-marbuta forms unified) +
   date of birth; phone E.164 or email matches as supporting signals. Each candidate is
   shown side by side for an administrator's decision: create new, attach to existing, skip.
6. **Preview** the batch (counts per status, sample rows) → **commit** in chunks, each a
   transaction with audit entries; every created member carries `importBatchId` and starts
   as `DRAFT` (unverified).
7. **Free-text history** (e.g. "دورة معاون قائد - مفوضية - 2015" lines) is parsed only when
   the pattern is unambiguous; anything else goes to a review queue as raw text. Nothing
   is guessed.
8. **Recovery:** a batch can be rolled back while its members are untouched (no edits, no
   placements, no records since the import): those rows are removed together. Members
   already worked on are listed for manual handling instead. Back up before committing
   (runbook §1).
9. **Existing leader profiles:** a matching screen links each `OrgPerson` to its member; the
   public structure page then reads published registry data (Phase 7). Until then the two
   coexist and nothing on the public site changes.

---

## 11. Unresolved business rules

Listed with options and the default the design uses until answered, in Arabic for the
troop's leadership: **[questions-ar.md](questions-ar.md)**. The blocking ones for the first
migration: registry scope (troop vs commissionate), position levels and limits, membership
status values, registry number format, and the health-access/retention policy.
