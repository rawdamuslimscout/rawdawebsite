import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { BadgeOrigin } from "@prisma/client";
import { holdsAt, ORGANIZATION, type Grants } from "@/modules/access";
import { actorGrants, authorize, type Actor } from "./access";
import { auditTx, changedFields, idSchema, inTransaction, parseInput, read, requiredTextSchema, textSchema, type Tx } from "./common";
import { cleanListName } from "./course-lists";
import { fail } from "./errors";
import { loadUnit } from "./structure";

/**
 * The badge catalogue (increment 8a; docs/platform/08-badges-progression.md,
 * decision D106): the Arab Scout Region's four hobby-badge guides (2020),
 * their groups and medals, badges and requirements, seeded as printed by
 * migration 20261214120000_badge_catalogue; and the guide each unit uses.
 *
 * Every account reads the catalogue (08 §5): names, pictures and
 * requirements are the Region's published guides, not members' data.
 * Whoever manages reference data (reference-data.manage at troop level:
 * the system administrator, the registry officer, the troop secretary and
 * the troop leader) corrects the text, withdraws and restores badges and
 * requirements, and adds the troop's own badges (D106, question 1). Nothing
 * is deleted, keys never change (the database refuses both). A unit uses
 * its stage's guide unless set to another, by whoever manages reference
 * data for that unit (a unit of advanced scouts uses the advanced guide).
 *
 * The audit log names the badge or requirement and the fields changed,
 * never their text.
 */

/** Where the pictures are served from (public/images/badges/). */
const PICTURE_BASE = "/images/badges/";
export const badgePictureUrl = (picture: string | null) => (picture ? `${PICTURE_BASE}${picture}` : null);

const KEY_PART = /^[a-z][a-z0-9_]{1,62}$/;

const catalogueKeeper = (grants: Grants) => holdsAt(grants, "reference-data.manage", ORGANIZATION);
const requireKeeper = (grants: Grants) => {
  if (!catalogueKeeper(grants)) fail("FORBIDDEN");
};

/** The slug of a badge's key (scouts.cyclist → cyclist): the last part of its address. */
export const badgeSlug = (key: string) => key.slice(key.indexOf(".") + 1);

// ================================================================== the unit's guide

const guideSummary = { id: true, key: true, titleAr: true, isActive: true } as const;

/**
 * The guide a unit uses (D106): its own, when set, otherwise its stage's.
 * Null when the unit has neither (no stage, or a stage without a guide).
 */
export async function unitBadgeGuide(db: Tx, unitId: string) {
  const unit = await db.orgNode.findFirst({
    where: { id: unitId, kind: "unit" },
    select: {
      unitProfile: { select: { badgeGuide: { select: guideSummary } } },
      stage: { select: { registryStage: { select: { isActive: true, badgeGuide: { select: guideSummary } } } } },
    },
  });
  const own = unit?.unitProfile?.badgeGuide;
  if (own) return { ...own, own: true as const };
  const stage = unit?.stage?.registryStage;
  if (stage?.isActive && stage.badgeGuide) return { ...stage.badgeGuide, own: false as const };
  return null;
}

const unitGuideInput = z.object({ unitId: idSchema, guideId: idSchema.nullable() });

/** Sets the guide a unit uses; null: its stage's again. */
export async function setUnitBadgeGuide(actor: Actor, input: z.input<typeof unitGuideInput>) {
  const { unitId, guideId } = parseInput(unitGuideInput, input);
  return inTransaction(async (tx) => {
    const unit = await loadUnit(tx, unitId);
    await authorize(tx, actor, "reference-data.manage", { kind: "unit", unitId: unit.id });
    if (guideId) {
      const guide = await tx.badgeGuide.findUnique({ where: { id: guideId }, select: { isActive: true } });
      if (!guide) fail("BADGE_GUIDE_NOT_FOUND");
      if (!guide.isActive) fail("BADGE_GUIDE_WITHDRAWN");
    }
    const before = await tx.unitProfile.findUnique({ where: { unitId: unit.id }, select: { badgeGuideId: true } });
    const from = before?.badgeGuideId ?? null;
    if (from === guideId) return { changed: false };
    await tx.unitProfile.upsert({
      where: { unitId: unit.id },
      create: { unitId: unit.id, badgeGuideId: guideId, updatedById: actor.userId },
      update: { badgeGuideId: guideId, updatedById: actor.userId },
    });
    await auditTx(tx, actor, "unit.badge_guide.set", { resource: "unit", id: unit.id }, { from, to: guideId });
    return { changed: true };
  });
}

