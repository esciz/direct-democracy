import clark from "../../data/seed/clark-calendar-observations.json";
import eureka from "../../data/seed/eureka-calendar-observations.json";
import observations from "../../data/seed/washoe-calendar-observations.json";
import { createHash } from "node:crypto";
import { legistarMeetingDocuments } from "./document-links";
import { nevadaMeetingDate, sourceLinks, type NevadaAgencyMeeting } from "./nevada-agency-sources";
import { normalizeWhitespace, slugify, stripHtml } from "./shared";
import type { PublicMeetingRecord, PublicMeetingSourceSeed } from "./types";

export type PriorityMeeting = NevadaAgencyMeeting & { aliasMeetingIds?: string[]; sourceIdentityEvidence?: string[]; sourceMeetingId?: number; sourceCommitteeId?: number; retainedMetadataPaths?: string[] };
type FetchText = (url: string) => Promise<string>;
const clean = (value: string) => normalizeWhitespace(stripHtml(value).replace(/&nbsp;/gi, " ").replace(/&#(\d+);/g, (_, c) => String.fromCodePoint(Number(c))));
const hash = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 12);
const day = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
export function priorityMeetingTime(date: string, value: string) {
  const m = clean(value).match(/\b(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap])\.?m\.?/i);
  if (!m || +m[1] > 12 || +m[1] < 1 || +m[2] > 59) return { meetingDate: date, meetingTimeKnown: false };
  const zone = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", timeZoneName: "shortOffset" }).formatToParts(new Date(`${date}T20:00:00Z`)).find((p) => p.type === "timeZoneName")?.value;
  return { meetingDate: new Date(`${date}T${String(+m[1] % 12 + (m[3].toLowerCase() === "p" ? 12 : 0)).padStart(2, "0")}:${m[2]}:00${zone === "GMT-7" ? "-07:00" : "-08:00"}`).toISOString(), meetingTimeKnown: true };
}
function record(seed: PublicMeetingSourceSeed, identity: string, title: string, date: string, source: string, body = seed.name): PriorityMeeting {
  return { id: `meeting-${seed.id}-${identity}`, sourceId: seed.id, publicBodyName: body, jurisdiction: seed.jurisdiction, level: seed.level,
    meetingDate: date, meetingType: title, title: title.startsWith(body) ? title : `${body} — ${title}`, agendaUrl: null, minutesUrl: null, packetUrl: null, videoUrl: null,
    sourceUrl: source, sourceUrls: [source], sourceDocumentCount: 0, meetingSummary: "Published on the official meeting calendar. Check the linked notice for final attendance and public comment instructions.",
    meetingStatus: /cancelled|canceled/i.test(title) ? "cancelled" : /rescheduled|postponed/i.test(title) ? "rescheduled" : "scheduled", meetingTimeKnown: false, location: null };
}
function finish(rows: PriorityMeeting[]) { return rows.map((r) => ({ ...r, sourceUrls: [...new Set([...r.sourceUrls, r.agendaUrl, r.minutesUrl, r.packetUrl, r.videoUrl].filter((u): u is string => Boolean(u)))], sourceDocumentCount: [r.agendaUrl, r.minutesUrl, r.packetUrl].filter(Boolean).length })); }
function schoolBody(seed: PublicMeetingSourceSeed, title: string) {
  let body = title.replace(/^[\s-]*(?:(?:agenda|amended|addendum|cancelled|canceled)[, :–-]*\s*)+/gi, "").replace(/,?\s+\d{1,2}:\d{2}\s*[ap]\.?m\.?\s*$/i, "").replace(/\s+of Washoe County\b/i, "").replace(/,?\s+(?:Public Input\s+)?Meeting$/i, "").trim();
  if (/board|work session|oath of office/i.test(body) && !/committee|commission|alliance|panel/i.test(body)) return seed.name;
  body = body.replace(/\s+(?:regular meeting)$/i, "");
  return `${seed.jurisdiction.replace(/, NV$/, "")} — ${body}`;
}
function matchTitle(title: string) { return title.toLowerCase().replace(/amended|addendum|agenda|cancelled|canceled|regular|meeting|of|the|washoe county|board|trustees|school|district/g, " ").replace(/[^a-z]/g, ""); }

