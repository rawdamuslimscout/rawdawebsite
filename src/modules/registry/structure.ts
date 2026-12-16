import { z } from "zod";
import type { Gender, PositionCategory, PositionLevel, Prisma } from "@prisma/client";
import { authorize, type Actor } from "./access";
import { auditTx, idSchema, inTransaction, parseInput, read, requiredTextSchema, textSchema, type Tx } from "./common";
import { fail } from "./errors";
import { stageAgesText } from "./stage-ages";
import { randomUUID } from "node:crypto";

// =================================================================== units

export type UnitContext = {
  id: string;
  title: string;
  gender: Gender | null;
  stage: {
    id: string;
    key: string;
    labelAr: string;
    unitTermAr: string;
    unitTermFemaleAr: string | null;
    groupTermAr: string;
    /** Whether its groups have offices: not the cubs' (D115). */
    groupOffices: boolean;
  } | null;
};

/**
 * A unit with what the registry derives from it: its stage (through the public
 * stage page it points at) and the members' gender set for it, if any.
 */
export async function loadUnit(db: Tx, unitId: string): Promise<UnitContext> {
  const unit = await db.orgNode.findFirst({
    where: { id: unitId, kind: "unit" },
    select: {
      id: true,
      title: true,
      unitProfile: { select: { gender: true } },
      stage: {
        select: {
          registryStage: {
            select: {
              id: true,
              key: true,
              labelAr: true,
              unitTermAr: true,
              unitTermFemaleAr: true,
              groupTermAr: true,
              groupOffices: true,
              isActive: true,
            },
          },
        },
      },
    },
  });
  if (!unit) fail("UNIT_NOT_FOUND");
  const s = unit.stage?.registryStage;
  return {
    id: unit.id,
    title: unit.title,
    gender: unit.unitProfile?.gender ?? null,
    stage:
      s && s.isActive
        ? {
            id: s.id,
            key: s.key,
            labelAr: s.labelAr,
            unitTermAr: s.unitTermAr,
            unitTermFemaleAr: s.unitTermFemaleAr,
            groupTermAr: s.groupTermAr,
            groupOffices: s.groupOffices,
          }
        : null,
  };
}

/**
 * What a title needs of its unit: the stage's terms, and the unit's gender
 * («باقة» for girls). UnitContext is one; other queries add TITLE_UNIT_SELECT
 * to the unit they read and pass it through titleUnit().
 */
export type TitleUnit = {
  gender: Gender | null;
  stage: { id: string; unitTermAr: string; unitTermFemaleAr: string | null; groupTermAr: string } | null;
};

export const TITLE_STAGE_SELECT = { id: true, unitTermAr: true, unitTermFemaleAr: true, groupTermAr: true } as const satisfies Prisma.StageDefinitionSelect;

export const TITLE_UNIT_SELECT = {
  unitProfile: { select: { gender: true } },
  stage: { select: { registryStage: { select: TITLE_STAGE_SELECT } } },
} as const satisfies Prisma.OrgNodeSelect;

export const titleUnit = (unit: { unitProfile: { gender: Gender | null } | null; stage: { registryStage: TitleUnit["stage"] } | null }): TitleUnit => ({
  gender: unit.unitProfile?.gender ?? null,
  stage: unit.stage?.registryStage ?? null,
});

/** The unit's own term: قطيع / باقة / فرقة / عشيرة… (null when the unit has no stage). */
export function unitTerm(unit: TitleUnit): string | null {
  if (!unit.stage) return null;
  return unit.gender === "FEMALE" && unit.stage.unitTermFemaleAr ? unit.stage.unitTermFemaleAr : unit.stage.unitTermAr;
}

const unitGenderInput = z.object({ unitId: idSchema, gender: z.enum(["MALE", "FEMALE"]).nullable() });

/**
 * Sets which gender a unit is for (NULL = mixed / not set). Used for warnings
 * when placing a member, and to suggest the unit when accepting a join
 * application (9b); it never blocks anything.
 */
