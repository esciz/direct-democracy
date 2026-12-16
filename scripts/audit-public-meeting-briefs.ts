import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanMeetingText, meetingHighlights } from "@/lib/public-meetings/meeting-brief";
import { getPublicMeetingItems } from "@/lib/public-meetings/public-record-eligibility";
import { civicEventDay } from "@/lib/events/lifecycle";
import type { PublicMeetingItemRecord, PublicMeetingRecord } from "@/lib/public-meetings/types";

// Read-only. Every count has an explicit unit. A link, a file, a readable text
// layer and a useful public explanation are four different observations.
const dir = join(process.cwd(), "data/generated");
const read = <T,>(name: string): T => JSON.parse(readFileSync(join(dir, name + ".json"), "utf8"));
const runtime = process.argv.includes("--runtime");
const meetings = read<(PublicMeetingRecord & { governing_body?: string | null })[]>(runtime ? "events-runtime" : "public-meetings");
const items = read<PublicMeetingItemRecord[]>(runtime ? "public-meeting-items-runtime" : "public-meeting-items");
const publicItems = getPublicMeetingItems(items);
const byMeeting = Map.groupBy(publicItems, item => item.meeting_id);
const today = civicEventDay(new Date())!;
const errors: string[] = [];
const dollars = (value: string) => value.match(/-?\$\s*-?\d+(?:,\d+)*(?:\.\d+)?(?:\s+(?:million|billion|thousand)|[kmb]\b)?/gi) ?? [];
const reports = meetings.filter(m => m.source_method !== "manual_fixture" && m.meeting_category !== "parent_organization").map(meeting => {
  const eligible = byMeeting.get(meeting.id) ?? [];
  const highlights = meetingHighlights(eligible, { agendaUrl: meeting.agenda_url, minutesUrl: meeting.minutes_url, packetUrl: meeting.packet_url });
  for (const { item, brief } of highlights) {
    const source = cleanMeetingText(item.source_text);
    const amounts = new Set(dollars(source));
    if (dollars([brief.summary, brief.detail, ...brief.amounts].join(" ")).some(amount => !amounts.has(amount))) errors.push("amount:" + item.id);
    if (item.source_page != null && (!Number.isSafeInteger(item.source_page) || item.source_page < 1)) errors.push("page:" + item.id);
    if (item.parser_status === "needs_review" || !item.source_url || item.confidence_score < 0.65) errors.push("eligibility:" + item.id);
  }
  return {
    id: meeting.id, body: meeting.governing_body ?? meeting.public_body_id, updated: meeting.updated_at,
    day: meeting.meeting_date ? civicEventDay(meeting.meeting_date) : null, cancelled: meeting.meeting_status === "cancelled",
    linked: !!(meeting.agenda_url || meeting.minutes_url || meeting.packet_url),
    topics: eligible.length, briefs: highlights.length,
    simplified: highlights.filter(x => x.brief.simplified).length,
    withMoney: highlights.filter(x => x.brief.amounts.length).length,
    withPage: highlights.filter(x => x.item.source_page).length,
    withQuestion: highlights.filter(x => x.brief.question).length,
  };
});
function summarize(rows: typeof reports) {
  return {
    meetings: rows.length, withDocumentLink: rows.filter(r => r.linked).length,
    withPublicTopics: rows.filter(r => r.topics).length, withHighlights: rows.filter(r => r.briefs).length,
    linkedWithoutHighlights: rows.filter(r => r.linked && !r.briefs).length,
    topicsWithPage: rows.reduce((n, r) => n + (byMeeting.get(r.id) ?? []).filter(i => i.source_page && i.source_page > 0).length, 0),
    publicTopics: rows.reduce((n,r) => n + r.topics, 0), highlights: rows.reduce((n,r) => n + r.briefs, 0),
    aiAssistedHighlights: rows.reduce((n,r) => n + r.simplified, 0),
    withAmounts: rows.reduce((n,r) => n + r.withMoney, 0), withPage: rows.reduce((n,r) => n + r.withPage, 0),
    withResidentQuestion: rows.reduce((n,r) => n + r.withQuestion, 0),
  };
}
function documentCounts() {
  if (runtime) return undefined;
  const sources = read<{ records: {id: string; sourceUrl: string | null; documentType: string}[] }>("public-meeting-source-documents").records;
  const cache = new Map(read<{ records: {documentId: string; contentHash: string; stableLocalPath: string}[] }>("public-meeting-document-cache-index").records.map(row => [row.documentId, row]));
  const texts = new Map(read<{ records: {documentId: string; sourceContentHash?: string; textCompleteness?: string; extractedTextPath?: string; extractionQuality: string}[] }>("public-meeting-document-text").records.map(row => [row.documentId, row]));
  const linked = sources.filter(row => row.sourceUrl && ["agenda","minutes","packet"].includes(row.documentType));
  const cached = linked.filter(row => {
    const path = cache.get(row.id)?.stableLocalPath;
    return path && existsSync(path);
  });
  const matching = cached.flatMap(row => {
    const text = texts.get(row.id);
    return text?.extractedTextPath && existsSync(text.extractedTextPath) && text.sourceContentHash && text.sourceContentHash === cache.get(row.id)?.contentHash ? [text] : [];
  });
  return { linked: linked.length, cached: cached.length, currentText: matching.length,
    partialText: matching.filter(r => r.textCompleteness === "partial").length,
    completeReadableText: matching.filter(r => r.textCompleteness === "complete" && ["medium", "high"].includes(r.extractionQuality)).length };
}
// Report near-term gaps separately from bodies publishing a year in advance.
// A record timestamp does not establish the date of a successful source check.
const upcoming = reports.filter(row => row.day && row.day >= today && !row.cancelled);
const horizon = new Date(Date.parse(today) + 14 * 86400000).toISOString().slice(0, 10);
const nearTerm = upcoming.filter(row => row.day! < horizon).sort((a,b) => a.day!.localeCompare(b.day!));
console.log(JSON.stringify({ runtime, today, documents: documentCounts(), all: summarize(reports),
  upcoming: summarize(upcoming), next14Days: summarize(nearTerm),
  nearTermGaps: nearTerm.filter(row => !row.briefs).slice(0, 25).map(row => ({
    meeting: row.id, day: row.day, body: row.body, recordUpdatedAt: row.updated,
    gap: !row.linked ? "missing_document_link" : !row.topics ? "no_public_topics" : "no_reliable_highlight",
  })),
  integrityErrors: errors.length, examples: errors.slice(0, 5) }, null, 2));
if (errors.length) process.exitCode = 1;
