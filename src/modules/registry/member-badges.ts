import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { confersAny, evaluate, holdsAt, memberScopeWhere, ORGANIZATION, type Grants, type ResolvedTarget } from "@/modules/access";
import { actorGrants, authorize, type Actor } from "./access";
import { beirutToday, resolvedMembers } from "./activities";
import { badgeStatus, checkRule, isOverdue, medalEarnedOn, missingText, presentationState } from "./badge-progress";
import { badgePictureUrl, badgeSlug, unitBadgeGuide } from "./badges";
import { auditTx, changedFields, dateSchema, idSchema, inTransaction, parseInput, read, requiredTextSchema, textSchema, type Tx } from "./common";
import { fail } from "./errors";
import { loadMember, memberTarget } from "./placement";
import { loadUnit } from "./structure";

/**
 * Members' badges (increment 8b; docs/platform/08-badges-progression.md,
 * decisions D106 and D108): the badges a member chose, the requirements they
 * passed, the badge earned and presented, and the medals of the scouts' guide.
 *
 * Who gives the badges (the user, 2026-12-14): `badges.manage`, held by the
 * troop secretary for the whole troop; the troop leader (D126) may give it
 * to the unit leaders and to the unit secretaries, for the members of their
 * own unit («من يمنح الشارات» on /admin/badges, which edits the two roles).
 * They do everything: choose, tick requirements, award, present, correct,
 * stop, resume and remove. Removing keeps the row, with who and why (08 §4,
 * rule 8): nothing is deleted.
 *
 * Reading: whoever reads the member's general data (members.read), or gives
 * them badges (08 §5, question 5). The member sees their own in «حسابي»
 * without notes or examiners (question 16).
 *
 * The database holds the rules (migration 20261214180000_member_badges): the
 * badge from the guide of the member's unit, the unit filled in, one open
 * choice per badge, earning only when the rule holds, frozen requirements
 * once earned or stopped, dates in order and none in the future. The checks
 * here explain a refusal before the database makes it.
 *
 * The audit log names the badge entry and the fields changed, never their
 * text; reasons for undoing an award are logged as for revoked roles.
 */

const MANAGE = "badges.manage" as const;

const mayRead = (grants: Grants, target: ResolvedTarget) => evaluate(grants, "members.read", target) || evaluate(grants, MANAGE, target);

const optionalText = (max: number) => textSchema(max).optional();
const optionalDay = z.union([z.literal(""), dateSchema]).nullable().optional();

/** The member and the reader's grants; FORBIDDEN unless the reader may see the member's badges. */
async function readableMember(db: Tx, actor: Actor, memberId: string) {
  const grants = await actorGrants(db, actor);
  const member = (await resolvedMembers(db, [memberId])).get(memberId);
  if (!member) fail("MEMBER_NOT_FOUND");
  if (!mayRead(grants, member.target)) fail("FORBIDDEN");
  return { grants, member };
}

/** A member's badge for a change: it exists, the actor gives badges to its member, it isn't removed. */
async function badgeForChange(tx: Tx, actor: Actor, memberBadgeId: string) {
  const row = await tx.memberBadge.findUnique({
    where: { id: memberBadgeId },
    include: { badge: { select: { key: true, passCount: true } } },
  });
  if (!row) fail("MEMBER_BADGE_NOT_FOUND");
  await authorize(tx, actor, MANAGE, memberTarget(row.memberId));
  if (row.removedAt) fail("MEMBER_BADGE_REMOVED");
  return row;
}

const auditBadge = (
  tx: Tx,
  actor: Actor,
  verb: string,
  row: { id: string; memberId: string; badge: { key: string } },
  meta: Record<string, string | number | boolean | undefined> = {},
) => auditTx(tx, actor, `member.badge.${verb}`, { resource: "member", id: row.memberId }, { entry: row.id, badge: row.badge.key, ...meta });

/** In progress, not entered later: requirements may be ticked, the badge stopped or awarded. */
function assertInProgress(row: { earnedOn: Date | null; stoppedOn: Date | null; enteredLater: boolean }) {
  if (row.enteredLater) fail("BADGE_ENTERED_LATER");
  if (row.earnedOn) fail("BADGE_FROZEN");
  if (row.stoppedOn) fail("BADGE_STOPPED");
}

// ====================================================================== choosing

const chooseInput = z.object({
  memberId: idSchema,
  badgeId: idSchema,
  chosenOn: dateSchema,
  notes: optionalText(1000),
});

/**
 * A badge the member chose (rule 3: the member chooses, the secretary records
 * it), from the guide of their unit. The database fills the unit in and
 * refuses a badge of another guide, a withdrawn one, or one already open.
 */
export async function chooseBadge(actor: Actor, input: z.input<typeof chooseInput>) {
  const data = parseInput(chooseInput, input);
  return inTransaction(async (tx) => {
    await loadMember(tx, data.memberId);
    await authorize(tx, actor, MANAGE, memberTarget(data.memberId));
    const badge = await tx.badge.findUnique({ where: { id: data.badgeId }, select: { key: true } });
    if (!badge) fail("BADGE_NOT_FOUND");
    const row = await tx.memberBadge.create({
      data: {
        memberId: data.memberId,
        badgeId: data.badgeId,
        chosenOn: data.chosenOn,
        notes: data.notes ?? "",
        createdById: actor.userId,
        updatedById: actor.userId,
      },
    });
    await auditBadge(tx, actor, "choose", { ...row, badge });
    return { id: row.id };
  });
}

