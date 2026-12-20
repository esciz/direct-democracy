import seeds from "../../data/seed/public-meeting-sources.json";
import { civicEventDay, getEventLifecycleStatus } from "../events/lifecycle";
import { records } from "../financials/nevada-records";
import { board, boardActions } from "../officials/carson-board";
import { isMeetingMinutesSource } from "../public-meetings/meeting-text-evidence";
import { getPublicMeetingItems } from "../public-meetings/public-record-eligibility";
import { publicNamedVotes } from "../public-meetings/public-votes";
import type { OfficialMeetingActionRecord, PublicMeetingItemRecord, VoteRecord } from "../public-meetings/types";
import { site } from "./site";

type Row = Record<string, unknown>;
export type MeetingFiles = { events: Row[]; bodies: Row[]; items: Row[]; actions: Row[]; votes: Row[] };
type Item = { item: string | null; title: string; page: number | null };
type Meeting = { meetingId: string; jurisdiction: string; body: string; date: string; url: string };
type Agenda = Meeting & { title: string; status: string; agendaUrl: string; items: Item[] };
type Vote = Meeting & Item & {
  official: string; vote: "Yes" | "No" | "Abstained"; sourceUrl: string; agendaUrl: string | null;
  tally: string | null; recordingUrl?: string;
};
type Attribution = Meeting & Item & {
  official: string; sourceUrl: string; agendaUrl: string | null;
  vote: Vote["vote"] | null; role: "Moved" | "Seconded" | null;
};
type Listing = {
  meeting: Meeting; minutes: Set<string>; agenda: Agenda | null; blocked: boolean;
  namedMinutes?: Map<string, string | null>;
  calendar?: Omit<Agenda, "agendaUrl"> & { agendaUrl: string | null };
};

// The reviewed seed, never a downloaded event, authorizes each body's hosts.
// Keep legacy document hosts scoped to their actual provider.
const aliases = new Map<string, string[]>([
  ["carson-city-board-of-supervisors", ["carsoncity.granicus.com", "d3n9y02raazwpg.cloudfront.net"]],
  ["sparks-city-council", ["agendas.cityofsparks.us"]],
  ["eureka-county-commission", ["events.eurekacountynv.gov"]],
  ["washoe-county-commission", ["washoe-nv.granicus.com"]],
]);
function host(url?: string | null) {
  if (!url || !URL.canParse(url)) return "";
  const u = new URL(url);
  return u.protocol === "https:" && !u.username && !u.password && !u.port ? u.hostname : "";
}
const sources = new Map(seeds.filter(s => s.active === true).map(s => {
  const website = host(s.website);
  const hosts = new Set([website, host(s.sourceUrl), host(s.meetingIndexUrl), host(s.agendaArchiveUrl),
    host(s.minutesArchiveUrl), ...(s.allowedHosts ?? []), ...(aliases.get(s.id) ?? [])].filter(Boolean));
  const calendars = new Set([s.sourceUrl, s.meetingIndexUrl].filter(url => host(url)));
  return [s.id, { jurisdiction: s.jurisdiction, level: s.level, website, hosts, calendars }];
}));
type Authority = NonNullable<ReturnType<typeof sources.get>>;

// Non-PDF and tenant-specific formats require a separately reviewed publisher.
const publishers = new Set([
  "carsoncity.granicus.com", "elkocounty.granicus.com", "washoe-nv.legistar.com", "clark.legistar.com",
  "reno.primegov.com", "bcnv.primegov.com", "lasvegas.primegov.com", "cityofnorthlasvegas.primegov.com",
  "www.eurekacountynv.gov", "www.pershingcountynv.gov", "www.nyecountynv.gov", "www.cityofcaliente.com",
  "www.leg.state.nv.us", "www.churchillcountynv.gov", "www.yerington.net", "www.lyon-county.org",
  "ccb.nv.gov", "tax.nv.gov", "nshe.nevada.edu", "events.eurekacountynv.gov", "agendas.cityofsparks.us",
  "ob.elkocitynv.gov", "henderson.hylandcloud.com", "ccsd.community.diligentoneplatform.com",
  "washoeschools.community.diligentoneplatform.com", "webapp-strapi-paas-prod-nde-001.azurewebsites.net",
  "d3n9y02raazwpg.cloudfront.net", "washoe-nv.granicus.com",
]);
const parameters = new Set(["view_id", "clip_id", "event_id", "doc_id", "meetingTemplateId", "compileOutputType",
  "M", "ID", "GUID", "Options", "Search", "t", "documentType", "meetingId", "type", "doctype", "starttime"]);

