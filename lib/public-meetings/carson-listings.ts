import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { civicEventDay } from "@/lib/events/lifecycle";
import { meetingTime, nevadaMeetingDate } from "./nevada-agency-sources";
import { absolutePublicMeetingPath } from "./shared";
import { viewerQuarantine, type ViewerCacheEntry } from "./verified-viewer";
import { financialPageLabels, type MeetingFiscalPage, type CarsonListingMatch, type PublicMeetingRecord as Meeting } from "./types";

const prefix = "body-carson-city-board-of-supervisors-";
const district = "body-carson-city-school-district-carson-city-school-district-board-of-trustees";
const citySchool = prefix + "carson-city-school-board";
const boards = new Map([[prefix + "board-of-supervisors", "Board of Supervisors"], [prefix + "planning-commission", "Planning Commission"]]);
const sha = (content: Buffer | string) => createHash("sha256").update(content).digest("hex");
const granicus = /^https:\/\/carsoncity\.granicus\.com\/AgendaViewer\.php\?view_id=2&(?:clip|event)_id=\d+$/;
type Evidence = { hash: string; pages: string[] };
type ReadNotice = (m: Meeting, url: string, limit?: number) => Evidence | null;

function currentPdf(e: ViewerCacheEntry) {
  const root = realpathSync(absolutePublicMeetingPath("data/generated/public-meeting-document-cache"));
  const file = realpathSync(e.stableLocalPath);
  if (!file.startsWith(root + path.sep) || path.basename(file) !== e.contentHash + ".pdf" ||
      statSync(file).size > 175_000_000 || sha(readFileSync(file)) !== e.contentHash) return null;
  return file;
}

export type MinutesListing = { id: string; proceedings?: { records: {
  body: string; day: string; meetingId: string; url: string; documentId: string; pdfHash: string; conflict: string | null;
}[] } };

// The dropdown order does not say which board a document belongs to. Carry
// only the labels from the coverage worker's checked headers, tied to these bytes.
export function jointMinutesReader(listings: MinutesListing[], cache: ViewerCacheEntry[], held: Set<string>) {
  const blocked = viewerQuarantine();
  const byUrl = Map.groupBy(cache, e => e.sourceUrl);
  const byId = new Map(listings.map(l => [l.id, l.proceedings?.records]));
  return (m: Meeting): Meeting["minutes_documents"] => {
    const partner = m.public_body_id === prefix + "board-of-supervisors-and-board-of-health" ? "Board of Health"
      : m.public_body_id === prefix + "board-of-supervisors-and-redevelopment-authority" ? "Redevelopment Authority" : null;
    const docs = byId.get(m.id);
    const clip = m.agenda_url?.match(/^https:\/\/carsoncity\.granicus\.com\/AgendaViewer\.php\?view_id=2&clip_id=(\d+)$/)?.[1];
    if (!partner || !clip || !blocked || !m.meeting_date || (m.meeting_status ?? "scheduled") !== "scheduled" ||
        docs?.length !== 2 || new Set(docs.map(d => d.url)).size !== 2 ||
        m.source_urls.filter(u => u.includes("/MinutesViewer.php")).length !== 2 ||
        m.minutes_url && !docs.some(d => d.url === m.minutes_url)) return;
    const result = [];
    for (const body of ["Board of Supervisors", partner]) {
      const d = docs.find(d => d.body === body);
      if (!d || d.day !== civicEventDay(m.meeting_date) || d.meetingId !== m.id || held.has(d.url) ||
          !m.source_urls.includes(d.url) || d.url.match(/^https:\/\/carsoncity\.granicus\.com\/MinutesViewer\.php\?view_id=2&clip_id=(\d+)&doc_id=[a-f0-9-]{36}$/i)?.[1] !== clip) return;
      const entries = byUrl.get(d.url);
      if (entries?.length !== 1) return;
      const [e] = entries;
      if (e.meetingId !== m.id || d.documentId !== e.documentId || e.documentId !== "meeting-source-document-" + sha(d.url) ||
          !e.contentType?.startsWith("application/pdf") || d.pdfHash !== e.contentHash || blocked.get(e.documentId) === e.contentHash) return;
      try { if (!currentPdf(e)) return; } catch { return; }
      result.push({ url: d.url, body, approvalConflict: Boolean(d.conflict) });
    }
    return result;
  };
}

export type FiscalReference = MeetingFiscalPage & { meetingId: string; day: string; number: string; hash: string; url: string; agenda: string };

