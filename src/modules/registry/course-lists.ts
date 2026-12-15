import { z } from "zod";
import { holdsAt, memberScopeWhere, ORGANIZATION, type Grants } from "@/modules/access";
import { actorGrants, type Actor } from "./access";
import { auditTx, blank, changedFields, idSchema, inTransaction, parseInput, read, requiredTextSchema, textSchema, type Tx } from "./common";
import { fail } from "./errors";

/**
 * The lists of courses and of leadership studies (increment 4e, the troop's
 * answer of 2026-12-10): a course such as «دورة مساعد قائد» is held again year
 * after year; each time is a session (ScoutingCourse, LeadershipStudy) of its
 * list entry, with its year. So "everyone who took this course, and when" is
 * the participants of its sessions.
 *
 * The lists are kept by troop-level records staff (records.write for the whole
 * troop: the secretariat), who may also add a name while recording a
 * participation. Names are unique, spaces and case ignored (database); an
 * entry is never deleted, only deactivated (no longer offered for a new
 * session). A study's track is fixed. Renaming an entry renames its sessions
 * (database) and, like any correction of a shared course, reopens the section
 * of each participant (sections.ts).
 *
 * The report pages list each entry's sessions, by year, with the participants
 * the reader may see: the member list's own filter (memberScopeWhere), so a
 * unit leader sees their unit's members only. Names, years, places and
 * leaders of sessions are the troop's, not a member's data.
 */

export const STUDY_TRACKS = ["COMMISSIONATE", "GENERAL_COMMISSIONATE", "FEDERATION"] as const;
export type StudyTrackKey = (typeof STUDY_TRACKS)[number];

/** A list entry's name: spaces trimmed and collapsed (the database also ignores case when comparing). */
export const cleanListName = (name: string) => name.trim().replace(/\s+/g, " ");
const nameSchema = requiredTextSchema(200).transform(cleanListName);
const listNotes = textSchema(500).optional();

/** The troop's records staff, or the training leader (courses.write, D115). */
export const keepsCourses = (grants: Grants) => holdsAt(grants, "records.write", ORGANIZATION) || holdsAt(grants, "courses.write", ORGANIZATION);
const troopLevel = keepsCourses;

async function courseTypeByName(tx: Tx, name: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "ScoutingCourseType" WHERE rf_list_name_key("name") = rf_list_name_key(${name})`;
  return rows[0]?.id ?? null;
}

async function studyTypeByName(tx: Tx, track: StudyTrackKey, name: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "LeadershipStudyType" WHERE "track" = ${track}::"StudyTrack" AND rf_list_name_key("name") = rf_list_name_key(${name})`;
  return rows[0]?.id ?? null;
}

// ============================================================ the list entry of a session

/**
 * The course a session is of: a name typed in, added to the list by
 * troop-level records staff (an existing entry when the name is already
 * there, however it was spelled), which wins over a chosen entry; or else an
 * entry of the list (active, unless it is the session's current one). Null
 * when neither is given.
 */
export async function courseTypeForSession(
  tx: Tx,
  actor: Actor,
  grants: Grants,
  input: { typeId?: string | null; newName?: string | null },
  current: string | null,
): Promise<{ id: string; name: string } | null> {
  const typed = blank(input.newName);
  if (!typed) {
    const typeId = blank(input.typeId);
    if (!typeId) return null;
    const type = await tx.scoutingCourseType.findUnique({ where: { id: typeId }, select: { id: true, name: true, isActive: true } });
    if (!type) fail("COURSE_TYPE_NOT_FOUND");
    if (!type.isActive && type.id !== current) fail("OPTION_INACTIVE");
    return { id: type.id, name: type.name };
  }
  if (!troopLevel(grants)) fail("LIST_EDIT_NEEDS_TROOP_LEVEL");
  const name = cleanListName(typed);
  const existing = await courseTypeByName(tx, name);
  if (existing) return courseTypeForSession(tx, actor, grants, { typeId: existing }, current);
  const created = await tx.scoutingCourseType.create({ data: { name, createdById: actor.userId, updatedById: actor.userId }, select: { id: true, name: true } });
  await auditTx(tx, actor, "course_type.create", { resource: "course_type", id: created.id });
  return created;
}

