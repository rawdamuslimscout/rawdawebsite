import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { memberScopeWhere } from "@/modules/access";
import { actorGrants, type Actor } from "./access";
import { idSchema, parseInput, read, textSchema } from "./common";
import { fail } from "./errors";
import { parseMemberCode } from "./member-code";
import { memberGeneralSelect } from "./views";

const listInput = z.object({
  /** Members currently in this unit. */
  unitId: idSchema.optional(),
  /** Members currently in this group. */
  groupId: idSchema.optional(),
  /** current = not ended (default); former = membership ended; all = both. */
  status: z.enum(["current", "former", "all"]).default("current"),
  /** A name fragment, or a member code however it was typed. */
  search: textSchema(100).default(""),
  take: z.number().int().min(1).max(100).default(50),
  skip: z.number().int().min(0).max(100_000).default(0),
});

/**
 * The member list. The reader's scope is part of the database query
 * (memberScopeWhere), so rows outside it are never fetched: a unit leader gets
 * their unit, a group leader their groups, the troop everyone, and former
 * members appear only for troop-level readers of former members (or, per
 * departure, for the unit they left when the troop allowed it). Filters only
 * narrow that set; a filter on a unit or group outside the scope simply
 * returns nothing. General columns only: personal data is read per member.
 */
export async function listMembers(actor: Actor, input: z.input<typeof listInput> = {}) {
  const { unitId, groupId, status, search, take, skip } = parseInput(listInput, input);
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const visible = memberScopeWhere(grants, "members.read");
    if (!visible) fail("FORBIDDEN");

    const filters: Prisma.MemberWhereInput[] = [visible];
    if (status === "current") filters.push({ membershipStatus: { not: "ENDED" } });
    if (status === "former") filters.push({ membershipStatus: "ENDED" });
    if (unitId) filters.push({ unitMemberships: { some: { unitId, endDate: null } } });
    if (groupId) filters.push({ groupMemberships: { some: { groupId, endDate: null } } });
    if (search) {
      const code = parseMemberCode(search);
      filters.push(code ? { memberCode: code } : { fullName: { contains: search, mode: "insensitive" } });
    }
    const where: Prisma.MemberWhereInput = { AND: filters };

    const [total, rows] = await Promise.all([
      db.member.count({ where }),
      db.member.findMany({
        where,
        select: {
          ...memberGeneralSelect,
          unitMemberships: { where: { endDate: null }, select: { unit: { select: { id: true, title: true } } } },
          groupMemberships: { where: { endDate: null }, select: { group: { select: { id: true, name: true } } } },
        },
        orderBy: [{ fullName: "asc" }, { id: "asc" }],
        take,
        skip,
      }),
    ]);
    return {
      total,
      rows: rows.map(({ unitMemberships, groupMemberships, ...member }) => ({
        ...member,
        unit: unitMemberships[0]?.unit ?? null,
        groups: groupMemberships.map((gm) => gm.group),
      })),
    };
  });
}
