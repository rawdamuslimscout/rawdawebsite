import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { holdsAt, ORGANIZATION } from "@/modules/access";
import { authorize, type Actor } from "./access";
import { auditTx, dateSchema, idSchema, inTransaction, parseInput, requiredTextSchema, textSchema, type Tx } from "./common";
import { fail } from "./errors";
import { PHONE_TYPED, toE164 } from "./phone";
import { loadMember, memberTarget } from "./placement";

/**
 * Profile sections 1–5 (02-member-registry.md §4). Each field belongs to a
 * sensitivity class and needs that class's permission on the member, checked
 * here against stored data:
 *   P personal: place of birth, marital status, phones, email, family,
 *     addresses, education, employment, emergency contacts (question 11);
 *   R restricted: nationality, civil registry number and place;
 *   H health: the health profile (reads are audited, see profile-screens.ts).
 * The member of a row is always read from the row itself, never from the form.
 * Audit entries name the fields that changed, never their values.
 */

const answerSchema = z.enum(["YES", "NO", "UNKNOWN", "NOT_PROVIDED"]);
const phoneSchema = z.string().trim().max(30).regex(PHONE_TYPED);
const nullableText = (max: number) => textSchema(max).nullable().optional();
const nullableId = idSchema.nullable().optional();
const nullableDate = z.union([z.literal(""), dateSchema]).nullable().optional();
const timeSchema = z.union([z.literal(""), z.string().trim().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/)]).nullable().optional();

/** "" and whitespace become NULL; undefined stays undefined ("not changed"). */
function blank<T>(value: T | "" | null | undefined): T | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  return typeof value === "string" && value.trim() === "" ? null : value;
}

function phonePair(value: string | null | undefined) {
  const typed = blank(value);
  if (typed === undefined) return {};
  return { typed, e164: typed ? toE164(typed) : null };
}

/** Field names whose value differs between two snapshots. */
function changedFields(before: Record<string, unknown> | null, after: Record<string, unknown>, keys: string[]) {
  return keys.filter((k) => JSON.stringify(before?.[k] ?? null) !== JSON.stringify(after[k] ?? null));
}

type ListModel = "nationality" | "governorate" | "institutionType" | "qualificationType" | "jobTitle";

/**
 * An option of a reference list: it must exist, and be active unless it is
 * the value already stored (an old answer stays valid). Returns its isOther flag.
 */
async function checkOption(tx: Tx, list: ListModel, id: string, current: string | null | undefined) {
  const where = { where: { id }, select: { isActive: true, isOther: true } } as const;
  const row =
    list === "nationality"
      ? await tx.nationality.findUnique(where)
      : list === "governorate"
        ? await tx.governorate.findUnique({ where: { id }, select: { isActive: true } }).then((r) => r && { ...r, isOther: false })
        : list === "institutionType"
          ? await tx.institutionType.findUnique(where)
          : list === "qualificationType"
            ? await tx.qualificationType.findUnique(where)
            : await tx.jobTitle.findUnique(where);
  if (!row) fail("INVALID_INPUT", { fields: [`${list}Id`] });
  if (!row.isActive && id !== current) fail("OPTION_INACTIVE");
  return row.isOther;
}

async function canWritePersonal(tx: Tx, actor: Actor, memberId: string) {
  await loadMember(tx, memberId);
  return authorize(tx, actor, "members.personal.write", memberTarget(memberId));
}

// =========================================================== section 1 (P)

const personalInput = z.object({
  memberId: idSchema,
  placeOfBirth: nullableText(100),
  maritalStatus: z.enum(["SINGLE", "MARRIED", "DIVORCED", "WIDOWED"]).nullable().optional(),
  personalPhone: phoneSchema.nullable().optional(),
  personalPhoneSource: z.enum(["OWN", "FATHER", "MOTHER", "NONE"]).nullable().optional(),
  email: z.union([z.literal(""), z.email().max(254)]).nullable().optional(),
  isEmployed: answerSchema.optional(),
  motherMaidenName: nullableText(150),
  fatherPhone: phoneSchema.nullable().optional(),
  motherPhone: phoneSchema.nullable().optional(),
});

const PERSONAL_KEYS = ["placeOfBirth", "maritalStatus", "personalPhone", "personalPhoneSource", "email", "isEmployed"] as const;
const FAMILY_KEYS = ["motherMaidenName", "fatherPhone", "motherPhone"] as const;

