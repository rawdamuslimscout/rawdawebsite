import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { holdsAt, ORGANIZATION } from "@/modules/access";
import { actorGrants, allowed, authorize, type Actor } from "./access";
import {
  auditTx,
  blank,
  changedFields,
  idSchema,
  inTransaction,
  nullableDate,
  nullableId,
  nullableText,
  parseInput,
  requiredTextSchema,
  textSchema,
  type Tx,
} from "./common";
import { withoutNotAsked } from "./config";
import { notAskedFor, requireAskedFor, requireSectionAskedFor } from "./member-config";
import { fail } from "./errors";
import { loadMember, memberTarget } from "./placement";
import { courseTypeForSession, keepsCourses, STUDY_TRACKS, studyTypeForSession } from "./course-lists";

/**
 * Profile sections 6–8 (02-member-registry.md §4): the scouting record, the
 * leadership record and the general information. All class G: read with
 * members.read. Written with
 *   members.write: the two scouting dates, the previous troop, languages and hobbies;
 *   records.write: ranks, degrees, courses, studies, wood badges, leadership
 *     memberships, positions outside the troop and tasks.
 * The member of a row is always read from the row itself, never from the form.
 * In the shipped roles records.write is the secretariat's (troop secretary,
 * registry officer: the troop's answer of 2026-12-08). Removing a wrong record
 * needs records.write for the whole troop; courses and studies are shared by
 * their participants, so only troop-level staff edit their details. Audit entries name the fields that changed, never their values.
 * A rank belongs to one stage and the record takes it (increment 4e); a course
 * or study is a yearly session of an entry of the troop's lists (course-lists.ts).
 * The current stage, unit, groups and appointments are the placement model
 * (question 4: the stage is derived from the unit), not stored here.
 */

export const ORG_LEVELS = ["GROUP", "UNIT", "TROOP", "COMMISSIONATE", "GENERAL_COMMISSIONATE", "ASSOCIATION", "FEDERATION", "OTHER"] as const;
/** The form: «الدورات التي شاركت بها على صعيد فوج - مفوضية - مفوضية عامة». */
export const COURSE_LEVELS = ["TROOP", "COMMISSIONATE", "GENERAL_COMMISSIONATE", "OTHER"] as const;
export const COMPLETION_STATUSES = ["COMPLETED", "IN_PROGRESS", "NOT_COMPLETED", "UNKNOWN"] as const;
export { STUDY_TRACKS };

/** Stored as the reason of a language or hobby that was unticked (the row is kept). */
export const DESELECTED_REASON = "أُلغي الاختيار";

const optionalEnum = <T extends readonly [string, ...string[]]>(values: T) => z.union([z.literal(""), z.enum(values)]).nullable().optional();
const notesSchema = textSchema(500).optional();

type RefList = "troop" | "rank" | "degreeType" | "woodBadgeLevel" | "leadershipBody" | "language" | "hobby" | "stage";

/**
 * An option of a reference list: it must exist, and be active unless it is the
 * value already stored (an old answer stays valid).
 */
async function checkRef(tx: Tx, list: RefList, id: string, current: string | null | undefined) {
  const select = { isActive: true } as const;
  const row =
    list === "troop"
      ? await tx.troop.findUnique({ where: { id }, select: { isActive: true, isOther: true, isNone: true } })
      : list === "rank"
        ? await tx.rank.findUnique({ where: { id }, select })
        : list === "degreeType"
          ? await tx.degreeType.findUnique({ where: { id }, select })
          : list === "woodBadgeLevel"
            ? await tx.woodBadgeLevel.findUnique({ where: { id }, select })
            : list === "leadershipBody"
              ? await tx.leadershipBody.findUnique({ where: { id }, select })
              : list === "language"
                ? await tx.language.findUnique({ where: { id }, select })
                : list === "hobby"
                  ? await tx.hobby.findUnique({ where: { id }, select })
                  : await tx.stageDefinition.findUnique({ where: { id }, select });
  if (!row) fail("INVALID_INPUT", { fields: [`${list}Id`] });
  if (!row.isActive && id !== current) fail("OPTION_INACTIVE");
  return { isOther: "isOther" in row ? row.isOther : false, isNone: "isNone" in row ? row.isNone : false };
}

/** Checks the optional stage of a record (a registry stage: cubs, scouts, rovers). */
async function checkStage(tx: Tx, stageId: string | null | undefined, current: string | null) {
  const id = blank(stageId);
  if (id) await checkRef(tx, "stage", id, current);
}

function checkPeriod(start: Date | null | undefined, end: Date | null | undefined) {
  if (start && end && end.getTime() < start.getTime()) fail("END_BEFORE_START");
}

/** A session's year: given, or else its start date's; with a start date, the two agree (also a database rule). */
function sessionYear(year: number | null | undefined, start: Date | null | undefined, field: string) {
  const y = year ?? start?.getUTCFullYear() ?? null;
  if (y === null) fail("SESSION_YEAR_REQUIRED", { fields: [field] });
  if (start && start.getUTCFullYear() !== y) fail("SESSION_YEAR_MISMATCH", { fields: [field] });
  return y;
}
const yearSchema = z.union([z.literal(""), z.coerce.number().int().min(1900).max(2100)]).nullable().optional().transform((v) => (v === "" ? null : v));

async function canWrite(tx: Tx, actor: Actor, permission: "members.write" | "records.write", memberId: string) {
  await loadMember(tx, memberId);
  return authorize(tx, actor, permission, memberTarget(memberId));
}