/** The same for a study; a new name needs its track. */
export async function studyTypeForSession(
  tx: Tx,
  actor: Actor,
  grants: Grants,
  input: { typeId?: string | null; newName?: string | null; newTrack?: StudyTrackKey | "" | null },
  current: string | null,
): Promise<{ id: string; name: string; track: StudyTrackKey } | null> {
  const typed = blank(input.newName);
  if (!typed) {
    const typeId = blank(input.typeId);
    if (!typeId) return null;
    const type = await tx.leadershipStudyType.findUnique({ where: { id: typeId }, select: { id: true, name: true, track: true, isActive: true } });
    if (!type) fail("STUDY_TYPE_NOT_FOUND");
    if (!type.isActive && type.id !== current) fail("OPTION_INACTIVE");
    return { id: type.id, name: type.name, track: type.track };
  }
  if (!troopLevel(grants)) fail("LIST_EDIT_NEEDS_TROOP_LEVEL");
  const track = blank(input.newTrack);
  if (!track) fail("STUDY_TRACK_REQUIRED", { fields: ["study.newTrack"] });
  const name = cleanListName(typed);
  const existing = await studyTypeByName(tx, track, name);
  if (existing) return studyTypeForSession(tx, actor, grants, { typeId: existing }, current);
  const created = await tx.leadershipStudyType.create({
    data: { name, track, createdById: actor.userId, updatedById: actor.userId },
    select: { id: true, name: true, track: true },
  });
  await auditTx(tx, actor, "study_type.create", { resource: "study_type", id: created.id });
  return created;
}

// ============================================================ keeping the lists

const createCourseTypeInput = z.object({ name: nameSchema, notes: listNotes });
const updateCourseTypeInput = z.object({ typeId: idSchema, name: nameSchema.optional(), isActive: z.boolean().optional(), notes: listNotes });
const createStudyTypeInput = z.object({ name: nameSchema, track: z.enum(STUDY_TRACKS), notes: listNotes });
const updateStudyTypeInput = z.object({ typeId: idSchema, name: nameSchema.optional(), isActive: z.boolean().optional(), notes: listNotes });
const TYPE_KEYS = ["name", "isActive", "notes"];

async function listKeeper(tx: Tx, actor: Actor) {
  const grants = await actorGrants(tx, actor);
  if (!troopLevel(grants)) fail("LIST_EDIT_NEEDS_TROOP_LEVEL");
  return grants;
}

/** Adds a course to the list. */
export async function createCourseType(actor: Actor, input: z.input<typeof createCourseTypeInput>) {
  const data = parseInput(createCourseTypeInput, input);
  return inTransaction(async (tx) => {
    await listKeeper(tx, actor);
    if (await courseTypeByName(tx, data.name)) fail("LIST_NAME_TAKEN", { fields: ["name"] });
    const row = await tx.scoutingCourseType.create({ data: { name: data.name, notes: data.notes ?? "", createdById: actor.userId, updatedById: actor.userId } });
    await auditTx(tx, actor, "course_type.create", { resource: "course_type", id: row.id });
    return { id: row.id };
  });
}