/** Section 1 personal data, the family details and «هل تعمل حاليًا؟» (all class P). */
export async function updatePersonalDetails(actor: Actor, input: z.input<typeof personalInput>) {
  const data = parseInput(personalInput, input);
  return inTransaction(async (tx) => {
    await canWritePersonal(tx, actor, data.memberId);
    const before = await tx.member.findUniqueOrThrow({
      where: { id: data.memberId },
      select: { placeOfBirth: true, maritalStatus: true, personalPhone: true, personalPhoneSource: true, email: true, isEmployed: true },
    });
    const own: Prisma.MemberUpdateInput = {};
    if (data.placeOfBirth !== undefined) own.placeOfBirth = blank(data.placeOfBirth);
    if (data.maritalStatus !== undefined) own.maritalStatus = data.maritalStatus;
    if (data.personalPhoneSource !== undefined) own.personalPhoneSource = data.personalPhoneSource;
    if (data.isEmployed !== undefined) own.isEmployed = data.isEmployed;
    if (data.email !== undefined) own.email = blank(data.email)?.toLowerCase() ?? null;
    const phone = phonePair(data.personalPhone);
    if ("typed" in phone) Object.assign(own, { personalPhone: phone.typed, personalPhoneE164: phone.e164 });
    const after = Object.keys(own).length
      ? await tx.member.update({ where: { id: data.memberId }, data: { ...own, updatedById: actor.userId }, select: { placeOfBirth: true, maritalStatus: true, personalPhone: true, personalPhoneSource: true, email: true, isEmployed: true } })
      : before;
    const fields = changedFields(before, after, [...PERSONAL_KEYS]);

    const touchesFamily = FAMILY_KEYS.some((k) => data[k] !== undefined);
    if (touchesFamily) {
      const familyBefore = await tx.memberFamily.findUnique({ where: { memberId: data.memberId } });
      const family: Prisma.MemberFamilyUncheckedUpdateInput = { updatedById: actor.userId };
      if (data.motherMaidenName !== undefined) family.motherMaidenName = blank(data.motherMaidenName);
      const father = phonePair(data.fatherPhone);
      if ("typed" in father) Object.assign(family, { fatherPhone: father.typed, fatherPhoneE164: father.e164 });
      const mother = phonePair(data.motherPhone);
      if ("typed" in mother) Object.assign(family, { motherPhone: mother.typed, motherPhoneE164: mother.e164 });
      const familyAfter = await tx.memberFamily.upsert({
        where: { memberId: data.memberId },
        create: { ...(family as Prisma.MemberFamilyUncheckedCreateInput), memberId: data.memberId },
        update: family,
      });
      fields.push(...changedFields(familyBefore, familyAfter, [...FAMILY_KEYS]));
    }
    if (fields.length) {
      await auditTx(tx, actor, "member.personal.update", { resource: "member", id: data.memberId }, { fields: fields.join(",") });
    }
    return { changed: fields };
  });
}

// =========================================================== section 1 (R)

const restrictedInput = z.object({
  memberId: idSchema,
  nationalityId: nullableId,
  nationalityOther: nullableText(100),
  civilRegistryNumber: nullableText(50),
  civilRegistryPlace: nullableText(100),
});

const RESTRICTED_KEYS = ["nationalityId", "nationalityOther", "civilRegistryNumber", "civilRegistryPlace"] as const;

/**
 * Nationality and civil registry (class R). The civil registry number is not
 * unique and is never treated as such. Choosing "other" needs the name of the
 * nationality, which is kept only while "other" is chosen.
 */
