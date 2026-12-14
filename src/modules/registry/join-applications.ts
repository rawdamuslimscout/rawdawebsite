import { Prisma, type JoinNoteKind, type JoinRelation } from "@prisma/client";
import { z } from "zod";
import { holdsAt, ORGANIZATION, type Grants } from "@/modules/access";
import { actorGrants, authorize, type Actor } from "./access";
import { beirutToday } from "./activities";
import { auditTx, changedFields, dateSchema, idSchema, inTransaction, parseInput, read, textSchema, type Tx } from "./common";
import { fail, RegistryError } from "./errors";
import { PHONE_TYPED, toE164 } from "./phone";
import {
  ageOn,
  DECLARATION_VERSION,
  ERASABLE_STEPS,
  generateJoinReference,
  isOpenStep,
  MAX_CHILDREN,
  nextSteps,
  parseJoinReference,
  reasonRequired,
  type JoinStatus,
} from "./join-rules";
import { stageForAge } from "./stage-ages";

/**
 * Online join applications, received and followed up (increment 9a;
 * docs/platform/09-join-applications.md, decision D109).
 *
 * The website's form («قدّموا طلب الانتساب», /join/apply) sends one
 * submission: who filled it (anyone, saying who they are to the applicant,
 * question 1 (ج)) and the family's contact details, with one application
 * per child, up to five. Nothing about the registry goes back to the
 * website: the family gets a reference, never whether a child or a phone is
 * already known.
 *
 * In the system, `applications.read` reads them (the troop secretary and the
 * troop leader) and `applications.process` follows them up (the troop
 * secretary; question 11 (أ)): taking one, its steps, dated notes,
 * corrections while open, the form's settings, and «حذف بيانات الطلب» for
 * one declined, withdrawn or set aside (question 14 (ج)). Accepting, which
 * makes the member, and the fee are increment 9b (join-accepting.ts).
 *
 * The audit log never holds an application's personal data, since erasing
 * it must leave nothing behind: entries name the reference, the step and
 * the fields changed, never their values or the reasons' text.
 */

const READ = "applications.read" as const;
const PROCESS = "applications.process" as const;
const ORG = { kind: "organization" } as const;

const RELATIONS = ["FATHER", "MOTHER", "GUARDIAN", "SELF", "SIBLING", "RELATIVE", "FRIEND", "OTHER"] as const;
const STEPS = ["NEW", "IN_PROGRESS", "WAITING", "ACCEPTED", "DECLINED", "WITHDRAWN", "DISCARDED"] as const;
const NOTE_KINDS = ["CONTACT", "TRIAL", "NOTE"] as const;

const REFERENCE_ATTEMPTS = 6;
const PAGE_SIZE = 50;

const optionalText = (max: number) => textSchema(max).optional();
const phoneText = z.string().trim().max(40).refine((v) => PHONE_TYPED.test(v));
const year = z.number().int().min(1900).max(2200);

/** "" and whitespace are "not given". */
const given = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);

/** A typed phone and its E.164 form; a number that isn't recognisable is refused, naming its field. */
function phonePair(field: string, typed: string | null | undefined) {
  const value = given(typed);
  if (!value) return { typed: null, e164: null };
  const e164 = toE164(value);
  if (!e164) fail("JOIN_PHONE_INVALID", { fields: [field] });
  return { typed: value, e164 };
}

export const auditApplication = (
  tx: Tx,
  actor: Actor,
  verb: string,
  row: { id: string; reference: string },
  meta: Record<string, string | number | boolean | undefined> = {},
) => auditTx(tx, actor, `application.${verb}`, { resource: "join-application", id: row.id }, { reference: row.reference, ...meta });

// ====================================================================== the website

/** What the website shows: whether the form is open, the troop's message, the reply delay. */
export async function getPublicJoinSettings() {
  return read(async (db) => {
    const s = await db.joinSettings.findUnique({ where: { id: "join" } });
    return { isOpen: s?.isOpen ?? false, closedMessage: s?.closedMessage ?? "", replyDays: s?.replyDays ?? 7 };
  });
}

/** The lists the form offers: governorates and troops (labels only). */
export async function getJoinFormLookups() {
  return read(async (db) => {
    const [governorates, troops] = await Promise.all([
      db.governorate.findMany({ where: { isActive: true }, orderBy: [{ order: "asc" }, { labelAr: "asc" }], select: { id: true, labelAr: true } }),
      db.troop.findMany({
        where: { isActive: true },
        orderBy: [{ order: "asc" }, { labelAr: "asc" }],
        select: { id: true, labelAr: true, isOther: true, isNone: true },
      }),
    ]);
    return { governorates, troops };
  });
}

