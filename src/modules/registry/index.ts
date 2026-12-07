/**
 * Scouting registry, increment 1: organization core (members, units, groups,
 * positions, appointments, status histories). Server-only.
 *
 * Every function takes the acting account (built from the verified session on
 * the server), validates its input with zod, authorises against stored data,
 * and writes its change, history and audit entry in one transaction. The
 * database enforces the same rules again (see the 20261207120000 migration).
 */
export type { Actor, Permission, Scope } from "./access";
export { RegistryError, type RegistryErrorCode } from "./errors";
export { generateMemberCode, parseMemberCode } from "./member-code";
export {
  createMember,
  updateMemberBasics,
  findMemberByCode,
  changeMembershipStatus,
  endMembership,
  changeActivityStatus,
} from "./members";
export {
  placeInUnit,
  transferToUnit,
  leaveUnit,
  setFormerUnitVisibility,
  joinGroup,
  leaveGroup,
  appoint,
  endAssignment,
  type PlacementWarning,
} from "./placement";
export {
  listStages,
  updateStageTerms,
  setUnitGender,
  unitTerm,
  createGroup,
  renameGroup,
  archiveGroup,
  restoreGroup,
  positionTitle,
  listPositionsForUnit,
  listTroopPositions,
  createPosition,
  updatePosition,
  archivePosition,
  deletePosition,
} from "./structure";
export { getMemberRecord } from "./history";
