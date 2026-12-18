import { holdsAt, ORGANIZATION, type Permission } from "@/modules/access";
import { allowed, authorize, type Actor } from "./access";
import { idSchema, parseInput, read, type Tx } from "./common";
import { keepsCourses } from "./course-lists";
import { fail } from "./errors";
import { loadMemberRecord } from "./history";
import { memberTarget } from "./placement";
import { loadCustomBlocks } from "./custom-fields";
import { loadMemberConfig } from "./member-config";
import { formView } from "./form-view";
import { currentRecordDocuments, recordDocumentStates } from "./record-documents";

/**
 * Read models of the scouting profile page (sections 6–8: scouting
 * information, leadership information, general information). All class G:
 * whoever reads the member's record (members.read) reads these sections.
 * Flags tell the page which forms to offer; the services check again.
 */

const OPTION = { id: true, labelAr: true, isActive: true } as const;
const ORDER = [{ order: "asc" as const }, { labelAr: "asc" as const }];

/** Inactive options stay listed when the member's data still uses them, so a stored answer isn't lost from the form. */
const listWhere = (inUse: (string | null | undefined)[]) => {
  const ids = inUse.filter((x): x is string => !!x);
  return { OR: [{ isActive: true }, ...(ids.length ? [{ id: { in: ids } }] : [])] };
};

/** Newest first by the given date, undated last, then by entry order. */
function byDateDesc<T>(rows: T[], date: (row: T) => Date | null | undefined, created: (row: T) => Date) {
  return [...rows].sort((a, b) => {
    const da = date(a)?.getTime();
    const db = date(b)?.getTime();
    if (da !== db) return da === undefined ? 1 : db === undefined ? -1 : db - da;
    return created(b).getTime() - created(a).getTime();
  });
}

/**
 * The scouting sections of one member. `internal` adds what only the registry
 * sees: notes, and records removed as wrong (with who removed them and why).
 * Without it (the member's own view) those are left out. Unticked languages and
 * hobbies are kept in the database but shown to nobody.
 */