const childInput = z.object({
  fullName: z.string().trim().min(2).max(150),
  gender: z.enum(["MALE", "FEMALE"]),
  dateOfBirth: dateSchema,
  isRawdaPupil: z.boolean(),
  school: optionalText(150),
  schoolClass: optionalText(60),
  previousTroopId: idSchema.optional(),
  previousTroopOther: optionalText(150),
  scoutingSinceYear: year.optional(),
  relativesInTroop: optionalText(300),
});

const familyFields = {
  fillerName: z.string().trim().min(2).max(150),
  fillerRelation: z.enum(RELATIONS),
  fillerRelationOther: optionalText(60),
  fillerPhone: phoneText.optional(),
  fatherPhone: phoneText.optional(),
  motherPhone: phoneText.optional(),
  governorateId: idSchema.optional(),
  district: optionalText(100),
  heardFrom: optionalText(200),
  notes: optionalText(1000),
};

const receiveInput = z.object({
  ...familyFields,
  declaration: z.literal(true),
  children: z.array(childInput).min(1).max(MAX_CHILDREN),
});

export type JoinFormInput = z.input<typeof receiveInput>;

/** The family's part, checked: phones normalised, at least one parent's, the relation named when «غير ذلك». */
async function checkFamily(
  db: Tx,
  data: {
    fillerRelation: JoinRelation;
    fillerRelationOther?: string;
    fillerPhone?: string | null;
    fatherPhone?: string | null;
    motherPhone?: string | null;
    governorateId?: string | null;
  },
) {
  if (data.fillerRelation === "OTHER" && !given(data.fillerRelationOther)) fail("INVALID_INPUT", { fields: ["fillerRelationOther"] });
  const father = phonePair("fatherPhone", data.fatherPhone);
  const mother = phonePair("motherPhone", data.motherPhone);
  // A father or mother filling it gives their number as the parent's: no third number.
  const parent = data.fillerRelation === "FATHER" || data.fillerRelation === "MOTHER";
  const filler = parent ? { typed: null, e164: null } : phonePair("fillerPhone", data.fillerPhone);
  if (!father.typed && !mother.typed) fail("JOIN_PHONE_REQUIRED", { fields: ["fatherPhone", "motherPhone"] });
  if (data.governorateId) {
    const g = await db.governorate.findUnique({ where: { id: data.governorateId }, select: { isActive: true } });
    if (!g?.isActive) fail("INVALID_INPUT", { fields: ["governorateId"] });
  }
  return { father, mother, filler };
}

/**
 * One child's data, checked against today (Beirut) and the troop list.
 * Returns what is kept of the previous troop: its name only for «فوج آخر»,
 * the year only when a troop was named and it isn't «لا».
 */
async function checkChild(
  db: Tx,
  child: {
    dateOfBirth: Date;
    previousTroopId?: string | null;
    previousTroopOther?: string | null;
    scoutingSinceYear?: number | null;
  },
  prefix: string,
) {
  const today = beirutToday();
  if (child.dateOfBirth > today || child.dateOfBirth.getUTCFullYear() < 1900) fail("JOIN_BIRTH_DATE", { fields: [`${prefix}dateOfBirth`] });
  let troop: { isOther: boolean; isNone: boolean } | null = null;
  if (child.previousTroopId) {
    const found = await db.troop.findUnique({ where: { id: child.previousTroopId }, select: { isActive: true, isOther: true, isNone: true } });
    if (!found?.isActive) fail("INVALID_INPUT", { fields: [`${prefix}previousTroopId`] });
    if (found.isOther && !given(child.previousTroopOther)) fail("INVALID_INPUT", { fields: [`${prefix}previousTroopOther`] });
    troop = found;
  }
  const sinceYear = troop && !troop.isNone ? (child.scoutingSinceYear ?? null) : null;
  if (sinceYear != null) {
    if (sinceYear < child.dateOfBirth.getUTCFullYear() || sinceYear > today.getUTCFullYear()) {
      fail("INVALID_INPUT", { fields: [`${prefix}scoutingSinceYear`] });
    }
  }
  return { previousTroopOther: troop?.isOther ? (given(child.previousTroopOther) ?? "") : "", scoutingSinceYear: sinceYear };
}

/**
 * Receives a form from the website: no account, so the caller (the public
 * action) has already checked the timing token and the rate limits. Refused
 * while the form is closed. Returns the reference for the family, and the
 * reply delay to tell them.
 */
