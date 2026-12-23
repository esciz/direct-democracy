import Link from "next/link";

import { buildCalendarHref } from "@/components/domain/civic-event-card";
import { FavoriteToggleControl } from "@/components/domain/favorite-toggle-control";
import { ShareActionMenu } from "@/components/domain/share-action-menu";
import { eventMinutesLinks, formatCivicEventDate, getEventMinutesStatus } from "@/lib/events/lifecycle";
import type { CivicEvent } from "@/lib/events/types";
import { meetingRollCalls } from "@/lib/officials/carson-board";

const sourceLink = "text-sm font-semibold text-cyan-200 hover:underline";

export function MeetingRecord({ event, guestMode }: { event: CivicEvent; guestMode: boolean }) {
  const calls = meetingRollCalls(event);
  const path = "/events/" + event.id;
  const links = [
    { href: event.agendaUrl, label: "Agenda" },
    { href: event.packetUrl, label: "Packet" },
    ...eventMinutesLinks(event).map(link => ({ ...link, label: link.label === "Open minutes" ? "Minutes" : link.label })),
    { href: calls[0]?.source.split("#")[0], label: "Minutes" },
    { href: event.videoUrl, label: event.additionalVideoUrl ? "First recording" : "Recording" },
    { href: event.additionalVideoUrl, label: "Second recording" },
    { href: event.virtualUrl, label: "Online access" },
    { href: event.hostCalendarUrl, label: "Host calendar" },
    { href: buildCalendarHref(event), label: "Add to calendar" },
  ].filter((link, i, list) => link.href && list.findIndex(item => item.href === link.href) === i);
  const summary = event.meetingSummary ?? event.summary;
  const location = [...new Set([event.locationName, event.address].filter(Boolean))].join(" · ");
  const metadata = [
    ["Public body", event.hostName],
    ["Location", location],
    ["Source", event.sourceProviderLabel],
    ["Record updated", event.lastFetchedAt && formatCivicEventDate(event.lastFetchedAt, true)],
    ["Topics", event.relatedIssueLabels.join(", ")],
  ].filter(([, value]) => value);
  return (
    <section className="dd-panel-muted divide-y divide-white/10 rounded-2xl px-4 sm:px-6" aria-label="Meeting record">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {links.map(({ href, label }) => href && (
            <a key={href} data-meeting-source={["Online access", "Add to calendar"].includes(label) ? undefined : "true"} href={href} className={sourceLink + " inline-flex min-h-9 items-center"} target="_blank" rel="noreferrer">{label} ↗</a>
          ))}
          {!links.length && <span className="text-sm text-slate-400">Check the official source for meeting documents.</span>}
        </div>
        <div className="flex gap-2">
          <FavoriteToggleControl targetType="event" targetId={event.id} />
          <ShareActionMenu target={{ entityType: "event", entityId: event.id, title: event.title, href: path,
            summary: event.description, issueTag: event.relatedIssueLabels[0] ?? null }} returnPath={path} guestMode={guestMode} iconOnly />
        </div>
      </div>
      {calls.length > 0 && (
        <details id="recorded-votes" className="scroll-mt-28">
          <summary className="cursor-pointer py-4 font-semibold text-slate-100">How the board voted · {calls.length} {calls.length === 1 ? "motion" : "motions"}</summary>
          <div className="grid gap-3 pb-4 md:grid-cols-2">
            {calls.map(call => (
              <article key={call.id} className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                <div className="flex flex-wrap justify-between gap-2 text-sm font-semibold text-cyan-200">
                  <span>Item {call.item} · {call.tally}</span>
                  <a data-meeting-source="true" href={call.source} target="_blank" rel="noreferrer" className={sourceLink}>Minutes · p. {call.page} ↗</a>
                </div>
                <h3 className="mt-2 font-semibold text-slate-100">{call.title}</h3>
                <ul className="mt-3 divide-y divide-white/10 text-sm">
                  {call.votes.map(({ member, choice, role }) => (
                    <li key={member.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <Link href={"/officials/" + member.id + "#official-actions"} prefetch={false} className="font-medium text-cyan-200 hover:underline">{member.name}</Link>
                      <span className="text-slate-200">{role && role + " · "}{choice}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </details>
      )}
      <details id="meeting-details">
        <summary className="cursor-pointer py-4 text-sm font-semibold text-slate-200">Meeting details &amp; sources</summary>
        <div className="space-y-3 pb-5 text-sm leading-6 text-slate-300">
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            {metadata.map(([label, value]) => (
              <div key={label}><dt className="text-xs font-medium text-slate-400">{label}</dt><dd>{value}</dd></div>
            ))}
          </dl>
          {event.meetingTimeNote && <p>{event.meetingTimeNote}</p>}
          {!calls.length && <p>{getEventMinutesStatus(event).description}</p>}
          {summary && !/^Meeting listed by its official public body\./i.test(summary) && <p>{summary}</p>}
          {event.companionRecordId && (
            <Link href={"/events/" + event.companionRecordId} className={sourceLink}>
              {event.listedWithId ? "Open combined meeting listing" : "View the other source record"}
            </Link>
          )}
        </div>
      </details>
    </section>
  );
}