const earlierInput = z.object({
  memberId: idSchema,
  badgeId: idSchema,
  earnedOn: dateSchema,
  presentedOn: optionalDay,
  presentedAt: optionalText(200),
  notes: optionalText(1000),
});

/**
 * A badge earned before the system (question 18): the day earned only, no
 * requirements, marked «أُدخلت لاحقًا». From any guide (the member may have
 * earned it in an earlier stage).
 */
export async function enterEarlierBadge(actor: Actor, input: z.input<typeof earlierInput>) {
  const data = parseInput(earlierInput, input);
  return inTransaction(async (tx) => {
    await loadMember(tx, data.memberId);
    await authorize(tx, actor, MANAGE, memberTarget(data.memberId));
    const badge = await tx.badge.findUnique({ where: { id: data.badgeId }, select: { key: true } });
    if (!badge) fail("BADGE_NOT_FOUND");
    const presentedOn = data.presentedOn || null;
    const row = await tx.memberBadge.create({
      data: {
        memberId: data.memberId,
        badgeId: data.badgeId,
        enteredLater: true,
        earnedOn: data.earnedOn,
        earnedById: actor.userId,
        presentedOn,
        presentedAt: presentedOn ? (data.presentedAt ?? "") : "",
        notes: data.notes ?? "",
        createdById: actor.userId,
        updatedById: actor.userId,
      },
    });
    await auditBadge(tx, actor, "enter_later", { ...row, badge });
    return { id: row.id };
  });
}

// ===================================================================== correcting

const updateInput = z.object({
  memberBadgeId: idSchema,
  chosenOn: dateSchema.optional(),
  earnedOn: dateSchema.optional(),
  presentedOn: optionalDay,
  presentedAt: optionalText(200),
  certificateRef: optionalText(150),
  notes: optionalText(1000),
});
const UPDATE_KEYS = ["chosenOn", "earnedOn", "presentedOn", "presentedAt", "certificateRef", "notes"] as const;

/**
 * Corrects a badge's details: the day chosen, the day earned (of an earned
 * badge), the presentation (day, occasion; an empty day clears it), the
 * certificate's reference and the note. Absent fields stay unchanged.
 */
export async function updateMemberBadge(actor: Actor, input: z.input<typeof updateInput>) {
  const { memberBadgeId, ...fields } = parseInput(updateInput, input);
  return inTransaction(async (tx) => {
    const row = await badgeForChange(tx, actor, memberBadgeId);
    const data: Prisma.MemberBadgeUncheckedUpdateInput = { updatedById: actor.userId };
    if (fields.chosenOn !== undefined) {
      if (row.enteredLater) fail("BADGE_ENTERED_LATER");
      data.chosenOn = fields.chosenOn;
    }
    if (fields.earnedOn !== undefined) {
      if (!row.earnedOn) fail("BADGE_NOT_EARNED");
      data.earnedOn = fields.earnedOn;
    }
    if (fields.presentedOn !== undefined) {
      const day = fields.presentedOn || null;
      if (day && !row.earnedOn) fail("BADGE_NOT_EARNED");
      data.presentedOn = day;
      if (!day) data.presentedAt = "";
    }
    if (fields.presentedAt !== undefined && (data.presentedOn ?? row.presentedOn)) data.presentedAt = fields.presentedAt;
    if (fields.certificateRef !== undefined) data.certificateRef = fields.certificateRef;
    if (fields.notes !== undefined) data.notes = fields.notes;
    const after = await tx.memberBadge.update({ where: { id: row.id }, data });
    const changed = changedFields(row, after, [...UPDATE_KEYS]);
    if (changed.length) await auditBadge(tx, actor, "update", row, { fields: changed.join(",") });
    return { changed };
  });
}

// ================================================================== requirements

const passInput = z.object({
  memberBadgeId: idSchema,
  requirementIds: z.array(idSchema).min(1).max(100),
  passedOn: dateSchema,
  examiner: optionalText(150),
  simplified: z.boolean().default(false),
  simplifiedNote: optionalText(300),
});

/**
 * Requirements passed, one or several on the same day with the same examiner
 * (a name, question 6). Simplified (question 9): counted as passed, with how.
 */
export async function passRequirements(actor: Actor, input: z.input<typeof passInput>) {
  const data = parseInput(passInput, input);
  return inTransaction(async (tx) => {
    const row = await badgeForChange(tx, actor, data.memberBadgeId);
    assertInProgress(row);
    const ids = [...new Set(data.requirementIds)];
    const own = await tx.badgeRequirement.count({ where: { id: { in: ids }, badgeId: row.badgeId } });
    if (own !== ids.length) fail("BADGE_REQUIREMENT_OTHER_BADGE");
    await tx.memberBadgeRequirement.createMany({
      data: ids.map((requirementId) => ({
        memberBadgeId: row.id,
        badgeId: row.badgeId,
        requirementId,
        passedOn: data.passedOn,
        examiner: data.examiner ?? "",
        simplified: data.simplified,
        simplifiedNote: data.simplified ? (data.simplifiedNote ?? "") : "",
        createdById: actor.userId,
        updatedById: actor.userId,
      })),
    });
    await auditBadge(tx, actor, "pass", row, { count: ids.length, simplified: data.simplified || undefined });
    return { count: ids.length };
  });
}

