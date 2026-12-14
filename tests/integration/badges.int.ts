import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import {
  addBadgeRequirement,
  createTroopBadge,
  getBadgeGuideScreen,
  getBadgeGuidesScreen,
  getBadgeScreen,
  getUnitScreen,
  getWorkspace,
  setUnitBadgeGuide,
  updateBadge,
  updateBadgeRequirement,
  type Actor,
} from "@/modules/registry";
import { RegistryError, toRegistryError } from "@/modules/registry/errors";
import { createOrg, rejectsWith, sqlRejects, userWith, type Org } from "./registry-fixtures";

// Increment 8a: the badge catalogue, seeded by its migration from the Arab
// Scout Region's four guides; read by every account, kept by whoever manages
// reference data (D106); each unit uses its stage's guide unless set
// otherwise. Nothing is deleted, keys never change, a badge's rule can be met.

let org: Org;
let admin: Actor;
let troopSecretary: Actor; // manages reference data: keeps the catalogue
let registryOfficer: Actor; // the same
let unitLeaderA: Actor; // reads; keeps nothing
let unitSecA: Actor;
let editor: Actor; // site content only
let memberOnly: Actor; // an account with no role

const audits = (action: string, targetId: string) => prisma.auditLog.findMany({ where: { action, targetId }, orderBy: { createdAt: "asc" } });
const badgeByKey = (key: string) => prisma.badge.findUniqueOrThrow({ where: { key } });

before(async () => {
  org = await createOrg("p8a");
  admin = org.actor;
  troopSecretary = (await userWith("ts8a", { role: "troop_secretary", org: true })).actor;
  registryOfficer = (await userWith("ro8a", { role: "registry_officer", org: true })).actor;
  unitLeaderA = (await userWith("ula8a", { role: "unit_leader", unitId: org.scoutsA.id })).actor;
  unitSecA = (await userWith("usa8a", { role: "unit_secretary", unitId: org.scoutsA.id })).actor;
  editor = (await userWith("ed8a", { role: "site_editor", org: true })).actor;
  memberOnly = (await userWith("m8a")).actor;
});
after(async () => {
  await prisma.$disconnect();
});

test("the migration seeds the four guides as catalogued, each stage with its guide (the advanced one since D110)", async () => {
  const guides = await prisma.badgeGuide.findMany({ orderBy: { order: "asc" }, include: { stage: { select: { key: true } } } });
  assert.deepEqual(
    guides.map((g) => [g.key, g.stage?.key ?? null, g.reminderDays, g.hasMedals]),
    [
      ["cubs", "cubs", 75, false],
      ["scouts", "scouts", 75, true],
      ["advanced", "advanced", 60, false],
      ["rovers", "rovers", 60, false],
    ],
  );
  const seeded = { createdById: null };
  assert.equal(await prisma.badge.count({ where: { origin: "REGION", ...seeded } }), 271);
  assert.equal(await prisma.badgeRequirement.count({ where: { badge: { origin: "REGION" }, ...seeded } }), 1778);
  assert.equal(await prisma.badgeGroup.count({ where: seeded }), 30);
  assert.equal(await prisma.badgeGroup.count({ where: { medalNameAr: { not: null } } }), 10);
  const counts = await prisma.badge.groupBy({ by: ["guideId"], where: seeded, _count: true });
  const byGuide = Object.fromEntries(counts.map((c) => [c.guideId, c._count]));
  assert.deepEqual(byGuide, { badgeguide_cubs: 74, badgeguide_scouts: 87, badgeguide_advanced: 90, badgeguide_rovers: 20 });

  // A badge as printed: «راكب الدراجة» of the scouts, 7 of 9 with 8 and 9 compulsory.
  const cyclist = await prisma.badge.findUniqueOrThrow({ where: { key: "scouts.cyclist" }, include: { requirements: { orderBy: { number: "asc" } } } });
  assert.equal(cyclist.nameAr, "راكب الدراجة");
  assert.equal(cyclist.passCount, 7);
  assert.equal(cyclist.picture, "scouts/cyclist.webp");
  assert.deepEqual(cyclist.requirements.filter((r) => r.isCompulsory).map((r) => r.number), [8, 9]);
  // A requirement that asks for a badge points at it (ticked by hand, D106).
  const diver = await prisma.badgeRequirement.findFirstOrThrow({ where: { badge: { key: "scouts.diver" }, requiresBadge: { key: "scouts.swimmer" } } });
  assert.ok(diver);
});