export async function receiveJoinApplication(input: JoinFormInput) {
  const data = parseInput(receiveInput, input);
  for (let attempt = 1; ; attempt++) {
    const reference = generateJoinReference();
    try {
      return await inTransaction(async (tx) => {
        const settings = await tx.joinSettings.findUnique({ where: { id: "join" } });
        if (!settings?.isOpen) fail("JOIN_FORM_CLOSED");
        const { father, mother, filler } = await checkFamily(tx, data);
        const kept = [];
        for (const [i, child] of data.children.entries()) kept.push(await checkChild(tx, child, `children.${i}.`));
        const now = new Date();
        const submission = await tx.joinSubmission.create({
          data: {
            reference,
            fillerName: data.fillerName,
            fillerRelation: data.fillerRelation,
            fillerRelationOther: data.fillerRelation === "OTHER" ? (data.fillerRelationOther ?? "") : "",
            fillerPhone: filler.typed,
            fillerPhoneE164: filler.e164,
            fatherPhone: father.typed,
            fatherPhoneE164: father.e164,
            motherPhone: mother.typed,
            motherPhoneE164: mother.e164,
            governorateId: data.governorateId ?? null,
            district: data.district ?? "",
            heardFrom: data.heardFrom ?? "",
            notes: data.notes ?? "",
            declarationVersion: DECLARATION_VERSION,
            declaredAt: now, // the database sets both times to its own clock
          },
        });
        for (const [i, child] of data.children.entries()) {
          await tx.joinApplication.create({
            data: {
              submissionId: submission.id,
              position: i + 1,
              fullName: child.fullName,
              gender: child.gender,
              dateOfBirth: child.dateOfBirth,
              birthYear: child.dateOfBirth.getUTCFullYear(),
              isRawdaPupil: child.isRawdaPupil,
              school: child.school ?? "",
              schoolClass: child.schoolClass ?? "",
              previousTroopId: child.previousTroopId ?? null,
              previousTroopOther: kept[i].previousTroopOther,
              scoutingSinceYear: kept[i].scoutingSinceYear,
              relativesInTroop: child.relativesInTroop ?? "",
            },
          });
        }
        // No account: the audit entry has no author. Never a name or a phone.
        await tx.auditLog.create({
          data: {
            action: "application.receive",
            adminId: null,
            resource: "join-submission",
            targetId: submission.id,
            meta: JSON.stringify({ reference, children: data.children.length }),
          },
        });
        return { reference, replyDays: settings.replyDays };
      });
    } catch (err) {
      // A reference already taken (1 in ~10 million per draw): draw another.
      const taken =
        err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002" && JSON.stringify(err.meta ?? {}).includes("reference");
      if (!taken) throw err;
      if (attempt >= REFERENCE_ATTEMPTS) throw new RegistryError("JOIN_REFERENCE_FAILED");
    }
  }
}

// ====================================================================== reading

async function readerGrants(db: Tx, actor: Actor) {
  return authorize(db, actor, READ, ORG);
}

const mayProcess = (grants: Grants) => holdsAt(grants, PROCESS, ORGANIZATION);

async function userNames(db: Tx, ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (!unique.length) return new Map<string, string>();
  const users = await db.user.findMany({ where: { id: { in: unique } }, select: { id: true, displayName: true } });
  return new Map(users.map((u) => [u.id, u.displayName]));
}

/** OPEN: new, in progress, waiting; UNPAID: accepted, «الاشتراك» not paid (9b). */
export type JoinListFilter = "OPEN" | "ALL" | "UNPAID" | JoinStatus;

/** The active stages with their ages, to name each applicant's stage (D110). */
const stagesWithAges = (db: Tx) =>
  db.stageDefinition.findMany({
    where: { isActive: true },
    orderBy: { order: "asc" },
    select: { id: true, labelAr: true, fromAge: true, untilAge: true },
  });

const listInput = z.object({
  filter: z.enum(["OPEN", "ALL", "UNPAID", ...STEPS]).default("OPEN"),
  q: textSchema(100).optional(),
  page: z.number().int().min(1).max(10_000).default(1),
});

/**
 * «طلبات الانتساب»: the applications by step, newest first, with the count of
 * each step. The search takes a reference, a phone (any of the form's three)
 * or part of a name.
 */