/** A requirement passed, for a change: its badge's checks, and the row not removed. */
async function passForChange(tx: Tx, actor: Actor, passId: string) {
  const pass = await tx.memberBadgeRequirement.findUnique({ where: { id: passId } });
  if (!pass) fail("BADGE_PASS_NOT_FOUND");
  const row = await badgeForChange(tx, actor, pass.memberBadgeId);
  if (pass.removedAt) fail("ENTRY_REMOVED");
  assertInProgress(row);
  return { pass, row };
}

const updatePassInput = z.object({
  passId: idSchema,
  passedOn: dateSchema.optional(),
  examiner: optionalText(150),
  simplified: z.boolean().optional(),
  simplifiedNote: optionalText(300),
});
const PASS_KEYS = ["passedOn", "examiner", "simplified", "simplifiedNote"] as const;

/** Corrects a requirement passed: its day, examiner, and whether (and how) it was simplified. */
export async function updateBadgePass(actor: Actor, input: z.input<typeof updatePassInput>) {
  const { passId, ...fields } = parseInput(updatePassInput, input);
  return inTransaction(async (tx) => {
    const { pass, row } = await passForChange(tx, actor, passId);
    const simplified = fields.simplified ?? pass.simplified;
    const after = await tx.memberBadgeRequirement.update({
      where: { id: pass.id },
      data: {
        ...(fields.passedOn !== undefined ? { passedOn: fields.passedOn } : {}),
        ...(fields.examiner !== undefined ? { examiner: fields.examiner } : {}),
        simplified,
        simplifiedNote: simplified ? (fields.simplifiedNote ?? pass.simplifiedNote) : "",
        updatedById: actor.userId,
      },
    });
    const changed = changedFields(pass, after, [...PASS_KEYS]);
    if (changed.length) await auditBadge(tx, actor, "pass_update", row, { pass: pass.id, fields: changed.join(",") });
    return { changed };
  });
}

const removeInput = z.object({ id: idSchema, reason: requiredTextSchema(300) });

/** Removes a requirement ticked by mistake: kept, with who and why (rule 8). */
export async function removeBadgePass(actor: Actor, input: z.input<typeof removeInput>) {
  const { id, reason } = parseInput(removeInput, input);
  return inTransaction(async (tx) => {
    const { pass, row } = await passForChange(tx, actor, id);
    await tx.memberBadgeRequirement.update({
      where: { id: pass.id },
      data: { removedAt: new Date(), removedById: actor.userId, removeReason: reason, updatedById: actor.userId },
    });
    await auditBadge(tx, actor, "pass_remove", row, { pass: pass.id });
  });
}

// ================================================================== earning

/** The rule as it stands for a member's badge: requirements of the badge, and those passed. */
async function ruleOf(tx: Tx, row: { id: string; badgeId: string; badge: { passCount: number | null } }) {
  const [requirements, passes] = await Promise.all([
    tx.badgeRequirement.findMany({ where: { badgeId: row.badgeId }, select: { id: true, number: true, isActive: true, isCompulsory: true } }),
    tx.memberBadgeRequirement.findMany({ where: { memberBadgeId: row.id, removedAt: null }, select: { requirementId: true, passedOn: true } }),
  ]);
  return { check: checkRule(row.badge.passCount, requirements, new Set(passes.map((p) => p.requirementId))), passes };
}

const awardInput = z.object({ memberBadgeId: idSchema, earnedOn: dateSchema });

/**
 * Marks a badge earned (08 §4 rule 3): only when enough of its requirements
 * are passed, with the compulsory ones (the database checks it again at
 * commit), and on or after the last requirement's day.
 */
export async function awardBadge(actor: Actor, input: z.input<typeof awardInput>) {
  const data = parseInput(awardInput, input);
  return inTransaction(async (tx) => {
    const row = await badgeForChange(tx, actor, data.memberBadgeId);
    if (row.enteredLater) fail("BADGE_ENTERED_LATER");
    if (row.earnedOn) fail("BADGE_ALREADY_EARNED");
    if (row.stoppedOn) fail("BADGE_STOPPED");
    const { check, passes } = await ruleOf(tx, row);
    if (!check.met) fail("BADGE_NOT_MET", { message: `لم تكتمل قاعدة الشارة بعد: ${missingText(check)}` });
    if (passes.some((p) => p.passedOn.getTime() > data.earnedOn.getTime())) fail("BADGE_PASSED_DATE");
    await tx.memberBadge.update({
      where: { id: row.id },
      data: { earnedOn: data.earnedOn, earnedById: actor.userId, updatedById: actor.userId },
    });
    await auditBadge(tx, actor, "award", row);
  });
}

