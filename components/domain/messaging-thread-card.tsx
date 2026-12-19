import Link from "next/link";

import type { MessageThreadSummary } from "@/types/domain";

type MessagingThreadCardProps = {
  thread: MessageThreadSummary;
};

function formatTimestamp(value: string) {
  if (!Number.isFinite(Date.parse(value))) return "Date unavailable";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

export function MessagingThreadCard({ thread }: MessagingThreadCardProps) {
  return (
    <article className="dd-tile p-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="dd-chip rounded-full px-3 py-1 text-xs">
          {thread.participantRole}
        </span>
        <span className="dd-panel-muted rounded-full px-3 py-1 text-xs font-semibold">
          {thread.requestState}
        </span>
      </div>
      <h3 className="mt-4 text-xl font-semibold tracking-tight text-ink">{thread.participantName}</h3>
      <p className="mt-1 text-xs uppercase tracking-[0.16em] text-slate-500">{thread.jurisdictionName}</p>
      <p className="mt-2 line-clamp-3 text-sm leading-6 text-slate-600">{thread.latestMessagePreview}</p>
      <div className="mt-4 flex flex-wrap items-center gap-3 text-xs uppercase tracking-[0.16em] text-slate-500">
        <span>{formatTimestamp(thread.latestMessageAt)}</span>
        {thread.unreadCount ? <span>{thread.unreadCount} new</span> : null}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-[var(--dd-border)] pt-3">
        <Link href={`/messages/${encodeURIComponent(thread.id)}`} prefetch={false} className="dd-button-primary inline-flex items-center px-4 py-2 text-sm">
          Open conversation
        </Link>
        <Link href={thread.participantProfileHref} prefetch={false} className="text-sm font-semibold text-slate-600 transition hover:text-ink">
          View profile
        </Link>
      </div>
    </article>
  );
}
