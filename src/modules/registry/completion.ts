import type { ResponseState, Sensitivity } from "@prisma/client";
import type { Tx } from "./common";
import { askedFields, fieldByKey, liveFields, loadConfig, type ConfigField, type ProfileConfig } from "./config";
import { answerOf, shownFields } from "./field-values";
import { loadAnswers } from "./custom-fields";
import { currentFieldDocuments, fieldStateOf } from "./file-fields";
import { loadMemberConfig } from "./member-config";
import type { SectionKey } from "./sections";

/**
 * Completion (02 §9): computed, never stored, from the published
 * configuration (increment 4d): every enabled field marked required, in an
 * enabled section, whose conditions hold. Version 1 carries the official
 * form's rules of increment 4c. A required field is complete with a value, or
 * with an explicit answer its configuration accepts ("unknown", "not
 * applicable"). Each field is evaluated only for readers of its class (and of
 * the field, when it has access rules). A file field (increment 5b) is
 * complete with a current document that was not rejected; whether its
 * documents are verified is the section's review (verification.ts).
 */

export type FieldClass = "G" | "P" | "R" | "H";
export type FieldState = "value" | ResponseState | "missing";

const CLASS: Record<Sensitivity, FieldClass> = { GENERAL: "G", PERSONAL: "P", RESTRICTED: "R", HEALTH: "H" };

export type RequiredField = {
  key: string;
  section: SectionKey;
  label: string;
  cls: FieldClass;
  /** The explicit answers this field accepts instead of a value. */
  responses: readonly ResponseState[];
};

export const responsesOf = (f: Pick<ConfigField, "allowUnknown" | "allowNotApplicable">): ResponseState[] => [
  ...(f.allowUnknown ? (["UNKNOWN"] as const) : []),
  ...(f.allowNotApplicable ? (["NOT_APPLICABLE"] as const) : []),
];

/** A field of the published configuration that accepts explicit answers (or null). */
export async function requiredField(db: Tx, key: string): Promise<(RequiredField & { field: ConfigField }) | null> {
  const config = await loadConfig(db, "published");
  const field = fieldByKey(config, key);
  if (!field || !liveFields(config).some((f) => f.key === key)) return null;
  return { key: field.key, section: field.sectionKey, label: field.labelAr, cls: CLASS[field.sensitivity], responses: responsesOf(field), field };
}

export type CompletionItem = RequiredField & { state: FieldState; originalValue: string | null };

type Reader = { P: boolean; R: boolean; H: boolean; canView?: (field: ConfigField) => boolean };

/**
 * The required fields of one member that the reader may see, with their state.
 * Conditional fields are listed only when their condition holds (custom
 * conditions from the configuration; the employment rule of the form built in).
 */
