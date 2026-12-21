import seeds from "../../data/seed/public-meeting-sources.json";
import {civicEventDay} from "../events/lifecycle";
import {parseCarsonPublicCalendar, carsonSupervisorNotices, NEVADA_NOTICES} from "../public-meetings/carson-calendar";
import {sourceLinks, type NevadaAgencyMeeting} from "../public-meetings/nevada-agency-sources";
import {normalizeWhitespace, stripHtml} from "../public-meetings/shared";
import type {PublicMeetingSourceSeed} from "../public-meetings/types";
import {carsonAgenda, granicusListings, localTime} from "./carson-agenda";
import {nativeBodies, cityCalendar, districtCalendar, granicusKey, publisher, validCarson, validCarsonSource} from "./carson-policy";
import {districtText,granicusSchools,schoolFeed,schoolIcal} from "./carson-school";
import {districtMeeting} from "./carson-saved";
import type {Observation, WatchMeeting} from "./types";

const seed = (seeds as PublicMeetingSourceSeed[]).find(s=>s.id==="carson-city-board-of-supervisors")!;
const storedAgenda = /^https:\/\/granicus_production_attachments\.s3\.amazonaws\.com\/carsoncity\/[0-9a-f]{32,64}\.html$/;
type Reader = (url:string)=>Promise<string>;

// The public viewer currently redirects once to a Carson-only HTML object.
// Refuse storage links from page content, redirects to other objects, huge
// responses, access interstitials and binary documents.
async function html(url:string):Promise<string> {
  let code = 0;
  try {
    const result = await fetchHtml(url,status=>{code=status;});
    if (url.startsWith(cityCalendar) && !/\bcalendar_day\b/i.test(result)) throw Error("Calendar markup unavailable");
    return result;
  } catch {
    const source=url===cityCalendar?"city":url.startsWith(cityCalendar+"/")?"month":
      url===publisher?"publisher":url===districtCalendar?"district":url===schoolFeed?"school feed":url===NEVADA_NOTICES?"notice":"agenda";
    console.warn("Carson watch",source,code || "network_error");
    throw Error("Carson source unavailable");
  }
}
async function fetchHtml(url:string,status:(code:number)=>void):Promise<string> {
  if (!validCarsonSource(url) && !granicusKey(url)) throw Error("Unsupported Carson source");
  const options = {redirect:"manual",signal:AbortSignal.timeout(16000),headers:{accept:url===schoolFeed?"text/calendar":"text/html"}} as const;
  let response = await fetch(url,options);
  status(response.status);
  if (response.status>=300 && response.status<400) {
    await response.body?.cancel();
    const target = response.headers.get("location")??"";
    if (!granicusKey(url) || !storedAgenda.test(target)) throw Error("Unknown Carson redirect");
    response = await fetch(target,options);
    status(response.status);
  }
  if (response.status!==200 || !response.body || !(url===schoolFeed?/^text\/calendar(?:;|$)/i:/^text\/html(?:;|$)/i).test(response.headers.get("content-type")??"")) {
    await response.body?.cancel();
    throw Error("Carson calendar or agenda unavailable");
  }
  const limit = url===publisher?12_000_000:2_000_000;
  const chunks:Uint8Array[]=[];
  let size=0;
  const reader = response.body.getReader();
  while (true) {
    const {done,value}=await reader.read();
    if (done) break;
    size+=value.length;
    if (size>limit) {await reader.cancel();throw Error("Carson response size limit");}
    chunks.push(value);
  }
  return new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks));
}

type Candidate = {meeting:WatchMeeting;viewer?:string};

