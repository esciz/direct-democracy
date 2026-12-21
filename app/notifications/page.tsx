import Link from "next/link";
import {Suspense} from "react";
import {issueAgendaCount} from "@/lib/issue-tracker/agenda-alerts";
import {IssueWatch} from "@/components/domain/issue-watch";
import { groupInbox } from "@/lib/organizing/inbox";
import { InboxUpdates } from "@/components/domain/group-updates";
import { Bell, Settings2 } from "lucide-react";
import { NotificationList } from "@/components/ui/notification-list";
import { PageIntro } from "@/components/ui/page-intro";
import { markAllNotificationsReadAction } from "@/lib/notifications/actions";
import { getNotificationPreferences } from "@/lib/notifications/preferences";
import { updateNotificationPreferencesAction } from "@/lib/notifications/preferences-actions";
import { getNotificationsForUser, getUnreadNotificationCount } from "@/lib/notifications/store";
import { getCurrentUser } from "@/lib/server/auth-session";

type NotificationsPageProps = {
  searchParams?: Promise<{
    preferences?: string; groupStatus?:string; page?:string; category?:string;
  }>;
};

export default async function NotificationsPage({ searchParams }: NotificationsPageProps) {
  const user = await getCurrentUser();
  const params = searchParams ? await searchParams : undefined;
  const [notifications, unreadCount, preferences, inbox] = await Promise.all([
    getNotificationsForUser(user.id),
    getUnreadNotificationCount(user.id),
    getNotificationPreferences(user.id), groupInbox(),
  ]);

  const agenda=await issueAgendaCount(inbox.alerts);
  return (
    <div className="space-y-5 pb-10">
      <PageIntro
        eyebrow="Account"
        title="Notifications"
        description="Keep up with your groups, petitions, debates and the people you follow."
        meta={<span className="dd-chip rounded-full px-3 py-1 text-xs">{(unreadCount+inbox.unread+agenda.count-agenda.overlap).toLocaleString()} unread</span>}
        actions={
          <>
            <a href="#notification-preferences" className="dd-button-secondary inline-flex items-center gap-2 px-4 py-2 text-sm">
              <Settings2 size={16} aria-hidden /> Settings
            </a>
            {unreadCount ? (
              <form action={markAllNotificationsReadAction}>
                <button type="submit" className="dd-button-primary px-4 py-2 text-sm">Mark other activity read</button>
              </form>
            ) : null}
          </>
        }
      />
      {params?.preferences === "updated" ? (
        <p role="status" className="rounded-xl bg-[var(--dd-teal-soft)] p-4 text-sm font-medium text-[var(--dd-teal)]">
          Notification preferences updated.
        </p>
      ) : null}
      <Suspense fallback={null}><IssueWatch/></Suspense>
      <InboxUpdates inbox={inbox} page={params?.page} category={params?.category} code={params?.groupStatus} />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)]">
        <section className="dd-panel p-4 sm:p-6" aria-labelledby="activity-title">
          <div className="mb-4 flex items-center gap-3">
            <span className="dd-icon" aria-hidden><Bell size={19} /></span>
            <h2 id="activity-title" className="text-xl font-bold tracking-tight">Other activity</h2>
          </div>
          <NotificationList notifications={notifications} />
        </section>
        <section id="notification-preferences" aria-labelledby="preferences-title" className="dd-panel scroll-mt-28 p-4 sm:p-5">
          <h2 id="preferences-title" className="text-lg font-bold tracking-tight">Notification settings</h2>
          <Link href="/groups?view=mine" className="my-3 inline-block text-sm font-bold text-[var(--dd-blue)]">Manage alerts for each group →</Link>
          <p className="mt-1 text-sm leading-6 text-[var(--dd-muted)]">Choose which updates you want from the people you follow.</p>
          <form action={updateNotificationPreferencesAction} className="mt-4 grid gap-3">
            <label className="dd-panel-muted flex cursor-pointer items-start gap-3 p-3 text-sm leading-5">
              <input type="checkbox" name="posts" defaultChecked={preferences.posts} className="mt-0.5 size-4 shrink-0 accent-[var(--dd-action)]" />
              New posts from people I follow
            </label>
            <label className="dd-panel-muted flex cursor-pointer items-start gap-3 p-3 text-sm leading-5">
              <input type="checkbox" name="majorActions" defaultChecked={preferences.majorActions} className="mt-0.5 size-4 shrink-0 accent-[var(--dd-action)]" />
              Major civic actions by people I follow
            </label>
            <button type="submit" className="dd-button-primary px-4 py-2 text-sm">Save notification settings</button>
          </form>
        </section>
      </div>
    </div>
  );
}
