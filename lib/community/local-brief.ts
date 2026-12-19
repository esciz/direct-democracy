import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import grants from "@/data/seed/carson-grant-review.json";
import cityWatch from "@/data/seed/carson-minutes-watch.json";
import countyWatch from "@/data/seed/nevada-records-coverage.json";
import coverage from "@/data/seed/nevada-jurisdiction-coverage.json";
import { getLocalCommunityBundle } from "@/lib/community/communities";
import { civicEventDay, CIVIC_EVENT_TIME_ZONE } from "@/lib/events/lifecycle";
import { checkbooks, readRuntime, records, sum, type Runtime } from "@/lib/financials/nevada-records";
import type { PublicBodyRecord, PublicMeetingRecord } from "@/lib/public-meetings/types";

type Update = { day: string; body: string; description: string; href: string };
type Listing = Update & { provider: string; priority: number };
type Scheduled = {
  id: string; day: string; provider: string; body: string; title: string; summary: string;
  starts: number | null; priority: number;
};
const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZoneName: "short", timeZone: CIVIC_EVENT_TIME_ZONE });
const carson = "carson-city-board-of-supervisors";
const washoe = "washoe-county-commission";
const week = 7 * 86400000;
const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
export const briefDate = (day: string) => dateFormat.format(new Date(day + "T12:00:00Z"));

