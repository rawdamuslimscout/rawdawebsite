# 13 — The form builder, second part: design

**Status: design, 2026-12-18. The user's answers are in D125 ([06](06-decisions.md)).
13a live 2026-12-18** (migration `20261220120000_form_core_fields` at 18:12 UTC, the code
at 18:17 UTC; §1.6). **13b live 2026-12-18** (migration `20261221120000_field_defaults` at
18:59 UTC, the code at 19:03 UTC; §2.4). **13c live 2026-12-19** (migration
`20261222120000_form_categories` at 10:13 UTC, the code at 10:18 UTC; §3.1). **13d live
2026-12-19** (migration `20261223120000_field_conversion` at 19:55 UTC, the code at 20:00 UTC;
§4.1). The second part is complete.
Built in four parts, in order: **13a** (the official form as the troop names it), **13b**
(forms and default values), **13c** (sections and fields per member category), **13d**
(the type conversion wizard and "what changed"). Each part has its own migration where it
needs one, its tests, a rehearsal on a copy of production and the user's approval naming
that migration.

The first part ([03](03-form-builder.md), increment 4d, D61–D68) left these out. The
user chose, on 2026-12-18:

| Left out by D62, D65, D66, D68 | Answer (D125) | Part |
|---|---|---|
| Renaming the official fields and sections | **Rename** | 13a |
| Reordering them | **Reorder** | 13a |
| Hiding official fields | **Hide those nothing else reads** | 13a |
| Live conditions within a form | (the server rule stays; the browser follows it) | 13b |
| Default values | **Prefilled, saved on save** | 13b |
| The troop's own fields on حسابي | **Yes, read only** | 13b |
| Sections per member category (spec §1: which categories?) | **Leaders, and the stage of the member's unit** | 13c |
| The type conversion wizard (03 §6) | as 03 §6 | 13d |
| English labels on the pages | stored, not shown (a reading, §6) | — |
| Exports | done by increment 10 (the "exportable" flag) | — |

The rules of 03 stay: nothing is deleted, nothing is silently reinterpreted, health stays
pinned, every change is a draft that is previewed, checked, its impact shown and then
published by someone holding `profile-config.publish`. No new permission.

## 1. 13a: the official form as the troop names it

### 1.1 Rename

A form editor may change, in a draft, the Arabic name (and the stored English name) of
**every official field and every official section**, and the description of a section.
The new names are shown **wherever the system names them**:

* the member's pages (profile, scouting, health, «معلومات إضافية»): section headings,
  the facts and the edit forms;
* حسابي (the member's own page);
* the verification page, the completion lists («ناقص») and the members' screen;
* the member lists and their downloads (column headings and their groups);
* the health sheet (10c) and the list of proposed health changes (12a2).

Not renamed: the public join form (its own text, 09), the letters' and the reports'
fixed wording, the forms' error messages (one list for every form of the system), and the
choices of the official select fields (gender, marital status, blood type…: built-in
lists, not the builder's options).

A list field of the official form («مؤسسة تعليمية واحدة على الأقل», «الرتب»…) is a
block on its page. Where the block is the field's own (ranks, degrees, courses, the
leadership records, languages, hobbies) its heading is the field's name; where the block
is the section's (education, residence, employment, emergency contacts) the heading is
the section's name and the field's name is what the completion list says. The member
lists keep their own headings for six official fields, where a column shows less than
the form asks (10b: «التعليم», «يعمل حاليًا», «الرتبة الأخيرة»…).

### 1.2 Reorder

* **Sections** are ordered among the sections of the **same page** (profile: personal,
  education, residence, employment, emergency contacts; scouting: scouting, leadership,
  general). A section never moves to another page, and the pages' tabs keep their order.
  The verification page, the completion lists and the member lists follow the same order.
* **Fields** are ordered within their section: in the facts, in the edit form, and in
  the lists. The restricted fields (nationality, civil registry) stay in their own block,
  which their permission needs, ordered among themselves.
* A **list field** (education, addresses, ranks…) is a block: the blocks of a section
  follow the order too. The page's own blocks that are not fields of the form (the
  siblings, the current unit and positions, the tasks, the external positions, the
  extra leadership information) keep a fixed place at the start or the end of their
  section.

### 1.3 Hide

A form editor may hide an official field **that no other part of the system reads**.
Hidden, a field:

* is not asked: it leaves the edit forms, and the server ignores a value sent for it
  (the stored one is kept, as for a field a condition hides, D65);