/** Courses and studies: whoever writes the scouting records, or the training leader (courses.write, D115). */
async function canWriteCourses(tx: Tx, actor: Actor, memberId: string) {
  await loadMember(tx, memberId);
  const grants = await actorGrants(tx, actor);
  const target = memberTarget(memberId);
  if (!(await allowed(tx, grants, "records.write", target)) && !(await allowed(tx, grants, "courses.write", target))) fail("FORBIDDEN");
  return grants;
}

const isCourseRow = (kind: ScoutingRowKind) => kind === "course" || kind === "study";

/** Copies the given keys, turning "" into NULL (notes stay text); absent keys stay absent ("not changed"). */
function pick<K extends string>(data: Partial<Record<K, unknown>>, keys: readonly K[]) {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (data[k] !== undefined) out[k] = k === "notes" ? data[k] : blank(data[k]);
  return out;
}

// ============================================================ section 6, details

const detailsInput = z.object({
  memberId: idSchema,
  firstScoutingDate: nullableDate,
  associationJoinDate: nullableDate,
  previousTroopId: nullableId,
  previousTroopOther: nullableText(150),
});
const DETAIL_KEYS = ["firstScoutingDate", "associationJoinDate", "previousTroopId", "previousTroopOther"] as const;

/**
 * The two scouting dates (kept separate, as the form asks) and the previous or
 * original troop: a historical reference that never places the member in a
 * unit. "A troop not in the list" needs its name, which is kept only while
 * that option is chosen.
 */
export async function updateScoutingDetails(actor: Actor, input: z.input<typeof detailsInput>) {
  const parsed = parseInput(detailsInput, input);
  return inTransaction(async (tx) => {
    await canWrite(tx, actor, "members.write", parsed.memberId);
    const data = withoutNotAsked(parsed, await notAskedFor(tx, parsed.memberId));
    const before = await tx.member.findUniqueOrThrow({
      where: { id: data.memberId },
      select: { firstScoutingDate: true, associationJoinDate: true, previousTroopId: true, previousTroopOther: true },
    });
    const next = { ...before };
    for (const k of DETAIL_KEYS) if (data[k] !== undefined) (next as Record<string, unknown>)[k] = blank(data[k]);
    const troop = next.previousTroopId ? await checkRef(tx, "troop", next.previousTroopId, before.previousTroopId) : null;
    if (!troop?.isOther) next.previousTroopOther = null;
    else if (!next.previousTroopOther) fail("PREVIOUS_TROOP_OTHER_REQUIRED", { fields: ["previousTroopOther"] });
    const fields = changedFields(before, next, [...DETAIL_KEYS]);
    if (fields.length) {
      await tx.member.update({ where: { id: data.memberId }, data: { ...next, updatedById: actor.userId } });
      await auditTx(tx, actor, "member.scouting.update", { resource: "member", id: data.memberId }, { fields: fields.join(",") });
    }
    return { changed: fields };
  });
}

// ===================================================== rows of the records

export type ScoutingRowKind = "rank" | "degree" | "course" | "study" | "woodBadge" | "leadership" | "externalPosition" | "task";

type RowHead = { id: string; memberId: string; removedAt: Date | null };
type RowDelegate = {
  findUnique(args: { where: { id: string }; select: { id: true; memberId: true; removedAt: true } }): Promise<RowHead | null>;
  update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<unknown>;
};

function rows(tx: Tx, kind: ScoutingRowKind): RowDelegate {
  const delegate =
    kind === "rank"
      ? tx.rankRecord
      : kind === "degree"
        ? tx.degreeRecord
        : kind === "course"
          ? tx.courseParticipation
          : kind === "study"
            ? tx.studyParticipation
            : kind === "woodBadge"
              ? tx.woodBadgeQualification
              : kind === "leadership"
                ? tx.leadershipMembership
                : kind === "externalPosition"
                  ? tx.externalPosition
                  : tx.scoutingTask;
  return delegate as unknown as RowDelegate;
}

const AUDIT_NAME: Record<ScoutingRowKind, string> = {
  rank: "member.rank",
  degree: "member.degree",
  course: "member.course",
  study: "member.study",
  woodBadge: "member.wood_badge",
  leadership: "member.leadership_body",
  externalPosition: "member.external_position",
  task: "member.task",
};

const auditRow = (tx: Tx, actor: Actor, kind: ScoutingRowKind, verb: string, row: RowHead, fields: string[] = []) =>
  auditTx(tx, actor, `${AUDIT_NAME[kind]}.${verb}`, { resource: "member", id: row.memberId }, {
    entry: row.id,
    ...(fields.length ? { fields: fields.join(",") } : {}),
  });

/** Loads a record for a change: it must exist and not be removed; the member comes from the row. */
async function rowForChange(tx: Tx, actor: Actor, kind: ScoutingRowKind, id: string) {
  const row = await rows(tx, kind).findUnique({ where: { id }, select: { id: true, memberId: true, removedAt: true } });
  if (!row) fail("ENTRY_NOT_FOUND");
  const grants = isCourseRow(kind) ? await canWriteCourses(tx, actor, row.memberId) : await canWrite(tx, actor, "records.write", row.memberId);
  if (row.removedAt) fail("ENTRY_REMOVED");
  return { row, grants };
}

const removeInput = z.object({
  kind: z.enum(["rank", "degree", "course", "study", "woodBadge", "leadership", "externalPosition", "task"]),
  id: idSchema,
  reason: requiredTextSchema(300),
});

/**
 * Removes a wrong record (entered for the wrong member, twice…). The row is
 * kept, marked removed with who and why, and can't change afterwards. Only
 * troop-level registry staff remove records (02 §8).
 */