export async function updateRestrictedDetails(actor: Actor, input: z.input<typeof restrictedInput>) {
  const data = parseInput(restrictedInput, input);
  return inTransaction(async (tx) => {
    await loadMember(tx, data.memberId);
    await authorize(tx, actor, "members.restricted.write", memberTarget(data.memberId));
    const before = await tx.member.findUniqueOrThrow({
      where: { id: data.memberId },
      select: { nationalityId: true, nationalityOther: true, civilRegistryNumber: true, civilRegistryPlace: true },
    });
    const next = {
      nationalityId: data.nationalityId === undefined ? before.nationalityId : blank(data.nationalityId),
      nationalityOther: data.nationalityOther === undefined ? before.nationalityOther : blank(data.nationalityOther),
      civilRegistryNumber: data.civilRegistryNumber === undefined ? before.civilRegistryNumber : blank(data.civilRegistryNumber),
      civilRegistryPlace: data.civilRegistryPlace === undefined ? before.civilRegistryPlace : blank(data.civilRegistryPlace),
    };
    const isOther = next.nationalityId ? await checkOption(tx, "nationality", next.nationalityId, before.nationalityId) : false;
    if (!isOther) next.nationalityOther = null;
    else if (!next.nationalityOther) fail("NATIONALITY_OTHER_REQUIRED", { fields: ["nationalityOther"] });
    const fields = changedFields(before, next, [...RESTRICTED_KEYS]);
    if (fields.length) {
      await tx.member.update({ where: { id: data.memberId }, data: { ...next, updatedById: actor.userId } });
      await auditTx(tx, actor, "member.restricted.update", { resource: "member", id: data.memberId }, { fields: fields.join(",") });
    }
    return { changed: fields };
  });
}

// ============================================== rows of multi-row sections

export type ProfileRowKind = "address" | "education" | "employment" | "emergencyContact";

type RowHead = { id: string; memberId: string; removedAt: Date | null };

async function loadRow(tx: Tx, kind: ProfileRowKind, id: string): Promise<RowHead> {
  const args = { where: { id }, select: { id: true, memberId: true, removedAt: true } } as const;
  const row =
    kind === "address"
      ? await tx.memberAddress.findUnique(args)
      : kind === "education"
        ? await tx.memberEducation.findUnique(args)
        : kind === "employment"
          ? await tx.memberEmployment.findUnique(args)
          : await tx.emergencyContact.findUnique(args);
  if (!row) fail("ENTRY_NOT_FOUND");
  return row;
}

/** Loads a row for a change: it must exist and not be removed; the member comes from the row. */
async function rowForChange(tx: Tx, actor: Actor, kind: ProfileRowKind, id: string) {
  const row = await loadRow(tx, kind, id);
  const grants = await canWritePersonal(tx, actor, row.memberId);
  if (row.removedAt) fail("ENTRY_REMOVED");
  return { row, grants };
}

const AUDIT_NAME: Record<ProfileRowKind, string> = {
  address: "member.address",
  education: "member.education",
  employment: "member.employment",
  emergencyContact: "member.emergency_contact",
};

const auditRow = (tx: Tx, actor: Actor, kind: ProfileRowKind, verb: string, row: RowHead, fields: string[] = []) =>
  auditTx(tx, actor, `${AUDIT_NAME[kind]}.${verb}`, { resource: "member", id: row.memberId }, {
    entry: row.id,
    ...(fields.length ? { fields: fields.join(",") } : {}),
  });

const removeInput = z.object({ kind: z.enum(["address", "education", "employment", "emergencyContact"]), id: idSchema, reason: requiredTextSchema(300) });

/**
 * Removes a wrong entry from a member's profile. The row is kept, marked
 * removed with who and why, and can't change afterwards. Only troop-level
 * registry staff remove entries (02 §8: "removal only by the registry officer,
 * with a mandatory reason").
 */
export async function removeProfileEntry(actor: Actor, input: z.input<typeof removeInput>) {
  const { kind, id, reason } = parseInput(removeInput, input);
  return inTransaction(async (tx) => {
    const { row, grants } = await rowForChange(tx, actor, kind, id);
    if (!holdsAt(grants, "members.personal.write", ORGANIZATION)) fail("REMOVAL_NEEDS_TROOP_LEVEL");
    const data = { removedAt: new Date(), removedById: actor.userId, removeReason: reason, ...(kind === "address" ? { isCurrent: false } : {}) };
    if (kind === "address") await tx.memberAddress.update({ where: { id }, data });
    else if (kind === "education") await tx.memberEducation.update({ where: { id }, data });
    else if (kind === "employment") await tx.memberEmployment.update({ where: { id }, data });
    else await tx.emergencyContact.update({ where: { id }, data });
    await auditRow(tx, actor, kind, "remove", row);
  });
}

// ============================================================ section 3 (P)

