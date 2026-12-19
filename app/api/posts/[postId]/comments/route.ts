import { NextResponse } from "next/server";
import { getCommentsForPost } from "@/lib/feed/comments";
import { validCommentTarget } from "@/lib/feed/comment-policy";
import { getCreatedPosts } from "@/lib/feed/posts";

type RouteContext = { params: Promise<{ postId: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const { postId } = await context.params;
  const headers = { "Cache-Control": "private, no-store" };
  try {
    if (!validCommentTarget(postId) || !(await getCreatedPosts()).some(post => post.id === postId)) {
      return NextResponse.json({ error: "unavailable" }, { status: 404, headers });
    }
    const comments = await getCommentsForPost(postId);
    return NextResponse.json({
      localOnly: true, totalCount: comments.length, comments: comments.slice(-3).reverse(),
    }, { headers });
  } catch {
    return NextResponse.json({ error: "failed" }, { status: 500, headers });
  }
}