export async function removeScoutingEntry(actor: Actor, input: z.input<typeof removeInput>) {
  const { kind, id, reason } = parseInput(removeInput, input);
  return inTransaction(async (tx) => {
    const { row, grants } = await rowForChange(tx, actor, kind, id);
    const troopLevel = isCourseRow(kind) ? keepsCourses(grants) : holdsAt(grants, "records.write", ORGANIZATION);
    if (!troopLevel) fail("RECORD_REMOVAL_NEEDS_TROOP_LEVEL");
    await rows(tx, kind).update({ where: { id }, data: { removedAt: new Date(), removedById: actor.userId, removeReason: reason } });
    await auditRow(tx, actor, kind, "remove", row);
  });
}

/** Writes a record's changes and audits the fields that changed. */
async function updateRow<T extends Record<string, unknown>>(
  tx: Tx,
  actor: Actor,
  kind: ScoutingRowKind,
  head: RowHead,
  before: T,
  data: Record<string, unknown>,
  keys: string[],
) {
  const after = (await rows(tx, kind).update({ where: { id: head.id }, data: { ...data, updatedById: actor.userId } })) as T;
  const changed = changedFields(before, after, keys);
  if (changed.length) await auditRow(tx, actor, kind, "update", head, changed);
  return { changed };
}

// ============================================================ ranks

const rankFields = {
  stageId: nullableId,
  attainedOn: nullableDate,
  certificationRef: nullableText(150),
  notes: notesSchema,
};
const addRankInput = z.object({ memberId: idSchema, rankId: idSchema, ...rankFields });
/** The rank itself is not among the fields: a record keeps its rank (also a database rule). */
const updateRankInput = z.object({ rankRecordId: idSchema, ...rankFields });
const RANK_KEYS = ["rankId", "stageId", "attainedOn", "certificationRef", "notes"] as const;

/**
 * The stage of a rank record. A rank of one stage (each rank its own entry:
 * the troop's answer of 2026-12-10) gives the record its stage: a different
 * one is refused, none means the rank's (also a database rule). The combined
 * ranks of 4b, without a stage, keep the stage chosen on the record.
 */
async function rankStage(tx: Tx, rankId: string, stageId: string | null | undefined, current: string | null) {
  const rank = await tx.rank.findUniqueOrThrow({ where: { id: rankId }, select: { stageId: true } });
  if (!rank.stageId) {
    await checkStage(tx, stageId, current);
    return stageId;
  }
  const chosen = blank(stageId);
  if (chosen && chosen !== rank.stageId) fail("RANK_STAGE_MISMATCH", { fields: ["stageId"] });
  return rank.stageId;
}

/**
 * A rank officially attained (الرتبة المكرّس بها), never an appointment. Each
 * rank is its own record, with its date: a new rank is added, never written
 * over the previous one, so the history of ranks stays complete; the latest by
 * date is the member's last rank (the troop's answer, 2026-12-08).
 */
export async function addRankRecord(actor: Actor, input: z.input<typeof addRankInput>) {
  const data = parseInput(addRankInput, input);
  return inTransaction(async (tx) => {
    await canWrite(tx, actor, "records.write", data.memberId);
    await checkRef(tx, "rank", data.rankId, null);
    const stageId = await rankStage(tx, data.rankId, data.stageId, null);
    const row = await tx.rankRecord.create({
      data: {
        ...(pick({ ...data, stageId }, RANK_KEYS) as Prisma.RankRecordUncheckedCreateInput),
        memberId: data.memberId,
        createdById: actor.userId,
        updatedById: actor.userId,
      },
    });
    await auditRow(tx, actor, "rank", "add", row);
    return { id: row.id };
  });
}

/** A rank record's details. Its rank stays; with a rank of one stage, so does its stage (an empty stage changes nothing). */
export async function updateRankRecord(actor: Actor, input: z.input<typeof updateRankInput>) {
  const { rankRecordId, ...fields } = parseInput(updateRankInput, input);
  return inTransaction(async (tx) => {
    const { row: head } = await rowForChange(tx, actor, "rank", rankRecordId);
    const before = await tx.rankRecord.findUniqueOrThrow({ where: { id: head.id } });
    const data = pick(fields, RANK_KEYS);
    if (fields.stageId !== undefined) {
      const stageId = await rankStage(tx, before.rankId, fields.stageId, before.stageId);
      data.stageId = blank(stageId);
    }
    return updateRow(tx, actor, "rank", head, before, data, [...RANK_KEYS]);
  });
}

// ============================================================ degrees

const degreeFields = {
  stageId: nullableId,
  awardedOn: nullableDate,
  certificateRef: nullableText(150),
  issuingAuthority: nullableText(150),
  notes: notesSchema,
};
const addDegreeInput = z.object({ memberId: idSchema, degreeTypeId: idSchema, ...degreeFields });
const updateDegreeInput = z.object({ degreeRecordId: idSchema, degreeTypeId: idSchema.optional(), ...degreeFields });
const DEGREE_KEYS = ["degreeTypeId", "stageId", "awardedOn", "certificateRef", "issuingAuthority", "notes"] as const;

/** A scouting degree with its stage and award date. Several per member. */
export async function addDegreeRecord(actor: Actor, input: z.input<typeof addDegreeInput>) {
  const data = parseInput(addDegreeInput, input);
  return inTransaction(async (tx) => {
    await canWrite(tx, actor, "records.write", data.memberId);
    await checkRef(tx, "degreeType", data.degreeTypeId, null);
    await checkStage(tx, data.stageId, null);
    const row = await tx.degreeRecord.create({
      data: { ...(pick(data, DEGREE_KEYS) as Prisma.DegreeRecordUncheckedCreateInput), memberId: data.memberId, createdById: actor.userId, updatedById: actor.userId },
    });
    await auditRow(tx, actor, "degree", "add", row);
    return { id: row.id };
  });
}