/** The active guides, for the unit's settings. */
export async function listBadgeGuides(db: Tx) {
  return db.badgeGuide.findMany({ where: { isActive: true }, orderBy: { order: "asc" }, select: { id: true, key: true, titleAr: true } });
}

// ================================================================== screens

/** «دليل الشارات»: the guides; for those who keep the catalogue, the units using each. */
export async function getBadgeGuidesScreen(actor: Actor) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const manage = catalogueKeeper(grants);
    const guides = await db.badgeGuide.findMany({
      where: manage ? {} : { isActive: true },
      orderBy: { order: "asc" },
      select: {
        id: true,
        key: true,
        titleAr: true,
        issuerAr: true,
        edition: true,
        regionStageAr: true,
        reminderDays: true,
        hasMedals: true,
        isActive: true,
        stage: { select: { id: true, labelAr: true } },
        _count: { select: { badges: { where: { isActive: true } }, groups: { where: { isActive: true } } } },
      },
    });
    // The units of each guide, as unitBadgeGuide decides, for whoever sets them.
    const unitsByGuide = new Map<string, { id: string; title: string; own: boolean }[]>();
    if (manage) {
      const units = await db.orgNode.findMany({
        where: { kind: "unit" },
        orderBy: [{ order: "asc" }, { title: "asc" }],
        select: {
          id: true,
          title: true,
          unitProfile: { select: { badgeGuideId: true } },
          stage: { select: { registryStage: { select: { id: true, isActive: true } } } },
        },
      });
      const byStage = new Map(guides.filter((g) => g.stage).map((g) => [g.stage!.id, g.id]));
      for (const u of units) {
        const own = u.unitProfile?.badgeGuideId ?? null;
        const stage = u.stage?.registryStage;
        const guideId = own ?? (stage?.isActive ? byStage.get(stage.id) : undefined);
        if (!guideId) continue;
        unitsByGuide.set(guideId, [...(unitsByGuide.get(guideId) ?? []), { id: u.id, title: u.title, own: own !== null }]);
      }
    }
    return {
      guides: guides.map(({ _count, stage, ...g }) => ({
        ...g,
        stage: stage?.labelAr ?? null,
        badges: _count.badges,
        groups: _count.groups,
        units: unitsByGuide.get(g.id) ?? [],
      })),
      can: { manage },
    };
  });
}

const keyPart = z.string().trim().regex(KEY_PART);

async function guideByKey(db: Tx, key: string, manage: boolean) {
  const parsed = keyPart.safeParse(key);
  if (!parsed.success) fail("BADGE_GUIDE_NOT_FOUND");
  const guide = await db.badgeGuide.findUnique({ where: { key: parsed.data } });
  if (!guide || (!guide.isActive && !manage)) fail("BADGE_GUIDE_NOT_FOUND");
  return guide;
}

/** One guide: its groups (with their medals) and badges. Withdrawn ones only for those who keep the catalogue. */
export async function getBadgeGuideScreen(actor: Actor, guideKey: string) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const manage = catalogueKeeper(grants);
    const guide = await guideByKey(db, guideKey, manage);
    const visible = manage ? {} : { isActive: true };
    const [groups, badges, stage] = await Promise.all([
      db.badgeGroup.findMany({ where: { guideId: guide.id, ...visible }, orderBy: [{ order: "asc" }, { labelAr: "asc" }] }),
      db.badge.findMany({
        where: { guideId: guide.id, ...visible },
        orderBy: [{ order: "asc" }, { nameAr: "asc" }],
        select: {
          id: true,
          key: true,
          nameAr: true,
          picture: true,
          passCount: true,
          origin: true,
          isActive: true,
          page: true,
          groupId: true,
          _count: { select: { requirements: { where: { isActive: true } } } },
        },
      }),
      guide.stageId ? db.stageDefinition.findUnique({ where: { id: guide.stageId }, select: { labelAr: true } }) : null,
    ]);
    const shown = badges.map(({ _count, picture, ...b }) => ({
      ...b,
      slug: badgeSlug(b.key),
      pictureUrl: badgePictureUrl(picture),
      requirements: _count.requirements,
    }));
    const groupIds = new Set(groups.map((g) => g.id));
    return {
      guide: {
        id: guide.id,
        key: guide.key,
        titleAr: guide.titleAr,
        issuerAr: guide.issuerAr,
        edition: guide.edition,
        noticeAr: guide.noticeAr,
        regionStageAr: guide.regionStageAr,
        reminderDays: guide.reminderDays,
        hasMedals: guide.hasMedals,
        isActive: guide.isActive,
        stage: stage?.labelAr ?? null,
      },
      groups: groups.map((g) => ({
        id: g.id,
        key: g.key,
        labelAr: g.labelAr,
        isActive: g.isActive,
        medal: g.medalNameAr ? { nameAr: g.medalNameAr, pictureUrl: badgePictureUrl(g.medalPicture), badgeCount: g.medalBadgeCount, page: g.medalPage } : null,
        badges: shown.filter((b) => b.groupId === g.id),
      })),
      /** Badges with no group (the rovers' guide has none), or in a group hidden from this reader. */
      ungrouped: shown.filter((b) => !b.groupId || !groupIds.has(b.groupId)),
      can: { manage },
    };
  });
}

