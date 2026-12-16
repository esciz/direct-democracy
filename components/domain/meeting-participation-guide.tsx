import Link from "next/link";

import { formatCivicEventDate } from "@/lib/events/lifecycle";
import type { CivicEvent } from "@/lib/events/types";

export function MeetingParticipationGuide({ event }: { event: CivicEvent }) {
  const calendarUrl = event.hostCalendarUrl ?? event.sourceUrl;
  const isCalendar = event.sourceProvider === "public_meeting_source_registry";
  const isPast = event.status === "completed";
  const scheduleChanged = event.status === "cancelled" || event.status === "postponed";
  const hasUpcomingDate = !isCalendar && event.status === "upcoming" && Boolean(event.startsAt);
  const location = [event.locationName, event.address].filter(Boolean);
  const locationLabel = [...new Set(location)].join(" · ");

  return (
    <section id="participate" aria-labelledby="participation-heading" className="dd-panel scroll-mt-48 rounded-[1.75rem] p-6 sm:p-8">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-cyan-200">Your next step</p>
      <h2 id="participation-heading" className="mt-2 text-2xl font-semibold text-slate-50">
        {isPast ? "Follow up on this meeting" : "How to take part"}
      </h2>
      <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-400">
        {isPast
          ? "Review the published record, then check the body’s calendar for the next chance to participate. A past date alone does not confirm that a meeting took place."
          : scheduleChanged
            ? "This meeting is marked cancelled or postponed. Check the official notice for a replacement date before making plans."
            : isCalendar || !event.startsAt
              ? "Start with this body’s official calendar. A meeting date has not been confirmed here; the host may have published one."
              : "Start with one agenda item you care about. Use the host’s published instructions to attend, watch, or share a comment."}
      </p>

      <div className="mt-6 grid gap-5 md:grid-cols-3">
        <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
          <h3 className="font-semibold text-slate-100">1. {isPast ? "Read the record" : "Find your agenda item"}</h3>
          <p className="mt-2 text-sm leading-6 text-slate-400">
            {isPast
              ? "Look for the item number and any recorded action in the minutes. An agenda describes planned business; it does not establish the outcome."
              : "Open the agenda and note the item number. Read the proposal and supporting documents to understand what the body will consider."}
          </p>
          {isPast && event.minutesUrl ? (
            <a href={event.minutesUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-cyan-200 underline underline-offset-4">Read minutes</a>
          ) : event.agendaUrl ? (
            <a href={event.agendaUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-cyan-200 underline underline-offset-4">Read agenda</a>
          ) : (
            <p className="mt-3 text-sm text-amber-200">{isPast ? "Minutes are not linked here yet. Check with the host." : "Agenda not linked here yet. Check the official calendar."}</p>
          )}
        </div>

        <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
          <h3 className="font-semibold text-slate-100">2. {isPast ? "Find the next meeting" : "Check when and where"}</h3>
          {hasUpcomingDate ? <p className="mt-2 text-sm font-medium leading-6 text-slate-200">{formatCivicEventDate(event.startsAt)}</p> : null}
          <p className="mt-2 text-sm leading-6 text-slate-400">
            {hasUpcomingDate
              ? locationLabel || "Meeting location is not published here. Check the agenda or contact the host."
              : "Check the host’s current calendar for the next published date, location, and any schedule changes."}
          </p>
          {hasUpcomingDate && event.virtualUrl ? (
            <a href={event.virtualUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-cyan-200 underline underline-offset-4">Open online access details</a>
          ) : hasUpcomingDate ? <p className="mt-2 text-sm leading-6 text-slate-400">Live online access is not confirmed here. A recording link may only show past meetings.</p> : null}
          {calendarUrl ? (
            <a href={calendarUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-cyan-200 underline underline-offset-4">Check with the host</a>
          ) : <p className="mt-3 text-sm text-amber-200">An official calendar link is not available for this record.</p>}
        </div>

        <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
          <h3 className="font-semibold text-slate-100">3. Prepare to participate</h3>
          <p className="mt-2 text-sm leading-6 text-slate-400">
            Check the current agenda for speaker sign-up, time limits, written comment options, and deadlines. Ask the host about accessibility or language support if you need it.
          </p>
          <p className="mt-3 text-sm leading-6 text-amber-200">Meeting-specific comment rules and deadlines have not been confirmed in this guide.</p>
          <p className="mt-3 text-sm leading-6 text-slate-400">Prepare a short comment: identify the item, explain how it affects you, and state the action you want the body to consider.</p>
        </div>
      </div>

      <p className="mt-5 text-sm leading-6 text-slate-400">
        You can read these public records without a Direct Democracy account. In-app votes express community views; public comments must go through the government body’s own accepted channels.
      </p>
      <Link href={`/events?${new URLSearchParams({ source: "official", ...(event.communityId ? { communityId: event.communityId } : {}) })}`} className="dd-button-secondary mt-4 inline-flex min-h-11 items-center rounded-full px-4 py-2 text-sm font-semibold">
        Find another meeting
      </Link>
    </section>
  );
}