export async function updateDegreeRecord(actor: Actor, input: z.input<typeof updateDegreeInput>) {
  const { degreeRecordId, ...fields } = parseInput(updateDegreeInput, input);
  return inTransaction(async (tx) => {
    const { row: head } = await rowForChange(tx, actor, "degree", degreeRecordId);
    const before = await tx.degreeRecord.findUniqueOrThrow({ where: { id: head.id } });
    if (fields.degreeTypeId) await checkRef(tx, "degreeType", fields.degreeTypeId, before.degreeTypeId);
    await checkStage(tx, fields.stageId, before.stageId);
    return updateRow(tx, actor, "degree", head, before, pick(fields, DEGREE_KEYS), [...DEGREE_KEYS]);
  });
}

// ============================================================ courses

const courseShape = {
  /** The course: an entry of the list, or a new name (added to the list by troop-level staff). */
  typeId: nullableId,
  newName: nullableText(200),
  /** The year it was held: required, unless the start date gives it. */
  year: yearSchema,
  level: optionalEnum(COURSE_LEVELS),
  organizerName: nullableText(150),
  leaderName: nullableText(150),
  location: nullableText(150),
  startDate: nullableDate,
  endDate: nullableDate,
};
/** The course name is not among them: the database copies it from the list entry. */
const COURSE_KEYS = ["typeId", "year", "level", "organizerName", "leaderName", "location", "startDate", "endDate", "notes"] as const;
const participationFields = {
  completion: z.enum(COMPLETION_STATUSES).optional(),
  certificateRef: nullableText(150),
  notes: notesSchema,
};
const PARTICIPATION_KEYS = ["completion", "certificateRef", "notes"] as const;

const addCourseInput = z.object({
  memberId: idSchema,
  /** An existing session; or, without it, `course` describes a new one (its course and year). */
  courseId: nullableId,
  course: z.object(courseShape).optional(),
  ...participationFields,
});
const updateCourseParticipationInput = z.object({ participationId: idSchema, ...participationFields });
const updateCourseInput = z.object({ courseId: idSchema, ...courseShape, notes: notesSchema });

/**
 * A member's participation in a course session. The session is a shared row:
 * choose an existing one (so "who took this course, which year" is one list)
 * or describe a new one (the course from the list, its year and details),
 * created in the same transaction. One participation per session and member.
 */
export async function addCourseParticipation(actor: Actor, input: z.input<typeof addCourseInput>) {
  const data = parseInput(addCourseInput, input);
  return inTransaction(async (tx) => {
    const grants = await canWriteCourses(tx, actor, data.memberId);
    let courseId = blank(data.courseId);
    if (courseId) {
      if (!(await tx.scoutingCourse.findUnique({ where: { id: courseId }, select: { id: true } }))) fail("COURSE_NOT_FOUND");
    } else {
      if (!data.course) fail("COURSE_REQUIRED", { fields: ["courseId"] });
      const type = await courseTypeForSession(tx, actor, grants, data.course, null);
      if (!type) fail("COURSE_REQUIRED", { fields: ["course.typeId"] });
      const course = pick(data.course, COURSE_KEYS) as Prisma.ScoutingCourseUncheckedCreateInput;
      checkPeriod(course.startDate as Date | null, course.endDate as Date | null);
      const year = sessionYear(data.course.year, course.startDate as Date | null, "course.year");
      const created = await tx.scoutingCourse.create({
        data: { ...course, typeId: type.id, name: type.name, year, createdById: actor.userId, updatedById: actor.userId },
      });
      await auditTx(tx, actor, "course.create", { resource: "course", id: created.id });
      courseId = created.id;
    }
    const taken = await tx.courseParticipation.findFirst({ where: { courseId, memberId: data.memberId, removedAt: null }, select: { id: true } });
    if (taken) fail("ALREADY_IN_COURSE");
    const row = await tx.courseParticipation.create({
      data: {
        ...(pick(data, PARTICIPATION_KEYS) as Prisma.CourseParticipationUncheckedCreateInput),
        courseId,
        memberId: data.memberId,
        createdById: actor.userId,
        updatedById: actor.userId,
      },
    });
    await auditRow(tx, actor, "course", "add", row);
    return { id: row.id, courseId };
  });
}

/** The member's own part: completion, certificate reference, notes. The course itself is changed with updateCourse. */
export async function updateCourseParticipation(actor: Actor, input: z.input<typeof updateCourseParticipationInput>) {
  const { participationId, ...fields } = parseInput(updateCourseParticipationInput, input);
  return inTransaction(async (tx) => {
    const { row: head } = await rowForChange(tx, actor, "course", participationId);
    const before = await tx.courseParticipation.findUniqueOrThrow({ where: { id: head.id } });
    return updateRow(tx, actor, "course", head, before, pick(fields, PARTICIPATION_KEYS), [...PARTICIPATION_KEYS]);
  });
}

/**
 * A session's details are shared by every participant: troop-level records
 * staff only. They may also correct its course (another entry of the list, or
 * a new name) and its year.
 */
