/**
 * Scouting registry: organization core (members, units, groups, positions,
 * appointments, status histories; increment 1), accounts with roles and
 * scopes (increment 2), passwords by one-time link and the read models of the
 * admin screens (increment 3), profile sections 1–5 (increment 4a) and 6–8
 * (increment 4b), completion and four-eyes verification (increment 4c), the
 * configurable profile (increment 4d), member documents (increment 5a), file
 * fields and required documents (increment 5b), documents of the scouting
 * records (increment 5c), ranks by stage and the lists of courses and
 * studies with their yearly sessions (increment 4e), activities and
 * attendance (increment 7a), the badge catalogue (increment 8a) and members'
 * badges (increment 8b). Server-only: client
 * components import labels from "@/modules/registry/labels" instead.
 *
 * Every function takes the acting user (built from the verified session on
 * the server), validates its input with zod, authorises against stored data
 * (src/modules/access), and writes its change, history and audit entry in one
 * transaction. The database enforces the same rules again (migrations
 * 20261207120000, 20261207140000, 20261207160000, 20261207180000,
 * 20261208120000, 20261208180000, 20261209120000, 20261209180000,
 * 20261209210000 and 20261209210100).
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
export {
  updatePersonalDetails,
  updateRestrictedDetails,
  addAddress,
  updateAddress,
  addEducation,
  updateEducation,
  addEmployment,
  updateEmployment,
  addEmergencyContact,
  updateEmergencyContact,
  removeProfileEntry,
  updateHealthProfile,
  type ProfileRowKind,
} from "./profile";
export { getMemberProfileScreen, getMemberHealthScreen } from "./profile-screens";
export {
  setHealthEdits,
  proposeHealthChange,
  withdrawHealthChange,
  approveHealthChange,
  refuseHealthChange,
  getHealthEditsScreen,
  countHealthEdits,
} from "./health-edits";
export { answerTo, applyProposal, NO_ANSWERS, type HealthAnswers, type HealthField } from "./health-rules";
export {
  updateScoutingDetails,
  addRankRecord,
  updateRankRecord,
  addDegreeRecord,
  updateDegreeRecord,
  addCourseParticipation,
  updateCourseParticipation,
  updateCourse,
  addStudyParticipation,
  updateStudyParticipation,
  updateStudy,
  addWoodBadge,
  updateWoodBadge,
  addLeadershipMembership,
  updateLeadershipMembership,
  addExternalPosition,
  updateExternalPosition,
  addScoutingTask,
  updateScoutingTask,
  removeScoutingEntry,
  setMemberLanguages,
  setMemberHobbies,
  type ScoutingRowKind,
} from "./scouting";
export { getMemberScoutingScreen } from "./scouting-screens";
export {
  createCourseType,
  updateCourseType,
  createStudyType,
  updateStudyType,
  getCourseListsScreen,
  getCourseTypeScreen,
  getStudyTypeScreen,
} from "./course-lists";
export { submitForReview, reviewSection, setFieldResponse, clearFieldResponse, getMemberVerificationScreen } from "./verification";
export { SECTION_KEYS, type SectionKey } from "./sections";
export {
  startDraft,
  addMissingCoreFields,
  discardDraft,
  setDraftNotes,
  createSection,
  updateSection,
  createField,
  updateField,
  addOption,
  updateOption,
  setConditions,
  setAccessRules,
  setCategories,
  publishDraft,
  getProfileConfigScreen,
  getConfigPreview,
  getDraftReview,
} from "./config-admin";
export { getFieldConversionScreen, convertField, getConvertedValuesScreen, convertValues, getVersionChanges } from "./conversion";
export { setCustomFieldValues, getMemberExtraScreen, type CustomFieldView, type CustomForm } from "./custom-fields";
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
  setRolePermission,
  listRoles,
} from "./accounts";
export {
  confirmOfficeAccess,
  countWaitingOfficeAccess,
  getOfficesScreen,
  setOfficeOptions,
  type OfficeAccessState,
} from "./offices";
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
export {
  startDocumentUpload,
  finishDocumentUpload,
  openDocument,
  getMemberDocumentsScreen,
  reviewDocument,
  withdrawDocument,
  purgeDocument,
  getDocumentRetentionScreen,
} from "./documents";
export {
  createActivity,
  updateActivity,
  cancelActivity,
  recordAttendance,
  removeAttendance,
  addGuest,
  removeGuest,
  createActivityType,
  updateActivityType,
} from "./activities";
export { getActivitiesScreen, getActivityScreen, getMemberAttendanceScreen, getActivityTypesScreen, type ActivitiesFilter } from "./activity-screens";
export { getAttendanceSummaryScreen, countRepeatedAbsences, getMyAttendance, type SummaryFilter } from "./attendance-summary";
export {
  getBadgeGuidesScreen,
  getBadgeGuideScreen,
  getBadgeScreen,
  createTroopBadge,
  updateBadge,
  addBadgeRequirement,
  updateBadgeRequirement,
  setUnitBadgeGuide,
} from "./badges";
export {
  chooseBadge,
  enterEarlierBadge,
  updateMemberBadge,
  passRequirements,
  updateBadgePass,
  removeBadgePass,
  awardBadge,
  undoBadgeAward,
  stopBadge,
  resumeBadge,
  removeMemberBadge,
  presentBadges,
  presentMedal,
  updateMedal,
  removeMedal,
  getMemberBadgesScreen,
  getBadgeFollowUpScreen,
  countBadgeFollowUp,
  getUnitBadgeRecord,
  getMyBadges,
  getBadgeHolders,
  getBadgeSettings,
  BADGE_GIVER_ROLES,
} from "./member-badges";
export {
  getPublicJoinSettings,
  getJoinFormLookups,
  receiveJoinApplication,
  listJoinApplications,
  getJoinApplication,
  countNewJoinApplications,
  takeJoinApplication,
  setJoinApplicationStep,
  addJoinNote,
  removeJoinNote,
  correctJoinApplication,
  correctJoinFamily,
  eraseJoinApplication,
  getJoinSettings,
  updateJoinSettings,
  type JoinFormInput,
  type JoinListFilter,
} from "./join-applications";
export { getJoinAcceptance, acceptJoinApplication, setJoinFee, RAWDA_SCHOOL } from "./join-accepting";
export {
  REPORT_GROUPS,
  REPORTS,
  isReportKey,
  getReportsIndex,
  runReport,
  exportReport,
  parseReportFilters,
  type ReportKey,
  type ReportResult,
  type ReportTable,
  type ReportColumn,
  type ReportFilters,
  type ReportFile,
  type ReportColumnChoice,
} from "./reports";
export { listColumns, listable, readableSomewhere, customCell, WITHHELD, type ListColumn, type ListClass } from "./member-lists";
export { createLetter, receiveLetter, updateLetter, decideLetter, cancelLetter } from "./letters";
export { startLetterFile, finishLetterFile, withdrawLetterFile, openLetterFile } from "./letter-files";
export { getLettersScreen, getLetterRegister, getLetterForm, getLetter, countLetters } from "./letter-screens";
export {
  planMeeting,
  recordMinutes,
  startMinutes,
  updateMeeting,
  saveMeetingAttendance,
  saveMeetingLetters,
  addMeetingItems,
  updateMeetingItem,
  removeMeetingItem,
  closeMinutes,
  cancelMeeting,
  markItemDone,
  undoItemDone,
  createItemActivity,
} from "./meetings";
export { startMeetingFile, finishMeetingFile, withdrawMeetingFile, openMeetingFile } from "./meeting-files";
export { getMeetingsScreen, getMeetingRegister, getFollowUp, getMeetingForm, getMeeting, countMeetings } from "./meeting-screens";
export { createFundEntry, updateFundEntry, cancelFundEntry, auditFund } from "./funds";
export { startFundFile, finishFundFile, withdrawFundFile, openFundFile } from "./fund-files";
export { getFundsScreen, getFundBook, getFundEntryForm, getFundEntry, getFundYear, countFunds } from "./fund-screens";
// The dues and the handovers (increment 12c2)
export { createDuesPlan, updateDuesPlan, addDuesRate, removeDuesRate, createDuesExemption, updateDuesExemption, cancelDuesExemption, collectDues, cancelDuesPayment } from "./dues";
export { sendFundTransfer, receiveFundTransfer, cancelFundTransfer } from "./fund-transfers";
export { linkSiblings, unlinkSiblings } from "./siblings";
export { getDuesList, getDuesPlanForm, getDuesPlan, getDuesMember, getTransferForm } from "./dues-screens";
// The quartermasters' stores (increment 12d)
export {
  createEquipmentItem,
  updateEquipmentItem,
  cancelEquipmentItem,
  recordEquipmentMovement,
  cancelEquipmentMovement,
  createEquipmentLoan,
  updateEquipmentLoan,
  cancelEquipmentLoan,
  returnEquipment,
  recordStocktake,
} from "./equipment";
export {
  getStoresScreen,
  getStore,
  getEquipmentItemForm,
  getEquipmentItem,
  getLoans,
  getLoanForm,
  getLoan,
  getStocktakeForm,
  getStocktakes,
  getStocktakeReport,
  countEquipment,
} from "./equipment-screens";
export { getHealthSheet, activityDays, sheetDay, onHealthSheet, healthAnswer, type HealthLine, type HealthAnswer } from "./health-sheet";
