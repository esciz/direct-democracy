import type {WatchExtras} from "../meeting-watch/projection";
import { createHash } from "node:crypto";
import { meetingIndex } from "@/lib/ai/meetings";
import { getCommunityById } from "@/lib/community/communities";
import { civicEventDay } from "@/lib/events/lifecycle";
import { localNews, localPetitions, localQuestions } from "./sources-db";

export type CivicSource = {
  id: string;
  kind: "event" | "decision" | "vote" | "petition" | "news";
  title: string;
  href: string;
  date: string;
  detail: string;
};

type Meetings = Pick<ReturnType<typeof meetingIndex>, "calendar" | "votes">;
const limit = 24;
const meetingId = /^meeting-[a-z0-9-]{1,192}$/;
const key = (...parts: unknown[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");
export const eventSourceId = (id: string) => "event-" + key(id);

function text(value: string, max = 240) {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > max ? clean.slice(0, max - 1).trimEnd() + "…" : clean;
}

// Discovery pages intentionally include neighboring jurisdictions. A group
// watch is narrower: match its actual jurisdiction and spelling variants.
function sourceScope(communityId: string) {
  const place = getCommunityById(communityId);
  if (!place) return null;
  const names = place.scope === "national" ? ["United States", "Federal"]
    : place.scope === "state" ? ["Nevada", "Nevada System of Higher Education"]
    : (["carson-city", "carson-city-county"].includes(communityId) ? ["Carson City", "Carson City County"] : [place.name])
      .flatMap(name => [name, name + ", Nevada", name + ", NV"]);
  return { names, scope: place.scope };
}

type PublicVote = Meetings["votes"][number];
function rollCallKey(row: PublicVote) {
  // Keep the same link when a reviewed archive later joins its calendar.
  // Two motions can share an item number, so include the published title.
  return key(row.jurisdiction, row.body, row.date, row.item, row.title, row.sourceUrl.split("#")[0]);
}

function releasedVote(row: PublicVote, today: string) {
  return row.date <= today && civicEventDay(row.date) === row.date && row.title && row.official &&
    (meetingId.test(row.meetingId) || /^(carson-board-clip|washoe-bcc)-[0-9]+$/.test(row.meetingId));
}

// The picker and detail route apply the same withdrawal and conflict checks.
function rollCalls(rows: PublicVote[], today: string, names?: string[]) {
  type Call = { first: PublicVote; choices: Map<string, PublicVote["vote"]>; meetingIds: Set<string> };
  const calls = new Map<string, Call>();
  const conflicts = new Set<string>();
  for (const row of rows) {
    if ((names && !names.includes(row.jurisdiction)) || !releasedVote(row, today)) continue;
    const hash = rollCallKey(row);
    if (conflicts.has(hash)) continue;
    const call = calls.get(hash) ?? { first: row, choices: new Map<string, PublicVote["vote"]>(), meetingIds: new Set<string>() };
    if (row.tally !== call.first.tally || (call.choices.has(row.official) && call.choices.get(row.official) !== row.vote)) {
      conflicts.add(hash);
      calls.delete(hash);
      continue;
    }
    call.choices.set(row.official, row.vote);
    call.meetingIds.add(row.meetingId);
    calls.set(hash, call);
  }
  return calls;
}

export function publicRollCall(id: string) {
  if (!/^rollcall-[a-f0-9]{64}$/.test(id)) return null;
  const call = rollCalls(meetingIndex().votes, civicEventDay(new Date())!).get(id.slice("rollcall-".length));
  if (!call) return null;
  const { first, choices } = call;
  return {
    title: first.title, jurisdiction: first.jurisdiction, date: first.date, item: first.item, body: first.body,
    tally: first.tally, minutes: first.sourceUrl, choices: [...choices.entries()],
    event: meetingId.test(first.meetingId) ? "/events/" + first.meetingId : null,
  };
}

// Campaigns need to re-check older links against the same public records
// as the picker without treating its display limit as a withdrawal.
export function meetingRecords(communityId: string, data: Meetings, today: string, from = today) {
  const scope = sourceScope(communityId);
  const events: { source: CivicSource; row: Meetings["calendar"][number] }[] = [];
  const decisions: { source: CivicSource; row: PublicVote; meetingIds: Set<string> }[] = [];
  if (!scope) return { events, decisions };
  for (const row of data.calendar) {
    if (!scope.names.includes(row.jurisdiction) || !meetingId.test(row.meetingId) || row.date < from ||
        civicEventDay(row.date) !== row.date || !["listed", "rescheduled"].includes(row.status)) continue;
    const watch=(row as WatchExtras).watch;
    const detail = [watch?.time&&watch.time+" PT",row.status === "rescheduled" && "Rescheduled", row.agendaUrl ? "Agenda available" : "Calendar notice · Agenda pending",
      row.title.includes(row.body) ? null : row.body, row.items[0]?.title].filter(Boolean).join(" · ");
    events.push({ row, source: { id: eventSourceId(row.meetingId), kind: "event", date: row.date,
      title: text(row.title), detail: text(detail), href: watch?.href ?? "/events/" + row.meetingId } });
  }

  // Use only named roll calls already released by the public meeting reader.
  // Never infer an outcome or the remaining votes from a partial tally.
  for (const [hash, { first: row, meetingIds }] of rollCalls(data.votes, today, scope.names)) {
    const detail = [row.body, row.item && "Item " + row.item, row.tally || "Named votes recorded"].filter(Boolean).join(" · ");
    decisions.push({ row, meetingIds, source: { id: "decision-" + hash, kind: "decision", date: row.date, title: text(row.title),
      detail: text(detail), href: "/decisions/rollcall-" + hash } });
  }
  events.sort((a, b) => a.source.date.localeCompare(b.source.date));
  decisions.sort((a, b) => b.source.date.localeCompare(a.source.date));
  return { events, decisions };
}

export function meetingSources(communityId: string, data: Meetings, today: string): CivicSource[] {
  const { events, decisions } = meetingRecords(communityId, data, today);
  return [
    ...events.slice(0, limit).map(record => record.source),
    ...decisions.slice(0, limit).map(record => record.source),
  ];
}

export async function civicSources(communityId: string): Promise<{ items: CivicSource[]; partial: boolean }> {
  const scope = sourceScope(communityId);
  if (!scope) return { items: [], partial: true };
  const now = new Date();
  const today = civicEventDay(now)!;
  const { names } = scope;
  function fromRecord(kind: CivicSource["kind"], row: { id: string; date: Date; title: string },
    href: string, detail: string): CivicSource {
    return { kind, id: kind + "-" + key(row.id), date: civicEventDay(row.date)!, title: text(row.title), href, detail: text(detail) };
  }
  const results = await Promise.allSettled([
    localQuestions(names, scope.scope, now).then(rows => rows.map(row =>
      fromRecord("vote", row, "/voting?question=" + row.id, row.jurisdiction + " · Civic question · Eligibility rules apply"))),
    localNews(names, now).then(rows => rows.map(row =>
      fromRecord("news", row, "/news/mention-" + row.id, row.publisher + " · " + row.jurisdiction))),
    localPetitions(names, now).then(rows => rows.map(row =>
      fromRecord("petition", row, "/petitions/" + row.id, row.jurisdiction + " · " + row.status + " · Reference only"))),
    Promise.resolve().then(() => meetingSources(communityId, meetingIndex(), today)),
  ]);
  return {
    items: results.flatMap(result => result.status === "fulfilled" ? result.value : []),
    partial: results.some(result => result.status === "rejected"),
  };
}
