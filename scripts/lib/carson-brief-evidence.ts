import { createHash } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { civicEventDay } from "@/lib/events/lifecycle";
import { nativeAgendaRange } from "@/lib/public-meetings/agenda-section";
import { pdfEnvelope } from "@/lib/public-meetings/document-download";
import { extractPdfTextIsolated } from "@/lib/public-meetings/pdf-native-text";
import { popplerPages } from "@/lib/public-meetings/pdf-pages";
import type { PublicMeetingRecord } from "@/lib/public-meetings/types";
import { viewerQuarantine, type ViewerCacheEntry } from "@/lib/public-meetings/verified-viewer";

type Page = { id: string; role: "agenda" | "staff" | "minutes"; page: number; text: string; url: string; sha256: string };
export type CarsonEvidence = { meetingId: string; day: string; item: string; pages: Page[] };
type Pdf = { url: string; sha256: string; pages: string[] };
type Source = { id: string; meetingId: string; bodyId: string; sourceUrl: string; documentType: string; provenance?: { meetingId: string }[] };
const bodyId = "body-carson-city-board-of-supervisors-board-of-supervisors";
const folder = "data/generated";
const maxBytes = 250_000_000;
const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const compact = (text: string) => text.replace(/\s+/g, " ").trim();
const words = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
const label = (day: string) => new Date(day + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", dateStyle: "long" });

function check(ok: unknown, detail: string): asserts ok {
  if (!ok) throw new Error("Carson City evidence unavailable: " + detail);
}
function single<T>(rows: T[], reason: string): T {
  check(rows.length === 1, reason);
  return rows[0];
}
async function json<T>(name: string): Promise<T> {
  return JSON.parse(await readFile(path.join(folder, name + ".json"), "utf8"));
}
function page(pdf: Pdf, index: number, role: Page["role"], passage: string): Page {
  const text = compact(passage);
  check(text && !/[\x00\f]/.test(passage) && text.length <= 12_000, "invalid page excerpt");
  return { id: role + "-" + (index + 1), role, page: index + 1, text, url: pdf.url, sha256: pdf.sha256 };
}

// A blank scan followed by an appendix of comment letters is not minutes.
// Require uninterrupted dated headers, the full title and the next numbered boundary.
function minutesFor(pdf: Pdf, day: string, item: string, title: string): Page[] {
  const pages: string[] = [];
  for (const [i, raw] of pdf.pages.entries()) {
    const header = raw.match(/^\s*CARSON CITY BOARD OF SUPERVISORS\s+Minutes of the ([A-Za-z]+ \d{1,2}, \d{4}) Meeting\s+Page (\d+)\s*/i);
    if (!header || header[1] !== label(day) || Number(header[2]) !== i + 1) break;
    const body = raw.slice(header[0].length);
    if (!body.trim() || /^(?:From:|Subject:|Late Material|Attachments:)/im.test(body)) break;
    pages.push(body);
  }
  const block = pages.join("\f\n");
  const headings = [...block.matchAll(/^[ \t]*(\d{1,2}\.[a-z]?)[ \t]+(?=\S)/gim)];
  const hits = headings.filter(row => row[1].toLowerCase() === item);
  if (hits.length !== 1) return [];
  const first = hits[0];
  const next = headings[headings.indexOf(first) + 1];
  if (!next) return [];
  const section = block.slice(first.index, next.index);
  if (!words(section.slice(first[0].length)).startsWith(words(title))) return [];
  const start = block.slice(0, first.index).split("\f").length - 1;
  const slices = section.trimEnd().split("\f");
  if (slices.length > 10 || slices.some(s => !s.trim())) return [];
  return slices.map((raw, offset) => page(pdf, start + offset, "minutes", raw));
}

/** Keep the proposal, staff analysis and later minutes separate. The input
 * arrays contain native PDF pages in physical order, including blank pages. */
export function selectCarsonPages(day: string, item: string, packet: Pdf, minutes?: Pdf): Page[] {
  check(/^\d{4}-\d{2}-\d{2}$/.test(day) && civicEventDay(day) === day && /^[1-9]\d?\.[a-z]$/.test(item), "invalid date or item");
  const date = label(day);
  const header = compact(packet.pages[0] ?? "");
  check(header.startsWith("CARSON CITY CONSOLIDATED MUNICIPALITY NOTICE OF THE MEETING OF THE BOARD OF SUPERVISORS Day:") &&
    header.includes("Date: " + date + " Time:"), "packet notice does not match");
  const agenda = nativeAgendaRange(packet.pages.slice(0, 20).join("\f"));
  check(agenda, "no bounded front agenda");
  const markers = [...agenda.text.matchAll(/^[ \t]*(\d{1,2}\.[a-z]?)[ \t]+(?=\S)/gim)];
  const match = single(markers.filter(row => row[1].toLowerCase() === item), "missing or ambiguous agenda item");
  const next = markers[markers.indexOf(match) + 1];
  check(next, "unterminated agenda item");
  const segment = agenda.text.slice(match.index, next.index).split(/Click Here for Staff Report/i);
  check(segment.length === 2 && !segment[0].includes("\f"), "unbounded or split agenda title");
  const title = compact(segment[0].slice(match[0].length)).replace(/\s*\([^()]*@[^()]*\)\.?$/, "");
  check(/^For Possible Action:/i.test(title) && title.length > 65 && !title.includes("@"), "insufficient proposal title");
  const index = agenda.firstPage - 1 + agenda.text.slice(0, match.index).split("\f").length - 1;
  const pages = [page(packet, index, "agenda", segment[0])];
  const reports = packet.pages.flatMap((raw, i) =>
    raw.match(/^\s*Agenda Item No:\s*(\d+\.[a-z])\s+STAFF REPORT\b/i)?.[1].toLowerCase() === item ? [i] : []);
  const start = single(reports, "missing or ambiguous staff report");
  const report = compact(packet.pages[start]);
  const description = report.match(/Agenda Title: (.+?) Agenda Action:/i)?.[1];
  check(start > index && report.includes("Report To: Board of Supervisors Meeting Date: " + date + " ") &&
    description && words(description).startsWith(words(title)), "staff date, body or subject mismatch");
  // Never send an unbounded prefix, exhibit or neighboring report. The
  // end of the fourth page can contain the financial impact and alternatives.
  let closed = false;
  for (let i = start; i < start + 4; i++) {
    const raw = packet.pages[i];
    check(raw && !/\bAgenda Item No:/i.test(raw.slice(i === start ? raw.indexOf("STAFF REPORT") : 0)) &&
      raw.trimEnd().split("\n").at(-1)?.trim() === String(i + 1), "unverified staff continuation");
    const text = raw.replace(/\n[ \t]*\d+\s*$/, "").split(/^[ \t]*(?:Attachment\(s\):|Attachments?:|Motion:\s*___|\(Vote Recorded By\))/im);
    if (text[0].trim()) pages.push(page(packet, i, "staff", text[0]));
    if (text.length > 1) {
      closed = true;
      break;
    }
  }
  check(closed && pages.length > 1, "incomplete staff report");
  if (minutes) pages.push(...minutesFor(minutes, day, item, title));
  return pages;
}

export async function loadCarsonEvidence(day: string, item: string): Promise<CarsonEvidence> {
  check(/^\d{4}-\d{2}-\d{2}$/.test(day) && civicEventDay(day) === day && /^[1-9]\d?\.[a-z]$/.test(item), "invalid date or item");
  const meetings = await json<PublicMeetingRecord[]>("public-meetings");
  const meeting = single(meetings.filter(m => m.public_body_id === bodyId && m.meeting_type === "Regular meeting" &&
    m.source_method !== "manual_fixture" && m.meeting_status !== "cancelled" && m.meeting_status !== "rescheduled" &&
    m.meeting_date && civicEventDay(m.meeting_date) === day), "missing or ambiguous regular meeting");
  const clip = meeting.agenda_url?.match(/^https:\/\/carsoncity\.granicus\.com\/AgendaViewer\.php\?view_id=2&clip_id=(\d+)$/)?.[1];
  check(clip && meeting.packet_url && /^https:\/\/d3n9y02raazwpg\.cloudfront\.net\/carsoncity\/[\da-f-]+\.pdf$/.test(meeting.packet_url), "unexpected packet or calendar");
  const sources = (await json<{ records: Source[] }>("public-meeting-source-documents")).records;
  const cache = (await json<{ records: (ViewerCacheEntry & { documentType: string })[] }>("public-meeting-document-cache-index")).records;
  const held = (await json<{ pendingReview: { sourceUrl: string }[] }>("public-meeting-document-association-review-candidates")).pendingReview;
  const blocked = viewerQuarantine();
  const root = await realpath(path.join(folder, "public-meeting-document-cache"));

  async function readPdf(url: string, role: "packet" | "minutes"): Promise<Pdf | undefined> {
    const id = "meeting-source-document-" + hash(url);
    const source = single(sources.filter(row => row.sourceUrl === url), "ambiguous or missing source");
    check(source.id === id && source.meetingId === meeting.id && source.bodyId === bodyId && source.documentType === role &&
      source.provenance?.every(row => row.meetingId === meeting.id) && !held.some(row => row.sourceUrl === url), "document ownership in review");
    const entries = cache.filter(row => row.documentId === id);
    if (role === "minutes" && !entries.length) return;
    const row = single(entries, "missing or ambiguous cached PDF");
    check(row.meetingId === meeting.id && row.documentType === role && row.sourceUrl === url && row.contentType?.startsWith("application/pdf")
      && blocked && blocked.get(id) !== row.contentHash, "untrusted cache record");
    const file = await realpath(row.stableLocalPath);
    const info = await stat(file);
    check(file.startsWith(root + path.sep) && path.basename(file) === row.contentHash + ".pdf" && info.isFile() && info.size <= maxBytes, "invalid cache path or size");
    const bytes = await readFile(file);
    check(hash(bytes) === row.contentHash && pdfEnvelope(bytes) === "pdf", "invalid PDF or hash");
    const native = await extractPdfTextIsolated(file, { maxBytes, maxTextChars: 6_000_000, timeoutMs: 60_000 });
    const pages = popplerPages(native.text, native.pagesDetected);
    check(pages && !native.failureReason && native.backend === "poppler" && !native.truncated &&
      native.pagesProcessed === pages.length && hash(await readFile(file)) === row.contentHash, "incomplete or changed PDF");
    return { url, sha256: row.contentHash, pages };
  }
  const packet = await readPdf(meeting.packet_url, "packet");
  check(packet, "packet required");
  let minutes: Pdf | undefined;
  if (meeting.minutes_url) {
    check(meeting.minutes_url.match(/^https:\/\/carsoncity\.granicus\.com\/MinutesViewer\.php\?view_id=2&clip_id=(\d+)&doc_id=[\da-f-]+$/)?.[1] === clip, "minutes clip mismatch");
    minutes = await readPdf(meeting.minutes_url, "minutes");
  }
  return { day, item, meetingId: meeting.id, pages: selectCarsonPages(day, item, packet, minutes) };
}
