import { Prisma } from "@prisma/client";
import { z } from "zod";
import { holdsAt, ORGANIZATION, type Grants, type Permission } from "@/modules/access";
import { authorize, type Actor } from "./access";
import { beirutToday } from "./activities";
import { auditTx, dateSchema, idSchema, inTransaction, isoDay, parseInput, read, textSchema, type Tx } from "./common";
import { fail, RegistryError } from "./errors";
import { applicationForChange, auditApplication } from "./join-applications";
import { generateMemberCode } from "./member-code";
import { genderWarnings, memberTarget } from "./placement";
import { stageAgesText } from "./stage-ages";
import { loadUnit } from "./structure";

/**
 * Accepting a join application (increment 9b; docs/platform/09 §3, D109,
 * D110). In one transaction the applicant becomes a member: the file
 * created («مسودّة», active) with a new member code and the form's data
 * (name, gender, date of birth; the parents' mobiles; the area; the school
 * and class), placed in the unit chosen from the joining day, and the
 * application «مقبول», linked to both. The unit is suggested by the stage of
 * the child's age on the joining day and the unit's gender (stage-ages.ts);
 * the person accepting may choose any unit. Then «الاشتراك» is followed up:
 * not paid, or paid on a day, with an optional note (question 12 (أ)).
 *
 * Accepting needs applications.process and, as for creating and placing any
 * member, members.create and members.personal.write for the troop and
 * placement.manage on the unit (the troop secretary holds them all). The
 * application's other data (who filled it, how they heard of the troop, the
 * notes) stays on the application. The database checks that an accepted
 * application has its member and placement, and that they never change.
 */

const PROCESS = "applications.process" as const;
const ORG = { kind: "organization" } as const;
const ACCEPT_FROM = ["IN_PROGRESS", "WAITING"] as const;
const CODE_ATTEMPTS = 5;

/** What the school field becomes when the child is a pupil of the troop's school. */
export const RAWDA_SCHOOL = "مدرسة روضة الفيحاء";

const ACCEPTING: readonly Permission[] = ["applications.process", "members.create", "members.personal.write", "placement.manage"];
const mayAccept = (grants: Grants) => ACCEPTING.every((p) => holdsAt(grants, p, ORGANIZATION));

/** The active stages with their ages, in order; the units with their stage and gender. */
async function stagesAndUnits(db: Tx) {
  const [stages, units] = await Promise.all([
    db.stageDefinition.findMany({
      where: { isActive: true },
      orderBy: { order: "asc" },
      select: { id: true, labelAr: true, fromAge: true, untilAge: true },
    }),
    db.orgNode.findMany({
      where: { kind: "unit" },
      orderBy: [{ order: "asc" }, { title: "asc" }],
      select: {
        id: true,
        title: true,
        unitProfile: { select: { gender: true } },
        stage: { select: { registryStage: { select: { id: true, isActive: true } } } },
      },
    }),
  ]);
  return {
    stages: stages.map((s) => ({ ...s, agesText: stageAgesText(s.fromAge, s.untilAge) })),
    units: units.map((u) => ({
      id: u.id,
      title: u.title,
      stageId: u.stage?.registryStage?.isActive ? u.stage.registryStage.id : null,
      gender: u.unitProfile?.gender ?? null,
    })),
  };
}

/**
 * Possible duplicates, shown before accepting; nothing is merged by itself
 * (09 §3): members, current or former, with the same name and date of birth
 * or a parent's mobile in common, and other applications for the same child.
 */
