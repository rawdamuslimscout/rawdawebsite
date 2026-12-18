import type { RegistryStatus, ReviewDecision } from "@prisma/client";
import type { Actor } from "./access";
import type { Tx } from "./common";
import { CORE_SECTION_KEYS } from "./config";

/**
 * The sections of a member's file that are verified one by one (02 §9): the
 * enabled sections of the published configuration. Version 1 has the official
 * form's eight sections, with section 5 split so that health is reviewed only
 * by those who may read it; the troop may add its own (increment 4d).
 */
export const SECTION_KEYS = CORE_SECTION_KEYS;
/** A section key: one of the nine official ones, or one the troop added. */
export type SectionKey = string;
export const isSectionKey = (value: unknown): value is SectionKey => typeof value === "string" && /^[a-z][a-z0-9_]{1,40}$/.test(value);

export type SectionStatus = "PENDING" | ReviewDecision;

const EXACT: Record<string, SectionKey[]> = {
  "member.create": ["personal"],
  "member.restricted.update": ["personal"],
  "member.health.update": ["health"],
  "member.scouting.update": ["scouting"],
  "member.languages.update": ["general"],
  "member.hobbies.update": ["general"],
};

const PREFIXES: [string, SectionKey][] = [
  ["member.address.", "residence"],
  ["member.education.", "education"],
  ["member.employment.", "employment"],
  ["member.emergency_contact.", "emergency"],
  ["member.rank.", "scouting"],
  ["member.degree.", "scouting"],
  ["member.course.", "scouting"],
  ["member.task.", "scouting"],
  ["member.study.", "leadership"],
  ["member.wood_badge.", "leadership"],
  ["member.leadership_body.", "leadership"],
  ["member.external_position.", "leadership"],
];

type Meta = Record<string, string | number | boolean | null | undefined>;

/**
 * The sections an audited change of a member touches. The same mapping fills
 * SectionState from the existing audit log in migration 20261208180000.
 * Placement, appointments and statuses have their own history and rights and
 * are not part of the verified sections; reads (member.health.read) are not
 * changes, nor is anything recorded with no field changed. A document
 * uploaded or withdrawn for a file field changes that field's section
 * (increment 5b); reviewing or purging a document doesn't.
 */
export function sectionsOfChange(action: string, meta: Meta): SectionKey[] {
  const fields = typeof meta.fields === "string" ? meta.fields.split(",").filter(Boolean) : null;
  if (action === "member.update") return fields?.length ? ["personal"] : [];
  if (action === "member.personal.update") {
    if (!fields?.length) return [];
    const out: SectionKey[] = [];
    if (fields.some((f) => f !== "isEmployed")) out.push("personal");
    if (fields.includes("isEmployed")) out.push("employment");
    return out;
  }
  if (
    action === "member.field_response.set" ||
    action === "member.field_response.clear" ||
    action === "member.custom_field.update" ||
    action === "member.document.upload" ||
    action === "member.document.withdraw"
  ) {
    return isSectionKey(meta.section) ? [meta.section] : [];
  }
  if (EXACT[action]) return EXACT[action];
  const prefix = PREFIXES.find(([p]) => action.startsWith(p));
  return prefix ? [prefix[1]] : [];
}

/** Audited field names whose new value supersedes an explicit "unknown / not applicable" answer. */
const RESPONSE_KEY_OF_FIELD: Record<string, string> = {
  dateOfBirth: "member.dateOfBirth",
  placeOfBirth: "member.placeOfBirth",
  email: "member.email",
  motherMaidenName: "family.motherMaidenName",
  fatherPhone: "family.fatherPhone",
  motherPhone: "family.motherPhone",
  nationalityId: "member.nationality",
  nationalityOther: "member.nationality",
  civilRegistryNumber: "member.civilRegistryNumber",
  civilRegistryPlace: "member.civilRegistryPlace",
};