const reasonInput = z.object({ memberBadgeId: idSchema, reason: requiredTextSchema(300) });

/** Undoes an award given by mistake, with a reason; the presentation must be cleared first. */
export async function undoBadgeAward(actor: Actor, input: z.input<typeof reasonInput>) {
  const { memberBadgeId, reason } = parseInput(reasonInput, input);
  return inTransaction(async (tx) => {
    const row = await badgeForChange(tx, actor, memberBadgeId);
    if (row.enteredLater) fail("BADGE_ENTERED_LATER");
    if (!row.earnedOn) fail("BADGE_NOT_EARNED");
    if (row.presentedOn) fail("BADGE_PRESENTED_FIRST");
    await tx.memberBadge.update({ where: { id: row.id }, data: { earnedOn: null, earnedById: null, updatedById: actor.userId } });
    await auditBadge(tx, actor, "unaward", row, { reason });
  });
}

// ============================================================ stopping and removing

const stopInput = z.object({ memberBadgeId: idSchema, stoppedOn: dateSchema, reason: optionalText(300) });

/** The member stopped working on a badge; it may be resumed, or chosen again later. */
export async function stopBadge(actor: Actor, input: z.input<typeof stopInput>) {
  const data = parseInput(stopInput, input);
  return inTransaction(async (tx) => {
    const row = await badgeForChange(tx, actor, data.memberBadgeId);
    assertInProgress(row);
    await tx.memberBadge.update({
      where: { id: row.id },
      data: { stoppedOn: data.stoppedOn, stopReason: data.reason ?? "", updatedById: actor.userId },
    });
    await auditBadge(tx, actor, "stop", row);
  });
}

/** Resumes a stopped badge (refused if the member chose it again meanwhile). */
export async function resumeBadge(actor: Actor, input: { memberBadgeId: string }) {
  const { memberBadgeId } = parseInput(z.object({ memberBadgeId: idSchema }), input);
  return inTransaction(async (tx) => {
    const row = await badgeForChange(tx, actor, memberBadgeId);
    if (!row.stoppedOn) fail("BADGE_NOT_STOPPED");
    await tx.memberBadge.update({ where: { id: row.id }, data: { stoppedOn: null, stopReason: "", updatedById: actor.userId } });
    await auditBadge(tx, actor, "resume", row);
  });
}

/**
 * Removes a badge entered by mistake (the wrong member, twice…): the row is
 * kept with who and why, and no longer counts anywhere. The «delete» of the
 * user's full CRUD (D108).
 */
export async function removeMemberBadge(actor: Actor, input: z.input<typeof reasonInput>) {
  const { memberBadgeId, reason } = parseInput(reasonInput, input);
  return inTransaction(async (tx) => {
    const row = await badgeForChange(tx, actor, memberBadgeId);
    await tx.memberBadge.update({
      where: { id: row.id },
      data: { removedAt: new Date(), removedById: actor.userId, removeReason: reason, updatedById: actor.userId },
    });
    await auditBadge(tx, actor, "remove", row);
  });
}

// ===================================================================== presenting

const presentInput = z.object({
  memberBadgeIds: z.array(idSchema).min(1).max(200),
  presentedOn: dateSchema,
  presentedAt: optionalText(200),
});

/**
 * The presentation of earned badges at one occasion (question 10): several
 * members at once, each checked on its own (the actor must give badges to
 * every one of them).
 */
export async function presentBadges(actor: Actor, input: z.input<typeof presentInput>) {
  const data = parseInput(presentInput, input);
  return inTransaction(async (tx) => {
    const ids = [...new Set(data.memberBadgeIds)];
    for (const id of ids) {
      const row = await badgeForChange(tx, actor, id);
      if (!row.earnedOn) fail("BADGE_NOT_EARNED");
      if (row.presentedOn) fail("BADGE_ALREADY_PRESENTED");
      await tx.memberBadge.update({
        where: { id: row.id },
        data: { presentedOn: data.presentedOn, presentedAt: data.presentedAt ?? "", updatedById: actor.userId },
      });
      await auditBadge(tx, actor, "present", row);
    }
    return { count: ids.length };
  });
}

// ======================================================================= medals

const medalInput = z.object({ memberId: idSchema, groupId: idSchema, presentedOn: dateSchema, presentedAt: optionalText(200) });

/** The presentation of a group's medal, once earned (question 11; the database checks it). */
export async function presentMedal(actor: Actor, input: z.input<typeof medalInput>) {
  const data = parseInput(medalInput, input);
  return inTransaction(async (tx) => {
    await loadMember(tx, data.memberId);
    await authorize(tx, actor, MANAGE, memberTarget(data.memberId));
    const group = await tx.badgeGroup.findUnique({ where: { id: data.groupId }, select: { key: true, guide: { select: { key: true } } } });
    if (!group) fail("MEDAL_NONE");
    const medal = await tx.memberMedal.create({
      data: {
        memberId: data.memberId,
        groupId: data.groupId,
        presentedOn: data.presentedOn,
        presentedAt: data.presentedAt ?? "",
        createdById: actor.userId,
        updatedById: actor.userId,
      },
    });
    await auditTx(tx, actor, "member.medal.present", { resource: "member", id: data.memberId }, { entry: medal.id, group: `${group.guide.key}.${group.key}` });
    return { id: medal.id };
  });
}

