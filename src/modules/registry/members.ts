import { z } from "zod";
import { Prisma, type ActivityStatus, type MembershipEndReason, type MembershipStatus } from "@prisma/client";
import { allowed, authorize, type Actor } from "./access";
import { auditTx, dateSchema, idSchema, inTransaction, isoDay, parseInput, read, requiredTextSchema, textSchema } from "./common";
import { fail, RegistryError } from "./errors";
import { generateMemberCode, parseMemberCode } from "./member-code";
import { closeAllPlacements, loadMember, memberTarget } from "./placement";
import { readMemberView } from "./views";

const genderSchema = z.enum(["MALE", "FEMALE"]);
const activitySchema = z.enum(["ACTIVE", "INACTIVE", "AWAY"]);

// ================================================================= create

const createMemberInput = z.object({
  fullName: requiredTextSchema(150),
  gender: genderSchema.nullable().default(null),
  dateOfBirth: dateSchema.nullable().default(null),
  associationNumber: textSchema(50).nullable().default(null),
  activityStatus: activitySchema.nullable().default(null),
});

const CODE_ATTEMPTS = 5;

/**
 * Registers a member (registry status DRAFT, membership ACTIVE) with a new
 * random member code. Placement in a unit is a separate step. The date of
 * birth is personal data (class P): giving it needs members.personal.write.
 */
export async function createMember(actor: Actor, input: z.input<typeof createMemberInput>) {
  const data = parseInput(createMemberInput, input);
  for (let attempt = 1; ; attempt++) {
    const memberCode = generateMemberCode();
    try {
      return await inTransaction(async (tx) => {
        const grants = await authorize(tx, actor, "members.create", { kind: "organization" });
        if (data.dateOfBirth) await authorize(tx, actor, "members.personal.write", { kind: "organization" });
        const member = await tx.member.create({
          data: {
            memberCode,
            fullName: data.fullName,
            gender: data.gender,
            dateOfBirth: data.dateOfBirth,
            associationNumber: data.associationNumber || null,
            activityStatus: data.activityStatus,
            createdById: actor.userId,
            updatedById: actor.userId,
          },
        });
        await auditTx(tx, actor, "member.create", { resource: "member", id: member.id }, { memberCode, fullName: member.fullName });
        return readMemberView(tx, member.id, await allowed(tx, grants, "members.personal.read", memberTarget(member.id)));
      });
    } catch (err) {
      // A code already taken (1 in ~60 000 at 150 members): draw another.
      const codeTaken =
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002" &&
        JSON.stringify(err.meta ?? {}).includes("memberCode");
      if (!codeTaken) throw err;
      if (attempt >= CODE_ATTEMPTS) throw new RegistryError("CODE_GENERATION_FAILED");
    }
  }
}

const updateBasicsInput = z.object({
  memberId: idSchema,
  fullName: requiredTextSchema(150).optional(),
  gender: genderSchema.nullable().optional(),
  dateOfBirth: dateSchema.nullable().optional(),
  associationNumber: textSchema(50).nullable().optional(),
});

/**
 * Edits the core identity fields. The member code never changes. Each field
 * needs the write permission of its class: name, gender and association
 * number are general (members.write), the date of birth personal
 * (members.personal.write).
 */
export async function updateMemberBasics(actor: Actor, input: z.input<typeof updateBasicsInput>) {
  const { memberId, ...changes } = parseInput(updateBasicsInput, input);
  return inTransaction(async (tx) => {
    const before = await loadMember(tx, memberId);
    const target = memberTarget(before.id);
    const { dateOfBirth, ...general } = changes;
    const touchesPersonal = dateOfBirth !== undefined;
    const touchesGeneral = Object.values(general).some((v) => v !== undefined) || !touchesPersonal;
    const grants = await authorize(tx, actor, touchesGeneral ? "members.write" : "members.personal.write", target);
    if (touchesGeneral && touchesPersonal) await authorize(tx, actor, "members.personal.write", target);
    const data = {
      ...changes,
      ...(changes.associationNumber !== undefined ? { associationNumber: changes.associationNumber || null } : {}),
      updatedById: actor.userId,
    };
    const member = await tx.member.update({ where: { id: before.id }, data });
    const changed = Object.keys(changes).filter(
      (k) => JSON.stringify(before[k as keyof typeof before]) !== JSON.stringify(member[k as keyof typeof member]),
    );
    await auditTx(tx, actor, "member.update", { resource: "member", id: member.id }, { fields: changed.join(",") });
    return readMemberView(tx, member.id, await allowed(tx, grants, "members.personal.read", target));
  });
}

/**
 * Finds a member by code, however it was typed ("rf 1234 5678", Arabic-Indic
 * digits…). A member outside the reader's scope is refused, not returned.
 */
export async function findMemberByCode(actor: Actor, code: string) {
  const memberCode = parseMemberCode(code);
  if (!memberCode) return null;
  return read(async (db) => {
    const member = await db.member.findUnique({ where: { memberCode }, select: { id: true } });
    if (!member) return null;
    const grants = await authorize(db, actor, "members.read", memberTarget(member.id));
    return readMemberView(db, member.id, await allowed(db, grants, "members.personal.read", memberTarget(member.id)));
  });
}

