import { GUEST_BROWSE_USER_ID } from "@/lib/auth/constants";
import { seedUsers } from "@/lib/auth/mock-users";
import type { AuthUser } from "@/types/domain";

export type FeedViewerContext = Pick<AuthUser, "id" | "role" | "jurisdictionName" | "isVerifiedVoter">;

/** Keep the login ID for account/session operations, use User.id for civic records. */
export function getProfileUserId(user: Pick<AuthUser, "id" | "profileUserId">): string {
  return user.profileUserId ?? user.id;
}

export function isGuestUser(user: Pick<AuthUser, "id"> | null | undefined) {
  return user?.id === GUEST_BROWSE_USER_ID;
}

export function isGuestUserId(userId: string | null | undefined) {
  return userId === GUEST_BROWSE_USER_ID;
}

export function getAllSeedUsers() {
  return seedUsers;
}
