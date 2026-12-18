import { z } from "zod";
import { Prisma } from "@prisma/client";
import { holdsAt, memberScopeWhere, ORGANIZATION, roleGrants, type Grants } from "@/modules/access";
import { actorGrants, allowed, authorize, type Actor } from "./access";
import { auditTx, idSchema, inTransaction, parseInput, read, requiredTextSchema, type Tx } from "./common";
import { fail } from "./errors";
import { applyProposal, changedQuestions, healthFields, HEALTH_FIELDS, mergeAnswers, proposalOf, proposedSchema, type HealthField } from "./health-rules";
import { loadMember, memberTarget } from "./placement";
import { loadConfig } from "./config";
import { formView } from "./form-view";
import { healthForChange, storeHealth } from "./profile";

/**
 * The units' secretaries' health edits (increment 12a2; 12-offices.md §4;
 * D115 question 8, D117). The troop secretary, who writes health data for
 * the whole troop, has a setting that lets the units' secretaries propose
 * changes for their own members. A proposal changes nothing until the troop
 * secretary approves it; whoever opens the member's health page, or an
 * activity's health sheet, sees that it waits.
 *
 *   propose  members.health.propose and .read on the member, the setting on;
 *   decide   members.health.write for the whole troop, and never one's own;
 *   setting  members.health.write for the whole troop.
 *
 * The proposed answers live in the request while it waits, and nowhere else:
 * the audit log names the questions, and the database erases the answers
 * when the request is closed.
 */

const WRITE = "members.health.write";
const PROPOSE = "members.health.propose";
const SETTINGS = "health";
/** A refusal its author hasn't followed up stays on their home page this long. */
const REFUSED_SHOWN_DAYS = 30;

const decides = (grants: Grants) => holdsAt(grants, WRITE, ORGANIZATION);
const proposesSomewhere = (grants: Grants) => grants.grants.some((g) => roleGrants(g, PROPOSE));

/** Whether the troop secretary lets the units' secretaries propose health edits. */
export async function healthEditsOn(db: Tx): Promise<boolean> {
  return (await db.healthSettings.findUnique({ where: { id: SETTINGS }, select: { unitSecretariesPropose: true } }))?.unitSecretariesPropose ?? false;
}

/** Whether «التعديلات الصحية» is listed for the reader: the troop secretary always, a unit's secretary while they may propose. */
export async function seesHealthEdits(db: Tx, grants: Grants): Promise<boolean> {
  return decides(grants) || (proposesSomewhere(grants) && (await healthEditsOn(db)));
}

// ------------------------------------------------------------------ the setting

export async function setHealthEdits(actor: Actor, input: { on: boolean }) {
  const { on } = parseInput(z.object({ on: z.boolean() }), input);
  return inTransaction(async (tx) => {
    await authorize(tx, actor, WRITE, { kind: "organization" });
    if ((await healthEditsOn(tx)) === on) return { changed: false };
    await tx.healthSettings.update({ where: { id: SETTINGS }, data: { unitSecretariesPropose: on, updatedById: actor.userId } });
    await auditTx(tx, actor, "health.settings.update", { resource: "health_settings", id: SETTINGS }, { unitSecretariesPropose: on });
    return { changed: true };
  });
}

// ------------------------------------------------------------------ proposing

const proposeInput = z.object({
  memberId: idSchema,
  ...healthFields,
  /** The state of the answers the form was filled from (healthSeen). */
  seen: z.string().max(40),
  /** The waiting proposal the form started from, or none: it takes its place. */
  replaces: idSchema.nullable(),
});

const waitingFor = (tx: Tx, memberId: string) =>
  tx.healthChangeRequest.findFirst({ where: { memberId, status: "WAITING" }, select: { id: true, proposedById: true } });

async function close(tx: Tx, actor: Actor, id: string, status: "APPROVED" | "REFUSED" | "WITHDRAWN" | "REPLACED", note = "") {
  await tx.healthChangeRequest.update({
    where: { id },
    // The database erases the answers and sets the time itself (its clock).
    data: { status, values: Prisma.DbNull, closedById: actor.userId, closedAt: new Date(), note },
  });
}