async function medalForChange(tx: Tx, actor: Actor, medalId: string) {
  const medal = await tx.memberMedal.findUnique({ where: { id: medalId } });
  if (!medal) fail("MEDAL_NOT_FOUND");
  await authorize(tx, actor, MANAGE, memberTarget(medal.memberId));
  if (medal.removedAt) fail("ENTRY_REMOVED");
  return medal;
}

const updateMedalInput = z.object({ medalId: idSchema, presentedOn: dateSchema.optional(), presentedAt: optionalText(200) });

export async function updateMedal(actor: Actor, input: z.input<typeof updateMedalInput>) {
  const { medalId, ...fields } = parseInput(updateMedalInput, input);
  return inTransaction(async (tx) => {
    const medal = await medalForChange(tx, actor, medalId);
    const after = await tx.memberMedal.update({ where: { id: medal.id }, data: { ...fields, updatedById: actor.userId } });
    const changed = changedFields(medal, after, ["presentedOn", "presentedAt"]);
    if (changed.length) await auditTx(tx, actor, "member.medal.update", { resource: "member", id: medal.memberId }, { entry: medal.id, fields: changed.join(",") });
    return { changed };
  });
}

export async function removeMedal(actor: Actor, input: z.input<typeof removeInput>) {
  const { id, reason } = parseInput(removeInput, input);
  return inTransaction(async (tx) => {
    const medal = await medalForChange(tx, actor, id);
    await tx.memberMedal.update({
      where: { id: medal.id },
      data: { removedAt: new Date(), removedById: actor.userId, removeReason: reason, updatedById: actor.userId },
    });
    await auditTx(tx, actor, "member.medal.remove", { resource: "member", id: medal.memberId }, { entry: medal.id });
  });
}

// ====================================================================== screens

const badgeSelect = {
  id: true,
  key: true,
  nameAr: true,
  picture: true,
  passCount: true,
  isActive: true,
  guide: { select: { key: true, titleAr: true, reminderDays: true } },
  group: { select: { id: true, labelAr: true, medalNameAr: true, medalPicture: true, medalBadgeCount: true } },
} as const;

const requirementSelect = {
  id: true,
  number: true,
  printed: true,
  textAr: true,
  items: true,
  isCompulsory: true,
  isActive: true,
  requiresBadge: { select: { id: true, nameAr: true } },
} as const;

/**
 * A member's «الشارات» tab: badges in progress (requirements ticked, with
 * days and examiners), earned (presented or not), stopped; the medals; and,
 * for whoever gives them badges, what may be chosen and the removed entries.
 */