test("every account reads the catalogue; only its keepers see withdrawn entries and the units", async () => {
  assert.equal((await getWorkspace(memberOnly)).sections.badges, true);
  const guides = await getBadgeGuidesScreen(memberOnly);
  assert.deepEqual(guides.guides.map((g) => g.key), ["cubs", "scouts", "advanced", "rovers"]);
  assert.equal(guides.can.manage, false);
  assert.ok(guides.guides.every((g) => g.units.length === 0), "units are listed for the catalogue's keepers only");

  const scouts = await getBadgeGuideScreen(memberOnly, "scouts");
  assert.equal(scouts.groups.length, 10);
  assert.ok(scouts.groups.every((g) => g.medal && g.medal.badgeCount === 4 && g.medal.pictureUrl?.startsWith("/images/badges/scouts/medal-")));
  assert.equal(scouts.groups.reduce((n, g) => n + g.badges.length, scouts.ungrouped.length), 87);
  const rovers = await getBadgeGuideScreen(memberOnly, "rovers");
  assert.equal(rovers.groups.length, 0);
  assert.equal(rovers.ungrouped.length, 20);

  const swimmer = await getBadgeScreen(memberOnly, "scouts", "swimmer");
  assert.equal(swimmer.badge.pictureUrl, "/images/badges/scouts/swimmer.webp");
  assert.ok(swimmer.requiredBy.some((b) => b.slug === "diver"));
  assert.deepEqual(swimmer.options, { groups: [], badges: [] }, "no editing options for a reader");
  const diver = await getBadgeScreen(memberOnly, "scouts", "diver");
  assert.ok(diver.requirements.some((r) => r.requiresBadge?.slug === "swimmer"));

  await rejectsWith(getBadgeGuideScreen(memberOnly, "brownies"), "BADGE_GUIDE_NOT_FOUND");
  await rejectsWith(getBadgeGuideScreen(memberOnly, "../x"), "BADGE_GUIDE_NOT_FOUND");
  await rejectsWith(getBadgeScreen(memberOnly, "scouts", "no_such_badge"), "BADGE_NOT_FOUND");
  await rejectsWith(getBadgeScreen(memberOnly, "scouts", "Swimmer"), "BADGE_NOT_FOUND");
  // A badge of another guide is not found under this one.
  await rejectsWith(getBadgeScreen(memberOnly, "rovers", "swimmer"), "BADGE_NOT_FOUND");
});

test("only whoever manages reference data edits the catalogue", async () => {
  const swimmer = await badgeByKey("cubs.swimmer");
  for (const actor of [unitLeaderA, unitSecA, editor, memberOnly]) {
    await rejectsWith(createTroopBadge(actor, { guideId: "badgeguide_cubs", nameAr: "شارة لا تُضاف 8a" }), "FORBIDDEN");
    await rejectsWith(updateBadge(actor, { badgeId: swimmer.id, isActive: false }), "FORBIDDEN");
    await rejectsWith(addBadgeRequirement(actor, { badgeId: swimmer.id, textAr: "متطلب لا يُضاف" }), "FORBIDDEN");
    const req = await prisma.badgeRequirement.findFirstOrThrow({ where: { badgeId: swimmer.id } });
    await rejectsWith(updateBadgeRequirement(actor, { requirementId: req.id, textAr: "نصّ آخر" }), "FORBIDDEN");
  }
  const screen = await getBadgeScreen(registryOfficer, "cubs", "swimmer");
  assert.equal(screen.can.manage, true);
  assert.ok(screen.options.badges.length > 0);
});