const addressFields = {
  addressType: nullableText(60),
  governorateId: nullableId,
  district: nullableText(100),
  neighborhood: nullableText(100),
  street: nullableText(150),
  building: nullableText(100),
  floor: nullableText(30),
  landline: phoneSchema.nullable().optional(),
  startDate: nullableDate,
  notes: textSchema(500).optional(),
};
const addAddressInput = z.object({ memberId: idSchema, ...addressFields });
const updateAddressInput = z.object({
  addressId: idSchema,
  ...addressFields,
  /** Marks the address as no longer current (moving house without a new address yet). */
  ended: z.boolean().optional(),
  endDate: nullableDate,
});
const ADDRESS_KEYS = ["addressType", "governorateId", "district", "neighborhood", "street", "building", "floor", "landline", "startDate", "endDate", "isCurrent", "notes"];

function addressData(data: Partial<z.output<typeof addAddressInput>>) {
  const out: Prisma.MemberAddressUncheckedUpdateInput = {};
  for (const k of ["addressType", "governorateId", "district", "neighborhood", "street", "building", "floor"] as const) {
    if (data[k] !== undefined) out[k] = blank(data[k]);
  }
  if (data.startDate !== undefined) out.startDate = blank(data.startDate);
  if (data.notes !== undefined) out.notes = data.notes;
  const landline = phonePair(data.landline);
  if ("typed" in landline) Object.assign(out, { landline: landline.typed, landlineE164: landline.e164 });
  return out;
}

/** A new current address; the previous current one is closed (on the new one's start date, when given). */
export async function addAddress(actor: Actor, input: z.input<typeof addAddressInput>) {
  const data = parseInput(addAddressInput, input);
  return inTransaction(async (tx) => {
    await canWritePersonal(tx, actor, data.memberId);
    if (data.governorateId) await checkOption(tx, "governorate", data.governorateId, null);
    const startDate = blank(data.startDate) ?? null;
    const current = await tx.memberAddress.findFirst({ where: { memberId: data.memberId, isCurrent: true, removedAt: null } });
    if (current) {
      if (startDate && current.startDate && startDate < current.startDate) fail("NEW_ADDRESS_BEFORE_CURRENT");
      await tx.memberAddress.update({ where: { id: current.id }, data: { isCurrent: false, endDate: startDate, updatedById: actor.userId } });
      await auditRow(tx, actor, "address", "close", current);
    }
    const row = await tx.memberAddress.create({
      data: { ...(addressData(data) as Prisma.MemberAddressUncheckedCreateInput), memberId: data.memberId, isCurrent: true, createdById: actor.userId, updatedById: actor.userId },
    });
    await auditRow(tx, actor, "address", "add", row);
    return { id: row.id };
  });
}

/** Corrects an address, or marks it as no longer current. */
export async function updateAddress(actor: Actor, input: z.input<typeof updateAddressInput>) {
  const { addressId, ended, endDate, ...fields } = parseInput(updateAddressInput, input);
  return inTransaction(async (tx) => {
    const { row: head } = await rowForChange(tx, actor, "address", addressId);
    const before = await tx.memberAddress.findUniqueOrThrow({ where: { id: head.id } });
    if (fields.governorateId) await checkOption(tx, "governorate", fields.governorateId, before.governorateId);
    const data = addressData(fields);
    if (ended) {
      data.isCurrent = false;
      if (endDate !== undefined) data.endDate = blank(endDate);
    } else if (endDate !== undefined && !before.isCurrent) {
      data.endDate = blank(endDate);
    }
    const after = await tx.memberAddress.update({ where: { id: head.id }, data: { ...data, updatedById: actor.userId } });
    const changed = changedFields(before, after, ADDRESS_KEYS);
    if (changed.length) await auditRow(tx, actor, "address", "update", head, changed);
    return { changed };
  });
}

// ============================================================ section 2 (P)

const educationFields = {
  institutionTypeId: nullableId,
  currentLevel: nullableText(100),
  specialization: nullableText(150),
  qualificationTypeId: nullableId,
  graduationStatus: z.union([z.literal(""), z.enum(["STUDYING", "GRADUATED", "DISCONTINUED"])]).nullable().optional(),
  startDate: nullableDate,
  graduationDate: nullableDate,
  isCurrent: z.boolean().optional(),
  notes: textSchema(500).optional(),
};
const addEducationInput = z.object({ memberId: idSchema, institutionName: requiredTextSchema(150), ...educationFields });
const updateEducationInput = z.object({ educationId: idSchema, institutionName: requiredTextSchema(150).optional(), ...educationFields });
const EDUCATION_KEYS = ["institutionName", "institutionTypeId", "currentLevel", "specialization", "qualificationTypeId", "graduationStatus", "startDate", "graduationDate", "isCurrent", "notes"];

