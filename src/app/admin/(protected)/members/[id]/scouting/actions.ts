"use server";

import {
  addCourseParticipation,
  addDegreeRecord,
  addExternalPosition,
  addLeadershipMembership,
  addRankRecord,
  addScoutingTask,
  addStudyParticipation,
  addWoodBadge,
  removeScoutingEntry,
  setMemberHobbies,
  setMemberLanguages,
  updateCourse,
  updateCourseParticipation,
  updateDegreeRecord,
  updateExternalPosition,
  updateLeadershipMembership,
  updateRankRecord,
  updateScoutingDetails,
  updateScoutingTask,
  updateStudy,
  updateStudyParticipation,
  updateWoodBadge,
  type ScoutingRowKind,
} from "@/modules/registry";
import { registryAction, text } from "../../../_registry/action";
import type { ActionResult } from "../../../_registry/types";

/*
 * Scouting profile actions (sections 6–8). A bound row id only names the
 * entry the page shows; the service reads the member from the stored row and
 * checks the reader's permission on THAT member. The bound memberId is used
 * for nothing but refreshing the pages, except where a new row is added to
 * that member (the service then checks the permission on it).
 */

const paths = (memberId: string) => [`/admin/members/${memberId}`, `/admin/members/${memberId}/scouting`];
const checked = (form: FormData, name: string) => form.get(name) === "on";
const strings = (form: FormData, name: string) => form.getAll(name).filter((v): v is string => typeof v === "string");
const orNull = (form: FormData, name: string) => text(form, name) || null;
/** An input the form may leave out (an official field no longer asked, 13a): absent, the stored value is kept. */
const sent = (form: FormData, name: string) => (form.has(name) ? text(form, name) : undefined);

type OrgLevel = "TROOP";
type Completion = "UNKNOWN";
type Track = "COMMISSIONATE";

export async function updateScoutingDetailsAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateScoutingDetails(actor, {
      memberId,
      firstScoutingDate: sent(form, "firstScoutingDate"),
      associationJoinDate: sent(form, "associationJoinDate"),
      previousTroopId: orNull(form, "previousTroopId"),
      previousTroopOther: text(form, "previousTroopOther"),
    });
    return undefined;
  }, { revalidate: paths(memberId) });
}

// ------------------------------------------------------------ ranks and degrees

const rankForm = (form: FormData) => ({
  stageId: orNull(form, "stageId"),
  attainedOn: text(form, "attainedOn"),
  certificationRef: text(form, "certificationRef"),
  notes: text(form, "notes"),
});

export async function addRankAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await addRankRecord(actor, { memberId, rankId: text(form, "rankId"), ...rankForm(form) });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function updateRankAction(rankRecordId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateRankRecord(actor, { rankRecordId, ...rankForm(form) });
    return undefined;
  }, { revalidate: paths(memberId) });
}

const degreeForm = (form: FormData) => ({
  stageId: orNull(form, "stageId"),
  awardedOn: text(form, "awardedOn"),
  certificateRef: text(form, "certificateRef"),
  issuingAuthority: text(form, "issuingAuthority"),
  notes: text(form, "notes"),
});

export async function addDegreeAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await addDegreeRecord(actor, { memberId, degreeTypeId: text(form, "degreeTypeId"), ...degreeForm(form) });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function updateDegreeAction(degreeRecordId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateDegreeRecord(actor, { degreeRecordId, degreeTypeId: text(form, "degreeTypeId"), ...degreeForm(form) });
    return undefined;
  }, { revalidate: paths(memberId) });
}

// ------------------------------------------------------------ courses and studies

const participationForm = (form: FormData) => ({
  completion: (text(form, "completion") || "UNKNOWN") as Completion,
  certificateRef: text(form, "certificateRef"),
  notes: text(form, "notes"),
});

/** A session: its course (from the list, or a new name), its year and details. */
const courseForm = (form: FormData, prefix = "") => ({
  typeId: orNull(form, `${prefix}typeId`),
  newName: text(form, `${prefix}newName`),
  year: text(form, `${prefix}year`),
  level: orNull(form, `${prefix}level`) as OrgLevel | null,
  organizerName: text(form, `${prefix}organizerName`),
  leaderName: text(form, `${prefix}leaderName`),
  location: text(form, `${prefix}location`),
  startDate: text(form, `${prefix}startDate`),
  endDate: text(form, `${prefix}endDate`),
});

export async function addCourseAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    const courseId = orNull(form, "courseId");
    const course = courseForm(form, "course.");
    await addCourseParticipation(actor, {
      memberId,
      courseId,
      course: !courseId && (course.typeId || course.newName.trim()) ? course : undefined,
      ...participationForm(form),
    });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function updateCourseParticipationAction(participationId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateCourseParticipation(actor, { participationId, ...participationForm(form) });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function updateCourseAction(courseId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateCourse(actor, { courseId, ...courseForm(form), notes: text(form, "notes") });
    return undefined;
  }, { revalidate: paths(memberId) });
}