test("the troop's own badges: added to a guide, named once per guide, with requirements and a rule that can be met", async () => {
  const created = await createTroopBadge(troopSecretary, {
    guideId: "badgeguide_scouts",
    groupId: "badgegroup_scouts_culture",
    nameAr: "  هاوي   تاريخ الفوج 8a ",
    introAr: "لكي يحصل الكشاف على هذه الشارة عليه أن يجتاز المتطلبات التالية.",
  });
  assert.match(created.key, /^scouts\.t_[0-9a-f]{12}$/);
  const badge = await prisma.badge.findUniqueOrThrow({ where: { id: created.id } });
  assert.equal(badge.nameAr, "هاوي تاريخ الفوج 8a");
  assert.equal(badge.origin, "TROOP");
  assert.equal(badge.passCount, null);
  assert.equal(badge.picture, null);
  assert.equal((await audits("badge.create", badge.id)).length, 1);

  // One name per guide, spaces and case ignored; another guide may reuse it.
  await rejectsWith(createTroopBadge(troopSecretary, { guideId: "badgeguide_scouts", nameAr: "هاوي تاريخ الفوج 8A" }), "BADGE_NAME_TAKEN");
  await rejectsWith(createTroopBadge(troopSecretary, { guideId: "badgeguide_scouts", nameAr: "السباح" }), "BADGE_NAME_TAKEN");
  await createTroopBadge(troopSecretary, { guideId: "badgeguide_advanced", nameAr: "هاوي تاريخ الفوج 8a" });
  // A group of another guide is refused.
  await rejectsWith(createTroopBadge(troopSecretary, { guideId: "badgeguide_scouts", groupId: "badgegroup_cubs_culture", nameAr: "شارة أخرى 8a" }), "BADGE_GROUP_MISMATCH");
  await rejectsWith(updateBadge(troopSecretary, { badgeId: badge.id, groupId: "badgegroup_advanced_culture" }), "BADGE_GROUP_MISMATCH");

  // Requirements are numbered in order; one may ask for another badge, never its own.
  const swimmer = await badgeByKey("scouts.swimmer");
  const r1 = await addBadgeRequirement(troopSecretary, { badgeId: badge.id, textAr: "يعدّد خمسة من مؤسّسي الفوج.", items: [" الأوّل ", "", "الثاني"] });
  const r2 = await addBadgeRequirement(troopSecretary, { badgeId: badge.id, textAr: "يزور مقرّ الفوج القديم.", isCompulsory: true });
  const r3 = await addBadgeRequirement(troopSecretary, { badgeId: badge.id, textAr: "يحصل على شارة سباح.", requiresBadgeId: swimmer.id });
  assert.deepEqual([r1.number, r2.number, r3.number], [1, 2, 3]);
  const first = await prisma.badgeRequirement.findUniqueOrThrow({ where: { id: r1.id } });
  assert.deepEqual(first.items, ["الأوّل", "الثاني"]);
  assert.equal(first.printed, "1");
  await rejectsWith(addBadgeRequirement(troopSecretary, { badgeId: badge.id, textAr: "يحصل على هذه الشارة.", requiresBadgeId: badge.id }), "BADGE_REQUIRES_ITSELF");

  // The rule: 2 of 3, with the compulsory one among them.
  await updateBadge(troopSecretary, { badgeId: badge.id, passCount: 2 });
  await rejectsWith(updateBadge(troopSecretary, { badgeId: badge.id, passCount: 4 }), "BADGE_RULE_TOO_FEW");
  await updateBadgeRequirement(troopSecretary, { requirementId: r1.id, isCompulsory: true });
  await rejectsWith(updateBadgeRequirement(troopSecretary, { requirementId: r3.id, isCompulsory: true }), "BADGE_RULE_COMPULSORY");
  // Withdrawing a requirement may not leave fewer than the number needed.
  await updateBadgeRequirement(troopSecretary, { requirementId: r3.id, isActive: false });
  await rejectsWith(updateBadgeRequirement(troopSecretary, { requirementId: r2.id, isActive: false }), "BADGE_RULE_TOO_FEW");
  const changed = await updateBadgeRequirement(troopSecretary, { requirementId: r2.id, textAr: "يزور مقرّ الفوج الأوّل." });
  assert.deepEqual(changed.changed, ["textAr"]);
  const [audit] = await audits("badge_requirement.update", r2.id);
  assert.ok(!(audit.meta ?? "").includes("مقرّ"), "the audit log names fields, never text");
  assert.deepEqual((await updateBadge(troopSecretary, { badgeId: badge.id, passCount: 2 })).changed, [], "nothing changed, nothing logged");

  // The reader sees the active requirements only, and the rule they give.
  const asReader = await getBadgeScreen(memberOnly, "scouts", created.slug);
  assert.deepEqual(asReader.requirements.map((r) => r.number), [1, 2]);
  assert.equal(asReader.badge.activeRequirements, 2);
  assert.deepEqual(asReader.badge.compulsory, ["1", "2"]);
  const asKeeper = await getBadgeScreen(troopSecretary, "scouts", created.slug);
  assert.deepEqual(asKeeper.requirements.map((r) => [r.number, r.isActive]), [[1, true], [2, true], [3, false]]);
});

test("a withdrawn badge is hidden from readers and kept for its keepers", async () => {
  const translator = await badgeByKey("rovers.translator");
  await updateBadge(registryOfficer, { badgeId: translator.id, isActive: false });
  const reader = await getBadgeGuideScreen(memberOnly, "rovers");
  assert.ok(!reader.ungrouped.some((b) => b.id === translator.id));
  await rejectsWith(getBadgeScreen(memberOnly, "rovers", "translator"), "BADGE_NOT_FOUND");
  const keeper = await getBadgeGuideScreen(registryOfficer, "rovers");
  assert.ok(keeper.ungrouped.some((b) => b.id === translator.id && !b.isActive));
  await updateBadge(registryOfficer, { badgeId: translator.id, isActive: true });
  assert.ok((await getBadgeScreen(memberOnly, "rovers", "translator")).badge.isActive);
  assert.equal((await audits("badge.update", translator.id)).length, 2);
});