function educationData(data: Partial<z.output<typeof addEducationInput>>) {
  const out: Prisma.MemberEducationUncheckedUpdateInput = {};
  if (data.institutionName !== undefined) out.institutionName = data.institutionName;
  for (const k of ["institutionTypeId", "currentLevel", "specialization", "qualificationTypeId", "graduationStatus", "startDate", "graduationDate"] as const) {
    if (data[k] !== undefined) out[k] = blank(data[k]) as never;
  }
  if (data.isCurrent !== undefined) out.isCurrent = data.isCurrent;
  if (data.notes !== undefined) out.notes = data.notes;
  return out;
}

export async function addEducation(actor: Actor, input: z.input<typeof addEducationInput>) {
  const data = parseInput(addEducationInput, input);
  return inTransaction(async (tx) => {
    await canWritePersonal(tx, actor, data.memberId);
    if (data.institutionTypeId) await checkOption(tx, "institutionType", data.institutionTypeId, null);
    if (data.qualificationTypeId) await checkOption(tx, "qualificationType", data.qualificationTypeId, null);
    const row = await tx.memberEducation.create({
      data: { ...(educationData(data) as Prisma.MemberEducationUncheckedCreateInput), memberId: data.memberId, createdById: actor.userId, updatedById: actor.userId },
    });
    await auditRow(tx, actor, "education", "add", row);
    return { id: row.id };
  });
}

export async function updateEducation(actor: Actor, input: z.input<typeof updateEducationInput>) {
  const { educationId, ...fields } = parseInput(updateEducationInput, input);
  return inTransaction(async (tx) => {
    const { row: head } = await rowForChange(tx, actor, "education", educationId);
    const before = await tx.memberEducation.findUniqueOrThrow({ where: { id: head.id } });
    if (fields.institutionTypeId) await checkOption(tx, "institutionType", fields.institutionTypeId, before.institutionTypeId);
    if (fields.qualificationTypeId) await checkOption(tx, "qualificationType", fields.qualificationTypeId, before.qualificationTypeId);
    const after = await tx.memberEducation.update({ where: { id: head.id }, data: { ...educationData(fields), updatedById: actor.userId } });
    const changed = changedFields(before, after, EDUCATION_KEYS);
    if (changed.length) await auditRow(tx, actor, "education", "update", head, changed);
    return { changed };
  });
}

// ============================================================ section 4 (P)

const WEEKDAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const;
const employmentFields = {
  employerAddress: nullableText(200),
  employerPhone: phoneSchema.nullable().optional(),
  jobTitleId: nullableId,
  jobTitleOther: nullableText(100),
  jobCategory: nullableText(100),
  employmentType: nullableText(100),
  startDate: nullableDate,
  endDate: nullableDate,
  isCurrent: z.boolean().optional(),
  scheduleStart: timeSchema,
  scheduleEnd: timeSchema,
  scheduleNote: nullableText(200),
  workdays: z.array(z.enum(WEEKDAYS)).max(7).optional(),
  notes: textSchema(500).optional(),
};
const addEmploymentInput = z.object({ memberId: idSchema, employerName: requiredTextSchema(150), ...employmentFields });
const updateEmploymentInput = z.object({ employmentId: idSchema, employerName: requiredTextSchema(150).optional(), ...employmentFields });
const EMPLOYMENT_KEYS = [
  "employerName", "employerAddress", "employerPhone", "jobTitleId", "jobTitleOther", "jobCategory", "employmentType",
  "startDate", "endDate", "isCurrent", "scheduleStart", "scheduleEnd", "scheduleNote", "workdays", "notes",
];

function employmentData(data: Partial<z.output<typeof addEmploymentInput>>) {
  const out: Prisma.MemberEmploymentUncheckedUpdateInput = {};
  if (data.employerName !== undefined) out.employerName = data.employerName;
  for (const k of ["employerAddress", "employerPhone", "jobTitleId", "jobTitleOther", "jobCategory", "employmentType", "startDate", "endDate", "scheduleStart", "scheduleEnd", "scheduleNote"] as const) {
    if (data[k] !== undefined) out[k] = blank(data[k]) as never;
  }
  if (data.isCurrent !== undefined) out.isCurrent = data.isCurrent;
  if (data.workdays !== undefined) out.workdays = WEEKDAYS.filter((d) => data.workdays!.includes(d));
  if (data.notes !== undefined) out.notes = data.notes;
  // A job with an end date is a past job.
  if (out.endDate) out.isCurrent = false;
  return out;
}