export async function listJoinApplications(actor: Actor, input: z.input<typeof listInput> = {}) {
  const { filter, q, page } = parseInput(listInput, input);
  return read(async (db) => {
    const grants = await readerGrants(db, actor);
    const where: Prisma.JoinApplicationWhereInput = {};
    if (filter === "OPEN") where.status = { in: ["NEW", "IN_PROGRESS", "WAITING"] };
    else if (filter === "UNPAID") Object.assign(where, { status: "ACCEPTED", feePaidOn: null });
    else if (filter !== "ALL") where.status = filter;
    const query = given(q);
    if (query) {
      const reference = parseJoinReference(query);
      const e164 = toE164(query);
      if (reference) where.submission = { reference };
      else if (e164 && /\d{6}/.test(query.replace(/\D/g, ""))) {
        where.submission = { OR: [{ fatherPhoneE164: e164 }, { motherPhoneE164: e164 }, { fillerPhoneE164: e164 }] };
      } else where.fullName = { contains: query, mode: "insensitive" };
    }
    // A new application nobody has taken after the days promised to the family is late.
    const settings = await db.joinSettings.findUnique({ where: { id: "join" }, select: { replyDays: true } });
    const replyDays = settings?.replyDays ?? 7;
    const lateBefore = new Date(Date.now() - replyDays * 86_400_000);
    const [total, rows, byStep, late, oldestNew, unpaid, stages] = await Promise.all([
      db.joinApplication.count({ where }),
      db.joinApplication.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { position: "asc" }],
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select: {
          id: true,
          position: true,
          fullName: true,
          gender: true,
          dateOfBirth: true,
          birthYear: true,
          isRawdaPupil: true,
          status: true,
          createdAt: true,
          erasedAt: true,
          feePaidOn: true,
          assignedTo: { select: { displayName: true } },
          submission: { select: { reference: true, _count: { select: { applications: true } } } },
        },
      }),
      db.joinApplication.groupBy({ by: ["status"], _count: { _all: true } }),
      db.joinApplication.count({ where: { status: "NEW", createdAt: { lt: lateBefore } } }),
      db.joinApplication.findFirst({ where: { status: "NEW" }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
      db.joinApplication.count({ where: { status: "ACCEPTED", feePaidOn: null } }),
      stagesWithAges(db),
    ]);
    const today = beirutToday();
    const counts = Object.fromEntries(STEPS.map((s) => [s, 0])) as Record<JoinStatus, number>;
    for (const g of byStep) counts[g.status] = g._count._all;
    return {
      filter,
      q: query ?? "",
      page,
      pageSize: PAGE_SIZE,
      total,
      counts,
      replyDays,
      late,
      unpaid,
      oldestNewAt: oldestNew?.createdAt ?? null,
      canProcess: mayProcess(grants),
      rows: rows.map((r) => {
        const age = r.dateOfBirth ? ageOn(r.dateOfBirth, today) : null;
        return {
          id: r.id,
          reference: r.submission.reference,
          position: r.position,
          siblings: r.submission._count.applications - 1,
          fullName: r.fullName,
          gender: r.gender,
          age,
          /** The stage of their age today (D110), or null outside the stages' ages. */
          stage: age === null ? null : (stageForAge(stages, age)?.labelAr ?? null),
          birthYear: r.birthYear,
          isRawdaPupil: r.isRawdaPupil,
          status: r.status as JoinStatus,
          receivedAt: r.createdAt,
          late: r.status === "NEW" && r.createdAt < lateBefore,
          erased: r.erasedAt !== null,
          /** Accepted: whether «الاشتراك» is paid. */
          feePaid: r.status === "ACCEPTED" ? r.feePaidOn !== null : null,
          assignedTo: r.assignedTo?.displayName ?? null,
        };
      }),
    };
  });
}

