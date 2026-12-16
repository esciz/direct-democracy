import { civicEventDay } from "./lifecycle";
import type { CivicEvent } from "./types";
import type { PublicMeetingRecord as Meeting } from "@/lib/public-meetings/types";

// The full archive may be newer than the presentation snapshot. Never apply
// an old pairing when either record has changed or an extra session appeared.
export function withListingEvidence(full: Meeting[], runtime: Meeting[]) {
  if (!full.length) return runtime;
  const original = new Map(full.map(m => [m.id, m]));
  const published = new Map(runtime.map(m => [m.id, m]));
  const same = (id: string) => {
    const before = published.get(id), live = original.get(id);
    return before && live && (["public_body_id", "meeting_date", "meeting_status", "meeting_time_known", "title",
      "agenda_url", "packet_url", "minutes_url", "video_url", "updated_at"] as const).every(k => before[k] === live[k]);
  };
  return full.map(m => {
    const publishedRecord = published.get(m.id);
    const docs = publishedRecord?.minutes_documents;
    const pages = publishedRecord?.fiscal_pages;
    if ((docs?.length || pages?.length) && same(m.id) && JSON.stringify(m.source_urls) === JSON.stringify(publishedRecord?.source_urls))
      m = { ...m, minutes_documents: docs, fiscal_pages: pages };
    const pair = publishedRecord?.listing_match;
    if (!pair || !same(m.id) || !same(pair.primaryId)) return m;
    const primary = original.get(pair.primaryId)!;
    const day = civicEventDay(m.meeting_date!);
    if (full.some(o => o.id !== m.id && o.id !== primary.id && [m.public_body_id, primary.public_body_id].includes(o.public_body_id)
      && o.meeting_date && civicEventDay(o.meeting_date) === day)) return m;
    return { ...m, listing_match: pair };
  });
}

export function linkCarsonListings(events: CivicEvent[], records: Meeting[]) {
  const indexed = new Map(events.map(e => [e.id, e]));
  const links = new Map<string, CivicEvent>();
  for (const row of records) {
    const pair = row.listing_match;
    if (!pair) continue;
    const primary = indexed.get(pair.primaryId), other = indexed.get(row.id);
    if (!primary || !other || primary === other || primary.status !== other.status ||
        !primary.startsAt || !other.startsAt || civicEventDay(primary.startsAt) !== civicEventDay(other.startsAt)) continue;
    const school = pair.kind === "school_notice";
    const shortAgenda = school ? [primary, other].find(e => e.agendaUrl?.startsWith("https://carsoncity.granicus.com/"))?.agendaUrl : null;
    const sources = {
      minutesUrl: primary.minutesUrl ?? other.minutesUrl, videoUrl: primary.videoUrl ?? other.videoUrl,
      packetUrl: primary.packetUrl ?? other.packetUrl, agendaUrl: shortAgenda ?? primary.agendaUrl ?? other.agendaUrl,
    };
    links.set(primary.id, {
      ...primary, ...sources, companionRecordId: other.id,
      additionalVideoUrl: pair.kind === "recordings" ? other.videoUrl : null,
      startsAt: pair.noticeStart ?? primary.startsAt, meetingTimeNote: pair.timeNote,
      searchText: [primary.searchText, other.title, other.searchText].filter(Boolean).join(" "),
    });
    links.set(other.id, { ...other, listedWithId: primary.id, companionRecordId: primary.id });
  }
  return events.map(e => links.get(e.id) ?? e);
}

// Apply after filters so a source-specific result is never lost. A direct
// event lookup still returns the original record and its participation history.
export function distinctBrowseListings(events: CivicEvent[]) {
  const visible = new Set(events.map(e => e.id));
  return events.filter(e => !e.listedWithId || !visible.has(e.listedWithId));
}
