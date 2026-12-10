import type { DocumentStatus, Sensitivity } from "@prisma/client";
import type { Grants } from "@/modules/access";
import { allowed, type Target } from "./access";
import { isoDay, type Tx } from "./common";
import {
  currentDocuments,
  fileFieldState,
  RECORD_SECTION,
  recordRef,
  type FileFieldState,
  type RecordKind,
} from "./document-rules";
import { memberTarget } from "./placement";
import { positionTitle } from "./structure";

/**
 * Documents of records (increment 5c, D85–D92): a document may support one
 * record of its member, a record of الملف الكشفي (rank, degree, course,
 * study, wood badge, leadership body membership, external position, task)
 * or an appointment. The link (MemberDocument.recordKind + recordId) is fixed
 * and a newer scan keeps it (database, 20261210120000).
 *
 * Changing a record's documents (uploading, replacing, withdrawing) needs,
 * besides what any document needs, the record's own write permission:
 * records.write on the member, or appointments.manage in the appointment's
 * scope. A removed record takes no new document; its documents stay.
 */

export type MemberRecordRef = {
  kind: RecordKind;
  id: string;
  /** "KIND:id" */
  ref: string;
  /** What the record is, in the words of its page (e.g. the wood badge's level, the course's name). */
  label: string;
  /** Removed as wrong: takes no new document (its documents stay). */
  removed: boolean;
  /** An appointment that ended: still takes documents (a decision letter arrives late). */
  ended: boolean;
  /** The verified section it belongs to; appointments: none. */
  section: "scouting" | "leadership" | null;
  /** The permission and the place that decide who may change its documents. */
  permission: "records.write" | "appointments.manage";
  scope: Target;
};

const day = (d: Date | null | undefined) => (d ? ` (${isoDay(d)})` : "");
const joined = (...parts: (string | null | undefined)[]) => parts.filter((p) => p && p.trim()).join(" — ");

/**
 * The member's records that may hold documents, removed ones included (their
 * documents still need a name), or only those of one kind, or only the one
 * asked for. The member comes from the rows, never from the caller: a record
 * of another member is not found.
 */
export async function loadMemberRecords(db: Tx, memberId: string, only?: { kind: RecordKind; id?: string }): Promise<MemberRecordRef[]> {
  const wants = (kind: RecordKind) => !only || only.kind === kind;
  const where = (kind: RecordKind) => (only?.id && only.kind === kind ? { memberId, id: only.id } : { memberId });
  const head = { id: true, removedAt: true, createdAt: true } as const;
  const scoutingScope = memberTarget(memberId);
  const of = (kind: Exclude<RecordKind, "APPOINTMENT">, r: { id: string; removedAt: Date | null }, label: string): MemberRecordRef => ({
    kind,
    id: r.id,
    ref: recordRef(kind, r.id),
    label,
    removed: !!r.removedAt,
    ended: false,
    section: RECORD_SECTION[kind],
    permission: "records.write",
    scope: scoutingScope,
  });

  const [ranks, degrees, courses, studies, badges, bodies, positions, tasks, assignments] = await Promise.all([
    wants("RANK")
      ? db.rankRecord.findMany({ where: where("RANK"), select: { ...head, attainedOn: true, rank: { select: { labelAr: true } }, stage: { select: { labelAr: true } } }, orderBy: { createdAt: "asc" } })
      : [],
    wants("DEGREE")
      ? db.degreeRecord.findMany({ where: where("DEGREE"), select: { ...head, awardedOn: true, degreeType: { select: { labelAr: true } } }, orderBy: { createdAt: "asc" } })
      : [],
    wants("COURSE")
      ? db.courseParticipation.findMany({ where: where("COURSE"), select: { ...head, course: { select: { name: true, year: true } } }, orderBy: { createdAt: "asc" } })
      : [],
    wants("STUDY")
      ? db.studyParticipation.findMany({ where: where("STUDY"), select: { ...head, study: { select: { name: true, year: true } } }, orderBy: { createdAt: "asc" } })
      : [],
    wants("WOOD_BADGE")
      ? db.woodBadgeQualification.findMany({ where: where("WOOD_BADGE"), select: { ...head, level: { select: { labelAr: true } } }, orderBy: { createdAt: "asc" } })
      : [],
    wants("LEADERSHIP_BODY")
      ? db.leadershipMembership.findMany({
          where: where("LEADERSHIP_BODY"),
          select: { ...head, scopeName: true, body: { select: { labelAr: true } } },
          orderBy: { createdAt: "asc" },
        })
      : [],
    wants("EXTERNAL_POSITION")
      ? db.externalPosition.findMany({ where: where("EXTERNAL_POSITION"), select: { ...head, title: true, scopeName: true }, orderBy: { createdAt: "asc" } })
      : [],
    wants("TASK") ? db.scoutingTask.findMany({ where: where("TASK"), select: { ...head, title: true }, orderBy: { createdAt: "asc" } }) : [],
    wants("APPOINTMENT")
      ? db.officialAssignment.findMany({
          where: where("APPOINTMENT"),
          select: {
            id: true,
            endDate: true,
            position: { select: { titleAr: true, titles: { select: { stageId: true, titleAr: true } } } },
            groupMembership: { select: { unitId: true, groupId: true, group: { select: { name: true } } } },
            unitMembership: { select: { unitId: true, unit: { select: { stage: { select: { registryStage: { select: { id: true } } } } } } } },
          },
          orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
        })
      : [],
  ]);

  // The stage of a group's unit, to title a group-level appointment as the member page does.
  const groupUnits = [...new Set(assignments.flatMap((a) => (a.groupMembership ? [a.groupMembership.unitId] : [])))];
  const stageOfUnit = new Map(
    groupUnits.length
      ? (
          await db.orgNode.findMany({ where: { id: { in: groupUnits } }, select: { id: true, stage: { select: { registryStage: { select: { id: true } } } } } })
        ).map((u) => [u.id, u.stage?.registryStage?.id ?? null])
      : [],
  );

  return [
    ...ranks.map((r) => of("RANK", r, joined(r.rank.labelAr, r.stage?.labelAr) + day(r.attainedOn))),
    ...degrees.map((r) => of("DEGREE", r, r.degreeType.labelAr + day(r.awardedOn))),
    ...courses.map((r) => of("COURSE", r, `${r.course.name} (${r.course.year})`)),
    ...studies.map((r) => of("STUDY", r, `${r.study.name} (${r.study.year})`)),
    ...badges.map((r) => of("WOOD_BADGE", r, r.level.labelAr)),
    ...bodies.map((r) => of("LEADERSHIP_BODY", r, joined(r.body.labelAr, r.scopeName))),
    ...positions.map((r) => of("EXTERNAL_POSITION", r, joined(r.title, r.scopeName))),
    ...tasks.map((r) => of("TASK", r, r.title)),
    ...assignments.map((a): MemberRecordRef => {
      const stageId = a.groupMembership
        ? (stageOfUnit.get(a.groupMembership.unitId) ?? null)
        : (a.unitMembership?.unit.stage?.registryStage?.id ?? null);
      return {
        kind: "APPOINTMENT",
        id: a.id,
        ref: recordRef("APPOINTMENT", a.id),
        label: joined(positionTitle(a.position, stageId), a.groupMembership?.group.name),
        removed: false,
        ended: a.endDate !== null,
        section: null,
        permission: "appointments.manage",
        scope: a.groupMembership
          ? { kind: "group", unitId: a.groupMembership.unitId, groupId: a.groupMembership.groupId }
          : a.unitMembership
            ? { kind: "unit", unitId: a.unitMembership.unitId }
            : { kind: "organization" },
      };
    }),
  ];
}