export function fiscalPageReader(refs: FiscalReference[], cache: ViewerCacheEntry[], held: Set<string>) {
  const blocked = viewerQuarantine();
  const byUrl = Map.groupBy(cache, e => e.sourceUrl);
  const byMeeting = Map.groupBy(refs, r => r.meetingId);
  return (m: Meeting): Meeting["fiscal_pages"] => {
    const rows = byMeeting.get(m.id);
    if (!blocked || !rows?.length || !m.packet_url || !m.agenda_url || !m.meeting_date ||
        !m.source_urls.includes(m.packet_url) || !m.source_urls.includes(m.agenda_url) ||
        (m.meeting_status ?? "scheduled") !== "scheduled" ||
        ![prefix + "board-of-supervisors", prefix + "board-of-supervisors-and-redevelopment-authority",
          prefix + "board-of-supervisors-and-board-of-health"].includes(m.public_body_id) ||
        !/^https:\/\/d3n9y02raazwpg\.cloudfront\.net\/carsoncity\/[\w-]+\.pdf$/.test(m.packet_url) ||
        !granicus.test(m.agenda_url) || held.has(m.packet_url) || held.has(m.agenda_url)) return;
    const current = (url: string) => {
      const entries = byUrl.get(url);
      if (entries?.length !== 1) return;
      const [e] = entries;
      if (e.meetingId === m.id && e.documentId === "meeting-source-document-" + sha(url) &&
          blocked.get(e.documentId) !== e.contentHash) return e;
    };
    const packet = current(m.packet_url), agenda = current(m.agenda_url);
    if (!packet || !agenda || !packet.contentType?.startsWith("application/pdf") ||
        new Set(rows.map(r => r.id)).size !== rows.length ||
        !rows.every(r => r.day === civicEventDay(m.meeting_date!) && r.hash === packet.contentHash && r.url === m.packet_url &&
          r.agendaHash === agenda.contentHash && r.agenda === m.agenda_url && Number.isSafeInteger(r.page) && r.page > 0 &&
          (r.related === undefined || Array.isArray(r.related) && r.related.length <= financialPageLabels.length &&
            r.related.every(p => p && financialPageLabels.includes(p.label) && Number.isSafeInteger(p.page) && p.page > r.page) &&
            new Set(r.related.map(p => p.page)).size === r.related.length))) return;
    try {
      if (!currentPdf(packet) || sha(readFileSync(agenda.stableLocalPath)) !== agenda.contentHash) return;
    } catch { return; }
    return rows.map(({ id, page, agendaHash, related }) => ({ id, page, agendaHash,
      related: related?.map(({ page, label }) => ({ page, label })) }));
  };
}

// Only the worker opens local files. Missing Poppler, stale hashes, ambiguous
// owners and held documents all leave separate listings visible.
export function carsonNoticeReader(cache: ViewerCacheEntry[], held: Set<string>): ReadNotice {
  const byUrl = Map.groupBy(cache, e => e.sourceUrl);
  const blocked = viewerQuarantine();
  return (meeting, url, limit) => {
    const entries = byUrl.get(url);
    if (!blocked || held.has(url) || entries?.length !== 1) return null;
    const [e] = entries;
    if (e.meetingId !== meeting.id || e.documentId !== "meeting-source-document-" + sha(url) ||
        blocked.get(e.documentId) === e.contentHash || !e.contentType?.startsWith("application/pdf")) return null;
    try {
      const file = currentPdf(e);
      if (!file) return null;
      const options = { encoding: "utf8" as const, timeout: 15000, maxBuffer: 1_500_000 };
      const count = Number(execFileSync("pdfinfo", [file], options).match(/^Pages:\s*(\d+)/m)?.[1]);
      const end = limit ?? count;
      if (!Number.isSafeInteger(count) || end > count || end > 10 || end < 1) return null;
      const pages = execFileSync("pdftotext", ["-layout", "-l", String(end), file, "-"], options)
        .split("\f").map(page => page.replace(/\s+/g, " ").trim());
      if (pages.pop() !== "" || pages.length !== end || pages.some(page => page.length < 60)) return null;
      return { pages, hash: e.contentHash };
    } catch { return null; }
  };
}

function publishedStart(m: Meeting, day: string, time: string) {
  const start = meetingTime(day, time);
  return m.meeting_time_known === true && start.meetingTimeKnown && start.meetingDate === m.meeting_date;
}

function samePages(a: Evidence, b: Evidence) {
  return a.pages.length === b.pages.length && a.pages.every((p, n) => p === b.pages[n]) && /\badjournment\b/i.test(a.pages.join(" "));
}

