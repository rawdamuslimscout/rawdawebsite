"use server";

import {
  addAddress,
  addEducation,
  addEmergencyContact,
  addEmployment,
  clearFieldResponse,
  linkSiblings,
  setFieldResponse,
  removeProfileEntry,
  unlinkSiblings,
  updateAddress,
  updateEducation,
  updateEmergencyContact,
  updateEmployment,
  updatePersonalDetails,
  updateRestrictedDetails,
  type ProfileRowKind,
} from "@/modules/registry";
import { optionalNumber, registryAction, text } from "../../../_registry/action";
import type { ActionResult } from "../../../_registry/types";

/*
 * Profile page actions (sections 1–4 and emergency contacts). A bound row id
 * only names the entry the page shows; the service reads the member from the
 * stored row and checks the reader's permission on THAT member. The bound
 * memberId is used for nothing but refreshing the pages.
 */

const paths = (memberId: string) => [`/admin/members/${memberId}`, `/admin/members/${memberId}/profile`];
const checked = (form: FormData, name: string) => form.get(name) === "on";

/** «غير معروف / لا ينطبق» for a required field with no value (D56; on this page since 14b, D134). The service checks the field and the reader. */
export async function setResponseAction(memberId: string, fieldKey: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await setFieldResponse(actor, { memberId, fieldKey, state: text(form, "state") as "UNKNOWN", originalValue: text(form, "originalValue") });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function clearResponseAction(memberId: string, fieldKey: string): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await clearFieldResponse(actor, { memberId, fieldKey });
    return undefined;
  }, { revalidate: paths(memberId) });
}
/** An input the form may leave out (an official field no longer asked, 13a): absent, the stored value is kept. */
const sent = <T>(form: FormData, name: string, value: (v: string) => T): T | undefined => (form.has(name) ? value(text(form, name)) : undefined);
const strings = (form: FormData, name: string) => form.getAll(name).filter((v): v is string => typeof v === "string");

type Weekday = "MON" | "TUE" | "WED" | "THU" | "FRI" | "SAT" | "SUN";

export async function updatePersonalAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updatePersonalDetails(actor, {
      memberId,
      placeOfBirth: sent(form, "placeOfBirth", (v) => v),
      maritalStatus: sent(form, "maritalStatus", (v) => (v || null) as "SINGLE" | null),
      personalPhone: sent(form, "personalPhone", (v) => v),
      personalPhoneSource: sent(form, "personalPhoneSource", (v) => (v || null) as "OWN" | null),
      email: sent(form, "email", (v) => v),
      isEmployed: sent(form, "isEmployed", (v) => v as "NOT_PROVIDED"),
      motherMaidenName: sent(form, "motherMaidenName", (v) => v),
      fatherPhone: text(form, "fatherPhone"),
      motherPhone: text(form, "motherPhone"),
    });
    return undefined;
  }, { revalidate: paths(memberId) });
}

/** Siblings in the troop (12c2): the service checks that the reader writes both members' personal data. */
export async function linkSiblingAction(memberId: string, siblingId: string): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await linkSiblings(actor, { memberId, siblingId });
    return undefined;
  }, { revalidate: [...paths(memberId), `/admin/members/${siblingId}/profile`] });
}

export async function unlinkSiblingAction(memberId: string, siblingId: string): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await unlinkSiblings(actor, { memberId, siblingId });
    return undefined;
  }, { revalidate: [...paths(memberId), `/admin/members/${siblingId}/profile`] });
}

export async function updateRestrictedAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateRestrictedDetails(actor, {
      memberId,
      nationalityId: sent(form, "nationalityId", (v) => v || null),
      nationalityOther: sent(form, "nationalityOther", (v) => v),
      civilRegistryNumber: sent(form, "civilRegistryNumber", (v) => v),
      civilRegistryPlace: sent(form, "civilRegistryPlace", (v) => v),
    });
    return undefined;
  }, { revalidate: paths(memberId) });
}

const addressForm = (form: FormData) => ({
  addressType: text(form, "addressType"),
  governorateId: text(form, "governorateId") || null,
  district: text(form, "district"),
  neighborhood: text(form, "neighborhood"),
  street: text(form, "street"),
  building: text(form, "building"),
  floor: text(form, "floor"),
  landline: text(form, "landline"),
  startDate: text(form, "startDate"),
  notes: text(form, "notes"),
});

export async function addAddressAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await addAddress(actor, { memberId, ...addressForm(form) });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function updateAddressAction(addressId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateAddress(actor, {
      addressId,
      ...addressForm(form),
      ended: checked(form, "ended"),
      endDate: form.has("endDate") ? text(form, "endDate") : undefined,
    });
    return undefined;
  }, { revalidate: paths(memberId) });
}

const educationForm = (form: FormData) => ({
  institutionName: text(form, "institutionName"),
  institutionTypeId: text(form, "institutionTypeId") || null,
  currentLevel: text(form, "currentLevel"),
  specialization: text(form, "specialization"),
  qualificationTypeId: text(form, "qualificationTypeId") || null,
  graduationStatus: (text(form, "graduationStatus") || null) as "STUDYING" | null,
  startDate: text(form, "startDate"),
  graduationDate: text(form, "graduationDate"),
  isCurrent: checked(form, "isCurrent"),
  notes: text(form, "notes"),
});

export async function addEducationAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await addEducation(actor, { memberId, ...educationForm(form) });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function updateEducationAction(educationId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateEducation(actor, { educationId, ...educationForm(form) });
    return undefined;
  }, { revalidate: paths(memberId) });
}

const employmentForm = (form: FormData) => ({
  employerName: text(form, "employerName"),
  employerAddress: text(form, "employerAddress"),
  employerPhone: text(form, "employerPhone"),
  jobTitleId: text(form, "jobTitleId") || null,
  jobTitleOther: text(form, "jobTitleOther"),
  jobCategory: text(form, "jobCategory"),
  employmentType: text(form, "employmentType"),
  startDate: text(form, "startDate"),
  endDate: text(form, "endDate"),
  isCurrent: checked(form, "isCurrent"),
  scheduleStart: text(form, "scheduleStart"),
  scheduleEnd: text(form, "scheduleEnd"),
  scheduleNote: text(form, "scheduleNote"),
  workdays: strings(form, "workdays") as Weekday[],
  notes: text(form, "notes"),
});

export async function addEmploymentAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await addEmployment(actor, { memberId, ...employmentForm(form) });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function updateEmploymentAction(employmentId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateEmployment(actor, { employmentId, ...employmentForm(form) });
    return undefined;
  }, { revalidate: paths(memberId) });
}

const contactForm = (form: FormData) => ({
  fullName: text(form, "fullName"),
  relationship: text(form, "relationship"),
  phone: text(form, "phone"),
  altPhone: text(form, "altPhone"),
  notes: text(form, "notes"),
  order: optionalNumber(form, "order") ?? 0,
});

export async function addContactAction(memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await addEmergencyContact(actor, { memberId, ...contactForm(form) });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function updateContactAction(contactId: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await updateEmergencyContact(actor, { contactId, ...contactForm(form) });
    return undefined;
  }, { revalidate: paths(memberId) });
}

export async function removeEntryAction(kind: ProfileRowKind, id: string, memberId: string, form: FormData): Promise<ActionResult> {
  return registryAction(async (actor) => {
    await removeProfileEntry(actor, { kind, id, reason: text(form, "reason") });
    return undefined;
  }, { revalidate: paths(memberId) });
}