/** Finalsite's rendered public occurrence IDs contain exact UTC times, not recurrence guesses. */
export function parsePrioritySchoolCalendar(html: string, seed: PublicMeetingSourceSeed, url: string): PriorityMeeting[] {
  const records: PriorityMeeting[] = [];
  for (const m of html.matchAll(/<a\b([^>]*data-occur-id=["'][^"']+["'][^>]*)>([\s\S]*?)<\/a>/gi)) {
    const occurrence = m[1].match(/data-occur-id=["']([^"']+)/)?.[1];
    const title = clean(m[2]);
    const parts = occurrence?.split("_");
    if (!parts || parts.length < 3 || !Number.isFinite(Date.parse(parts[1])) || !/meeting|committee|commission|board|council/i.test(title)) continue;
    const localContext = html.slice(m.index!, Math.min(html.indexOf('class="fsCalendarDate"', m.index! + m[0].length) > 0 ? html.indexOf('class="fsCalendarDate"', m.index! + m[0].length) : html.length, m.index! + 2300));
    const r = record(seed, `finalsite-${parts[0]}-${day(parts[1])}`, title, parts[1], url, schoolBody(seed, title));
    r.meetingTimeKnown = true;
    r.location = clean(localContext.match(/<div class="fsLocation">([\s\S]*?)<\/div>/)?.[1] ?? "") || null;
    r.meetingSummary = "Dated meeting listed on the district calendar. The district considers meeting arrangements tentative until its agenda is posted.";
    records.push(r);
  }
  return finish([...new Map(records.map((r) => [r.id, r])).values()]);
}

type DiligentListing = { id: string; title: string; date: string; url: string };
export function parseDiligentListing(html: string, base: string): DiligentListing[] {
  const rows: DiligentListing[] = [];
  for (const m of html.matchAll(/<button\b[^>]*onclick=["'][^"']*meetingClick\(this,\s*(\d+)[^>]*>([\s\S]*?)<\/button>/gi)) {
    const date = nevadaMeetingDate(clean(m[2])); const title = clean(m[2].match(/class="meeting-list-item-button-name"[^>]*>([\s\S]*?)<\/span>/)?.[1] ?? "");
    if (date && title) rows.push({ id: m[1], title, date, url: new URL(`/Portal/MeetingInformation.aspx?Id=${m[1]}`, base).toString() });
  }
  for (const link of sourceLinks(html, base)) {
    if (!/MeetingInformation\.aspx/i.test(link.href)) continue;
    const id = new URL(link.href).searchParams.get("Id"); const date = nevadaMeetingDate(link.label);
    if (id && date) rows.push({ id, title: link.label.replace(/\s*-\s*[A-Z][a-z]{2}\s+\d{1,2}\s+20\d{2}.*$/, ""), date, url: link.href });
  }
  return [...new Map(rows.map((r) => [r.id, r])).values()];
}

type DiligentDocument = { Html?: string; Id: number; MeetingId: number; DocumentType: number; Format: string; Type: number; Name: string; PublicReleaseDelayDateString?: string };
export function attachDiligentDocuments(r: PriorityMeeting, payload: { Documents?: DiligentDocument[] }, id: number, base: string) {
  // These are the explicitly published OPEN document types in the vendor's public viewer.
  // Closed-session types and drafts are never selected. The API's IsPublic field is false
  // for its rendered outputs even when the public viewer exposes them. Prefer the
  // viewer's accessible HTML: some school minutes PDFs include hundreds of MB of
  // attachments, while their HTML contains the same published minutes directly.
  const rank = new Map([[4, 1], [1, 2], [10, 1], [9, 2], [53, 3], [55, 4]]);
  for (const doc of [...(payload.Documents ?? [])].sort((a, b) => (rank.get(a.DocumentType) ?? 0) - (rank.get(b.DocumentType) ?? 0))) {
    if (doc.MeetingId !== id || !rank.has(doc.DocumentType) || !Number.isSafeInteger(doc.Id) || doc.Id <= 0) continue;
    const html = [1, 9, 55].includes(doc.DocumentType);
    if (html ? !["docx", "html"].includes(doc.Format) : doc.Format !== "pdf") continue;
    if (doc.PublicReleaseDelayDateString && !(Date.parse(doc.PublicReleaseDelayDateString) <= Date.now())) continue;
    const url = new URL(html ? `/document/${doc.Id}` : `/document/${doc.Id}/${encodeURIComponent(`${doc.Name} - ${doc.Type === 2 ? "Minutes" : "Agenda"}.pdf`)}`, base).toString();
    if (doc.Type === 1 && [1, 4].includes(doc.DocumentType)) r.agendaUrl = url;
    else if (doc.Type === 2 && [9, 10, 53, 55].includes(doc.DocumentType)) r.minutesUrl = url;
    else continue;
    // Keep the public PDF available for evidence and as a fallback even when
    // the smaller accessible HTML version wins the primary link.
    if (!html && !r.sourceUrls.includes(url)) r.sourceUrls.push(url);
  }
}
// WCSD also publishes a dated next-meeting heading in the preceding board
// documents. Only use the open, released HTML selected for that same meeting.
function nextTrusteeDate(row: PriorityMeeting, documents: DiligentDocument[], today: string) {
  const dates = new Map<string, string>();
  for (const d of documents) {
    if (!d.Html || ![1, 9, 55].includes(d.DocumentType)) continue;
    const link = d.Type === 2 ? row.minutesUrl : row.agendaUrl;
    if (!link?.endsWith("/document/" + d.Id) || nevadaMeetingDate(d.Name) !== day(row.meetingDate)) continue;
    for (const heading of d.Html.matchAll(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi)) {
      const text = clean(heading[1]);
      if (!/^Next Meeting Announcement\s*[-–—:]\s*[a-z]+ \d{1,2}, 20\d\d$/i.test(text)) continue;
      const date = nevadaMeetingDate(text);
      if (date) dates.set(date, link);
    }
  }
  if (dates.size !== 1) return;
  const [[date, link]] = dates;
  if (date <= day(row.meetingDate) || date < today || Date.parse(date) - Date.parse(today) > 90 * 86400000) return;
  return { date, link };
}

async function schoolMeetings(seed: PublicMeetingSourceSeed, fetchText: FetchText, now: Date, warn: (message: string) => void) {
  const calendar = seed.id.startsWith("clark") ? "https://www.ccsd.net/about/school-board" : seed.meetingIndexUrl!;
  const calendars: PriorityMeeting[] = [];
  const { district, observedOn } = observations;
  const washoe = seed.id === "washoe-county-school-district";
  const today = day(now.toISOString());
  for (const page of new Set(washoe ? [calendar, district.calendar] : [calendar])) {
    try {
      const entries = parsePrioritySchoolCalendar(await fetchText(page), seed, page);
      if (!entries.length) warn(`No dated school calendar entries at ${page}.`);
      const existing = new Set(calendars.map(c => c.id));
      calendars.push(...entries.filter(c => !existing.has(c.id)));
      if (calendars.some(c => c.publicBodyName === seed.name && day(c.meetingDate) >= today)) break;
    } catch (error) { warn(`School calendar unavailable at ${page}. ${String(error)}`); }
  }
  const host = seed.id.startsWith("clark") ? "https://ccsd.community.diligentoneplatform.com" : "https://washoeschools.community.diligentoneplatform.com";
  const listingUrl = `${host}/Portal/MeetingInformation.aspx`;
  let list: DiligentListing[] = [];
  try { list = parseDiligentListing(await fetchText(listingUrl), listingUrl); } catch (e) { warn(`Meeting archive listing failed: ${String(e)}`); }
  const earliest = `${now.getUTCFullYear() - 1}-01-01`;
  const listings = list.filter((r) => r.date >= earliest).sort((a, b) => b.date.localeCompare(a.date));
  if (washoe && today >= observedOn) {
    const [id, start] = district.occurrence.split("_");
    const date = day(start);
    const liveBoard = calendars.some(c => c.publicBodyName === seed.name && day(c.meetingDate) >= today);
    const posted = listings.some(r => r.date === date && schoolBody(seed, r.title) === seed.name);
    if (!liveBoard && !posted && Date.parse(start) > now.getTime()) {
      const r = record(seed, `finalsite-${id}-${date}`, district.title, start, district.calendar);
      r.meetingTimeKnown = true;
      r.location = district.location;
      calendars.push(reviewedPlan(r, "The district considers arrangements tentative until the agenda is posted."));
      warn(`Using one future trustee meeting checked on ${observedOn}. The live calendar has not verified this date.`);
    }
  }
  if (!listings.length && !calendars.length) throw new Error("No dated district calendar or meeting archive entries");
  const result: PriorityMeeting[] = [];
  const recentCutoff = now.getTime() - 120 * 86400000;
  const recent = listings.filter((r) => Date.parse(r.date) >= recentCutoff).slice(0, 80);
  const historical = listings.filter((r) => Date.parse(r.date) < recentCutoff);
  const rotation = historical.length ? (Math.floor(now.getTime() / 86400000) * 12) % historical.length : 0;
  const backfill = Array.from({ length: Math.min(12, historical.length) }, (_, i) => historical[(rotation + i) % historical.length]);
  const detailIds = new Set([...recent, ...backfill].map((r) => r.id));
  const latestBoard = washoe && listings.find(l => l.date < today && /^(?:AMENDED\s+)?Board of Trustees Regular Meeting$/i.test(l.title));
  let announced: ReturnType<typeof nextTrusteeDate>;
  for (const listing of listings) {
    const r = record(seed, `diligent-${listing.id}`, listing.title, listing.date, listing.url, schoolBody(seed, listing.title));
    const matches = calendars.filter((c) => day(c.meetingDate) === listing.date && c.publicBodyName === r.publicBodyName && matchTitle(c.meetingType ?? "") === matchTitle(listing.title));
    const sameCalendarListings = listings.filter((other) => other.date === listing.date && schoolBody(seed, other.title) === r.publicBodyName && matchTitle(other.title) === matchTitle(listing.title));
    const amended = sameCalendarListings.filter((other) => /^AMENDED\b/i.test(other.title));
    const ownsCalendarAlias = sameCalendarListings.length === 1 || (amended.length === 1 && amended[0].id === listing.id);
    if (matches.length === 1 && ownsCalendarAlias) { const c = matches[0]; Object.assign(r, { meetingDate: c.meetingDate, meetingTimeKnown: c.meetingTimeKnown, location: c.location, aliasMeetingIds: [c.id], sourceIdentityEvidence: [`Official district calendar and public portal agree on body, meeting type and local day ${listing.date}.`], sourceUrls: [...r.sourceUrls, ...c.sourceUrls] }); }
    // Recent notices plus a deterministic daily rotating historical batch keep late
    // minutes discoverable without refetching the complete archive every six hours.
    if (detailIds.has(listing.id)) {
      try {
        const data = JSON.parse(await fetchText(`${host}/Services/MeetingsService.svc/meetings/${listing.id}/meetingData`));
        if (data.Id !== +listing.id || nevadaMeetingDate(data.Name ?? "") !== listing.date) throw new Error("Meeting detail identity/date differs from its public listing");
        Object.assign(r, priorityMeetingTime(listing.date, data.Time ?? "")); r.location = data.Location || r.location;
        const documents = JSON.parse(await fetchText(`${host}/Services/MeetingsService.svc/meetings/${listing.id}/meetingDocuments`));
        attachDiligentDocuments(r, documents, +listing.id, host);
        if (listing === latestBoard) announced = nextTrusteeDate(r, documents.Documents ?? [], today);
      } catch (e) { warn(`${seed.id} meeting ${listing.id}: ${String(e)}`); }
    }
    if (r.aliasMeetingIds?.length && matches[0] && Date.parse(r.meetingDate) !== Date.parse(matches[0].meetingDate)) {
      r.aliasMeetingIds = []; r.sourceIdentityEvidence = [];
    }
    result.push(r);
  }
  const aliases = new Set(result.flatMap((r) => r.aliasMeetingIds ?? []));
  const rows = [...result, ...calendars.filter((c) => !aliases.has(c.id))];
  if (announced) {
    const { date, link } = announced;
    const board = rows.filter(r => r.publicBodyName === seed.name && day(r.meetingDate) >= today);
    // A posted notice, including a cancellation or changed time, takes priority.
    const match = board.find(r => day(r.meetingDate) === date && r.meetingSummary?.startsWith("Schedule checked on "));
    if (match) {
      match.sourceUrls.push(link);
      match.sourceIdentityEvidence?.push(`The district also announced ${date} in ${link}.`);
    } else if (!board.length) {
      const r = record(seed, `announcement-${date}`, "Announced board meeting", date, link);
      r.meetingSummary = "The board announced its next meeting in an earlier meeting document. Confirm the time and arrangements on the district calendar.";
      r.sourceIdentityEvidence = [`The preceding regular meeting expressly announced ${date} in ${link}.`];
      r.sourceUrls.push(calendar);
      rows.push(r);
    }
  }
  return finish(rows);
}

// On some networks the public browser calendar is reachable but the scheduled
// reader is denied. Preserve the observed identities, never generate recurrence
// dates, and never let a saved plan override a live cancellation or a new time.
function reviewedPlan(row: PriorityMeeting, detail: string) {
  row.meetingSummary = `Schedule checked on ${observations.observedOn}. ${detail} Confirm the current notice before attending.`;
  row.sourceIdentityEvidence = [`Calendar observed ${observations.observedOn} at ${row.sourceUrl}`];
  return row;
}

const noticePage = "https://washoelife.washoecounty.gov/category/washoe-county/board-of-county-commissioners/commission-agenda/";
const noticeFeed = noticePage + "feed/";

// Washoe Life is published by the county. Use its explicit meeting sentence,
// never the article's publication date, inferred weekdays or unlinked text.
export function parseWashoeNotices(html: string, seed: PublicMeetingSourceSeed, now: Date) {
  if (seed.id !== "washoe-county-commission") return [];
  const events = new Map<string, PriorityMeeting>();
  for (const article of html.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)) {
    const text = clean(article[1]);
    const dateTime = text.match(/\bWashoe County Board of (?:County )?Commissioners (?:Regular )?Meeting (will be|scheduled for) ([a-z]+ \d{1,2}, 20\d\d) at (\d\d?:\d\d\s*[ap]\.?m\.?)(?:\s|$)/i);
    if (!dateTime) continue;
    const date = nevadaMeetingDate(dateTime[2]);
    const cancelled = /\b(cancelled|canceled)\b/i.test(text);
    if (!date || /postponed|rescheduled/i.test(text) || (!cancelled && dateTime[1].toLowerCase() !== "will be")) continue;
    const start = priorityMeetingTime(date, dateTime[3]);
    if (!start.meetingTimeKnown || Date.parse(start.meetingDate) <= now.getTime()) continue;
    const sources = [...new Set(sourceLinks(article[1], noticePage).map(l => l.href).filter(href => {
      const target = new URL(href);
      return target.origin === "https://washoelife.washoecounty.gov" && /^\/washoe-county\/(?:board-of-county-commissioners\/(?:commission-agenda\/)?)?(?:upcoming|cancelled|canceled)-board-of-county-commissioners-[a-z0-9-]+\/$/.test(target.pathname);
    }))];
    if (sources.length !== 1) continue;
    const row = record(seed, `notice-${hash(start.meetingDate)}`, cancelled ? "Cancelled meeting" : observations.commission.body, date, sources[0], observations.commission.body);
    Object.assign(row, start);
    row.meetingSummary = cancelled ? "The county published a cancellation for this time." : "The county announced this start time in Washoe Life. Check the linked notice before attending.";
    row.sourceUrls.push(noticePage, observations.commission.calendar);
    row.sourceIdentityEvidence = [`County notice gives the exact body and start ${row.meetingDate}.`];
    if (!events.has(row.id) || cancelled) events.set(row.id, row);
  }
  return [...events.values()];
}

// Washoe Life also publishes these notices in a separate, bounded RSS listing.
// Never read pubDate as the meeting start or use an unrelated county news feed.
export function parseWashoeNoticeFeed(xml: string, seed: PublicMeetingSourceSeed, now: Date) {
  if (!/<rss\b/i.test(xml) || !xml.includes(`<atom:link href="${noticeFeed}" rel="self"`)) throw new Error("Unrecognized Washoe commission RSS feed");
  const articles = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].slice(0, 20).flatMap(([, item]) => {
    const link = item.match(/<link>(https:\/\/washoelife\.washoecounty\.gov\/[a-z0-9/-]+)<\/link>/i)?.[1];
    const description = item.match(/<description>\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*<\/description>/i)?.[1];
    if (!link || !description || !/<category><!\[CDATA\[Commission Agenda\]\]><\/category>/i.test(item)) return [];
    const title = clean(item.match(/<title>([\s\S]+?)<\/title>/i)?.[1] ?? "");
    return [`<article><a href="${link}">${title}</a> ${description}</article>`];
  });
  if (!articles.length) throw new Error("No recognizable articles in the commission RSS feed");
  const rows = parseWashoeNotices(articles.join(""), seed, now);
  for (const row of rows) row.sourceUrls.push(noticeFeed);
  return rows;
}

function mergeWashoeNotices(rows: PriorityMeeting[], notices: PriorityMeeting[], warn: (message: string) => void) {
  const result = [...rows];
  for (const notice of notices) {
    const sameDay = rows.filter(r => r.publicBodyName === notice.publicBodyName && day(r.meetingDate) === day(notice.meetingDate));
    const exact = sameDay.filter(r => r.meetingTimeKnown && Date.parse(r.meetingDate) === Date.parse(notice.meetingDate));
    if (!sameDay.length) { result.push(notice); continue; }
    if (exact.length !== 1) { warn(`Check conflicting or ambiguous county starts for ${day(notice.meetingDate)}.`); continue; }
    const [owner] = exact;
    if (notice.meetingStatus === "cancelled") owner.meetingStatus = "cancelled";
    if (owner.meetingSummary?.startsWith("Schedule checked on ")) owner.meetingSummary = notice.meetingSummary;
    if (owner.meetingStatus === "cancelled") owner.meetingSummary = "A county source reports this meeting as cancelled. Check the linked notice.";
    owner.aliasMeetingIds = [notice.id];
    owner.sourceUrls.push(...notice.sourceUrls);
    owner.sourceIdentityEvidence = [...(owner.sourceIdentityEvidence ?? []), ...(notice.sourceIdentityEvidence ?? [])];
  }
  return finish(result);
}

async function legistarMeetings(seed: PublicMeetingSourceSeed, fetchText: FetchText, now: Date, warn: (message: string) => void) {
  const url = new URL("Calendar.aspx", seed.meetingIndexUrl!).toString();
  const { commission, observedOn } = observations;
  let rows: PriorityMeeting[] = [];
  try {
    rows = parseLegistarCalendar(await fetchText(url), seed, url);
    if (!rows.length) throw new Error("No identifiable calendar entries");
  } catch (error) {
    if (seed.id === "clark-county-commission" && url === clark.calendar && day(now.toISOString()) >= clark.observedOn) {
      warn(`Live Clark calendar unavailable. ${String(error)} Last checked ${clark.observedOn}. No future dates inferred.`);
      return finish(clark.events.map(e => {
        const query = `ID=${e.id}&GUID=${e.guid}`;
        const row = record(seed, `legistar-${e.id}`, e.body, e.date, url, e.body);
        Object.assign(row, priorityMeetingTime(e.date, e.time));
        row.agendaUrl = new URL(`View.ashx?M=A&${query}`, url).href;
        row.sourceUrls.push(new URL(`View.ashx?M=AADA&${query}`, url).href, new URL(`View.ashx?M=IC&${query}`, url).href);
        row.meetingSummary = `Schedule checked on ${clark.observedOn}. The calendar and agenda establish a scheduled meeting. Attendance and outcomes require separate evidence.`;
        row.sourceIdentityEvidence = [`Clark County calendar, 2026 view, checked ${clark.observedOn}.`];
        return row;
      }));
    }
    if (seed.id !== "washoe-county-commission" || url !== commission.calendar) throw error;
    warn(`Live commission calendar unavailable. ${String(error)}`);
  }
  if (url !== commission.calendar || seed.id !== "washoe-county-commission") return rows;
  let notices: PriorityMeeting[] = [];
  try {
    const html = await fetchText(noticePage);
    if (!/<article\b/i.test(html)) throw new Error("Missing Washoe Life articles");
    notices = parseWashoeNotices(html, seed, now);
  } catch (error) {
    warn(`County notice page unavailable. ${String(error)}`);
    try {
      notices = parseWashoeNoticeFeed(await fetchText(noticeFeed), seed, now);
      warn(`Checked the official commission RSS feed at ${noticeFeed}. Found ${notices.length} upcoming notice(s).`);
    } catch (rssError) { warn(`County notice feed unavailable. ${String(rssError)}`); }
  }
  // Legistar's default view may be a prior year. Do not append any saved
  // events once its live view covers that year, even if a row disappeared.
  if (day(now.toISOString()) < observedOn ||
      rows.some(r => day(r.meetingDate).startsWith(commission.range + "-"))) {
    if (!rows.length && !notices.length) throw new Error("No current commission calendar available");
    return mergeWashoeNotices(rows, notices, warn);
  }
  const planned: PriorityMeeting[] = [];
  for (const event of commission.events) {
    const date = nevadaMeetingDate(event.date);
    if (!date?.startsWith(commission.range + "-")) continue;
    const start = priorityMeetingTime(date, event.time);
    if (!start.meetingTimeKnown || Date.parse(start.meetingDate) <= now.getTime()) continue;
    const r = record(seed, `legistar-${event.id}`, event.note || commission.body, date, url, commission.body);
    if (rows.some(live => live.id === r.id)) continue;
    Object.assign(r, start);
    r.sourceUrls.push(new URL(`View.ashx?M=IC&ID=${event.id}&GUID=${event.guid}`, url).href);
    planned.push(reviewedPlan(r, `Select ${commission.range} on the county calendar.`));
  }
  if (!planned.length && !rows.length && !notices.length) throw new Error("No remaining reviewed events or live commission calendar");
  if (planned.length) {
    warn(`Using ${planned.length} future county events checked on ${observedOn}. The live calendar has not verified this year.`);
    // An advertised reading can corroborate a date. It cannot establish a
    // start time, create a meeting, confirm attendance or establish a vote.
    const notice = "https://washoecounty.gov/bcc/ordinance-changes.php";
    try {
      const html = clean(await fetchText(notice));
      const dates = new Set([...html.matchAll(/\bBCC (?:First|Second) Reading:\s*([A-Za-z]+ \d{1,2}, 20\d{2})\b/gi)].map(m => nevadaMeetingDate(m[1])));
      for (const r of planned) {
        const date = day(r.meetingDate);
        if (!dates.has(date) || planned.filter(other => day(other.meetingDate) === date).length !== 1) continue;
        r.sourceUrls.push(notice);
        r.sourceIdentityEvidence?.push(`The county ordinance page separately lists a reading on ${date}.`);
      }
    } catch (error) { warn(`Ordinance date check unavailable. ${String(error)}`); }
  }
  return mergeWashoeNotices([...rows, ...planned], notices, warn);
}

/** Numeric dates and scheduled rows without a public detail link are legitimate calendar records. */
export function parseLegistarCalendar(html: string, seed: PublicMeetingSourceSeed, url: string): PriorityMeeting[] {
  const rows: PriorityMeeting[] = [];
  for (const m of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...m[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => c[1]);
    if (cells.length < 5) continue;
    const links = sourceLinks(m[1], url);
    const sameSite = links.filter(l => new URL(l.href).origin === new URL(url).origin);
    const ical = sameSite.find(l => /\/View\.ashx$/i.test(new URL(l.href).pathname) && new URL(l.href).searchParams.get("M") === "IC");
    const detail = sameSite.find(l => /\/MeetingDetail\.aspx$/i.test(new URL(l.href).pathname));
    const identity = new URL(ical?.href ?? detail?.href ?? url).searchParams.get("ID");
    const date = nevadaMeetingDate(clean(cells[1])); const body = clean(cells[0]);
    if (!identity || !/^\d+$/.test(identity) || !date || !body || (detail && new URL(detail.href).searchParams.get("ID") !== identity)) continue;
    const r = record(seed, `legistar-${identity}`, body, date, detail?.href ?? url, body);
    Object.assign(r, priorityMeetingTime(date, cells[3])); r.location = clean(cells[4]) || null;
    if (/cancelled|canceled/i.test(clean(m[1]))) r.meetingStatus = "cancelled";
    const { accessibleUrl, ...documents } = legistarMeetingDocuments(links, url, identity);
    Object.assign(r, documents);
    if (accessibleUrl) r.sourceUrls.push(accessibleUrl);
    for (const l of links) {
      if (/video|media/i.test(l.label) && !/not available/i.test(l.label)) r.videoUrl = l.href;
    }
    if (ical) r.sourceUrls.push(ical.href);
    rows.push(r);
  }
  return finish(rows);
}

export function parseOnBaseMeetings(html: string, seed: PublicMeetingSourceSeed, url: string): PriorityMeeting[] {
  const rows: PriorityMeeting[] = [];
  for (const m of html.matchAll(/<tr\b[^>]*data-meeting-id="(\d+)"[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...m[2].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => clean(c[1]));
    const date = nevadaMeetingDate(cells[2] ?? ""); if (!date || !cells[0] || !cells[1] || /^pre[- ]?checks?\b|\btest meeting\b/i.test(cells[0])) continue;
    const r = record(seed, `onbase-${m[1]}`, cells[0], date, `${url.replace(/\/$/, "")}/#meeting-${m[1]}-row`, cells[1]);
    Object.assign(r, priorityMeetingTime(date, cells[2]));
    for (const link of sourceLinks(m[2], url)) {
      const fileName = decodeURIComponent(new URL(link.href).pathname);
      // OnBase's public download page redirects to this byte route in its own JS.
      // Keep agenda packets separate from the shorter agenda document.
      const documentUrl = link.href.replace(/\/Documents\/DownloadFile\//i, "/Documents/DownloadFileBytes/");
      if (/DownloadFile/i.test(link.href) && /_Agenda_(?!Packet_)/i.test(fileName)) r.agendaUrl = documentUrl;
      else if (/^agenda$/i.test(link.label) && !r.agendaUrl) r.agendaUrl = documentUrl;
      else if (/agenda packet/i.test(link.label) || /_Agenda_Packet_/i.test(fileName)) r.packetUrl = documentUrl;
      else if (/DownloadFile/i.test(link.href) && /_Minutes_(?!Packet_)/i.test(fileName)) r.minutesUrl = documentUrl;
      else if (/^minutes$/i.test(link.label) && !r.minutesUrl) r.minutesUrl = documentUrl;
      else if (/Minutes_Packet_/i.test(fileName) && !r.minutesUrl) r.minutesUrl = documentUrl;
      else if (/media|video/i.test(link.label)) r.videoUrl = link.href;
    }
    if (seed.id === "sparks-city-council") {
      // Sparks' published PDF byte routes currently return its NotFound page. Its
      // public meeting viewer exposes the same agenda/minutes as accessible HTML.
      const root = url.replace(/\/$/, "");
      if (r.agendaUrl) { r.sourceUrls.push(r.agendaUrl); r.agendaUrl = `${root}/Documents/ViewAgenda?meetingId=${m[1]}&type=HTML&doctype=1`; }
      if (r.minutesUrl) { r.sourceUrls.push(r.minutesUrl); r.minutesUrl = `${root}/Documents/ViewAgenda?meetingId=${m[1]}&type=HTML&doctype=2`; }
    }
    rows.push(r);
  }
  return finish(rows);
}

function nsheBody(title: string) { return /board of regents/i.test(title) ? "Nevada System of Higher Education Board of Regents" : `NSHE — ${title.replace(/\s+Meeting$/i, "")}`; }

// NSHE publishes the next agenda in a separate card before it appears in the
// archive. A quarterly card also contains committee documents, comments and
// exhibits. Only an explicit agenda for the matching schedule entry qualifies.
function attachNsheCurrentAgendas(html: string, url: string, schedule: Array<{ row: PriorityMeeting; title: string; dates: string }>) {
  if (url !== "https://nshe.nevada.edu/regents/upcoming-meetings/") return;
  const candidates = new Map<PriorityMeeting, Set<string>>();
  const page = html.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
  for (const start of page.matchAll(/<div\b[^>]*\sid=["']active-meeting-\d+["'][^>]*>/gi)) {
    // Bound all title, date, and link searches to this one balanced card.
    const fragment = page.slice(start.index! + start[0].length, start.index! + 100_000);
    let depth = 1;
    let card = "";
    for (const tag of fragment.matchAll(/<\/?div\b[^>]*>/gi)) {
      depth += tag[0].startsWith("</") ? -1 : 1;
      if (!depth) { card = fragment.slice(0, tag.index); break; }
    }
    const headings = [...card.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)];
    const dates = [...card.matchAll(/<div class="meeting-date">([\s\S]*?)<\/div>/gi)];
    const documents = [...card.matchAll(/<div class="meeting-documents">([\s\S]*?)<\/div>/gi)];
    if (headings.length !== 1 || dates.length !== 1 || documents.length !== 1) continue;
    const title = clean(headings[0][1]).toLowerCase();
    const printedDates = clean(dates[0][1]);
    const matches = schedule.filter(entry => entry.title.toLowerCase() === title && entry.dates === printedDates
      && entry.row.meetingDate === nevadaMeetingDate(printedDates));
    if (matches.length !== 1 || schedule.filter(entry => entry.row === matches[0].row).length !== 1) continue;
    const row = matches[0].row;
    const targets = candidates.get(row) ?? new Set<string>();
    for (const link of sourceLinks(documents[0][1], url)) {
      const pdf = new URL(link.href);
      if (pdf.origin !== "https://nshe.nevada.edu" || pdf.username || pdf.password || !/\.pdf$/i.test(pdf.pathname)) continue;
      const label = link.label.toLowerCase().replace(/^(?:revised|amended)\s+/, "");
      if (label === `${title.replace(/\s+meeting$/, "")} agenda` || (/^board of regents (?:quarterly|special|regular) meeting$/.test(title) && label === "board of regents agenda")) targets.add(pdf.href);
    }
    candidates.set(row, targets);
  }
  for (const [row, targets] of candidates) {
    const [agenda] = targets;
    if (targets.size === 1 && ![...candidates].some(([other, links]) => other !== row && links.has(agenda))) row.agendaUrl = agenda;
  }
}

export function parseNsheMeetings(html: string, seed: PublicMeetingSourceSeed, url: string): PriorityMeeting[] {
  const map = new Map<string, PriorityMeeting>();
  const schedule: Array<{ row: PriorityMeeting; title: string; dates: string }> = [];
  const add = (title: string, date: string, source: string, location?: string) => { const body = nsheBody(title); const key = `${date}:${body}:${/quarterly/i.test(title) ? "quarterly" : /board of regents/i.test(title) ? "special" : "committee"}`; const r = map.get(key) ?? record(seed, `${date}-${hash(key)}`, title, date, source, body); r.location = location ?? r.location; map.set(key, r); return r; };
  for (const m of html.matchAll(/<div class="title-block">([\s\S]*?)<\/div>\s*<\/div>/gi)) {
    const title = clean(m[1].match(/<h3[^>]*>([\s\S]*?)<\/h3>/)?.[1] ?? ""); const date = nevadaMeetingDate(m[1]);
    if (title && date) {
      const r = add(title, date, url, clean(m[1].match(/class="meeting-location">([\s\S]*?)<\/div>/)?.[1] ?? "") || undefined);
      r.meetingSummary = `Official published schedule: ${clean(m[1])}. Meeting times and individual session notices remain subject to the posted agenda.`;
      schedule.push({ row: r, title, dates: clean(m[1].match(/class="meeting-date">([^<]*)/i)?.[1] ?? "") });
    }
  }
  attachNsheCurrentAgendas(html, url, schedule);
  for (const yearBlock of html.split(/<div id="archive-(20\d{2})"/).slice(1).reduce<Array<{year: string; html: string}>>((out, value, i, values) => { if (i % 2 === 0) out.push({ year: value, html: values[i + 1] }); return out; }, [])) {
    if (+yearBlock.year < 2024) continue;
    for (const m of yearBlock.html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells = [...m[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => c[1]); if (cells.length < 4) continue;
      const date = nevadaMeetingDate(`${clean(cells[0])}, ${yearBlock.year}`); const title = clean(cells[1]); if (!date || !title) continue;
      const r = add(title, date, url);
      r.agendaUrl = sourceLinks(cells[2], url).find((l) => /^agenda/i.test(l.label))?.href ?? r.agendaUrl;
      r.minutesUrl = sourceLinks(cells[3], url).find((l) => /minutes/i.test(l.label))?.href ?? null;
      r.videoUrl = sourceLinks(cells[4] ?? "", url).find((l) => /video/i.test(l.label))?.href ?? null;
    }
  }
  return finish([...map.values()]);
}

const primeGovHosts: Record<string, string> = {
  "reno-city-council": "https://reno.primegov.com",
  "las-vegas-city-council": "https://lasvegas.primegov.com",
  "boulder-city-council": "https://bcnv.primegov.com",
  "north-las-vegas-city-council": "https://cityofnorthlasvegas.primegov.com",
};
export function isNevadaPrioritySource(seed: PublicMeetingSourceSeed) { return Object.hasOwn(primeGovHosts, seed.id) || ["clark-county-school-district", "washoe-county-school-district", "clark-county-commission", "washoe-county-commission", "sparks-city-council", "nshe-board-of-regents", "elko-city-council", "henderson-city-council", "elko-county-commission", "eureka-county-commission"].includes(seed.id); }
export async function discoverNevadaPriorityMeetings(seed: PublicMeetingSourceSeed, fetchText: FetchText, now = new Date(), warn = (_message: string) => {}): Promise<PriorityMeeting[]> {
  if (/^(clark|washoe)-county-school-district$/.test(seed.id)) return schoolMeetings(seed, fetchText, now, warn);
  if (seed.scraperType === "legistar") return legistarMeetings(seed, fetchText, now, warn);
  const onbaseUrls: Record<string, string> = { "sparks-city-council": seed.meetingIndexUrl!, "elko-city-council": "https://ob.elkocitynv.gov/onbaseagendaonline/", "henderson-city-council": "https://henderson.hylandcloud.com/231agendaonline/" };
  if (onbaseUrls[seed.id]) { const url = onbaseUrls[seed.id]; return parseOnBaseMeetings(await fetchText(url), seed, url); }
  if (primeGovHosts[seed.id]) {
    const host = primeGovHosts[seed.id];
    const [upcoming, archive, committees] = await Promise.all([
      fetchText(`${host}/api/v2/PublicPortal/ListUpcomingMeetings`),
      fetchText(`${host}/api/v2/PublicPortal/ListArchivedMeetings?year=${now.getFullYear()}`),
      fetchText(`${host}/api/committee/GetCommitteeesListByShowInPublicPortal`),
    ]).then((responses) => responses.map((response) => JSON.parse(response)));
    if (![upcoming, archive, committees].every(Array.isArray)) throw new Error("PrimeGov public archive, upcoming and committee responses must be lists");
    const names = new Map<number, string>(committees.map((c: { id: number; name: string }) => [c.id, clean(c.name)]));
    return [...new Map(parsePrimeGovMeetings([...archive, ...upcoming], seed, `${host}/public/portal`, names).map((r) => [r.id, r])).values()];
  }
  if (seed.id === "elko-county-commission") { const url = "https://elkocounty.granicus.com/ViewPublisher.php?view_id=5"; return parsePriorityGranicus(await fetchText(url), seed, url); }
  if (seed.id === "eureka-county-commission") return discoverEurekaMeetings(seed, fetchText, now, warn);
  if (seed.id === "nshe-board-of-regents") {
    const calendar = "https://nshe.nevada.edu/regents/upcoming-meetings/"; const archive = "https://nshe.nevada.edu/regents/archive/";
    const calendars = parseNsheMeetings(await fetchText(calendar), seed, calendar);
    const map = new Map(calendars.map((r) => [r.id, r]));
    try {
      for (const r of parseNsheMeetings(await fetchText(archive), seed, archive)) {
        const old = map.get(r.id);
        map.set(r.id, old ? { ...old, ...r, agendaUrl: r.agendaUrl ?? old.agendaUrl, location: old.location, sourceUrls: [...old.sourceUrls, ...r.sourceUrls] } : r);
      }
    } catch (error) {
      if (!calendars.length) throw error;
      warn(`NSHE archive unavailable: ${String(error)}`);
    }
    return finish([...map.values()]);
  }
  return [];
}

/** Provider identity from public URLs survives URL parameter order and calendar time corrections. */
export type RetainedPrimeGovEvidence = { meetingId: string; sourcePath: string; payload: unknown; primaryTopicSource?: boolean };

function retainedPrimeGovMatch(row: PriorityMeeting, old: PublicMeetingRecord, evidence: RetainedPrimeGovEvidence) {
  const host = primeGovHosts[row.sourceId];
  if (!host || evidence.meetingId !== old.id || !old.id.startsWith(`meeting-manual-${row.sourceId}-`)
    || !old.public_body_id.startsWith(`body-manual-${row.sourceId}-`)
    || !old.source_local_paths?.includes(evidence.sourcePath)) return null;
  const prefix = `data/manual-sources/public-meetings/${row.sourceId}/metadata/`;
  if (!evidence.sourcePath.startsWith(prefix) || !/^[^/\\]+\.json$/.test(evidence.sourcePath.slice(prefix.length))
    || evidence.sourcePath.includes("..")) return null;
  const expectedHost = new URL(host).hostname;
  const officialPublicApi = old.source_urls.some(value => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && url.hostname === expectedHost
        && /^\/api\/(?:v2\/PublicPortal\/List(?:Archived|Upcoming)Meetings|Meeting\/\d+)\/?$/i.test(url.pathname);
    } catch { return false; }
  });
  if (!officialPublicApi || !evidence.payload || typeof evidence.payload !== "object" || Array.isArray(evidence.payload)) return null;
  const payload = evidence.payload as Record<string, unknown>;
  if (!Number.isInteger(payload.id) || !Number.isInteger(payload.committeeId)
    || payload.id !== row.sourceMeetingId || payload.committeeId !== row.sourceCommitteeId
    || row.id !== `meeting-${row.sourceId}-primegov-${payload.id}`
    || typeof payload.title !== "string" || !payload.title.trim()
    || typeof payload.date !== "string" || typeof payload.time !== "string" || !Array.isArray(payload.documentList)) return null;
  const nativeDate = nevadaMeetingDate(payload.date);
  if (!nativeDate) return null;
  const nativeStart = priorityMeetingTime(nativeDate, payload.time);
  if (!nativeStart.meetingTimeKnown || !row.meetingTimeKnown || nativeStart.meetingDate !== row.meetingDate) return null;
  // A retained manual timestamp may have used the wrong winter UTC offset. Its
  // explicit local meeting day must still agree with the authoritative API row.
  if (!old.meeting_date || !Number.isFinite(Date.parse(old.meeting_date)) || day(old.meeting_date) !== nativeDate) return null;
  const publishedTemplateKeys = new Set(payload.documentList.flatMap(value => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    const document = value as Record<string, unknown>;
    if (document.meetingId !== payload.id || document.publishStatus !== 1 || document.compileOutputType !== 1) return [];
    if (Number.isInteger(document.templateId) && Number(document.templateId) > 0) return [`template:${document.templateId}`];
    return Number.isInteger(document.id) && Number(document.id) > 0 ? [`file:${document.id}`] : [];
  }));
  const sharedTemplate = row.sourceUrls.find(value => {
    try {
      const url = new URL(value);
      if (url.protocol !== "https:" || url.hostname !== expectedHost) return false;
      const parameters = new Map([...url.searchParams].map(([key, value]) => [key.toLowerCase(), value]));
      return publishedTemplateKeys.has(`template:${parameters.get("meetingtemplateid")}`)
        || publishedTemplateKeys.has(`file:${parameters.get("compiledmeetingdocumentfileid")}`);
    } catch { return false; }
  });
  if (!sharedTemplate) return null;
  return `Retained public PrimeGov metadata ${evidence.sourcePath} identifies provider meeting ${payload.id}, committee ${payload.committeeId}, and exact native start ${nativeStart.meetingDate}; its published document also matches ${sharedTemplate}.`;
}

export function reconcilePriorityMeetingIdentities(incoming: PriorityMeeting[], previous: PublicMeetingRecord[], retainedEvidence: RetainedPrimeGovEvidence[] = []): PriorityMeeting[] {
  const withdrawn = new Set(previous.filter(r => r.meeting_status === "cancelled" || r.meeting_status === "rescheduled")
    .flatMap(r => [r.id, ...(r.meeting_alias_ids ?? [])]));
  // A repeated notice can confirm a time, but it cannot reinstate a cancelled
  // meeting or replace the time on a newer agenda.
  incoming = incoming.filter(row => row.meetingStatus === "cancelled" ||
    !row.sourceUrls.includes(noticePage) || !withdrawn.has(row.id));
  const official = new Set(previous.filter(r => /^(?:meeting-washoe-|meeting-clark-county-commission-)/.test(r.id) &&
    (!r.meeting_summary?.startsWith("Schedule checked on ") || r.meeting_status === "cancelled" || r.meeting_status === "rescheduled"))
    .flatMap(r => [r.id, ...(r.meeting_alias_ids ?? [])]));
  incoming = incoming.filter(row => !row.meetingSummary?.startsWith("Schedule checked on ") || !official.has(row.id));
  incoming = reconcileEurekaPlans(incoming, previous);
  // A reviewed Finalsite event can be superseded by a posted agenda even
  // while the Finalsite host remains inaccessible.
  const [event, start] = observations.district.occurrence.split("_");
  const calendarId = `meeting-washoe-county-school-district-finalsite-${event}-${day(start)}`;
  if (previous.some(r => r.id === calendarId && r.meeting_summary?.startsWith("Schedule checked on ")) &&
      !incoming.some(r => r.id === calendarId || r.aliasMeetingIds?.includes(calendarId))) {
    const notices = incoming.filter(r => r.id.startsWith("meeting-washoe-county-school-district-diligent-") &&
      day(r.meetingDate) === day(start) && matchTitle(r.meetingType ?? "") === matchTitle(observations.district.title));
    if (notices.length === 1) {
      const [r] = notices;
      r.aliasMeetingIds = [...(r.aliasMeetingIds ?? []), calendarId];
      r.sourceIdentityEvidence = [...(r.sourceIdentityEvidence ?? []), "A unique district notice for the same board, meeting type and day supersedes the reviewed schedule."];
    }
  }
  // Retire only one date-only announcement when a unique board notice
  // supersedes it. Never collapse two dated native meetings into one.
  for (const old of previous.filter(r => r.id.startsWith("meeting-washoe-county-school-district-announcement-"))) {
    const owners = incoming.filter(r => r.sourceId === "washoe-county-school-district" &&
      !r.id.includes("-announcement-") && old.id.endsWith(day(r.meetingDate)) &&
      old.public_body_id === `body-${r.sourceId}-${slugify(r.publicBodyName)}`);
    if (owners.length === 1) {
      const [r] = owners;
      r.aliasMeetingIds = [...new Set([...(r.aliasMeetingIds ?? []), old.id])];
      r.sourceIdentityEvidence = [...(r.sourceIdentityEvidence ?? []), "A single board posting supersedes the earlier date-only announcement."];
    }
  }
  function identity(url: string) {
    try {
      const u = new URL(url); const params = new Map([...u.searchParams].map(([k,v]) => [k.toLowerCase(), v]));
      if (/MeetingInformation\.aspx|MeetingDetail\.aspx|Meetings\/ViewMeeting/i.test(u.pathname) && params.get("id")) return `${u.hostname}:meeting:${params.get("id")}`;
      if (/primegov\.com$/.test(u.hostname) && params.get("meetingtemplateid")) return `${u.hostname}:template:${params.get("meetingtemplateid")}`;
      return null;
    } catch { return null; }
  }
  const previousById = new Map(previous.map(row => [row.id, row]));
  const rawClaims = new Map<string, Map<string, string>>();
  const primaryClaims = new Map<string, Set<string>>();
  const pathClaims = new Map<string, Set<string>>();
  for (const evidence of retainedEvidence) {
    const old = previousById.get(evidence.meetingId);
    if (!old) continue;
    for (const row of incoming) {
      const proof = retainedPrimeGovMatch(row, old, evidence);
      if (!proof) continue;
      const claims = rawClaims.get(old.id) ?? new Map<string, string>();
      claims.set(row.id, proof); rawClaims.set(old.id, claims);
      const owners = pathClaims.get(evidence.sourcePath) ?? new Set<string>();
      owners.add(row.id); pathClaims.set(evidence.sourcePath, owners);
      const payload = evidence.payload as { title: string };
      if (evidence.primaryTopicSource && clean(payload.title).toLowerCase() === clean(old.title).toLowerCase()) {
        const primary = primaryClaims.get(old.id) ?? new Set<string>();
        primary.add(row.id); primaryClaims.set(old.id, primary);
      }
    }
  }
  for (const row of incoming) {
    const keys = new Set(row.sourceUrls.map(identity).filter(Boolean));
    // Native provider IDs outrank the union of retained evidence URLs. A merged
    // record can reference several postings/documents without owning their IDs.
    // Explicit publisher amendments are reconciled separately with stronger proof.
    const matches = previous.filter((old) => (old.id.startsWith(`meeting-${row.sourceId}-`) || old.id.startsWith(`meeting-manual-${row.sourceId}-`))
      && !/^meeting-.+-(?:primegov|diligent)-\d+$/.test(old.id)
      && old.id !== row.id && !old.meeting_alias_ids?.includes(row.id)
      && old.source_urls.some((u) => keys.has(identity(u)) && identity(u)));
    for (const old of matches) { row.aliasMeetingIds = [...new Set([...(row.aliasMeetingIds ?? []), old.id])]; row.sourceIdentityEvidence = [...new Set([...(row.sourceIdentityEvidence ?? []), "Official provider meeting ID and host match the retained historical record; calendar time corrections preserve its alias."])]; }
    for (const [oldId, claims] of rawClaims) {
      // A composite old row may contain several bodies' metadata. Its exact
      // retained title AND topic's attached source must identify one primary row.
      const primary = primaryClaims.get(oldId);
      const selected = claims.size === 1 ? [...claims.keys()][0] : primary?.size === 1 ? [...primary][0] : null;
      if (selected !== row.id) continue;
      row.aliasMeetingIds = [...new Set([...(row.aliasMeetingIds ?? []), oldId])];
      row.sourceIdentityEvidence = [...new Set([...(row.sourceIdentityEvidence ?? []), claims.get(row.id)!])];
    }
    for (const [sourcePath, owners] of pathClaims) {
      if (owners.size !== 1 || !owners.has(row.id)) continue;
      row.retainedMetadataPaths = [...new Set([...(row.retainedMetadataPaths ?? []), sourcePath])];
    }
  }
  reconcileEurekaDocumentIdentities(incoming, previous);
  return incoming;
}

function reconcileEurekaDocumentIdentities(incoming: PriorityMeeting[], previous: PublicMeetingRecord[]) {
  const candidates = incoming.filter((row) => row.sourceId === "eureka-county-commission");
  const reviewedLiquorUrl = "https://www.eurekacountynv.gov/media/rdagiosf/jan-6-2026-liquor-board-minutes.pdf";
  // Reviewed against the retained PDF bytes and its native January 6 Liquor Board
  // header. This corrects one identified legacy generic-body assignment, not all
  // commission records mentioning liquor or sharing another body's attachments.
  const reviewedLiquorIdentity = (row: PriorityMeeting, old: PublicMeetingRecord) => old.id === "meeting-eureka-county-commission-2026-01-06-614b563a"
    && row.id === "meeting-eureka-county-commission-2026-01-06-cbc0a39db977"
    && row.publicBodyName === "Eureka County Liquor Board"
    && old.public_body_id === "body-eureka-county-commission-eureka-county-commission"
    && row.minutesUrl === reviewedLiquorUrl && old.minutes_url === reviewedLiquorUrl
    && !old.agenda_url && !old.packet_url && !old.transcript_url
    && !!old.meeting_date && day(old.meeting_date) === "2026-01-06" && day(row.meetingDate) === "2026-01-06";
  for (const old of previous) {
    if (!old.id.startsWith("meeting-eureka-county-commission-") || !old.meeting_date || !Number.isFinite(Date.parse(old.meeting_date))) continue;
    const oldDay = day(old.meeting_date);
    const matches = candidates.filter((row) => {
      if ((!reviewedLiquorIdentity(row, old) && old.public_body_id !== `body-${row.sourceId}-${slugify(row.publicBodyName)}`) || oldDay !== day(row.meetingDate)) return false;
      if (!row.minutesUrl || old.minutes_url !== row.minutesUrl || !old.source_urls.includes(row.minutesUrl)) return false;
      try {
        const url = new URL(row.minutesUrl);
        return url.protocol === "https:" && url.hostname === "www.eurekacountynv.gov" && /\/media\/[^/]+\/[^/]+\.pdf$/i.test(url.pathname)
          && /minutes/i.test(url.pathname) && nevadaMeetingDate(decodeURIComponent(url.pathname.split("/").at(-1)!)) === day(row.meetingDate);
      } catch { return false; }
    });
    if (matches.length !== 1 || matches[0].id === old.id) continue;
    const row = matches[0];
    const ownedElsewhere = (id: string) => incoming.some((other) => other.id !== row.id && (other.id === id || other.aliasMeetingIds?.includes(id)));
    if (ownedElsewhere(old.id)) continue;
    row.aliasMeetingIds = [...new Set([...(row.aliasMeetingIds ?? []), old.id, ...(old.meeting_alias_ids ?? [])])].filter((id) => id !== row.id && !ownedElsewhere(id));
    const proof = reviewedLiquorIdentity(row, old)
      ? `Reviewed legacy Eureka body correction for ${old.id}: ${reviewedLiquorUrl}; PDF SHA256 43a8c5c32854f1d1a2f71c5d13a1932c22df594a5712dfb3c28008011475f1f6; native header EUREI(A COUNTY LIQUOR BOARD / JANUARY 6,2026 MEETING MINUTES, and opening paragraph identifies the Liquor Board meeting on January 6, 2026. Retain the old ID under Eureka County Liquor Board; no other document establishes a separate commission meeting.`
      : `Eureka archive identity: exact official minutes PDF ${row.minutesUrl}, public body ${old.public_body_id}, and Pacific meeting day ${day(row.meetingDate)} match retained record ${old.id}.`;
    row.sourceIdentityEvidence = [...new Set([...(row.sourceIdentityEvidence ?? []), proof])];
  }
}

/** Move only validated metadata paths whose canonical owner actually survived the merge. */
export function reconcilePriorityRetainedMetadataPaths(meetings: PublicMeetingRecord[], incoming: Array<{ id: string; retainedMetadataPaths?: string[] }>): PublicMeetingRecord[] {
  const canonicalOwners = new Map<string, Set<string>>();
  for (const meeting of meetings) for (const id of [meeting.id, ...(meeting.meeting_alias_ids ?? [])]) {
    const owners = canonicalOwners.get(id) ?? new Set<string>();
    owners.add(meeting.id); canonicalOwners.set(id, owners);
  }
  const pathOwners = new Map<string, Set<string>>();
  const unresolvedPaths = new Set<string>();
  for (const row of incoming) {
    const owners = canonicalOwners.get(row.id);
    if (owners?.size !== 1) {
      for (const sourcePath of row.retainedMetadataPaths ?? []) unresolvedPaths.add(sourcePath);
      continue;
    }
    const canonicalId = [...owners][0];
    for (const sourcePath of row.retainedMetadataPaths ?? []) {
      const paths = pathOwners.get(sourcePath) ?? new Set<string>();
      paths.add(canonicalId); pathOwners.set(sourcePath, paths);
    }
  }
  const uniqueOwners = new Map([...pathOwners].filter(([sourcePath, owners]) => owners.size === 1 && !unresolvedPaths.has(sourcePath)).map(([sourcePath, owners]) => [sourcePath, [...owners][0]]));
  if (!uniqueOwners.size) return meetings;
  return meetings.map(meeting => {
    const retained = (meeting.source_local_paths ?? []).filter(sourcePath => !uniqueOwners.has(sourcePath) || uniqueOwners.get(sourcePath) === meeting.id);
    const assigned = [...uniqueOwners].filter(([, owner]) => owner === meeting.id).map(([sourcePath]) => sourcePath);
    const paths = [...new Set([...retained, ...assigned])];
    const oldPaths = meeting.source_local_paths ?? [];
    return oldPaths.length === paths.length && oldPaths.every((sourcePath, index) => sourcePath === paths[index]) ? meeting : { ...meeting, source_local_paths: paths };
  });
}


type PrimeGovMeeting = { id: number; committeeId?: number; title: string; date: string; time: string; location?: string; videoUrl?: string; documentList: Array<{ id: number; meetingId: number; templateId: number; templateName: string; compileOutputType: number; publishStatus: number; link?: string | null }> };
export function parsePrimeGovMeetings(data: PrimeGovMeeting[], seed: PublicMeetingSourceSeed, url: string, committeeNames = new Map<number, string>()): PriorityMeeting[] {
  if (!Array.isArray(data)) throw new Error("PrimeGov public calendar response is not a meeting list");
  return finish(data.flatMap((m) => {
    const date = nevadaMeetingDate(m.date ?? ""); if (!date || !m.id || !m.title) return [];
    const rawBody = committeeNames.get(m.committeeId ?? -1) ?? m.title.replace(/^(?:CANCELLED|CANCELED)[: -]*/i, "").replace(/\s+(?:Regular\s+|Special\s+)?Meeting(?: Agenda)?$/i, "");
    // Some portals file a joint session under the ordinary Council committee ID;
    // its explicit joint title still identifies the actual combined public body.
    const jointBody = m.title.match(/\bCity Council\s*(?:\/\s*(?:RDA|Redevelopment Agency)|and\s+(?:Redevelopment Agency|Planning Commission))\b/i)?.[0];
    const body = jointBody ?? (rawBody === "City Council" ? seed.name : rawBody);
    const r = record(seed, `primegov-${m.id}`, m.title, date, url, body);
    r.sourceMeetingId = m.id; r.sourceCommitteeId = m.committeeId;
    Object.assign(r, priorityMeetingTime(date, m.time ?? "")); r.location = m.location || null; r.videoUrl = m.videoUrl || null;
    for (const d of m.documentList ?? []) {
      if (d.meetingId !== m.id || d.publishStatus !== 1 || d.compileOutputType !== 1) continue;
      const param = d.templateId > 0 ? `meetingTemplateId=${d.templateId}` : `compiledMeetingDocumentFileId=${d.id}`;
      const link = d.link || new URL(`/Public/CompiledDocument?${param}&compileOutputType=1`, url).toString();
      if (/^agenda$/i.test(d.templateName)) r.agendaUrl = link;
      else if (/packet/i.test(d.templateName)) r.packetUrl = link;
      else if (/minutes/i.test(d.templateName)) r.minutesUrl = link;
      else if (/^(?:notice of cancellation|cancellation notice)$/i.test(d.templateName.trim())) { r.meetingStatus = "cancelled"; r.agendaUrl ??= link; }
    }
    r.sourceUrl = r.agendaUrl ?? url; return [r];
  }));
}

export function parseEurekaDocuments(html: string, seed: PublicMeetingSourceSeed, url: string): PriorityMeeting[] {
  const map = new Map<string, PriorityMeeting>();
  for (const link of sourceLinks(html, url)) {
    const name = decodeURIComponent(new URL(link.href).pathname.split("/").at(-1) ?? "");
    if (!/\.pdf$/i.test(name) || !/agenda|minutes/i.test(name)) continue;
    const date = nevadaMeetingDate(name) ?? nevadaMeetingDate(link.label);
    if (!date || date < "2024-01-01") continue;
    // A separate district's agenda on the commission archive is not a commission meeting.
    const body = /dggid/i.test(name) ? "Diamond Valley General Improvement District" : /liquor[- ]board/i.test(name) ? "Eureka County Liquor Board" : /(?:^|[-_])rtc(?:[-_]|$)/i.test(name) ? "Eureka County Regional Transportation Commission" : /tv[- ]district/i.test(name) ? "Eureka County TV District" : seed.name;
    const id = `${date}-${hash(body)}`; const r = map.get(id) ?? record(seed, id, `${body} — ${date}`, date, url, body);
    if (/minutes/i.test(name)) r.minutesUrl = link.href;
    else { r.agendaUrl = link.href; if (/backup/i.test(name)) r.packetUrl = link.href; }
    map.set(id, r);
  }
  return finish([...map.values()]);
}

function eurekaCalendarIdentity(url: string) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.hostname !== "events.eurekacountynv.gov") return null;
    // Govstack exposes the same occurrence in both its default and meetings views.
    // An additional UUID path segment is an attachment, not another occurrence.
    return parsed.pathname.match(/^\/(?:default|meetings)\/detail\/(20\d{2}-\d{2}-\d{2}-\d{4}-[^/]+)\/?$/i)?.[1].toLowerCase() ?? null;
  } catch { return null; }
}

