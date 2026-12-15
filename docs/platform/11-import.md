# 11 — Importing the existing members: design

**Status: proposed 2026-12-15, waiting for the troop's answers to
[questions-import-ar.md](questions-import-ar.md).** Nothing is built until they answer. This
is increment 6 of the roadmap (06), which the user postponed on 2026-12-10 until the rest of
the system was finished; increments 7–10 are now live.

It updates the plan approved with the registry design ([02](02-member-registry.md) §10).
That plan was written before the configurable form (4d), the four stages (D110) and the
reports (D112, where a member counts from the start of their first placement). Where the
two differ, this document is the current one.

Contents: [1 Scope](#1-scope) · [2 Sources](#2-sources) · [3 The steps](#3-the-steps) ·
[4 Permissions](#4-permissions) · [5 Screens](#5-screens) · [6 Privacy and audit](#6-privacy-and-audit) ·
[7 Model](#7-model) · [8 Increments](#8-increments) · [9 The real import](#9-the-real-import)

---

## 1. Scope

The troop has about 150 members (06, question 17). Production holds one member, and those
accepted from online applications (9b). The import enters the others from the troop's
files, so that every screen and report starts from the real troop.

**In**, as far as the file holds them:
- each member's file: the fields of the published form (core and the troop's own), mapped
  by their key (03 §3);
- their unit, and the day they joined it (questions 3 and 4);
- their membership status, and for former members the day and reason they left (question 5);
- the association's number (`associationNumber`, question 14);
- history written as text (courses, ranks, studies): parsed only when unambiguous, the rest
  kept as text to review (question 12).

**Out** (done by hand afterwards, as today):
- accounts and invitations (question 11);
- positions and appointments (question 6), about twenty;
- documents and photos, uploaded per member (5a);
- attendance and badges already given;
- the website's leader profiles (`OrgPerson`), linked later (question 13).

**Never guessed.** A value the import cannot read stays empty, and the cell is reported.
Nothing is created by the import other than members and their own rows: no unit, group,
option or list entry. Unknown names are flagged.

## 2. Sources

Which files exist is question 1. Possible:
- the responses of the official form (a Google Form's sheet, exported as CSV or Excel);
- the units' own lists in Excel;
- paper forms only, entered by hand (no import then).

The import reads one table: a header row, then one row per member. Several files are
several batches, one after the other (a unit's list, then another's). The column mapping is
built on the real header. Question 1 asks for the header row only: column titles, no
names, no data.

Formats: **CSV** (UTF-8; a byte order mark is accepted) and **Excel** (`.xlsx`, one sheet
chosen). Limits: 2 MB, 2,000 rows, 200 columns. The Excel file is read by the code (a zip
of XML, as the writer of 10a, with no external XML entities and a limit on its expanded
size), tested with files saved by Excel, Google Sheets and LibreOffice. If that proves
fragile, a maintained library (ExcelJS) instead, as a decision at build time.

## 3. The steps

A batch moves through these steps. Each can be repeated until it is committed:

1. **Upload**: straight to the private bucket (as documents, 5a), with a one-use 5-minute
   address. Never public; no link to it is ever given out. The batch keeps its name,
   size and fingerprint (SHA-256), so the same file is not imported twice by mistake.
2. **Map**: each column to a field of the published form, to one of the import's own
   targets (the unit, the join day, the membership status, the day and reason of leaving,
   the association's number), or to «تجاهل». Suggested by comparing the column's title with
   the fields' labels (Arabic normalized). The mapping is saved with the batch and can be
   reused for the next file of the same shape. An option column also maps each answer
   found to one of the field's options (the units too, by name).
3. **Normalize**, per cell, as 02 §10.3:
   - Unicode NFC, spaces trimmed, Arabic-Indic digits to Latin;
   - phones kept as written, with E.164 derived when recognisable (D42);
   - dates as d/m/yyyy, yyyy-mm-dd or an Excel serial, checked (no 31/02);
   - «N.A.», «لا يوجد», «لا أعرف» and their variants become the field's explicit answers
     «لا ينطبق» or «غير معروف» (D56), only where the field allows them;
   - several answers split on the form's separator;
   - yes and no in their usual forms.
4. **Check** each row:
   - formats, limits, the field's options and units by name, plausible dates (a birth
     before today, a join after a birth);
   - a field the form requires but the file lacks is not an error: the file is simply
     incomplete, and completeness shows on the member's page later (4c);
   - an error stops its row only.

   The report lists each problem by row and column, on the screen and as a CSV to
   download. The CSV holds the row number, the column and the problem, never another
   row's values.
5. **Duplicates**, never merged automatically:
   - within the file, and against the registry (members and accepted applications);
   - signals, strongest first:
     - the same civil registry number and place (not proof: such a number is not unique
       everywhere, 02 §4);
     - the same name, normalized (diacritics, tatweel, alef, ya and ta marbuta forms
       unified), and the same date of birth;
     - the same phone or email, as support only.

   Each candidate is shown side by side. The importer decides: «عضو جديد», «هو هذا العضو»
   or «تخطٍّ». «هو هذا العضو» fills only the fields empty in the registry and never
   replaces a value; the differences are listed (question 9).
6. **Preview**: counts (new, existing, skipped, in error) by unit, and a sample of rows as
   they will be written.
7. **Commit**, in chunks of 25 rows, each chunk one transaction. Each member is:
   - created as the registry creates one: a new code, the file «مسودّة», the membership
     active (questions 5 and 10);
   - placed in their unit from their join day (question 3);
   - given their fields through the same services as typing them, with the same checks
     and the same audit, and an `importBatchId`.

   The section edits are the importer's, so the four-eyes rule (D58) stops the importer
   from verifying what they imported. A chunk that fails is rolled back alone, its rows
   marked, and the commit can be resumed.
8. **History as text** (question 12): a line is read only when it is unambiguous, for
   example a course in «الدورات والدراسات» by its name and year. Otherwise it is kept as
   text on the member's import row, to be entered by hand.
9. **Undo** (02 §10.8): a committed batch can be undone while its members are untouched:
   no change, placement, record, attendance, badge, document, account or verification
   since the import. Those members and their rows are removed together, and their codes
   are retired, never reused. Members already worked on are listed for handling one by one,
   by the registry's own means (correcting, or ending a membership entered by mistake). A
   backup is taken before any commit on production (runbook §1).

## 4. Permissions

Who imports is question 2. **Proposed:** a new permission `members.import`, given to the
troop secretary and the registry officer (who accept applications today, 9b); the system
administrator holds it through «all permissions». Importing is for the whole troop.
Beyond `members.import`, the importer needs the same rights as typing each value:
- `members.create` and `placement.manage` for the troop;
- `members.personal.write` for personal columns, `members.restricted.write` for
  restricted ones;
- `members.health.write` 🔒 for health columns (question 7). No shipped role but the health
  officer holds it, and the system administrator holds no health permission (04 §5).

A column the importer may not write is not offered in the mapping. Adding the permission to
the two roles is a small configuration migration, logged as in 7a and 10a.

## 5. Screens

- **«استيراد الأعضاء»** (`/admin/import`), in «سجلّ الفوج» for holders of
  `members.import`: the batches (their file, status, counts, who and when).
- **A batch**, step by step: the file, the mapping, the check (problems, duplicates), the
  preview, the commit and its result, and «تراجع» while it is possible.
- **A member's page**: «مستورد من دفعة … في …» for readers of the file, and the history
  lines left as text, for those who edit that section.
- The import is a task for a computer. Its pages still read on a phone (checked at both
  widths, as before), but the mapping table scrolls sideways there.

## 6. Privacy and audit

- The file and the rows' raw values hold personal data, maybe health data. They are kept
  in the private bucket and in the batch's rows only while the batch is open, and deleted
  30 days after it is committed or abandoned (question 8). The counts, statuses, mapping
  and the members' links to the batch stay.
- The raw file is never downloaded back from the system: whoever uploaded it has it.
- The problems' CSV holds row numbers and column names, never values.
- Audit: the batch's upload, mapping, commit, undo and deletion; one `member.import` per
  member; the fields written, as for any edit. Never a value. Health columns, if imported,
  are health writes, logged as such.
- Nothing about an import is public; its pages are on `mis`, for signed-in importers only.

## 7. Model

New tables, each with RLS like every other:
- `ImportBatch`: the file (bucket key, name, size, SHA-256, sheet), the status (uploaded,
  mapped, checked, committing, committed, undone, abandoned), the mapping (JSON: column to
  key, answers to options), counts, who and when for each step, and when its raw data was
  deleted;
- `ImportRow`: the batch, the row number, the raw values (JSON, until deleted), the problems
  found, the duplicate candidates, the decision (new, existing, skip), the member created
  or matched, its status, and the history lines kept as text;
- `RetiredMemberCode`: the codes of members removed by an undo, so a code is never reused
  (06, «Member code»).

`Member` gets `importBatchId` (nullable, indexed). JSON only for the import's configuration
and raw rows, as 02 §3 allows; members' data stay relational and typed. Database rules: a
member can be removed only by undoing its batch, and only while nothing references it but
its own imported rows. Nothing else is ever deleted.

## 8. Increments

- **6a, the import of members**: upload, mapping, normalizing, checking with its report,
  duplicates, preview, commit, undo; the form's fields, the unit and join day, the statuses,
  the association's number. One migration (the tables, `members.import` for the roles of
  question 2).
- **6b, what the troop answers beyond**: history lines parsed or kept (question 12), health
  columns (question 7), former members (question 5).
- **6c, only if wanted**: the website's leader profiles linked to their members (question 13).

Each one as before: tests, a local smoke test on sample files (made up, never real), a
rehearsal on a copy of production's data (with the rollback), the docs, then production
only with the user's approval.

## 9. The real import

After 6a is live:
1. The troop's file is checked locally first: a rehearsal on a copy of production's data,
   the copy deleted afterwards. The file itself stays on the user's machine, never in the
   repository.
2. A backup of production (runbook §1).
3. The import, by the troop's importer, batch by batch, each previewed before its commit.
4. A check: the counts by unit against the troop's own, the reports of 10a, and a few
   members opened one by one.
5. The raw data deleted 30 days after (question 8).
