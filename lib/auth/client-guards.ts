import type { AuthUser } from "@/types/domain";

// The guest account also carries the citizen role. Require an explicit
// signed-in state in the UI. Only the server can authorize a save.
export function canUserCommentOnPostsClient(user: Pick<AuthUser, "role"> & { guestMode: boolean }) {
  return user.guestMode === false;
}