/** One record of the member (null: none such, or another member's). */
export async function findMemberRecord(db: Tx, memberId: string, kind: RecordKind, id: string) {
  return (await loadMemberRecords(db, memberId, { kind, id }))[0] ?? null;
}

/** Whether the reader may change the record's documents: its own write permission, where it is decided. */
export const mayChangeRecord = (db: Tx, grants: Grants, record: MemberRecordRef) => allowed(db, grants, record.permission, record.scope);

/** The same for many records, one decision per permission and place. */
export async function changeableRecords(db: Tx, grants: Grants, records: readonly MemberRecordRef[]) {
  const decided = new Map<string, Promise<boolean>>();
  const out = new Set<string>();
  for (const r of records) {
    const key = `${r.permission}|${JSON.stringify(r.scope)}`;
    if (!decided.has(key)) decided.set(key, mayChangeRecord(db, grants, r));
    if (await decided.get(key)) out.add(r.ref);
  }
  return out;
}

export type RecordDocument = {
  id: string;
  kind: RecordKind;
  recordId: string;
  ref: string;
  sensitivity: Sensitivity;
  reviewStatus: DocumentStatus;
};

/** The member's current documents that support a record (neither withdrawn, purged, nor replaced by a live newer scan). */
export async function currentRecordDocuments(db: Tx, memberId: string): Promise<RecordDocument[]> {
  const rows = await db.memberDocument.findMany({
    where: { memberId, recordKind: { not: null } },
    select: { id: true, recordKind: true, recordId: true, replacesId: true, withdrawnAt: true, purgedAt: true, sensitivity: true, reviewStatus: true },
    orderBy: [{ uploadedAt: "desc" }, { id: "desc" }],
  });
  return currentDocuments(rows).map((r) => ({
    id: r.id,
    kind: r.recordKind as RecordKind,
    recordId: r.recordId as string,
    ref: recordRef(r.recordKind as RecordKind, r.recordId as string),
    sensitivity: r.sensitivity,
    reviewStatus: r.reviewStatus,
  }));
}

/**
 * What each record holds, from its current documents the reader may see (by
 * class): the same states as a file field (none, pending, verified, rejected).
 */
export function recordDocumentStates(docs: readonly RecordDocument[], readable: (s: Sensitivity) => boolean) {
  const byRef = new Map<string, RecordDocument[]>();
  for (const d of docs) if (readable(d.sensitivity)) byRef.set(d.ref, [...(byRef.get(d.ref) ?? []), d]);
  const states = new Map<string, { state: FileFieldState; count: number }>();
  for (const [ref, list] of byRef) states.set(ref, { state: fileFieldState(list).state, count: list.length });
  return states;
}

/**
 * How many current documents of a section's records (not removed) still
 * await review: verifying the section waits for them (D89; the database
 * checks the same).
 */
export function sectionRecordPending(docs: readonly RecordDocument[], open: ReadonlySet<string>, sectionKey: string) {
  return docs.filter((d) => d.reviewStatus === "PENDING" && RECORD_SECTION[d.kind] === sectionKey && open.has(d.ref));
}