function localCandidate(row:NevadaAgencyMeeting):Candidate | undefined {
  if (!nativeBodies.includes(row.publicBodyName) || !row.sourceUrl) return;
  const day = civicEventDay(row.meetingDate);
  if (!day) return;
  const viewer = row.agendaUrl??undefined;
  const cityId = row.sourceUrl.match(/\/Calendar\/Event\/(\d+)\/\d+$/i)?.[1];
  const id = viewer ? granicusKey(viewer) : cityId && "carson-calendar-"+cityId;
  if (!id) return;
  const status = row.meetingStatus==="cancelled" || /\bpostponed\b/i.test(row.title) ? "cancelled" :
    row.meetingStatus==="rescheduled" ? "rescheduled" : "listed";
  const meeting:WatchMeeting = {id,day,body:row.publicBodyName,status,url:viewer?publisher:row.sourceUrl,
    time:row.meetingTimeKnown?localTime(row.meetingDate):undefined,items:[]};
  return validCarson(meeting) ? {meeting,viewer} : undefined;
}

function districtListings(content:string) {
  const meetings:WatchMeeting[]=[];
  for (const [article] of content.matchAll(/<article\b[^>]*>[\s\S]*?<\/article>/gi)) {
    const title = normalizeWhitespace(stripHtml(article.match(/<div\b[^>]*class=["']fsTitle["'][^>]*>([\s\S]*?)<\/div>/i)?.[1]));
    const name = title.replace(/\b(?:cancell?ed|rescheduled|postponed)\b|[*:–—-]/gi,"").trim();
    if (!/^School Board Meeting$/i.test(name)) continue;
    const startTag = article.match(/<time\b(?=[^>]*class=["']fsStartTime["'])[^>]*>/i)?.[0];
    const stamp = startTag?.match(/\bdatetime=["']([^"']+)["']/i)?.[1];
    const status = /cancell?ed|postponed/i.test(title) ? "cancelled" : /rescheduled/i.test(title) ? "rescheduled" : "listed";
    const meeting = stamp && districtMeeting(stamp,status);
    if (meeting) meetings.push(meeting);
  }
  return meetings.length||/fsStartTime/.test(content)?meetings:districtText(stripHtml(content));
}

export async function collectCarson(now:number=Date.now(), read:Reader=html):Promise<Observation> {
  const today = civicEventDay(new Date(now))!;
  const shift = (n:number)=>new Date(Date.parse(today)+n*86_400_000).toISOString().slice(0,10);
  const from=shift(-7),through=shift(60);
  const sources:string[]=[], candidates:Candidate[]=[];
  let partial = false;
  const [archive,native,notices,schools,ical] = await Promise.allSettled(
    [publisher,cityCalendar,NEVADA_NOTICES,districtCalendar,schoolFeed].map(url=>read(url)));

  if (archive.status==="fulfilled") {
    try {
      const result = granicusListings(archive.value,from,through);
      candidates.push(...result.listings,...granicusSchools(archive.value).map(meeting=>({meeting})));
      sources.push(publisher);
      partial ||= result.partial;
    } catch {partial=true;}
  } else partial=true;

  // These are the city calendar's published Next Month links. Each month
  // stands on its own when an earlier page fails. Never copy a saved event
  // into the collector or assume that a missing occurrence was cancelled.
  const visited = new Set<string>();
  function addMonth(url:string, content:string, month?:string) {
    const rows = parseCarsonPublicCalendar(content,seed,url);
    const entries = rows.map(localCandidate).filter(c=>!!c);
    if (month && !entries.some(c=>c.meeting.day.startsWith(month))) return;
    sources.push(url);
    candidates.push(...entries.filter(c=>!month || c.meeting.day.startsWith(month)));
  }
  let calendarGap=native.status!=="fulfilled";
  if (native.status==="fulfilled") {
    try {
      let url=cityCalendar, content=native.value;
      for (let i=0;i<4;i++) {
        visited.add(url);
        addMonth(url,content);
        const next=sourceLinks(content,url).find(a=>/Next Month/i.test(a.label)&&
          a.href.startsWith(cityCalendar+"/")&&validCarsonSource(a.href))?.href;
        if (!next || visited.has(next) || i===3) break;
        const month=next.match(/-curm-(\d+)\/-cury-(\d+)$/)!;
        if (month[2]+"-"+month[1].padStart(2,"0")>through.slice(0,7)) break;
        url=next;visited.add(url);content=await read(next);
      }
    } catch {calendarGap=true;}
  }
  if (calendarGap) {
    partial=true;
    const cursor=new Date(today.slice(0,7)+"-01T12:00:00Z");
    for (let i=0;i<3;i++) {
      cursor.setUTCMonth(cursor.getUTCMonth()+1);
      const month=cursor.toISOString().slice(0,7);
      if (month>through.slice(0,7)) break;
      const url=cityCalendar+"/-curm-"+(cursor.getUTCMonth()+1)+"/-cury-"+cursor.getUTCFullYear();
      if (visited.has(url) || !validCarsonSource(url)) continue;
      try { addMonth(url,await read(url),month); }
      catch { /* Other published months may still be available. */ }
    }
  }

  // A statewide landing page with today's notices is supplemental. Only an
  // exact supervisor notice bound to a native city event can advance coverage.
  if (notices.status==="fulfilled") {
    try {
      const rows=carsonSupervisorNotices(notices.value,seed,[],new Date(now)).map(localCandidate).filter(c=>!!c);
      if (rows.length) {
        sources.push(NEVADA_NOTICES);
        candidates.push(...rows);
      }
    } catch { /* No statewide notice evidence. */ }
  }
  if (!sources.length) throw Error("No Carson City calendar could be verified");

  // The district calendar is not a freshness signal for the city. Its
  // browser-observed fallback is deliberately separate from this collection.
  const district = schools.status==="fulfilled" ? districtListings(schools.value) : [];
  if (district.length) {
    sources.push(districtCalendar);
    candidates.push(...district.map(meeting=>({meeting})));
  }
  if(ical.status==="fulfilled"){
    try{
      const events=schoolIcal(ical.value);
      if(events.length){
        sources.push(schoolFeed);
        candidates.push(...events.map(meeting=>({meeting})));
      }
    }catch{ /* A calendar header without occurrences does not verify a date. */ }
  }
  const accepted:Candidate[]=[];
  for (const rows of Map.groupBy(candidates,c=>c.meeting.id).values()) {
    const unique=new Set(rows.map(({meeting:m})=>JSON.stringify([m.body,m.day,m.time,m.status])));
    if (unique.size!==1) {
      partial=true;
      const cancelled=rows.find(c=>c.meeting.status==="cancelled");
      if(cancelled && cancelled.meeting.day>=from && cancelled.meeting.day<=through)accepted.push(cancelled);
      continue;
    }
    const candidate=rows.find(c=>c.viewer)??rows[0];
    const {day}=candidate.meeting;
    if (day>=from && day<=through) accepted.push(candidate);
  }

  const meetings:WatchMeeting[]=[];
  let reads=0;
  for (const {meeting,viewer} of accepted.sort((a,b)=>a.meeting.day.localeCompare(b.meeting.day))) {
    if (meetings.length>=120) {partial=true;break;}
    if (!viewer || meeting.status==="cancelled") {meetings.push(meeting);continue;}
    if (++reads>12) {partial=true;continue;}
    try {
      const result=carsonAgenda(await read(viewer),meeting,viewer);
      meetings.push(result.meeting);
      partial ||= result.partial;
    } catch {
      // A failed document read is not a verified withdrawal or correction.
      // Keep the previous observation visibly stale instead of erasing it.
      partial=true;
    }
  }
  // Suppress a redundant calendar card only with a single exact match.
  // Don't transfer the document, the ID, or a status to the other listing.
  const visible:WatchMeeting[]=[];
  for (const slot of Map.groupBy(meetings,m=>JSON.stringify([m.body,m.day,m.time])).values()) {
    const native = slot.find(m=>m.id.startsWith("carson-calendar-"));
    const agenda = slot.find(m=>m.agendaUrl);
    if (slot.length===2 && native && agenda && native.time) {
      if (native.status==="cancelled") {partial=true;visible.push(native);continue;}
      if (native.status===agenda.status) {visible.push(agenda);continue;}
    }
    visible.push(...slot);
  }
  return {meetings:visible,partial,sources};
}
