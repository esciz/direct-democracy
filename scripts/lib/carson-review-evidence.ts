// Local Carson reviews share the same ownership, hash and physical page checks.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { civicEventDay } from "../../lib/events/lifecycle";
import { popplerPages, verifiedOcrPages } from "../../lib/public-meetings/pdf-pages";
import type { PublicMeetingRecord } from "../../lib/public-meetings/types";
import { verifiedViewer, viewerQuarantine, type ViewerCacheEntry } from "../../lib/public-meetings/verified-viewer";

const generated = "data/generated";
export const read = <T,>(name: string): T => JSON.parse(readFileSync(path.join(generated, name + ".json"), "utf8"));
const rows = <T,>(name: string) => read<{ records: T[] }>("public-meeting-" + name).records;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const compact = (s: string) => s.replace(/\s+/g, " ").trim();
export const letters = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
type ReviewDocument = {
  meetingId: string; day: string; type: string; bodyId: string; sourceUrl: string; sha256: string; pages: number | null;
  jointRecord?: string;
  presentation?: { packet: string; folder: string; evidence: { page: number; phrases: string[] }[] };
};
type Source = { id: string; sourceUrl: string; meetingId: string; bodyId: string; documentType: string; provenance: {meetingId: string}[] };
type Ocr = { documentId: string; meetingId: string; sourceContentHash: string; extractedTextPath: string; extractedTextHash?: string; pagesDetected: number; pageResults: unknown };
export function single<T>(matches: T[] | undefined, id: string) {
  assert(matches?.length === 1, "Missing or ambiguous record " + id);
  return matches[0];
}
function localFile(dir: string, file: string) {
  const root = realpathSync(path.join(generated, dir));
  const full = realpathSync(file);
  assert(full.startsWith(root + path.sep), "Unexpected cache path " + file);
  return full;
}

export function verifyAnchors(record: string, anchors: string[], id: string) {
  let tail = letters(record);
  for (const anchor of anchors) {
    const at = tail.indexOf(letters(anchor));
    assert(at >= 0, id + " minutes missing " + anchor);
    if (/^(RESULT|Motion passed)/.test(anchor)) {
      const intervening = tail.slice(0, at);
      assert(!/movedto|itwasmoved|resultapproved|resultdenied/.test(intervening) &&
        !(anchor.startsWith("Motion passed") && intervening.includes("motionpassed")), id + " crossed a different motion");
    }
    tail = tail.slice(at + letters(anchor).length);
  }
}