/** One application with its family's part, siblings, follow-up and history. */
export async function getJoinApplication(actor: Actor, id: string) {
  const applicationId = parseInput(idSchema, id);
  return read(async (db) => {
    const grants = await readerGrants(db, actor);
    const canProcess = mayProcess(grants);
    const row = await db.joinApplication.findUnique({
      where: { id: applicationId },
      include: {
        previousTroop: { select: { labelAr: true, isOther: true, isNone: true } },
        submission: {
          include: {
            governorate: { select: { labelAr: true } },
            applications: { orderBy: { position: "asc" }, select: { id: true, position: true, fullName: true, status: true, erasedAt: true } },
          },
        },
        notes: { orderBy: [{ day: "desc" }, { createdAt: "desc" }] },
        statusChanges: { orderBy: { changedAt: "asc" } },
      },
    });
    if (!row) fail("JOIN_APPLICATION_NOT_FOUND");
    const names = await userNames(db, [
      row.assignedToId,
      row.statusChangedById,
      row.erasedById,
      ...row.notes.flatMap((n) => [n.createdById, n.removedById]),
      ...row.statusChanges.map((c) => c.changedById),
    ]);
    const lookups = canProcess ? await getJoinFormLookups() : null;
    const settings = await db.joinSettings.findUnique({ where: { id: "join" }, select: { replyDays: true } });
    const stages = await stagesWithAges(db);
    const today = beirutToday();
    const age = row.dateOfBirth ? ageOn(row.dateOfBirth, today) : null;
    const status = row.status as JoinStatus;
    const s = row.submission;
    return {
      canProcess,
      today,
      replyDays: settings?.replyDays ?? 7,
      application: {
        id: row.id,
        position: row.position,
        fullName: row.fullName,
        gender: row.gender,
        dateOfBirth: row.dateOfBirth,
        birthYear: row.birthYear,
        age,
        /** The stage of their age today (D110), or null outside the stages' ages. */
        stage: age === null ? null : (stageForAge(stages, age)?.labelAr ?? null),
        ageWhenReceived: row.dateOfBirth ? ageOn(row.dateOfBirth, s.receivedAt) : null,
        isRawdaPupil: row.isRawdaPupil,
        school: row.school,
        schoolClass: row.schoolClass,
        previousTroopId: row.previousTroopId,
        previousTroop: row.previousTroop,
        previousTroopOther: row.previousTroopOther,
        scoutingSinceYear: row.scoutingSinceYear,
        relativesInTroop: row.relativesInTroop,
        status,
        statusReason: row.statusReason,
        statusChangedAt: row.statusChangedAt,
        statusChangedBy: row.statusChangedById ? (names.get(row.statusChangedById) ?? null) : null,
        assignedToId: row.assignedToId,
        assignedTo: row.assignedToId ? (names.get(row.assignedToId) ?? null) : null,
        receivedAt: row.createdAt,
        erasedAt: row.erasedAt,
        erasedBy: row.erasedById ? (names.get(row.erasedById) ?? null) : null,
        open: isOpenStep(status) && !row.erasedAt,
        nextSteps: row.erasedAt ? [] : nextSteps(status),
        erasable: !row.erasedAt && ERASABLE_STEPS.includes(status),
      },
      submission: {
        id: s.id,
        reference: s.reference,
        receivedAt: s.receivedAt,
        fillerName: s.fillerName,
        fillerRelation: s.fillerRelation,
        fillerRelationOther: s.fillerRelationOther,
        fillerPhone: s.fillerPhone,
        fillerPhoneE164: s.fillerPhoneE164,
        fatherPhone: s.fatherPhone,
        fatherPhoneE164: s.fatherPhoneE164,
        motherPhone: s.motherPhone,
        motherPhoneE164: s.motherPhoneE164,
        governorateId: s.governorateId,
        governorate: s.governorate?.labelAr ?? null,
        district: s.district,
        heardFrom: s.heardFrom,
        notes: s.notes,
        declarationVersion: s.declarationVersion,
        erasedAt: s.erasedAt,
        /** The family's part may be corrected while one of its children's applications is open. */
        open: !s.erasedAt && s.applications.some((a) => isOpenStep(a.status as JoinStatus)),
      },
      siblings: s.applications
        .filter((a) => a.id !== row.id)
        .map((a) => ({ id: a.id, position: a.position, fullName: a.fullName, status: a.status as JoinStatus, erased: a.erasedAt !== null })),
      notes: row.notes
        // Removed notes stay for those who process applications, with who and why.
        .filter((n) => canProcess || !n.removedAt)
        .map((n) => ({
          id: n.id,
          day: n.day,
          kind: n.kind,
          text: n.text,
          createdAt: n.createdAt,
          createdBy: n.createdById ? (names.get(n.createdById) ?? null) : null,
          removedAt: n.removedAt,
          removedBy: n.removedById ? (names.get(n.removedById) ?? null) : null,
          removeReason: n.removeReason,
          erased: n.erasedAt !== null,
        })),
      history: row.statusChanges.map((c) => ({
        id: c.id,
        from: c.fromStatus as JoinStatus,
        to: c.toStatus as JoinStatus,
        at: c.changedAt,
        by: c.changedById ? (names.get(c.changedById) ?? null) : null,
      })),
      lookups,
    };
  });
}

/** For the home card: new applications nobody has taken, and how long the oldest has waited. Null without access. */
export async function countNewJoinApplications(actor: Actor) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    if (!holdsAt(grants, READ, ORGANIZATION)) return null;
    const [count, oldest] = await Promise.all([
      db.joinApplication.count({ where: { status: "NEW" } }),
      db.joinApplication.findFirst({ where: { status: "NEW" }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    ]);
    const days = oldest ? Math.max(0, Math.floor((Date.now() - oldest.createdAt.getTime()) / 86_400_000)) : 0;
    return { count, oldestDays: days };
  });
}

// ====================================================================== following up

/** The application for a change: it exists, the actor processes applications, its data isn't erased. */
export async function applicationForChange(tx: Tx, actor: Actor, id: string) {
  await authorize(tx, actor, PROCESS, ORG);
  const row = await tx.joinApplication.findUnique({
    where: { id },
    include: { submission: { select: { id: true, reference: true, erasedAt: true } } },
  });
  if (!row) fail("JOIN_APPLICATION_NOT_FOUND");
  if (row.erasedAt) fail("JOIN_ERASED");
  return { ...row, status: row.status as JoinStatus, reference: row.submission.reference };
}

