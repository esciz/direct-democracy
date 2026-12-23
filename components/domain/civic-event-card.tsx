import Link from "next/link";
import { Clock3, ExternalLink } from "lucide-react";

import { FavoriteToggleControl } from "@/components/domain/favorite-toggle-control";
import { IssueTag } from "@/components/domain/issue-tag";
import { ShareActionMenu } from "@/components/domain/share-action-menu";
import { CivicDetails } from "@/components/ui/civic-details";
import { FormSubmitButton } from "@/components/ui/form-submit-button";
import { highLevelSummary, plainLanguageTitle } from "@/lib/civic/plain-language";
import { getCivicEventStatusLabel, getCivicEventTypeLabel } from "@/lib/events/civic-events";
import { updateEventRsvp } from "@/lib/community/event-participation-actions";
import type { CivicEvent } from "@/lib/events/types";
import { formatCivicEventDate, getEventMinutesStatus } from "@/lib/events/lifecycle";

type CivicEventCardProps = {
  event: CivicEvent;
  returnPath?: string;
  showQuickRsvp?: boolean;
  guestMode?: boolean;
};

export function buildCalendarHref(event: CivicEvent) {
  if (!event.startsAt || event.status !== "upcoming") return null;
  const start = new Date(event.startsAt);
  const end = new Date(event.endsAt ?? event.startsAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  const format = (date: Date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(event.startsAt);
  const nextDay = new Date(start.getTime() + 86_400_000);
  const dates = isDateOnly ? `${event.startsAt.replace(/-/g, "")}/${nextDay.toISOString().slice(0, 10).replace(/-/g, "")}` : `${format(start)}/${format(end)}`;
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title,
    dates,
    details: [event.description, !event.endsAt ? "End time has not been confirmed. Check the official source before attending." : null, event.sourceUrl ? `Source: ${event.sourceUrl}` : null].filter(Boolean).join("\n\n"),
    location: event.locationName ?? event.address ?? event.virtualUrl ?? "",
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function SourceLink({ href, label, meeting = true }: { meeting?: boolean; href: string | null; label: string }) {
  if (!href) return null;
  return (
    <Link href={href} data-meeting-source={meeting && label !== "Online access" ? "true" : undefined} target="_blank" rel="noreferrer" className="dd-button-secondary inline-flex min-h-9 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold">
      {label} <ExternalLink aria-hidden size={13} />
    </Link>
  );
}

function formatMode(mode: CivicEvent["eventMode"]) {
  if (mode === "virtual") return "Virtual";
  if (mode === "in_person") return "In-person";
  if (mode === "hybrid") return "Hybrid";
  return "Format pending";
}

export function CivicEventCard({ event, returnPath, showQuickRsvp = false, guestMode = false }: CivicEventCardProps) {
  const eventHref = `/events/${event.id}`;
  const resolvedReturnPath = returnPath ?? eventHref;
  const typeLabel = event.parentOrganizationEvent ? "PTA / PTO meeting" : getCivicEventTypeLabel(event.eventType);
  const isCalendarSource = event.sourceProvider === "public_meeting_source_registry";
  const statusLabel = isCalendarSource ? "Official calendar" : getCivicEventStatusLabel(event.status);
  const minutesStatus = getEventMinutesStatus(event);
  const calendarHref = buildCalendarHref(event);
  const canRsvp = event.status === "upcoming" && !event.isOfficialMeeting && Boolean(event.communityEventId);
  const isAttending = event.viewerStatus === "attending" || event.viewerStatus === "confirmed";
  const displayTitle = event.isOfficialMeeting ? plainLanguageTitle(event.title) : event.title;
  const displaySummary = event.createdFromMeetingRecord ? event.description : highLevelSummary(event.description, "Open the event for the latest public information.");

  return (
    <article className="dd-panel min-w-0 rounded-3xl p-4 [overflow-wrap:anywhere] sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <div className="flex flex-wrap items-center gap-2">
            <span className="dd-kicker">
              {typeLabel}
            </span>
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${event.status === "cancelled" || event.status === "postponed" ? "bg-[var(--dd-amber-soft)] text-[var(--dd-amber)]" : event.status === "completed" || event.status === "undated" ? "dd-chip" : "bg-[var(--dd-teal-soft)] text-[var(--dd-teal)]"}`}>
              {statusLabel}
            </span>
          </div>
          {event.relatedIssueLabels.length ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {event.relatedIssueLabels.slice(0, 3).map((issue) => (
                <IssueTag key={`${event.id}-${issue}`} label={issue} />
              ))}
            </div>
          ) : null}
          <h3 className="mt-2 text-xl font-bold tracking-tight">
            <Link href={eventHref} className="hover:text-[var(--dd-blue)] hover:underline">
              {displayTitle}
            </Link>
          </h3>
          <p className="mt-2 flex items-center gap-2 text-sm font-semibold text-[var(--dd-blue)]">
            <Clock3 size={16} className="shrink-0" aria-hidden />{isCalendarSource ? "Open the host’s published schedule" : formatCivicEventDate(event.startsAt)}{event.distanceLabel ? ` · ${event.distanceLabel}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <FavoriteToggleControl targetType="event" targetId={event.id} />
          <ShareActionMenu
            target={{
              entityType: "event",
              entityId: event.id,
              title: event.title,
              href: eventHref,
              summary: event.description,
              issueTag: event.relatedIssueLabels[0] ?? null,
            }}
            returnPath={resolvedReturnPath}
            guestMode={guestMode}
            iconOnly
          />
        </div>
      </div>

      <p className="mt-3 text-sm leading-6 text-[var(--dd-muted)]">{displaySummary}</p>

      {event.isOfficialMeeting && !event.parentOrganizationEvent ? (
        <div className="mt-3 space-y-1 text-sm leading-6 text-[var(--dd-muted)]">
          <p><span className="font-semibold text-[var(--dd-text)]">Public body:</span> {event.hostName}</p>
          {!isCalendarSource && event.status === "upcoming" ? (
            <p><span className="font-semibold text-[var(--dd-text)]">Where:</span> {event.locationName ?? event.address ?? (event.virtualUrl ? "See online access details" : "Confirm location with the host")}</p>
          ) : null}
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        <Link href={eventHref} className="dd-button-primary inline-flex min-h-11 items-center rounded-xl px-4 py-2.5 text-sm font-semibold">
          {isCalendarSource ? "View calendar source" : event.isOfficialMeeting ? (event.status === "completed" ? "Review meeting" : "View meeting") : (event.status === "completed" ? "Review event" : "View event")}
        </Link>
        {event.isOfficialMeeting && !event.parentOrganizationEvent && event.status !== "completed" ? (
          <Link href={`${eventHref}#participate`} className="dd-button-secondary inline-flex min-h-11 items-center rounded-xl px-4 py-2.5 text-sm font-semibold">
            How to participate
          </Link>
        ) : null}
      </div>

      {event.isOfficialMeeting ? (
        <div className="dd-panel-muted mt-4 rounded-2xl p-4 text-sm leading-6 text-[var(--dd-muted)]">
          <p className="font-bold text-[var(--dd-text)]">{minutesStatus.label}</p>
          <p className="mt-1">{minutesStatus.description}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <SourceLink href={event.hostCalendarUrl ?? event.sourceUrl} label={isCalendarSource ? "Official calendar / archive" : "Confirm with host"} />
            {!isCalendarSource ? <SourceLink href={event.agendaUrl} label="Agenda" /> : null}
            {!isCalendarSource ? <SourceLink href={event.minutesUrl} label="Minutes source" /> : null}
            {calendarHref ? <Link href={calendarHref} target="_blank" rel="noreferrer" className="dd-button-secondary inline-flex min-h-9 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold">Add to calendar</Link> : null}
          </div>
        </div>
      ) : null}

      {showQuickRsvp && canRsvp && !guestMode ? (
        <div className="mt-4 flex flex-wrap gap-3">
          <form action={updateEventRsvp}>
            <input type="hidden" name="eventId" value={event.communityEventId ?? event.id} />
            <input type="hidden" name="status" value="attending" />
            <input type="hidden" name="returnPath" value={resolvedReturnPath} />
            <FormSubmitButton
              idleLabel={event.viewerStatus === "confirmed" ? "Confirmed" : isAttending ? "Attending" : "Attend"}
              pendingLabel="Saving..."
              className={
                isAttending
                  ? "dd-button-primary inline-flex min-h-11 items-center rounded-xl px-4 py-2.5 text-sm font-semibold"
                  : "dd-button-secondary inline-flex min-h-11 items-center rounded-xl px-4 py-2.5 text-sm font-semibold"
              }
            />
          </form>
          <form action={updateEventRsvp}>
            <input type="hidden" name="eventId" value={event.communityEventId ?? event.id} />
            <input type="hidden" name="status" value="maybe" />
            <input type="hidden" name="returnPath" value={resolvedReturnPath} />
            <FormSubmitButton
              idleLabel="Maybe"
              pendingLabel="Saving..."
              className={
                event.viewerStatus === "maybe"
                  ? "dd-button-primary inline-flex min-h-11 items-center rounded-xl px-4 py-2.5 text-sm font-semibold"
                  : "dd-button-secondary inline-flex min-h-11 items-center rounded-xl px-4 py-2.5 text-sm font-semibold"
              }
            />
          </form>
        </div>
      ) : null}

      <CivicDetails>
        <div className="grid gap-2 sm:grid-cols-2">
          <p><span className="font-semibold text-[var(--dd-text)]">Host:</span> {event.hostName}</p>
          <p><span className="font-semibold text-[var(--dd-text)]">Location:</span> {event.locationName ?? event.address ?? (event.virtualUrl ? "Virtual" : "Location pending")}</p>
          <p><span className="font-semibold text-[var(--dd-text)]">Format:</span> {formatMode(event.eventMode)}</p>
          <p><span className="font-semibold text-[var(--dd-text)]">Community:</span> {event.jurisdiction}</p>
          {displayTitle !== event.title ? <p className="sm:col-span-2"><span className="font-semibold text-[var(--dd-text)]">Official title:</span> {event.title}</p> : null}
          {event.relatedEntityLabels.length ? <p className="sm:col-span-2"><span className="font-semibold text-[var(--dd-text)]">Linked:</span> {event.relatedEntityLabels.join(", ")}</p> : null}
          {event.relatedIssueLabels.length ? <p className="sm:col-span-2"><span className="font-semibold text-[var(--dd-text)]">Issues:</span> {event.relatedIssueLabels.join(", ")}</p> : null}
          {typeof event.attendanceCount === "number" && !event.isOfficialMeeting ? <p>{event.attendanceCount} attending · {event.confirmedCount} confirmed</p> : null}
          {event.lastFetchedAt ? <p className="sm:col-span-2">Record updated: {formatCivicEventDate(event.lastFetchedAt, true)} · Confirm schedule changes with the host.</p> : null}
          <p className="sm:col-span-2">Source: {event.sourceProviderLabel}{event.momentumLabel ? ` · ${event.momentumLabel}` : ""}</p>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <SourceLink meeting={event.isOfficialMeeting} href={event.agendaUrl} label={event.status === "completed" ? "Agenda" : "Agenda / packet"} />
          <SourceLink meeting={event.isOfficialMeeting} href={event.packetUrl} label="Packet" />
          <SourceLink meeting={event.isOfficialMeeting} href={event.minutesUrl} label="Minutes" />
          <SourceLink meeting={event.isOfficialMeeting} href={event.virtualUrl} label="Online access" />
          <SourceLink meeting={event.isOfficialMeeting} href={event.videoUrl} label="Video source" />
          <SourceLink meeting={event.isOfficialMeeting} href={event.sourceUrl} label="Official source" />
          {!event.isOfficialMeeting && calendarHref ? <Link href={calendarHref} target="_blank" rel="noreferrer" className="dd-button-secondary inline-flex min-h-9 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold">Add to calendar</Link> : null}
        </div>
      </CivicDetails>
    </article>
  );
}