/** A change of a list entry that its sessions' participants see: its name (not its notes, nor whether it is still offered). */
const renamed = (meta: Meta) => typeof meta.fields === "string" && meta.fields.split(",").includes("name");

/** Records `userId` as the last editor of a section, at the database's clock (UTC). */
async function touchSection(tx: Tx, memberId: string, key: SectionKey, userId: string) {
  await tx.$executeRaw`
    INSERT INTO "SectionState" ("memberId", "sectionKey", "lastEditedById", "lastEditedAt")
    VALUES (${memberId}, ${key}, ${userId}, clock_timestamp() AT TIME ZONE 'UTC')
    ON CONFLICT ("memberId", "sectionKey") DO UPDATE
      SET "lastEditedById" = EXCLUDED."lastEditedById", "lastEditedAt" = EXCLUDED."lastEditedAt"`;
}

/**
 * Called by auditTx for every audited change, inside its transaction: the
 * sections it touches get their last editor, an explicit non-answer is
 * cleared when its field is changed, and the member's verification status
 * follows (an edit reopens a verified section). A correction of a shared
 * course or study touches the section of every participant; so does renaming
 * a course or study of the lists (increment 4e), which renames its sessions.
 */
export async function recordSectionEdit(tx: Tx, actor: Actor, action: string, target: { resource: string; id: string }, meta: Meta) {
  if (target.resource === "member") {
    const keys = sectionsOfChange(action, meta);
    if (!keys.length) return;
    // An approved health proposal (D117) was written by whoever proposed it: they are the editor, and the approver may verify it.
    const editor = action === "member.health.update" && typeof meta.proposedBy === "string" ? meta.proposedBy : actor.userId;
    for (const key of keys) await touchSection(tx, target.id, key, editor);
    if (typeof meta.fields === "string" && !action.startsWith("member.field_response.")) {
      // A custom field's audit names its key; a core change names its columns.
      const fields = meta.fields.split(",").filter(Boolean);
      const responseKeys =
        action === "member.custom_field.update"
          ? fields
          : [...new Set(fields.flatMap((f) => (RESPONSE_KEY_OF_FIELD[f] ? [RESPONSE_KEY_OF_FIELD[f]] : [])))];
      if (responseKeys.length) await tx.memberFieldResponse.deleteMany({ where: { memberId: target.id, fieldKey: { in: responseKeys } } });
    }
    await refreshRecordStatus(tx, actor, target.id);
    return;
  }
  const shared =
    target.resource === "course" && action === "course.update"
      ? { key: "scouting" as const, members: tx.courseParticipation.findMany({ where: { courseId: target.id, removedAt: null }, select: { memberId: true } }) }
      : target.resource === "study" && action === "study.update"
        ? { key: "leadership" as const, members: tx.studyParticipation.findMany({ where: { studyId: target.id, removedAt: null }, select: { memberId: true } }) }
        : target.resource === "course_type" && action === "course_type.update" && renamed(meta)
          ? {
              key: "scouting" as const,
              members: tx.courseParticipation.findMany({ where: { course: { typeId: target.id }, removedAt: null }, select: { memberId: true } }),
            }
          : target.resource === "study_type" && action === "study_type.update" && renamed(meta)
            ? {
                key: "leadership" as const,
                members: tx.studyParticipation.findMany({ where: { study: { typeId: target.id }, removedAt: null }, select: { memberId: true } }),
              }
            : null;
  if (!shared || !meta.fields) return;
  for (const memberId of new Set((await shared.members).map((p) => p.memberId))) {
    await touchSection(tx, memberId, shared.key, actor.userId);
    await refreshRecordStatus(tx, actor, memberId);
  }
}

export type SectionView = {
  status: SectionStatus;
  lastEditedById: string | null;
  lastEditedAt: Date | null;
  latest: { decision: ReviewDecision; note: string; reviewerId: string; reviewedAt: Date } | null;
};

/**
 * The keys of the sections a verification covers in the published
 * configuration, in order: enabled and asking at least one field
 * (reviewedSections, the database's rule for a VERIFIED file).
 */