export async function setUnitGender(actor: Actor, input: z.input<typeof unitGenderInput>) {
  const { unitId, gender } = parseInput(unitGenderInput, input);
  return inTransaction(async (tx) => {
    const unit = await loadUnit(tx, unitId);
    await authorize(tx, actor, "reference-data.manage", { kind: "unit", unitId: unit.id });
    const profile = await tx.unitProfile.upsert({
      where: { unitId: unit.id },
      create: { unitId: unit.id, gender, updatedById: actor.userId },
      update: { gender, updatedById: actor.userId },
    });
    await auditTx(tx, actor, "unit.gender.set", { resource: "unit", id: unit.id }, { from: unit.gender, to: gender });
    return profile;
  });
}

// ================================================================== stages

const stageTermsInput = z.object({
  stageId: idSchema,
  labelAr: requiredTextSchema(80).optional(),
  memberTermMaleAr: requiredTextSchema(40).optional(),
  memberTermFemaleAr: requiredTextSchema(40).optional(),
  /** The ages (D110): from the birthday of fromAge until the birthday of untilAge; the text follows them. */
  fromAge: z.number().int().min(3).max(99).nullable().optional(),
  untilAge: z.number().int().min(4).max(100).nullable().optional(),
  unitTermAr: requiredTextSchema(40).optional(),
  unitTermFemaleAr: textSchema(40).nullable().optional(),
  groupTermAr: requiredTextSchema(40).optional(),
  /** Whether the stage's groups have a secretary, a treasurer and a quartermaster (D115). */
  groupOffices: z.boolean().optional(),
  unitNamingHint: textSchema(120).optional(),
  groupNamingHint: textSchema(120).optional(),
});

export async function listStages() {
  return read((db) => db.stageDefinition.findMany({ orderBy: { order: "asc" } }));
}

/**
 * Edits a stage's terminology and ages (reference data). Two active stages
 * never share an age (a database rule): the ages suggest a new member's unit.
 */
export async function updateStageTerms(actor: Actor, input: z.input<typeof stageTermsInput>) {
  const { stageId, unitTermFemaleAr, ...terms } = parseInput(stageTermsInput, input);
  return inTransaction(async (tx) => {
    await authorize(tx, actor, "reference-data.manage", { kind: "organization" });
    const before = await tx.stageDefinition.findUnique({ where: { id: stageId } });
    if (!before) fail("NOT_FOUND");
    const fromAge = terms.fromAge !== undefined ? terms.fromAge : before.fromAge;
    const untilAge = terms.untilAge !== undefined ? terms.untilAge : before.untilAge;
    if (fromAge !== null && untilAge !== null && fromAge >= untilAge) fail("STAGE_AGES_ORDER", { fields: ["untilAge"] });
    const ages = terms.fromAge !== undefined || terms.untilAge !== undefined ? { ageRange: stageAgesText(fromAge, untilAge) } : {};
    const data = { ...terms, ...ages, ...(unitTermFemaleAr !== undefined ? { unitTermFemaleAr: unitTermFemaleAr || null } : {}) };
    const stage = await tx.stageDefinition.update({ where: { id: stageId }, data });
    await auditTx(tx, actor, "stage.update", { resource: "stage", id: stageId }, { fields: Object.keys(data).join(",") });
    return stage;
  });
}

// ================================================================== groups

const createGroupInput = z.object({
  unitId: idSchema,
  name: requiredTextSchema(80),
  description: textSchema(500).default(""),
});

export async function createGroup(actor: Actor, input: z.input<typeof createGroupInput>) {
  const { unitId, name, description } = parseInput(createGroupInput, input);
  return inTransaction(async (tx) => {
    const unit = await loadUnit(tx, unitId);
    await authorize(tx, actor, "groups.manage", { kind: "unit", unitId: unit.id });
    const taken = await tx.scoutGroup.findFirst({ where: { unitId: unit.id, name, isActive: true }, select: { id: true } });
    if (taken) fail("GROUP_NAME_TAKEN");
    const group = await tx.scoutGroup.create({ data: { unitId: unit.id, name, description, createdById: actor.userId } });
    await auditTx(tx, actor, "group.create", { resource: "group", id: group.id }, { unitId: unit.id, name });
    return group;
  });
}

