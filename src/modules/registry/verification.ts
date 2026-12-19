import { z } from "zod";
import { evaluate, resolveTarget, type Grants, type Permission } from "@/modules/access";
import { actorGrants, allowed, authorize, type Actor } from "./access";
import { loadCompletion, responsesOf, type CompletionItem } from "./completion";
import { auditTx, idSchema, inTransaction, parseInput, read, textSchema, type Tx } from "./common";
import { askedFields, fieldByKey, liveFields, reviewedSections, type ProfileConfig } from "./config";
import { CLASS_READ, CLASS_WRITE, fieldAccess, loadAnswers } from "./custom-fields";
import { fail } from "./errors";
import { shownFields } from "./field-values";
import { currentFieldDocuments, fieldStateOf, sectionDocumentsState } from "./file-fields";
import { loadMemberConfig } from "./member-config";
import { loadMember, memberTarget } from "./placement";
import { currentRecordDocuments, loadMemberRecords, sectionRecordPending } from "./record-documents";
import { isSectionKey, loadSectionViews, refreshRecordStatus, type SectionKey } from "./sections";

/**
 * Completion and verification (02 §9, question 14). A member's file is sent
 * for review (members.write), then each section is verified or sent back with
 * a note by someone holding members.verify and the read permissions of every
 * class in the section, who is not the section's last editor (also a
 * database rule). The file is VERIFIED when every section is (also a database
 * rule); an edit reopens its section. Explicit "unknown / not applicable"
 * answers to required fields need the field's write permission.
 * Increment 5b: a section is verified only once its documents are reviewed
 * (none of its file fields' current documents pending, every required file
 * field with a verified one; also a database rule), so a verified file has
 * its required documents verified (02 §9).
 * Increment 5c: nor while a current document of one of its records (not
 * removed) awaits review (D89; also a database rule).
 */

/** What reading (and so verifying) each official section requires, beyond members.read. */
const SECTION_READ: Record<string, Permission[]> = {
  personal: ["members.personal.read", "members.restricted.read"],
  education: ["members.personal.read"],
  residence: ["members.personal.read"],
  employment: ["members.personal.read"],
  health: ["members.health.read"],
  emergency: ["members.personal.read"],
  scouting: [],
  leadership: [],
  general: [],
};

type Abilities = { G: boolean; P: boolean; R: boolean; H: boolean; verify: boolean; write: boolean; writeP: boolean; writeR: boolean };

async function abilities(db: Tx, grants: Grants, memberId: string): Promise<Abilities> {
  const target = memberTarget(memberId);
  const may = (p: Permission) => allowed(db, grants, p, target);
  const [G, P, R, H, verify, write, writeP, writeR] = await Promise.all([
    may("members.read"),
    may("members.personal.read"),
    may("members.restricted.read"),
    may("members.health.read"),
    may("members.verify"),
    may("members.write"),
    may("members.personal.write"),
    may("members.restricted.write"),
  ]);
  return { G, P, R, H, verify, write, writeP, writeR };
}

/**
 * What reading a section requires: the official sections as above; a section
 * the troop added, the read permission of every class its fields use.
 */
function sectionRead(config: ProfileConfig, key: SectionKey): Permission[] {
  if (SECTION_READ[key]) return SECTION_READ[key];
  const classes = new Set(liveFields(config).filter((f) => f.sectionKey === key).map((f) => f.sensitivity));
  return [
    ...(classes.has("PERSONAL") ? (["members.personal.read"] as const) : []),
    ...(classes.has("RESTRICTED") ? (["members.restricted.read"] as const) : []),
    ...(classes.has("HEALTH") ? (["members.health.read"] as const) : []),
  ];
}
const readsSection = (a: Abilities, config: ProfileConfig, key: SectionKey) =>
  a.G && sectionRead(config, key).every((p) => (p === "members.personal.read" ? a.P : p === "members.restricted.read" ? a.R : a.H));
/**
 * The member's file-field documents and the fields shown by their conditions,
 * and the current documents of their records (with the records not removed),
 * for the documents rule of each section.
 */
async function documentsContext(db: Tx, memberId: string, config: ProfileConfig) {
  const [documents, { answers }, recordDocuments, records] = await Promise.all([
    currentFieldDocuments(db, memberId),
    loadAnswers(db, memberId, config),
    currentRecordDocuments(db, memberId),
    loadMemberRecords(db, memberId),
  ]);
  const openRecords = new Set(records.filter((r) => !r.removed).map((r) => r.ref));
  return { documents, shown: shownFields(askedFields(config), answers), recordDocuments, openRecords };
}

