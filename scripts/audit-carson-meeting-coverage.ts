import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { civicEventDay } from "../lib/events/lifecycle";
import { describeMeetingItem, meetingHighlights } from "../lib/public-meetings/meeting-brief";
import { getPublicMeetingItems } from "../lib/public-meetings/public-record-eligibility";
import type { PublicBodyRecord, PublicMeetingItemRecord, PublicMeetingRecord } from "../lib/public-meetings/types";
import { carsonDocumentReadiness, carsonEvidenceHash, type CarsonCache, type CarsonDocument, type CarsonText } from "./lib/carson-document-readiness";
import { withListingEvidence } from "../lib/events/carson-listings";
import { expectedBodies, groupProceedings, inspectProceedings } from "./lib/carson-proceedings";
import { viewerQuarantine } from "../lib/public-meetings/verified-viewer";
import { createHash } from "node:crypto";

async function main() {
  const root = process.cwd();
  const dir = path.join(root, "data/generated");
  const read = <T,>(name: string): T => JSON.parse(readFileSync(path.join(dir, name + ".json"), "utf8"));
  const today = civicEventDay(new Date())!;
  const since = process.argv.find(arg => arg.startsWith("--since="))?.slice(8) ?? today.slice(0, 4) + "-01-01";
  if (!/^20\d\d-\d{2}-\d{2}$/.test(since) || civicEventDay(since) !== since) throw new Error("--since must be a valid YYYY-MM-DD date");
  const through = process.argv.find(arg => arg.startsWith("--through="))?.slice(10) ?? (since.slice(0, 4) > today.slice(0, 4) ? since : today).slice(0, 4) + "-12-31";
  if (civicEventDay(through) !== through || through < since) throw new Error("--through must be a date on or after --since");
  const bodies = read<PublicBodyRecord[]>("public-meeting-bodies");
  const pilotBody = (body: PublicBodyRecord) => {
    if (!["carson-city-school-district", "carson-city-board-of-supervisors"].includes(body.seed_source_id)) return null;
    if (body.seed_source_id === "carson-city-school-district" || /^Carson City School Board\b/i.test(body.name)) return "School Board";
    if (/^Board of Supervisors\b/i.test(body.name)) return "Supervisors";
    if (/^(?:(?:Growth Management|Growth Management Commission) and )?Planning Commission\b/i.test(body.name)) return "Planning Commission";
    return null;
  };
  const selectedBodies = new Map(bodies.flatMap(body => pilotBody(body) ? [[body.id, pilotBody(body)!] as const] : []));
  const allRecords = withListingEvidence(read<PublicMeetingRecord[]>("public-meetings"), read<PublicMeetingRecord[]>("events-runtime"));
  const meetings = allRecords.filter(m => selectedBodies.has(m.public_body_id)
    && m.source_method !== "manual_fixture" && m.meeting_date && civicEventDay(m.meeting_date)! >= since && civicEventDay(m.meeting_date)! <= through);
  const sources = Map.groupBy(read<{ records: CarsonDocument[] }>("public-meeting-source-documents").records.filter(d => ["agenda", "packet", "minutes"].includes(d.documentType)), d => d.meetingId);
  const caches = new Map(read<{ records: CarsonCache[] }>("public-meeting-document-cache-index").records.map(d => [d.documentId, d]));
  const texts = new Map(read<{ records: CarsonText[] }>("public-meeting-document-text").records.map(d => [d.documentId, d]));
  const items = Map.groupBy(getPublicMeetingItems(read<PublicMeetingItemRecord[]>("public-meeting-items")), item => item.meeting_id);
  const files = new Map<string, { sha256: string; text?: string } | null>();
  // Stream large packets instead of retaining the entire PDF corpus in memory.
  for (const m of meetings) for (const d of sources.get(m.id) ?? []) {
    for (const file of [caches.get(d.id)?.stableLocalPath, texts.get(d.id)?.extractedTextPath]) {
      if (!file || files.has(file)) continue;
      const absolute = path.resolve(root, file);
      if (!existsSync(absolute)) { files.set(file, null); continue; }
      if (file.endsWith(".txt")) {
        const bytes = readFileSync(absolute); files.set(file, { sha256: carsonEvidenceHash(bytes), text: bytes.toString("utf8") });
      } else {
        const digest = createHash("sha256");
        for await (const chunk of createReadStream(absolute)) digest.update(chunk);
        files.set(file, { sha256: digest.digest("hex") });
      }
    }
  }
  const held = new Set(read<{ pendingReview: { sourceUrl: string }[] }>("public-meeting-document-association-review-candidates")
    .pendingReview.map(r => r.sourceUrl));
  const quarantine = viewerQuarantine();
  const rows = meetings.map(m => {
    const documents = (sources.get(m.id) ?? []).map(d => carsonDocumentReadiness(d, m, caches.get(d.id), texts.get(d.id), file => files.get(file) ?? null));
    const records = (sources.get(m.id) ?? []).flatMap((d, index) => {
      if (d.documentType !== "minutes") return [];
      const source = documents[index], text = texts.get(d.id);
      const scope = inspectProceedings(m, d, caches.get(d.id), text,
        source.currentText && source.gaps.every(gap => gap === "partial_text"),
        files.get(text?.extractedTextPath ?? "")?.text, held, quarantine);
      return scope ? [scope] : [];
    });
    const eligible = items.get(m.id) ?? [];
    const highlights = meetingHighlights(eligible, { agendaUrl: m.agenda_url, minutesUrl: m.minutes_url, packetUrl: m.packet_url });
    const day = civicEventDay(m.meeting_date!)!;
    return { id: m.id, body: selectedBodies.get(m.public_body_id)!, day, cancelled: m.meeting_status === "cancelled", upcoming: day >= today,
      calendarOnly: !m.agenda_url && !m.packet_url && !m.minutes_url,
      readableAgenda: documents.some(d => ["agenda", "packet"].includes(d.type) && [m.agenda_url, m.packet_url].includes(d.sourceUrl) && d.currentText && !d.gaps.includes("notice_date_conflicts_with_meeting") && !d.gaps.includes("correspondence_not_meeting_text")),
      completeMinutes: documents.some(d => d.type === "minutes" && d.sourceUrl === m.minutes_url && d.complete),
      publicTopics: eligible.length, pageCitedTopics: eligible.filter(i => i.source_page && i.source_page > 0).length, highlights: highlights.length, documents, records, expected: expectedBodies(m.public_body_id) };
  }).sort((a, b) => b.day.localeCompare(a.day) || a.body.localeCompare(b.body));
  const summarize = (selected: typeof rows) => ({ meetings: selected.length, withReadableAgenda: selected.filter(m => m.readableAgenda).length,
    withCompleteMinutes: selected.filter(m => m.completeMinutes).length, withHighlights: selected.filter(m => m.highlights).length,
    calendarOnly: selected.filter(m => m.calendarOnly).length, publicTopics: selected.reduce((n, m) => n + m.publicTopics, 0),
    pageCitedTopics: selected.reduce((n, m) => n + m.pageCitedTopics, 0) });
  const ids = new Set(rows.map(row => row.id));
  const listingMatches = meetings.flatMap(m => m.listing_match && ids.has(m.listing_match.primaryId)
    ? [{ secondaryId: m.id, ...m.listing_match }] : []);
  const secondary = new Set(listingMatches.map(r => r.secondaryId));
  const browseRows = rows.filter(r => !secondary.has(r.id));
  // A primary listing can carry the other source’s packet or minutes. Count
  // each matched meeting once. Preserve raw record counts for comparisons.
  const primary = new Map(listingMatches.map(r => [r.secondaryId, r.primaryId]));
  const grouped = Map.groupBy(rows, r => primary.get(r.id) ?? r.id);
  const listings = browseRows.map(row => {
    const group = grouped.get(row.id)!;
    const proceedings = groupProceedings([...new Set(group.flatMap(r => r.expected))], group.flatMap(r => r.records));
    return { id: row.id, day: row.day, body: row.body, records: group.map(r => r.id), proceedings,
      past: !row.upcoming && !row.cancelled, readableAgenda: group.some(r => r.readableAgenda),
      completeMinutes: group.some(r => r.completeMinutes), highlights: row.highlights > 0 };
  });
  const browseCoverage = (group: typeof listings) => ({
    listings: group.length, withReadableAgenda: group.filter(r => r.readableAgenda).length,
    past: group.filter(r => r.past).length, pastWithCompleteMinutes: group.filter(r => r.past && r.completeMinutes).length,
    pastWithProceedings: group.filter(r => r.past && r.proceedings.records.length).length,
    pastWithAllBodies: group.filter(r => r.past && r.proceedings.allBodies).length,
    pastWithoutProceedingsConflict: group.filter(r => r.past && r.proceedings.clear).length,
    withHighlights: group.filter(r => r.highlights).length,
  });
  const coverage = { all: browseCoverage(listings),
    byBody: Object.fromEntries([...Map.groupBy(listings, r => r.body)].map(([body, group]) => [body, browseCoverage(group)])),
    agendaGaps: listings.filter(r => !r.readableAgenda).map(r => r.id),
    pastMinutesGaps: listings.filter(r => r.past && !r.completeMinutes).map(r => r.id) };
  const possibleDuplicates = [...Map.groupBy(browseRows, m => `${m.body}:${m.day}`)].filter(([, sameDay]) => sameDay.length > 1)
    .map(([bodyAndDay, sameDay]) => ({ bodyAndDay, meetingIds: sameDay.map(m => m.id), status: "association_review_required" }));
  // Balance the initial human review batch across the three pilot bodies. This
  // is a queue of source excerpts, not model interpretations or approved facts.
  const reviewByBody = Map.groupBy(rows.flatMap(m => (items.get(m.id) ?? []).filter(i =>
    describeMeetingItem(i, i.source_document_type) &&
    m.documents.some(d => d.currentText && d.sourceUrl === i.source_url && d.sourceHash === i.source_document_hash && !d.gaps.includes("notice_date_conflicts_with_meeting")))
    .map(i => ({ body: m.body, day: m.day, meetingId: m.id, itemId: i.id, itemNumber: i.item_number, title: i.title,
      sourceUrl: i.source_url, page: i.source_page ?? null, sourceHash: i.source_document_hash ?? null, reviewStatus: "needs_human_review" }))), item => item.body);
  const reviewBatch: NonNullable<ReturnType<typeof reviewByBody.get>> = [];
  while (reviewBatch.length < 50) {
    let added = false;
    for (const queue of reviewByBody.values()) {
      const item = queue.shift();
      if (item && reviewBatch.length < 50) { reviewBatch.push(item); added = true; }
    }
    if (!added) break;
  }
  const report = { generatedAt: new Date().toISOString(), today, since, through, browseListings: browseRows.length, browseCoverage: coverage, listings, listingMatches, scope: "Carson supervisors, planning and school board; joint sessions included; separate same-day records retained for review",
    all: summarize(rows), byBody: Object.fromEntries([...new Set(rows.map(m => m.body))].map(body => [body, summarize(rows.filter(m => m.body === body))])),
    upcoming: summarize(rows.filter(m => m.upcoming && !m.cancelled)), possibleDuplicates,
    sourceChecks: read<{ records: Array<{ sourceId: string }> }>("public-meeting-discovery-state").records.filter(r => r.sourceId.startsWith("carson-city-")),
    browserChecks: Object.fromEntries(Object.entries(read<Record<string, unknown>>("public-meeting-browser-refresh-state")).filter(([id]) => id.startsWith("carson-city-"))),
    reviewBatch,
    limitations: ["A successful retrieval is not a complete extraction or a verified decision.", "The all and byBody totals count source records. browseCoverage counts each listing once and keeps the original IDs.", "Highlights are rules-based; AI drafts and named votes require separate evidence review.", "This audit describes local worker files, not deployed coverage."], meetings: rows.map(({ records, expected, ...row }) => row) };
  if (process.argv.includes("--ledger")) {
    const { writeLedger } = await import("./lib/carson-ledger");
    writeLedger(report, meetings, items, (meeting, type, url) => {
      if (!url || !quarantine || held.has(url) || (meeting.meeting_status ?? "scheduled") !== "scheduled") return;
      const docs = sources.get(meeting.id)?.filter(d => d.documentType === type && d.sourceUrl === url);
      if (docs?.length !== 1) return;
      const [doc] = docs, cache = caches.get(doc.id), side = texts.get(doc.id);
      const source = report.meetings.find(m => m.id === meeting.id)?.documents.find(d => d.documentId === doc.id);
      if (!cache || !side || !source?.currentText || source.gaps.some(g => !["partial_text", "text_coverage_or_quality_unverified"].includes(g)) ||
          quarantine.get(doc.id) === source.sourceHash || doc.id !== "meeting-source-document-" + carsonEvidenceHash(url) ||
          doc.bodyId !== meeting.public_body_id || !meeting.source_urls.includes(url) ||
          ![cache, side].every(e => "sourceUrl" in e && e.sourceUrl === url && "documentType" in e && e.documentType === type)) return;
      const content = files.get(side.extractedTextPath ?? "")?.text;
      if (!content || side.extractedTextSha256 !== carsonEvidenceHash(content)) return;
      return { url, content, documentId: doc.id, hash: cache.contentHash, textHash: side.extractedTextSha256,
        path: cache.stableLocalPath, pageCount: side.pdfPageCount, flagged: "pdfPagesToReview" in side && Array.isArray(side.pdfPagesToReview) ? side.pdfPagesToReview : null };
    });
  }
  const target = path.join(dir, "carson-meeting-coverage-audit.json");
  mkdirSync(dir, { recursive: true });
  const temporary = `${target}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(report, null, 2) + "\n"); renameSync(temporary, target);
  console.log(JSON.stringify({ path: target, all: report.all, byBody: report.byBody, upcoming: report.upcoming, browseListings: browseRows.length, browseCoverage: coverage.all, matched: listingMatches.length, possibleDuplicates: possibleDuplicates.length }, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