async function loadGroup(tx: Tx, groupId: string) {
  const group = await tx.scoutGroup.findUnique({ where: { id: groupId } });
  if (!group) fail("GROUP_NOT_FOUND");
  return group;
}

const renameGroupInput = z.object({ groupId: idSchema, name: requiredTextSchema(80), description: textSchema(500).optional() });

export async function renameGroup(actor: Actor, input: z.input<typeof renameGroupInput>) {
  const { groupId, name, description } = parseInput(renameGroupInput, input);
  return inTransaction(async (tx) => {
    const group = await loadGroup(tx, groupId);
    await authorize(tx, actor, "groups.manage", { kind: "group", unitId: group.unitId, groupId: group.id });
    const updated = await tx.scoutGroup.update({ where: { id: group.id }, data: { name, ...(description !== undefined ? { description } : {}) } });
    await auditTx(tx, actor, "group.rename", { resource: "group", id: group.id }, { from: group.name, to: name });
    return updated;
  });
}

const groupIdInput = z.object({ groupId: idSchema });

/** Archives an empty group (it keeps its history). Members must leave it first. */
export async function archiveGroup(actor: Actor, input: z.input<typeof groupIdInput>) {
  const { groupId } = parseInput(groupIdInput, input);
  return inTransaction(async (tx) => {
    const group = await loadGroup(tx, groupId);
    await authorize(tx, actor, "groups.manage", { kind: "group", unitId: group.unitId, groupId: group.id });
    if (!group.isActive) return group;
    const current = await tx.groupMembership.count({ where: { groupId: group.id, endDate: null } });
    if (current > 0) fail("GROUP_HAS_CURRENT_MEMBERS");
    const updated = await tx.scoutGroup.update({ where: { id: group.id }, data: { isActive: false, archivedAt: new Date() } });
    await auditTx(tx, actor, "group.archive", { resource: "group", id: group.id });
    return updated;
  });
}

export async function restoreGroup(actor: Actor, input: z.input<typeof groupIdInput>) {
  const { groupId } = parseInput(groupIdInput, input);
  return inTransaction(async (tx) => {
    const group = await loadGroup(tx, groupId);
    await authorize(tx, actor, "groups.manage", { kind: "group", unitId: group.unitId, groupId: group.id });
    if (group.isActive) return group;
    const taken = await tx.scoutGroup.findFirst({ where: { unitId: group.unitId, name: group.name, isActive: true }, select: { id: true } });
    if (taken) fail("GROUP_NAME_TAKEN");
    const updated = await tx.scoutGroup.update({ where: { id: group.id }, data: { isActive: true, archivedAt: null } });
    await auditTx(tx, actor, "group.restore", { resource: "group", id: group.id });
    return updated;
  });
}

// =============================================================== positions

type TitledPosition = {
  titleAr: string;
  titles: { stageId: string; titleAr: string }[];
};

const definite = (term: string) => (term.startsWith("ال") ? term : `ال${term}`);

/**
 * The title to show for a position in a unit: the one defined for the unit's
 * stage, or else its own title with the stage's terms in place of «الوحدة»
 * and «المجموعة» («أمين سرّ الوحدة» → «أمين سرّ الفرقة»، «أمين صندوق المجموعة»
 * → «أمين صندوق الطليعة»; D115, question 3).
 */
export function positionTitle(position: TitledPosition, unit: TitleUnit | null | undefined): string {
  if (!unit?.stage) return position.titleAr;
  const { stage } = unit;
  const own = position.titles.find((t) => t.stageId === stage.id);
  if (own) return own.titleAr;
  return position.titleAr.replaceAll("الوحدة", definite(unitTerm(unit) ?? "وحدة")).replaceAll("المجموعة", definite(stage.groupTermAr));
}

/**
 * Positions that can be given inside a unit: the troop-wide GROUP and UNIT
 * positions plus the unit's own, with the titles of the unit's stage.
 */