export async function proposeHealthChange(actor: Actor, input: z.input<typeof proposeInput>) {
  const data = parseInput(proposeInput, input);
  return inTransaction(async (tx) => {
    await loadMember(tx, data.memberId);
    const target = memberTarget(data.memberId);
    const grants = await authorize(tx, actor, PROPOSE, target);
    if (!(await allowed(tx, grants, "members.health.read", target))) fail("FORBIDDEN");
    if (!(await healthEditsOn(tx))) fail("HEALTH_EDITS_OFF");
    const now = await healthForChange(tx, data.memberId, data.seen);
    const waiting = await waitingFor(tx, data.memberId);
    // Someone proposed, withdrew or decided meanwhile: look again first.
    if ((waiting?.id ?? null) !== data.replaces) fail("HEALTH_STALE");
    const { next, missing } = mergeAnswers(now, data);
    if (missing.length) fail("DETAILS_REQUIRED", { fields: missing });
    const fields = changedQuestions(now, next);
    if (!fields.length) fail("HEALTH_CHANGE_NONE");
    if (waiting) await close(tx, actor, waiting.id, "REPLACED");
    const { id } = await tx.healthChangeRequest.create({
      data: { memberId: data.memberId, fields, values: proposalOf(next, fields), proposedById: actor.userId },
      select: { id: true },
    });
    await auditTx(tx, actor, "member.health.propose", { resource: "member", id: data.memberId }, { request: id, fields: fields.join(","), replaces: waiting?.id });
    return { id };
  });
}

/** A waiting proposal, locked with its member's health data; what closing it needs. */
async function waitingForChange(tx: Tx, requestId: string, seen?: string) {
  const head = await tx.healthChangeRequest.findUnique({ where: { id: requestId }, select: { memberId: true } });
  if (!head) fail("HEALTH_CHANGE_NOT_FOUND");
  const now = await healthForChange(tx, head.memberId, seen);
  const row = await tx.healthChangeRequest.findUniqueOrThrow({ where: { id: requestId } });
  if (row.status !== "WAITING") fail("HEALTH_CHANGE_CLOSED");
  return { row, now };
}

const withdrawInput = z.object({ requestId: idSchema });

/** Taking back one's own proposal while it waits. */
export async function withdrawHealthChange(actor: Actor, input: z.input<typeof withdrawInput>) {
  const { requestId } = parseInput(withdrawInput, input);
  return inTransaction(async (tx) => {
    await actorGrants(tx, actor);
    const head = await tx.healthChangeRequest.findUnique({ where: { id: requestId }, select: { proposedById: true } });
    if (!head) fail("HEALTH_CHANGE_NOT_FOUND");
    if (head.proposedById !== actor.userId) fail("FORBIDDEN");
    const { row } = await waitingForChange(tx, requestId);
    await close(tx, actor, row.id, "WITHDRAWN");
    await auditTx(tx, actor, "member.health.withdraw", { resource: "member", id: row.memberId }, { request: row.id });
  });
}

// ------------------------------------------------------------------ deciding

/** The troop secretary's right over this member, and not over a proposal of their own. */
async function authorizeDecision(tx: Tx, actor: Actor, requestId: string) {
  const grants = await authorize(tx, actor, WRITE, { kind: "organization" });
  const head = await tx.healthChangeRequest.findUnique({ where: { id: requestId }, select: { memberId: true, proposedById: true } });
  if (!head) fail("HEALTH_CHANGE_NOT_FOUND");
  if (!(await allowed(tx, grants, WRITE, memberTarget(head.memberId)))) fail("FORBIDDEN");
  if (head.proposedById === actor.userId) fail("HEALTH_CHANGE_OWN");
}

const approveInput = z.object({ requestId: idSchema, seen: z.string().max(40) });

/**
 * Approving: the proposed answers replace the member's, the others stay.
 * `seen` is the state of the answers the approver's page compared with: what
 * is approved is what was on the screen.
 */