// =============================================================== statuses

const membershipStatusInput = z.object({
  memberId: idSchema,
  toStatus: z.enum(["ACTIVE", "SUSPENDED"]),
  effectiveOn: dateSchema,
  reason: textSchema(500).default(""),
  /** The status the admin saw; if someone changed it meanwhile, nothing is changed. */
  expectedFrom: z.enum(["ACTIVE", "SUSPENDED", "ENDED"]).optional(),
});

/**
 * Suspends, reactivates or re-admits a member. Suspension keeps the placement;
 * re-admission after an end starts with no placement (place them again).
 * Ending a membership is endMembership().
 */
export async function changeMembershipStatus(actor: Actor, input: z.input<typeof membershipStatusInput>) {
  const data = parseInput(membershipStatusInput, input);
  return inTransaction(async (tx) => {
    const member = await loadMember(tx, data.memberId);
    await authorize(tx, actor, "members.status", memberTarget(member.id));
    if (data.expectedFrom && data.expectedFrom !== member.membershipStatus) fail("STATUS_STALE");
    if (data.toStatus === member.membershipStatus) fail("STATUS_UNCHANGED");
    const change = await tx.membershipStatusChange.create({
      data: {
        memberId: member.id,
        fromStatus: member.membershipStatus,
        toStatus: data.toStatus as MembershipStatus,
        effectiveOn: data.effectiveOn,
        reason: data.reason,
        changedById: actor.userId,
      },
    });
    await auditTx(tx, actor, "member.status", { resource: "member", id: member.id }, {
      from: member.membershipStatus,
      to: data.toStatus,
      effectiveOn: isoDay(data.effectiveOn),
    });
    return change;
  });
}

const endMembershipInput = z.object({
  memberId: idSchema,
  effectiveOn: dateSchema,
  endReason: z.enum(["WITHDREW", "TRANSFERRED_TO_ANOTHER_TROOP", "DECEASED", "OTHER"]),
  reason: textSchema(500).default(""),
  expectedFrom: z.enum(["ACTIVE", "SUSPENDED", "ENDED"]).optional(),
});

/**
 * Ends a member's membership of the troop, as one transaction: their
 * appointments, group memberships and unit membership end on `effectiveOn`
 * (kept as history), then the status becomes ENDED with its reason.
 */
export async function endMembership(actor: Actor, input: z.input<typeof endMembershipInput>) {
  const data = parseInput(endMembershipInput, input);
  if (data.endReason === "OTHER" && !data.reason) fail("END_REASON_REQUIRED");
  return inTransaction(async (tx) => {
    const member = await loadMember(tx, data.memberId);
    await authorize(tx, actor, "members.status", memberTarget(member.id));
    if (data.expectedFrom && data.expectedFrom !== member.membershipStatus) fail("STATUS_STALE");
    if (member.membershipStatus === "ENDED") fail("STATUS_UNCHANGED");
    const ended = await closeAllPlacements(tx, member.id, {
      date: data.effectiveOn,
      reason: `membership-ended: ${data.endReason}`,
      actor,
    });
    const change = await tx.membershipStatusChange.create({
      data: {
        memberId: member.id,
        fromStatus: member.membershipStatus,
        toStatus: "ENDED",
        endReason: data.endReason as MembershipEndReason,
        effectiveOn: data.effectiveOn,
        reason: data.reason,
        changedById: actor.userId,
      },
    });
    await auditTx(tx, actor, "member.end", { resource: "member", id: member.id }, {
      from: member.membershipStatus,
      endReason: data.endReason,
      effectiveOn: isoDay(data.effectiveOn),
      endedUnitMembership: ended.unitMembership,
      endedGroupMemberships: ended.groupMemberships,
      endedAssignments: ended.assignments,
    });
    return { change, ended };
  });
}

const activityInput = z.object({
  memberId: idSchema,
  toStatus: activitySchema,
  effectiveOn: dateSchema,
  reason: textSchema(500).default(""),
});

/** «ناشط / غير ناشط / مسافر»: recorded with its history; ends nothing by itself. */
export async function changeActivityStatus(actor: Actor, input: z.input<typeof activityInput>) {
  const data = parseInput(activityInput, input);
  return inTransaction(async (tx) => {
    const member = await loadMember(tx, data.memberId);
    await authorize(tx, actor, "members.status", memberTarget(member.id));
    if (data.toStatus === member.activityStatus) fail("STATUS_UNCHANGED");
    const change = await tx.activityStatusChange.create({
      data: {
        memberId: member.id,
        fromStatus: member.activityStatus,
        toStatus: data.toStatus as ActivityStatus,
        effectiveOn: data.effectiveOn,
        reason: data.reason,
        changedById: actor.userId,
      },
    });
    await auditTx(tx, actor, "member.activity", { resource: "member", id: member.id }, {
      from: member.activityStatus,
      to: data.toStatus,
      effectiveOn: isoDay(data.effectiveOn),
    });
    return change;
  });
}