export async function listPositionsForUnit(actor: Actor, unitId: string) {
  return read(async (db) => {
    const unit = await loadUnit(db, parseInput(idSchema, unitId));
    await authorize(db, actor, "members.read", { kind: "unit", unitId: unit.id });
    const positions = await db.position.findMany({
      where: { isActive: true, level: { in: ["GROUP", "UNIT"] }, OR: [{ unitId: null }, { unitId: unit.id }] },
      include: { titles: { select: { stageId: true, titleAr: true } } },
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    });
    return positions
      .filter((p) => p.level !== "GROUP" || !p.office || unit.stage?.groupOffices !== false)
      .map((p) => ({ ...p, displayTitle: positionTitle(p, unit) }));
  });
}

/** Troop-level positions and every troop-wide definition (for the troop's own screens). */
export async function listTroopPositions(actor: Actor, { includeArchived = false } = {}) {
  return read(async (db) => {
    await authorize(db, actor, "members.read", { kind: "organization" });
    return db.position.findMany({
      where: { unitId: null, ...(includeArchived ? {} : { isActive: true }) },
      include: { titles: { select: { stageId: true, titleAr: true } } },
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    });
  });
}

const stageTitlesSchema = z
  .array(z.object({ stageId: idSchema, titleAr: textSchema(80) }))
  .max(10)
  .optional();

const createPositionInput = z.object({
  /** Set: the unit's own position (GROUP or UNIT level). Absent: a troop-wide position. */
  unitId: idSchema.optional(),
  titleAr: requiredTextSchema(80),
  category: z.enum(["LEADERSHIP", "ADMINISTRATIVE"]),
  level: z.enum(["GROUP", "UNIT", "TROOP"]),
  maxHolders: z.number().int().min(1).max(50).nullable().default(null),
  order: z.number().int().min(0).max(10_000).default(500),
  stageTitles: stageTitlesSchema,
});

async function writeStageTitles(tx: Tx, positionId: string, titles: { stageId: string; titleAr: string }[] | undefined) {
  if (!titles) return;
  for (const { stageId, titleAr } of titles) {
    const stage = await tx.stageDefinition.findUnique({ where: { id: stageId }, select: { id: true } });
    if (!stage) fail("NOT_FOUND");
    if (titleAr) {
      await tx.positionTitle.upsert({
        where: { positionId_stageId: { positionId, stageId } },
        create: { positionId, stageId, titleAr },
        update: { titleAr },
      });
    } else {
      await tx.positionTitle.deleteMany({ where: { positionId, stageId } });
    }
  }
}

function positionScope(position: { unitId: string | null }) {
  return position.unitId ? ({ kind: "unit", unitId: position.unitId } as const) : ({ kind: "organization" } as const);
}

/** The role of the positions the troop or a unit adds: it opens nothing by itself (12-offices.md §10). */
export const OFFICE_HOLDER_ROLE = "role_office_holder";

/** Creates a position: troop-wide (troop administrators) or a unit's own (that unit's leadership). */
export async function createPosition(actor: Actor, input: z.input<typeof createPositionInput>) {
  const data = parseInput(createPositionInput, input);
  return inTransaction(async (tx) => {
    let unitId: string | null = null;
    if (data.unitId) {
      unitId = (await loadUnit(tx, data.unitId)).id;
      if (data.level === "TROOP") fail("UNIT_POSITION_LEVEL");
    }
    await authorize(tx, actor, "positions.manage", positionScope({ unitId }));
    const taken = await tx.position.findFirst({ where: { unitId, titleAr: data.titleAr, isActive: true }, select: { id: true } });
    if (taken) fail("POSITION_TITLE_TAKEN");
    const position = await tx.position.create({
      data: {
        key: `${unitId ? "unit" : "troop"}_${randomUUID()}`,
        titleAr: data.titleAr,
        category: data.category as PositionCategory,
        level: data.level as PositionLevel,
        unitId,
        maxHolders: data.maxHolders,
        order: data.order,
        roleId: OFFICE_HOLDER_ROLE,
        createdById: actor.userId,
      },
    });
    await writeStageTitles(tx, position.id, data.stageTitles);
    await auditTx(tx, actor, "position.create", { resource: "position", id: position.id }, {
      unitId,
      level: position.level,
      title: position.titleAr,
      maxHolders: position.maxHolders,
    });
    return tx.position.findUniqueOrThrow({ where: { id: position.id }, include: { titles: true } });
  });
}