/** One badge: its picture, rule and requirements, and which badges ask for it. */
export async function getBadgeScreen(actor: Actor, guideKey: string, slug: string) {
  return read(async (db) => {
    const grants = await actorGrants(db, actor);
    const manage = catalogueKeeper(grants);
    const guide = await guideByKey(db, guideKey, manage);
    const parsedSlug = keyPart.safeParse(slug);
    if (!parsedSlug.success) fail("BADGE_NOT_FOUND");
    const badge = await db.badge.findUnique({
      where: { key: `${guide.key}.${parsedSlug.data}` },
      include: {
        group: true,
        requirements: {
          where: manage ? {} : { isActive: true },
          orderBy: { number: "asc" },
          include: { requiresBadge: { select: { id: true, key: true, nameAr: true, isActive: true, guide: { select: { key: true } } } } },
        },
      },
    });
    if (!badge || (!badge.isActive && !manage)) fail("BADGE_NOT_FOUND");
    const [requiredBy, groups, siblings] = await Promise.all([
      db.badgeRequirement.findMany({
        where: { requiresBadgeId: badge.id, isActive: true, badge: manage ? {} : { isActive: true } },
        orderBy: { badge: { order: "asc" } },
        select: { badge: { select: { key: true, nameAr: true, guide: { select: { key: true } } } } },
      }),
      manage ? db.badgeGroup.findMany({ where: { guideId: guide.id }, orderBy: { order: "asc" }, select: { id: true, labelAr: true, isActive: true } }) : [],
      manage
        ? db.badge.findMany({ where: { guideId: guide.id, id: { not: badge.id } }, orderBy: { order: "asc" }, select: { id: true, nameAr: true, isActive: true } })
        : [],
    ]);
    const askedBy = new Map(requiredBy.map((r) => [r.badge.key, r.badge]));
    const active = badge.requirements.filter((r) => r.isActive);
    return {
      guide: { key: guide.key, titleAr: guide.titleAr, isActive: guide.isActive },
      badge: {
        id: badge.id,
        key: badge.key,
        slug: badgeSlug(badge.key),
        nameAr: badge.nameAr,
        introAr: badge.introAr,
        notesAr: badge.notesAr,
        passCount: badge.passCount,
        page: badge.page,
        pictureUrl: badgePictureUrl(badge.picture),
        origin: badge.origin as BadgeOrigin,
        order: badge.order,
        isActive: badge.isActive,
        group: badge.group
          ? {
              id: badge.group.id,
              labelAr: badge.group.labelAr,
              medal: badge.group.medalNameAr ? { nameAr: badge.group.medalNameAr, badgeCount: badge.group.medalBadgeCount } : null,
            }
          : null,
        /** The rule as the active requirements give it. */
        activeRequirements: active.length,
        compulsory: active.filter((r) => r.isCompulsory).map((r) => r.printed || String(r.number)),
      },
      requirements: badge.requirements.map((r) => ({
        id: r.id,
        number: r.number,
        printed: r.printed,
        textAr: r.textAr,
        items: r.items,
        isCompulsory: r.isCompulsory,
        isActive: r.isActive,
        requiresBadge:
          r.requiresBadge && (manage || r.requiresBadge.isActive)
            ? { id: r.requiresBadge.id, nameAr: r.requiresBadge.nameAr, guideKey: r.requiresBadge.guide.key, slug: badgeSlug(r.requiresBadge.key), isActive: r.requiresBadge.isActive }
            : null,
      })),
      requiredBy: [...askedBy.values()].map((b) => ({ nameAr: b.nameAr, guideKey: b.guide.key, slug: badgeSlug(b.key) })),
      options: { groups, badges: siblings },
      can: { manage },
    };
  });
}

