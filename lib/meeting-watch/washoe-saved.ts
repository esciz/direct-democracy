import observed from "../../data/seed/washoe-calendar-observations.json";
import { nevadaMeetingDate } from "../public-meetings/nevada-agency-sources";
import { body, calendar, clock, prefix, validWashoe } from "./washoe-policy";
import type { WatchMeeting } from "./types";

// A dated local snapshot remains separate from every live retrieval.
export function savedWashoe(): {observedOn:string; meetings:WatchMeeting[]} {
  const { observedOn, commission } = observed;
  const meetings: WatchMeeting[] = [];
  if (commission.body === body && commission.calendar === calendar) for (const e of commission.events) {
    const day = nevadaMeetingDate(e.date), time = clock(e.time);
    if (!day?.startsWith(commission.range+"-") || !time) continue;
    const row: WatchMeeting = {id:prefix+"legistar-"+e.id, day, time, body, status:"listed", url:calendar, items:[]};
    if (e.note) row.label = e.note;
    if (validWashoe(row)) meetings.push(row);
  }
  return {observedOn, meetings};
}
