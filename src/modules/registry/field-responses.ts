import { z } from "zod";
import { resolveTarget } from "@/modules/access";
import { actorGrants, allowed, authorize, type Actor } from "./access";
import { loadCompletion, responsesOf } from "./completion";
import { auditTx, idSchema, inTransaction, parseInput, read, textSchema, type Tx } from "./common";
import { fieldByKey, liveFields } from "./config";
import { CLASS_WRITE, fieldAccess } from "./custom-fields";
import { fail } from "./errors";
import { loadMemberConfig } from "./member-config";
import { loadMember, memberTarget } from "./placement";

/**
 * Explicit answers (02 §9, D56): a required field recorded as unknown or not
 * applicable, instead of a value ("N.A." is never stored as a value). Needs
 * the field's write permission; refused when the field has a value or
 * doesn't accept that answer. Entering a value later clears it. Since 14b
 * they are given on the member's edit page (06 D134), the verification page
 * being gone.
 */

const responseInput = z.object({
  memberId: idSchema,
  fieldKey: z.string().trim().min(1).max(60),
  state: z.enum(["UNKNOWN", "NOT_APPLICABLE"]),
  /** The original text (e.g. "N.A." in an imported sheet). */
  originalValue: textSchema(100).nullable().optional(),
});
const clearInput = z.object({ memberId: idSchema, fieldKey: z.string().trim().min(1).max(60) });

/** The field (of the form the member is asked) and the reader's right to change it. */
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

/**
 * The required fields of a member the reader may change and that accept an
 * explicit answer, with no value yet: missing, or answered unknown or not
 * applicable. In the form's order, with their section's name.
 */
export async function getFieldResponses(actor: Actor, memberId: string) {
  const id = parseInput(idSchema, memberId);
  return read(async (db) => {
    await loadMember(db, id);
    const grants = await authorize(db, actor, "members.read", memberTarget(id));
    const may = (p: "members.personal.read" | "members.restricted.read" | "members.health.read") => allowed(db, grants, p, memberTarget(id));
    const [P, R, H] = await Promise.all([may("members.personal.read"), may("members.restricted.read"), may("members.health.read")]);
    const config = await loadMemberConfig(db, id);
    const target = await resolveTarget(db, memberTarget(id));
    if (!target) fail("MEMBER_NOT_FOUND");
    const completion = await loadCompletion(db, id, { P, R, H, canView: (f) => fieldAccess(grants, target, f, "VIEW") }, config);
    const sections = new Map(config.sections.map((s) => [s.key, s.labelAr]));
    return completion
      .filter((i) => i.state !== "value" && i.responses.length > 0)
      .filter((i) => {
        const field = fieldByKey(config, i.key);
        return !!field && fieldAccess(grants, target, field, "EDIT");
      })
      .map((i) => ({
        key: i.key,
        label: i.label,
        section: sections.get(i.section) ?? "",
        state: i.state as Exclude<typeof i.state, "value">,
        originalValue: i.originalValue,
        responses: i.responses,
      }));
  });
}
