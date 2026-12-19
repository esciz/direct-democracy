import { cookies } from "next/headers";
import { cache } from "react";
import { parseLocalComments, previewComment } from "./comment-policy";
import type { CommentSummary } from "@/types/domain";

export const POST_COMMENTS_COOKIE = "dd_post_comments";
export { MAX_COMMENTS_PER_USER_PER_POST } from "./comment-policy";

export const getStoredComments = cache(async () =>
  parseLocalComments((await cookies()).get(POST_COMMENTS_COOKIE)?.value));

// Trust, author discovery and reputation consume only publicly attributable
// comments. Legacy feed posts and their local notes have no public target.
export async function getAllComments(): Promise<CommentSummary[]> {
  return [];
}

export async function getCommentsForPost(postId: string) {
  return (await getStoredComments())
    .filter(comment => comment.postId === postId)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .map(previewComment);
}
