import { ArrowRight, Bell } from "lucide-react";
import Link from "next/link";

import { FormSubmitButton } from "@/components/ui/form-submit-button";
import { markNotificationReadAction } from "@/lib/notifications/actions";
import type { NotificationSummary } from "@/types/domain";

type NotificationListProps = {
  notifications: NotificationSummary[];
  compact?: boolean;
};

function getNotificationHref(notification: NotificationSummary) {
  if (notification.type === "pollConvertedToPetition") {
    const pollContext = notification.contextEntityId ? `&pollId=${notification.contextEntityId}` : "";
    return `/petitions/${notification.entityId}?fromPollNotification=1${pollContext}`;
  }

  if (notification.type === "followeeTrustedCitizen") {
    return `/citizens/${notification.entityId}?progressionRole=trustedCitizen`;
  }

  if (notification.type === "followeeCandidate") {
    const sourceUser = notification.contextEntityId ? `&sourceUserId=${notification.contextEntityId}` : "";
    return `/candidates/${notification.entityId}?progressionRole=candidate${sourceUser}`;
  }

  if (notification.type === "followeeOfficial") {
    const sourceUser = notification.contextEntityId ? `&sourceUserId=${notification.contextEntityId}` : "";
    return `/officials/${notification.entityId}?progressionRole=official${sourceUser}`;
  }

  if (
    notification.type === "nearbyEvent" ||
    notification.type === "eventTrending" ||
    notification.type === "eventReminder" ||
    notification.type === "followeeEventRsvp" ||
    notification.type === "eventLive" ||
    notification.type === "eventPostActivity"
  ) {
    return `/events/${notification.entityId}`;
  }

  if (
    notification.type === "messageRequest" ||
    notification.type === "messageThreadUpdate" ||
    notification.type === "messageReplyReceived"
  ) {
    return `/messages/${notification.entityId}`;
  }

  if (notification.type === "organizationAnnouncement") {
    return `/organizations/${notification.entityId}`;
  }

  if (notification.type === "debateRecommended") {
    return notification.contextEntityId ?? "/debates";
  }

  if (notification.type === "watchlistUpdate") {
    return notification.contextEntityId ?? "/profile/updates";
  }

  if (notification.type === "debateChallenge" || notification.type === "debateGroupJoin") {
    return `/debates/${notification.entityId}`;
  }

  if (
    notification.type === "debateUpdate" ||
    notification.type === "debateFollowedUserJoined" ||
    notification.type === "debateCompleted" ||
    notification.type === "debateResolved"
  ) {
    return `/debates/${notification.entityId}`;
  }

  if (notification.type.startsWith("petition")) {
    return `/petitions/${notification.entityId}`;
  }

  if (notification.type === "followeePost") {
    return "/posts";
  }

  if (notification.type === "followeeMajorAction") {
    if (notification.entityId.startsWith("petition_")) {
      return `/petitions/${notification.entityId}`;
    }

    if (notification.entityId.startsWith("poll_")) {
      return "/polls";
    }
  }

  return "/notifications";
}

function getNotificationLinkLabel(notification: NotificationSummary) {
  if (notification.type === "followeeTrustedCitizen") {
    return "View profile";
  }

  if (notification.type === "followeeCandidate") {
    return "View campaign";
  }

  if (notification.type === "followeeOfficial") {
    return "View office";
  }

  if (
    notification.type === "nearbyEvent" ||
    notification.type === "eventTrending" ||
    notification.type === "eventReminder" ||
    notification.type === "followeeEventRsvp" ||
    notification.type === "eventLive" ||
    notification.type === "eventPostActivity"
  ) {
    return "Open event";
  }

  if (
    notification.type === "messageRequest" ||
    notification.type === "messageThreadUpdate" ||
    notification.type === "messageReplyReceived"
  ) {
    return "Open thread";
  }

  if (notification.type === "organizationAnnouncement") {
    return "Open organization";
  }

  if (notification.type === "debateRecommended") {
    return "Open recommendation";
  }

  if (notification.type === "watchlistUpdate") {
    return "Open update";
  }

  if (notification.type === "debateChallenge" || notification.type === "debateGroupJoin") {
    return "Open debate";
  }

  if (
    notification.type === "debateUpdate" ||
    notification.type === "debateFollowedUserJoined" ||
    notification.type === "debateCompleted" ||
    notification.type === "debateResolved"
  ) {
    return "Open debate";
  }

  return "View update";
}

function formatTimestamp(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

export function NotificationList({ notifications, compact = false }: NotificationListProps) {
  if (!notifications.length) {
    return (
      <div className="dd-panel-muted flex items-center gap-3 p-4 text-sm">
        <Bell className="shrink-0 text-[var(--dd-muted)]" size={18} aria-hidden />
        No civic notifications yet.
      </div>
    );
  }

  return (
    <ul className="space-y-2">
      {notifications.map((notification) => (
        <li
          key={notification.id}
          className={"rounded-2xl border border-[var(--dd-border)] [overflow-wrap:anywhere] " +
            (compact ? "p-3 " : "p-4 ") +
            (notification.isRead ? "bg-[var(--dd-panel)]" : "bg-[var(--dd-blue-soft)]")}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold leading-5 text-[var(--dd-text)]">{notification.title}</p>
            {!notification.isRead ? (
              <span className="flex items-center gap-1.5 text-xs font-bold text-[var(--dd-blue)]">
                <span aria-hidden className="size-2 rounded-full bg-current" /> Unread
              </span>
            ) : null}
          </div>
          <p className="mt-1.5 text-sm leading-6 text-[var(--dd-muted)]">{notification.body}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <Link
              href={getNotificationHref(notification)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-md text-sm font-semibold text-[var(--dd-blue)] hover:underline"
            >
              {getNotificationLinkLabel(notification)}<span className="sr-only"> for {notification.title}</span>
              <ArrowRight size={15} aria-hidden />
            </Link>
            <time dateTime={notification.createdAt} className="text-xs text-[var(--dd-muted)]">{formatTimestamp(notification.createdAt)}</time>
            {!notification.isRead && !compact ? (
              <form action={markNotificationReadAction} className="ml-auto">
                <input type="hidden" name="notificationId" value={notification.id} />
                <FormSubmitButton
                  idleLabel="Mark read"
                  pendingLabel="Saving..."
                  className="dd-button-secondary px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-60"
                />
              </form>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
