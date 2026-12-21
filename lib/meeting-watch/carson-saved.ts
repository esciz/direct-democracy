import observations from "../../data/seed/carson-school-calendar-observations.json";
import {civicEventDay} from "../events/lifecycle";
import {districtCalendar, schoolBoard} from "./carson-policy";
import type {WatchMeeting} from "./types";

const clock = new Intl.DateTimeFormat("en-US", {
  timeZone:"America/Los_Angeles", hourCycle:"h23", hour:"2-digit", minute:"2-digit",
});

// Accept the exact published timestamp only when its UTC offset agrees
// with Nevada wall time. A generic month or annual recurrence is not a date.
export function districtMeeting(start:string, status:WatchMeeting["status"]):WatchMeeting | undefined {
  if (!/^20\d\d-\d\d-\d\dT\d\d:\d\d:00-0[78]:00$/.test(start)) return;
  const day = start.slice(0,10), time = start.slice(11,16);
  if (civicEventDay(start) !== day || clock.format(new Date(start)) !== time) return;
  return {id:"carson-school-"+day, body:schoolBoard, day, time, url:districtCalendar, status, items:[]};
}

// Dated evidence stays outside the observation collector and can never
// advance the last successful check or imply a new agenda was posted.
export function savedCarson():{observedOn:string;meetings:WatchMeeting[]} {
  const {source,section,title,starts,observedOn} = observations;
  const meetings:WatchMeeting[] = [];
  if (source === districtCalendar && section === "Upcoming Board Meetings" && title === "School Board Meeting" &&
      civicEventDay(observedOn) === observedOn) {
    for (const group of Map.groupBy(starts,s=>s.slice(0,10)).values()) {
      if (group.length !== 1) continue;
      const meeting = districtMeeting(group[0],"listed");
      if (meeting) meetings.push(meeting);
    }
  }
  return {observedOn, meetings};
}