export async function approveHealthChange(actor: Actor, input: z.input<typeof approveInput>) {
  const { requestId, seen } = parseInput(approveInput, input);
  return inTransaction(async (tx) => {
    await authorizeDecision(tx, actor, requestId);
    const { row, now } = await waitingForChange(tx, requestId, seen);
    const next = applyProposal(now, proposedSchema.parse(row.values));
    await close(tx, actor, row.id, "APPROVED");
    await auditTx(tx, actor, "member.health.approve", { resource: "member", id: row.memberId }, { request: row.id, proposedBy: row.proposedById });
    return { changed: await storeHealth(tx, actor, row.memberId, now, next, { request: row.id, proposedBy: row.proposedById }) };
  });
}

const refuseInput = z.object({ requestId: idSchema, reason: requiredTextSchema(500) });

export async function refuseHealthChange(actor: Actor, input: z.input<typeof refuseInput>) {
  const { requestId, reason } = parseInput(refuseInput, input);
  return inTransaction(async (tx) => {
    await authorizeDecision(tx, actor, requestId);
    const { row } = await waitingForChange(tx, requestId);
    await close(tx, actor, row.id, "REFUSED", reason);
    // The reason stays on the request: it may say something medical.
    await auditTx(tx, actor, "member.health.refuse", { resource: "member", id: row.memberId }, { request: row.id, proposedBy: row.proposedById });
  });
}

// ------------------------------------------------------------------ reading

const known = (fields: readonly string[]) => HEALTH_FIELDS.filter((f): f is HealthField => fields.includes(f));
const BY = { select: { id: true, displayName: true } } as const;

/** The questions of each member's waiting proposal (the health sheet's marks); members without one are absent. */
export async function waitingQuestions(db: Tx, memberIds: readonly string[]): Promise<Map<string, HealthField[]>> {
  const rows = memberIds.length
    ? await db.healthChangeRequest.findMany({ where: { memberId: { in: [...memberIds] }, status: "WAITING" }, select: { memberId: true, fields: true } })
    : [];
  return new Map(rows.map((r) => [r.memberId, known(r.fields)]));
}

/**
 * The proposals part of a member's health page. Called by its screen once
 * the reading is authorized and logged: everyone who reads the member's
 * health data sees a waiting proposal and its answers, marked as waiting;
 * the past ones are for those who propose or decide.
 */
export async function loadHealthProposals(db: Tx, actor: Actor, grants: Grants, memberId: string) {
  const target = memberTarget(memberId);
  const [write, mayPropose, on] = await Promise.all([allowed(db, grants, WRITE, target), allowed(db, grants, PROPOSE, target), healthEditsOn(db)]);
  const decide = write && decides(grants);
  const [row, past] = await Promise.all([
    db.healthChangeRequest.findFirst({
      where: { memberId, status: "WAITING" },
      select: { id: true, fields: true, values: true, proposedAt: true, proposedBy: BY },
    }),
    decide || mayPropose
      ? db.healthChangeRequest.findMany({
          where: { memberId, status: { in: ["APPROVED", "REFUSED"] } },
          orderBy: [{ closedAt: "desc" }, { id: "desc" }],
          take: 5,
          select: { id: true, status: true, fields: true, proposedAt: true, proposedBy: BY, closedAt: true, closedBy: BY, note: true },
        })
      : [],
  ]);
  const mine = row?.proposedBy.id === actor.userId;
  return {
    waiting: row && {
      id: row.id,
      fields: known(row.fields),
      proposed: proposedSchema.parse(row.values),
      proposedAt: row.proposedAt,
      by: row.proposedBy.displayName,
      mine,
    },
    past: past.map((p) => ({
      id: p.id,
      approved: p.status === "APPROVED",
      fields: known(p.fields),
      proposedAt: p.proposedAt,
      by: p.proposedBy.displayName,
      closedAt: p.closedAt,
      closedBy: p.closedBy?.displayName ?? "",
      note: p.note,
    })),
    can: { propose: !write && mayPropose && on, decide: decide && row !== null && !mine, withdraw: mine },
  };
}