export async function loadScoutingSections(db: Tx, memberId: string, internal: boolean) {
  const removed = internal ? {} : { removedAt: null };
  const extras = { removedAt: true, removedById: true, removeReason: true, notes: true, createdAt: true } as const;
  const m = await db.member.findUniqueOrThrow({
    where: { id: memberId },
    select: {
      firstScoutingDate: true,
      associationJoinDate: true,
      previousTroopId: true,
      previousTroop: { select: { labelAr: true, isOther: true, isNone: true, orgNodeId: true } },
      previousTroopOther: true,
      rankRecords: {
        where: removed,
        select: {
          id: true,
          rankId: true,
          rank: { select: { labelAr: true, stageId: true } },
          stageId: true,
          stage: { select: { labelAr: true } },
          attainedOn: true,
          certificationRef: true,
          ...extras,
        },
      },
      degreeRecords: {
        where: removed,
        select: {
          id: true,
          degreeTypeId: true,
          degreeType: { select: { labelAr: true } },
          stageId: true,
          stage: { select: { labelAr: true } },
          awardedOn: true,
          certificateRef: true,
          issuingAuthority: true,
          ...extras,
        },
      },
      courseParticipations: {
        where: removed,
        select: {
          id: true,
          completion: true,
          certificateRef: true,
          course: {
            select: {
              id: true,
              typeId: true,
              name: true,
              year: true,
              level: true,
              organizerName: true,
              leaderName: true,
              location: true,
              startDate: true,
              endDate: true,
              notes: true,
            },
          },
          ...extras,
        },
      },
      studyParticipations: {
        where: removed,
        select: {
          id: true,
          completion: true,
          certificateRef: true,
          study: {
            select: {
              id: true,
              typeId: true,
              name: true,
              track: true,
              year: true,
              leaderName: true,
              trainerQualification: true,
              location: true,
              startDate: true,
              endDate: true,
              notes: true,
            },
          },
          ...extras,
        },
      },
      woodBadges: {
        where: removed,
        select: {
          id: true,
          levelId: true,
          level: { select: { labelAr: true, order: true } },
          awardedOn: true,
          issuingAuthority: true,
          studyParticipationId: true,
          studyParticipation: { select: { study: { select: { name: true, year: true } } } },
          ...extras,
        },
      },
      leadershipMemberships: {
        where: removed,
        select: {
          id: true,
          bodyId: true,
          body: { select: { labelAr: true, order: true } },
          scopeName: true,
          isCurrent: true,
          startDate: true,
          endDate: true,
          appointingAuthority: true,
          ...extras,
        },
      },
      externalPositions: {
        where: removed,
        select: {
          id: true,
          title: true,
          level: true,
          scopeName: true,
          isCurrent: true,
          startDate: true,
          endDate: true,
          appointingAuthority: true,
          description: true,
          ...extras,
        },
      },
      scoutingTasks: {
        where: removed,
        select: {
          id: true,
          title: true,
          description: true,
          level: true,
          location: true,
          startDate: true,
          endDate: true,
          appointingAuthority: true,
          relatedActivity: true,
          ...extras,
        },
      },
      languages: {
        where: { removedAt: null },
        select: { id: true, languageId: true, language: { select: { labelAr: true, order: true } }, customName: true, createdAt: true },
      },
      hobbies: {
        where: { removedAt: null },
        select: { id: true, hobbyId: true, hobby: { select: { labelAr: true, order: true } }, customName: true, notes: true, createdAt: true },
      },
    },
  });

  const all = [
    ...m.rankRecords,
    ...m.degreeRecords,
    ...m.courseParticipations,
    ...m.studyParticipations,
    ...m.woodBadges,
    ...m.leadershipMemberships,
    ...m.externalPositions,
    ...m.scoutingTasks,
  ];
  const removers = all.flatMap((r) => (r.removedById ? [r.removedById] : []));
  const names = removers.length
    ? new Map(
        (await db.user.findMany({ where: { id: { in: [...new Set(removers)] } }, select: { id: true, displayName: true } })).map((u) => [u.id, u.displayName]),
      )
    : new Map<string, string>();
  const finish = <R extends { removedAt: Date | null; removedById: string | null; removeReason: string | null; notes: string; createdAt: Date }>(row: R) => {
    const { removedById, removeReason, removedAt, notes, createdAt: _created, ...rest } = row;
    return internal
      ? { ...rest, notes, removed: removedAt ? { at: removedAt, by: (removedById && names.get(removedById)) ?? null, reason: removeReason ?? "" } : null }
      : { ...rest, notes: "", removed: null };
  };
  /** The shared course or study notes are the registry's own, like a record's notes. */
  const sharedNotes = <S extends { notes: string }>(shared: S) => (internal ? shared : { ...shared, notes: "" });
  const created = (r: { createdAt: Date }) => r.createdAt;
  const byOrder = <T extends { createdAt: Date }>(rows: T[], order: (r: T) => number | null) =>
    [...rows].sort((a, b) => (order(a) ?? 999) - (order(b) ?? 999) || a.createdAt.getTime() - b.createdAt.getTime());
  const period = <T extends { isCurrent: boolean; startDate: Date | null; createdAt: Date }>(rows: T[]) =>
    byDateDesc(rows, (r) => r.startDate, created).sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent));
  /** Courses and studies: newest year first, then by start date. */
  const bySession = <T extends { session: { year: number; startDate: Date | null }; createdAt: Date }>(rows: T[]) =>
    byDateDesc(rows, (r) => r.session.startDate, created).sort((a, b) => b.session.year - a.session.year);

  const ranks = byDateDesc(m.rankRecords, (r) => r.attainedOn, created).map(finish);
  return {
    /** The last rank: the newest record by date (then by entry), among those not removed. */
    latestRankId: ranks.find((r) => !r.removed)?.id ?? null,
    details: {
      firstScoutingDate: m.firstScoutingDate,
      associationJoinDate: m.associationJoinDate,
      previousTroopId: m.previousTroopId,
      previousTroop: m.previousTroop
        ? { labelAr: m.previousTroop.labelAr, isOther: m.previousTroop.isOther, isNone: m.previousTroop.isNone, isOurs: m.previousTroop.orgNodeId !== null }
        : null,
      previousTroopOther: m.previousTroopOther,
    },
    ranks,
    degrees: byDateDesc(m.degreeRecords, (r) => r.awardedOn, created).map(finish),
    courses: bySession(m.courseParticipations.map((r) => ({ ...r, session: r.course }))).map(({ session: _s, ...r }) => ({ ...finish(r), course: sharedNotes(r.course) })),
    studies: bySession(m.studyParticipations.map((r) => ({ ...r, session: r.study }))).map(({ session: _s, ...r }) => ({ ...finish(r), study: sharedNotes(r.study) })),
    woodBadges: byOrder(m.woodBadges, (r) => r.level.order).map(finish),
    leadershipMemberships: period(m.leadershipMemberships).map(finish),
    externalPositions: period(m.externalPositions).map(finish),
    tasks: byDateDesc(m.scoutingTasks, (r) => r.startDate, created).map(finish),
    languages: byOrder(m.languages, (r) => r.language?.order ?? null).map(({ createdAt: _c, ...r }) => r),
    hobbies: byOrder(m.hobbies, (r) => r.hobby?.order ?? null).map(({ createdAt: _c, ...r }) => r),
  };
}

