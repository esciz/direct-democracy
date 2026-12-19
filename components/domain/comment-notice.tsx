const errors = new Map([
  ["denied", "Sign in with an active account to save a comment."],
  ["short", "Write at least 8 characters or include an image link."],
  ["long", "Use 280 characters or fewer."],
  ["empty", "Write a comment or include an image link."],
  ["limit", "You have already saved three comments on this post."],
  ["media", "Use an HTTP or HTTPS link without embedded credentials."],
  ["full", "There is no room for this comment in browser storage. Your earlier comments are unchanged."],
]);

export function CommentNotice({ comment, commentError }: { comment?: string; commentError?: string }) {
  if (commentError) return <p role="alert" className="dd-panel p-4 text-sm text-[var(--dd-amber)]">
    {errors.get(commentError) ?? "Could not save the local comment. Please try again."}
  </p>;
  return comment === "success" ? <p role="status" className="dd-panel p-4 text-sm text-[var(--dd-teal)]">
    Comment saved on this browser only.
  </p> : null;
}