* doesn't count for completion or verification;
* keeps every stored value: a value already entered is still **shown, read only**, with
  «(لم يعد يُطلب)»; a list field keeps its entries, shown without "add";
* leaves the member lists' choice of columns, like a disabled custom field;
* comes back, with its values, when a later version shows it again.

| May be hidden (14) | Why the others may not |
|---|---|
| place of birth, marital status, personal phone, e-mail, mother's maiden name | — |
| nationality, civil registry number, civil registry place | — |
| «هل يعمل حاليًا؟» and the current job: **together** | — |
| first scouting date, date of joining the association | — |
| languages, hobbies | — |
| | full name (locked), gender (the units' genders, the join form), date of birth (ages, stages, siblings' order) |
| | the parents' phones and the previous troop (the join applications, 09) |
| | the identity document (the documents, 5b), education and residence (filled by an accepted application) |
| | every health field and the emergency contacts (the health sheet; health is pinned) |
| | ranks, degrees, courses and the leadership records (badges, course lists, record documents) |

Marital status can't be hidden while a custom field shown in the same version depends on
it (D65: a condition's source must be shown). An **official section is never hidden**;
when all its fields are hidden and it has no custom field, its block shows only the
values already stored, and it leaves the verification list (nothing to review): a file
is verified without it, and the database holds the same rule. Two official sections can
be emptied so: employment (both its fields) and the general section (languages and
hobbies). Asked again, the section sends verified files back to review, as a new section
does (03 §4's impact: «ملفّات موثّقة تعود إلى المراجعة (قسم جديد، أو قسم عاد يُطلب فيه
حقل)»). The same holds for a section
the troop added whose fields are all disabled.

### 1.4 What the builder may change, now

| | Official field | Official section | Custom field / own section |
|---|---|---|---|
| Name (Arabic, English), help / description | yes | yes | yes |
| Order | within its section | among its page's sections | as before |
| Required, explicit answers | as before (never the full name) | — | as before |
| Hidden / disabled | the 14 of §1.3 | never | as before |
| Section, type, sensitivity, key | never | never | as before |

### 1.5 Database (migration `20261220120000_form_core_fields`)

No new table and no data change: version 1 stays as it is.