const updatePositionInput = z.object({
  positionId: idSchema,
  titleAr: requiredTextSchema(80).optional(),
  category: z.enum(["LEADERSHIP", "ADMINISTRATIVE"]).optional(),
  maxHolders: z.number().int().min(1).max(50).nullable().optional(),
  order: z.number().int().min(0).max(10_000).optional(),
  stageTitles: stageTitlesSchema,
});

/**
 * Edits a position. Its level and scope never change once created (appointments
 * already given keep their meaning); lowering maxHolders doesn't end current
 * holders, it only limits new appointments.
 */
export async function updatePosition(actor: Actor, input: z.input<typeof updatePositionInput>) {
  const { positionId, stageTitles, ...changes } = parseInput(updatePositionInput, input);
  return inTransaction(async (tx) => {
    const before = await tx.position.findUnique({ where: { id: positionId } });
    if (!before) fail("POSITION_NOT_FOUND");
    await authorize(tx, actor, "positions.manage", positionScope(before));
    if (changes.titleAr && changes.titleAr !== before.titleAr && before.isActive) {
      const taken = await tx.position.findFirst({
        where: { unitId: before.unitId, titleAr: changes.titleAr, isActive: true, id: { not: before.id } },
        select: { id: true },
      });
      if (taken) fail("POSITION_TITLE_TAKEN");
    }
    await tx.position.update({ where: { id: before.id }, data: changes });
    await writeStageTitles(tx, before.id, stageTitles);
    await auditTx(tx, actor, "position.update", { resource: "position", id: before.id }, {
      fields: [...Object.keys(changes), ...(stageTitles ? ["stageTitles"] : [])].join(","),
      fromTitle: changes.titleAr ? before.titleAr : undefined,
      toTitle: changes.titleAr,
      fromMaxHolders: changes.maxHolders !== undefined ? before.maxHolders : undefined,
      toMaxHolders: changes.maxHolders,
    });
    return tx.position.findUniqueOrThrow({ where: { id: before.id }, include: { titles: true } });
  });
}

const positionIdInput = z.object({ positionId: idSchema });

/** Archives a position: no new appointments; current and past ones are kept. */
export async function archivePosition(actor: Actor, input: z.input<typeof positionIdInput>) {
  const { positionId } = parseInput(positionIdInput, input);
  return inTransaction(async (tx) => {
    const position = await tx.position.findUnique({ where: { id: positionId } });
    if (!position) fail("POSITION_NOT_FOUND");
    await authorize(tx, actor, "positions.manage", positionScope(position));
    const updated = await tx.position.update({ where: { id: position.id }, data: { isActive: false } });
    await auditTx(tx, actor, "position.archive", { resource: "position", id: position.id });
    return updated;
  });
}

/** Deletes a position that was never used and isn't one of the principal ones. Otherwise archive it. */
export async function deletePosition(actor: Actor, input: z.input<typeof positionIdInput>) {
  const { positionId } = parseInput(positionIdInput, input);
  return inTransaction(async (tx) => {
    const position = await tx.position.findUnique({ where: { id: positionId } });
    if (!position) fail("POSITION_NOT_FOUND");
    await authorize(tx, actor, "positions.manage", positionScope(position));
    if (position.isSystem) fail("POSITION_SYSTEM_PROTECTED");
    if (await tx.officialAssignment.count({ where: { positionId: position.id } })) fail("POSITION_IN_USE");
    await tx.position.delete({ where: { id: position.id } });
    await auditTx(tx, actor, "position.delete", { resource: "position", id: position.id }, {
      title: position.titleAr,
      unitId: position.unitId,
      level: position.level,
    });
  });
}