export async function getMemberBadgesScreen(actor: Actor, memberId: string) {
  return read(async (db) => {
    const { grants, member } = await readableMember(db, actor, memberId);
    const manage = evaluate(grants, MANAGE, member.target);
    const today = beirutToday();
    const rows = await db.memberBadge.findMany({
      where: { memberId, ...(manage ? {} : { removedAt: null }) },
      orderBy: [{ createdAt: "asc" }],
      select: {
        id: true,
        enteredLater: true,
        chosenOn: true,
        earnedOn: true,
        stoppedOn: true,
        stopReason: true,
        presentedOn: true,
        presentedAt: true,
        certificateRef: true,
        notes: true,
        removedAt: true,
        removeReason: true,
        unit: { select: { title: true } },
        badge: { select: { ...badgeSelect, requirements: { orderBy: { number: "asc" }, select: requirementSelect } } },
        requirements: {
          where: { removedAt: null },
          select: { id: true, requirementId: true, passedOn: true, examiner: true, simplified: true, simplifiedNote: true },
        },
      },
    });
    const live = rows.filter((r) => !r.removedAt);
    const held = new Set(live.filter((r) => r.earnedOn).map((r) => r.badge.id));
    const badges = rows.map((r) => {
      const passes = new Map(r.requirements.map((p) => [p.requirementId, p]));
      const check = checkRule(r.badge.passCount, r.badge.requirements, new Set(passes.keys()));
      return {
        id: r.id,
        status: badgeStatus(r),
        enteredLater: r.enteredLater,
        chosenOn: r.chosenOn,
        earnedOn: r.earnedOn,
        stoppedOn: r.stoppedOn,
        stopReason: r.stopReason,
        presentedOn: r.presentedOn,
        presentedAt: r.presentedAt,
        certificateRef: r.certificateRef,
        notes: r.notes,
        unitTitle: r.unit?.title ?? null,
        removed: r.removedAt ? { at: r.removedAt, reason: r.removeReason ?? "" } : null,
        overdue: !r.removedAt && isOverdue(r, r.badge.guide.reminderDays, today),
        presentation: r.removedAt ? null : presentationState(r, today),
        badge: {
          id: r.badge.id,
          slug: badgeSlug(r.badge.key),
          guideKey: r.badge.guide.key,
          guideTitle: r.badge.guide.titleAr,
          nameAr: r.badge.nameAr,
          picture: badgePictureUrl(r.badge.picture),
          passCount: r.badge.passCount,
          groupLabel: r.badge.group?.labelAr ?? null,
        },
        rule: { ...check, text: missingText(check) },
        // A withdrawn requirement shows only if the member passed it.
        requirements: r.badge.requirements
          .filter((q) => q.isActive || passes.has(q.id))
          .map((q) => ({
            id: q.id,
            number: q.number,
            printed: q.printed,
            textAr: q.textAr,
            items: q.items,
            isCompulsory: q.isCompulsory,
            isActive: q.isActive,
            requiresBadge: q.requiresBadge ? { nameAr: q.requiresBadge.nameAr, held: held.has(q.requiresBadge.id) } : null,
            pass: passes.get(q.id) ?? null,
          })),
      };
    });

    // Medals: the groups with a medal in which the member earned a badge.
    const earnedByGroup = new Map<string, { group: NonNullable<(typeof rows)[number]["badge"]["group"]>; days: Date[] }>();
    for (const r of live) {
      const g = r.badge.group;
      if (!r.earnedOn || !g?.medalBadgeCount) continue;
      const entry = earnedByGroup.get(g.id) ?? { group: g, days: [] };
      entry.days.push(r.earnedOn);
      earnedByGroup.set(g.id, entry);
    }
    const presented = await db.memberMedal.findMany({
      where: { memberId, ...(manage ? {} : { removedAt: null }) },
      select: { id: true, groupId: true, presentedOn: true, presentedAt: true, removedAt: true },
    });
    const medals = [...earnedByGroup.values()].map(({ group, days }) => {
      const presentation = presented.find((m) => m.groupId === group.id && !m.removedAt) ?? null;
      return {
        groupId: group.id,
        groupLabel: group.labelAr,
        medalNameAr: group.medalNameAr,
        picture: badgePictureUrl(group.medalPicture),
        needed: group.medalBadgeCount ?? 0,
        earnedCount: days.length,
        earnedOn: medalEarnedOn(group, days),
        presentation: presentation ? { id: presentation.id, presentedOn: presentation.presentedOn, presentedAt: presentation.presentedAt } : null,
      };
    });

    // What may be chosen: the active badges of the guide of the member's unit, not open already.
    let options: {
      unit: { id: string; title: string } | null;
      guide: { key: string; titleAr: string; isActive: boolean } | null;
      choose: { groupLabel: string | null; badges: { id: string; nameAr: string }[] }[];
      earlier: { guideTitle: string; badges: { id: string; nameAr: string }[] }[];
    } | null = null;
    if (manage) {
      const unitId = member.target.kind === "member" ? member.target.unitId : null;
      const unit = unitId ? await db.orgNode.findUnique({ where: { id: unitId }, select: { id: true, title: true } }) : null;
      const guide = unitId ? await unitBadgeGuide(db, unitId) : null;
      const open = new Set(live.filter((r) => !r.stoppedOn).map((r) => r.badge.id));
      const choosable =
        guide && guide.isActive
          ? await db.badge.findMany({
              where: { guideId: guide.id, isActive: true },
              orderBy: [{ group: { order: "asc" } }, { order: "asc" }, { nameAr: "asc" }],
              select: { id: true, nameAr: true, group: { select: { labelAr: true } } },
            })
          : [];
      const choose: { groupLabel: string | null; badges: { id: string; nameAr: string }[] }[] = [];
      for (const b of choosable) {
        if (open.has(b.id)) continue;
        const label = b.group?.labelAr ?? null;
        const last = choose[choose.length - 1];
        if (last && last.groupLabel === label) last.badges.push({ id: b.id, nameAr: b.nameAr });
        else choose.push({ groupLabel: label, badges: [{ id: b.id, nameAr: b.nameAr }] });
      }
      const all = await db.badge.findMany({
        where: { guide: { isActive: true } },
        orderBy: [{ guide: { order: "asc" } }, { group: { order: "asc" } }, { order: "asc" }, { nameAr: "asc" }],
        select: { id: true, nameAr: true, guide: { select: { titleAr: true } } },
      });
      const earlier: { guideTitle: string; badges: { id: string; nameAr: string }[] }[] = [];
      for (const b of all) {
        if (open.has(b.id)) continue;
        const last = earlier[earlier.length - 1];
        if (last && last.guideTitle === b.guide.titleAr) last.badges.push({ id: b.id, nameAr: b.nameAr });
        else earlier.push({ guideTitle: b.guide.titleAr, badges: [{ id: b.id, nameAr: b.nameAr }] });
      }
      options = {
        unit,
        guide: guide ? { key: guide.key, titleAr: guide.titleAr, isActive: guide.isActive } : null,
        choose,
        earlier,
      };
    }

    return {
      member: { id: member.id, fullName: member.fullName, memberCode: member.memberCode, ended: member.membershipStatus === "ENDED" },
      today,
      badges,
      medals,
      removedMedals: manage ? presented.filter((m) => m.removedAt).length : 0,
      options,
      can: {
        manage,
        viewProfile: evaluate(grants, "members.personal.read", member.target) || evaluate(grants, "members.restricted.read", member.target),
        viewHealth: evaluate(grants, "members.health.read", member.target),
      },
    };
  });
}

