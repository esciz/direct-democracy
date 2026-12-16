import { isMeetingMinutesSource } from "./meeting-text-evidence";
import type { PublicMeetingItemRecord } from "@/lib/public-meetings/types";

/** Cached topic extraction is not approval of any outcome or named action. */
export function cachedTopicNeedsEvidenceReview(item: Pick<PublicMeetingItemRecord, "parser_status" | "source_method" | "source_document_type">) {
  return item.parser_status === "source_excerpt"
    || item.parser_status === "needs_review" && item.source_method === "automated_archive"
      && Boolean(item.source_document_type);
}

export function extractRecordedOutcome(text: string) {
  // "Previously approved", "if approved" or a speaker describing an old
  // decision cannot be promoted by a high text-extraction confidence score.
  // Multiple motions in one passage need a human to associate the right one.
  const outcomes = [...text.matchAll(/\b(?:motion\s+(?:was\s+)?(?:carried|passes|passed|failed|approved|denied|defeated|rejected)|(?:approved|denied|rejected|adopted|passed|failed)(?=\s+(?:unanimously|by (?:a )?vote of \d|\d+\s*[-–]\s*\d)))(?:\s+unanimously)?(?:\s+(?:by (?:a )?vote of )?\d{1,2}\s*[-–]\s*\d{1,2}(?:\s*[-–]\s*\d{1,2})?)?\b/gi)];
  if (outcomes.length !== 1) return null;
  const hit = outcomes[0];
  const leading = text.slice(Math.max(0, hit.index! - 100), hit.index);
  if (/\b(?:if|unless|whether|previously|prior|last meeting|earlier|at the previous meeting|had been|would be|could be)\b[^.!?;]{0,65}$/i.test(leading)) return null;
  return hit[0].replace(/\s+/g, " ").trim();
}

/** A recommendation, prior approval or "if approved" clause is never the
 * outcome of the current meeting. Ambiguous legacy sources stay unconfirmed. */
export function recordedItemOutcome(item: PublicMeetingItemRecord, meeting: Parameters<typeof isMeetingMinutesSource>[1]) {
  if (cachedTopicNeedsEvidenceReview(item) || item.parser_status !== "parsed" ||
    !item.source_url || !item.vote_outcome || item.source_method === "manual_fixture") return null;
  if (!isMeetingMinutesSource(item, meeting)) return null;
  const outcome = extractRecordedOutcome(item.source_text);
  const recorded = item.vote_outcome.trim().replace(/^the /i, "").replace(/[.]+$/, "");
  return outcome && recorded.toLowerCase() === outcome.toLowerCase() ? item.vote_outcome : null;
}
