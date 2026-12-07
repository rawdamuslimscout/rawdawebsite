/**
 * Scouting registry: organization core (members, units, groups, positions,
 * appointments, status histories; increment 1), accounts with roles and
 * scopes (increment 2), passwords by one-time link and the read models of the
 * admin screens (increment 3). Server-only: client components import labels
 * from "@/modules/registry/labels" instead.
 *
 * Every function takes the acting user (built from the verified session on
 * the server), validates its input with zod, authorises against stored data
 * (src/modules/access), and writes its change, history and audit entry in one
 * transaction. The database enforces the same rules again (migrations
 * 20261207120000 and 20261207140000).
 */
export type { Actor, Permission, Target } from "./access";
export type { MemberView } from "./views";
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
export { listMembers } from "./directory";
export {
  createUser,
  deactivateUser,
  reactivateUser,
  linkUserToMember,
  grantRole,
  revokeRole,
  createRole,
  setRolePermissions,
  listRoles,
} from "./accounts";
export {
  issueAccountLink,
  cancelAccountLink,
  redeemAccountLink,
  changeOwnPassword,
  LINK_LIFETIME_MS,
} from "./credentials";
export {
  getWorkspace,
  getMyAccount,
  getMembersScreen,
  getMemberScreen,
  getUnitsScreen,
  getUnitScreen,
  getPositionsScreen,
  getUsersScreen,
  getUserScreen,
  getRolesScreen,
  MEMBERS_PAGE_SIZE,
  USERS_PAGE_SIZE,
} from "./screens";
