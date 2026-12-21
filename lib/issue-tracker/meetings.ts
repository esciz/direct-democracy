import { createHash } from "node:crypto";
import {agendaExcerpt} from "../meeting-watch/summary";
import {watchedIndex,type WatchExtras,type ItemExtras} from "../meeting-watch/projection";
import {readWatch} from "../meeting-watch/read";
import { meetingIndex } from "../ai/meetings";
import { civicEventDay } from "../events/lifecycle";
import { meetingRecords as publicRecords } from "../organizing/sources";
import { matchesTopic, type Topic } from "./topics";

type Projection = Pick<ReturnType<typeof meetingIndex>, "calendar" | "votes" | "aliases">;
export type TrackedMeeting = {
  id: string; day: string; title: string; detail: string; href: string; sourceUrl: string;
  kind: "upcoming" | "agenda" | "vote" | "decision"; reference?: string; schedule?:string;
};
type Result = { watchPartial?: boolean; available: boolean; agendasAvailable: boolean; votesAvailable: boolean; items: TrackedMeeting[] };
const unavailable = (): Result => ({ available: false, agendasAvailable: false, votesAvailable: false, items: [] });
const unsafe = /[<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/;
const action = /\b(?:possible action|public hearing|consider(?:ation)?|vote on|request for approval|approv(?:e|al)|authoriz(?:e|ation)|adopt(?:ion)?)\b/i;
const excluded = /\b(?:minutes|public comments?|closed session|informational|non[- ]action|no (?:action|vote)|not for action|discussion only|cancell?ed|withdrawn|postponed|removed from|tabled)\b/i;

// Match a public item title, never a whole packet or an attendee's comment.
// Require the reference type on plain contract numbers. Reject extensions,
// amounts and neighboring docket numbers that share a normalized prefix.
function related(topic: Topic, title: string) {
  if (unsafe.test(title) || !matchesTopic(topic, title)) return false;
  return topic.terms.some(term => {
    if (/^\d+$/.test(term)) {
      return new RegExp("\\bcontract\\s*(?:no\\.?|number|#)?\\s*" + term + "\\b(?![-/.]\\w)", "i").test(title);
    }
    if (/^[a-z0-9-]*\d[a-z0-9-]*$/i.test(term)) {
      return new RegExp("(?<![\\p{L}\\p{N}.$/-])" + term + "(?![\\p{L}\\p{N}/-]|[.,]\\d)", "iu").test(title);
    }
    return matchesTopic({ ...topic, terms: [term] }, title);
  });
}

export function actionItem(topic:Topic,title:string){
  return !excluded.test(title)&&action.test(title)&&related(topic,title);
}

// The public projection binds the approved host, registered body, document
// and item. Reuse the same scope, conflict checks and decision IDs as the
// roll-call detail page. Historical roll calls can lack a calendar listing.
function scoped(communityId: string, today: string, data: Projection) {
  const { events, decisions } = publicRecords(communityId, data, today, "");
  const counts = new Map<string, number>();
  for (const row of data.calendar) counts.set(row.meetingId, (counts.get(row.meetingId) ?? 0) + 1);
  const calendar = events.filter(({ row }) => counts.get(row.meetingId) === 1 && !data.aliases.has(row.meetingId));
  return { calendar, decisions, data, counts };
}

function select(topic: Topic, today: string, { calendar, decisions, data, counts }: ReturnType<typeof scoped>): Result {
  const query = "?communityId=" + encodeURIComponent(topic.communityId);
  const items: TrackedMeeting[] = [];
  const seen = new Set<string>();
  const agendasAvailable = calendar.some(({ row }) => row.agendaUrl && row.items.length);
  const votesAvailable = decisions.length > 0;
  for (const { row, source, meetingIds } of decisions) {
    if (!related(topic, row.title) || unsafe.test(source.detail)) continue;
    const ids = new Set([...meetingIds].map(id => data.aliases.get(id) ?? id));
    if (ids.size !== 1) continue;
    const [id] = ids;
    const event = calendar.find(entry => entry.row.meetingId === id)?.row;
    if (counts.has(id) && (!event || event.date !== row.date || event.jurisdiction !== row.jurisdiction ||
        event.body !== row.body && !event.body.startsWith(row.body + " and "))) continue;
    const document = row.sourceUrl.split("#")[0];
    const choices = new Set<string>();
    for (const v of data.votes) {
      if (!meetingIds.has(v.meetingId) || v.date !== row.date || v.body !== row.body || v.jurisdiction !== row.jurisdiction ||
          v.item !== row.item || v.title !== row.title || v.sourceUrl.split("#")[0] !== document ||
          !v.official || unsafe.test(v.official) || !["Yes", "No", "Abstained"].includes(v.vote)) continue;
      choices.add(v.official + " (" + v.vote + ")");
    }
    if (!choices.size) continue;
    items.push({ kind: "vote", id: source.id, day: row.date, title: row.title, href: source.href + query,
      detail: source.detail + " · Named in minutes · " + [...choices].sort().join(", "),
      sourceUrl: row.sourceUrl, reference: row.item ?? undefined });
    if (row.item) seen.add(JSON.stringify([id, row.date, row.item]));
  }
  for (const { row, source } of calendar) {
    if (!row.agendaUrl || unsafe.test(row.body)) continue;
    for (const item of row.items) {
      if (!actionItem(topic,item.title) || unsafe.test(item.item ?? "")) continue;
      if (item.item && seen.has(JSON.stringify([row.meetingId, row.date, item.item]))) continue;
      const identity = JSON.stringify([row.meetingId, row.date, row.agendaUrl, item.item, item.title]);
      if (seen.has(identity)) continue;
      seen.add(identity);
      const watch=(row as WatchExtras).watch;
      const upcoming = row.date >= today && !watch?.started;
      const sourceUrl=(item as ItemExtras).watchUrl??row.agendaUrl;
      const title=watch?agendaExcerpt(item.title,sourceUrl):item.title;
      const revision=title!==item.title?createHash("sha256").update(item.title).digest("hex"):undefined;
      const schedule=watch?[watch.time,watch.commentClose,revision].filter(Boolean).join("/"):undefined;
      const detail = [row.body, watch?.time&&watch.time+" PT",
        watch?.commentClose&&"eComment cutoff "+watch.commentClose.replace("T"," ")+" PT", item.item && "Item " + item.item, item.page && "Page " + item.page,
        row.status === "rescheduled" && "Rescheduled", upcoming ? "Listed for consideration. Check the agenda for changes."
          : "Listed on the agenda. This listing does not establish a decision."].filter(Boolean).join(" · ");
      items.push({ id: "agenda-" + createHash("sha256").update(identity).digest("hex"), day: row.date,
        kind: upcoming ? "upcoming" : "agenda", title, detail, href: watch?.href??(source.href + query),
        sourceUrl, reference: item.item ?? undefined,schedule:schedule||undefined });
    }
  }
  return { available: agendasAvailable || votesAvailable, agendasAvailable, votesAvailable, items };
}

export function projectMeetingRecords(topic: Topic, data: Projection, now: number): Result {
  const today = civicEventDay(new Date(now));
  return today ? select(topic, today, scoped(topic.communityId, today, data)) : unavailable();
}

// The watch and daily release are request-cached across local topics.
export async function meetingRecords(topic: Topic, now = Date.now()): Promise<Result> {
  const today = civicEventDay(new Date(now));
  if (!today) return unavailable();
  try {
    const [index,watch]=await Promise.all([watchedIndex(topic.communityId,now),readWatch(topic.communityId,now).catch(()=>null)]);
    const result=select(topic,today,scoped(topic.communityId,today,index));
    return {...result,watchPartial:!!watch&&(watch.partial||watch.stale)};
  } catch {
    return unavailable();
  }
}