async function possibleDuplicates(
  db: Tx,
  grants: Grants,
  app: { id: string; fullName: string; dateOfBirth: Date | null },
  phones: string[],
) {
  const formerToo = holdsAt(grants, "members.former.read", ORGANIZATION);
  const sameChild = app.dateOfBirth
    ? { fullName: { equals: app.fullName.trim(), mode: "insensitive" as const }, dateOfBirth: app.dateOfBirth }
    : null;
  const members = await db.member.findMany({
    where: {
      ...(formerToo ? {} : { membershipStatus: { not: "ENDED" as const } }),
      OR: [
        ...(sameChild ? [sameChild] : []),
        ...(phones.length
          ? [{ family: { OR: [{ fatherPhoneE164: { in: phones } }, { motherPhoneE164: { in: phones } }] } }]
          : []),
      ],
    },
    take: 20,
    orderBy: { fullName: "asc" },
    select: {
      id: true,
      memberCode: true,
      fullName: true,
      dateOfBirth: true,
      membershipStatus: true,
      family: { select: { fatherPhoneE164: true, motherPhoneE164: true } },
      unitMemberships: { where: { endDate: null }, select: { unit: { select: { title: true } } } },
    },
  });
  const applications = sameChild
    ? await db.joinApplication.findMany({
        where: { id: { not: app.id }, erasedAt: null, ...sameChild },
        take: 10,
        orderBy: { createdAt: "desc" },
        select: { id: true, status: true, createdAt: true, submission: { select: { reference: true } } },
      })
    : [];
  return {
    members: members.map((m) => {
      const sameNameAndBirth =
        !!app.dateOfBirth &&
        m.fullName.trim().toLowerCase() === app.fullName.trim().toLowerCase() &&
        m.dateOfBirth?.getTime() === app.dateOfBirth.getTime();
      const samePhone = !!m.family && phones.some((p) => p === m.family!.fatherPhoneE164 || p === m.family!.motherPhoneE164);
      return {
        id: m.id,
        memberCode: m.memberCode,
        fullName: m.fullName,
        former: m.membershipStatus === "ENDED",
        unit: m.unitMemberships[0]?.unit.title ?? null,
        /** The same name and date of birth: maybe the same child. */
        sameChild: sameNameAndBirth,
        /** A parent's mobile in common: likely a brother or sister. */
        samePhone,
      };
    }),
    applications: applications.map((a) => ({ id: a.id, reference: a.submission.reference, status: a.status, receivedAt: a.createdAt })),
  };
}

/**
 * The application page's accepting part: for an application that may be
 * accepted, the stages, units and possible duplicates; for an accepted one,
 * its member, unit, joining day and fee. Readers of applications see the
 * accepted part; only those who may accept see the rest.
 */
export async function getJoinAcceptance(actor: Actor, id: string) {
  const applicationId = parseInput(idSchema, id);
  return read(async (db) => {
    const grants = await authorize(db, actor, "applications.read", ORG);
    const row = await db.joinApplication.findUnique({
      where: { id: applicationId },
      select: {
        id: true,
        status: true,
        fullName: true,
        gender: true,
        dateOfBirth: true,
        erasedAt: true,
        feePaidOn: true,
        feeNote: true,
        feeUpdatedAt: true,
        feeUpdatedById: true,
        member: { select: { id: true, memberCode: true, fullName: true } },
        unitMembership: { select: { startDate: true, unit: { select: { id: true, title: true } } } },
        submission: { select: { fatherPhoneE164: true, motherPhoneE164: true } },
      },
    });
    if (!row) fail("JOIN_APPLICATION_NOT_FOUND");
    const canProcess = holdsAt(grants, PROCESS, ORGANIZATION);

    if (row.status === "ACCEPTED" && row.member && row.unitMembership) {
      const by = row.feeUpdatedById
        ? (await db.user.findUnique({ where: { id: row.feeUpdatedById }, select: { displayName: true } }))?.displayName ?? null
        : null;
      return {
        kind: "accepted" as const,
        member: row.member,
        unit: row.unitMembership.unit,
        joinedOn: isoDay(row.unitMembership.startDate),
        fee: { paidOn: row.feePaidOn ? isoDay(row.feePaidOn) : null, note: row.feeNote, updatedAt: row.feeUpdatedAt, updatedBy: by },
        canFee: canProcess,
        today: isoDay(beirutToday()),
      };
    }

    const acceptable = !row.erasedAt && (ACCEPT_FROM as readonly string[]).includes(row.status);
    if (!acceptable || !mayAccept(grants)) return { kind: "none" as const, acceptable, allowed: mayAccept(grants) };

    const phones = [row.submission.fatherPhoneE164, row.submission.motherPhoneE164].filter((p): p is string => !!p);
    const [{ stages, units }, duplicates] = await Promise.all([
      stagesAndUnits(db),
      holdsAt(grants, "members.read", ORGANIZATION) ? possibleDuplicates(db, grants, row, phones) : Promise.resolve(null),
    ]);
    return {
      kind: "acceptable" as const,
      from: row.status as (typeof ACCEPT_FROM)[number],
      today: isoDay(beirutToday()),
      child: { gender: row.gender, dateOfBirth: row.dateOfBirth ? isoDay(row.dateOfBirth) : null },
      stages,
      units,
      duplicates,
    };
  });
}