async function checkJobTitle(tx: Tx, data: { jobTitleId?: string | null; jobTitleOther?: string | null }, current: string | null) {
  const id = blank(data.jobTitleId);
  if (!id) return false;
  return checkOption(tx, "jobTitle", id, current);
}

export async function addEmployment(actor: Actor, input: z.input<typeof addEmploymentInput>) {
  const data = parseInput(addEmploymentInput, input);
  return inTransaction(async (tx) => {
    await canWritePersonal(tx, actor, data.memberId);
    const other = await checkJobTitle(tx, data, null);
    const fields = employmentData(data);
    if (!other) fields.jobTitleOther = null;
    if (fields.isCurrent === undefined) fields.isCurrent = !fields.endDate;
    const row = await tx.memberEmployment.create({
      data: { ...(fields as Prisma.MemberEmploymentUncheckedCreateInput), memberId: data.memberId, createdById: actor.userId, updatedById: actor.userId },
    });
    await auditRow(tx, actor, "employment", "add", row);
    return { id: row.id };
  });
}

export async function updateEmployment(actor: Actor, input: z.input<typeof updateEmploymentInput>) {
  const { employmentId, ...input2 } = parseInput(updateEmploymentInput, input);
  return inTransaction(async (tx) => {
    const { row: head } = await rowForChange(tx, actor, "employment", employmentId);
    const before = await tx.memberEmployment.findUniqueOrThrow({ where: { id: head.id } });
    const fields = employmentData(input2);
    const titleId = input2.jobTitleId === undefined ? before.jobTitleId : blank(input2.jobTitleId);
    const other = titleId ? await checkOption(tx, "jobTitle", titleId, before.jobTitleId) : false;
    if (!other) fields.jobTitleOther = null;
    if (fields.isCurrent === true) fields.endDate = null;
    const after = await tx.memberEmployment.update({ where: { id: head.id }, data: { ...fields, updatedById: actor.userId } });
    const changed = changedFields(before, after, EMPLOYMENT_KEYS);
    if (changed.length) await auditRow(tx, actor, "employment", "update", head, changed);
    return { changed };
  });
}

// ============================================== section 5, contacts (P)

const contactFields = {
  relationship: requiredTextSchema(60),
  phone: phoneSchema.min(1),
  altPhone: phoneSchema.nullable().optional(),
  notes: textSchema(300).optional(),
  order: z.coerce.number().int().min(0).max(99).optional(),
};
const addContactInput = z.object({ memberId: idSchema, fullName: requiredTextSchema(150), ...contactFields });
const updateContactInput = z.object({
  contactId: idSchema,
  fullName: requiredTextSchema(150).optional(),
  relationship: contactFields.relationship.optional(),
  phone: contactFields.phone.optional(),
  altPhone: contactFields.altPhone,
  notes: contactFields.notes,
  order: contactFields.order,
});
const CONTACT_KEYS = ["fullName", "relationship", "phone", "altPhone", "notes", "order"];

function contactData(data: Partial<z.output<typeof addContactInput>>) {
  const out: Prisma.EmergencyContactUncheckedUpdateInput = {};
  if (data.fullName !== undefined) out.fullName = data.fullName;
  if (data.relationship !== undefined) out.relationship = data.relationship;
  if (data.notes !== undefined) out.notes = data.notes;
  if (data.order !== undefined) out.order = data.order;
  if (data.phone !== undefined) Object.assign(out, { phone: data.phone, phoneE164: toE164(data.phone) });
  const alt = phonePair(data.altPhone);
  if ("typed" in alt) Object.assign(out, { altPhone: alt.typed, altPhoneE164: alt.e164 });
  return out;
}

export async function addEmergencyContact(actor: Actor, input: z.input<typeof addContactInput>) {
  const data = parseInput(addContactInput, input);
  return inTransaction(async (tx) => {
    await canWritePersonal(tx, actor, data.memberId);
    const row = await tx.emergencyContact.create({
      data: { ...(contactData(data) as Prisma.EmergencyContactUncheckedCreateInput), memberId: data.memberId, createdById: actor.userId, updatedById: actor.userId },
    });
    await auditRow(tx, actor, "emergencyContact", "add", row);
    return { id: row.id };
  });
}

