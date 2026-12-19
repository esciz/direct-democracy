import { createHash } from "node:crypto";
import registry from "@/data/seed/timeline-jurisdictions.json";
import { getLocalCommunityBundle } from "@/lib/community/communities";
import type { Runtime } from "./nevada-records";
import { carsonTimelines } from "./timeline-carson";
import { washoeTimelines } from "./timeline-washoe";
import type { TimelineCase, TimelineEvent } from "./timeline-types";

export type TimelineArea = {
  id: string; name: string; communityId: string; countyId: string;
  jurisdictions: string[]; scope: string; bodyIds: string[];
  cases?: TimelineCase[];
};
export const timelineAreas: TimelineArea[] = registry;
const builders = new Map<string, (runtime: Runtime | null) => TimelineCase[]>([
  ["carson", carsonTimelines], ["washoe", washoeTimelines],
]);

export function areaForCommunity(communityId?: string) {
  if (!communityId) return timelineAreas[0];
  const county = getLocalCommunityBundle(communityId).county?.id;
  // Prefer an exact local government over a surrounding county.
  return timelineAreas.find(a => a.communityId === communityId) ??
    timelineAreas.find(a => a.countyId === communityId || a.communityId === county);
}

export function timelineUrl(area: TimelineArea, id?: string, query?: string, kind?: string) {
  const params = new URLSearchParams({ view: "timeline", communityId: area.communityId });
  if (id) params.set("case", id);
  if (query) params.set("q", query);
  if (kind) params.set("kind", kind);
  return "/accountability?" + params.toString();
}

export function chronological(events: TimelineEvent[]) {
  // Preserve source order within a day. A day alone establishes no sequence.
  return [...events].sort((a, b) => a.day === b.day ? 0 :
    !a.day ? 1 : !b.day ? -1 : a.day < b.day ? -1 : 1);
}

export function reviewedCases(area: TimelineArea, runtime: Runtime | null) {
  // Public projection is limited to reviewed anchors and the existing checked
  // ledger extensions. Discovery leads never become website events by name.
  const assemble = builders.get(area.id);
  const cases = [...(assemble ? assemble(runtime) : []), ...(area.cases ?? [])];
  return cases.map(c => ({ ...c, events: chronological(c.events) }));
}

// Check the entire jurisdiction before a new civic release is marked live.
export function timelineDigest(cases: TimelineCase[]) {
  return createHash("sha256").update(JSON.stringify(cases)).digest("hex");
}

export function findCases(cases: TimelineCase[], query: string) {
  const words = (s: string) => s.toLowerCase().replace(/[^\p{Letter}\p{Number}]+/gu, " ").trim();
  const terms = words(query).split(/\s+/);
  return cases.filter(c => {
    const text = words([c.company, c.title, c.ref, c.summary,
      ...c.events.flatMap(e => [e.kind, e.label, e.day, e.description, e.reference, e.recipient])].join(" "));
    return terms.every(t => text.includes(t));
  });
}

// A timing comparison requires one unambiguous board decision. Never assign
// a recipient a personal vote on the strength of a board tally or a name.
export function timingNote(event: TimelineEvent, events: TimelineEvent[]) {
  if (event.kind !== "contribution" || !event.day || event.status !== "documented") return null;
  const votes = events.filter(e => e.kind === "vote" && e.day && e.status === "documented");
  if (votes.length !== 1) return null;
  const days = (Date.parse(event.day) - Date.parse(votes[0].day!)) / 86_400_000;
  if (!Number.isInteger(days)) return null;
  if (days === 0) return "Same day as the board vote. Order unknown.";
  return Math.abs(days).toLocaleString("en-US") + (Math.abs(days) === 1 ? " day" : " days") +
    (days > 0 ? " after" : " before") + " the board vote";
}
