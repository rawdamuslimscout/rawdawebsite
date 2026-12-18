import { beirutToday } from "@/lib/beirut-day";
import type { Tx } from "./common";
import { forMember, hasCategories, liveFields, loadConfig, notAskedCore, reviewedSections, type MemberCategory, type ProfileConfig } from "./config";
import { fail } from "./errors";

/**
 * The form as one member is asked it (increment 13c, 13-form-builder-2.md §3,
 * D125): the published configuration with the sections and fields outside the
 * member's categories counted as not asked (config.ts forMember). Read when
 * the member's pages are built and again when they are saved, so a member who
 * changes unit or position simply has the form of their new category: nothing
 * is written or removed. The database reads the categories the same way
 * (rf_member_stage, rf_member_is_leader) before a file becomes VERIFIED.
 */

/** Leadership positions whose holders are not counted as leaders: the senior patrol leader (عريف أول, the cubs' «كا»; to confirm). */
export const NOT_LEADER_POSITIONS: readonly string[] = ["senior_patrol_leader"];

/** A leadership position of the troop or of a unit, held on that day (periods are [start, end)). */
const leaderOn = (day: Date) => ({
  startDate: { lte: day },
  OR: [{ endDate: null }, { endDate: { gt: day } }],
  position: { category: "LEADERSHIP" as const, level: { in: ["TROOP" as const, "UNIT" as const] }, key: { notIn: [...NOT_LEADER_POSITIONS] } },
});

/** Several members' categories, today: the stage of the current unit (the placement without an end), and whether they lead. */
export async function memberCategories(db: Tx, memberIds: readonly string[]): Promise<Map<string, MemberCategory>> {
  const ids = [...new Set(memberIds)];
  const out = new Map<string, MemberCategory>(ids.map((id) => [id, { stageId: null, leader: false }]));
  if (!ids.length) return out;
  const [placements, leading] = await Promise.all([
    db.unitMembership.findMany({
      where: { memberId: { in: ids }, endDate: null },
      select: { memberId: true, unit: { select: { stage: { select: { registryStage: { select: { id: true } } } } } } },
    }),
    db.officialAssignment.findMany({ where: { memberId: { in: ids }, ...leaderOn(beirutToday()) }, select: { memberId: true } }),
  ]);
  for (const p of placements) out.get(p.memberId)!.stageId = p.unit.stage?.registryStage?.id ?? null;
  for (const a of leading) out.get(a.memberId)!.leader = true;
  return out;
}

/** One member's categories, today. */
export async function memberCategory(db: Tx, memberId: string): Promise<MemberCategory> {
  return (await memberCategories(db, [memberId])).get(memberId)!;
}

/** The published configuration as this member is asked it (the given one, when already loaded). */
export async function loadMemberConfig(db: Tx, memberId: string, published?: ProfileConfig): Promise<ProfileConfig> {
  const config = published ?? (await loadConfig(db, "published"));
  return hasCategories(config) ? forMember(config, await memberCategory(db, memberId)) : config;
}

/** The official fields not asked of this member (hidden, 13a; outside their categories, 13c), for a service saving their form. */
export async function notAskedFor(db: Tx, memberId: string): Promise<Set<string>> {
  return notAskedCore(await loadMemberConfig(db, memberId));
}

/** A list field not asked of the member keeps its entries, read only: nothing is added to them or changed in them. */
export async function requireAskedFor(db: Tx, key: string, memberId: string): Promise<void> {
  if ((await notAskedFor(db, memberId)).has(key)) fail("FIELD_NOT_ASKED");
}

/** A section not asked of the member (13c) keeps what it holds, read only, its page's own blocks included. */
export async function requireSectionAskedFor(db: Tx, sectionKey: string, memberId: string): Promise<void> {
  const config = await loadMemberConfig(db, memberId);
  if (!liveFields(config).some((f) => f.sectionKey === sectionKey)) fail("FIELD_NOT_ASKED");
}

/** The sections a member's verification covers, in order: asked of them, and asking them at least one field. */
export async function memberSectionKeys(db: Tx, memberId: string): Promise<string[]> {
  return reviewedSections(await loadMemberConfig(db, memberId)).map((s) => s.key);
}