const idInput = z.object({ id: idSchema });

/** «استلام الطلب»: the actor takes it; a new one moves to «قيد المتابعة». */
export async function takeJoinApplication(actor: Actor, input: z.input<typeof idInput>) {
  const { id } = parseInput(idInput, input);
  return inTransaction(async (tx) => {
    const row = await applicationForChange(tx, actor, id);
    if (!isOpenStep(row.status)) fail("JOIN_CLOSED");
    const moving = row.status === "NEW";
    const { count } = await tx.joinApplication.updateMany({
      where: { id, status: row.status },
      data: {
        assignedToId: actor.userId,
        updatedById: actor.userId,
        ...(moving ? { status: "IN_PROGRESS" as const, statusReason: "", statusChangedById: actor.userId } : {}),
      },
    });
    if (!count) fail("JOIN_STATUS_STALE");
    await auditApplication(tx, actor, "take", row, moving ? { from: "NEW", to: "IN_PROGRESS" } : {});
    return undefined;
  });
}

const stepInput = z.object({
  id: idSchema,
  /** The step the reader saw: a change by someone else meanwhile is refused, not overwritten. */
  from: z.enum(STEPS),
  to: z.enum(STEPS),
  reason: optionalText(500),
});

/** Moves an application to another step (09 §3), with its reason when one is needed. */
export async function setJoinApplicationStep(actor: Actor, input: z.input<typeof stepInput>) {
  const data = parseInput(stepInput, input);
  return inTransaction(async (tx) => {
    const row = await applicationForChange(tx, actor, data.id);
    if (row.status !== data.from) fail("JOIN_STATUS_STALE");
    if (data.to === data.from) fail("JOIN_UNCHANGED");
    // Accepting makes the member: «قبول الطلب» (join-accepting.ts), never a plain step.
    if (data.to === "ACCEPTED") fail("JOIN_ACCEPT_VIA");
    if (!nextSteps(data.from).includes(data.to)) fail("JOIN_STEP_NOT_ALLOWED");
    const reason = given(data.reason) ?? "";
    if (reasonRequired(data.from, data.to) && !reason) fail("JOIN_REASON_REQUIRED", { fields: ["reason"] });
    const { count } = await tx.joinApplication.updateMany({
      where: { id: row.id, status: data.from },
      data: { status: data.to, statusReason: reason, statusChangedById: actor.userId, updatedById: actor.userId },
    });
    if (!count) fail("JOIN_STATUS_STALE");
    await auditApplication(tx, actor, "step", row, { from: data.from, to: data.to, reason: reason !== "" });
    return undefined;
  });
}

const noteInput = z.object({
  applicationId: idSchema,
  day: dateSchema,
  kind: z.enum(NOTE_KINDS),
  text: z.string().trim().min(1).max(1000),
});

/** A dated follow-up note: the family contacted, a trial meeting, anything else. */
export async function addJoinNote(actor: Actor, input: z.input<typeof noteInput>) {
  const data = parseInput(noteInput, input);
  return inTransaction(async (tx) => {
    const row = await applicationForChange(tx, actor, data.applicationId);
    const note = await tx.joinApplicationNote.create({
      data: { applicationId: row.id, day: data.day, kind: data.kind as JoinNoteKind, text: data.text, createdById: actor.userId },
    });
    await auditApplication(tx, actor, "note", row, { note: note.id, kind: data.kind });
    return { id: note.id };
  });
}

const removeNoteInput = z.object({ noteId: idSchema, reason: z.string().trim().min(1).max(500) });

/** A note written by mistake: removed with a reason, kept. */
export async function removeJoinNote(actor: Actor, input: z.input<typeof removeNoteInput>) {
  const data = parseInput(removeNoteInput, input);
  return inTransaction(async (tx) => {
    await authorize(tx, actor, PROCESS, ORG);
    const note = await tx.joinApplicationNote.findUnique({ where: { id: data.noteId }, select: { id: true, applicationId: true, removedAt: true } });
    if (!note) fail("JOIN_NOTE_NOT_FOUND");
    const row = await applicationForChange(tx, actor, note.applicationId);
    if (note.removedAt) fail("HISTORY_IMMUTABLE");
    await tx.joinApplicationNote.update({
      where: { id: note.id },
      data: { removedAt: new Date(), removedById: actor.userId, removeReason: data.reason },
    });
    await auditApplication(tx, actor, "note.remove", row, { note: note.id });
    return undefined;
  });
}

const CHILD_FIELDS = [
  "fullName",
  "gender",
  "dateOfBirth",
  "isRawdaPupil",
  "school",
  "schoolClass",
  "previousTroopId",
  "previousTroopOther",
  "scoutingSinceYear",
  "relativesInTroop",
] as const;

