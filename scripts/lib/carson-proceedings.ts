import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { popplerPages, substantivePdfPage } from "../../lib/public-meetings/pdf-pages";
import { civicEventDay } from "../../lib/events/lifecycle";
import type { PublicMeetingRecord as Meeting } from "../../lib/public-meetings/types";
import { carsonEvidenceHash, type CarsonCache, type CarsonDocument, type CarsonText } from "./carson-document-readiness";
import closings from "../fixtures/carson-closing-pages.json";

export type MinutesBody = "Board of Supervisors" | "Board of Health" | "Redevelopment Authority" | "Planning Commission" | "School Board" | "Growth Management Commission";
const bos = "Board of Supervisors";
const school = "School Board";
const planning = "Planning Commission";
const health = "Board of Health";
const ra = "Redevelopment Authority";
const city = "body-carson-city-board-of-supervisors-";
const bodies = new Map<string, MinutesBody[]>([
  [city + "board-of-supervisors", [bos]],
  [city + "board-of-supervisors-and-board-of-health", [bos, health]],
  [city + "board-of-supervisors-and-redevelopment-authority", [bos, ra]],
  [city + "planning-commission", [planning]],
  [city + "planning-commission-workshop", [planning]],
  [city + "board-of-supervisors-work-session", [bos]],
  [city + "growth-management-commission-and-planning-commission", [planning, "Growth Management Commission"]],
  ["body-carson-city-school-district-carson-city-school-district-board-of-trustees", [school]],
]);

type Closing = typeof closings[keyof typeof closings];
const overrides: Record<string, Closing> = closings;
const fold = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export const expectedBodies = (bodyId: string) => bodies.get(bodyId) ?? [];
export type Proceedings = {
  body: MinutesBody; documentId: string; meetingId: string; day: string; url: string; pdfHash: string; textHash: string;
  endPage: number; filePages: number; closingCheck: string | null; conflict: string | null;
};
type Entry = CarsonDocument & { provenance?: { meetingId: string }[] };
type LocalCache = CarsonCache & { sourceUrl?: string | null; contentType?: string | null; documentType?: string };
type Sidecar = CarsonText & { sourceUrl?: string | null; documentType?: string; extractionMethod?: string; pdfPagesToReview?: number[] };

