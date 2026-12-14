// Prints the SQL that seeds the badge catalogue (increment 8a) from
// docs/platform/badges/catalogue.json: the four guides of the Arab Scout
// Region, their groups and medals, badges and requirements.
//
//   node scripts/badge-catalogue-sql.mjs > seed.sql
//
// Used once, to write the seed of migration 20261214120000_badge_catalogue;
// kept so the seed can be checked against the catalogue. Ids are fixed and
// readable (badge_scouts_cyclist), the text is the catalogue's as is.

import { readFileSync } from "node:fs";

const catalogue = JSON.parse(readFileSync(new URL("../docs/platform/badges/catalogue.json", import.meta.url), "utf8"));

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const textOrNull = (s) => (s === null || s === undefined ? "NULL" : q(s));
const intOrNull = (n) => (n === null || n === undefined ? "NULL" : String(Number.parseInt(n, 10)));
const textArray = (items) => (items.length ? `ARRAY[${items.map(q).join(", ")}]::TEXT[]` : "'{}'::TEXT[]");
/** Catalogue paths are relative to docs/platform/badges; the app serves them from /images/badges/. */
const picture = (p) => {
  if (!p) return "NULL";
  const m = /^pictures\/([a-z][a-z0-9_]*\/[a-z0-9_-]+\.webp)$/.exec(p);
  if (!m) throw new Error(`unexpected picture path ${p}`);
  return q(m[1]);
};
const guideId = (g) => `badgeguide_${g}`;
const groupId = (g, k) => `badgegroup_${g}_${k}`;
const badgeId = (key) => {
  const [g, slug] = key.split(".");
  return `badge_${g}_${slug}`;
};
const requirementId = (key, n) => `${badgeId(key).replace(/^badge_/, "badgereq_")}_${String(n).padStart(2, "0")}`;
/** The guides' delays (rule 7 of their opening pages), in days: two months and a half, or two. */
const reminderDays = (months) => {
  if (months === 2.5) return 75;
  if (months === 2) return 60;
  throw new Error(`unexpected reminder delay ${months}`);
};

const ids = new Set();
const id = (value) => {
  if (value.length > 64 || ids.has(value)) throw new Error(`bad id ${value}`);
  ids.add(value);
  return q(value);
};

const { source, guides } = catalogue;
const out = [];
const now = "CURRENT_TIMESTAMP";

out.push(`INSERT INTO "BadgeGuide" ("id", "key", "titleAr", "issuerAr", "edition", "noticeAr", "regionStageAr", "subjectAr", "stageId", "reminderDays", "hasMedals", "order", "updatedAt") VALUES`);
out.push(
  guides
    .map((g, i) => {
      // The scouts' stage of the troop also holds the advanced scouts: the advanced guide is the default of no stage (D106).
      const stage = g.key === "advanced" ? "NULL" : `(SELECT "id" FROM "StageDefinition" WHERE "key" = ${q(g.troopStage)})`;
      return `  (${id(guideId(g.key))}, ${q(g.key)}, ${q(g.titleAr)}, ${q(source.issuerAr)}, ${intOrNull(g.edition)}, ${q(source.licenceAr)}, ${q(g.regionStageAr)}, ${q(g.subjectAr)}, ${stage}, ${reminderDays(g.reminderMonths)}, ${g.hasMedals ? "true" : "false"}, ${(i + 1) * 10}, ${now})`;
    })
    .join(",\n") + ";",
);

const groupRows = [];
for (const g of guides) {
  for (const gr of g.groups) {
    const medal = gr.medal;
    groupRows.push(
      `  (${id(groupId(g.key, gr.key))}, ${q(guideId(g.key))}, ${q(gr.key)}, ${q(gr.labelAr)}, ${(gr.order ?? 0) * 10}, ` +
        `${medal ? q(medal.nameAr) : "NULL"}, ${medal ? picture(medal.picture) : "NULL"}, ${medal ? intOrNull(medal.page) : "NULL"}, ${medal ? intOrNull(gr.badgesForMedal) : "NULL"}, ${now})`,
    );
  }
}
out.push("");
out.push(`INSERT INTO "BadgeGroup" ("id", "guideId", "key", "labelAr", "order", "medalNameAr", "medalPicture", "medalPage", "medalBadgeCount", "updatedAt") VALUES`);
out.push(groupRows.join(",\n") + ";");

for (const g of guides) {
  out.push("");
  out.push(`-- ${g.titleAr}: ${g.badges.length} badges`);
  out.push(`INSERT INTO "Badge" ("id", "key", "guideId", "groupId", "origin", "nameAr", "introAr", "notesAr", "passCount", "page", "picture", "order", "updatedAt") VALUES`);
  out.push(
    g.badges
      .map((b, i) => {
        if (b.key !== `${g.key}.${b.slug}`) throw new Error(`key ${b.key}`);
        return `  (${id(badgeId(b.key))}, ${q(b.key)}, ${q(guideId(g.key))}, ${b.group ? q(groupId(g.key, b.group)) : "NULL"}, 'REGION', ${q(b.nameAr)}, ${q(b.intro ?? "")}, ${q((b.notes ?? []).join("\n"))}, ${intOrNull(b.passCount)}, ${intOrNull(b.page)}, ${picture(b.picture)}, ${(i + 1) * 10}, ${now})`;
      })
      .join(",\n") + ";",
  );
}

for (const g of guides) {
  const rows = [];
  for (const b of g.badges) {
    for (const r of b.requirements) {
      rows.push(
        `  (${id(requirementId(b.key, r.n))}, ${q(badgeId(b.key))}, ${intOrNull(r.n)}, ${q(r.printed ?? "")}, ${q(r.text)}, ${textArray(r.items ?? [])}, ${r.mandatory ? "true" : "false"}, ${r.requiresBadge ? q(badgeId(r.requiresBadge)) : "NULL"}, ${now})`,
      );
    }
  }
  out.push("");
  out.push(`-- ${g.titleAr}: ${rows.length} requirements`);
  out.push(`INSERT INTO "BadgeRequirement" ("id", "badgeId", "number", "printed", "textAr", "items", "isCompulsory", "requiresBadgeId", "updatedAt") VALUES`);
  out.push(rows.join(",\n") + ";");
}

process.stdout.write(out.join("\n") + "\n");
