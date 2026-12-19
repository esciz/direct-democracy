import { join } from "node:path";
import { readRuntime } from "@/lib/financials/nevada-records";
import { findCases, reviewedCases, timelineAreas, timelineUrl, type TimelineArea } from "@/lib/financials/timelines";
import type { TimelineCase, TimelineEvent, TimelineSource } from "@/lib/financials/timeline-types";
import { site } from "./site";

const defaultResults = 10;
const maxResults = 20;
const maxEvents = 32;
const maxSources = 4;

// Only public citation destinations used by the reviewed timelines. Never
// resolve a caller's URL, infer a file path from an ID or fetch a citation.
const sourceHosts = new Set([
  "carsoncity.granicus.com", "carsoncity.spending.socrata.com", "d3n9y02raazwpg.cloudfront.net",
  "washoe-nv.legistar.com", "washoe.cobblestone.software", "washoecounty.spending.socrata.com",
  "washoelife.washoecounty.gov", "www.washoecounty.gov",
  "www.nvsos.gov", "www.transparencyusa.org", "www.carsonnow.org",
]);
const sourceParams = new Set([
  "view_id", "clip_id", "doc_id", "cycle", "o", "y", "syn", "M", "ID", "GUID", "Options", "Search", "cid", "fid",
]);

function citations(sources: TimelineSource[]) {
  const result: TimelineSource[] = [];
  for (const source of sources) {
    if (result.length === maxSources) break;
    if (source.url.length > 512 || !URL.canParse(source.url)) continue;
    const url = new URL(source.url);
    if (url.protocol !== "https:" || url.username || url.password || url.port || !sourceHosts.has(url.hostname)
      || (url.hash && !/^#page=\d+$/.test(url.hash))
      || [...url.searchParams.keys()].some(key => !sourceParams.has(key))) continue;
    result.push({ label: source.label, url: url.href });
  }
  return result;
}

// Match the release and fallback used by the public /accountability page.
// No research files, pending discovery queue, or account data are consulted.
function publicRuntime() {
  return readRuntime() ?? readRuntime(join(process.cwd(), "data/seed/nevada-checkbook-review.json"));
}

function summary(area: TimelineArea, record: TimelineCase) {
  return {
    id: area.id + ":" + record.id,
    jurisdiction: area.id,
    jurisdictionName: area.name,
    company: record.company,
    title: record.title,
    reference: record.ref,
    summary: record.summary,
    gaps: [...record.gaps],
    eventCount: record.events.length,
    url: site + timelineUrl(area, record.id) + "#timeline-case",
  };
}

function eventDetail(event: TimelineEvent) {
  return {
    kind: event.kind,
    day: event.day,
    status: event.status,
    label: event.label,
    description: event.description,
    ...(event.reference ? { reference: event.reference } : {}),
    ...(event.recipient ? { recipient: event.recipient } : {}),
    ...(event.cents !== undefined ? { cents: event.cents } : {}),
    sources: citations(event.sources),
  };
}

// If future releases add long runs of checks, retain the decision, campaign
// entries and conflicts first. Keep the published order and unknown dates.
function selectEvents(events: TimelineEvent[]) {
  if (events.length <= maxEvents) return events;
  const priority = events.filter(e => e.kind !== "payment" || e.status === "conflict" || e.status === "pending");
  const keep = new Set(priority.slice(0, maxEvents));
  for (const event of events) {
    if (keep.size === maxEvents) break;
    keep.add(event);
  }
  return events.filter(e => keep.has(e)).slice(0, maxEvents);
}

export function coverage() {
  const runtime = publicRuntime();
  return timelineAreas.map(area => ({
    id: area.id, name: area.name, communityId: area.communityId,
    count: reviewedCases(area, runtime).length,
    url: site + timelineUrl(area),
  }));
}

// Preserve company names and references. Translate only common evidence terms,
// never expand a person or organization into related entities.
function terms(query: string) {
  return query.replace(/\b(?:(?:vendor|campaign)\s+)?(?:contributions?|donations?|donors?)\b/gi, "contribution")
    .replace(/\b(vote|payment|contract|invoice)s\b/gi, "$1")
    .replace(/(\S)\s+(?:project|work)$/i, "$1");
}

export function searchRecords(options: { query?: string; jurisdiction?: string; limit?: number } = {}) {
  const { query = "", jurisdiction = "", limit = defaultResults } = options;
  if (typeof query !== "string" || query.length > 100 || typeof jurisdiction !== "string" || jurisdiction.length > 80) return [];
  if (query.trim() && !/[\p{Letter}\p{Number}]/u.test(query)) return [];
  const selected = jurisdiction.trim().toLowerCase();
  const take = Number.isFinite(limit) ? Math.max(1, Math.min(maxResults, Math.floor(limit))) : defaultResults;
  const runtime = publicRuntime();
  const results: ReturnType<typeof summary>[] = [];
  const keywords = terms(query.trim());
  for (const area of timelineAreas) {
    if (selected && ![area.id, area.name, area.communityId, area.countyId].some(name => name.toLowerCase() === selected)) continue;
    const records = reviewedCases(area, runtime);
    for (const record of keywords ? findCases(records, keywords) : records) {
      results.push(summary(area, record));
      if (results.length >= take) return results;
    }
  }
  return results;
}

export function getRecord(id: string) {
  if (typeof id !== "string" || id.length > 100 || !/^[a-z][a-z0-9-]*:[a-z0-9-]+$/.test(id)) return null;
  const [areaId, caseId] = id.split(":");
  const area = timelineAreas.find(item => item.id === areaId);
  if (!area) return null;
  const record = reviewedCases(area, publicRuntime()).find(item => item.id === caseId);
  if (!record) return null;
  const events = selectEvents(record.events).map(eventDetail);
  return {
    ...summary(area, record),
    events,
    truncated: events.length !== record.events.length,
    note: "Amounts are in US cents. Approvals, invoices and payments can overlap. A posted payment does not establish bank clearance. A shared name or timing alone cannot establish identity, participation in a vote or influence.",
  };
}
