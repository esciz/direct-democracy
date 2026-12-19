"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { participationMember } from "@/lib/participation/member";
import { getCreatedPosts } from "./posts";
import { getStoredComments, POST_COMMENTS_COOKIE } from "./comments";
import { commentDestination, prepareComment, validCommentTarget } from "./comment-policy";

export async function addPostComment(formData: FormData) {
  const member = await participationMember();
  if (!member) redirect(commentDestination(formData, "denied"));
  const postId = formData.get("postId");
  const exists = validCommentTarget(postId) && (await getCreatedPosts()).some(post => post.id === postId);
  const result = prepareComment(formData, member, exists, await getStoredComments());
  if (result.error) redirect(commentDestination(formData, result.error));
  (await cookies()).set(POST_COMMENTS_COOKIE, result.cookie, { httpOnly: true, sameSite: "lax", path: "/" });
  redirect(commentDestination(formData));
}