const correctChildInput = z.object({
  id: idSchema,
  fullName: z.string().trim().min(2).max(150).optional(),
  gender: z.enum(["MALE", "FEMALE"]).optional(),
  dateOfBirth: dateSchema.optional(),
  isRawdaPupil: z.boolean().optional(),
  school: optionalText(150),
  schoolClass: optionalText(60),
  previousTroopId: idSchema.nullable().optional(),
  previousTroopOther: optionalText(150),
  scoutingSinceYear: year.nullable().optional(),
  relativesInTroop: optionalText(300),
});

/** Corrects a child's data while the application is open (a misspelt name, a wrong date). The audit names the fields. */
export async function correctJoinApplication(actor: Actor, input: z.input<typeof correctChildInput>) {
  const { id, ...changes } = parseInput(correctChildInput, input);
  return inTransaction(async (tx) => {
    const row = await applicationForChange(tx, actor, id);
    if (!isOpenStep(row.status)) fail("JOIN_CLOSED");
    const next = {
      dateOfBirth: changes.dateOfBirth ?? row.dateOfBirth!,
      previousTroopId: changes.previousTroopId !== undefined ? changes.previousTroopId : row.previousTroopId,
      previousTroopOther: changes.previousTroopOther !== undefined ? changes.previousTroopOther : row.previousTroopOther,
      scoutingSinceYear: changes.scoutingSinceYear !== undefined ? changes.scoutingSinceYear : row.scoutingSinceYear,
    };
    const kept = await checkChild(tx, next, "");
    const data = { ...changes, previousTroopOther: kept.previousTroopOther, scoutingSinceYear: kept.scoutingSinceYear };
    const given_ = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
    const fields = changedFields(row as unknown as Record<string, unknown>, { ...row, ...given_ }, [...CHILD_FIELDS]);
    if (!fields.length) return undefined;
    // Absent fields are undefined: Prisma leaves them unchanged. The year of birth follows the date (database).
    await tx.joinApplication.update({ where: { id }, data: { ...data, updatedById: actor.userId } });
    await auditApplication(tx, actor, "correct", row, { fields: fields.join(",") });
    return undefined;
  });
}

const FAMILY_FIELDS = [
  "fillerName",
  "fillerRelation",
  "fillerRelationOther",
  "fillerPhone",
  "fatherPhone",
  "motherPhone",
  "governorateId",
  "district",
  "heardFrom",
  "notes",
] as const;

const correctFamilyInput = z.object({
  applicationId: idSchema,
  fillerName: familyFields.fillerName.optional(),
  fillerRelation: familyFields.fillerRelation.optional(),
  fillerRelationOther: optionalText(60),
  fillerPhone: phoneText.optional(),
  fatherPhone: phoneText.optional(),
  motherPhone: phoneText.optional(),
  governorateId: idSchema.nullable().optional(),
  district: optionalText(100),
  heardFrom: optionalText(200),
  notes: optionalText(1000),
});

/** Corrects the family's part while one of the form's applications is open. "" clears an optional value. */
export async function correctJoinFamily(actor: Actor, input: z.input<typeof correctFamilyInput>) {
  const { applicationId, ...changes } = parseInput(correctFamilyInput, input);
  return inTransaction(async (tx) => {
    const row = await applicationForChange(tx, actor, applicationId);
    const before = await tx.joinSubmission.findUniqueOrThrow({ where: { id: row.submissionId } });
    if (before.erasedAt) fail("JOIN_ERASED");
    const open = await tx.joinApplication.count({ where: { submissionId: before.id, status: { in: ["NEW", "IN_PROGRESS", "WAITING"] } } });
    if (!open) fail("JOIN_CLOSED");
    const pick = <K extends keyof typeof changes>(k: K, fallback: unknown) => (changes[k] !== undefined ? changes[k] : fallback);
    const merged = {
      fillerName: pick("fillerName", before.fillerName) as string,
      fillerRelation: pick("fillerRelation", before.fillerRelation) as JoinRelation,
      fillerRelationOther: pick("fillerRelationOther", before.fillerRelationOther) as string,
      fillerPhone: pick("fillerPhone", before.fillerPhone) as string | null,
      fatherPhone: pick("fatherPhone", before.fatherPhone) as string | null,
      motherPhone: pick("motherPhone", before.motherPhone) as string | null,
      governorateId: (given(pick("governorateId", before.governorateId) as string | null) ?? null) as string | null,
      district: pick("district", before.district) as string,
      heardFrom: pick("heardFrom", before.heardFrom) as string,
      notes: pick("notes", before.notes) as string,
    };
    const { father, mother, filler } = await checkFamily(tx, merged);
    const after = {
      ...merged,
      fillerRelationOther: merged.fillerRelation === "OTHER" ? merged.fillerRelationOther : "",
      fillerPhone: filler.typed,
      fatherPhone: father.typed,
      motherPhone: mother.typed,
    };
    const fields = changedFields(before as unknown as Record<string, unknown>, after, [...FAMILY_FIELDS]);
    if (!fields.length) return undefined;
    await tx.joinSubmission.update({
      where: { id: before.id },
      data: {
        ...after,
        fillerPhoneE164: filler.e164,
        fatherPhoneE164: father.e164,
        motherPhoneE164: mother.e164,
        updatedById: actor.userId,
      },
    });
    await auditApplication(tx, actor, "family.correct", row, { fields: fields.join(",") });
    return undefined;
  });
}

