"use client";

import Link from "next/link";
import { useState } from "react";
import { ActionLabel, CommentBubbleIcon, CommentSpeakIcon } from "@/components/ui/action-icons";
import { canUserCommentOnPostsClient } from "@/lib/auth/client-guards";
import type { UserRole } from "@/types/domain";
import type { previewComment } from "@/lib/feed/comment-policy";

type FeedPostCommentsPanelProps = {
  postId: string;
  viewerRole: UserRole;
  initialCommentCount?: number;
  detailHref?: string;
  guestMode?: boolean;
};
type CommentResponse = { totalCount: number; comments: ReturnType<typeof previewComment>[] };

export function FeedPostCommentsPanel({
  postId, viewerRole, initialCommentCount = 0, detailHref = `/posts/${postId}`, guestMode = true,
}: FeedPostCommentsPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [data, setData] = useState<CommentResponse | null>(null);
  const canComment = canUserCommentOnPostsClient({ role: viewerRole, guestMode });

  async function toggleComments() {
    setExpanded(!expanded);
    if (expanded || loading) return;
    setLoading(true);
    setError(false);
    try {
      const response = await fetch(`/api/posts/${encodeURIComponent(postId)}/comments`, { cache: "no-store" });
      if (!response.ok) throw new Error();
      setData(await response.json());
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center gap-2">
        {canComment ? (
          <Link href={`${detailHref}#comments`} className="dd-button-secondary">
            <ActionLabel icon={<CommentSpeakIcon className="h-4 w-4" />}>Add local comment</ActionLabel>
          </Link>
        ) : null}
        <button type="button" onClick={toggleComments} aria-expanded={expanded} className="dd-button-secondary">
          <ActionLabel icon={<CommentBubbleIcon className="h-4 w-4" />}>
            {expanded ? "Hide comments" : `On this browser (${data?.totalCount ?? initialCommentCount})`}
          </ActionLabel>
        </button>
        <Link href="/discussions" className="text-sm font-semibold text-[var(--dd-blue)] underline">Shared discussions</Link>
      </div>
      {expanded ? (
        <div className="dd-panel-muted mt-3 space-y-3 p-4 text-sm" aria-live="polite">
          <p className="text-[var(--dd-muted)]">Comments stay in this browser.{guestMode ? " Sign in to add one." : ""}</p>
          {loading ? <p>Loading comments…</p> : error ? <p>Could not load local comments.</p> :
            data?.comments.length ? data.comments.map(comment => (
              <article key={comment.id} className="dd-tile p-3">
                <time className="text-xs text-[var(--dd-muted)]" dateTime={comment.createdAt}>{new Date(comment.createdAt).toLocaleString()}</time>
                {comment.content ? <p className="mt-2 break-words">{comment.content}</p> : null}
                {comment.mediaUrl ? <p className="mt-2 text-[var(--dd-muted)]">Image link saved with comment</p> : null}
              </article>
            )) : <p>No comments saved here yet.</p>}
          <Link href={`${detailHref}#comments`} className="inline-block font-semibold text-[var(--dd-blue)] underline">View local comments</Link>
        </div>
      ) : null}
    </div>
  );
}