export async function updateCourse(actor: Actor, input: z.input<typeof updateCourseInput>) {
  const { courseId, typeId, newName, year, ...fields } = parseInput(updateCourseInput, input);
  return inTransaction(async (tx) => {
    const grants = await actorGrants(tx, actor);
    if (!keepsCourses(grants)) fail("SHARED_EDIT_NEEDS_TROOP_LEVEL");
    const before = await tx.scoutingCourse.findUnique({ where: { id: courseId } });
    if (!before) fail("COURSE_NOT_FOUND");
    const data = pick(fields, COURSE_KEYS);
    const type = await courseTypeForSession(tx, actor, grants, { typeId, newName }, before.typeId);
    if (type) data.typeId = type.id;
    const start = (data.startDate === undefined ? before.startDate : data.startDate) as Date | null;
    checkPeriod(start, (data.endDate === undefined ? before.endDate : data.endDate) as Date | null);
    data.year = sessionYear(year === undefined ? before.year : year, start, "year");
    const after = await tx.scoutingCourse.update({ where: { id: courseId }, data: { ...data, updatedById: actor.userId } });
    const changed = changedFields(before, after, [...COURSE_KEYS]);
    if (changed.length) await auditTx(tx, actor, "course.update", { resource: "course", id: courseId }, { fields: changed.join(",") });
    return { changed };
  });
}

// ============================================================ leadership studies

const studyShape = {
  /** The study: an entry of the list, or a new name with its track (added to the list by troop-level staff). */
  typeId: nullableId,
  newName: nullableText(200),
  newTrack: optionalEnum(STUDY_TRACKS),
  year: yearSchema,
  leaderName: nullableText(150),
  trainerQualification: nullableText(150),
  location: nullableText(150),
  startDate: nullableDate,
  endDate: nullableDate,
};
/** The name and track are not among them: the database copies them from the list entry. */
const STUDY_KEYS = ["typeId", "year", "leaderName", "trainerQualification", "location", "startDate", "endDate", "notes"] as const;

const addStudyInput = z.object({ memberId: idSchema, studyId: nullableId, study: z.object(studyShape).optional(), ...participationFields });
const updateStudyParticipationInput = z.object({ participationId: idSchema, ...participationFields });
const updateStudyInput = z.object({ studyId: idSchema, ...studyShape, notes: notesSchema });

/**
 * A member's participation in a leadership study session (commissionate,
 * general commissionate, or the Lebanon Scouts Federation), kept apart from
 * courses. Same rules as courses: a shared session of an entry of the list,
 * with its year; one participation per member.
 */
export async function addStudyParticipation(actor: Actor, input: z.input<typeof addStudyInput>) {
  const data = parseInput(addStudyInput, input);
  return inTransaction(async (tx) => {
    const grants = await canWriteCourses(tx, actor, data.memberId);
    await requireAskedFor(tx, "leadership.studies", data.memberId);
    let studyId = blank(data.studyId);
    if (studyId) {
      if (!(await tx.leadershipStudy.findUnique({ where: { id: studyId }, select: { id: true } }))) fail("STUDY_NOT_FOUND");
    } else {
      if (!data.study) fail("STUDY_REQUIRED", { fields: ["studyId"] });
      const type = await studyTypeForSession(tx, actor, grants, data.study, null);
      if (!type) fail("STUDY_REQUIRED", { fields: ["study.typeId"] });
      const study = pick(data.study, STUDY_KEYS) as Prisma.LeadershipStudyUncheckedCreateInput;
      checkPeriod(study.startDate as Date | null, study.endDate as Date | null);
      const year = sessionYear(data.study.year, study.startDate as Date | null, "study.year");
      const created = await tx.leadershipStudy.create({
        data: { ...study, typeId: type.id, name: type.name, track: type.track, year, createdById: actor.userId, updatedById: actor.userId },
      });
      await auditTx(tx, actor, "study.create", { resource: "study", id: created.id });
      studyId = created.id;
    }
    const taken = await tx.studyParticipation.findFirst({ where: { studyId, memberId: data.memberId, removedAt: null }, select: { id: true } });
    if (taken) fail("ALREADY_IN_STUDY");
    const row = await tx.studyParticipation.create({
      data: {
        ...(pick(data, PARTICIPATION_KEYS) as Prisma.StudyParticipationUncheckedCreateInput),
        studyId,
        memberId: data.memberId,
        createdById: actor.userId,
        updatedById: actor.userId,
      },
    });
    await auditRow(tx, actor, "study", "add", row);
    return { id: row.id, studyId };
  });
}

export async function updateStudyParticipation(actor: Actor, input: z.input<typeof updateStudyParticipationInput>) {
  const { participationId, ...fields } = parseInput(updateStudyParticipationInput, input);
  return inTransaction(async (tx) => {
    const { row: head } = await rowForChange(tx, actor, "study", participationId);
    await requireAskedFor(tx, "leadership.studies", head.memberId);
    const before = await tx.studyParticipation.findUniqueOrThrow({ where: { id: head.id } });
    return updateRow(tx, actor, "study", head, before, pick(fields, PARTICIPATION_KEYS), [...PARTICIPATION_KEYS]);
  });
}

/** A session's details are shared by every participant: troop-level records staff only, who may also correct its study and year. */
export async function updateStudy(actor: Actor, input: z.input<typeof updateStudyInput>) {
  const { studyId, typeId, newName, newTrack, year, ...fields } = parseInput(updateStudyInput, input);
  return inTransaction(async (tx) => {
    const grants = await actorGrants(tx, actor);
    if (!keepsCourses(grants)) fail("SHARED_EDIT_NEEDS_TROOP_LEVEL");
    const before = await tx.leadershipStudy.findUnique({ where: { id: studyId } });
    if (!before) fail("STUDY_NOT_FOUND");
    const data = pick(fields, STUDY_KEYS);
    const type = await studyTypeForSession(tx, actor, grants, { typeId, newName, newTrack }, before.typeId);
    if (type) data.typeId = type.id;
    const start = (data.startDate === undefined ? before.startDate : data.startDate) as Date | null;
    checkPeriod(start, (data.endDate === undefined ? before.endDate : data.endDate) as Date | null);
    data.year = sessionYear(year === undefined ? before.year : year, start, "year");
    const after = await tx.leadershipStudy.update({ where: { id: studyId }, data: { ...data, updatedById: actor.userId } });
    const changed = changedFields(before, after, [...STUDY_KEYS]);
    if (changed.length) await auditTx(tx, actor, "study.update", { resource: "study", id: studyId }, { fields: changed.join(",") });
    return { changed };
  });
}