/**
 * The scouting profile page of a member: sections 6–8 and, read-only, the
 * placement the form's section 6 refers to (current unit and stage, groups,
 * appointments, activity status), which are managed on the record page.
 */
export async function getMemberScoutingScreen(actor: Actor, memberId: string) {
  const id = parseInput(idSchema, memberId);
  return read(async (db) => {
    const exists = await db.member.findUnique({ where: { id }, select: { id: true } });
    if (!exists) fail("MEMBER_NOT_FOUND");
    const target = memberTarget(id);
    const grants = await authorize(db, actor, "members.read", target);
    const may = (p: Permission) => allowed(db, grants, p, target);
    const [writeG, writeRecords, readP, readR, readH, upload, writeP, writeR, writeH] = await Promise.all([
      may("members.write"),
      may("records.write"),
      may("members.personal.read"),
      may("members.restricted.read"),
      may("members.health.read"),
      may("documents.upload"),
      may("members.personal.write"),
      may("members.restricted.write"),
      may("members.health.write"),
    ]);
    const record = await loadMemberRecord(db, id, false);
    const sections = await loadScoutingSections(db, id, true);
    const troopLevelRecords = holdsAt(grants, "records.write", ORGANIZATION);
    // Courses and studies: the records' writers, and the training leader (courses.write, D115).
    const writeCourses = writeRecords || (await may("courses.write"));
    const troopLevelCourses = keepsCourses(grants);

    const ranks = writeRecords
      ? await db.rank.findMany({ where: listWhere(sections.ranks.map((r) => r.rankId)), select: { ...OPTION, stageId: true }, orderBy: ORDER })
      : [];
    const stages = writeRecords
      ? await db.stageDefinition.findMany({
          where: listWhere([...sections.ranks.map((r) => r.stageId), ...sections.degrees.map((d) => d.stageId), ...ranks.map((r) => r.stageId)]),
          select: OPTION,
          orderBy: ORDER,
        })
      : [];
    const LIST = { id: true, name: true, isActive: true } as const;
    const inUse = (ids: string[]) => ({ OR: [{ isActive: true }, ...(ids.length ? [{ id: { in: ids } }] : [])] });
    const options = {
      troops: writeG
        ? await db.troop.findMany({ where: listWhere([sections.details.previousTroopId]), select: { ...OPTION, isOther: true, isNone: true }, orderBy: ORDER })
        : [],
      languages: writeG ? await db.language.findMany({ where: listWhere(sections.languages.map((l) => l.languageId)), select: OPTION, orderBy: ORDER }) : [],
      hobbies: writeG ? await db.hobby.findMany({ where: listWhere(sections.hobbies.map((h) => h.hobbyId)), select: OPTION, orderBy: ORDER }) : [],
      stages,
      /** Each rank with its stage (the combined ranks of 4b have none). */
      ranks,
      degreeTypes: writeRecords
        ? await db.degreeType.findMany({ where: listWhere(sections.degrees.map((d) => d.degreeTypeId)), select: OPTION, orderBy: ORDER })
        : [],
      woodBadgeLevels: writeRecords
        ? await db.woodBadgeLevel.findMany({ where: listWhere(sections.woodBadges.map((w) => w.levelId)), select: OPTION, orderBy: ORDER })
        : [],
      leadershipBodies: writeRecords
        ? await db.leadershipBody.findMany({ where: listWhere(sections.leadershipMemberships.map((l) => l.bodyId)), select: OPTION, orderBy: ORDER })
        : [],
      /** The lists of courses and studies (active, and those this member's sessions use), for a new session. */
      courseTypes: writeCourses
        ? await db.scoutingCourseType.findMany({ where: inUse(sections.courses.map((c) => c.course.typeId)), select: LIST, orderBy: { name: "asc" } })
        : [],
      studyTypes: writeCourses
        ? await db.leadershipStudyType.findMany({
            where: inUse(sections.studies.map((s) => s.study.typeId)),
            select: { ...LIST, track: true },
            orderBy: { name: "asc" },
          })
        : [],
      /** Existing sessions, newest year first, to add a participant to the same one. */
      courses: writeCourses
        ? await db.scoutingCourse.findMany({
            select: { id: true, typeId: true, name: true, year: true, level: true, location: true, startDate: true },
            orderBy: [{ year: "desc" }, { startDate: { sort: "desc", nulls: "last" } }, { name: "asc" }],
            take: 500,
          })
        : [],
      studies: writeCourses
        ? await db.leadershipStudy.findMany({
            select: { id: true, typeId: true, name: true, track: true, year: true, location: true, startDate: true },
            orderBy: [{ year: "desc" }, { startDate: { sort: "desc", nulls: "last" } }, { name: "asc" }],
            take: 500,
          })
        : [],
      /** This member's studies, for "earned through" on a wood badge. */
      memberStudies: sections.studies.filter((s) => !s.removed).map((s) => ({ id: s.id, name: s.study.name, year: s.study.year })),
    };

    // The form as this member is asked it (13c): a section outside their categories shows only what it holds.
    const config = await loadMemberConfig(db, id);
    const custom = await loadCustomBlocks(db, grants, id, ["scouting", "leadership", "general"], { config });

    // The state of each record's documents (increment 5c), for readers of their class: a record is class G, its documents P or above.
    const reads = { GENERAL: false, PERSONAL: readP, RESTRICTED: readR, HEALTH: readH } as const;
    const viewDocuments = readP || readR || readH;
    const documentStates = viewDocuments ? recordDocumentStates(await currentRecordDocuments(db, id), (c) => reads[c]) : new Map();

    return {
      custom,
      /** The official form's names, order and what it no longer asks (13a). */
      form: formView(config),
      member: {
        id: record.member.id,
        memberCode: record.member.memberCode,
        fullName: record.member.fullName,
        activityStatus: record.member.activityStatus,
      },
      placement: {
        unit: record.current.unit && { title: record.current.unit.unitTitle, stage: record.current.unit.stage, since: record.current.unit.startDate },
        groups: record.current.groups.map((g) => ({ id: g.id, name: g.groupName, since: g.startDate })),
        appointments: record.current.appointments.map((a) => ({ id: a.id, title: a.title, category: a.category, groupName: a.groupName, since: a.startDate })),
      },
      sections,
      options,
      /** By record ("KIND:id"): its current documents' state and count; records without any are absent. */
      documents: Object.fromEntries(documentStates) as Record<string, { state: "none" | "pending" | "verified" | "rejected"; count: number }>,
      can: {
        editDetails: writeG,
        editRecords: writeRecords,
        /** Removing a wrong record: troop-level records staff only (02 §8). */
        removeEntries: writeRecords && troopLevelRecords,
        editCourses: writeCourses,
        removeCourses: writeCourses && troopLevelCourses,
        /** Courses and studies are shared by their participants. */
        editShared: writeCourses && troopLevelCourses,
        /** Adding a name to the lists of courses and studies while recording a session: their keepers for the troop. */
        addListNames: writeCourses && troopLevelCourses,
        viewProfile: readP || readR,
        viewHealth: readH,
        /** The documents page, where each record's documents are. */
        viewDocuments,
        /** Adding a document to a record (the documents page checks the class and the record again). */
        uploadRecordDocuments: upload && writeRecords && (writeP || writeR || writeH),
      },
    };
  });
}
