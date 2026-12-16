import assert from "node:assert/strict";
import { schoolMotionOffset } from "./lib/carson-review-evidence";
import { carsonDocumentReadiness, carsonEvidenceHash } from "./lib/carson-document-readiness";

const meeting = { id: "meeting", public_body_id: "body", meeting_date: "2026-11-05" };
const document = { id: "doc", meetingId: "meeting", bodyId: "body", documentType: "minutes", sourceUrl: "https://example.gov/minutes.pdf" };
const body = "Minutes of the November 5, 2026 Meeting\nThe motion was approved.";
const cache = { documentId: "doc", meetingId: "meeting", contentHash: "pdf-hash", stableLocalPath: "source.pdf" };
const text = { documentId: "doc", meetingId: "meeting", sourceContentHash: "pdf-hash", extractedTextPath: "text.txt", extractedTextSha256: carsonEvidenceHash(body), extractionQuality: "high", textCompleteness: "complete" };
const inspect = (file: string) => file === "source.pdf" ? { sha256: "pdf-hash" } : { sha256: carsonEvidenceHash(body), text: body };
const result = () => carsonDocumentReadiness(document, meeting, cache, text, inspect);
assert.equal(result().complete, true);
assert.equal(carsonDocumentReadiness(document, meeting, cache, text, () => null).cached, false, "An index entry without its worker file is not cached evidence");
assert.equal(carsonDocumentReadiness(document, meeting, { ...cache, contentHash: "old" }, text, inspect).currentText, false, "Replaced PDF bytes invalidate text");
assert.equal(carsonDocumentReadiness(document, meeting, cache, { ...text, extractedTextSha256: "old" }, inspect).complete, false, "Changed text bytes cannot count as reviewed coverage");
assert.equal(carsonDocumentReadiness(document, meeting, cache, { ...text, textCompleteness: "partial" }, inspect).complete, false, "Readable first pages do not prove complete minutes");
assert.equal(carsonDocumentReadiness(document, meeting, cache, { ...text, meetingId: "another" }, inspect).complete, false, "Another meeting's text cannot fill a coverage gap");
assert.equal(carsonDocumentReadiness(document, { ...meeting, meeting_date: "2026-11-19" }, cache, text, inspect).complete, false, "A contradictory minutes header blocks readiness");
console.log("Carson evidence readiness: missing files, changed PDF/text, partial coverage, ownership and contradictory dates passed.");

const letter = "approve a letter to local businesses";
const motion = "It was moved by a trustee to " + letter + ". ";
const consent = "It was moved to approve the consent agenda. Motion passed 7-0.";
const passedVote = "Motion\npassed 7-0.";
assert.equal(schoolMotionOffset(motion + passedVote + consent, letter, "7-0", "letter"), 0);
for (const record of [
  letter + ". No motion was provided. " + consent,
  motion + consent,
  motion + "Motion passed 6-1. " + consent,
  motion + "Motion passed 70.",
  letter + ". " + motion + passedVote,
  motion + "Motion failed. " + passedVote,
]) assert.throws(() => schoolMotionOffset(record, letter, "7-0", "letter"));
console.log("Carson motion checks reject headings, skipped votes, malformed and adjacent tallies.");
