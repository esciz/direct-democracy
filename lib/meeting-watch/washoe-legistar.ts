import observed from "../../data/seed/washoe-calendar-observations.json";
import { legistarFeeds, legistarFeedRows, legistarIcal, type LegistarListing } from "./legistar-calendar";
import { nevadaMeetingDate } from "../public-meetings/nevada-agency-sources";
import { api, body, calendar, clock, commission, detailBase, legistarId, prefix, validWashoe, validWashoeSource } from "./washoe-policy";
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
  const {day,time,note,status:calStatus}=legistarIcal(ics,body);
  if (!official || nevadaMeetingDate(official[1])!==day || nevadaMeetingDate(span("Date"))!==day ||
      (official[2] && clock(official[2])!==time) || (span("Time") && clock(span("Time"))!==time)) throw Error("Calendar disagreement");
  const location=span("Location");
  const status=calStatus==="cancelled" || /\b(?:cancell?ed|cancel)\b/i.test(location)?"cancelled":
    /\brescheduled\b/i.test(location)?"rescheduled":calStatus;
  if (/\bpostponed\b/i.test(location)) throw Error("Unconfirmed start");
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
  // The public department calendar lists future meetings well before
  // Legistar's separate agenda API. Discover new keys afresh on each poll.
  const candidates = new Map<string,{html?:string;event?:Event;listing?:LegistarListing}>();
  const hasAgenda=(day:string,time?:string)=>listed.some(m=>m.day===day && m.time===time && m.items.length);
  for (const url of legistarFeeds(commission,start,end)) {
    try {
      const result=legistarFeedRows(commission,url,await read(url),start);
      sources.push(url);
      partial ||= result.partial;
      for (const listing of result.rows) {
        // A published SpeakUp agenda does not rule out a later cancellation.
        if (listing.day<start || listing.day>end) continue;
        candidates.set(listing.detail,{listing});
      }
    } catch {
      partial=true;
      // Only on a failed annual lookup, try known identifiers for that
      // year. A stored date or time is never evidence of a current meeting.
      for(const event of observed.commission.events) {
        const day=nevadaMeetingDate(event.date);
        const key=detailBase+"?ID="+event.id+"&GUID="+event.guid;
        if (day && day>=start && day<=end && day.startsWith(url.slice(-4)+"-") && validWashoeSource(key))
          candidates.set(key,{});
      }
    }
  }
  const query=new URLSearchParams({$filter:"EventBodyId eq 138 and EventDate ge datetime'"+start+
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
      if (day<start || day>end || hasAgenda(day,clock(event.EventTime))) continue;
      if (candidates.size>=12) {partial=true;break;}
      try {
        const html=await read(event.EventInSiteURL);
        const key=detailKey(html);
        candidates.set(key,{...candidates.get(key),html,event});
      }catch { partial=true; }
    }
  } catch { partial=true; }

  const order=(key:string)=>{
    const {event,listing}=candidates.get(key)!;
    return listing?listing.day+"T"+listing.time:event?.EventDate??"";
  };
  const urls=[...candidates.keys()].sort((a,b)=>order(a).localeCompare(order(b))).slice(0,12);
  if (urls.length<candidates.size) partial=true;
  for(let i=0;i<urls.length;i+=2) {
    await Promise.all(urls.slice(i,i+2).map(async url=>{
      try {
        const {html,event,listing}=candidates.get(url)!;
        const ical=new URL("View.ashx?M=IC&"+new URL(url).search.slice(1),calendar).href;
        const detail=html??await read(url);
        const row=legistarMeeting(url,detail,await read(ical));
        if (listing && (row.day!==listing.day || row.time!==listing.time)) throw Error("Department calendar disagreement");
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
