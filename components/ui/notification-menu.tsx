import Link from "next/link";

import { NotificationList } from "@/components/ui/notification-list";
import { getNotificationMenuSummary } from "@/lib/notifications/store";

type NotificationMenuProps = {
  userId: string;
};

export async function NotificationMenu({ userId }: NotificationMenuProps) {
  const { notifications, unreadCount } = await Promise.race([
    getNotificationMenuSummary(userId, 5),
    new Promise<{ notifications: []; unreadCount: number }>((resolve) => {
      setTimeout(() => resolve({ notifications: [], unreadCount: 0 }), 1200);
    }),
  ]).catch(() => ({ notifications: [], unreadCount: 0 }));
  const unreadLabel = unreadCount > 99 ? "99+" : String(unreadCount);

  return (
    <details className="group relative">
      <summary className="flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-full border border-[var(--dd-border)] bg-[var(--dd-panel)] text-[var(--dd-secondary)] transition hover:border-[var(--dd-blue)] hover:text-[var(--dd-blue)]">
        <span className="relative inline-flex h-5 w-5 items-center justify-center">
          <svg viewBox="0 0 20 20" fill="none" className="h-5 w-5" aria-hidden="true">
            <path
              d="M10 3.5a4 4 0 0 0-4 4V9.4c0 .6-.2 1.18-.58 1.65L4 12.8h12l-1.42-1.75A2.62 2.62 0 0 1 14 9.4V7.5a4 4 0 0 0-4-4Z"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path d="M8.25 14.5a1.75 1.75 0 0 0 3.5 0" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </span>
        <span className="sr-only">Notifications</span>
        {unreadCount ? (
          <span className="absolute -right-1.5 -top-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-white bg-red-600 px-1 text-[10px] font-bold leading-none text-white shadow-sm ring-2 ring-slate-950/15">
            {unreadLabel}
          </span>
        ) : null}
      </summary>
      <div className="dd-panel absolute right-0 top-[calc(100%+0.75rem)] z-30 max-h-[min(70dvh,34rem)] w-[22rem] overflow-y-auto p-4">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-[color:var(--dd-text)]">Recent civic updates</p>
            <p className="mt-1 text-xs text-[color:var(--dd-muted)]">
              Petition milestones, recommended debates, messaging updates, and follow-based civic updates appear here.
            </p>
          </div>
          <Link href="/notifications" className="shrink-0 text-sm font-semibold text-[color:var(--dd-blue)]">
            View all
          </Link>
        </div>
        <NotificationList notifications={notifications} compact />
      </div>
    </details>
  );
}
