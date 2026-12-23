import {axonAgenda} from "@/lib/meeting-watch/evidence";
import { meetingCitation, meetingDocumentKind, meetingHighlights, type MeetingBrief } from "@/lib/public-meetings/meeting-brief";
import type { PublicMeetingItemRecord } from "@/lib/public-meetings/types";
import type { CivicEvent } from "@/lib/events/types";

function Source({ item, event }: { item: PublicMeetingItemRecord; event: CivicEvent }) {
  const href = meetingCitation(item);
  if (!href) return null;
  const kind = meetingDocumentKind(item, event);
  const name = kind === "minutes" ? "minutes" : kind === "agenda" ? "agenda" : kind === "board_packet" ? "packet" : "source";
  return (
    <a href={href} data-meeting-source="true" target="_blank" rel="noreferrer" className="text-sm font-semibold text-cyan-200 underline decoration-cyan-200/30 underline-offset-4 hover:text-white">
      Open {name}{item.source_page && item.source_page > 0 ? ` · p. ${item.source_page}` : ""}<span aria-hidden="true"> ↗</span>
    </a>
  );
}

export function SupportingDocuments({ item, event }: { item: PublicMeetingItemRecord; event: CivicEvent }) {
  const reference = item.meeting_id === event.id && item.source_url === event.agendaUrl && item.source_document_type === "agenda"
    ? event.fiscalPages?.find(p => p.id === item.id && p.agendaHash === item.source_document_hash) : undefined;
  const packetLink = (page: number) => event.packetUrl && meetingCitation({ source_url: event.packetUrl, source_page: page });
  const fiscal = reference && packetLink(reference.page);
  if (!item.supporting_documents?.length && !fiscal) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-3 text-sm font-semibold text-cyan-200">
      {fiscal && <a href={fiscal} data-meeting-source="true" target="_blank" rel="noreferrer" className="underline underline-offset-4">
        Staff fiscal impact · p. {reference.page} <span aria-hidden="true">↗</span>
      </a>}
      {fiscal && reference.related?.map(({ label, page }) => {
        const link = packetLink(page);
        return link && <a key={page} href={link} data-meeting-source="true" target="_blank" rel="noreferrer" className="underline underline-offset-4">
          {label} · p. {page} <span aria-hidden="true">↗</span>
        </a>;
      })}
      {item.supporting_documents?.map(({ url, label }, index) =>
        <a key={url} href={url} data-meeting-source="true" target="_blank" rel="noreferrer" className="underline underline-offset-4">
          {label}{item.supporting_documents!.length > 1 ? " " + (index + 1) : ""} <span aria-hidden="true">↗</span>
        </a>)}
    </div>
  );
}

export function BriefContext({ brief }: { brief: MeetingBrief }) {
  const showAmounts = brief.amounts.length > 1 || brief.amounts.some(amount =>
    !brief.summary.includes(brief.simplified ? amount.slice(amount.indexOf("$")) :
      amount.replace(/^(?:total )?(?:amount )?not[- ]to[- ]exceed(?: amount of)? /i, "up to ")));
  return (
    <>
      {brief.detail && <p className="mt-2 text-sm leading-6 text-slate-300">{brief.detail}</p>}
      {showAmounts && (
        <div className="mt-3">
          <p className="text-xs font-semibold text-slate-400">Amounts in the document</p>
          <ul className="mt-1 space-y-1 text-sm font-medium tabular-nums text-slate-100">
            {brief.amounts.map((amount, i) => (
              <li key={amount}>
                {brief.amountRoles?.[i] && brief.amountRoles[i] !== "Amount cited" && (
                  <span className="mr-1 font-normal text-slate-300">{brief.amountRoles[i]} ·</span>
                )}
                {amount}
              </li>
            ))}
          </ul>
        </div>
      )}
      {brief.costNote && (!brief.simplified || showAmounts) && <p className="mt-2 text-sm leading-6 text-slate-300">{brief.costNote}</p>}
      {brief.question && <p className="mt-3 text-sm leading-6 text-slate-300"><span className="font-semibold text-cyan-200">Worth asking</span> · {brief.question}</p>}
    </>
  );
}