/** Read the published event content; the URL's date/time is never a fallback. */
export function parseEurekaCalendarEvent(html: string, seed: PublicMeetingSourceSeed, url: string): PriorityMeeting[] {
  const identity = eurekaCalendarIdentity(url);
  if (!identity) return [];
  const content = html.match(/<div\b[^>]*id=["']dvTitle["'][^>]*>[\s\S]*?(?=<div\b[^>]*id=["']calendar-popover-title["']|$)/i)?.[0] ?? "";
  const title = clean(content.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/i)?.[1] ?? "");
  const dated = content.match(/<h3\b[^>]*>\s*Dates\s*(?:&amp;|&)\s*Times\s*<\/h3>\s*<\/div>\s*<p\b[^>]*>([\s\S]*?)<\/p>\s*(?:<p\b[^>]*>([\s\S]*?)<\/p>)?/i);
  const date = nevadaMeetingDate(clean(dated?.[1] ?? ""));
  if (!date || date !== identity.slice(0, 10) || !/\b(?:commission(?:ers)?|committee|board|council|district)\b/i.test(title)) return [];
  const bodyTitle = title.replace(/^(?:cancelled|canceled|rescheduled|postponed)\s*[-:–]?\s*/i, "").replace(/\s*[-:–]\s*(?:cancelled|canceled|rescheduled|postponed)$/i, "").replace(/\s+(?:regular |special )?meeting$/i, "").replace(/^Heatlh\b/, "Health");
  const body = /^Board of County Commissioners$/i.test(bodyTitle) ? seed.name
    : /^(?:Eureka County|Diamond Valley)\b/i.test(bodyTitle) ? bodyTitle : `Eureka County ${bodyTitle}`;
  const row = record(seed, `calendar-${hash(identity)}`, title, date, url, body);
  Object.assign(row, priorityMeetingTime(date, dated?.[2] ?? ""));
  row.location = clean(content.match(/<h3\b[^>]*>\s*Location:\s*<\/h3>\s*<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1] ?? "") || null;
  for (const [label, field] of [["Agenda", "agendaUrl"], ["Minutes", "minutesUrl"]] as const) {
    const section = content.match(new RegExp(`<h3\\b[^>]*>\\s*${label}\\s*(?:\\(PDF\\))?:?\\s*<\\/h3>([\\s\\S]*?)<\\/div>`, "i"))?.[1] ?? "";
    const documents = sourceLinks(section, url).filter((link) => {
      const target = new URL(link.href);
      return target.protocol === "https:" && ["www.eurekacountynv.gov", "events.eurekacountynv.gov"].includes(target.hostname)
        && /\.pdf\b/i.test(`${target.pathname} ${link.label}`);
    });
    if (documents.length === 1) row[field] = documents[0].href;
  }
  row.sourceIdentityEvidence = [`Official Govstack occurrence ${identity}: rendered ${date}; body ${body}; ${row.meetingTimeKnown ? "published start time" : "start time not published"}.`];
  return finish([row]);
}

const eurekaHome = "https://www.eurekacountynv.gov/";
const eurekaPlanPrefix = "meeting-eureka-county-commission-plan-";

// The county homepage publishes a month, day and title even when Govstack
// blocks the detail page. Never read a start time from a link. Require a
// second source for active dates. A cancellation also has to match its slug.
function eurekaBoardCards(html: string) {
  const cards = new Map<string, { date: string; cancelled: boolean; link: string }>();
  for (const [, block] of html.matchAll(/<li\b[^>]*class=["'][^"']*\bgs-feed-list-item\b[^"']*["'][^>]*>([\s\S]*?)<\/li>/gi)) {
    const month = block.match(/class=["']gs-feed-list-month["']>\s*([a-z]{3})\s*<\/span>/i)?.[1];
    const number = block.match(/class=["']gs-feed-list-day["']>\s*(\d\d?)\s*<\/span>/i)?.[1];
    const links = sourceLinks(block, eurekaHome);
    if (!month || !number || links.length !== 1) continue;
    const [{ href, label }] = links;
    const identity = eurekaCalendarIdentity(href);
    const title = label.match(/^Board of County Commissioners(?:\s*[-–]\s*(cancell?ed))?$/i);
    if (!identity || !title || !/^\d{4}-\d\d-\d\d-\d{4}-board-of-county-commissioners(?:-cancelled|-canceled)?$/.test(identity)) continue;
    const date = identity.slice(0, 10);
    const cancelled = !!title[1];
    if (cancelled !== /-cancell?ed$/.test(identity) || nevadaMeetingDate(month + " " + number + ", " + date.slice(0, 4)) !== date) continue;
    if (!cancelled && !eureka.dates.includes(date)) continue;
    if (!cards.has(identity) || new URL(href).pathname.startsWith("/default/")) {
      cards.set(identity, { date, cancelled, link: href });
    }
  }
  return cards;
}

function addEurekaPlans(seed: PublicMeetingSourceSeed, rows: PriorityMeeting[], cards: ReturnType<typeof eurekaBoardCards>, today: string, warn: (message: string) => void) {
  if (today < eureka.observedOn) return;
  const { schedule, minutesInPacket } = eureka;
  const calendar = schedule.url + "#page=" + schedule.page;
  const minutes = minutesInPacket.url + "#page=" + minutesInPacket.page;
  const planned = new Set(eureka.dates);
  const dates = new Set([...planned, ...Array.from(cards.values(), c => c.date)]);
  let saved = 0;
  for (const date of dates) {
    if (date < today) continue;
    const notices = [...cards.values()].filter(c => c.date === date);
    const cancellation = notices.find(c => c.cancelled);
    const native = rows.filter(r => r.publicBodyName === seed.name && day(r.meetingDate) === date);
    if (native.length) {
      if (cancellation && !native.some(r => r.meetingStatus === "cancelled")) warn("Eureka cancellation conflicts with another notice for " + date);
      continue;
    }
    const notice = cancellation ?? notices[0];
    const r = record(seed, "plan-" + date, cancellation ? "Board of County Commissioners — Canceled" : "Board of County Commissioners", date, notice ? eurekaHome : calendar);
    if (planned.has(date)) {
      r.sourceUrls.push(calendar, minutes);
      r.sourceIdentityEvidence = ["The December 1 packet lists this date on page 39. The December 15 packet includes the draft minutes recording approval on page 14."];
    }
    if (notice) {
      r.sourceUrls.push(notice.link);
      r.meetingSummary = cancellation ? "The county calendar marks this meeting canceled." : "The county calendar lists this date. Check the agenda for the start time and location.";
      r.sourceIdentityEvidence = [...(r.sourceIdentityEvidence ?? []), "Published county homepage title and date agree with the linked event."];
    } else {
      saved++;
      r.meetingSummary = "Schedule checked on " + eureka.observedOn + ". The county listed this date in its 2027 schedule. Check the current agenda for changes, time and location.";
    }
    rows.push(r);
  }
  if (saved) warn("Eureka has " + saved + " dates from the calendar reviewed on " + eureka.observedOn + " awaiting individual notices.");
}

// Only a date-only plan may yield to a single commission notice. Never
// merge two real meetings on a common date, or undo a retained cancellation.
function reconcileEurekaPlans(incoming: PriorityMeeting[], previous: PublicMeetingRecord[]) {
  if (!incoming.some(r => r.sourceId === "eureka-county-commission")) return incoming;
  const prior = previous.filter(r => r.public_body_id === "body-eureka-county-commission-eureka-county-commission" && r.meeting_date && Number.isFinite(Date.parse(r.meeting_date)));
  const replaced = new Set<string>();
  for (const old of prior) {
    const date = day(old.meeting_date!);
    const id = eurekaPlanPrefix + date;
    if (old.id !== id || old.meeting_status === "cancelled" || old.meeting_status === "rescheduled") replaced.add(id);
    if (old.id !== id || old.agenda_url || old.minutes_url || old.packet_url || old.video_url || old.meeting_time_known) continue;
    const arrivals = incoming.filter(r => r.sourceId === "eureka-county-commission" && r.publicBodyName === "Eureka County Commission" && day(r.meetingDate) === date && r.id !== id);
    if (arrivals.length !== 1 || (old.meeting_status === "cancelled" && arrivals[0].meetingStatus !== "cancelled") ||
        (old.meeting_status === "rescheduled" && arrivals[0].meetingStatus === "scheduled")) continue;
    const [row] = arrivals;
    row.aliasMeetingIds = [...new Set([...(row.aliasMeetingIds ?? []), id])];
    row.sourceIdentityEvidence = [...(row.sourceIdentityEvidence ?? []), "One commission notice supersedes the date-only plan for " + date + "."];
  }
  return incoming.filter(r => !replaced.has(r.id) || r.meetingStatus === "cancelled");
}

async function discoverEurekaMeetings(seed: PublicMeetingSourceSeed, fetchText: FetchText, now: Date, warn: (message: string) => void) {
  const archives = new Map<string, PriorityMeeting>();
  for (const url of [seed.meetingIndexUrl!, seed.minutesArchiveUrl!].filter(Boolean)) {
    let documents: PriorityMeeting[];
    try {
      documents = parseEurekaDocuments(await fetchText(url), seed, url);
    } catch (error) {
      warn(`Eureka archive failed for ${url}: ${String(error)}`);
      continue;
    }
    for (const row of documents) {
      const old = archives.get(row.id);
      archives.set(row.id, old ? { ...old, ...row, agendaUrl: row.agendaUrl ?? old.agendaUrl, packetUrl: row.packetUrl ?? old.packetUrl, minutesUrl: row.minutesUrl ?? old.minutesUrl, sourceUrls: [...old.sourceUrls, ...row.sourceUrls] } : row);
    }
  }
  let cards: ReturnType<typeof eurekaBoardCards> = new Map();
  const calendarSources = [eurekaHome, "https://events.eurekacountynv.gov/meetings"];
  const occurrences = new Map<string, Set<string>>();
  for (const source of calendarSources) {
    try {
      const listing = await fetchText(source);
      if (source === eurekaHome) cards = eurekaBoardCards(listing);
      for (const link of sourceLinks(listing, source)) {
        const identity = eurekaCalendarIdentity(link.href);
        if (!identity || identity.slice(0, 10) < day(now.toISOString())) continue;
        const urls = occurrences.get(identity) ?? new Set<string>();
        urls.add(link.href); occurrences.set(identity, urls);
      }
    } catch (error) { warn(`Eureka calendar listing failed for ${source}: ${String(error)}`); }
  }
  const calendars: PriorityMeeting[] = [];
  for (const [, urls] of [...occurrences].sort(([a], [b]) => a.localeCompare(b)).slice(0, 24)) {
    const url = [...urls][0];
    try {
      const [row] = parseEurekaCalendarEvent(await fetchText(url), seed, url);
      if (!row) { warn(`Eureka calendar event lacked consistent published meeting metadata: ${url}`); continue; }
      row.sourceUrls.push(...urls);
      calendars.push(row);
    } catch (error) { warn(`Eureka calendar event failed for ${url}: ${String(error)}`); }
  }
  // A shared document is necessary: two meetings of one body can occur on one day.
  // Preserve the archive ID/date and retain the calendar ID as a permanent alias.
  for (const row of calendars) {
    const documents = [row.agendaUrl, row.minutesUrl, row.packetUrl].filter(Boolean);
    const candidates = [...archives.values()].filter((old) => old.publicBodyName === row.publicBodyName && day(old.meetingDate) === day(row.meetingDate)
      && documents.some((document) => [old.agendaUrl, old.minutesUrl, old.packetUrl].includes(document)));
    const competing = calendars.filter((other) => other.publicBodyName === row.publicBodyName && day(other.meetingDate) === day(row.meetingDate)
      && documents.some((document) => [other.agendaUrl, other.minutesUrl, other.packetUrl].includes(document)));
    if (candidates.length !== 1 || competing.length !== 1) { archives.set(row.id, row); continue; }
    const old = candidates[0];
    archives.set(old.id, { ...old, agendaUrl: old.agendaUrl ?? row.agendaUrl, minutesUrl: old.minutesUrl ?? row.minutesUrl,
      location: old.location ?? row.location, sourceUrls: [...old.sourceUrls, ...row.sourceUrls],
      aliasMeetingIds: [...new Set([...(old.aliasMeetingIds ?? []), row.id])],
      sourceIdentityEvidence: [...(old.sourceIdentityEvidence ?? []), ...(row.sourceIdentityEvidence ?? []), "Calendar and archive share the exact official document URL, body and date."] });
  }
  const rows = [...archives.values()];
  addEurekaPlans(seed, rows, cards, day(now.toISOString()), warn);
  return finish(rows);
}

export function parsePriorityGranicus(html: string, seed: PublicMeetingSourceSeed, url: string): PriorityMeeting[] {
  const rows: PriorityMeeting[] = [];
  for (const m of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...m[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => c[1]); if (cells.length < 2) continue;
    const archiveBody = m[1].match(/headers="Date ([^"]+)"/)?.[1]?.replace(/-/g, " ");
    const body = archiveBody ?? clean(cells[0]); const dateCell = archiveBody ? cells[0] : cells[1]; const date = nevadaMeetingDate(clean(dateCell)); if (!body || !date || date < "2024-01-01") continue;
    const links = sourceLinks(m[1], url); const agenda = links.find((l) => /^agenda$/i.test(l.label)); const video = links.find((l) => /video/i.test(l.label));
    const identityUrl = agenda?.href ?? video?.href ?? url;
    const u = new URL(identityUrl); const event = u.searchParams.get("event_id") ?? m[1].match(/data-event-id="(\d+)"/)?.[1]; const clip = u.searchParams.get("clip_id"); if (!event && !clip) continue;
    const r = record(seed, `granicus-${event ? "event" : "clip"}-${event ?? clip}`, body, date, identityUrl, body);
    Object.assign(r, priorityMeetingTime(date, dateCell)); r.agendaUrl = agenda?.href ?? null;
    const embeddedVideo = m[1].match(/window\.open\(['"]([^'"]*MediaPlayer\.php[^'"]+)/)?.[1];
    r.videoUrl = video?.href ?? (embeddedVideo ? new URL(embeddedVideo, url).toString() : null);
    r.minutesUrl = links.find((l) => /minutes/i.test(l.label))?.href ?? null;
    rows.push(r);
  }
  return finish([...new Map(rows.map((r) => [r.id, r])).values()]);
}

export function removeMisclassifiedSchoolPortalDocuments(meeting: PublicMeetingRecord): PublicMeetingRecord {
  if (!meeting.id.startsWith("meeting-washoe-county-school-district-")) return meeting;
  // Earlier code labeled one generic portal URL as three separate documents. Retain
  // that URL as source attribution, while removing only these known false labels.
  const result = { ...meeting };
  for (const field of ["agenda_url", "minutes_url", "packet_url"] as const) if (/MeetingInformation\.aspx/i.test(result[field] ?? "")) result[field] = null;
  return result;
}