// ============================================================ wood badges

const woodBadgeFields = {
  awardedOn: nullableDate,
  issuingAuthority: nullableText(150),
  /** One of this member's study participations (the study it was earned through). */
  studyParticipationId: nullableId,
  notes: notesSchema,
};
const addWoodBadgeInput = z.object({ memberId: idSchema, levelId: idSchema, ...woodBadgeFields });
const updateWoodBadgeInput = z.object({ woodBadgeId: idSchema, levelId: idSchema.optional(), ...woodBadgeFields });
const WOOD_BADGE_KEYS = ["levelId", "awardedOn", "issuingAuthority", "studyParticipationId", "notes"] as const;

async function checkWoodBadge(tx: Tx, memberId: string, data: { levelId?: string; studyParticipationId?: string | null }, self: string | null) {
  if (data.levelId) {
    const held = await tx.woodBadgeQualification.findFirst({
      where: { memberId, levelId: data.levelId, removedAt: null, ...(self ? { NOT: { id: self } } : {}) },
      select: { id: true },
    });
    if (held) fail("WOOD_BADGE_ALREADY_HELD");
  }
  const studyParticipationId = blank(data.studyParticipationId);
  if (studyParticipationId) {
    const study = await tx.studyParticipation.findUnique({ where: { id: studyParticipationId }, select: { memberId: true, removedAt: true } });
    if (!study || study.memberId !== memberId || study.removedAt) fail("STUDY_OF_ANOTHER_MEMBER");
  }
}

/** A wood badge level held (one row per level; "لا أملك" is no row). */
export async function addWoodBadge(actor: Actor, input: z.input<typeof addWoodBadgeInput>) {
  const data = parseInput(addWoodBadgeInput, input);
  return inTransaction(async (tx) => {
    await canWrite(tx, actor, "records.write", data.memberId);
    await requireAskedFor(tx, "leadership.woodBadges", data.memberId);
    await checkRef(tx, "woodBadgeLevel", data.levelId, null);
    await checkWoodBadge(tx, data.memberId, data, null);
    const row = await tx.woodBadgeQualification.create({
      data: {
        ...(pick(data, WOOD_BADGE_KEYS) as Prisma.WoodBadgeQualificationUncheckedCreateInput),
        memberId: data.memberId,
        createdById: actor.userId,
        updatedById: actor.userId,
      },
    });
    await auditRow(tx, actor, "woodBadge", "add", row);
    return { id: row.id };
  });
}

export async function updateWoodBadge(actor: Actor, input: z.input<typeof updateWoodBadgeInput>) {
  const { woodBadgeId, ...fields } = parseInput(updateWoodBadgeInput, input);
  return inTransaction(async (tx) => {
    const { row: head } = await rowForChange(tx, actor, "woodBadge", woodBadgeId);
    await requireAskedFor(tx, "leadership.woodBadges", head.memberId);
    const before = await tx.woodBadgeQualification.findUniqueOrThrow({ where: { id: head.id } });
    if (fields.levelId) await checkRef(tx, "woodBadgeLevel", fields.levelId, before.levelId);
    await checkWoodBadge(tx, head.memberId, fields, head.id);
    return updateRow(tx, actor, "woodBadge", head, before, pick(fields, WOOD_BADGE_KEYS), [...WOOD_BADGE_KEYS]);
  });
}

// ============================================================ leadership bodies

const leadershipFields = {
  scopeName: nullableText(150),
  isCurrent: z.boolean().optional(),
  startDate: nullableDate,
  endDate: nullableDate,
  appointingAuthority: nullableText(150),
  notes: notesSchema,
};
const addLeadershipInput = z.object({ memberId: idSchema, bodyId: idSchema, ...leadershipFields });
const updateLeadershipInput = z.object({ leadershipMembershipId: idSchema, bodyId: idSchema.optional(), ...leadershipFields });
const LEADERSHIP_KEYS = ["bodyId", "scopeName", "isCurrent", "startDate", "endDate", "appointingAuthority", "notes"] as const;

/** A period with an end date is a past one; a current one has no end date (also a database rule). */
function currentAndEnd(data: Record<string, unknown>, before: { isCurrent: boolean; startDate: Date | null; endDate: Date | null } | null) {
  if (data.endDate) data.isCurrent = false;
  else if (data.isCurrent === true) data.endDate = null;
  checkPeriod(
    (data.startDate === undefined ? before?.startDate : data.startDate) as Date | null,
    (data.endDate === undefined ? before?.endDate : data.endDate) as Date | null,
  );
  return data;
}

/** Membership of a leadership body, current or previous ("لا يوجد" is no row). */
export async function addLeadershipMembership(actor: Actor, input: z.input<typeof addLeadershipInput>) {
  const data = parseInput(addLeadershipInput, input);
  return inTransaction(async (tx) => {
    await canWrite(tx, actor, "records.write", data.memberId);
    await requireAskedFor(tx, "leadership.bodies", data.memberId);
    await checkRef(tx, "leadershipBody", data.bodyId, null);
    const fields = currentAndEnd(pick(data, LEADERSHIP_KEYS), null);
    if (fields.isCurrent === undefined || fields.isCurrent === null) fields.isCurrent = !fields.endDate;
    const row = await tx.leadershipMembership.create({
      data: { ...(fields as Prisma.LeadershipMembershipUncheckedCreateInput), memberId: data.memberId, createdById: actor.userId, updatedById: actor.userId },
    });
    await auditRow(tx, actor, "leadership", "add", row);
    return { id: row.id };
  });
}

