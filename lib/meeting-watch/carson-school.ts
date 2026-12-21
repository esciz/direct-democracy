import {civicEventDay} from "../events/lifecycle";
import {nevadaMeetingDate} from "../public-meetings/nevada-agency-sources";
import {normalizeWhitespace,stripHtml} from "../public-meetings/shared";
import {districtCalendar,publisher,schoolBoard} from "./carson-policy";
import {localTime} from "./carson-agenda";
import type {WatchMeeting} from "./types";
export {schoolFeed} from "./carson-policy";

type Status=WatchMeeting["status"];
const pacific="America/Los_Angeles";

function titleStatus(text:string,expected:RegExp):Status|undefined {
  const title=normalizeWhitespace(text.replace(/\b(?:cancell?ed|postponed|rescheduled)\b|[*:–—-]/gi," "));
  if(!expected.test(title))return;
  return /cancell?ed|postponed/i.test(text)?"cancelled":/rescheduled/i.test(text)?"rescheduled":"listed";
}

function clock(hour:string,minute:string,meridian:string) {
  const h=Number(hour);
  if(h<1||h>12||Number(minute)>59)return;
  return String(h%12+(meridian.toUpperCase()==="PM"?12:0)).padStart(2,"0")+":"+minute;
}

// Only explicit starts are accepted. Reject midnight rollovers, daylight-saving
// gaps and ambiguous wall times rather than assigning an implicit offset.
function occurrence(day:string|null,time:string|undefined,status:Status|undefined,url:string):WatchMeeting[] {
  if(!day||!status||!time||civicEventDay(day)!==day||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return [];
  const instants=["-07:00","-08:00"].map(offset=>day+"T"+time+":00"+offset)
    .filter(t=>civicEventDay(t)===day&&localTime(t)===time);
  if(instants.length!==1)return [];
  return [{id:"carson-school-"+day,body:schoolBoard,day,time,url,status,items:[]}];
}

// The city streams district meetings too. Read only named, timed upcoming
// rows with a city event link. Archived start times describe recordings.
export function granicusSchools(html:string):WatchMeeting[] {
  const table=html.match(/<table\b[^>]*aria-labelledby=["']upcoming-events-heading["'][^>]*>([\s\S]*?)<\/table>/i)?.[1];
  if(!table)return [];
  const text=(s:string)=>normalizeWhitespace(stripHtml(s.replace(/<span\b[^>]*class=["']visuallyHidden["'][^>]*>[\s\S]*?<\/span>/gi,"")));
  const meetings:WatchMeeting[]=[];
  for(const [row] of table.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)){
    const cells=[...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>text(m[1]));
    const status=titleStatus(cells[0]??"",/^Carson City School Board(?: (?:Regular )?Meeting)?$/i);
    const start=cells[1]?.match(/^([A-Za-z]+\.? \d\d?, 20\d\d)\s*[-–—]?\s*(\d\d?):(\d\d)\s*([AP]M)$/i);
    if(!status||!start)continue;
    const ids=new Set([...row.matchAll(/(?:["'])(?:https:)?\/\/carsoncity\.granicus\.com\/(?:AgendaViewer|MediaPlayer)\.php\?view_id=2&(?:amp;)?event_id=([1-9]\d{0,11})(?=["'])/g)].map(m=>m[1]));
    if(ids.size!==1)continue;
    meetings.push(...occurrence(nevadaMeetingDate(start[1]),clock(start[2],start[3],start[4]),status,publisher));
  }
  return meetings;
}

// Accept only a complete, verbatim district-page section. A search snippet,
// recurrence, or meeting date mentioned in the instructions cannot qualify.
export function districtText(text:string):WatchMeeting[] {
  const sections=normalizeWhitespace(text).split("Upcoming Board Meetings");
  if(sections.length!==2)return [];
  const block=sections[1].split("Board Meeting Resources");
  if(block.length!==2||block[0].length>5000)return [];
  const entries=[...block[0].matchAll(/\b([A-Za-z]{3} \d{1,2} 20\d{2}) (.{1,70}?) (\d\d?) ?: ?(\d\d) ([AP]M) Carson City Community Center, 851 E\. William St\., Carson City, NV 89701\b/gi)];
  if(entries.length!==(block[0].match(/School Board Meeting/gi)?.length??0))return [];
  return entries.flatMap(([,date,title,h,m,ap])=>
    occurrence(nevadaMeetingDate(date),clock(h,m,ap),titleStatus(title,/^School Board Meeting$/i),districtCalendar));
}

// The district's "Upcoming Board Meetings" element supplies the Finalsite
// feed UUID. Empty timezone-only calendars do not confirm any date. Do not
// expand recurrence rules or treat exceptions and tentative holds as events.
export function schoolIcal(text:string):WatchMeeting[] {
  const lines=text.trim().replace(/\r?\n[ \t]/g,"").split(/\r?\n/);
  if(lines[0]!=="BEGIN:VCALENDAR"||lines.at(-1)!=="END:VCALENDAR"||
    lines.filter(s=>s==="BEGIN:VCALENDAR"||s==="END:VCALENDAR").length!==2||
    lines.filter(s=>s.startsWith("METHOD:")).join()!=="METHOD:PUBLISH"||
    !lines.includes("TZID:"+pacific))return [];
  const meetings:WatchMeeting[]=[];
  const seen=new Set<string>();
  let event:string[]|undefined;
  for(const line of lines){
    if(line==="BEGIN:VEVENT"){if(event)return [];event=[];continue;}
    if(line!=="END:VEVENT"){if(event)event.push(line);continue;}
    if(!event)return [];
    const fields=event;
    event=undefined;
    if(fields.some(s=>/^(?:BEGIN|END|EXDATE|RDATE|RRULE|RECURRENCE-ID)[:;]/i.test(s)))continue;
    const field=(key:string)=>fields.filter(s=>s.startsWith(key+":"));
    if(field("UID").length!==1||field("SUMMARY").length!==1||field("STATUS").length>1)continue;
    const title=field("SUMMARY")[0].slice(8);
    const state=titleStatus(title,/^School Board Meeting$/i);
    if(!state)continue;
    const id=field("UID")[0].slice(4).trim();
    if(!id||seen.has(id))return [];
    seen.add(id);
    const declared=field("STATUS")[0];
    if(declared&&declared!=="STATUS:CONFIRMED"&&declared!=="STATUS:CANCELLED")continue;
    const status=declared==="STATUS:CANCELLED"?"cancelled":state;
    const starts=fields.filter(s=>/^DTSTART[:;]/i.test(s));
    if(starts.length!==1)continue;
    const match=starts[0].match(/^DTSTART(;TZID=America\/Los_Angeles)?:(20\d\d)(\d\d)(\d\d)T(\d\d)(\d\d)00(Z?)$/);
    if(!match||Boolean(match[1])===Boolean(match[7]))continue;
    const day=match[2]+"-"+match[3]+"-"+match[4],time=match[5]+":"+match[6];
    if(civicEventDay(day)!==day||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))continue;
    const utc=day+"T"+time+":00Z";
    meetings.push(...occurrence(match[7]?civicEventDay(utc):day,match[7]?localTime(utc):time,status,districtCalendar));
  }
  return event?[]:meetings;
}
