import Link from "next/link";
import { FormSubmitButton } from "@/components/ui/form-submit-button";
import { ActionLabel, CommentBubbleIcon, CommentSpeakIcon } from "@/components/ui/action-icons";
import { addPostComment } from "@/lib/feed/comment-actions";
import { canUserCommentOnPosts } from "@/lib/auth/guards";
import { isGuestUserId } from "@/lib/auth/session";
import { MAX_COMMENTS_PER_USER_PER_POST, type getCommentsForPost } from "@/lib/feed/comments";
import { participationMember } from "@/lib/participation/member";

type PostCommentsSectionProps = {
  postId: string;
  comments: Awaited<ReturnType<typeof getCommentsForPost>>;
  viewerUserId?: string;
  returnPath: string;
};

export async function PostCommentsSection({ postId, comments, viewerUserId, returnPath }: PostCommentsSectionProps) {
  const guest = !viewerUserId || isGuestUserId(viewerUserId);
  const member = guest ? null : await participationMember().catch(() => null);
  return (
    <section className="dd-panel-muted mt-6 space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="inline-flex items-center gap-2 text-base font-semibold text-[var(--dd-text)]">
          <CommentBubbleIcon className="h-4 w-4" /> Comments on this browser
        </h3>
        <span className="dd-chip">{comments.length} saved</span>
      </div>
      <p className="text-sm leading-6 text-[var(--dd-muted)]">
        This post and its comments stay in this browser. Anyone using it can read them. Clearing site data can remove them.{" "}
        <Link href="/discussions" className="font-semibold text-[var(--dd-blue)] underline">Join a shared discussion</Link>
      </p>
      {comments.map(comment => (
        <article key={comment.id} className="dd-tile p-4">
          <time dateTime={comment.createdAt} className="text-xs text-[var(--dd-muted)]">
            {new Date(comment.createdAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
          </time>
          {comment.content ? <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6">{comment.content}</p> : null}
          {comment.mediaUrl ? (
            <a className="mt-2 inline-block break-all text-sm text-[var(--dd-blue)] underline" href={comment.mediaUrl}
              target="_blank" rel="noopener noreferrer nofollow ugc">Open attachment at {new URL(comment.mediaUrl).hostname}</a>
          ) : null}
        </article>
      ))}
      {canUserCommentOnPosts(member) ? (
        <form action={addPostComment} className="space-y-3">
          <input type="hidden" name="postId" value={postId} />
          <input type="hidden" name="returnPath" value={returnPath} />
          <label className="block text-sm font-semibold">
            Add a local comment
            <textarea name="content" rows={3} maxLength={280} aria-describedby={`comment-help-${postId}`}
              className="dd-input mt-2 block w-full font-normal" />
          </label>
          <p id={`comment-help-${postId}`} className="text-xs text-[var(--dd-muted)]">
            Write 8–280 characters or add an image link. Up to {MAX_COMMENTS_PER_USER_PER_POST} comments per member on this post.
          </p>
          <details>
            <summary className="cursor-pointer text-sm font-semibold text-[var(--dd-blue)]">Add an image link</summary>
            <label className="mt-2 block text-sm">
              External URL
              <input name="mediaUrl" type="url" maxLength={1024} placeholder="https://example.com/image.png"
                className="dd-input mt-1 block w-full" />
            </label>
          </details>
          <FormSubmitButton
            idleLabel={<ActionLabel icon={<CommentSpeakIcon className="h-4 w-4" />}>Save on this browser</ActionLabel>}
            pendingLabel="Saving…" className="dd-button-primary disabled:opacity-50"
          />
        </form>
      ) : guest ? (
        <Link className="dd-button-secondary" href={"/auth?view=sign-in&next=" + encodeURIComponent(returnPath)}>Sign in to comment</Link>
      ) : (
        <p className="text-sm text-[var(--dd-muted)]">An active account is required to save comments. Check your account or leave preview mode.</p>
      )}
    </section>
  );
}