export async function updateLeadershipMembership(actor: Actor, input: z.input<typeof updateLeadershipInput>) {
  const { leadershipMembershipId, ...input2 } = parseInput(updateLeadershipInput, input);
  return inTransaction(async (tx) => {
    const { row: head } = await rowForChange(tx, actor, "leadership", leadershipMembershipId);
    await requireAskedFor(tx, "leadership.bodies", head.memberId);
    const before = await tx.leadershipMembership.findUniqueOrThrow({ where: { id: head.id } });
    if (input2.bodyId) await checkRef(tx, "leadershipBody", input2.bodyId, before.bodyId);
    const fields = currentAndEnd(pick(input2, LEADERSHIP_KEYS), before);
    if (fields.isCurrent === null) delete fields.isCurrent;
    return updateRow(tx, actor, "leadership", head, before, fields, [...LEADERSHIP_KEYS]);
  });
}

// ============================================================ positions outside the troop

const externalFields = {
  level: optionalEnum(ORG_LEVELS),
  scopeName: nullableText(150),
  isCurrent: z.boolean().optional(),
  startDate: nullableDate,
  endDate: nullableDate,
  appointingAuthority: nullableText(150),
  description: nullableText(1000),
  notes: notesSchema,
};
const addExternalInput = z.object({ memberId: idSchema, title: requiredTextSchema(200), ...externalFields });
const updateExternalInput = z.object({ externalPositionId: idSchema, title: requiredTextSchema(200).optional(), ...externalFields });
const EXTERNAL_KEYS = ["title", "level", "scopeName", "isCurrent", "startDate", "endDate", "appointingAuthority", "description", "notes"] as const;

/**
 * A position outside the troop's own structure: a previous commissionate
 * position, or a commissionate-level administrative role. The troop's own
 * positions are appointments (OfficialAssignment), not this.
 */
export async function addExternalPosition(actor: Actor, input: z.input<typeof addExternalInput>) {
  const data = parseInput(addExternalInput, input);
  return inTransaction(async (tx) => {
    await canWrite(tx, actor, "records.write", data.memberId);
    // The leadership section's own block (13c): read only when the section isn't asked of the member.
    await requireSectionAskedFor(tx, "leadership", data.memberId);
    const fields = currentAndEnd(pick(data, EXTERNAL_KEYS), null);
    if (fields.isCurrent === null || fields.isCurrent === undefined) fields.isCurrent = false;
    const row = await tx.externalPosition.create({
      data: { ...(fields as Prisma.ExternalPositionUncheckedCreateInput), memberId: data.memberId, createdById: actor.userId, updatedById: actor.userId },
    });
    await auditRow(tx, actor, "externalPosition", "add", row);
    return { id: row.id };
  });
}

export async function updateExternalPosition(actor: Actor, input: z.input<typeof updateExternalInput>) {
  const { externalPositionId, ...input2 } = parseInput(updateExternalInput, input);
  return inTransaction(async (tx) => {
    const { row: head } = await rowForChange(tx, actor, "externalPosition", externalPositionId);
    await requireSectionAskedFor(tx, "leadership", head.memberId);
    const before = await tx.externalPosition.findUniqueOrThrow({ where: { id: head.id } });
    const fields = currentAndEnd(pick(input2, EXTERNAL_KEYS), before);
    if (fields.isCurrent === null) delete fields.isCurrent;
    return updateRow(tx, actor, "externalPosition", head, before, fields, [...EXTERNAL_KEYS]);
  });
}

// ============================================================ tasks

const taskFields = {
  description: nullableText(1000),
  level: optionalEnum(ORG_LEVELS),
  location: nullableText(150),
  startDate: nullableDate,
  endDate: nullableDate,
  appointingAuthority: nullableText(150),
  relatedActivity: nullableText(200),
  notes: notesSchema,
};
const addTaskInput = z.object({ memberId: idSchema, title: requiredTextSchema(200), ...taskFields });
const updateTaskInput = z.object({ taskId: idSchema, title: requiredTextSchema(200).optional(), ...taskFields });
const TASK_KEYS = ["title", "description", "level", "location", "startDate", "endDate", "appointingAuthority", "relatedActivity", "notes"] as const;

/** A task the member was given (أمين سر دورة، قائد مسيرة…): a new row each time, never overwritten. */
export async function addScoutingTask(actor: Actor, input: z.input<typeof addTaskInput>) {
  const data = parseInput(addTaskInput, input);
  return inTransaction(async (tx) => {
    await canWrite(tx, actor, "records.write", data.memberId);
    const fields = pick(data, TASK_KEYS);
    checkPeriod(fields.startDate as Date | null, fields.endDate as Date | null);
    const row = await tx.scoutingTask.create({
      data: { ...(fields as Prisma.ScoutingTaskUncheckedCreateInput), memberId: data.memberId, createdById: actor.userId, updatedById: actor.userId },
    });
    await auditRow(tx, actor, "task", "add", row);
    return { id: row.id };
  });
}

export async function updateScoutingTask(actor: Actor, input: z.input<typeof updateTaskInput>) {
  const { taskId, ...input2 } = parseInput(updateTaskInput, input);
  return inTransaction(async (tx) => {
    const { row: head } = await rowForChange(tx, actor, "task", taskId);
    const before = await tx.scoutingTask.findUniqueOrThrow({ where: { id: head.id } });
    const fields = pick(input2, TASK_KEYS);
    checkPeriod(
      (fields.startDate === undefined ? before.startDate : fields.startDate) as Date | null,
      (fields.endDate === undefined ? before.endDate : fields.endDate) as Date | null,
    );
    return updateRow(tx, actor, "task", head, before, fields, [...TASK_KEYS]);
  });
}