// Text after the board's approval block can include emails, exhibits, old
// minutes and petitions. It must never supply a motion, tally or price.
export function proceedingsWindow(pages: string[], day: string, allowed: MinutesBody[], flagged: number[], check?: Closing) {
  if (!pages.length || !civicEventDay(day) || civicEventDay(day) !== day) return null;
  const date = new Date(day + "T12:00:00Z");
  const stamp = fold(date.toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" }));
  const weekday = fold(date.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long" }));
  const first = fold(pages[0].slice(0, 250)).replace(/^\d{1,2}(?=minutesofthemeeting)/, "");
  const body = allowed.find(b => first.startsWith(b === school
    ? "minutesofthemeetingofthecarsoncityschooldistrictboardoftrustees" + weekday + stamp
    : b === planning ? "minutescarsoncityplanningcommissionregularmeeting" + weekday + stamp
    : "carsoncity" + fold(b) + "minutesofthe" + stamp + "meetingpage1"));
  if (!body) return null;
  const compact = pages.map(fold);
  const end = body === school ? compact.findIndex(p => p.includes("meetingadjournedat")) :
    compact.findIndex(p => p.includes("aresoapproved"));
  if (end < 0) return null;
  const through = compact.slice(0, end + 1).join("");
  const adjourn = body === school ? through.indexOf("adjournment") : through.search(/forpossibleaction(?:toadjourn|adjournment)/);
  const close = through.indexOf(body === school ? "meetingadjournedat" : "aresoapproved");
  if (adjourn < 0 || close <= adjourn || close - adjourn > 950) return null;
  let conflict: string | null = null;
  if (body === school) {
    if (end < pages.length - 2) return null;
    if (end !== pages.length - 1 && (check?.purpose !== "school_closing" || check.page !== pages.length)) return null;
  } else {
    const block = through.slice(adjourn, close);
    const approval = block.slice(block.lastIndexOf("theminutesof"));
    if (!approval.startsWith("theminutesof")) return null;
    if (!approval.includes("carsoncity" + fold(body))) conflict = "approval_body_conflict";
    else if (!approval.includes(stamp) && !(check?.purpose === "approval_date_ocr" && check.page === end + 1)) conflict = "approval_date_conflict";
  }
  const endPage = body === school ? pages.length : end + 1;
  for (let n = 1; n <= endPage; n++) {
    const text = pages[n - 1];
    if (!text.trim() || /^(?:late material\s*)?(?:public comment\s*)?from:\s/im.test(text.slice(0, 240))) return null;
    if (body !== school) {
      const heading = fold(text.slice(0, 170));
      const checkedHeader = check?.purpose === "header_ocr" && check.page === n && n === endPage;
      if ((!checkedHeader && !heading.includes("carsoncity" + fold(body))) || !heading.includes(stamp)) return null;
    }
    if (!flagged.includes(n) && substantivePdfPage(text)) continue;
    if (n !== endPage || n !== check?.page ||
        !(body === school ? check.purpose === "school_closing" : check.purpose === "approval_only")) return null;
  }
  return { body, endPage, filePages: pages.length, closingCheck: check?.purpose ?? null, conflict };
}

// Called only after the coverage worker has checked the real PDF and sidecar
// hashes. Also bind the current source role, document ID, body and clip.
export function inspectProceedings(meeting: Meeting, doc: Entry, cache: LocalCache | undefined, text: Sidecar | undefined,
  verified: boolean, content: string | undefined, held: Set<string>, quarantine: Map<string, string> | null): Proceedings | null {
  const day = meeting.meeting_date && civicEventDay(meeting.meeting_date);
  const url = doc.sourceUrl;
  if (!day || !url || !verified || !content || !text || !cache || !quarantine || held.has(url) ||
      quarantine.get(doc.id) === cache.contentHash || (meeting.meeting_status ?? "scheduled") !== "scheduled" ||
      doc.id !== "meeting-source-document-" + createHash("sha256").update(url).digest("hex") ||
      doc.meetingId !== meeting.id || doc.bodyId !== meeting.public_body_id ||
      !doc.provenance?.length || !doc.provenance.every(p => p.meetingId === meeting.id) ||
      !meeting.source_urls.includes(url) || !cache.contentType?.startsWith("application/pdf") ||
      ![doc, cache, text].every(e => e.meetingId === meeting.id && e.documentType === "minutes" && e.sourceUrl === url) ||
      cache.documentId !== doc.id || text.documentId !== doc.id || text.sourceContentHash !== cache.contentHash ||
      text.extractedTextSha256 !== carsonEvidenceHash(content) ||
      !Array.isArray(text.pdfPagesToReview)) return null;
  const allowed = expectedBodies(meeting.public_body_id);
  if (allowed.includes(school)) {
    if (url !== meeting.minutes_url || !/^https:\/\/drive\.google\.com\/uc\?export=download&id=[\w-]+$/.test(url) ||
        !meeting.source_urls.some(u => /^https:\/\/drive\.google\.com\/drive\/folders\/[\w-]+$/.test(u))) return null;
  } else {
    const clip = meeting.agenda_url?.match(/^https:\/\/carsoncity\.granicus\.com\/AgendaViewer\.php\?view_id=2&clip_id=(\d+)$/)?.[1];
    const source = url.match(/^https:\/\/carsoncity\.granicus\.com\/MinutesViewer\.php\?view_id=2&clip_id=(\d+)&doc_id=[a-f0-9-]{36}$/i);
    if (!clip || clip !== source?.[1] || (url !== meeting.minutes_url && allowed.length < 2)) return null;
  }
  const pages = popplerPages(content, text.pdfPageCount);
  if (!pages) return null;
  const c = overrides[doc.id];
  const check = c && c.pdfHash === cache.contentHash && c.textHash === text.extractedTextSha256 && c.day === day ? c : undefined;
  const scope = proceedingsWindow(pages, day, allowed, text.pdfPagesToReview, check);
  if (!scope) return null;
  // A native file with one sparse attachment can have a low document score.
  // Recover only a byte-verified, independently reproduced proceedings prefix.
  if (!["high", "medium"].includes(text.extractionQuality)) {
    if (text.extractionQuality !== "low" || text.extractionMethod !== "native_text" ||
        text.textCompleteness !== "partial" || scope.endPage > 100) return null;
    try {
      const raw = execFileSync("pdftotext", ["-layout", "-l", String(scope.endPage), cache.stableLocalPath, "-"],
        { encoding: "utf8", timeout: 15000, maxBuffer: 2000000 });
      const native = popplerPages(raw, scope.endPage);
      if (!native || native.some((page, i) => page.replace(/\s/g, "") !== pages[i].replace(/\s/g, ""))) return null;
    } catch { return null; }
  }
  return { ...scope, documentId: doc.id, meetingId: meeting.id, day, url, pdfHash: cache.contentHash, textHash: text.extractedTextSha256 };
}

export function groupProceedings(expected: MinutesBody[], records: Proceedings[]) {
  const missing = expected.filter(body => !records.some(r => r.body === body));
  const ambiguous = expected.some(body => records.filter(r => r.body === body).length > 1);
  const issue = ambiguous ? "duplicate_body" : records.find(r => r.conflict)?.conflict ??
    (missing.length && records.length ? "missing_joint_body" : !records.length ? "no_verified_proceedings" : null);
  return { expected, missing, issue, records, allBodies: expected.length > 0 && !ambiguous && !missing.length,
    clear: expected.length > 0 && !issue };
}