/**
 * A section is shown when its main class is readable (the personal section's
 * restricted part only with R). The reports list sections by the same rule.
 */
export const sectionShown = (key: SectionKey, a: Pick<Abilities, "G" | "P" | "H">) =>
  key === "health" ? a.H : (SECTION_READ[key] ?? []).includes("members.personal.read") ? a.P : a.G;


// =================================================================== submit

const memberInput = z.object({ memberId: idSchema });

/** Sends a draft file for review. Completeness is not required: reviewers see what is missing. */
export async function submitForReview(actor: Actor, input: z.input<typeof memberInput>) {
  const { memberId } = parseInput(memberInput, input);
  return inTransaction(async (tx) => {
    const member = await loadMember(tx, memberId);
    await authorize(tx, actor, "members.write", memberTarget(memberId));
    if (member.registryStatus !== "DRAFT") fail("ALREADY_SUBMITTED");
    await tx.member.update({ where: { id: memberId }, data: { registryStatus: "PENDING_REVIEW", updatedById: actor.userId } });
    await auditTx(tx, actor, "member.verification.submit", { resource: "member", id: memberId });
    // Nothing is verified yet, so the file stays PENDING_REVIEW; this keeps the rule in one place.
    await refreshRecordStatus(tx, actor, memberId);
  });
}

// =================================================================== review

const reviewInput = z
  .object({
    memberId: idSchema,
    sectionKey: z.string().trim().refine(isSectionKey),
    decision: z.enum(["VERIFIED", "CHANGES_REQUESTED"]),
    note: textSchema(1000).default(""),
    /** The section's last edit as the reviewer saw it (null: never edited); a later change refuses the review. */
    seenEditAt: z.union([z.date(), z.iso.datetime().transform((s) => new Date(s))]).nullable(),
  })
  .refine((r) => r.decision === "VERIFIED" || r.note.trim() !== "", { path: ["note"], message: "note required" });

/**
 * Verifies a section, or sends it back with what to correct. Needs
 * members.verify and the read permissions of every class in the section (the
 * health section: members.health.read). The reviewer can't be the section's
 * last editor, and a section with missing required fields can't be verified.
 */
export async function reviewSection(actor: Actor, input: z.input<typeof reviewInput>) {
  const raw = reviewInput.safeParse(input);
  if (!raw.success && raw.error.issues.some((i) => i.path[0] === "note")) fail("NOTE_REQUIRED", { fields: ["note"] });
  const data = parseInput(reviewInput, input);
  return inTransaction(async (tx) => {
    const member = await loadMember(tx, data.memberId);
    const grants = await authorize(tx, actor, "members.verify", memberTarget(data.memberId));
    const a = await abilities(tx, grants, data.memberId);
    // The sections asked of this member (13c): one outside their categories has nothing to review.
    const config = await loadMemberConfig(tx, data.memberId);
    if (!reviewedSections(config).some((s) => s.key === data.sectionKey)) fail("INVALID_INPUT", { fields: ["sectionKey"] });
    if (!readsSection(a, config, data.sectionKey)) fail("FORBIDDEN");
    if (member.registryStatus === "DRAFT" || member.registryStatus === "ARCHIVED") fail("NOT_SUBMITTED");
    const view = (await loadSectionViews(tx, data.memberId, [data.sectionKey]))[data.sectionKey];
    if (view.lastEditedById === actor.userId) fail("FOUR_EYES");
    if (data.decision === "VERIFIED") {
      const target = await resolveTarget(tx, memberTarget(data.memberId));
      const items = await loadCompletion(tx, data.memberId, { P: a.P, R: a.R, H: a.H, canView: (f) => !!target && fieldAccess(grants, target, f, "VIEW") }, config);
      if (items.some((i) => i.section === data.sectionKey && i.state === "missing")) fail("SECTION_INCOMPLETE");
      // Whatever the reviewer may see of them: the database refuses it too.
      const { documents, shown, recordDocuments, openRecords } = await documentsContext(tx, data.memberId, config);
      if (!sectionDocumentsState(config, data.sectionKey, documents, shown).ready) fail("SECTION_DOCUMENTS_PENDING");
      if (sectionRecordPending(recordDocuments, openRecords, data.sectionKey).length) fail("SECTION_DOCUMENTS_PENDING");
    }
    await tx.sectionReview.create({
      data: {
        memberId: data.memberId,
        sectionKey: data.sectionKey,
        decision: data.decision,
        note: data.note,
        reviewerId: actor.userId,
        seenEditAt: data.seenEditAt,
        schemaVersionId: config.versionId,
      },
    });
    await auditTx(tx, actor, "member.section.review", { resource: "member", id: data.memberId }, { section: data.sectionKey, decision: data.decision });
    await refreshRecordStatus(tx, actor, data.memberId);
  });
}