const LIST = {
  id: true,
  status: true,
  fields: true,
  proposedAt: true,
  closedAt: true,
  proposedBy: BY,
  closedBy: BY,
  member: {
    select: {
      id: true,
      fullName: true,
      memberCode: true,
      unitMemberships: { where: { endDate: null }, select: { unit: { select: { title: true } } } },
    },
  },
} satisfies Prisma.HealthChangeRequestSelect;

/** The members whose proposals the reader follows: all for the troop secretary, a unit's for its secretary. */
function followed(grants: Grants): Prisma.MemberWhereInput | null {
  return decides(grants) ? memberScopeWhere(grants, WRITE) : memberScopeWhere(grants, PROPOSE);
}

/**
 * «التعديلات الصحية»: the setting, the waiting proposals, and the last ones
 * decided. It names the members and the questions, never an answer or a
 * reason: those are on the member's health page, whose opening is logged.
 */
export async function getHealthEditsScreen(actor: Actor) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const member = followed(grants);
    if (!member) fail("FORBIDDEN");
    const [settings, waiting, closed] = await Promise.all([
      db.healthSettings.findUniqueOrThrow({ where: { id: SETTINGS } }),
      db.healthChangeRequest.findMany({ where: { status: "WAITING", member }, orderBy: [{ proposedAt: "asc" }, { id: "asc" }], select: LIST }),
      db.healthChangeRequest.findMany({
        where: { status: { in: ["APPROVED", "REFUSED"] }, member },
        orderBy: [{ closedAt: "desc" }, { id: "desc" }],
        take: 20,
        select: LIST,
      }),
    ]);
    const by = settings.updatedById ? await db.user.findUnique({ where: { id: settings.updatedById }, select: { displayName: true } }) : null;
    const line = (r: (typeof waiting)[number]) => ({
      id: r.id,
      status: r.status,
      fields: known(r.fields),
      member: { id: r.member.id, fullName: r.member.fullName, memberCode: r.member.memberCode, unit: r.member.unitMemberships[0]?.unit.title ?? null },
      by: r.proposedBy.displayName,
      mine: r.proposedBy.id === actor.userId,
      proposedAt: r.proposedAt,
      closedAt: r.closedAt,
      closedBy: r.closedBy?.displayName ?? null,
    });
    return {
      /** The health questions' names in the published form (13a). */
      form: formView(await loadConfig(db, "published")),
      setting: { on: settings.unitSecretariesPropose, changedAt: by ? settings.updatedAt : null, changedBy: by?.displayName ?? null },
      waiting: waiting.map(line),
      closed: closed.map(line),
      can: { decide: decides(grants) },
    };
  });
}

/**
 * The home page's counts: the proposals the reader may decide, and their own
 * refused lately with nothing proposed since for that member. Null: neither
 * concerns them.
 */
export async function countHealthEdits(actor: Actor) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const member = followed(grants);
    if (!member) return null;
    const toDecide = decides(grants)
      ? await db.healthChangeRequest.count({ where: { status: "WAITING", proposedById: { not: actor.userId }, member } })
      : 0;
    const refused = await db.healthChangeRequest.findMany({
      where: { status: "REFUSED", proposedById: actor.userId, closedAt: { gt: new Date(Date.now() - REFUSED_SHOWN_DAYS * 86_400_000) }, member },
      select: { memberId: true, proposedAt: true },
    });
    const since = refused.length
      ? await db.healthChangeRequest.groupBy({ by: ["memberId"], where: { memberId: { in: refused.map((r) => r.memberId) } }, _max: { proposedAt: true } })
      : [];
    const newest = new Map(since.map((s) => [s.memberId, s._max.proposedAt?.getTime() ?? 0]));
    return { toDecide, refused: refused.filter((r) => r.proposedAt.getTime() >= (newest.get(r.memberId) ?? 0)).length };
  });
}