/** Renames a course of the list (its sessions follow), deactivates or reactivates it, or changes its notes. */
export async function updateCourseType(actor: Actor, input: z.input<typeof updateCourseTypeInput>) {
  const { typeId, ...fields } = parseInput(updateCourseTypeInput, input);
  return inTransaction(async (tx) => {
    await listKeeper(tx, actor);
    const before = await tx.scoutingCourseType.findUnique({ where: { id: typeId } });
    if (!before) fail("COURSE_TYPE_NOT_FOUND");
    if (fields.name) {
      const other = await courseTypeByName(tx, fields.name);
      if (other && other !== typeId) fail("LIST_NAME_TAKEN", { fields: ["name"] });
    }
    const after = await tx.scoutingCourseType.update({ where: { id: typeId }, data: { ...fields, updatedById: actor.userId } });
    const changed = changedFields(before, after, TYPE_KEYS);
    if (changed.length) await auditTx(tx, actor, "course_type.update", { resource: "course_type", id: typeId }, { fields: changed.join(",") });
    return { changed };
  });
}

/** Adds a leadership study to the list, with its track (fixed). */
export async function createStudyType(actor: Actor, input: z.input<typeof createStudyTypeInput>) {
  const data = parseInput(createStudyTypeInput, input);
  return inTransaction(async (tx) => {
    await listKeeper(tx, actor);
    if (await studyTypeByName(tx, data.track, data.name)) fail("LIST_NAME_TAKEN", { fields: ["name"] });
    const row = await tx.leadershipStudyType.create({
      data: { name: data.name, track: data.track, notes: data.notes ?? "", createdById: actor.userId, updatedById: actor.userId },
    });
    await auditTx(tx, actor, "study_type.create", { resource: "study_type", id: row.id });
    return { id: row.id };
  });
}

/** Renames a study of the list (its sessions follow), deactivates or reactivates it, or changes its notes. Its track stays. */
export async function updateStudyType(actor: Actor, input: z.input<typeof updateStudyTypeInput>) {
  const { typeId, ...fields } = parseInput(updateStudyTypeInput, input);
  return inTransaction(async (tx) => {
    await listKeeper(tx, actor);
    const before = await tx.leadershipStudyType.findUnique({ where: { id: typeId } });
    if (!before) fail("STUDY_TYPE_NOT_FOUND");
    if (fields.name) {
      const other = await studyTypeByName(tx, before.track, fields.name);
      if (other && other !== typeId) fail("LIST_NAME_TAKEN", { fields: ["name"] });
    }
    const after = await tx.leadershipStudyType.update({ where: { id: typeId }, data: { ...fields, updatedById: actor.userId } });
    const changed = changedFields(before, after, TYPE_KEYS);
    if (changed.length) await auditTx(tx, actor, "study_type.update", { resource: "study_type", id: typeId }, { fields: changed.join(",") });
    return { changed };
  });
}

// ============================================================ the pages

/** Whoever reads members somewhere reads the lists; the participants shown are those they may read. */
async function reader(db: Tx, actor: Actor) {
  const grants = await actorGrants(db, actor);
  const visible = memberScopeWhere(grants, "members.read");
  if (!visible) fail("FORBIDDEN");
  return { grants, visible };
}

const yearsOf = (years: number[]) => (years.length ? { first: Math.min(...years), last: Math.max(...years) } : null);

/** The lists of courses and studies, each entry with its sessions' years and how many of its participants the reader sees. */
export async function getCourseListsScreen(actor: Actor) {
  return read(async (db) => {
    const { grants, visible } = await reader(db, actor);
    const participations = { where: { removedAt: null, member: visible }, select: { memberId: true } } as const;
    const [courses, studies] = await Promise.all([
      db.scoutingCourseType.findMany({
        orderBy: [{ isActive: "desc" }, { name: "asc" }],
        select: { id: true, name: true, isActive: true, notes: true, courses: { select: { year: true, participations } } },
      }),
      db.leadershipStudyType.findMany({
        orderBy: [{ isActive: "desc" }, { name: "asc" }],
        select: { id: true, name: true, track: true, isActive: true, notes: true, studies: { select: { year: true, participations } } },
      }),
    ]);
    const summary = (sessions: { year: number; participations: { memberId: string }[] }[]) => ({
      sessions: sessions.length,
      years: yearsOf(sessions.map((s) => s.year)),
      /** Members, not participations: a member who took the course twice counts once. */
      participants: new Set(sessions.flatMap((s) => s.participations.map((p) => p.memberId))).size,
    });
    return {
      courses: courses.map(({ courses: sessions, ...t }) => ({ ...t, ...summary(sessions) })),
      studies: studies.map(({ studies: sessions, ...t }) => ({ ...t, ...summary(sessions) })),
      can: { manage: troopLevel(grants) },
    };
  });
}