test("each unit uses its stage's guide unless set otherwise; a unit of advanced scouts is set to the advanced guide", async () => {
  const before = await getUnitScreen(admin, org.scoutsB.id);
  assert.equal(before.badgeGuide?.key, "scouts");
  assert.equal(before.badgeGuide?.own, false);
  assert.equal(before.can.setBadgeGuide, true);
  assert.deepEqual(before.badgeGuides.map((g) => g.key), ["cubs", "scouts", "advanced", "rovers"]);
  assert.equal((await getUnitScreen(admin, org.cubs.id)).badgeGuide?.key, "cubs");
  assert.equal((await getUnitScreen(admin, org.rovers.id)).badgeGuide?.key, "rovers");

  // The unit leader reads the guide, and sets nothing.
  const leaderView = await getUnitScreen(unitLeaderA, org.scoutsA.id);
  assert.equal(leaderView.badgeGuide?.key, "scouts");
  assert.equal(leaderView.can.setBadgeGuide, false);
  assert.deepEqual(leaderView.badgeGuides, []);
  await rejectsWith(setUnitBadgeGuide(unitLeaderA, { unitId: org.scoutsA.id, guideId: "badgeguide_advanced" }), "FORBIDDEN");

  assert.deepEqual(await setUnitBadgeGuide(troopSecretary, { unitId: org.scoutsB.id, guideId: "badgeguide_advanced" }), { changed: true });
  const after = await getUnitScreen(admin, org.scoutsB.id);
  assert.deepEqual([after.badgeGuide?.key, after.badgeGuide?.own], ["advanced", true]);
  const listed = await getBadgeGuidesScreen(troopSecretary);
  assert.ok(listed.guides.find((g) => g.key === "advanced")?.units.some((u) => u.id === org.scoutsB.id && u.own));
  assert.ok(!listed.guides.find((g) => g.key === "scouts")?.units.some((u) => u.id === org.scoutsB.id));
  assert.ok(listed.guides.find((g) => g.key === "scouts")?.units.some((u) => u.id === org.scoutsA.id && !u.own));
  const [audit] = await audits("unit.badge_guide.set", org.scoutsB.id);
  assert.match(audit.meta ?? "", /badgeguide_advanced/);
  assert.deepEqual(await setUnitBadgeGuide(troopSecretary, { unitId: org.scoutsB.id, guideId: "badgeguide_advanced" }), { changed: false });

  // A withdrawn guide is not set on a unit.
  await prisma.$executeRawUnsafe(`UPDATE "BadgeGuide" SET "isActive" = false WHERE "id" = 'badgeguide_rovers'`);
  try {
    await rejectsWith(setUnitBadgeGuide(troopSecretary, { unitId: org.scoutsA.id, guideId: "badgeguide_rovers" }), "BADGE_GUIDE_WITHDRAWN");
    await rejectsWith(getBadgeGuideScreen(memberOnly, "rovers"), "BADGE_GUIDE_NOT_FOUND");
  } finally {
    await prisma.$executeRawUnsafe(`UPDATE "BadgeGuide" SET "isActive" = true WHERE "id" = 'badgeguide_rovers'`);
  }
  await rejectsWith(setUnitBadgeGuide(troopSecretary, { unitId: org.scoutsA.id, guideId: "no_such_guide" }), "BADGE_GUIDE_NOT_FOUND");
  await rejectsWith(setUnitBadgeGuide(troopSecretary, { unitId: org.troop.id, guideId: "badgeguide_scouts" }), "UNIT_NOT_FOUND");

  // Back to the stage's guide.
  await setUnitBadgeGuide(troopSecretary, { unitId: org.scoutsB.id, guideId: null });
  assert.deepEqual([(await getUnitScreen(admin, org.scoutsB.id)).badgeGuide?.key, (await getUnitScreen(admin, org.scoutsB.id)).badgeGuide?.own], ["scouts", false]);
});