export async function publishedSectionKeys(db: Tx): Promise<string[]> {
  const rows = await db.sectionVersion.findMany({
    where: {
      isEnabled: true,
      schemaVersion: { status: "PUBLISHED" },
      section: { fields: { some: { versions: { some: { isEnabled: true, schemaVersion: { status: "PUBLISHED" } } } } } },
    },
    select: { order: true, section: { select: { key: true } } },
    orderBy: [{ order: "asc" }],
  });
  return rows.map((r) => r.section.key);
}

/**
 * Each section's state: VERIFIED or CHANGES_REQUESTED while its latest review
 * says so and nothing changed since (the rule the database applies before a
 * file becomes VERIFIED); PENDING otherwise.
 */
export async function loadSectionViews(db: Tx, memberId: string, keys?: readonly string[]): Promise<Record<SectionKey, SectionView>> {
  const [states, reviews, sectionKeys] = await Promise.all([
    db.sectionState.findMany({ where: { memberId } }),
    db.sectionReview.findMany({ where: { memberId }, orderBy: [{ reviewedAt: "desc" }, { id: "desc" }] }),
    keys ? Promise.resolve([...keys]) : publishedSectionKeys(db),
  ]);
  return sectionViewsOf(sectionKeys, states, reviews);
}

type StateRow = { sectionKey: string; lastEditedById: string | null; lastEditedAt: Date };
type ReviewRow = { sectionKey: string; decision: ReviewDecision; note: string; reviewerId: string; reviewedAt: Date };

/**
 * The same rule on rows already read (one member's), so a report computes
 * many files' sections in one query. Reviews newest first.
 */
export function sectionViewsOf(
  sectionKeys: readonly string[],
  states: readonly StateRow[],
  reviews: readonly ReviewRow[],
): Record<SectionKey, SectionView> {
  const out = {} as Record<SectionKey, SectionView>;
  for (const key of sectionKeys) {
    const state = states.find((s) => s.sectionKey === key) ?? null;
    const latest = reviews.find((r) => r.sectionKey === key) ?? null;
    const standing = latest && (!state || state.lastEditedAt.getTime() < latest.reviewedAt.getTime());
    out[key] = {
      status: standing ? latest.decision : "PENDING",
      lastEditedById: state?.lastEditedById ?? null,
      lastEditedAt: state?.lastEditedAt ?? null,
      latest: latest && { decision: latest.decision, note: latest.note, reviewerId: latest.reviewerId, reviewedAt: latest.reviewedAt },
    };
  }
  return out;
}

/** The file's status from its sections, once it was sent for review (a draft stays a draft). */
export function recordStatusOf(current: RegistryStatus, sections: Record<SectionKey, SectionView>): RegistryStatus {
  if (current === "DRAFT" || current === "ARCHIVED") return current;
  const statuses = Object.values(sections).map((v) => v.status);
  if (statuses.includes("CHANGES_REQUESTED")) return "CHANGES_REQUESTED";
  return statuses.every((s) => s === "VERIFIED") ? "VERIFIED" : "PENDING_REVIEW";
}

/** Brings Member.registryStatus in line with its sections, and audits a change. */
export async function refreshRecordStatus(tx: Tx, actor: Actor, memberId: string) {
  const member = await tx.member.findUnique({ where: { id: memberId }, select: { registryStatus: true } });
  if (!member) return;
  const next = recordStatusOf(member.registryStatus, await loadSectionViews(tx, memberId));
  if (next === member.registryStatus) return;
  await tx.member.update({ where: { id: memberId }, data: { registryStatus: next } });
  // Written directly: this entry is not itself a change of a section.
  await tx.auditLog.create({
    data: {
      action: "member.verification.status",
      adminId: actor.userId,
      resource: "member",
      targetId: memberId,
      meta: JSON.stringify({ from: member.registryStatus, to: next }),
    },
  });
}