/**
 * «حذف بيانات الطلب» (question 14 (ج)): for an application declined,
 * withdrawn or set aside, erases the child's data, the step's reason and its
 * notes' text; then the family's part, once no child in the form keeps
 * data. The line stays (step, dates, gender, year of birth, pupil of the
 * school) so the figures stay true. Nothing can be changed afterwards.
 */
export async function eraseJoinApplication(actor: Actor, input: z.input<typeof idInput>) {
  const { id } = parseInput(idInput, input);
  return inTransaction(async (tx) => {
    const row = await applicationForChange(tx, actor, id);
    if (!ERASABLE_STEPS.includes(row.status)) fail("JOIN_ERASE_NOT_DECIDED");
    const now = new Date(); // the database sets the time itself
    await tx.joinApplication.update({
      where: { id },
      data: {
        fullName: "",
        dateOfBirth: null,
        school: "",
        schoolClass: "",
        previousTroopId: null,
        previousTroopOther: "",
        scoutingSinceYear: null,
        relativesInTroop: "",
        statusReason: "",
        erasedAt: now,
        erasedById: actor.userId,
        updatedById: actor.userId,
      },
    });
    await tx.joinApplicationNote.updateMany({ where: { applicationId: id }, data: { text: "", removeReason: null, erasedAt: now } });
    const kept = await tx.joinApplication.count({ where: { submissionId: row.submissionId, erasedAt: null } });
    if (!kept) {
      await tx.joinSubmission.update({
        where: { id: row.submissionId },
        data: {
          fillerName: "",
          fillerRelationOther: "",
          fillerPhone: null,
          fillerPhoneE164: null,
          fatherPhone: null,
          fatherPhoneE164: null,
          motherPhone: null,
          motherPhoneE164: null,
          governorateId: null,
          district: "",
          heardFrom: "",
          notes: "",
          erasedAt: now,
          erasedById: actor.userId,
          updatedById: actor.userId,
        },
      });
    }
    await auditApplication(tx, actor, "erase", row, { family: !kept });
    return undefined;
  });
}

// ====================================================================== the settings

/** The form's settings, for readers of applications; editable by those who process them. */
export async function getJoinSettings(actor: Actor) {
  return read(async (db) => {
    const grants = await readerGrants(db, actor);
    const s = await db.joinSettings.findUniqueOrThrow({ where: { id: "join" } });
    const names = await userNames(db, [s.updatedById]);
    return {
      isOpen: s.isOpen,
      closedMessage: s.closedMessage,
      replyDays: s.replyDays,
      updatedAt: s.updatedAt,
      updatedBy: s.updatedById ? (names.get(s.updatedById) ?? null) : null,
      canEdit: mayProcess(grants),
    };
  });
}

const settingsInput = z.object({
  isOpen: z.boolean(),
  closedMessage: optionalText(1000),
  replyDays: z.number().int().min(1).max(60),
});

/** Opens or closes the form (question 16), with the troop's message and the reply delay (question 6). */
export async function updateJoinSettings(actor: Actor, input: z.input<typeof settingsInput>) {
  const data = parseInput(settingsInput, input);
  return inTransaction(async (tx) => {
    await authorize(tx, actor, PROCESS, ORG);
    const before = await tx.joinSettings.findUniqueOrThrow({ where: { id: "join" } });
    await tx.joinSettings.update({
      where: { id: "join" },
      data: { isOpen: data.isOpen, closedMessage: data.closedMessage ?? "", replyDays: data.replyDays, updatedById: actor.userId },
    });
    await auditTx(tx, actor, "application.settings", { resource: "join-settings", id: "join" }, {
      isOpen: data.isOpen,
      replyDays: data.replyDays,
      opened: !before.isOpen && data.isOpen,
      closed: before.isOpen && !data.isOpen,
      message: (data.closedMessage ?? "") !== before.closedMessage,
    });
    return undefined;
  });
}