const studyForm = (form: FormData, prefix = "") => ({
  typeId: orNull(form, `${prefix}typeId`),
  newName: text(form, `${prefix}newName`),
  newTrack: (text(form, `${prefix}newTrack`) || null) as Track | null,
  year: text(form, `${prefix}year`),
  leaderName: text(form, `${prefix}leaderName`),
  trainerQualification: text(form, `${prefix}trainerQualification`),
  location: text(form, `${prefix}location`),
  startDate: text(form, `${prefix}startDate`),
  endDate: text(form, `${prefix}endDate`),
});

export async function addStudyAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    const studyId = orNull(form, "studyId");
    const study = studyForm(form, "study.");
    await addStudyParticipation(actor, {
      memberId,
      studyId,
      study: !studyId && (study.typeId || study.newName.trim()) ? study : undefined,
      ...participationForm(form),
    });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function updateStudyParticipationAction(participationId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateStudyParticipation(actor, { participationId, ...participationForm(form) });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function updateStudyAction(studyId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateStudy(actor, { studyId, ...studyForm(form), notes: text(form, "notes") });
    return undefined;
  }, { revalidate: paths(memberId) });
}

// ------------------------------------------------------------ wood badges and leadership bodies

const woodBadgeForm = (form: FormData) => ({
  awardedOn: text(form, "awardedOn"),
  issuingAuthority: text(form, "issuingAuthority"),
  studyParticipationId: orNull(form, "studyParticipationId"),
  notes: text(form, "notes"),
});

export async function addWoodBadgeAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await addWoodBadge(actor, { memberId, levelId: text(form, "levelId"), ...woodBadgeForm(form) });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function updateWoodBadgeAction(woodBadgeId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateWoodBadge(actor, { woodBadgeId, levelId: text(form, "levelId"), ...woodBadgeForm(form) });
    return undefined;
  }, { revalidate: paths(memberId) });
}

const leadershipForm = (form: FormData) => ({
  scopeName: text(form, "scopeName"),
  isCurrent: checked(form, "isCurrent"),
  startDate: text(form, "startDate"),
  endDate: text(form, "endDate"),
  appointingAuthority: text(form, "appointingAuthority"),
  notes: text(form, "notes"),
});

export async function addLeadershipAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await addLeadershipMembership(actor, { memberId, bodyId: text(form, "bodyId"), ...leadershipForm(form) });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function updateLeadershipAction(leadershipMembershipId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateLeadershipMembership(actor, { leadershipMembershipId, bodyId: text(form, "bodyId"), ...leadershipForm(form) });
    return undefined;
  }, { revalidate: paths(memberId) });
}

// ------------------------------------------------------------ positions outside the troop, tasks

const externalForm = (form: FormData) => ({
  title: text(form, "title"),
  level: orNull(form, "level") as OrgLevel | null,
  scopeName: text(form, "scopeName"),
  isCurrent: checked(form, "isCurrent"),
  startDate: text(form, "startDate"),
  endDate: text(form, "endDate"),
  appointingAuthority: text(form, "appointingAuthority"),
  description: text(form, "description"),
  notes: text(form, "notes"),
});

export async function addExternalPositionAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await addExternalPosition(actor, { memberId, ...externalForm(form) });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function updateExternalPositionAction(externalPositionId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateExternalPosition(actor, { externalPositionId, ...externalForm(form) });
    return undefined;
  }, { revalidate: paths(memberId) });
}

const taskForm = (form: FormData) => ({
  title: text(form, "title"),
  description: text(form, "description"),
  level: orNull(form, "level") as OrgLevel | null,
  location: text(form, "location"),
  startDate: text(form, "startDate"),
  endDate: text(form, "endDate"),
  appointingAuthority: text(form, "appointingAuthority"),
  relatedActivity: text(form, "relatedActivity"),
  notes: text(form, "notes"),
});

export async function addTaskAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await addScoutingTask(actor, { memberId, ...taskForm(form) });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function updateTaskAction(taskId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateScoutingTask(actor, { taskId, ...taskForm(form) });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function removeScoutingEntryAction(kind: ScoutingRowKind, id: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await removeScoutingEntry(actor, { kind, id, reason: text(form, "reason") });
    return undefined;
  }, { revalidate: paths(memberId) });
}

// ------------------------------------------------------------ section 8

/** "التركية، الإسبانية" or one per line. */
const names = (value: string) =>
  value
    .split(/[،,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

export async function setLanguagesAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await setMemberLanguages(actor, { memberId, languageIds: strings(form, "languageId"), others: names(text(form, "otherLanguages")) });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function setHobbiesAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    const otherNames = strings(form, "otherHobbyName");
    const otherNotes = strings(form, "otherHobbyNote");
    await setMemberHobbies(actor, {
      memberId,
      hobbies: strings(form, "hobbyId").map((hobbyId) => ({ hobbyId, notes: text(form, `hobbyNote.${hobbyId}`) })),
      others: otherNames
        .map((name, i) => ({ name: name.trim(), notes: otherNotes[i] ?? "" }))
        .filter((o) => o.name),
    });
    return undefined;
  }, { revalidate: paths(memberId) });
}
