/**
 * Authorization: the permission catalog and its evaluation against a user's
 * role assignments (docs/platform/04-authorization.md). Server-only.
 *
 * Authentication (who is signed in) is NextAuth's job and lib/session.ts
 * verifies the session against the database; what that user may do is decided
 * here, from the database, on every request.
 */
export {
  PERMISSIONS,
  HEALTH_FOLLOWS,
  FORMER_UNIT_READABLE,
  isPermission,
  isCheckable,
  type Checkable,
  type Permission,
} from "./permissions";
export {
  OFFICE_OPTIONS,
  neededToGive,
  officeOptionsOf,
  withNeeded,
  withOfficeOptions,
  type OfficeLevel,
  type OfficeOptionDef,
} from "./office-options";
export {
  ORGANIZATION,
  loadGrants,
  loadOfficeChoices,
  roleGrants,
  holdsAt,
  holdsAllAtOrganization,
  confersAny,
  evaluate,
  resolveTarget,
  memberTargetOf,
  MEMBER_TARGET_SELECT,
  userCan,
  memberScopeWhere,
  type Grant,
  type Grants,
  type ScopeRef,
  type Target,
  type ResolvedTarget,
} from "./grants";
