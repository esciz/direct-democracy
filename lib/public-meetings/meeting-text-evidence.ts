import { civicEventDay } from "@/lib/events/lifecycle";

/** Detect explicit contradictions, not dates merely mentioned in agenda business. */
export function meetingTextConflict(text: string, meetingDate: string | null, documentType: string): string | null {
  const front = text.slice(0, 1400);
  const header = front.replace(/\s+/g, " ").trim();
  if (/^[\[{]/.test(header) && /"(?:meetingTypeId|documentList|compileOutputType)"\s*:/.test(header)) {
    return "calendar_metadata_not_meeting_text";
  }
  if (/^(?:late material\s*)?(?:written\s+)?(?:public comments?\s*)?from:\s/i.test(header)
    && /\bto:\s/i.test(header) && /\bsubject:\s/i.test(header)) return "correspondence_not_meeting_text";

  // Exclude later agenda items, email dates, prior minutes and attachment dates.
  const notice = front.split(/^\s*\d+[.)](?:\s|$)|\bnotice to the public\b/im)[0];
  // District notices and approved minutes print the date on its own line.
  // Only the header can establish a conflict, never a date in an attachment.
  const district = documentType === "minutes"
    ? notice.match(/^\s*MINUTES OF THE MEETING OF THE\s+CARSON CITY SCHOOL DISTRICT\s+BOARD OF TRUSTEES\s+[A-Za-z]+,\s+([a-z]+) (\d{1,2}), (20\d\d)\b/i)
    : notice.match(/^\s*CARSON CITY SCHOOL DISTRICT\b[\s\S]{0,220}?\s+[A-Za-z]+,\s+([a-z]+) (\d{1,2}), (20\d\d)\s+SCHOOL BOARD MEETING\b/i);
  const date = district ?? (documentType === "minutes"
    ? notice.match(/^\s*minutes of (?:the )?(?:(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day,? )?([A-Z][a-z]+) (\d{1,2}),? (20\d\d)\s+meeting\b/im)
    : notice.match(/^\s*(?:meeting date|day:\s*date|date):\s*(?:time:\s*)?(?:(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day,?\s*)?([A-Z][a-z]+) (\d{1,2}),? (20\d\d)\b(?!\s*(?:time )?posted)/im));
  if (!date || !meetingDate) return null;
  const month = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"].indexOf(date[1].toLowerCase()) + 1;
  const day = civicEventDay(`${date[3]}-${String(month).padStart(2, "0")}-${date[2].padStart(2, "0")}`);
  const meetingDay = civicEventDay(meetingDate);
  return day && meetingDay && day !== meetingDay ? "notice_date_conflicts_with_meeting" : null;
}

/** Text extraction can have blank pages at the start. Only use proven native
 * page boundaries when their count agrees with the independently recorded PDF. */
export function verifiedPdfPageCount(text: string, pages: number | null | undefined): number | null {
  if (!pages || !Number.isSafeInteger(pages) || pages < 1) return null;
  const parts = text.split("\f");
  return parts.length === pages || (parts.length === pages + 1 && !parts[pages].trim()) ? pages : null;
}

/** A proposed action, old minutes in an agenda packet and conditional approval
 * language cannot establish what happened at this meeting. Older imports often
 * lack document_type, so require positive, unambiguous minutes provenance. */
export function isMeetingMinutesSource(
  item: { source_url?: string | null; source_document_type?: string | null },
  meeting?: { agenda_url?: string | null; packet_url?: string | null; minutes_url?: string | null },
): boolean {
  if (!item.source_url || (item.source_document_type && item.source_document_type !== "minutes")) return false;
  try {
    const url = new URL(item.source_url);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return false;
    url.hash = "";
    const same = (value: string | null | undefined) => Boolean(value && value.split("#")[0] === url.href);
    const path = decodeURIComponent(url.pathname);
    const file = path.split("/").at(-1) ?? "";
    const mode = /\/View\.ashx$/i.test(path) ? url.searchParams.get("M")?.toUpperCase() : null;
    if (same(meeting?.agenda_url) || same(meeting?.packet_url)
      || (/\/View\.ashx$/i.test(path) && (mode !== "M" || url.searchParams.getAll("M").length !== 1))
      || /\/AgendaViewer\.php$|\/ViewFile\/Agenda\//i.test(path)
      || /(?:^|[^a-z])(?:agenda|packet)(?:[^a-z]|$)/i.test(file)) return false;
    return item.source_document_type === "minutes" || same(meeting?.minutes_url) || mode === "M"
      || /\/MinutesViewer\.php$|\/ViewFile\/Minutes\//i.test(path)
      || /(?:^|[^a-z])minutes(?:[^a-z]|$)/i.test(file);
  } catch { return false; }
}