export async function checkCarsonSources(docs: Record<string, ReviewDocument>, output: string) {
  const meetings = Map.groupBy(read<PublicMeetingRecord[]>("public-meetings"), m => m.id);
  const sources = Map.groupBy(rows<Source>("source-documents"), r => r.sourceUrl);
  const cache = Map.groupBy(rows<ViewerCacheEntry & { documentType: string }>("document-cache-index"), r => r.documentId);
  const scans = Map.groupBy(rows<Ocr>("ocr-results"), r => r.documentId);
  const held = read<{ pendingReview: {sourceUrl: string}[] }>("public-meeting-document-association-review-candidates").pendingReview;
  const quarantine = viewerQuarantine();
  assert(quarantine);
  const text = new Map<string, string[]>();
  const files: Record<string, string> = {};
  for (const [key, d] of Object.entries(docs)) {
    const m = single(meetings.get(d.meetingId), key);
    const source = single(sources.get(d.sourceUrl), key);
    const entry = single(cache.get(source.id), key);
    const primary = d.type === "minutes" ? m.minutes_url : d.type === "packet" ? m.packet_url : m.agenda_url;
    const joint = d.jointRecord;
    const clip = m.agenda_url && new URL(m.agenda_url).searchParams.get("clip_id");
    // Drive downloads do not expose a file role in their URL. A supplemental
    // presentation must be linked to the same meeting and its pinned packet.
    const slides = d.presentation;
    const packet = slides && docs[slides.packet];
    const ownSource = slides ? d.type === "unknown" && packet?.meetingId === m.id && m.packet_url === packet.sourceUrl
      && m.source_urls.includes(slides.folder) && m.source_urls.includes(d.sourceUrl) && d.sourceUrl !== packet.sourceUrl
      && /^https:\/\/drive\.google\.com\/uc\?export=download&id=[\w-]+$/.test(d.sourceUrl)
      : joint ? d.type === "minutes" && !!clip && m.source_urls.includes(d.sourceUrl)
      && new URL(d.sourceUrl).searchParams.get("clip_id") === clip : primary === d.sourceUrl;
    assert(m.meeting_date && civicEventDay(m.meeting_date) === d.day && m.public_body_id === d.bodyId
      && m.meeting_status !== "cancelled" && m.meeting_status !== "rescheduled" && ownSource, key + " meeting changed");
    assert(source.meetingId === m.id && source.bodyId === d.bodyId && source.documentType === d.type &&
      source.id === "meeting-source-document-" + sha(d.sourceUrl) && source.provenance.length &&
      source.provenance.every(p => p.meetingId === m.id) && !held.some(h => h.sourceUrl === d.sourceUrl), key + " source ownership");
    assert(entry.sourceUrl === d.sourceUrl && entry.contentHash === d.sha256 && entry.meetingId === m.id &&
      entry.documentType === d.type && quarantine.get(source.id) !== d.sha256, key + " cache version");
    if (d.pages === null) {
      assert(verifiedViewer(entry, quarantine), key + " agenda HTML");
      continue;
    }
    const file = localFile("public-meeting-document-cache", entry.stableLocalPath);
    files[key] = path.relative(output, file).split(path.sep).map(encodeURIComponent).join("/");
    assert(path.basename(file) === d.sha256 + ".pdf" && entry.contentType?.startsWith("application/pdf"));
    const hash = createHash("sha256");
    for await (const bytes of createReadStream(file)) hash.update(bytes);
    assert.equal(hash.digest("hex"), d.sha256, key + " original PDF changed");
    const count = Number(execFileSync("pdfinfo", [file], { encoding: "utf8", timeout: 25000 }).match(/^Pages:\s*(\d+)/m)?.[1]);
    assert.equal(count, d.pages, key + " wrong PDF length");
    // Only the agenda prefix and the minutes are needed for text checks. Attachment references
    // are pinned by PDF hash and physical page number. Their meaning still needs a person.
    const end = d.type === "minutes" || slides ? count : Math.min(5, count);
    const raw = execFileSync("pdftotext", ["-layout", "-l", String(end), file, "-"], { encoding: "utf8", timeout: 30000, maxBuffer: 2_000_000 });
    const pages = popplerPages(raw, end);
    assert(pages, key + " incomplete page boundaries");
    if (d.type === "minutes" && pages.some(p => !p.trim())) {
      const scan = single(scans.get(source.id), key);
      assert(scan.meetingId === m.id && scan.sourceContentHash === d.sha256 && scan.pagesDetected === count);
      const sidecar = readFileSync(localFile("public-meeting-ocr-text-cache", scan.extractedTextPath), "utf8");
      assert(!scan.extractedTextHash || sha(sidecar) === scan.extractedTextHash, key + " OCR digest");
      const ocr = verifiedOcrPages(scan.pageResults, count, sidecar.replace(/\n$/, ""));
      assert(ocr, key + " OCR page boundaries");
      for (const [n, value] of ocr) if (!pages[n - 1].trim()) pages[n - 1] = value;
    }
    if (joint) assert(letters(pages[0]).includes(letters("Carson City " + d.jointRecord)), key + " wrong joint-session body");
    if (slides) {
      assert(slides.evidence.length, key + " missing slide checks");
      for (const { page, phrases } of slides.evidence) {
        assert(phrases.length && page > 0 && page <= count && phrases.every(phrase => compact(pages[page - 1]).includes(phrase)),
          key + " unexpected presentation text on page " + page);
      }
    }
    text.set(key, pages.map(compact));
  }
  return { meetings, text, files };
}

// Only a phrase inside the formal motion can support a board tally. Headings
// can repeat exactly the same words, and consent often follows a skipped vote.
export function schoolMotionOffset(record: string, phrase: string, tally: string, id: string) {
  const flat = letters(record);
  const key = letters(phrase);
  const at = flat.indexOf(key);
  const moved = flat.lastIndexOf("itwasmoved", at);
  const result = flat.indexOf("motionpassed", at);
  assert(key.length > 15 && at >= 0 && flat.lastIndexOf(key) === at && moved >= 0 && at - moved <= 160 &&
    moved > flat.lastIndexOf("motionpassed", at) && result > at && result - at <= 1200 &&
    !/itwasmoved|movedto|nomotionwasprovided|motionfailed|motionwithdrawn/.test(flat.slice(at, result)),
    id + " missing or ambiguous motion");
  assert(/^\d+-\d+$/.test(tally), id + " invalid tally");
  const verdict = [...record.matchAll(/motion\s+passed\s+(\d+)\s*[-–]\s*(\d+)\b/gi)]
    .find(m => letters(record.slice(0, m.index)).length === result);
  assert(verdict && verdict[1] + "-" + verdict[2] === tally, id + " wrong motion result");
  return moved;
}