export async function updateEmergencyContact(actor: Actor, input: z.input<typeof updateContactInput>) {
  const { contactId, ...fields } = parseInput(updateContactInput, input);
  return inTransaction(async (tx) => {
    const { row: head } = await rowForChange(tx, actor, "emergencyContact", contactId);
    const before = await tx.emergencyContact.findUniqueOrThrow({ where: { id: head.id } });
    const after = await tx.emergencyContact.update({ where: { id: head.id }, data: { ...contactData(fields), updatedById: actor.userId } });
    const changed = changedFields(before, after, CONTACT_KEYS);
    if (changed.length) await auditRow(tx, actor, "emergencyContact", "update", head, changed);
    return { changed };
  });
}

// ============================================================ section 5 (H)

const QUESTIONS = ["chronicDiseases", "medicalGlasses", "surgery", "regularMedication", "medicationAllergies"] as const;
const detailsSchema = nullableText(1000);

const healthInput = z.object({
  memberId: idSchema,
  bloodType: z.union([z.literal(""), z.enum(["A_POS", "A_NEG", "B_POS", "B_NEG", "AB_POS", "AB_NEG", "O_POS", "O_NEG", "UNKNOWN"])]).nullable().optional(),
  tripleVaccine: answerSchema.optional(),
  polioVaccine: answerSchema.optional(),
  otherVaccines: answerSchema.optional(),
  chronicDiseases: answerSchema.optional(),
  chronicDiseasesDetails: detailsSchema,
  medicalGlasses: answerSchema.optional(),
  medicalGlassesDetails: detailsSchema,
  surgery: answerSchema.optional(),
  surgeryDetails: detailsSchema,
  regularMedication: answerSchema.optional(),
  regularMedicationDetails: detailsSchema,
  medicationAllergies: answerSchema.optional(),
  medicationAllergiesDetails: detailsSchema,
});

const HEALTH_KEYS = ["bloodType", "tripleVaccine", "polioVaccine", "otherVaccines", ...QUESTIONS, ...QUESTIONS.map((q) => `${q}Details` as const)];

/**
 * The health profile (class H, protected). Needs members.health.write on the
 * member. A YES needs its details text, which is kept only while the answer
 * stays YES (also a database rule). The audit entry names the changed fields, never
 * their values: no medical data is copied into the log.
 */
export async function updateHealthProfile(actor: Actor, input: z.input<typeof healthInput>) {
  const data = parseInput(healthInput, input);
  return inTransaction(async (tx) => {
    await loadMember(tx, data.memberId);
    await authorize(tx, actor, "members.health.write", memberTarget(data.memberId));
    const before = await tx.memberHealthProfile.findUnique({ where: { memberId: data.memberId } });
    const next: Prisma.MemberHealthProfileUncheckedUpdateInput = {};
    if (data.bloodType !== undefined) next.bloodType = blank(data.bloodType);
    for (const k of ["tripleVaccine", "polioVaccine", "otherVaccines"] as const) if (data[k] !== undefined) next[k] = data[k];
    for (const q of QUESTIONS) {
      const answer = data[q] ?? before?.[q] ?? "NOT_PROVIDED";
      if (data[q] !== undefined) next[q] = data[q];
      const typed = data[`${q}Details`];
      const details = typed === undefined ? (before?.[`${q}Details`] ?? null) : blank(typed);
      if (answer !== "YES") next[`${q}Details`] = null;
      else if (!details) fail("DETAILS_REQUIRED", { fields: [`${q}Details`] });
      else next[`${q}Details`] = details;
    }
    const after = await tx.memberHealthProfile.upsert({
      where: { memberId: data.memberId },
      create: { ...(next as Prisma.MemberHealthProfileUncheckedCreateInput), memberId: data.memberId, updatedById: actor.userId },
      update: { ...next, updatedById: actor.userId },
    });
    const changed = changedFields(before, after, HEALTH_KEYS);
    if (changed.length) {
      await auditTx(tx, actor, "member.health.update", { resource: "member", id: data.memberId }, { fields: changed.join(",") });
    }
    return { changed };
  });
}