function publicLink(value?: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

// Keep only short, dated official links in memory. Never load the agenda, vote or admin datasets.
let latest: { key: string; listings: Listing[]; upcoming: Scheduled[] } | undefined;
function meetingIndex(today: string) {
  try {
    const eventsPath = join(process.cwd(), "data/generated/events-runtime.json");
    const bodiesPath = join(process.cwd(), "data/generated/public-meeting-bodies.json");
    const key = [today, statSync(eventsPath).mtimeMs, statSync(bodiesPath).mtimeMs].join("/");
    if (latest?.key === key) return latest;
    const bodies = JSON.parse(readFileSync(bodiesPath, "utf8")) as PublicBodyRecord[];
    const byId = new Map(bodies.map(row => [row.id, row]));
    const listings: Listing[] = [];
    const upcoming: Scheduled[] = [];
    const days = new Date(Date.parse(today) - 13 * week).toISOString().slice(0, 10);
    for (const row of JSON.parse(readFileSync(eventsPath, "utf8")) as (PublicMeetingRecord & { governing_body?: string })[]) {
      if (!row.meeting_date || row.meeting_status === "cancelled" || /\b(cancelled|canceled|postponed)\b/i.test(row.title)) continue;
      const metadata = byId.get(row.public_body_id);
      const provider = metadata?.seed_source_id;
      const day = civicEventDay(row.meeting_date);
      if (!day || day < days || !provider) continue;
      const name = (row.governing_body || metadata?.name)?.replace(/^Name,\s*/i, "").trim();
      if (!name) continue;
      if (day >= today) {
        const agenda = publicLink(row.agenda_url) || publicLink(row.packet_url);
        if (!row.id || (!agenda && !row.source_urls?.some(publicLink))) continue;
        let starts = row.meeting_time_known !== false && row.meeting_date.includes("T") ? Date.parse(row.meeting_date) : null;
        const title = row.title?.replace(/^Name,\s*/i, "").replace(/\s+[—–-]\s+\d{4}-\d\d-\d\d$/, "").trim() || name;
        // Some calendars encode a fixed UTC offset even across daylight-saving changes.
        const embedded = title.match(/\b(\d{1,2}:\d{2})\s*([ap]m)\b/i);
        if (starts !== null && embedded && !clock.format(starts).toLowerCase().startsWith(embedded[1].replace(/^0/, "") + " " + embedded[2].toLowerCase())) starts = null;
        const summary = row.location?.trim() || (agenda ? "Review the agenda and meeting details." : "Check the official notice for attendance details.");
        upcoming.push({ id: row.id, day, provider, body: name, title, summary, starts, priority: (agenda ? 2 : 0) + (starts !== null ? 1 : 0) });
        continue;
      }
      if (provider === carson && !/^(Board of Supervisors|Planning Commission)$/i.test(name)) continue;
      if (provider === washoe && !/^Board of County Commissioners$/i.test(name)) continue;
      if (provider.endsWith("-school-district") && !/Board of Trustees|School Board/i.test(name)) continue;
      const body = provider.endsWith("-school-district") ? "School Board" : name;
      const minutes = publicLink(row.minutes_url);
      const recording = publicLink(row.video_url);
      const agenda = publicLink(row.agenda_url);
      const href = minutes || recording || agenda || publicLink(row.packet_url);
      if (!href) continue;
      const description = minutes ? "Minutes linked" : recording ? "Meeting video link" : agenda ? "Agenda available" : "Meeting packet available";
      listings.push({ day, body, href, provider, description, priority: minutes ? 4 : recording ? 2 : 1 });
    }
    latest = { key, listings, upcoming };
    return latest;
  } catch { return { listings: [], upcoming: [] }; }
}

function meetingUpdates(sources: Set<string>, today: string, runtime: Runtime | null) {
  const selected = new Map<string, Update & { priority: number }>();
  function add(row: Update, priority: number) {
    if (row.day >= today || Date.parse(today) - Date.parse(row.day) > 13 * week || !publicLink(row.href)) return;
    const key = row.day + "/" + row.body.toLowerCase();
    if ((selected.get(key)?.priority ?? 0) < priority) selected.set(key, { ...row, priority });
  }
  for (const row of meetingIndex(today).listings) if (sources.has(row.provider)) add(row, row.priority);
  if (sources.has(carson)) {
    for (const item of cityWatch.pending) {
      if (item.status !== "Minutes pending" || runtime?.probes.sources?.["carson-watch-" + item.day] === "review") continue;
      const body = item.body === "Carson City School Board" ? "School Board" : item.body;
      const approval = item.note.match(/lists the ([A-Z][a-z]+) (\d{1,2}) minutes\./);
      const description = approval ? approval[1].slice(0, 3) + " " + approval[2] + " minutes listed for approval"
        : item.note.includes("budget amendment") ? "Budget amendment on the agenda"
        : item.note.includes("recording and agenda are posted") ? "Recording posted · Minutes pending" : item.status;
      add({ day: item.day, body, description,
        href: item.agenda || "https://carsoncity.granicus.com/MediaPlayer.php?view_id=2&clip_id=" + item.clip }, 3);
    }
  }
  if (sources.has(washoe)) {
    for (const item of countyWatch.meetings) {
      if (!item.date || runtime?.probes.sources?.[item.date] === "review") continue;
      const href = item.published || item.recording || item.agenda;
      if (href) add({ day: item.date, body: "Board of County Commissioners", href,
        description: item.published ? "Minutes linked" : item.status }, 3);
    }
  }
  return [...selected.values()].sort((a, b) => b.day.localeCompare(a.day) || b.priority - a.priority).slice(0, 3);
}

function funding(sources: Set<string>, runtime: Runtime | null) {
  if (sources.has(carson)) {
    const through = grants.ledgerThrough;
    const latestLedger = runtime?.carson.data?.latest;
    const note = latestLedger && latestLedger > through ? "Newer postings await review" : "Data may lag";
    return {
      caption: "Follow the money · FY 2027", title: "How much went to community grants?",
      intro: "Carson City approved up to", limit: grants.competitiveCents + grants.qualityOfLifeCents,
      scope: "for local organizations.", value: sum(grants.checks.flatMap(check => check.invoices)),
      ratio: "of limit", detail: "Marked paid through " + briefDate(through) + " · " + note,
      href: "/records?section=payments&q=Community+grants", action: "Trace the payments",
      source: grants.documents.minutes.url + "#page=" + grants.documents.minutes.page, label: "Approval minutes",
    };
  }
  if (sources.has(washoe)) {
    const ledger = runtime?.washoe.status === "verified" ? runtime.washoe.data : null;
    const allocations = records.followups;
    const linked = allocations.filter((_, i) => ledger?.grantLinks[i]);
    const limit = allocations.reduce((n, row) => n + row.approved, 0);
    const month = new Date(allocations[0].day + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
    return {
      caption: "Follow the money · " + month, title: "Which county grants have a payment match?",
      intro: "Washoe County allocated", limit, scope: "across " + allocations.length + " district grants under review.",
      value: ledger && linked.length ? linked.reduce((n, row) => n + row.approved, 0) : null,
      ratio: "possible match", detail: ledger ? "Ledger through " + briefDate(ledger.latest) + " · Award links unconfirmed" : "Ledger comparison unavailable. Payments remain unconfirmed.",
      href: "/records?section=grants", action: "Review the grants",
      source: checkbooks.washoe, label: "Ledger (CSV)",
    };
  }
  return null;
}

function localSources(communityId: string) {
  const county = getLocalCommunityBundle(communityId).county?.id;
  return new Set(coverage.jurisdictions.filter(j => j.communityIds.includes(communityId) ||
    (!!county && j.communityIds.includes(county))).map(j => j.providerId));
}

export function upcomingMeetings(communityId: string, now = new Date()) {
  const today = civicEventDay(now)!;
  const sources = localSources(communityId);
  const selected = new Map<string, Scheduled>();
  for (const row of meetingIndex(today).upcoming) {
    if (!sources.has(row.provider) || (row.starts === null ? row.day === today : row.starts <= now.getTime())) continue;
    const group = [row.provider, row.day, row.body.toLowerCase().replace(/[^a-z0-9]/g, "")].join("/") + "/";
    if (row.starts === null && [...selected.keys()].some(key => key.startsWith(group))) continue;
    selected.delete(group + "unknown");
    const key = group + (row.starts ?? "unknown");
    if (row.priority > (selected.get(key)?.priority ?? -1)) selected.set(key, row);
  }
  return [...selected.values()].sort((a, b) => a.day.localeCompare(b.day) ||
    (a.starts ?? Infinity) - (b.starts ?? Infinity) || a.title.localeCompare(b.title)).slice(0, 4)
    .map(({ id, title, summary, day, starts }) => ({
      id, title, summary, meta: briefDate(day) + " · " + (starts === null ? "Time to confirm" : clock.format(starts)),
      href: "/events/" + encodeURIComponent(id), status: "upcoming" as const,
    }));
}

export function localBrief(communityId: string, now = new Date()) {
  const today = civicEventDay(now)!;
  const sources = localSources(communityId);
  const runtime = sources.has(carson) || sources.has(washoe)
    ? readRuntime() ?? readRuntime(join(process.cwd(), "data/seed/nevada-checkbook-review.json"))
    : null;
  return { today, funding: funding(sources, runtime), updates: meetingUpdates(sources, today, runtime) };
}
