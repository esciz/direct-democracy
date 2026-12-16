import { createHash } from "node:crypto";
import { readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { isDocumentErrorPage } from "./document-download";
import { linkedMeetingDocuments, publicItemDocument } from "./document-links";
import { absolutePublicMeetingPath } from "./shared";
import type { PublicMeetingItemRecord, PublicMeetingRecord } from "./types";

export type ViewerCacheEntry = {
  documentId: string; meetingId: string; sourceUrl: string | null; stableLocalPath: string; contentHash: string; contentType: string | null;
};

/** A recent failed verification applies only to those bytes. The next version
 * may be a successful repair and must be checked afresh. */
export function viewerQuarantine() {
  try {
    const file = absolutePublicMeetingPath("data/generated/public-meeting-cache-quarantine.json");
    const rows = JSON.parse(readFileSync(file, "utf8")).records as Array<{ documentId: string; contentHash: string }>;
    return new Map(rows.map(row => [row.documentId, row.contentHash]));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return new Map<string, string>();
    return null;
  }
}

/** Worker-only. Recheck the bytes before deriving any outgoing link. */
export function verifiedViewer(entry: ViewerCacheEntry, blocked: ReturnType<typeof viewerQuarantine>): string | null {
  if (!blocked || blocked.get(entry.documentId) === entry.contentHash) return null;
  if (!entry.sourceUrl || !entry.contentType?.includes("html") ||
    entry.documentId !== "meeting-source-document-" + createHash("sha256").update(entry.sourceUrl).digest("hex")) return null;
  try {
    const root = realpathSync(absolutePublicMeetingPath("data/generated/public-meeting-document-cache"));
    const filename = realpathSync(entry.stableLocalPath);
    if (!filename.startsWith(root + path.sep)) return null;
    const stat = statSync(filename);
    if (!stat.isFile() || stat.size > 4 * 1024 * 1024) return null;
    const bytes = readFileSync(filename);
    if (createHash("sha256").update(bytes).digest("hex") !== entry.contentHash || isDocumentErrorPage(bytes)) return null;
    return bytes.toString("utf8");
  } catch { return null; }
}

/**
 * A new item can be extracted after this run's discovery pass. Re-read only
 * the exact source agenda so the new item gets its links in the same release.
 * No private cache paths or worker hashes are copied into supporting links.
 */
export function verifiedItemDocuments(items: PublicMeetingItemRecord[], meetings: PublicMeetingRecord[], cache: ViewerCacheEntry[]) {
  const result = new Map<string, NonNullable<PublicMeetingItemRecord["supporting_documents"]>>();
  const quarantine = viewerQuarantine();
  const agendaOwners = Map.groupBy(meetings.filter(m => m.agenda_url), m => m.agenda_url);
  const eligible = items.filter(item => item.source_document_type === "agenda" && item.parser_status === "source_excerpt" && item.source_url && item.item_number);
  const byAgenda = Map.groupBy(eligible, item => item.source_url);
  for (const row of cache) {
    const owners = agendaOwners.get(row.sourceUrl);
    const candidates = byAgenda.get(row.sourceUrl);
    if (!row.sourceUrl || !owners || owners.length !== 1 || !candidates || !row.contentType?.includes("html")) continue;
    const [meeting] = owners;
    if (meeting.source_method === "manual_fixture" || row.meetingId !== meeting.id) continue;
    const slots = Map.groupBy(candidates.filter(item => item.meeting_id === meeting.id && item.source_document_hash === row.contentHash),
      item => item.item_number!.toLowerCase());
    if (!slots.size) continue;
    const html = verifiedViewer(row, quarantine);
    if (!html) continue;
    for (const link of linkedMeetingDocuments(row.sourceUrl, meeting.meeting_date, html, { includeWordLinks: true }).records) {
      if (!link.itemNumber || !["staff_report", "attachment"].includes(link.documentType)) continue;
      const slot = slots.get(link.itemNumber.toLowerCase());
      if (slot?.length !== 1) continue;
      const support = publicItemDocument(row.sourceUrl, link.sourceUrl);
      if (!support) continue;
      const docs = result.get(slot[0].id) ?? [];
      if (docs.length < 4 && !docs.some(doc => doc.url === support.url)) docs.push(support);
      result.set(slot[0].id, docs);
    }
  }
  return result;
}