/** The badges to follow up, among the members the actor gives badges to. Null when they give none. */
async function followUpRows(db: Tx, grants: Grants) {
  const scope = memberScopeWhere(grants, MANAGE);
  if (!scope) return null;
  return db.memberBadge.findMany({
    where: {
      removedAt: null,
      member: scope,
      OR: [{ earnedOn: null, stoppedOn: null }, { earnedOn: { not: null }, presentedOn: null, enteredLater: false }],
    },
    orderBy: [{ chosenOn: "asc" }, { earnedOn: "asc" }],
    take: 2000,
    select: {
      id: true,
      enteredLater: true,
      chosenOn: true,
      earnedOn: true,
      stoppedOn: true,
      presentedOn: true,
      member: { select: { id: true, fullName: true, memberCode: true } },
      unit: { select: { title: true } },
      badge: { select: { nameAr: true, guide: { select: { reminderDays: true } } } },
    },
  });
}

/**
 * «متابعة الشارات» (08 §7): badges chosen longer ago than their guide's delay
 * and not earned (the leader steps in, the system sends nothing), and badges
 * earned and not presented (late after a month), for whoever gives badges.
 */
export async function getBadgeFollowUpScreen(actor: Actor) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const rows = await followUpRows(db, grants);
    if (!rows) fail("FORBIDDEN");
    const today = beirutToday();
    const line = (r: (typeof rows)[number]) => ({
      id: r.id,
      member: r.member,
      unitTitle: r.unit?.title ?? null,
      badgeName: r.badge.nameAr,
      chosenOn: r.chosenOn,
      earnedOn: r.earnedOn,
    });
    return {
      today,
      overdue: rows
        .filter((r) => isOverdue(r, r.badge.guide.reminderDays, today))
        .map((r) => ({ ...line(r), reminderDays: r.badge.guide.reminderDays })),
      awaiting: rows
        .flatMap((r) => {
          const state = presentationState(r, today);
          return state ? [{ ...line(r), late: state.late }] : [];
        })
        .sort((a, b) => (a.earnedOn?.getTime() ?? 0) - (b.earnedOn?.getTime() ?? 0)),
    };
  });
}

/** The home page's card: how many badges are overdue or late to present. Null for whoever gives no badges. */
export async function countBadgeFollowUp(actor: Actor) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const rows = await followUpRows(db, grants);
    if (!rows) return null;
    const today = beirutToday();
    const overdue = rows.filter((r) => isOverdue(r, r.badge.guide.reminderDays, today)).length;
    const late = rows.filter((r) => presentationState(r, today)?.late).length;
    return { overdue, late };
  });
}

/**
 * The unit's personal progress record («سجل التقدم الشخصي», 08 §6): one line
 * per member of the unit now, with the badges in progress and since when,
 * those earned, and those not presented. For whoever reads the unit's
 * members or gives them badges.
 */
export async function getUnitBadgeRecord(actor: Actor, unitId: string) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const unit = await loadUnit(db, unitId);
    const target = { kind: "unit", unitId: unit.id } as const;
    if (!evaluate(grants, "members.read", target) && !evaluate(grants, MANAGE, target)) fail("FORBIDDEN");
    const guide = await unitBadgeGuide(db, unit.id);
    const today = beirutToday();
    const members = await db.member.findMany({
      where: { membershipStatus: { not: "ENDED" }, unitMemberships: { some: { unitId: unit.id, endDate: null } } },
      orderBy: { fullName: "asc" },
      select: {
        id: true,
        fullName: true,
        memberCode: true,
        badges: {
          where: { removedAt: null },
          orderBy: [{ chosenOn: "asc" }, { earnedOn: "asc" }],
          select: {
            id: true,
            enteredLater: true,
            chosenOn: true,
            earnedOn: true,
            stoppedOn: true,
            presentedOn: true,
            badge: { select: { nameAr: true, guide: { select: { reminderDays: true } } } },
          },
        },
      },
    });
    return {
      unit: { id: unit.id, title: unit.title },
      guide: guide ? { key: guide.key, titleAr: guide.titleAr } : null,
      today,
      lines: members.map((m) => ({
        id: m.id,
        fullName: m.fullName,
        memberCode: m.memberCode,
        inProgress: m.badges
          .filter((b) => badgeStatus(b) === "IN_PROGRESS")
          .map((b) => ({ id: b.id, nameAr: b.badge.nameAr, chosenOn: b.chosenOn, overdue: isOverdue(b, b.badge.guide.reminderDays, today) })),
        earned: m.badges
          .filter((b) => b.earnedOn)
          .map((b) => ({ id: b.id, nameAr: b.badge.nameAr, earnedOn: b.earnedOn, presented: !!b.presentedOn || b.enteredLater })),
        stopped: m.badges.filter((b) => badgeStatus(b) === "STOPPED").length,
      })),
      can: { manage: evaluate(grants, MANAGE, target) },
    };
  });
}

