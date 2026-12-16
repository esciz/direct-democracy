import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { CACHED_MEETING_TOPIC_PARSER_VERSION, parseCachedPublicMeetingDocument, resolveCachedMeetingDocumentUrl } from "@/lib/public-meetings/importer";
import type { PublicBodyRecord, PublicMeetingItemRecord, PublicMeetingRecord } from "@/lib/public-meetings/types";
import { completeNativeAgendaSection } from "@/lib/public-meetings/agenda-section";
import { meetingTextConflict, verifiedPdfPageCount } from "@/lib/public-meetings/meeting-text-evidence";
import { civicEventDay } from "@/lib/events/lifecycle";

const root = path.join(process.cwd(), "data/generated");
function read<T>(file: string, fallback: T): T {
  try { return JSON.parse(readFileSync(path.join(root, file), "utf8")) as T; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return fallback; throw error; }
}
function write(file: string, value: unknown) {
  const target = path.join(root, file);
  writeFileSync(`${target}.${process.pid}.tmp`, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(`${target}.${process.pid}.tmp`, target);
}
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const now = new Date().toISOString();
const selectedSources = process.argv.filter((arg) => arg.startsWith("--source=")).flatMap((arg) => arg.slice(9).split(","));
const selectedDocuments = new Set(process.argv.filter(arg => arg.startsWith("--document=")).flatMap(arg => arg.slice("--document=".length).split(",")));
const selectedDocumentType = process.argv.find((arg) => arg.startsWith("--document-type="))?.slice("--document-type=".length) ?? null;
if (selectedDocumentType && !["agenda", "minutes", "packet"].includes(selectedDocumentType)) throw new Error("--document-type must be agenda, minutes, or packet");
const limit = Number(process.argv.find((arg) => arg.startsWith("--limit="))?.slice(8) ?? "100");
if (!Number.isInteger(limit) || limit < 1) throw new Error("--limit must be a positive integer");
const dryRun = process.argv.includes("--dry-run");
const force = process.argv.includes("--force");
const meetings = new Map(read<PublicMeetingRecord[]>("public-meetings.json", []).map((meeting) => [meeting.id, meeting]));
const bodies = new Map(read<PublicBodyRecord[]>("public-meeting-bodies.json", []).map((body) => [body.id, body]));
const reviewCandidates = new Map(read<{ records: Array<{ id: string; [key: string]: unknown }> }>("public-meeting-item-review-candidates.json", { records: [] }).records.map((row) => [row.id, row]));
const items = new Map(read<PublicMeetingItemRecord[]>("public-meeting-items.json", []).map((item) => [item.id, item]));
const approved = new Set([
  ...read<Array<{ topic_item_id: string; review_status: string }>>("public-meeting-voting-cards.json", []).filter((row) => row.review_status === "approved").map((row) => row.topic_item_id),
  ...read<Array<{ topic_item_id: string; review_status: string }>>("public-meeting-official-actions.json", []).filter((row) => row.review_status === "approved").map((row) => row.topic_item_id),
]);
type TextRecord = {
  documentId: string; meetingId: string; documentType: string; extractedTextPath: string | null;
  sourceUrl: string | null; sourcePath: string | null; extractionQuality: string; extractionMethod: string;
  sourceContentHash?: string | null; extractedAt: string | null; extractedTextSha256?: string; textLength?: number;
  nativeTextPath?: string | null; nativeTextSha256?: string | null; nativeSidecarCompleteness?: string; nativeSidecarQuality?: string;
  nativeTextEvaluationBackend?: string; nativeTextExtractor?: string; nativePagesDetected?: number | null; pdfPageCount?: number | null;
};
type ParseState = { documentId: string; meetingId: string; sourceHash: string; textHash: string; evidenceKey?: string; parserVersion: number; itemIds: string[]; parsedAt: string };
const cache = new Map(read<{ records: Array<{ documentId: string; contentHash: string; stableLocalPath: string }> }>("public-meeting-document-cache-index.json", { records: [] }).records.map((row) => [row.documentId, row]));
const state = new Map(read<{ records: ParseState[] }>("public-meeting-item-processing-state.json", { records: [] }).records.map((row) => [row.documentId, row]));
const sourceDocuments = read<{ records: Array<{ id: string; meetingId: string; documentType: string; sourceUrl: string | null; provenance?: Array<{ meetingId: string }> }> }>("public-meeting-source-documents.json", { records: [] }).records;
const documents = read<{ records: TextRecord[] }>("public-meeting-document-text.json", { records: [] }).records;
const minutesUrls = new Set(documents.filter((row) => row.documentType === "minutes").map((row) => row.sourceUrl).filter(Boolean));
const heldDocumentUrls = new Set(read<{ pendingReview: Array<{ sourceUrl: string }> }>("public-meeting-document-association-review-candidates.json", { pendingReview: [] }).pendingReview.map(row => row.sourceUrl));
// A restored citation can change without any change in the PDF bytes. Index
// once so the idempotency check can include that citation for every document.
const byHash = new Map<string, typeof sourceDocuments>();
for (const source of sourceDocuments) {
  const digest = cache.get(source.id)?.contentHash;
  if (!digest || (source.sourceUrl && heldDocumentUrls.has(source.sourceUrl))) continue;
  const entries = byHash.get(digest) ?? [];
  entries.push(source);
  byHash.set(digest, entries);
}
const references = new Map<string, Set<string>>();
for (const row of state.values()) for (const id of row.itemIds) {
  const ids = references.get(id) ?? new Set<string>();
  ids.add(row.documentId);
  references.set(id, ids);
}
// An agenda heading and its eventual minutes may be identical. Preserve
// the separate evidence and review state even when their text hashes match.
function stage(item: PublicMeetingItemRecord) {
  return item.source_document_type === "minutes" ? "minutes" : "agenda";
}
function key(item: PublicMeetingItemRecord) {
  if (!item.item_number) return `${stage(item)}:${item.id}`;
  const slot = `${stage(item)}:${item.meeting_id}:${item.item_number.toLowerCase()}`;
  // HTML and the packet often wrap the same proposal differently. Only a
  // validated lettered item has a unique, checked slot within the agenda.
  if (item.parser_status === "source_excerpt" && /^\d+\.[a-z]$/i.test(item.item_number)
    && (item.source_document_type === "agenda" || item.source_document_type === "board_packet")) return `${slot}:agenda`;
  return `${slot}:${item.title.toLowerCase().replace(/^(?:item\s+)?[\da-z]+[.)]\s*/i, "").replace(/[^a-z0-9]+/g, " ").trim()}`;
}
const identities = new Map([...items.values()].filter(item => !item.source_url || !heldDocumentUrls.has(item.source_url)).map((item) => [key(item), item.id]));
const report: Array<{ documentId: string; meetingId: string; status: string; itemCount: number; reason?: string }> = [];
function block(document: TextRecord, reason: string) {
  const previous = state.get(document.documentId);
  // A changed PDF, mismatched notice or missing sidecar invalidates this
  // extraction. Keep its evidence for review, including all reviewed records.
  if (previous) {
    for (const id of previous.itemIds) {
      const item = items.get(id);
      if (!item || approved.has(id) || item.parser_status !== "source_excerpt"
        || item.source_document_hash !== previous.sourceHash) continue;
      items.set(id, { ...item, parser_status: "needs_review", confidence_score: Math.min(0.64, item.confidence_score) });
    }
    previous.evidenceKey = undefined;
  }
  report.push({ documentId: document.documentId, meetingId: document.meetingId, status: "blocked", itemCount: 0, reason });
}
let processed = 0;
const today = civicEventDay(now)!;
const upcoming = (document: TextRecord) => {
  const date = meetings.get(document.meetingId)?.meeting_date;
  const day = date ? civicEventDay(date) : null;
  return Boolean(day && day >= today && day <= civicEventDay(new Date(Date.parse(now) + 45 * 86400_000))!);
};
for (const document of [...documents].sort((left, right) => Number(upcoming(right)) - Number(upcoming(left)) || (right.extractedAt ?? "").localeCompare(left.extractedAt ?? ""))) {
  if (selectedDocuments.size && !selectedDocuments.has(document.documentId)) continue;
  const meeting = meetings.get(document.meetingId);
  const body = meeting ? bodies.get(meeting.public_body_id) : undefined;
  if (!meeting || meeting.source_method === "manual_fixture" || !["agenda", "minutes", "packet"].includes(document.documentType)) continue;
  if (selectedDocumentType && document.documentType !== selectedDocumentType) continue;
  if (selectedSources.length && (!body || !selectedSources.includes(body.seed_source_id))) continue;
  if (document.sourceUrl && heldDocumentUrls.has(document.sourceUrl)) { block(document, "document_association_needs_review"); continue; }
  if (!document.extractedTextPath || (!["high", "medium"].includes(document.extractionQuality) && !document.nativeTextPath)) {
    if (state.has(document.documentId)) block(document, "current_extraction_unavailable");
    continue;
  }
  let text: string;
  try { text = readFileSync(path.resolve(process.cwd(), document.extractedTextPath), "utf8"); }
  catch { block(document, "extracted_text_missing"); continue; }
  const cached = cache.get(document.documentId);
  if (document.sourceContentHash && cached && document.sourceContentHash !== cached.contentHash) {
    block(document, "text_does_not_match_current_document_version"); continue;
  }
  const textHash = hash(text);
  if (document.extractedTextSha256 ? document.extractedTextSha256 !== textHash
    : document.textLength !== undefined && text.replace(/\n$/, "").length !== document.textLength) {
    block(document, "extracted_text_integrity_failed"); continue;
  }
  const sourceHash = document.sourceContentHash ?? textHash;
  let parseText = text;
  let parseTextPath = document.extractedTextPath;
  let ocr = document.extractionMethod !== "native_text";
  let pdfPageCount = document.extractedTextSha256 ? verifiedPdfPageCount(text, document.pdfPageCount) : null;
  if (document.nativeTextPath && document.nativeTextSha256 && document.sourceContentHash && cached?.contentHash === document.sourceContentHash) {
    try {
      const native = readFileSync(path.resolve(process.cwd(), document.nativeTextPath), "utf8");
      if (hash(native) === document.nativeTextSha256) {
        const complete = document.nativeSidecarCompleteness === "complete" && ["high", "medium"].includes(document.nativeSidecarQuality ?? "");
        if (complete || (document.documentType !== "minutes" && completeNativeAgendaSection(native))) {
          // Retain the header and original page boundaries. The parser crops
          // the front agenda after it verifies the notice and page offset.
          parseText = native; parseTextPath = document.nativeTextPath; ocr = false;
          pdfPageCount = (document.nativeTextEvaluationBackend ?? document.nativeTextExtractor) === "poppler"
            ? verifiedPdfPageCount(native, document.nativePagesDetected) : null;
        }
      }
    } catch { /* No independently verified native sidecar: retain the OCR hold. */ }
  }
  if (!["high", "medium"].includes(document.extractionQuality) && (ocr || parseTextPath === document.extractedTextPath)) {
    if (state.has(document.documentId)) block(document, "native_evidence_incomplete");
    continue;
  }
  const conflict = meetingTextConflict(parseText, meeting.meeting_date, document.documentType);
  if (conflict) { block(document, conflict); continue; }
  const candidates = document.sourceContentHash ? byHash.get(sourceHash) ?? [] : [];
  const sourceUrl = resolveCachedMeetingDocumentUrl({ meeting, documentId: document.documentId, documentType: document.documentType,
    sourceHash, sourceUrl: document.sourceUrl, documents: candidates, cache: candidates.map(source => cache.get(source.id)!) });
  const evidenceKey = hash(JSON.stringify([document.documentType, ocr, sourceUrl, parseTextPath, pdfPageCount, parseText]));
  const previous = state.get(document.documentId);
  if (!force && previous?.meetingId === meeting.id && previous.textHash === textHash && previous.sourceHash === sourceHash && previous.evidenceKey === evidenceKey && previous.parserVersion === CACHED_MEETING_TOPIC_PARSER_VERSION && previous.itemIds.every((id) => items.has(id))) continue;
  if (processed >= limit) continue;
  processed += 1;
  const drafts = parseCachedPublicMeetingDocument({ meeting, body: body ?? null, documentId: document.documentId,
    documentType: document.documentType === "packet" ? "board_packet" : document.documentType as "agenda" | "minutes",
    text: parseText, sourceUrl, sourceHash, textPath: parseTextPath, pdfPageCount,
    sourcePath: cached?.stableLocalPath ?? document.sourcePath, ocr });
  const newIds: string[] = [];
  for (const draft of drafts) {
    const existingId = identities.get(key(draft));
    const collision = items.get(draft.id);
    const separate = collision?.source_document_type && stage(collision) !== stage(draft);
    const id = existingId ?? (separate ? `${draft.id}-${stage(draft)}` : draft.id);
    const old = items.get(id);
    const next = { ...draft, id };
    const independent = old && old.source_url !== sourceUrl && (!previous?.itemIds.includes(old.id)
      || old.source_document_hash !== previous.sourceHash || old.source_document_type !== draft.source_document_type);
    const keepExisting = old && (approved.has(old.id) ||
      (old.parser_status === "source_excerpt" && independent && (next.parser_status === "needs_review" ||
        (document.documentType === "packet" && old.source_document_type === "agenda") ||
        (old.source_url === meeting.agenda_url && sourceUrl !== meeting.agenda_url))) ||
      (document.documentType !== "minutes" && old.source_url && minutesUrls.has(old.source_url) && old.parser_status !== "needs_review"));
    if (old && approved.has(old.id) && old.source_document_hash !== sourceHash && old.source_text !== next.source_text) {
      const candidateId = `${document.documentId}:${old.id}:${sourceHash}`;
      reviewCandidates.set(candidateId, { id: candidateId, status: "needs_review", reason: "reviewed_item_has_new_source_evidence", documentId: document.documentId, existingItemId: old.id, meetingId: meeting.id, sourceHash, detectedAt: now, proposedItem: next });
    }
    if (!keepExisting) {
      if (old && key(old) !== key(next)) identities.delete(key(old));
      items.set(next.id, next);
      identities.set(key(next), next.id);
    }
    if (!newIds.includes(next.id)) newIds.push(next.id);
    const refs = references.get(next.id) ?? new Set<string>();
    refs.add(document.documentId);
    references.set(next.id, refs);
  }
  // Prior versions are retained if reviewed or still referenced by another document.
  for (const oldId of previous?.itemIds ?? []) {
    if (newIds.includes(oldId)) continue;
    const refs = references.get(oldId);
    refs?.delete(document.documentId);
    if (!approved.has(oldId) && !refs?.size) items.delete(oldId);
  }
  state.set(document.documentId, { documentId: document.documentId, meetingId: meeting.id, sourceHash, textHash, evidenceKey, parserVersion: CACHED_MEETING_TOPIC_PARSER_VERSION, itemIds: newIds, parsedAt: now });
  report.push({ documentId: document.documentId, meetingId: meeting.id, status: drafts.some((draft) => draft.parser_status === "source_excerpt") ? "topics_extracted_for_review" : "needs_document_review", itemCount: newIds.length });
}
const artifact = { generatedAt: now, dryRun, limit, sources: selectedSources, documents: [...selectedDocuments], documentType: selectedDocumentType, totals: { documentsProcessed: processed, itemRecords: items.size, reviewedItemChangesPending: reviewCandidates.size, documentsBlocked: report.filter((row) => row.status === "blocked").length, documentsNeedingReview: report.filter((row) => row.status === "needs_document_review").length }, records: report };
if (!dryRun) {
  mkdirSync(root, { recursive: true });
  write("public-meeting-items.json", [...items.values()]);
  write("public-meeting-item-processing-state.json", { generatedAt: now, records: [...state.values()] });
  write("public-meeting-item-processing-report.json", artifact);
  write("public-meeting-item-review-candidates.json", { generatedAt: now, records: [...reviewCandidates.values()] });
}
console.log(JSON.stringify(artifact, null, 2));