export function TopicHeading({ brief }: { brief: MeetingBrief }) {
  return (
    <>
      {brief.headline !== brief.category && <h3 className="mt-3 text-lg font-semibold leading-6 text-slate-100">{brief.headline}</h3>}
      <p className="mt-2 text-sm leading-6 text-slate-200">{brief.summary}</p>
      <BriefContext brief={brief} />
    </>
  );
}

export function MeetingBriefPanel({ items, event }: { items: PublicMeetingItemRecord[]; event: CivicEvent }) {
  if (!event.meetingRecordId) return null;
  const highlights = meetingHighlights(items, event).slice(0, 3);
  const publicAgenda=event.id===axonAgenda.eventId?axonAgenda:null;
  const hasDocument = Boolean(event.agendaUrl || event.minutesUrl || event.minutesDocuments?.length || event.packetUrl);
  return (
    <section aria-labelledby="brief-heading" className="dd-panel scroll-mt-28 rounded-[1.75rem] p-5 sm:p-6" id="meeting-brief">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="brief-heading" className="text-xl font-semibold text-slate-100">Meeting brief</h2>
        {items.length > 0 && <a href="#meeting-topics" className="text-sm font-semibold text-cyan-200 hover:underline">All {items.length} {items.length === 1 ? "topic" : "topics"} ↓</a>}
      </div>
      {highlights.length ? (
        <>
          <p className="mt-2 text-sm leading-6 text-slate-400">{highlights.some(h => h.brief.simplified) ? "AI-assisted summaries from the meeting documents." : "Highlights from the meeting documents."} Check the minutes for decisions and votes.</p>
          <div className={`mt-4 grid gap-4 ${highlights.length === 3 ? "lg:grid-cols-3" : highlights.length === 2 ? "md:grid-cols-2" : "max-w-3xl"}`}>
            {highlights.map(({ item, brief }) => (
              <article key={item.id} className="flex min-w-0 flex-col rounded-2xl border border-white/10 bg-white/[0.035] p-4 [overflow-wrap:anywhere]">
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-cyan-200">
                  <span className="rounded-full bg-cyan-400/10 px-2.5 py-1">{brief.category}</span>
                  <span className="text-slate-300">{brief.label}</span>
                  {item.item_number && <span className="rounded-full bg-white/5 px-2 py-1 text-slate-300">Item {item.item_number}</span>}
                </div>
                <TopicHeading brief={brief} />
                <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-5">
                  <a href={`#${item.id}`} className="text-sm font-semibold text-slate-200 hover:underline">See item ↓</a>
                  <Source item={item} event={event} />
                </div>
                <SupportingDocuments item={item} event={event} />
              </article>
            ))}
          </div>
        </>
      ) : (
        <p className="mt-2 text-sm leading-6 text-slate-300">
          {items.length
            ? "The available excerpts are too limited for a reliable highlight. You can still read them below."
            : publicAgenda
              ? <>The county’s public comment portal lists the proposed actions. Check the minutes separately for votes.{" "}
                <a className="font-semibold underline" href={publicAgenda.url} data-meeting-source="true" target="_blank" rel="noreferrer">Official agenda ↗</a>{" · "}
                <a className="font-semibold underline" href={publicAgenda.item} data-meeting-source="true" target="_blank" rel="noreferrer">Axon amendment, item 9 ↗</a></>
            : hasDocument
              ? "We found a document link but don’t have a reliable item summary yet. Open the original to check what’s listed."
              : "We don’t have an agenda or minutes for this meeting yet. Check the host’s calendar for updates."}
        </p>
      )}
    </section>
  );
}
