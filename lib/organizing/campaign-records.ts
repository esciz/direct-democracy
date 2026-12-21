import {topicById} from "../issue-tracker/topics";
import {projectMeetingRecords,type TrackedMeeting} from "../issue-tracker/meetings";
import { meetingIndex } from "@/lib/ai/meetings";
import { watchedIndex, type WatchExtras } from "../meeting-watch/projection";
import { civicEventDay } from "@/lib/events/lifecycle";
import { eventSourceId, meetingRecords, type CivicSource } from "./sources";

type Projection = Pick<ReturnType<typeof meetingIndex>, "calendar" | "votes" | "aliases">;
type Reference = { started: string; event?: string; eventDate?: string; decision?: string };

export type CampaignEvidence = {
  event: CivicSource | null;
  decision: CivicSource | null;
  matches: CivicSource[];
  choices: CivicSource[];
  changed: boolean;
  upcoming: boolean;
};

export type CampaignRecords = {
  events: CivicSource[];
  decisions: CivicSource[];
  resolve: (reference: Reference) => CampaignEvidence;
  unavailable?: boolean;
  upcomingForIssue?: (id:string)=>readonly TrackedMeeting[];
};

const empty = (): CampaignEvidence => ({
  event: null, decision: null, matches: [], choices: [], changed: false, upcoming: false,
});
const unavailable = (): CampaignRecords => ({ events: [], decisions: [], resolve: empty, unavailable: true });

// Rebuild from the current public release. Only IDs and the original meeting
// date need to be stored on a campaign. Never trust submitted text or URLs.
export function projectCampaignRecords(communityId: string, data: Projection, now = Date.now()): CampaignRecords {
  const today = civicEventDay(new Date(now));
  if (!today) return unavailable();
  const records = meetingRecords(communityId, data, today, "");
  const counts = new Map<string, number>();
  for (const { meetingId } of data.calendar) counts.set(meetingId, (counts.get(meetingId) ?? 0) + 1);

  const events = records.events.filter(({ row }) => counts.get(row.meetingId) === 1 && !data.aliases.has(row.meetingId));
  // Preserve the evidence for review after the meeting starts. A confirmed
  // start time closes both enrollment and the organizer's meeting picker.
  const upcoming = ({row}: typeof events[number]) => row.date >= today && !(row as WatchExtras).watch?.started;
  const calendar = new Map(events.map(entry => [entry.row.meetingId, entry]));
  const bySource = new Map(events.map(entry => [entry.source.id, entry]));
  // Only aliases already reconciled in the public meeting index qualify.
  // Sharing a packet, governing body, date or topic never creates an alias.
  for (const [alias, id] of data.aliases) {
    const entry = calendar.get(id);
    if (entry && !counts.has(alias)) bySource.set(eventSourceId(alias), entry);
  }

  const calls = records.decisions.flatMap(({ source, row, meetingIds }) => {
    const ids = new Set([...meetingIds].map(id => data.aliases.get(id) ?? id));
    if (ids.size !== 1) return [];
    const [id] = ids;
    const event = calendar.get(id)?.row;
    if (counts.has(id) && !event) return [];
    if (event && (event.date !== row.date || event.jurisdiction !== row.jurisdiction ||
        (event.body !== row.body && !event.body.startsWith(row.body + " and ")))) return [];
    // Some historical roll calls have public minutes but no calendar row.
    // These remain available for manual review, never automatic matching.
    return [{ source, meeting: event?.meetingId }];
  });
  const decisions = calls.map(call => call.source);

  const resolve = ({ started, event: eventId, eventDate, decision: decisionId }: Reference): CampaignEvidence => {
    const start = civicEventDay(started);
    if (!start || start > today) return empty();
    const entry = eventId ? bySource.get(eventId) : undefined;
    const event = entry && entry.row.date >= start ? entry.source : null;
    // A meeting match alone cannot establish relevance or credit for a result.
    const choices = decisions.filter(row => row.date >= start);
    const matches = entry && event
      ? calls.filter(call => call.meeting === entry.row.meetingId).map(call => call.source) : [];
    return {
      event, matches, choices,
      decision: choices.find(row => row.id === decisionId) ?? null,
      changed: Boolean(event && eventDate && eventDate !== event.date),
      upcoming: Boolean(event && entry && upcoming(entry)),
    };
  };

  const agendaByIssue=new Map<string,TrackedMeeting[]>();
  function upcomingForIssue(id:string){
    const topic=topicById(id);
    if(!topic || topic.communityId!==communityId)return [];
    if(!agendaByIssue.has(id)){
      const result=projectMeetingRecords(topic,data,now);
      agendaByIssue.set(id,result.items.filter(item=>item.kind==="upcoming"));
    }
    return agendaByIssue.get(id)!;
  }
  return { events: events.filter(upcoming).map(entry => entry.source), decisions, resolve, upcomingForIssue };
}

// Keep the release-only reader synchronous for offline audits. Live pages,
// the inbox and mutations all resolve against the same watched calendar.
export async function liveCampaignRecords(communityId: string, now = Date.now()): Promise<CampaignRecords> {
  try {
    return projectCampaignRecords(communityId, await watchedIndex(communityId, now), now);
  } catch {
    return unavailable();
  }
}

export function campaignRecords(communityId: string, now = Date.now()): CampaignRecords {
  try {
    return projectCampaignRecords(communityId, meetingIndex(), now);
  } catch {
    return unavailable();
  }
}