function source(value: unknown, kind: "agenda" | "minutes" | "recording", authority: Authority) {
  if (typeof value !== "string" || value.length > 700 || !value.startsWith("https://") ||
      /[\s\\<>"@]|%(?:0[ad]|25|2e|2f|3f|40|5c)|\/\.\.?\//i.test(value) || !URL.canParse(value)) return null;
  const url = new URL(value);
  if (!authority.hosts.has(url.hostname) || url.port || url.username || url.password || url.hash ||
      /^\/(?:$|api\/|AgendaCenter\/?$|news_detail_)/i.test(url.pathname)) return null;
  if (!publishers.has(url.hostname)) {
    // A new first-party PDF requires an exact registered host. Never promote
    // all discovery/allowed hosts (e.g. shared drives or video networks).
    const domain = authority.website.replace(/^www\./, "");
    const firstParty = domain && (url.hostname === domain || url.hostname.endsWith("." + domain));
    return firstParty && kind !== "recording" && !url.search && /\.pdf$/i.test(url.pathname) ? value : null;
  }
  for (const [key, val] of url.searchParams) {
    if (!parameters.has(key) || url.searchParams.getAll(key).length !== 1 || !/^[a-z0-9|-]{0,64}$/i.test(val) || (key === "Search" && val)) return null;
  }
  if (url.hostname.endsWith(".granicus.com") && url.pathname !==
    ({ agenda: "/AgendaViewer.php", minutes: "/MinutesViewer.php", recording: "/MediaPlayer.php" })[kind]) return null;
  if (url.hostname.endsWith(".legistar.com") && !(kind === "agenda" && url.pathname === "/MeetingDetail.aspx") &&
    (url.pathname !== "/View.ashx" || url.searchParams.get("M") !== (kind === "agenda" ? "A" : "M"))) return null;
  if (url.hostname.endsWith(".primegov.com") && url.pathname !== "/Public/CompiledDocument") return null;
  if (url.hostname.endsWith(".diligentoneplatform.com") && !/^\/document\/\d+$/.test(url.pathname)) return null;
  if (url.hostname.endsWith(".cloudfront.net") && !/^\/carsoncity\/[a-f0-9-]+\.pdf$/i.test(url.pathname)) return null;
  if (url.hostname.endsWith(".azurewebsites.net") && !/^\/uploads\/[^/]+\.pdf$/i.test(url.pathname)) return null;
  if (url.hostname.endsWith(".hylandcloud.com") && !url.pathname.startsWith("/231agendaonline/Documents/")) return null;
  return value;
}

function label(value: unknown, max = 200) {
  if (typeof value !== "string" || /[<>@]|https?:|file:|\/Users\/|(?:\d{3}[-. ]){2}\d{4}/i.test(value)) return "";
  const plain = value.replace(/\s+/g, " ").trim();
  return plain.length > max ? plain.slice(0, max - 1) + "…" : plain;
}
function page(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value < 100000 ? value : null;
}
const visible = (row: Row) => row.public !== false && row.private !== true && row.is_private !== true &&
  row.is_public !== false && (!row.visibility || row.visibility === "public");

function publicListings({ bodies, events }: MeetingFiles) {
  const registry = new Map(bodies.filter(b => visible(b) && b.active === true && b.seed_source_id).map(b => [b.id, b]));
  const listings = new Map<string, Listing>();
  for (const event of events) {
    const id = event.id;
    const known = registry.get(event.public_body_id);
    if (!visible(event) || event.source_method === "manual_fixture" || !known || typeof id !== "string" || !/^meeting-[a-z0-9-]{1,192}$/.test(id) ||
        (event.meeting_category && event.meeting_category !== "government") ||
        known.name !== event.governing_body || known.jurisdiction !== event.jurisdiction) continue;
    // These historical manual imports correspond to the legislature's two chambers.
    const seed = known.seed_source_id;
    if (typeof seed !== "string") continue;
    const authority = sources.get(seed === "nv-senate" || seed === "nv-assembly" ? "nv-legislature" : seed);
    if (!authority || authority.jurisdiction !== known.jurisdiction || authority.level !== known.level) continue;
    const body = label(known.name, 150);
    const jurisdiction = label(known.jurisdiction, 80);
    const title = label(event.title);
    const day = typeof event.meeting_date === "string" && civicEventDay(event.meeting_date);
    if (!day || !body || !jurisdiction || !title) continue;
    const meeting = { meetingId: id, jurisdiction, body, date: day, url: site + "/events/" + id };
    const changed = event.meeting_status === "rescheduled";
    const lifecycle = getEventLifecycleStatus({ startsAt: day, title,
      sourceStatus: changed ? "rescheduled" : event.meeting_status === "cancelled" ? "cancelled" : undefined });
    const blocked = lifecycle === "cancelled" || lifecycle === "postponed";
    const status = blocked ? lifecycle : changed ? "rescheduled" : "listed";
    const agendaUrl = source(event.agenda_url, "agenda", authority);
    const minutes = new Set<string>();
    const docs = Array.isArray(event.minutes_documents) ? event.minutes_documents : [];
    // Joint meetings share one agenda but publish minutes separately for each board.
    // Keep the exact scope of each document and fail closed on conflicts within a board.
    const namedMinutes = docs.length ? new Map<string, string | null>() : undefined;
    if (namedMinutes) {
      for (const doc of docs) {
        if (!doc || typeof doc.body !== "string") continue;
        const url = visible(doc) && !doc.approvalConflict && doc.url !== agendaUrl && doc.url !== event.packet_url
          ? source(doc.url, "minutes", authority) : null;
        const previous = namedMinutes.get(doc.body);
        namedMinutes.set(doc.body, previous === undefined || previous === url ? url : null);
      }
    }
    const url = namedMinutes ? namedMinutes.get(body) : source(event.minutes_url, "minutes", authority);
    if (url && url !== agendaUrl && url !== event.packet_url) minutes.add(url);
    const agenda = agendaUrl ? { ...meeting, title, status, agendaUrl, items: [] } : null;
    // A dated notice without an agenda must match the exact official calendar
    // in the reviewed registry. It is never included in the AI agenda results.
    const notice = !event.agenda_url && Array.isArray(event.source_urls) && event.source_urls.length > 0 &&
      event.source_urls.every(url => typeof url === "string" && authority.calendars.has(url));
    const calendar = !blocked && event.ingestion_status === "parsed" &&
      (!event.review_status || ["approved", "verified"].includes(String(event.review_status)))
      ? agenda ?? (notice ? { ...meeting, title, status, agendaUrl: null, items: [] } : undefined) : undefined;
    listings.set(id, { meeting, minutes, namedMinutes, blocked: blocked || Boolean(!namedMinutes && event.minutes_url && !minutes.size),
      agenda, calendar });
  }
  return listings;
}

// Undefined means outside calendar coverage. Null means the calendar conflicts
// with the archive and its earlier attribution must be withdrawn.
function locateMinutes(listings: Map<string, Listing>, jurisdiction: string, body: string, date: string,
  agendaUrl: string | null, minutes: string) {
  const match = [...listings.values()].filter(row => row.meeting.jurisdiction === jurisdiction &&
    (row.meeting.body === body || row.meeting.body.startsWith(body + " and ")) && row.meeting.date === date &&
    (agendaUrl === null || row.agenda?.agendaUrl === agendaUrl || row.minutes.has(minutes) || row.namedMinutes?.get(body) === minutes));
  if (match.length) {
    const row = match[0];
    const exact = row.namedMinutes ? row.namedMinutes.get(body) === minutes : !row.minutes.size || row.minutes.has(minutes);
    return match.length === 1 && !row.blocked && exact
      ? { ...row.meeting, body } : null;
  }
}

function reviewedRollCalls(listings: Map<string, Listing>, agendas: Agenda[]) {
  const votes: Vote[] = [];
  // Reviewed archives can extend beyond the calendar. Never reattach an old
  // extraction to replacement minutes, even for the same board and day.
  function resolve(jurisdiction: string, body: string, date: string, agendaUrl: string, minutes: string, id: string) {
    const match = locateMinutes(listings, jurisdiction, body, date, agendaUrl, minutes);
    if (match !== undefined) return match;
    const existing = agendas.find(row => row.meetingId === id);
    if (!existing) agendas.push({ meetingId: id, jurisdiction, body, date, url: agendaUrl, title: body, status: "listed", agendaUrl, items: [] });
    return { meetingId: id, jurisdiction, body, date, url: agendaUrl };
  }
  const meetings = new Map<string, Meeting | null>();
  for (const person of board) {
    for (const call of boardActions(person)) {
      if (!meetings.has(call.agendaUrl)) {
        meetings.set(call.agendaUrl, resolve("Carson City, NV", "Board of Supervisors", call.date,
          call.agendaUrl, call.source.split("#")[0], "carson-board-clip-" + call.id.split("-")[0]));
      }
      const meeting = meetings.get(call.agendaUrl);
      if (meeting) votes.push({ ...meeting, item: call.item, title: call.title, page: call.page, official: person.name,
        vote: call.choice, sourceUrl: call.source, agendaUrl: call.agendaUrl, tally: call.tally });
    }
  }
  // The reviewed Washoe source names dissenters only. Retain names exactly
  // as published, without assuming how the other commissioners voted.
  const washoe = sources.get("washoe-county-commission");
  if (!washoe) return votes;
  for (const row of records.votes) {
    if (!row.namedOpposition || row.minutesStatus !== "Published" || !/^\d+$/.test(row.event) ||
        !civicEventDay(row.day) || row.minutesTally !== row.tally.replace("–", "-")) continue;
    const names = row.namedOpposition.split(" and ");
    const agendaUrl = source(row.agenda, "agenda", washoe);
    const sourceUrl = source(row.minutes, "minutes", washoe);
    const recordingUrl = source(row.recording, "recording", washoe);
    if (!agendaUrl || !sourceUrl || !recordingUrl || new Set(names).size !== names.length ||
        names.length !== Number(row.minutesTally.split("-")[1]) || names.some(n => !/^[A-Za-z'-]+$/.test(n))) continue;
    const meeting = resolve("Washoe County, NV", "Board of County Commissioners", row.day, agendaUrl, sourceUrl, "washoe-bcc-" + row.event);
    if (meeting) for (const official of names) votes.push({ ...meeting, official, vote: "No", item: row.item,
      title: row.subject, page: null, tally: row.tally, sourceUrl, recordingUrl, agendaUrl });
  }
  return votes;
}

export function projectMeetings(files: MeetingFiles) {
  const listings = publicListings(files);
  const agendas = [...listings.values()].flatMap(row => row.agenda ? [row.agenda] : []);
  const votes = reviewedRollCalls(listings, agendas);
  const reviewed = new Set(votes.map(v => v.sourceUrl.split("#")[0]));
  const topics = new Map<string, { meetingId: string; item: Item }>();
  const meetingItems: PublicMeetingItemRecord[] = [];
  for (const row of files.items) {
    if (!visible(row) || typeof row.meeting_id !== "string" || typeof row.id !== "string" || row.reporting_policy ||
        row.source_method === "manual_fixture" || row.parser_status === "needs_review" || !(Number(row.confidence_score) >= 0.65) ||
        row.item_type === "closed_session" || row.item_type === "public_comment") continue;
    const listing = listings.get(row.meeting_id);
    const title = label(row.title);
    if (!listing || !title) continue;
    const item = { title, item: label(row.item_number, 32) || null, page: page(row.source_page) };
    const agenda = listing.agenda;
    if (agenda && row.source_url === agenda.agendaUrl && (!row.source_document_type || row.source_document_type === "agenda")) {
      agenda.items.push(item);
    }
    if (typeof row.source_url === "string" && listing.minutes.has(row.source_url) && !listing.blocked &&
        !reviewed.has(row.source_url) && row.parser_status === "parsed") {
      topics.set(row.id, { meetingId: row.meeting_id, item });
      meetingItems.push(row as PublicMeetingItemRecord);
    }
  }

  // Apply the same identity, confidence, conflict, source and non-inference
  // checks as the public meeting pages. Never expose parser names or snippets.
  const officialActions = files.actions.filter(a => visible(a) && label(a.official_name_raw)) as OfficialMeetingActionRecord[];
  const voteRecords = files.votes.filter(v => visible(v) && ["approved", "parsed_named_vote"].includes(String(v.review_status))) as VoteRecord[];
  const approved = publicNamedVotes({ meetingItems, officialActions, voteRecords });
  // Keep the reviewed identity join separate from the public vote/search schema.
  // Motion roles are independent evidence and never become individual votes.
  const attributions = new Map<Attribution, string>();
  // Even where only one approved action survived matching, hold a disputed
  // named choice out of promise comparisons. Roster-based guesses never count.
  const choices = new Map<string, string | null>();
  if (approved.length) for (const row of files.votes) {
    if (!visible(row) || !row.official_id || row.needs_roll_call_review || row.inference_rule ||
        !["approved", "parsed_named_vote"].includes(String(row.review_status)) ||
        !["inline_named_vote", "explicit_roll_call_group"].includes(String(row.evidenceType))) continue;
    const key = JSON.stringify([row.meeting_item_id, row.official_id, row.source_url]);
    const vote = String(row.vote);
    choices.set(key, choices.has(key) && choices.get(key) !== vote ? null : vote);
  }
  for (const v of approved) {
    const vote = v.vote === "yes" ? "Yes" : v.vote === "no" ? "No" : v.vote === "abstain" ? "Abstained" : null;
    const topic = topics.get(v.meeting_item_id);
    const listing = topic && listings.get(topic.meetingId);
    if (!vote || !listing || !topic || !v.source_url || !listing.minutes.has(v.source_url)) continue;
    const row: Vote = { ...listing.meeting, ...topic.item, page: page(v.source_page), official: label(v.official_name, 100),
      vote, sourceUrl: v.source_url, agendaUrl: listing.agenda?.agendaUrl ?? null, tally: null };
    votes.push(row);
    if (v.official_id && choices.get(JSON.stringify([v.meeting_item_id, v.official_id, v.source_url])) === v.vote) {
      attributions.set({ ...row, role: null }, v.official_id);
    }
  }
  if (officialActions.length) {
    const evidence = new Map(getPublicMeetingItems(meetingItems).map(item => [item.id, item]));
    for (const action of officialActions) {
      const role = action.action_type === "MOTION_MADE" ? "Moved" : action.action_type === "MOTION_SECONDED" ? "Seconded" : null;
      if (!role || action.review_status !== "approved" || action.needs_review || !action.official_id ||
          !(action.confidence >= 0.82 || (action.match_confidence ?? 0) >= 0.88)) continue;
      const item = evidence.get(action.topic_item_id);
      const topic = topics.get(action.topic_item_id);
      const listing = listings.get(action.meeting_id);
      if (!topic || !item || !listing || topic.meetingId !== action.meeting_id || !action.source_url ||
          item.source_url !== action.source_url || !isMeetingMinutesSource(item)) continue;
      attributions.set({ ...listing.meeting, ...topic.item, official: label(action.official_name_raw, 100),
        sourceUrl: action.source_url, agendaUrl: listing.agenda?.agendaUrl ?? null, vote: null, role }, action.official_id);
    }
  }
  // Some calendar imports included a column heading in the body name.
  // Only merge a "Name, " alias into one exact counterpart. Sharing a packet
  // never merges distinct chambers, dates, statuses or independent roll calls.
  const key = (row: Agenda) => JSON.stringify([row.jurisdiction, row.date, row.agendaUrl, row.status, row.body.replace(/^Name, /, "")]);
  const primary = new Map<string, Agenda | null>();
  const aliases = new Map<string, string>();
  const voted = new Set(votes.map(v => v.meetingId));
  for (const row of agendas) {
    if (row.body.startsWith("Name, ")) continue;
    const id = key(row);
    primary.set(id, primary.has(id) ? null : row);
  }
  const listingsForSearch = agendas.filter(row => {
    if (!row.body.startsWith("Name, ") || voted.has(row.meetingId)) return true;
    const original = primary.get(key(row));
    if (!original) return true;
    aliases.set(row.meetingId, original.meetingId);
    const seen = new Set(original.items.map(item => JSON.stringify(item)));
    for (const item of row.items) {
      const signature = JSON.stringify(item);
      if (!seen.has(signature)) original.items.push(item);
      seen.add(signature);
    }
    return false;
  });
  function archiveMatches(jurisdiction: string, body: string, day: string, agenda: string | null, minutes: string) {
    return locateMinutes(listings, jurisdiction, body, day, agenda, minutes) !== null;
  }
  const calendar = [...listings.values()].flatMap(row =>
    row.calendar && !aliases.has(row.meeting.meetingId) ? [row.calendar] : []);
  return { agendas: listingsForSearch, votes, aliases, attributions, archiveMatches, calendar };
}
