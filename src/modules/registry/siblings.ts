import { z } from "zod";
import { memberScopeWhere, type Grants } from "@/modules/access";
import { authorize, type Actor } from "./access";
import { auditTx, idSchema, inTransaction, parseInput, type Tx } from "./common";
import { fail } from "./errors";
import { memberTarget } from "./placement";

/**
 * Siblings in the troop (increment 12c2, D122; the user, 2026-12-17): whose
 * brother or sister a member is, kept in the members' files for the dues'
 * discounts (the troop's circular 15/2026). Linked and unlinked by whoever
 * writes both members' personal data (`members.personal.write`: as shipped,
 * the troop's secretary and leader across the units, a unit's administrator
 * within it); read with the member's personal data, a sibling named only to
 * whoever reads them. A link is
 * removed, never deleted (rf_sibling_link_guard); a member stands in one
 * group at a time (SiblingLink_standing).
 */

const WRITE = "members.personal.write";

/** At most this many members found by a search. */
const FOUND = 10;

/** One change of siblings at a time across the troop: linking may move a whole group. */
const lockSiblings = (tx: Tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('rf_siblings', 0))`;

const standing = (tx: Tx, memberId: string) => tx.siblingLink.findFirst({ where: { memberId, removedAt: null }, select: { id: true, groupId: true } });

const MEMBER_SELECT = {
  id: true,
  fullName: true,
  memberCode: true,
  unitMemberships: { where: { endDate: null }, select: { unit: { select: { title: true } } } },
} as const;

type Row = { id: string; fullName: string; memberCode: string; unitMemberships: { unit: { title: string } }[] };
const view = (m: Row) => ({ id: m.id, fullName: m.fullName, memberCode: m.memberCode, unit: m.unitMemberships[0]?.unit.title ?? null });

/**
 * A member's siblings for their file, read with their personal data: named
 * where the reader reads the sibling, else only counted. For a writer, the
 * members to suggest (accepted from the same join form) and, with `search`,
 * the members found by name or code that they may link.
 */
export async function siblingsBlock(db: Tx, grants: Grants, memberId: string, options: { write: boolean; search: string | null }) {
  const link = await db.siblingLink.findFirst({ where: { memberId, removedAt: null }, select: { groupId: true } });
  const ids = link
    ? (await db.siblingLink.findMany({ where: { groupId: link.groupId, removedAt: null, memberId: { not: memberId } }, select: { memberId: true } })).map((l) => l.memberId)
    : [];
  const readable = memberScopeWhere(grants, "members.read");
  const named = ids.length && readable ? await db.member.findMany({ where: { AND: [{ id: { in: ids } }, readable] }, select: MEMBER_SELECT, orderBy: { dateOfBirth: "asc" } }) : [];
  const out = { siblings: named.map(view), hidden: ids.length - named.length, suggestions: [] as ReturnType<typeof view>[], found: null as ReturnType<typeof view>[] | null };
  const writable = options.write ? memberScopeWhere(grants, WRITE) : null;
  if (!writable) return out;
  const not = { id: { notIn: [memberId, ...ids] } };

  // Children accepted from one join form (increment 9b) are offered as siblings.
  const forms = await db.joinApplication.findMany({ where: { unitMembership: { memberId } }, select: { submissionId: true } });
  if (forms.length) {
    const together = await db.joinApplication.findMany({
      where: { submissionId: { in: forms.map((f) => f.submissionId) }, unitMembership: { isNot: null } },
      select: { unitMembership: { select: { memberId: true } } },
    });
    const candidates = [...new Set(together.map((t) => t.unitMembership!.memberId))];
    if (candidates.length) {
      out.suggestions = (await db.member.findMany({ where: { AND: [{ id: { in: candidates } }, not, writable] }, select: MEMBER_SELECT, orderBy: { fullName: "asc" } })).map(view);
    }
  }
  const q = options.search?.trim() ?? "";
  if (q.length >= 2) {
    const found = await db.member.findMany({
      where: { AND: [not, writable, { OR: [{ fullName: { contains: q, mode: "insensitive" } }, { memberCode: { contains: q, mode: "insensitive" } }] }] },
      select: MEMBER_SELECT,
      orderBy: { fullName: "asc" },
      take: FOUND,
    });
    out.found = found.map(view);
  }
  return out;
}

const pairInput = z.object({ memberId: idSchema, siblingId: idSchema });

/**
 * Links two members as brothers or sisters: one joins the other's group, or
 * a new group holds them both; when each already has siblings, the second's
 * group joins the first's, and every member moved must be one the writer
 * writes too.
 */
export async function linkSiblings(actor: Actor, input: z.input<typeof pairInput>) {
  const { memberId, siblingId } = parseInput(pairInput, input);
  if (memberId === siblingId) fail("SIBLING_SELF");
  return inTransaction(async (tx) => {
    await authorize(tx, actor, WRITE, memberTarget(memberId));
    await authorize(tx, actor, WRITE, memberTarget(siblingId));
    await lockSiblings(tx);
    const [a, b] = await Promise.all([standing(tx, memberId), standing(tx, siblingId)]);
    if (a && b && a.groupId === b.groupId) fail("SIBLING_ALREADY");
    const groupId = a?.groupId ?? b?.groupId ?? (await tx.siblingGroup.create({ data: { createdById: actor.userId }, select: { id: true } })).id;
    const moving = a && b ? await tx.siblingLink.findMany({ where: { groupId: b.groupId, removedAt: null }, select: { id: true, memberId: true } }) : [];
    for (const m of moving) if (m.memberId !== siblingId) await authorize(tx, actor, WRITE, memberTarget(m.memberId));
    if (moving.length) {
      await tx.siblingLink.updateMany({ where: { id: { in: moving.map((m) => m.id) } }, data: { removedAt: new Date(), removedById: actor.userId } });
      await tx.siblingLink.createMany({ data: moving.map((m) => ({ groupId, memberId: m.memberId, createdById: actor.userId })) });
    }
    const joining = [...(a ? [] : [memberId]), ...(b ? [] : [siblingId])];
    if (joining.length) await tx.siblingLink.createMany({ data: joining.map((id) => ({ groupId, memberId: id, createdById: actor.userId })) });
    await auditTx(tx, actor, "member.siblings.link", { resource: "member", id: memberId }, { sibling: siblingId, group: groupId, moved: moving.length });
    return { groupId };
  });
}

/** Takes a member out of another's siblings; the one left alone in the group leaves it too. */
export async function unlinkSiblings(actor: Actor, input: z.input<typeof pairInput>) {
  const { memberId, siblingId } = parseInput(pairInput, input);
  if (memberId === siblingId) fail("SIBLING_SELF");
  return inTransaction(async (tx) => {
    await authorize(tx, actor, WRITE, memberTarget(memberId));
    await authorize(tx, actor, WRITE, memberTarget(siblingId));
    await lockSiblings(tx);
    const [a, b] = await Promise.all([standing(tx, memberId), standing(tx, siblingId)]);
    if (!a || !b || a.groupId !== b.groupId) fail("SIBLING_NOT_LINKED");
    const left = await tx.siblingLink.count({ where: { groupId: a.groupId, removedAt: null } });
    const gone = left <= 2 ? [a.id, b.id] : [b.id];
    await tx.siblingLink.updateMany({ where: { id: { in: gone } }, data: { removedAt: new Date(), removedById: actor.userId } });
    await auditTx(tx, actor, "member.siblings.unlink", { resource: "member", id: memberId }, { sibling: siblingId, group: a.groupId });
    return { changed: true };
  });
}