const acceptInput = z.object({
  id: idSchema,
  /** The step the reader saw: a change by someone else meanwhile is refused, not overwritten. */
  from: z.enum(ACCEPT_FROM),
  unitId: idSchema,
  joinedOn: dateSchema,
});

const memberCodeTaken = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError &&
  err.code === "P2002" &&
  JSON.stringify(err.meta ?? {}).includes("memberCode");

/** «قبول الطلب»: the member created, with the form's data, and placed; the application «مقبول». */
export async function acceptJoinApplication(actor: Actor, input: z.input<typeof acceptInput>) {
  const data = parseInput(acceptInput, input);
  for (let attempt = 1; ; attempt++) {
    const memberCode = generateMemberCode();
    try {
      return await inTransaction((tx) => accept(tx, actor, data, memberCode));
    } catch (err) {
      // A code already taken: draw another, as when creating a member.
      if (!memberCodeTaken(err)) throw err;
      if (attempt >= CODE_ATTEMPTS) throw new RegistryError("CODE_GENERATION_FAILED");
    }
  }
}

async function accept(tx: Tx, actor: Actor, data: z.output<typeof acceptInput>, memberCode: string) {
  const row = await applicationForChange(tx, actor, data.id);
  if (row.status !== data.from) fail("JOIN_STATUS_STALE");
  if (!(ACCEPT_FROM as readonly string[]).includes(row.status)) fail("JOIN_ACCEPT_FROM");
  // As for creating a member with a date of birth and placing one (members.ts, placement.ts).
  await authorize(tx, actor, "members.create", ORG);
  await authorize(tx, actor, "members.personal.write", ORG);
  const unit = await loadUnit(tx, data.unitId);
  await authorize(tx, actor, "placement.manage", { kind: "unit", unitId: unit.id });
  const s = await tx.joinSubmission.findUniqueOrThrow({ where: { id: row.submissionId } });

  // The previous troop, from applications sent before 2026-12-14 that gave it (class G);
  // «فوج آخر» only with its name, as the member's file asks.
  const troop = row.previousTroopId
    ? await tx.troop.findUnique({ where: { id: row.previousTroopId }, select: { id: true, isOther: true } })
    : null;
  const previousTroop = troop && (!troop.isOther || row.previousTroopOther.trim()) ? troop : null;
  if (previousTroop) await authorize(tx, actor, "members.write", ORG);

  const member = await tx.member.create({
    data: {
      memberCode,
      fullName: row.fullName,
      gender: row.gender,
      dateOfBirth: row.dateOfBirth,
      ...(previousTroop
        ? { previousTroopId: previousTroop.id, previousTroopOther: previousTroop.isOther ? row.previousTroopOther.trim() : null }
        : {}),
      createdById: actor.userId,
      updatedById: actor.userId,
    },
  });
  await auditTx(tx, actor, "member.create", { resource: "member", id: member.id }, {
    memberCode,
    fullName: member.fullName,
    application: row.reference,
  });
  await authorize(tx, actor, "placement.manage", memberTarget(member.id));

  // The family's mobiles, the area, the school: as the profile's services write them.
  const personal: string[] = [];
  if (s.fatherPhone || s.motherPhone) {
    await tx.memberFamily.create({
      data: {
        memberId: member.id,
        fatherPhone: s.fatherPhone,
        fatherPhoneE164: s.fatherPhoneE164,
        motherPhone: s.motherPhone,
        motherPhoneE164: s.motherPhoneE164,
        updatedById: actor.userId,
      },
    });
    if (s.fatherPhone) personal.push("fatherPhone");
    if (s.motherPhone) personal.push("motherPhone");
  }
  if (personal.length) {
    await auditTx(tx, actor, "member.personal.update", { resource: "member", id: member.id }, { fields: personal.join(",") });
  }
  if (s.governorateId || s.district) {
    const address = await tx.memberAddress.create({
      data: {
        memberId: member.id,
        governorateId: s.governorateId,
        district: s.district || null,
        isCurrent: true,
        createdById: actor.userId,
        updatedById: actor.userId,
      },
    });
    await auditTx(tx, actor, "member.address.add", { resource: "member", id: member.id }, { entry: address.id });
  }
  const school = row.isRawdaPupil ? RAWDA_SCHOOL : row.school.trim();
  if (school) {
    const education = await tx.memberEducation.create({
      data: {
        memberId: member.id,
        institutionName: school,
        currentLevel: row.schoolClass.trim() || null,
        isCurrent: true,
        createdById: actor.userId,
        updatedById: actor.userId,
      },
    });
    await auditTx(tx, actor, "member.education.add", { resource: "member", id: member.id }, { entry: education.id });
  }

  // The placement, from the joining day.
  const unitMembership = await tx.unitMembership.create({
    data: { memberId: member.id, unitId: unit.id, startDate: data.joinedOn, createdById: actor.userId },
  });
  // Another gender's unit: a warning, as for any placement, never a block.
  const warnings = genderWarnings(member, unit);
  await auditTx(tx, actor, "placement.unit.join", { resource: "member", id: member.id }, {
    unitMembershipId: unitMembership.id,
    unitId: unit.id,
    startDate: isoDay(data.joinedOn),
    warnings: warnings.map((w) => w.code).join(",") || undefined,
    application: row.reference,
  });

  // The application «مقبول», with its member and placement (the database checks both).
  const { count } = await tx.joinApplication.updateMany({
    where: { id: row.id, status: data.from },
    data: {
      status: "ACCEPTED",
      statusReason: "",
      statusChangedById: actor.userId,
      updatedById: actor.userId,
      memberId: member.id,
      unitMembershipId: unitMembership.id,
    },
  });
  if (!count) fail("JOIN_STATUS_STALE");
  await auditApplication(tx, actor, "accept", row, { from: data.from, member: memberCode, unit: unit.id, joinedOn: isoDay(data.joinedOn) });
  return { memberId: member.id, memberCode, warnings };
}