// ================================================================== editing the catalogue

const nameSchema = requiredTextSchema(100).transform(cleanListName);
const passCountSchema = z.number().int().min(1).max(100).nullable();
const itemsSchema = z
  .array(textSchema(300))
  .max(30)
  .transform((items) => items.map((i) => i.trim()).filter(Boolean));

/** A badge's rule can be met by its active requirements (the database checks the same at commit). */
async function assertRuleCanBeMet(tx: Tx, badgeId: string) {
  const badge = await tx.badge.findUniqueOrThrow({ where: { id: badgeId }, select: { passCount: true } });
  if (badge.passCount === null) return;
  const [active, compulsory] = await Promise.all([
    tx.badgeRequirement.count({ where: { badgeId, isActive: true } }),
    tx.badgeRequirement.count({ where: { badgeId, isActive: true, isCompulsory: true } }),
  ]);
  if (badge.passCount > active) fail("BADGE_RULE_TOO_FEW");
  if (compulsory > badge.passCount) fail("BADGE_RULE_COMPULSORY");
}

/** A group of the badge's guide, or none. */
async function checkGroup(tx: Tx, guideId: string, groupId: string | null | undefined) {
  if (!groupId) return;
  const group = await tx.badgeGroup.findUnique({ where: { id: groupId }, select: { guideId: true } });
  if (!group || group.guideId !== guideId) fail("BADGE_GROUP_MISMATCH");
}

/** A badge another requirement may ask for: an existing badge other than its own. */
async function checkRequiredBadge(tx: Tx, badgeId: string, requiresBadgeId: string | null | undefined) {
  if (!requiresBadgeId) return;
  if (requiresBadgeId === badgeId) fail("BADGE_REQUIRES_ITSELF");
  const found = await tx.badge.findUnique({ where: { id: requiresBadgeId }, select: { id: true } });
  if (!found) fail("BADGE_NOT_FOUND");
}

const createBadgeInput = z.object({
  guideId: idSchema,
  groupId: idSchema.nullable().optional(),
  nameAr: nameSchema,
  introAr: textSchema(500).optional(),
  notesAr: textSchema(1000).optional(),
});

/**
 * Adds one of the troop's own badges to a guide (D106): no page, no picture,
 * all requirements needed until a number is set. Its requirements are added
 * on its page.
 */