// Keyed by the secondary listing. A match changes browse presentation only.
// The document ledger, votes, attendance and the two original routes stay intact.
export function carsonListingMatches(meetings: Meeting[], hasTopics: Set<string>, read: ReadNotice) {
  const matches = new Map<string, CarsonListingMatch>();
  const candidates = meetings.filter(m => [district, citySchool].includes(m.public_body_id) || boards.has(m.public_body_id));
  const groups = Map.groupBy(candidates, m => (boards.get(m.public_body_id) ?? "school") + "|" + (m.meeting_date && civicEventDay(m.meeting_date)));
  for (const group of groups.values()) {
    if (group.length !== 2 || group[0].id === group[1].id || group.some(m =>
        !m.meeting_date || (m.meeting_status ?? "scheduled") !== "scheduled" || /cancel|postpone|rescheduled|special meeting/i.test(m.title))) continue;
    const day = civicEventDay(group[0].meeting_date!)!;
    if (!day || day < "2026-01-01") continue;
    const school = group.find(m => m.public_body_id === district);
    const city = group.find(m => m.public_body_id === citySchool);
    if (school && city) {
      if (!school.packet_url || !/^https:\/\/drive\.google\.com\/uc\?export=download&id=[\w-]+$/.test(school.packet_url) ||
          !school.source_urls.includes("https://www.carsoncityschools.com/our-district/school-board") ||
          !city.agenda_url || !granicus.test(city.agenda_url)) continue;
      const agenda = read(city, city.agenda_url);
      if (!agenda || agenda.pages.length < 2) continue;
      const packet = read(school, school.packet_url, agenda.pages.length);
      if (!packet || !samePages(agenda, packet)) continue;
      const heading = agenda.pages[0];
      if (!/^CARSON CITY SCHOOL DISTRICT\b/i.test(heading) || !heading.includes("SCHOOL BOARD MEETING") ||
          nevadaMeetingDate(heading.slice(0, 230)) !== day) continue;
      const calls = [...heading.matchAll(/CALL BOARD (WORKSHOP|MEETING) TO ORDER\s*[-–]\s*(\d{1,2}:\d{2}\s*[AP]\.?M\.?)/ig)];
      const regular = calls.find(c => c[1].toUpperCase() === "MEETING");
      if (!regular || !publishedStart(city, day, calls[0][2]) ||
          (school.meeting_date !== day && !publishedStart(school, day, regular[2]))) continue;
      const [main, other] = hasTopics.has(city.id) && !hasTopics.has(school.id) ? [city, school] : [school, city];
      matches.set(other.id, { primaryId: main.id, kind: "school_notice", pages: agenda.pages.length, hashes: [agenda.hash, packet.hash],
        noticeStart: city.meeting_date!,
        timeNote: calls.length === 2 ? `Workshop at ${calls[0][2]} Regular meeting at ${regular[2]}` : undefined });
      continue;
    }

    const name = boards.get(group[0].public_body_id);
    if (!name || group.some(m => m.public_body_id !== group[0].public_body_id)) continue;
    const calendar = group.find(m => /-city-calendar-\d+$/.test(m.id));
    if (calendar) {
      const main = group.find(m => m !== calendar)!;
      const event = calendar.id.split("-").at(-1)!;
      if (calendar.agenda_url || calendar.packet_url || calendar.minutes_url || calendar.video_url || hasTopics.has(calendar.id) ||
          calendar.title !== name || !calendar.source_urls.some(u => u === "https://www.carsoncity.gov/Home/Components/Calendar/Event/" + event + "/14") ||
          !main.agenda_url || !granicus.test(main.agenda_url) || !main.packet_url || main.meeting_type !== "Regular meeting") continue;
      const packet = read(main, main.packet_url, 1);
      const header = packet?.pages[0].match(/^CARSON CITY CONSOLIDATED MUNICIPALITY NOTICE OF THE MEETING OF THE (.*?) Day: [A-Z]+ Date: (.*?) Time: Beginning at (\d{1,2}:\d{2}\s*[ap]m)\b/i);
      if (!packet || !header || header[1] !== name.toUpperCase() || nevadaMeetingDate(header[2]) !== day ||
          !group.every(m => publishedStart(m, day, header[3]))) continue;
      matches.set(calendar.id, { primaryId: main.id, kind: "city_calendar", pages: 1, hashes: [packet.hash] });
      continue;
    }

    // Separate recordings can cover the same notice. Keep both videos available.
    const primary = group.filter(m => m.minutes_url);
    if (name !== "Board of Supervisors" || primary.length !== 1 || !group[0].packet_url || group[0].packet_url !== group[1].packet_url ||
        group.some(m => m.meeting_type !== "Regular meeting" || !m.video_url || !m.agenda_url ||
          !granicus.test(m.agenda_url) || !m.agenda_url.includes("clip_id=")) || group[0].video_url === group[1].video_url) continue;
    const [one, two] = group.map(m => read(m, m.agenda_url!));
    if (!one || !two || !samePages(one, two) || !one.pages[0].includes("NOTICE OF THE MEETING OF THE BOARD OF SUPERVISORS Day:") ||
        nevadaMeetingDate(one.pages[0].slice(0, 230)) !== day) continue;
    const time = one.pages[0].match(/Time: Beginning at (\d{1,2}:\d{2}\s*[ap]m)\b/i)?.[1];
    if (!time || !meetingTime(day, time).meetingTimeKnown) continue;
    const secondary = group.find(m => m !== primary[0])!;
    matches.set(secondary.id, { primaryId: primary[0].id, kind: "recordings", pages: one.pages.length, hashes: [one.hash, two.hash],
      noticeStart: meetingTime(day, time).meetingDate });
  }
  return matches;
}
