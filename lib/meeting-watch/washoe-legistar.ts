import observed from "../../data/seed/washoe-calendar-observations.json";
import { civicEventDay } from "../events/lifecycle";
import { nevadaMeetingDate } from "../public-meetings/nevada-agency-sources";
import { api, body, calendar, clock, detailBase, legistarId, prefix, validWashoe, validWashoeSource } from "./washoe-policy";
import { clean } from "./washoe-speakup";
import type { Observation, WatchMeeting } from "./types";

type Reader = (url:string)=>Promise<string>;
type Event = {
  EventId:number; EventBodyId:number; EventBodyName:string; EventInSiteURL:string;
  EventDate:string; EventTime:string; EventAgendaStatusName:string; EventAgendaLastPublishedUTC:string;
};

function detailKey(html:string) {
  const feed=html.match(/<link href="Feed\.ashx\?M=CalendarDetail&amp;ID=(\d{1,12})&amp;GUID=([0-9a-fA-F-]{36})&amp;/i);
  if (!feed) throw Error("Missing Legistar event identity");
  const url=detailBase+"?ID="+feed[1]+"&GUID="+feed[2];
  if (!validWashoeSource(url)) throw Error("Unbound Legistar identity");
  return url;
}

// A floating local DTSTART in Washoe's iCalendar export is corroborated by
// the same ID, GUID, board and day in the county's HTML meeting detail.
export function legistarMeeting(url:string,html:string,ics:string):WatchMeeting {
  if (url!==detailKey(html)) throw Error("Legistar calendar mismatch");
  const params=new URL(url).searchParams;
  const heading=clean(html.match(/<title>([\s\S]*?)<\/title>/i)?.[1]??"");
  const official=/^Washoe County - Meeting of Board of County Commissioners on (\d\d?\/\d\d?\/20\d\d)(?: at (\d\d?:\d\d [AP]M))?$/i.exec(heading);
  const span=(name:string)=>clean(html.match(new RegExp('<span id="ctl00_ContentPlaceHolder1_lbl'+name+'">([\\s\\S]*?)</span>','i'))?.[1]??"");
  const lines=ics.replace(/\r?\n[ \t]/g,"").split(/\r?\n/);
  const field=(key:string)=>{
    const found=lines.filter(x=>x.startsWith(key+":"));
    if(found.length>1) throw Error("Ambiguous iCalendar event");
    return found[0]?.slice(key.length+1);
  };
  const start=field("DTSTART")?.match(/^(20\d\d)(\d\d)(\d\d)T(\d\d)(\d\d)00$/);
  if(!official || !start || field("SUMMARY")!==body || !lines.includes("BEGIN:VCALENDAR") ||
     lines.filter(l=>l==="BEGIN:VEVENT").length!==1 || !lines.includes("END:VEVENT") || !lines.includes("END:VCALENDAR"))
    throw Error("Unbound iCalendar event");
  const day=start[1]+"-"+start[2]+"-"+start[3], time=start[4]+":"+start[5];
  if (civicEventDay(day)!==day || nevadaMeetingDate(official[1])!==day || nevadaMeetingDate(span("Date"))!==day ||
      (official[2] && clock(official[2])!==time) || (span("Time") && clock(span("Time"))!==time)) throw Error("Calendar disagreement");
  const note=field("DESCRIPTION") ?? "";
  const statusText=[note,span("Location"),field("STATUS"),field("METHOD")].join(" ");
  const status=/\b(?:cancell?ed|cancel)\b/i.test(statusText)?"cancelled":/\brescheduled\b/i.test(statusText)?"rescheduled":"listed";
  if (/\bpostponed\b/i.test(statusText)) throw Error("Unconfirmed start");
  const row:WatchMeeting={id:prefix+"legistar-"+params.get("ID"),body,day,time,url,status,items:[]};
  if (/^(?:Swearing in ceremony|Special (?:Meeting|Workshop)|Workshop|Budget Workshop|Canvass)$/i.test(note)) row.label=note;
  const raw=html.match(/<a id="ctl00_ContentPlaceHolder1_hypAgenda" href="(View\.ashx\?[^"]+)"/i)?.[1];
  if (raw && status!=="cancelled") {
    const agenda=new URL(raw.replace(/&amp;/g,"&"),calendar);
    if (agenda.searchParams.get("G")==="84249440-C071-40A3-8231-F8E59BEF9FE7") agenda.searchParams.delete("G");
    if(legistarId(agenda.href,["A","AADA"])!==params.get("ID")) throw Error("Foreign agenda");
    row.agendaUrl=agenda.href;
  }
  if (!validWashoe(row)) throw Error("Invalid county meeting");
  return row;
}