// ============================================================ section 8

const customName = z.string().trim().min(1).max(60);
const key = (name: string) => name.trim().toLocaleLowerCase();

/** Removes duplicates (case and surrounding spaces ignored), keeping the first spelling. */
function uniqueNames<T extends { name: string }>(items: T[]) {
  const seen = new Set<string>();
  return items.filter((i) => (seen.has(key(i.name)) ? false : (seen.add(key(i.name)), true)));
}

const languagesInput = z.object({
  memberId: idSchema,
  languageIds: z.array(idSchema).max(30),
  /** Languages not in the list, by name. */
  others: z.array(customName).max(10),
});

/**
 * The member's languages, as ticked on the form. Unticking keeps the row,
 * marked removed («أُلغي الاختيار»): nothing in the file is silently destroyed.
 */
export async function setMemberLanguages(actor: Actor, input: z.input<typeof languagesInput>) {
  const data = parseInput(languagesInput, input);
  return inTransaction(async (tx) => {
    await canWrite(tx, actor, "members.write", data.memberId);
    await requireAskedFor(tx, "general.languages", data.memberId);
    const current = await tx.memberLanguage.findMany({ where: { memberId: data.memberId, removedAt: null } });
    const wanted = new Set(data.languageIds);
    for (const id of wanted) await checkRef(tx, "language", id, current.some((r) => r.languageId === id) ? id : null);
    const others = uniqueNames(data.others.map((name) => ({ name })));
    const otherKeys = new Set(others.map((o) => key(o.name)));

    const drop = current.filter((r) => (r.languageId ? !wanted.has(r.languageId) : !otherKeys.has(key(r.customName ?? ""))));
    const add = [
      ...[...wanted].filter((id) => !current.some((r) => r.languageId === id)).map((languageId) => ({ languageId, customName: null })),
      ...others.filter((o) => !current.some((r) => r.customName && key(r.customName) === key(o.name))).map((o) => ({ languageId: null, customName: o.name })),
    ];
    if (drop.length) {
      await tx.memberLanguage.updateMany({
        where: { id: { in: drop.map((r) => r.id) }, removedAt: null },
        data: { removedAt: new Date(), removedById: actor.userId, removeReason: DESELECTED_REASON },
      });
    }
    for (const row of add) await tx.memberLanguage.create({ data: { ...row, memberId: data.memberId, createdById: actor.userId } });
    if (drop.length || add.length) {
      await auditTx(tx, actor, "member.languages.update", { resource: "member", id: data.memberId }, { added: add.length, removed: drop.length });
    }
    return { added: add.length, removed: drop.length };
  });
}

const hobbyNotes = textSchema(200).optional();
const hobbiesInput = z.object({
  memberId: idSchema,
  hobbies: z.array(z.object({ hobbyId: idSchema, notes: hobbyNotes })).max(50),
  /** Hobbies not in the list, by name. */
  others: z.array(z.object({ name: customName, notes: hobbyNotes })).max(10),
});

/** The member's hobbies, as ticked on the form, each with optional notes. Unticking keeps the row, marked removed. */
export async function setMemberHobbies(actor: Actor, input: z.input<typeof hobbiesInput>) {
  const data = parseInput(hobbiesInput, input);
  return inTransaction(async (tx) => {
    await canWrite(tx, actor, "members.write", data.memberId);
    await requireAskedFor(tx, "general.hobbies", data.memberId);
    const current = await tx.memberHobby.findMany({ where: { memberId: data.memberId, removedAt: null } });
    const listed = new Map<string, string>();
    for (const h of data.hobbies) if (!listed.has(h.hobbyId)) listed.set(h.hobbyId, h.notes ?? "");
    for (const id of listed.keys()) await checkRef(tx, "hobby", id, current.some((r) => r.hobbyId === id) ? id : null);
    const others = uniqueNames(data.others);
    const named = new Map(others.map((o) => [key(o.name), o]));

    const drop = current.filter((r) => (r.hobbyId ? !listed.has(r.hobbyId) : !named.has(key(r.customName ?? ""))));
    let added = 0;
    let noted = 0;
    for (const [hobbyId, notes] of listed) {
      const row = current.find((r) => r.hobbyId === hobbyId);
      if (!row) {
        await tx.memberHobby.create({ data: { memberId: data.memberId, hobbyId, notes, createdById: actor.userId, updatedById: actor.userId } });
        added++;
      } else if (row.notes !== notes) {
        await tx.memberHobby.update({ where: { id: row.id }, data: { notes, updatedById: actor.userId } });
        noted++;
      }
    }
    for (const o of others) {
      const row = current.find((r) => r.customName && key(r.customName) === key(o.name));
      const notes = o.notes ?? "";
      if (!row) {
        await tx.memberHobby.create({ data: { memberId: data.memberId, customName: o.name, notes, createdById: actor.userId, updatedById: actor.userId } });
        added++;
      } else if (row.notes !== notes) {
        await tx.memberHobby.update({ where: { id: row.id }, data: { notes, updatedById: actor.userId } });
        noted++;
      }
    }
    if (drop.length) {
      await tx.memberHobby.updateMany({
        where: { id: { in: drop.map((r) => r.id) }, removedAt: null },
        data: { removedAt: new Date(), removedById: actor.userId, removeReason: DESELECTED_REASON },
      });
    }
    if (added || drop.length || noted) {
      await auditTx(tx, actor, "member.hobbies.update", { resource: "member", id: data.memberId }, { added, removed: drop.length, notes: noted });
    }
    return { added, removed: drop.length, notes: noted };
  });
}