const feeInput = z.object({
  id: idSchema,
  paid: z.boolean(),
  paidOn: dateSchema.optional(),
  note: textSchema(300).default(""),
});

/** «الاشتراك» of an accepted application: not paid, or paid on a day; an optional note. No amount is held. */
export async function setJoinFee(actor: Actor, input: z.input<typeof feeInput>) {
  const data = parseInput(feeInput, input);
  if (data.paid && !data.paidOn) fail("INVALID_INPUT", { fields: ["paidOn"] });
  return inTransaction(async (tx) => {
    const row = await applicationForChange(tx, actor, data.id);
    if (row.status !== "ACCEPTED") fail("JOIN_FEE_NOT_ACCEPTED");
    const paidOn = data.paid ? data.paidOn! : null;
    const note = data.note.trim();
    const unchanged = (row.feePaidOn?.getTime() ?? null) === (paidOn?.getTime() ?? null) && row.feeNote === note;
    if (unchanged) return { changed: false };
    await tx.joinApplication.update({
      where: { id: row.id },
      data: { feePaidOn: paidOn, feeNote: note, feeUpdatedById: actor.userId, updatedById: actor.userId },
    });
    // The note's text stays out of the log, as every application's text.
    await auditApplication(tx, actor, "fee", row, { paid: data.paid, note: note !== "" });
    return { changed: true };
  });
}