test("the database keeps the catalogue: nothing deleted, keys and places fixed, rules that can be met", async () => {
  const cyclist = await badgeByKey("scouts.cyclist");
  const req = await prisma.badgeRequirement.findFirstOrThrow({ where: { badgeId: cyclist.id, number: 1 } });
  for (const [table, id] of [
    ["BadgeGuide", "badgeguide_scouts"],
    ["BadgeGroup", "badgegroup_scouts_sports"],
    ["Badge", cyclist.id],
    ["BadgeRequirement", req.id],
  ] as const) {
    await sqlRejects(`DELETE FROM "${table}" WHERE "id" = $1`, /RF_HISTORY_DELETE_FORBIDDEN/, id);
  }
  await sqlRejects(`UPDATE "Badge" SET "key" = 'scouts.bicycle' WHERE "id" = $1`, /RF_REFERENCE_KEY_IMMUTABLE/, cyclist.id);
  await sqlRejects(`UPDATE "BadgeGuide" SET "key" = 'boys' WHERE "id" = 'badgeguide_scouts'`, /RF_REFERENCE_KEY_IMMUTABLE/);
  await sqlRejects(`UPDATE "Badge" SET "guideId" = 'badgeguide_advanced', "groupId" = NULL WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, cyclist.id);
  await sqlRejects(`UPDATE "Badge" SET "origin" = 'TROOP' WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, cyclist.id);
  await sqlRejects(`UPDATE "BadgeRequirement" SET "number" = 42 WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, req.id);
  await sqlRejects(`UPDATE "BadgeRequirement" SET "badgeId" = 'badge_scouts_swimmer' WHERE "id" = $1`, /RF_HISTORY_IDENTITY_IMMUTABLE/, req.id);
  await sqlRejects(`UPDATE "BadgeGroup" SET "guideId" = 'badgeguide_cubs' WHERE "id" = 'badgegroup_scouts_sports'`, /RF_HISTORY_IDENTITY_IMMUTABLE/);
  // A badge's group is of its guide.
  await sqlRejects(`UPDATE "Badge" SET "groupId" = 'badgegroup_cubs_sports' WHERE "id" = $1`, /Badge_groupId_guideId_fkey/, cyclist.id);
  // The rule can be met, checked at commit: 7 of 9 can't become 10 of 9, nor lose 3 requirements.
  await sqlRejects(`UPDATE "Badge" SET "passCount" = 10 WHERE "id" = $1`, /RF_BADGE_RULE/, cyclist.id);
  await sqlRejects(`UPDATE "BadgeRequirement" SET "isActive" = false WHERE "badgeId" = $1 AND "number" <= 3`, /RF_BADGE_RULE/, cyclist.id);
  await sqlRejects(`UPDATE "Badge" SET "passCount" = 1 WHERE "id" = $1`, /RF_BADGE_RULE/, cyclist.id);
  const raced = await prisma.badge.update({ where: { id: cyclist.id }, data: { passCount: 12 } }).catch((e: unknown) => e);
  assert.equal((toRegistryError(raced) as RegistryError).code, "BADGE_RULE_IMPOSSIBLE");
  assert.equal((await badgeByKey("scouts.cyclist")).passCount, 7);
  // Formats and blanks.
  await sqlRejects(`UPDATE "Badge" SET "picture" = '../../secret.webp' WHERE "id" = $1`, /Badge_picture/, cyclist.id);
  await sqlRejects(`UPDATE "Badge" SET "picture" = 'https://example.com/a.webp' WHERE "id" = $1`, /Badge_picture/, cyclist.id);
  await sqlRejects(`UPDATE "Badge" SET "nameAr" = '  ' WHERE "id" = $1`, /Badge_required/, cyclist.id);
  await sqlRejects(`UPDATE "BadgeRequirement" SET "textAr" = '' WHERE "id" = $1`, /BadgeRequirement_required/, req.id);
  await sqlRejects(`UPDATE "BadgeRequirement" SET "requiresBadgeId" = "badgeId" WHERE "id" = $1`, /BadgeRequirement_not_itself/, req.id);
  await sqlRejects(
    `INSERT INTO "Badge" ("id", "key", "guideId", "nameAr", "updatedAt") VALUES ('badge_bad_8a', 'Scouts Bad', 'badgeguide_scouts', 'شارة', now())`,
    /Badge_key_format/,
  );
  await sqlRejects(`UPDATE "BadgeGroup" SET "medalBadgeCount" = NULL WHERE "id" = 'badgegroup_scouts_sports'`, /BadgeGroup_medal/);
  // One default guide per stage.
  await sqlRejects(`UPDATE "BadgeGuide" SET "stageId" = (SELECT "stageId" FROM "BadgeGuide" WHERE "key" = 'scouts') WHERE "key" = 'advanced'`, /23505|Key \("stageId"\)/);
});