type ByMemberName = { member: { fullName: "asc" } } | { id: "asc" };
const participantSelect = (visible: NonNullable<ReturnType<typeof memberScopeWhere>>) =>
  ({
    where: { removedAt: null, member: visible },
    orderBy: [{ member: { fullName: "asc" } }, { id: "asc" }] as ByMemberName[],
    select: {
      id: true,
      completion: true,
      certificateRef: true,
      member: {
        select: {
          id: true,
          fullName: true,
          memberCode: true,
          unitMemberships: { where: { endDate: null }, select: { unit: { select: { title: true } } } },
        },
      },
    },
  }) as const;

type ParticipantRow = {
  id: string;
  completion: "COMPLETED" | "IN_PROGRESS" | "NOT_COMPLETED" | "UNKNOWN";
  certificateRef: string | null;
  member: { id: string; fullName: string; memberCode: string; unitMemberships: { unit: { title: string } }[] };
};
const participant = (p: ParticipantRow) => ({
  id: p.id,
  completion: p.completion,
  certificateRef: p.certificateRef,
  member: { id: p.member.id, fullName: p.member.fullName, memberCode: p.member.memberCode, unit: p.member.unitMemberships[0]?.unit.title ?? null },
});

/** A course of the list: its sessions, newest year first, each with the participants the reader may see. */
export async function getCourseTypeScreen(actor: Actor, typeId: string) {
  const id = parseInput(idSchema, typeId);
  return read(async (db) => {
    const { grants, visible } = await reader(db, actor);
    const type = await db.scoutingCourseType.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        isActive: true,
        notes: true,
        courses: {
          orderBy: [{ year: "desc" }, { startDate: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
          select: {
            id: true,
            year: true,
            level: true,
            organizerName: true,
            leaderName: true,
            location: true,
            startDate: true,
            endDate: true,
            notes: true,
            participations: participantSelect(visible),
          },
        },
      },
    });
    if (!type) fail("COURSE_TYPE_NOT_FOUND");
    const { courses, ...entry } = type;
    const sessions = courses.map(({ participations, ...s }) => ({ ...s, participants: participations.map(participant) }));
    return {
      type: entry,
      sessions,
      participants: new Set(sessions.flatMap((s) => s.participants.map((p) => p.member.id))).size,
      can: { manage: troopLevel(grants) },
    };
  });
}

/** A study of the list: the same. */
export async function getStudyTypeScreen(actor: Actor, typeId: string) {
  const id = parseInput(idSchema, typeId);
  return read(async (db) => {
    const { grants, visible } = await reader(db, actor);
    const type = await db.leadershipStudyType.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        track: true,
        isActive: true,
        notes: true,
        studies: {
          orderBy: [{ year: "desc" }, { startDate: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
          select: {
            id: true,
            year: true,
            leaderName: true,
            trainerQualification: true,
            location: true,
            startDate: true,
            endDate: true,
            notes: true,
            participations: participantSelect(visible),
          },
        },
      },
    });
    if (!type) fail("STUDY_TYPE_NOT_FOUND");
    const { studies, ...entry } = type;
    const sessions = studies.map(({ participations, ...s }) => ({ ...s, participants: participations.map(participant) }));
    return {
      type: entry,
      sessions,
      participants: new Set(sessions.flatMap((s) => s.participants.map((p) => p.member.id))).size,
      can: { manage: troopLevel(grants) },
    };
  });
}