* `rf_core_field_hideable(key)`: the 14 keys of §1.3 (a list in the database, the same
  as the code's; a test compares them).
* `rf_field_version_guard()`: an official field's version may be disabled only when the
  key is hideable (otherwise `RF_CORE_FIELD_FIXED`, as now).
* A new guard on `SectionVersion`: an official section's version stays enabled
  (`RF_CORE_SECTION_FIXED`); the service refused it already.
* `rf_member_verified_guard()`: a file becomes VERIFIED when every section that the
  published version **asks a field in** is verified (4d: every enabled section).
  Version 1 asks a field in each of its 9 sections, so nothing changes on production
  until a version empties a section.

The pairing of «هل يعمل حاليًا؟» and the current job, and the condition sources, are
checked by the draft's validation before publishing.

### 1.6 As built (2026-12-18)

* **The builder.** Every field's form has its name, English name, help and order; an
  official field also its required rule and explicit answers, and, for the 14, the check
  «يُطلب في الاستمارة» (the employment pair says it goes with its partner, and the
  service sets both). An official section's form has its name, English name,
  description and order, never "enabled". A hidden official field is badged
  «لا يُطلب» (a custom one «معطّل»), without «مطلوب».
* **Review before publishing** lists the official fields no longer asked with how many
  members have a value for each («حقول أساسية لن تُطلب بعد النشر»), and the publication's
  audit entry records their keys. Hiding is refused by the service
  (`CORE_FIELD_NOT_HIDEABLE`) and by the database; a split pair or a hidden condition
  source is a problem that blocks publishing.
* **The pages** (the member's profile, scouting, health, «معلومات إضافية», verification,
  حسابي, the health sheet, the proposed health changes, the member lists) take the
  names and order from the published version, through one helper (`form-view.ts`). The
  pages' own blocks keep their place: on the scouting page the details and the placement
  first, the tasks last; in the leadership section the extra information first and the
  external positions last. A section's configured description follows the page's own
  sentence.
* **Hidden values**: a stored value shows as «name (لم يعد يُطلب)», read only; a list
  keeps its entries without "add", "edit" or "remove"; an empty hidden field is not
  shown at all. The server drops a value sent for a hidden field (the other fields of
  the form still save) and refuses an entry added to a hidden list (`FIELD_NOT_ASKED`).
* **Not renamed**, as §1.1 says: the forms' error messages (one shared list), the join
  form, the letters and reports' wording, the official select fields' choices.

## 2. 13b: forms and default values

### 2.1 Conditions in the browser

A form shows and hides the custom fields its own answers open, **while it is being
filled**, with the published conditions (D65). The browser only follows the rule: the
server evaluates the same conditions when saving, ignores a value sent for a hidden
field and keeps the stored one. A condition whose source is an official field (gender,
marital status, «هل يعمل حاليًا؟») uses the stored value, which another form changes.

### 2.2 Default values

A custom field may have a **default value**, of its type: text, number, date, yes / no,
one or several choices (not a file).

* When the member has **no value and no explicit answer** for the field, its input
  starts with the default.
* The default is **stored only when the form is saved**, like a typed value (audited as
  a change of the field); a form not saved stores nothing.
* Publishing never writes a default into any member's file, and a default never counts
  for completion until saved.
* Checked before publishing like the field's other rules: its type, its limits, an
  active option.

Database (13b's migration): `FieldVersion.defaultValue` (text, the value in a fixed
format per type), refused for official fields, files and lists.

### 2.3 حسابي shows the troop's own fields

The member's own page shows, **read only**, the custom fields of the official sections
and of the troop's own sections that a member may see of themselves: general or personal
ones (as حسابي shows the personal data), **without access rules** (a field limited to
some roles is not the member's to read), shown by their conditions and their category
(§3). Restricted and health fields stay off حسابي, as today.

### 2.4 As built (2026-12-18)

* **The builder.** A custom field's form (not a file's) has «القيمة الافتراضية», an input
  of the field's type: text, a number, a date, a date and time, «نعم» / «لا» for a yes-no
  question, one or several of the field's **active** choices. Left empty, there is none.
  «غير معروف» and «لا ينطبق» are explicit answers, not values: never a default. The
  field's row is badged «قيمة افتراضية»; the preview shows it. The audit entry names the
  change (`defaultValue`), never the value, as for the field's other settings.
* **Checked** three times: by the service when it is set (`FIELD_DEFAULT_INVALID`,
  `FIELD_DEFAULT_NOT_ALLOWED` for an official field or a file), by the database
  (`rf_field_version_guard`: only a custom field that is not a file; the format of its
  type; a choice among the field's own), and before publishing: a default the field no
  longer fits (a choice since deactivated, a limit since narrowed) is a problem that
  blocks it.
* **The forms** (the member's profile, scouting, health and «معلومات إضافية» pages): an
  input with no stored value and no explicit answer starts with the default, under the
  hint «قيمة مقترحة: لا تُحفظ في الملفّ إلّا بحفظ النموذج.». Saved, it is a value like a
  typed one; not saved, nothing is stored. The read-only lists of the member's data, and
  حسابي, never show a default.
* **Live conditions.** A custom field whose condition depends on a field of the same
  form appears and disappears as that field is answered. A condition on a field outside
  the form (an official field, a field of another section) is decided by the server when
  the page is built, with the stored value: no other answer of the member is sent to the
  browser. A field the browser hides is disabled and not sent, so its stored value stays,
  as the server would keep it anyway (it evaluates the same conditions when saving and
  ignores a value sent for a hidden field). A source in the same section that the reader
  may read but not edit is not in the form: decided as stored.
* **حسابي** has «معلومات إضافية», per section: the custom fields, not files, general or
  personal, without access rules, outside the health section, shown by their conditions
  on the member's stored values; one without a value shows «—». With 13c, only those
  asked of the member by their categories (§3.1).
* **Explicit answers on the troop's own fields.** 4c's check on the explicit answers' key
  (`^[a-z]+\.[A-Za-z]+$`) predates custom fields: it refused a key with a digit or an
  underscore, which every key the builder makes has (`custom.f12`, `custom.shirt_size`),
  so «غير معروف» could not be recorded on such a field. 13b's migration widens it to
  `^[a-z]+\.[A-Za-z][A-Za-z0-9_]*$` (the foreign key to the fields holds the rest).
  Production has no custom field yet: nothing was ever refused there.
* **Database**, migration `20261221120000_field_defaults`: the empty column
  `FieldVersion.defaultValue`, `rf_field_version_guard()` replaced (13a's rules and the
  default's), the explicit answers' key check widened. No table, no row. Published
  versions stay frozen, the new column included (`rf_config_row_guard`, row by row).

## 3. 13c: sections and fields per member category

A **troop's own section**, a **custom field**, and the official sections **employment,
leadership and general** may be limited to member categories:

* **the stage** of the member's current unit (the four stages, D110); a member without a
  current unit has no stage;
* **leaders**: a member holding, today, a leadership position at the troop or unit
  level, **except** the senior patrol leader (عريف أول, and the cubs' «كا»); the patrol
  leader (عريف) is not a leader here, and offices don't count **(to confirm)**.

Several categories combine with **or**; no category means everyone. Outside its
categories, a section or field is **not asked**: it leaves the forms, its required
fields don't count, and its stored values are kept and **shown read only**, as for a
hidden field (§1.3). A member who changes unit or position simply sees the form of their
new category; nothing is written or removed.

The other official sections (personal, education, residence, health, emergency contacts,
scouting) are not limited: the rest of the system reads them for every member.

Database (13c's migration): a table of the categories of a section or a field **in one
version** (a stage, or leaders), copied into each draft and frozen when published, like
the conditions.

### 3.1 As built (2026-12-18)

* **The builder.** «من يُطلب منه» on a section of the troop's own, on the employment,
  leadership and general sections, and on each custom field: «القادة» and the active
  stages, to tick; none ticked, everyone. The section or field is badged «يُطلب من: …»
  (the leaders, then the stages by name), in the builder and in the preview. A
  restricted or health field's categories need roles.manage, as its access rules
  (`SENSITIVE_CONFIG_NEEDS_ROLES_MANAGE`). Refused: another official section, an official
  field (`CATEGORY_NOT_ALLOWED`), a stage that doesn't exist or is inactive
  (`CATEGORY_INVALID`). Audited as `config.section.categories` /
  `config.field.categories`: the key, whether leaders, the number of stages.
* **A member's categories**, read for today: the stage of the unit of their placement
  without an end (none without one); and leading: an appointment to a position of
  category LEADERSHIP at troop or unit level, held on the day (its period [start, end),
  Beirut's day), the senior patrol leader's (`senior_patrol_leader`) excepted. So the
  troop leader, the deputy and the training leader; a unit's leader and assistants
  (بالو, باغيرا). Not the senior patrol leader («كا»), not a patrol leader (a group
  position), not an office (an administrative position). A position the troop adds
  counts by its category and level.
* **The member's form.** Every page and service of a member reads that member's view of
  the published form, in which a section or field outside their categories counts as
  disabled for them alone. So: not in the forms; its required fields don't count in the
  completion; a section has nothing to review; a value sent for a field outside is
  ignored, and a form for a section outside is refused (`FIELD_NOT_ASKED`, its message
  saying the stored data stay for reading); a condition on a field outside counts it as
  unanswered. Stored values stay: on «معلومات إضافية» a section outside is shown with what
  it holds, read only, under «لا يُطلب هذا القسم من هذا العضو بحسب فئته (مرحلة وحدته، أو
  كونه قائدًا): تبقى قيمه المحفوظة للاطّلاع، ولا تُعدَّل.»; a field outside is marked
  «(لم يعد يُطلب)». The official lists of a section outside (employment's jobs; the
  leadership bodies, studies, wood badges and positions outside the troop; languages and
  hobbies) keep their entries, read only: nothing added or changed, removal as for
  13a's hidden fields. The leadership part of the scouting page isn't shown to a member
  outside it who has nothing recorded there.
* **حسابي** shows what the member is asked: a custom field outside their categories isn't
  shown there, as a disabled one isn't (§2.4); the stored value stays in the file.
* **Changing category.** A member placed in another unit, appointed, or whose
  appointment ends has the form of their new category from the next page; nothing is
  written or removed. The file's status follows at its next refresh (an edit, a review,
  or publishing the form): until then a verified file stays verified (§6).
* **Publishing**: its impact on the members is computed per member, each with their
  categories today (newly missing required fields, values no longer shown, verified
  files back to review). Publishing refreshes the status of every sent file, so a file
  whose only unreviewed section is no longer asked of its member becomes verified.
* **Reports**: the open files' pending sections are those asked of each member. Member
  lists and their exports show the stored values as before. Health is not limitable:
  the health sheet and the health edits read the published form as before.
* **Database**, migration `20261222120000_form_categories`: the enum `FormCategoryKind`
  (STAGE, LEADERS) and the table `FormCategory` (a version; a section or a field; the
  kind; the stage), copied into each draft and frozen once published
  (`rf_config_row_guard`, row by row); its checks (one section or one field; a stage
  exactly for a stage's; once each); `rf_form_category_guard` (only the troop's own
  sections, employment, leadership and general, by `rf_section_limitable`, the code's
  list, which a test compares; and custom fields; of that version); `rf_member_stage` and
  `rf_member_is_leader` (the code's reading; the rehearsal compared them on every
  member); `rf_form_category_holds`; and `rf_member_verified_guard()` replaced: a file
  becomes VERIFIED when every section asked of its member (in their categories, and
  asking them at least one field in theirs) is. Row level security on the table. No row
  written.

## 4. 13d: the conversion wizard and "what changed"

* **The type conversion** (03 §6), for a custom field with values: a new field of the
  new type, each value converted with a preview, unconvertible values listed for a
  person to handle, the old field disabled with every original value kept. Nothing is
  reinterpreted in place.
* **What changed**: each version of «سجلّ النسخ» shows what changed since the one before
  (names, order, hidden fields, required rules, options, conditions, access, categories,
  defaults). No migration.

Production has no custom field yet, so 13d comes last.

### 4.1 As built (2026-12-19)

* **A migration after all.** 13d was expected to need none. But the new field must
  remember which field it replaces, durably and without change: the version that makes
  it is later superseded, the values move afterwards, and the history must name both.
  Hence one nullable column, `FieldDefinition.convertedFromId` (§5).
* **Step 1, in a draft: «تغيير النوع».** The builder links to the wizard on a custom field
  of any type but a file, outside the health section. The wizard shows:
  - the field: its type, section, sensitivity and key, and how many members hold a value
    or an explicit answer in it (and how many of those the reader may not read);
  - the new type to choose (any other but a file);
  - a preview on the stored data, with nothing written: each distinct content and what it
    becomes, with how many members, and «لا يتحوّل» for the contents that don't convert;
    the new select's options; whether the old default converts.

  Only values the reader may read are shown: the field's sensitivity and access rules
  apply member by member, as anywhere. The others are only counted.

  «إنشاء الحقل الجديد وتعطيل الحالي» then makes a new custom field of the new type, in the
  same section, just after the old one. It takes the old field's:
  - name (editable), English name, help and required rule;
  - explicit answers accepted, sensitivity and export;
  - access rules, categories and conditions.

  Limits are kept between numbers, or between texts. A select's options:
  - from a select: the same options, keys included;
  - from a yes-no question: «نعم» and «لا»;
  - from text, numbers or dates: the distinct values stored that the reader may read, most
    frequent first. More than 100 is refused (`CONVERSION_TOO_MANY_OPTIONS`): the field is
    then made without options, to be added by hand.

  The old default carries over when it converts. The key is the old one's with `_v2`
  (`_v3`…), unless another is given. The old field is disabled in the draft, with every
  value kept.

  Refused:
  - a field already replaced in this draft (`FIELD_ALREADY_CONVERTED`). Discarding the draft
    undoes the change; the new field stays unused, and its key is never reused;
  - an official field, a file, a health field, or the same type
    (`FIELD_CONVERSION_NOT_ALLOWED`).

  Fields whose conditions read the old field are left as they are. The draft's problems
  list them (a condition on a disabled field), to be pointed at the new field before
  publishing. It needs profile-config.edit; a restricted field also needs roles.manage, as
  for its access rules. Audited as `config.field.convert`: the keys, the type, how many
  options, whether the default was kept.
* **Step 2, once published: «نقل القيم».** The new field's page covers each member whose
  old content the reader may read and whose new field they may write. It shows:
  - what moves: value by value, grouped, with how many members;
  - the explicit answers that move («غير معروف», «لا ينطبق»), when the new field accepts
    them, with their original text;
  - what doesn't convert, by member, linked to the page where the value is entered;
  - counts of the rest: members whose new field already holds a value or an answer (never
    replaced), and members who aren't the reader's.

  «نقل N قيمة» writes them, one member per transaction, checking again there the reader's
  access and that the new field is still empty. Each move is an edit of the member's
  section by that person, like a form's save:
  - audited `member.custom_field.update` (or `member.field_response.set`) by key, with
    `convertedFrom`, never the value;
  - it makes that person the section's last editor, so a verified section goes back to
    review and someone else verifies it (**to confirm**, §6).

  It can be run again: what has moved is skipped. It is refused while the new field isn't
  asked or the old one still is (`CONVERSION_NOT_READY`). It is also refused while the new
  field is less protected than the old (`CONVERSION_LESS_PROTECTED`): a lower sensitivity,
  or access rules wider than the old field's. A member's content moves whatever their
  categories or the field's conditions: a stored value is kept as stored, and the form
  decides what it shows. The old field keeps every value, shown read only with the
  disabled fields on «معلومات إضافية». Each run is audited as `config.field.convert_values`,
  with its counts.
* **Reading values.** A value is first read as text:
  - an option by its Arabic or English name, or its key;
  - a yes-no answer as «نعم» or «لا»;
  - a date as YYYY-MM-DD.

  It is then read as the new type, with the checks a form applies (its limits, its active
  options):
  - digits may be Arabic-Indic;
  - a date may be written year first or **day first** (12/3/2015 is 12 March 2015, as in
    Lebanon: **to confirm**), with `/`, `-` or `.`;
  - a date and time is a date followed by HH:MM;
  - a whole number written with decimals (12.0) counts as whole;
  - a multiple choice from text is cut at «،», «,», «؛» and «;», and each part must be an
    option.

  Nothing else is guessed: «حوالي ٣», «أوائل 2014», a two-digit year or an inactive option
  don't convert. Dates are shown in words (12 آذار 2015), so the day and the month can't be
  mistaken.
* **Health is excluded** (**to confirm**): a health field doesn't change type, in the code
  and in the database. Its values stay on the health page, where reading them is audited.
* **What changed.** Each version in «سجلّ النسخ» except the first links to «ما الذي تغيّر»:
  its changes since the version numbered just before it (a discarded draft leaves a gap).
  They are listed per section, in its order, one sentence each:
  - sections: new, renamed, description or position, enabled or disabled, categories;
  - fields:
    - new, with its type, the field it replaces, whether required, its conditions, access,
      categories and default;
    - renamed, help or position changed, asked or hidden;
    - enabled or disabled, and when disabled, the type of the field replacing it;
    - required, the explicit answers accepted, sensitivity, export, display, limits,
      default;
  - options: added, renamed, deactivated, reactivated, reordered;
  - conditions, access rules (by role name) and categories (by stage name);
  - a field gone from the form.

  This is configuration only, never a member's value. The publish page lists the draft's
  changes under «ما الذي يتغيّر», before its impact.
* **Database**, migration `20261223120000_field_conversion`: the nullable column
  `FieldDefinition.convertedFromId`, with its index and foreign key (restrict on delete and
  on update). It replaces `rf_field_definition_guard()`:
  - the link is set when the field is made and never changes (`RF_FIELD_IDENTITY_IMMUTABLE`);
  - it is allowed only between two custom fields, neither a file, of different types, in
    the same section, outside the health section, the new one at least as sensitive by its
    floor (`RF_FIELD_CONVERSION_NOT_ALLOWED`).

  No row is written.

## 5. Order of the work

1. 13a, migration `20261220120000_form_core_fields`, then the pages.
2. 13b, migration `20261221120000_field_defaults` (the default value, §2.4).
3. 13c, migration `20261222120000_form_categories` (the categories, §3.1).
4. 13d, migration `20261223120000_field_conversion` (the link between a field and the field
   it replaces, §4.1): none was expected, but the link must outlive the draft that makes it.

Each is applied on production only with the user's approval naming its migration.

## 6. Readings

* **English labels**: stored and edited, not shown; the brief asks for English "if
  needed in the future".
* **No address type**: the residence section is the address (03 §1); a custom address
  is a long text field.
* **Still out of scope** (03 §9): repeating groups of custom fields, calculated fields,
  per-unit form variants, public forms made with the builder.
* **To confirm**: who counts as a leader (§3); that hidden values are shown read only
  (§1.3); that a renamed field keeps its old name in past audit entries (they record
  keys, never names); that a section with nothing asked needs no review (§1.3); that
  «غير معروف» is never a default and a yes-no question's default is «نعم» or «لا» (§2.4);
  that a verified file stays verified when its member changes category, until its next
  refresh (§3.1); that حسابي shows only what the member is asked (§3.1); that dates are read
  day first when a field changes type (12/3/2015 is 12 March), that a health field never
  changes type, and that moving a value is an edit of the member's section, sending a
  verified section back to review (§4.1).
