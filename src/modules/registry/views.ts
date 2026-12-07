import type { Prisma } from "@prisma/client";
import type { Tx } from "./common";

/**
 * What a reader gets of a member, by sensitivity class (02-member-registry §6).
 * Hidden columns are never selected, so they can't leak through a page that
 * forgets to hide them.
 */
const GENERAL = {
  id: true,
  memberCode: true,
  associationNumber: true,
  fullName: true,
  gender: true,
  membershipStatus: true,
  activityStatus: true,
  registryStatus: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.MemberSelect;

/** Class P (personal) columns of the core record. */
const PERSONAL = { ...GENERAL, dateOfBirth: true } as const satisfies Prisma.MemberSelect;

export type MemberView = Prisma.MemberGetPayload<{ select: typeof GENERAL }> & {
  /** Present only for readers with members.personal.read on this member. */
  dateOfBirth?: Date | null;
};

export async function readMemberView(db: Tx, memberId: string, personal: boolean): Promise<MemberView> {
  return personal
    ? db.member.findUniqueOrThrow({ where: { id: memberId }, select: PERSONAL })
    : db.member.findUniqueOrThrow({ where: { id: memberId }, select: GENERAL });
}

export const memberGeneralSelect = GENERAL; // lists select these columns only