/**
 * «شاراتي» in «حسابي» (question 16): the signed-in member's own badges, the
 * requirements passed and when, and the medals; without notes, examiners or
 * removed entries. Null for an account that is not a member's.
 */
export async function getMyBadges(actor: Actor) {
  return read(async (db) => {
    await actorGrants(db, actor);
    const { memberId } = await db.user.findUniqueOrThrow({ where: { id: actor.userId }, select: { memberId: true } });
    if (!memberId) return null;
    const rows = await db.memberBadge.findMany({
      where: { memberId, removedAt: null },
      orderBy: [{ createdAt: "asc" }],
      select: {
        id: true,
        enteredLater: true,
        chosenOn: true,
        earnedOn: true,
        stoppedOn: true,
        presentedOn: true,
        badge: { select: { ...badgeSelect, requirements: { orderBy: { number: "asc" }, select: { id: true, number: true, isActive: true, isCompulsory: true } } } },
        requirements: { where: { removedAt: null }, select: { requirementId: true, passedOn: true } },
      },
    });
    const byGroup = new Map<string, { label: string; name: string | null; picture: string | null; needed: number; days: Date[] }>();
    for (const r of rows) {
      const g = r.badge.group;
      if (!r.earnedOn || !g?.medalBadgeCount) continue;
      const entry = byGroup.get(g.id) ?? { label: g.labelAr, name: g.medalNameAr, picture: badgePictureUrl(g.medalPicture), needed: g.medalBadgeCount, days: [] };
      entry.days.push(r.earnedOn);
      byGroup.set(g.id, entry);
    }
    return {
      badges: rows.map((r) => {
        const passed = new Map(r.requirements.map((p) => [p.requirementId, p.passedOn]));
        const check = checkRule(r.badge.passCount, r.badge.requirements, new Set(passed.keys()));
        return {
          id: r.id,
          status: badgeStatus(r),
          enteredLater: r.enteredLater,
          chosenOn: r.chosenOn,
          earnedOn: r.earnedOn,
          presentedOn: r.presentedOn,
          badge: { nameAr: r.badge.nameAr, picture: badgePictureUrl(r.badge.picture), guideKey: r.badge.guide.key, slug: badgeSlug(r.badge.key) },
          rule: { needed: check.needed, passed: check.passed },
          passed: r.badge.requirements.filter((q) => passed.has(q.id)).map((q) => ({ number: q.number, passedOn: passed.get(q.id)! })),
        };
      }),
      medals: [...byGroup.entries()].flatMap(([id, g]) => {
        const earnedOn = medalEarnedOn({ id, medalBadgeCount: g.needed }, g.days);
        return earnedOn ? [{ groupId: id, label: g.label, name: g.name, picture: g.picture, earnedOn }] : [];
      }),
    };
  });
}

/**
 * Who earned a badge, for its page in the catalogue (08 §6): among the members
 * the reader may see (members.read), and how many are working on it. Null
 * when the reader reads no member.
 */
export async function getBadgeHolders(actor: Actor, badgeId: string) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const scope = memberScopeWhere(grants, "members.read");
    if (!scope) return null;
    const [earned, inProgress] = await Promise.all([
      db.memberBadge.findMany({
        where: { badgeId, removedAt: null, earnedOn: { not: null }, member: scope },
        orderBy: { earnedOn: "desc" },
        take: 200,
        select: { earnedOn: true, member: { select: { id: true, fullName: true, memberCode: true } } },
      }),
      db.memberBadge.count({ where: { badgeId, removedAt: null, earnedOn: null, stoppedOn: null, member: scope } }),
    ]);
    return { earned: earned.map((e) => ({ ...e.member, earnedOn: e.earnedOn })), inProgress };
  });
}

// ===================================================================== settings

/** The roles whose holders the troop leader may let give badges, for their unit's members (D108, D126). */
export const BADGE_GIVER_ROLES = ["unit_leader", "unit_secretary"] as const;

/**
 * «من يمنح الشارات» on /admin/badges: which roles hold badges.manage. Shown
 * to whoever manages roles; changed by whoever may also confer the permission
 * (holds it for the whole troop, or manages the roles for the whole troop: the
 * troop leader, D126), as on the roles page (04 §5).
 */
export async function getBadgeSettings(actor: Actor) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    if (!holdsAt(grants, "roles.manage", ORGANIZATION)) return null;
    const roles = await db.role.findMany({
      where: { key: { in: ["troop_secretary", ...BADGE_GIVER_ROLES] } },
      select: {
        id: true,
        key: true,
        nameAr: true,
        permissions: { where: { permission: MANAGE }, select: { permission: true } },
        _count: { select: { assignments: { where: { revokedAt: null } } } },
      },
    });
    const of = (key: string) => {
      const r = roles.find((x) => x.key === key);
      return r ? { id: r.id, key: r.key, nameAr: r.nameAr, gives: r.permissions.length > 0, holders: r._count.assignments } : null;
    };
    return {
      troopSecretary: of("troop_secretary"),
      givers: BADGE_GIVER_ROLES.flatMap((k) => of(k) ?? []),
      mayChange: holdsAt(grants, MANAGE, ORGANIZATION) || confersAny(grants),
    };
  });
}