export async function loadCompletion(db: Tx, memberId: string, read: Reader, given?: ProfileConfig): Promise<CompletionItem[]> {
  // The form as this member is asked it (13c), unless the caller gives one: a field outside their categories isn't required of them.
  const config = given ?? (await loadMemberConfig(db, memberId));
  const live = liveFields(config);
  const readable = (f: ConfigField) =>
    (f.sensitivity === "GENERAL" || (f.sensitivity === "PERSONAL" && read.P) || (f.sensitivity === "RESTRICTED" && read.R) || (f.sensitivity === "HEALTH" && read.H)) &&
    (!read.canView || read.canView(f));
  const candidates = live.filter((f) => f.isRequired && readable(f));
  if (!candidates.length) return [];

  const needP = candidates.some((f) => f.sensitivity === "PERSONAL") || candidates.some((f) => f.key === "employment.currentJob");
  const needR = candidates.some((f) => f.sensitivity === "RESTRICTED");
  const needH = candidates.some((f) => f.sensitivity === "HEALTH");
  const m = await db.member.findUniqueOrThrow({
    where: { id: memberId },
    select: {
      fullName: true,
      gender: true,
      firstScoutingDate: true,
      associationJoinDate: true,
      previousTroopId: true,
      previousTroop: { select: { isOther: true } },
      previousTroopOther: true,
      ...(needP
        ? {
            dateOfBirth: true,
            placeOfBirth: true,
            maritalStatus: true,
            personalPhone: true,
            personalPhoneSource: true,
            email: true,
            isEmployed: true,
            family: { select: { fatherPhone: true, motherMaidenName: true, motherPhone: true } },
          }
        : {}),
      ...(needR
        ? { nationalityId: true, nationality: { select: { isOther: true } }, nationalityOther: true, civilRegistryNumber: true, civilRegistryPlace: true }
        : {}),
      ...(needH ? { health: true } : {}),
    },
  });
  const v = m as typeof m & Record<string, unknown> & {
    family?: { fatherPhone: string | null; motherMaidenName: string | null; motherPhone: string | null } | null;
    nationality?: { isOther: boolean } | null;
    health?: Record<string, unknown> | null;
  };
  const count = async (key: string) => {
    const live = { memberId, removedAt: null };
    switch (key) {
      case "education.entries":
        return db.memberEducation.count({ where: live });
      case "residence.currentAddress":
        return db.memberAddress.count({ where: { ...live, isCurrent: true } });
      case "employment.currentJob":
        return db.memberEmployment.count({ where: { ...live, isCurrent: true } });
      case "emergency.contacts":
        return db.emergencyContact.count({ where: live });
      case "scouting.ranks":
        return db.rankRecord.count({ where: live });
      case "scouting.degrees":
        return db.degreeRecord.count({ where: live });
      case "scouting.courses":
        return db.courseParticipation.count({ where: live });
      case "leadership.bodies":
        return db.leadershipMembership.count({ where: live });
      case "leadership.studies":
        return db.studyParticipation.count({ where: live });
      case "leadership.woodBadges":
        return db.woodBadgeQualification.count({ where: live });
      case "general.languages":
        return db.memberLanguage.count({ where: live });
      case "general.hobbies":
        return db.memberHobby.count({ where: live });
      default:
        return 0;
    }
  };
  const health = (q: string) => {
    const value = v.health?.[q];
    return value !== undefined && value !== null && value !== "NOT_PROVIDED";
  };
  /** Whether a core field holds a value (multi-row fields: at least one entry). */
  const coreHas = async (f: ConfigField): Promise<boolean> => {
    if (f.dataType === "RECORDS") return (await count(f.key)) > 0;
    switch (f.key) {
      case "member.fullName":
        return !!v.fullName;
      case "member.gender":
        return !!v.gender;
      case "member.personalPhone":
        return !!v.personalPhone || v.personalPhoneSource === "NONE";
      case "member.nationality":
        return !!v.nationalityId && (!v.nationality?.isOther || !!v.nationalityOther);
      case "member.isEmployed":
        return !!v.isEmployed && v.isEmployed !== "NOT_PROVIDED";
      case "member.previousTroop":
        return !!v.previousTroopId && (!v.previousTroop?.isOther || !!v.previousTroopOther);
      case "family.fatherPhone":
      case "family.motherMaidenName":
      case "family.motherPhone":
        return !!v.family?.[f.key.slice("family.".length) as "fatherPhone"];
      default:
        if (f.key.startsWith("health.")) return health(f.key.slice("health.".length));
        return !!v[f.key.slice("member.".length)];
    }
  };

  // Conditions: custom ones from the configuration; the form's employment rule built in.
  const { answers, stored } = await loadAnswers(db, memberId, config);
  const shown = shownFields(askedFields(config), answers);
  const applies = (f: ConfigField) => shown.has(f.key) && (f.key !== "employment.currentJob" || (answers.get("member.isEmployed") ?? [])[0] === "YES");
  const fields = candidates.filter(applies);
  const responses = await db.memberFieldResponse.findMany({
    where: { memberId, fieldKey: { in: fields.map((f) => f.key) } },
    select: { fieldKey: true, state: true, originalValue: true },
  });
  const documents = fields.some((f) => f.dataType === "FILE") ? await currentFieldDocuments(db, memberId) : [];
  const items: CompletionItem[] = [];
  for (const f of fields) {
    const allowed = responsesOf(f);
    const has =
      f.dataType === "FILE"
        ? fieldStateOf(documents, f).hasValue
        : f.source === "CORE"
          ? await coreHas(f)
          : answerOf(stored.get(f.id) ?? null).length > 0;
    const response = responses.find((r) => r.fieldKey === f.key);
    const state: FieldState = has ? "value" : response && allowed.includes(response.state) ? response.state : "missing";
    items.push({
      key: f.key,
      section: f.sectionKey,
      label: f.labelAr,
      cls: CLASS[f.sensitivity],
      responses: allowed,
      state,
      originalValue: state === "value" ? null : (response?.originalValue ?? null),
    });
  }
  return items;
}