// ========================================================== explicit answers

const responseInput = z.object({
  memberId: idSchema,
  fieldKey: z.string().trim().min(1).max(60),
  state: z.enum(["UNKNOWN", "NOT_APPLICABLE"]),
  /** The original text (e.g. "N.A." in an imported sheet). */
  originalValue: textSchema(100).nullable().optional(),
});
const clearInput = z.object({ memberId: idSchema, fieldKey: z.string().trim().min(1).max(60) });

/**
 * Records that a required field is unknown or doesn't apply, instead of a
 * value ("N.A." is never stored as a value). Needs the field's write
 * permission; refused when the field has a value or doesn't accept that
 * answer. Entering a value later clears it. Changing it is an edit of the
 * section (it reopens a verified section).
 */
/** The field (of the published configuration) and the reader's right to change it. */
async function responseField(tx: Tx, actor: Actor, memberId: string, key: string) {
  await loadMember(tx, memberId);
  const config = await loadMemberConfig(tx, memberId);
  const field = fieldByKey(config, key);
  if (!field || !liveFields(config).some((f) => f.key === key)) fail("RESPONSE_NOT_ALLOWED");
  const grants = await actorGrants(tx, actor);
  await authorize(tx, actor, CLASS_WRITE[field.sensitivity], memberTarget(memberId));
  const target = await resolveTarget(tx, memberTarget(memberId));
  if (!target || !fieldAccess(grants, target, field, "EDIT")) fail("FORBIDDEN");
  return { config, field };
}

export async function setFieldResponse(actor: Actor, input: z.input<typeof responseInput>) {
  const data = parseInput(responseInput, input);
  return inTransaction(async (tx) => {
    const { config, field } = await responseField(tx, actor, data.memberId, data.fieldKey);
    if (!responsesOf(field).includes(data.state)) fail("RESPONSE_NOT_ALLOWED");
    // The field's state as if it were required: a value, or hidden by its conditions, refuses an explicit answer.
    const asRequired = { ...config, fields: config.fields.map((f) => (f.key === field.key ? { ...f, isRequired: true } : f)) };
    const [item] = (await loadCompletion(tx, data.memberId, { P: true, R: true, H: true }, asRequired)).filter((i) => i.key === field.key);
    if (!item) fail("RESPONSE_NOT_ALLOWED");
    if (item.state === "value") fail("FIELD_HAS_VALUE");
    const originalValue = data.originalValue?.trim() || null;
    await tx.memberFieldResponse.upsert({
      where: { memberId_fieldKey: { memberId: data.memberId, fieldKey: field.key } },
      create: { memberId: data.memberId, fieldKey: field.key, state: data.state, originalValue, recordedById: actor.userId },
      update: { state: data.state, originalValue, recordedById: actor.userId, recordedAt: new Date() },
    });
    await auditTx(tx, actor, "member.field_response.set", { resource: "member", id: data.memberId }, { field: field.key, state: data.state, section: field.sectionKey });
  });
}

export async function clearFieldResponse(actor: Actor, input: z.input<typeof clearInput>) {
  const data = parseInput(clearInput, input);
  return inTransaction(async (tx) => {
    const { field } = await responseField(tx, actor, data.memberId, data.fieldKey);
    const removed = await tx.memberFieldResponse.deleteMany({ where: { memberId: data.memberId, fieldKey: field.key } });
    if (removed.count) {
      await auditTx(tx, actor, "member.field_response.clear", { resource: "member", id: data.memberId }, { field: field.key, section: field.sectionKey });
    }
  });
}

// =================================================================== screen

/**
 * The verification page of a member: the file's status, and per section the
 * reader may see: its state, the missing required fields of the classes the
 * reader may read, the last edit (who, when), the review history, and what
 * the reader may do. Health appears only to health readers.
 */