export async function createTroopBadge(actor: Actor, input: z.input<typeof createBadgeInput>) {
  const data = parseInput(createBadgeInput, input);
  return inTransaction(async (tx) => {
    requireKeeper(await actorGrants(tx, actor));
    const guide = await tx.badgeGuide.findUnique({ where: { id: data.guideId } });
    if (!guide) fail("BADGE_GUIDE_NOT_FOUND");
    if (!guide.isActive) fail("BADGE_GUIDE_WITHDRAWN");
    await checkGroup(tx, guide.id, data.groupId);
    const last = await tx.badge.aggregate({ where: { guideId: guide.id }, _max: { order: true } });
    const key = `${guide.key}.t_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const badge = await tx.badge.create({
      data: {
        key,
        guideId: guide.id,
        groupId: data.groupId ?? null,
        origin: "TROOP",
        nameAr: data.nameAr,
        introAr: data.introAr ?? "",
        notesAr: data.notesAr ?? "",
        passCount: null,
        order: (last._max.order ?? 0) + 10,
        createdById: actor.userId,
        updatedById: actor.userId,
      },
    });
    await auditTx(tx, actor, "badge.create", { resource: "badge", id: badge.id }, { guide: guide.key, key });
    return { id: badge.id, key, guideKey: guide.key, slug: badgeSlug(key) };
  });
}

const updateBadgeInput = z.object({
  badgeId: idSchema,
  nameAr: nameSchema.optional(),
  introAr: textSchema(500).optional(),
  notesAr: textSchema(1000).optional(),
  groupId: idSchema.nullable().optional(),
  passCount: passCountSchema.optional(),
  order: z.number().int().min(0).max(100000).optional(),
  isActive: z.boolean().optional(),
});

/** Corrects a badge, changes its rule, or withdraws or restores it. */
export async function updateBadge(actor: Actor, input: z.input<typeof updateBadgeInput>) {
  const { badgeId, ...fields } = parseInput(updateBadgeInput, input);
  return inTransaction(async (tx) => {
    requireKeeper(await actorGrants(tx, actor));
    const before = await tx.badge.findUnique({ where: { id: badgeId } });
    if (!before) fail("BADGE_NOT_FOUND");
    if (fields.groupId !== undefined) await checkGroup(tx, before.guideId, fields.groupId);
    const next = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
    const changed = changedFields(before, { ...before, ...next }, ["nameAr", "introAr", "notesAr", "groupId", "passCount", "order", "isActive"]);
    if (!changed.length) return { changed };
    await tx.badge.update({ where: { id: badgeId }, data: { ...next, updatedById: actor.userId } });
    await assertRuleCanBeMet(tx, badgeId);
    await auditTx(tx, actor, "badge.update", { resource: "badge", id: badgeId }, { key: before.key, fields: changed.join(",") });
    return { changed };
  });
}

const addRequirementInput = z.object({
  badgeId: idSchema,
  textAr: requiredTextSchema(1000),
  items: itemsSchema.default([]),
  isCompulsory: z.boolean().default(false),
  requiresBadgeId: idSchema.nullable().optional(),
});

/** Adds a requirement at the end of a badge's list, numbered after the last one. */
export async function addBadgeRequirement(actor: Actor, input: z.input<typeof addRequirementInput>) {
  const data = parseInput(addRequirementInput, input);
  return inTransaction(async (tx) => {
    requireKeeper(await actorGrants(tx, actor));
    const badge = await tx.badge.findUnique({ where: { id: data.badgeId }, select: { id: true, key: true } });
    if (!badge) fail("BADGE_NOT_FOUND");
    await checkRequiredBadge(tx, badge.id, data.requiresBadgeId);
    const last = await tx.badgeRequirement.aggregate({ where: { badgeId: badge.id }, _max: { number: true } });
    const number = (last._max.number ?? 0) + 1;
    const requirement = await tx.badgeRequirement.create({
      data: {
        badgeId: badge.id,
        number,
        printed: String(number),
        textAr: data.textAr,
        items: data.items,
        isCompulsory: data.isCompulsory,
        requiresBadgeId: data.requiresBadgeId ?? null,
        createdById: actor.userId,
        updatedById: actor.userId,
      },
    });
    await assertRuleCanBeMet(tx, badge.id);
    await auditTx(tx, actor, "badge_requirement.create", { resource: "badge_requirement", id: requirement.id }, { badge: badge.key, number });
    return { id: requirement.id, number };
  });
}

const updateRequirementInput = z.object({
  requirementId: idSchema,
  textAr: requiredTextSchema(1000).optional(),
  items: itemsSchema.optional(),
  isCompulsory: z.boolean().optional(),
  requiresBadgeId: idSchema.nullable().optional(),
  isActive: z.boolean().optional(),
});

/**
 * Corrects a requirement, or withdraws or restores it. Its number and badge
 * never change. Once a member has passed it (increment 8b, question 17), its
 * text, items, compulsory mark and badge asked for stay as they were (the
 * database refuses the change, BADGE_REQUIREMENT_IN_USE): a correction then
 * becomes a new requirement, and this one may be withdrawn.
 */
export async function updateBadgeRequirement(actor: Actor, input: z.input<typeof updateRequirementInput>) {
  const { requirementId, ...fields } = parseInput(updateRequirementInput, input);
  return inTransaction(async (tx) => {
    requireKeeper(await actorGrants(tx, actor));
    const before = await tx.badgeRequirement.findUnique({ where: { id: requirementId }, include: { badge: { select: { key: true } } } });
    if (!before) fail("BADGE_REQUIREMENT_NOT_FOUND");
    if (fields.requiresBadgeId !== undefined) await checkRequiredBadge(tx, before.badgeId, fields.requiresBadgeId);
    const next = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
    const changed = changedFields(before, { ...before, ...next }, ["textAr", "items", "isCompulsory", "requiresBadgeId", "isActive"]);
    if (!changed.length) return { changed };
    await tx.badgeRequirement.update({ where: { id: requirementId }, data: { ...next, updatedById: actor.userId } });
    await assertRuleCanBeMet(tx, before.badgeId);
    await auditTx(tx, actor, "badge_requirement.update", { resource: "badge_requirement", id: requirementId }, { badge: before.badge.key, number: before.number, fields: changed.join(",") });
    return { changed };
  });
}
