import { createHash } from "node:crypto";
import { meetingTextConflict } from "../../lib/public-meetings/meeting-text-evidence";

export type CarsonDocument = { id: string; meetingId: string; bodyId?: string | null; documentType: string; sourceUrl: string | null };
export type CarsonCache = { documentId: string; meetingId: string; contentHash: string; stableLocalPath: string; lastSuccessfulRetrievalAt?: string };
export type CarsonText = { documentId: string; meetingId: string; sourceContentHash?: string | null; extractedTextPath?: string | null;
  extractedTextSha256?: string; extractionQuality: string; textCompleteness?: string; pdfPageCount?: number | null;
  nativeTextFailureReason?: string | null; failureReason?: string | null };

/** Evidence readiness is stricter than finding a link or an index entry. The
 * caller hashes actual files once per path; a missing worker cache stays a gap. */
export function carsonDocumentReadiness(document: CarsonDocument, meeting: { id: string; public_body_id: string; meeting_date: string | null },
  cache: CarsonCache | undefined, text: CarsonText | undefined,
  inspect: (path: string) => { sha256: string; text?: string } | null) {
  const gaps: string[] = [];
  if (document.meetingId !== meeting.id || document.bodyId && document.bodyId !== meeting.public_body_id || cache && cache.meetingId !== meeting.id) gaps.push("document_owner_mismatch");
  const file = cache?.stableLocalPath ? inspect(cache.stableLocalPath) : null;
  const cached = Boolean(file && cache && file.sha256 === cache.contentHash && !gaps.length);
  if (!file) gaps.push("file_not_cached");
  else if (file.sha256 !== cache?.contentHash) gaps.push("cache_hash_mismatch");
  const sidecar = text?.extractedTextPath ? inspect(text.extractedTextPath) : null;
  const currentText = Boolean(cached && sidecar?.text?.trim() && text?.meetingId === meeting.id && text?.sourceContentHash === cache?.contentHash
    && text?.extractedTextSha256 && sidecar.sha256 === text.extractedTextSha256);
  if (!sidecar) gaps.push("text_missing");
  else if (!currentText) gaps.push("text_version_or_integrity_unverified");
  const conflict = currentText ? meetingTextConflict(sidecar!.text!, meeting.meeting_date, document.documentType) : null;
  if (conflict) gaps.push(conflict);
  const complete = Boolean(currentText && !conflict && text?.textCompleteness === "complete" && ["medium", "high"].includes(text.extractionQuality));
  if (currentText && !complete && !conflict) gaps.push(text?.textCompleteness === "partial" ? "partial_text" : "text_coverage_or_quality_unverified");
  return { documentId: document.id, type: document.documentType, sourceUrl: document.sourceUrl, cached, currentText, complete,
    sourceHash: cache?.contentHash ?? null,
    pages: text?.pdfPageCount ?? null, lastRetrievedAt: cache?.lastSuccessfulRetrievalAt ?? null,
    extractionFailure: text?.nativeTextFailureReason ?? text?.failureReason ?? null, gaps };
}

export const carsonEvidenceHash = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
