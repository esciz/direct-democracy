import { statSync } from "node:fs";
import { join } from "node:path";
import { civicJsonPath, readCivicJsonSync } from "../dataops/packed-runtime";
import { civicEventDay } from "../events/lifecycle";
import { projectMeetings, type MeetingFiles } from "./meeting-index";

export type MeetingSearch = { query?: string; jurisdiction?: string; limit?: number; meetingId?: string; official?: string };
const inputs = {
  events: "events-runtime.json", bodies: "public-meeting-bodies.json", items: "public-meeting-items-runtime.json",
  actions: "officials-runtime.json", votes: "public-meeting-votes.json",
} as const;
type Data = ReturnType<typeof projectMeetings>;
let cache: { fingerprint: string; data: Data } | undefined;

// Keep only the public projection, and refresh when a local release changes.
// A missing runtime file can reduce coverage without suppressing reviewed archives.
function index() {
  const files = new Map<string, string>();
  const fingerprint = Object.entries(inputs).map(([name, file]) => {
    const path = civicJsonPath(join(process.cwd(), "data/generated", file));
    if (!path) return "";
    const stats = statSync(path, { throwIfNoEntry: false });
    if (!stats) return "";
    files.set(name, path);
    return [path, stats.ino, stats.mtimeMs, stats.size].join(":");
  }).join("|");
  if (cache?.fingerprint === fingerprint) return cache.data;
  function read(name: keyof MeetingFiles): MeetingFiles["events"] {
    const file = files.get(name);
    if (file) try {
      const rows = readCivicJsonSync<unknown>(file);
      if (Array.isArray(rows)) return rows.filter(r => r && typeof r === "object" && !Array.isArray(r));
    } catch {
      // Never substitute unreviewed parser output or a private source.
    }
    return [];
  }
  const actions = read("actions");
  const data = projectMeetings({ events: read("events"), bodies: read("bodies"), items: read("items"),
    actions, votes: actions.length ? read("votes") : [] });
  cache = { fingerprint, data };
  return data;
}

// Internal server callers also need the full set of attributed actions, without search pagination.
export { index as meetingIndex };

const agendaNote = "Nevada local dates. Agendas can change. Listed dates and proposed items do not establish attendance, a decision or a payment. Item counts cover only indexed excerpts. An empty list can mean the text is unavailable. Check the linked agenda for the full text.";
const voteNote = "Selected individual choices from official minutes. Washoe’s reviewed canvass names only the dissenters. No vote is inferred from a tally, attendance, motion or second. When a joint meeting lists separate minutes, only the matching board’s unconflicted document qualifies. Missing records leave the official’s position unknown.";
const normalize = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, " ").trim();

function jurisdictionKey(value: string) {
  const name = normalize(value).replace(/ (?:nv|nevada)$/, "");
  return name === "carson" ? "carson city" : name === "washoe" ? "washoe county" : name;
}

function filters(input: MeetingSearch) {
  const meetingId = input.meetingId && (index().aliases.get(input.meetingId) ?? input.meetingId);
  const jurisdiction = input.jurisdiction?.trim();
  const place = jurisdictionKey(jurisdiction ?? "");
  const query = input.query?.trim();
  // An ISO date must describe the meeting itself. Matching its pieces as
  // keywords can pull in an unrelated item 11 from a meeting in May.
  const dates = query?.match(/\b\d{4}-\d{2}(?:-\d{2})?\b/g) ?? [];
  const terms = normalize(query ?? "").split(" ").filter(Boolean);
  const person = input.official?.trim();
  const names = normalize(person ?? "").split(" ").filter(Boolean);
  return {
    matches: (row: { meetingId: string; jurisdiction: string; date: string }) =>
      dates.every(date => row.date.startsWith(date)) &&
      (!meetingId || meetingId === row.meetingId) && (!jurisdiction || place === jurisdictionKey(row.jurisdiction)),
    named: (official: string) => !person || (names.length > 0 && names.every(name => normalize(official).split(" ").includes(name))),
    contains: (text: string, vote?: string) => {
      if (!query) return true;
      const value = normalize(text);
      return terms.length > 0 && terms.every(word => {
        if (vote && ["yes", "no", "abstain", "abstained"].includes(word)) return vote.toLowerCase().startsWith(word);
        return value.includes(word);
      });
    },
  };
}
function results<T>(matches: T[], limit = 10, note: string) {
  const records = matches.slice(0, Number.isSafeInteger(limit) ? Math.min(20, Math.max(1, limit)) : 10);
  return { records, total: matches.length, truncated: records.length < matches.length, note };
}

export function searchAgendas(input: MeetingSearch = {}) {
  const { agendas, votes } = index();
  const { matches, contains, named } = filters(input);
  const byOfficial = input.official?.trim() ? new Set(votes.filter(v => named(v.official)).map(v => v.meetingId)) : null;
  const today = civicEventDay(new Date())!;
  const rows = agendas.flatMap(({ items, ...a }) => {
    if (!matches(a) || (byOfficial && !byOfficial.has(a.meetingId))) return [];
    const header = [a.date, a.body, a.jurisdiction, a.title, a.status].join(" ");
    const all = contains(header);
    const shown = all ? items : items.filter(i => contains([header, i.item, i.title].join(" ")));
    if (!all && !shown.length) return [];
    return [{ ...a, items: shown.slice(0, 5), itemCount: items.length, itemsTruncated: items.length > Math.min(5, shown.length) }];
  });
  // Near-term meetings first, then earlier meetings in reverse chronology.
  rows.sort((a, b) => {
    const future = a.date >= today;
    if (future !== (b.date >= today)) return future ? -1 : 1;
    return (future ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)) || a.meetingId.localeCompare(b.meetingId);
  });
  return results(rows, input.limit, agendaNote);
}

export function searchVotes(input: MeetingSearch = {}) {
  const { matches, contains, named } = filters(input);
  const rows = index().votes.filter(v => matches(v) && named(v.official) &&
    contains([v.date, v.jurisdiction, v.body, v.item, v.title, v.official, v.vote].join(" "), v.vote));
  rows.sort((a, b) => b.date.localeCompare(a.date) || a.meetingId.localeCompare(b.meetingId) ||
    (a.page ?? 0) - (b.page ?? 0) || (a.item ?? "").localeCompare(b.item ?? "") || a.official.localeCompare(b.official));
  return results(rows, input.limit, voteNote);
}

export function meetingCoverage() {
  const { agendas, votes } = index();
  const counts = new Map<string, { name: string; agendas: number; votes: number }>();
  for (const source of ["agendas", "votes"] as const) {
    for (const { jurisdiction: name } of source === "agendas" ? agendas : votes) {
      const count = counts.get(name) ?? { name, agendas: 0, votes: 0 };
      count[source]++;
      counts.set(name, count);
    }
  }
  return {
    agendas: agendas.length, votes: votes.length, jurisdictions: [...counts.values()].sort((a, b) => a.name.localeCompare(b.name)),
    note: "Agendas count dated listings with official links. Votes count individual official choices, not motions or member responses. Both collections are partial.",
  };
}