export async function getMemberVerificationScreen(actor: Actor, memberId: string) {
  const id = parseInput(idSchema, memberId);
  return read(async (db) => {
    const head = await db.member.findUnique({ where: { id }, select: { id: true, memberCode: true, fullName: true, registryStatus: true } });
    if (!head) fail("MEMBER_NOT_FOUND");
    const grants = await authorize(db, actor, "members.read", memberTarget(id));
    const a = await abilities(db, grants, id);
    const config = await loadMemberConfig(db, id);
    const target = await resolveTarget(db, memberTarget(id));
    const visible = reviewedSections(config).filter((s) => sectionShown(s.key, a));
    const [views, completion, reviews, docs] = await Promise.all([
      loadSectionViews(db, id, visible.map((s) => s.key)),
      loadCompletion(db, id, { P: a.P, R: a.R, H: a.H, canView: (f) => !!target && fieldAccess(grants, target, f, "VIEW") }, config),
      db.sectionReview.findMany({
        where: { memberId: id, sectionKey: { in: visible.map((s) => s.key) } },
        orderBy: [{ reviewedAt: "desc" }, { id: "desc" }],
        take: 200,
      }),
      documentsContext(db, id, config),
    ]);
    const userIds = [
      ...new Set([...Object.values(views).flatMap((v) => (v.lastEditedById ? [v.lastEditedById] : [])), ...reviews.map((r) => r.reviewerId)]),
    ];
    const names = new Map(
      (await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, displayName: true } })).map((u) => [u.id, u.displayName]),
    );
    const submitted = head.registryStatus !== "DRAFT" && head.registryStatus !== "ARCHIVED";
    const canRespond = (item: CompletionItem) => {
      const field = fieldByKey(config, item.key);
      return item.responses.length > 0 && !!field && !!target && fieldAccess(grants, target, field, "EDIT");
    };

    const sections = visible.map(({ key, labelAr }) => {
      const view = views[key];
      const items = completion.filter((i) => i.section === key);
      const missing = items.filter((i) => i.state === "missing");
      const docState = sectionDocumentsState(config, key, docs.documents, docs.shown);
      // The documents of the section's records still awaiting review; the reader is told how many of those they may see.
      const recordPending = sectionRecordPending(docs.recordDocuments, docs.openRecords, key);
      const documentsReady = docState.ready && recordPending.length === 0;
      // The file fields the reader may see: their documents' state (the documents themselves are on the documents page).
      const files = docState.fields
        .filter((f) => !!target && fieldAccess(grants, target, f, "VIEW") && evaluate(grants, CLASS_READ[f.sensitivity], target))
        .map((f) => ({ key: f.key, label: f.labelAr, required: f.isRequired, state: fieldStateOf(docs.documents, f).state }));
      const mayReview = a.verify && readsSection(a, config, key);
      const blocked = !mayReview
        ? null
        : !submitted
          ? ("NOT_SUBMITTED" as const)
          : view.lastEditedById === actor.userId
            ? ("FOUR_EYES" as const)
            : null;
      return {
        key,
        label: labelAr,
        status: view.status,
        lastEdit: view.lastEditedAt ? { at: view.lastEditedAt, by: (view.lastEditedById && names.get(view.lastEditedById)) ?? null } : null,
        /** Sent back with the review, so a change made meanwhile refuses it. */
        seenEditAt: view.lastEditedAt,
        required: items.map((i) => ({ key: i.key, label: i.label, state: i.state, originalValue: i.originalValue, responses: i.responses, canRespond: canRespond(i) })),
        missingCount: missing.length,
        files,
        /** Documents of the section's records awaiting review, among those the reader may see. */
        recordDocumentsPending: recordPending.filter((d) => !!target && evaluate(grants, CLASS_READ[d.sensitivity], target)).length,
        /** Only the restricted part of the personal section is hidden from readers without members.restricted.read. */
        partial: key === "personal" && !a.R,
        history: reviews
          .filter((r) => r.sectionKey === key)
          .slice(0, 10)
          .map((r) => ({ id: r.id, decision: r.decision, note: r.note, at: r.reviewedAt, by: names.get(r.reviewerId) ?? null })),
        can: {
          review: mayReview && blocked === null,
          verify: mayReview && blocked === null && missing.length === 0 && documentsReady,
          /** Why "verified" isn't offered to a reviewer who may review: missing fields, or documents not yet reviewed. */
          verifyBlocked: !mayReview || blocked !== null ? null : missing.length ? ("MISSING" as const) : !documentsReady ? ("DOCUMENTS" as const) : null,
          blocked,
        },
      };
    });

    return {
      member: head,
      sections,
      can: {
        submit: a.write && head.registryStatus === "DRAFT",
        viewProfile: a.P || a.R,
        viewHealth: a.H,
      },
    };
  });
}