// Only a published agenda is eligible. Legistar's desktop table can truncate
// text mid-word at 1,100 characters. Read the public event items instead.
function agendaItems(row:WatchMeeting, id:number, raw:string) {
  const items=JSON.parse(raw);
  if (!Array.isArray(items) || !items.length || items.length>500) throw Error("Incomplete event items");
  const seen=new Set<string>();
  for (const value of items) {
    if (value?.EventItemEventId!==id) throw Error("Foreign event item");
    const item=String(value.EventItemAgendaNumber??"").trim().replace(/\.$/,"");
    if (!item) continue;
    const title=value.EventItemTitle;
    if (seen.has(item)||typeof title!=="string"||!title.trim()||title.length>3500||row.items.length>=160 ||
        /[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(title))
      throw Error("Invalid or ambiguous agenda item");
    row.items.push({item,title:title.replace(/\s+/g," ").trim()});
    seen.add(item);
  }
  if (!row.items.length || !validWashoe(row)) throw Error("Empty or invalid agenda");
}

export async function extraLegistar(start:string,end:string,listed:WatchMeeting[],read:Reader):Promise<Observation> {
  const sources:string[]=[],meetings:WatchMeeting[]=[];
  let partial=false;
  // Previously observed keys are discovery hints only. The reader below
  // never uses a saved date, time or status as a fresh observation.
  const candidates = new Map<string,{html?:string;event?:Event}>();
  for(const event of observed.commission.events) {
    const day=nevadaMeetingDate(event.date);
    const url=detailBase+"?ID="+event.id+"&GUID="+event.guid;
    if (day && day>=start && day<=end && validWashoeSource(url)) candidates.set(url,{});
  }
  const query=new URLSearchParams({$filter:"EventBodyName eq 'Board of County Commissioners' and EventDate ge datetime'"+start+
    "' and EventDate le datetime'"+end+"'",$top:"100",$orderby:"EventDate asc"});
  try {
    const data:Event[]=JSON.parse(await read(api+"?"+query));
    if (!Array.isArray(data) || data.length>=100) throw Error("Unexpected event list");
    sources.push(api);
    for (const event of data) {
      if (event?.EventBodyId!==138 || event.EventBodyName!==body || !Number.isSafeInteger(event.EventId) ||
          event.EventInSiteURL!==detailBase+"?LEGID="+event.EventId+"&GID=601&G=84249440-C071-40A3-8231-F8E59BEF9FE7" ||
          !/^20\d\d-\d\d-\d\dT00:00:00$/.test(event.EventDate)) {partial=true;continue;}
      const day=event.EventDate.slice(0,10);
      if (day<start || day>end || listed.some(r=>r.day===day&&r.time===clock(event.EventTime)&&r.items.length)) continue;
      if (candidates.size>=12) {partial=true;break;}
      try {
        const html=await read(event.EventInSiteURL);
        candidates.set(detailKey(html),{html,event});
      }catch { partial=true; }
    }
  } catch { partial=true; }

  const urls=[...candidates.keys()].slice(0,12);
  if (urls.length<candidates.size) partial=true;
  for(let i=0;i<urls.length;i+=2) {
    await Promise.all(urls.slice(i,i+2).map(async url=>{
      try {
        const {html,event}=candidates.get(url)!;
        const ical=new URL("View.ashx?M=IC&"+new URL(url).search.slice(1),calendar).href;
        const detail=html??await read(url);
        const row=legistarMeeting(url,detail,await read(ical));
        if (event && (row.day!==event.EventDate.slice(0,10) || row.time!==clock(event.EventTime))) throw Error("API disagreement");
        if (row.day<start || row.day>end) return;
        if (row.agendaUrl && event?.EventAgendaStatusName==="Final" && event.EventAgendaLastPublishedUTC) {
          try { agendaItems(row,event.EventId,await read(api+"/"+event.EventId+"/eventitems")); }
          catch {row.items=[];partial=true;}
        }
        sources.push(url);
        meetings.push(row);
      }catch {partial=true;}
    }));
  }
  return {sources:sources.sort(),meetings,partial};
}
