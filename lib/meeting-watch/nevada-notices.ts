import {civicEventDay} from "../events/lifecycle";
import type {Observation,WatchMeeting} from "./types";

// Public selectors on notice.nv.gov: SelectEntities (City 210, K-12 299),
// SelectBodies for each entity, then SelectNotices by public body. The home
// page is only a recent subset. Each body endpoint includes future notices.
// Only add reviewed IDs and title scopes. Never follow a URL supplied in JSON.
const tourism = "Carson City Culture & Tourism Authority";
export const tourismCalendar = "https://visitcarsoncity.biz/meetings/";
const feeds = [
  {id:1163, body:tourism, title:/\b(?:CC\s*CTA|Carson City Cultur(?:e|al) (?:&|and) Tourism Authority)\b/i},
  {id:1320, body:"Board of Supervisors", title:/\bBoard of Supervisors\b/i},
  {id:1501, body:"Planning Commission", title:/\bPlanning Commission\b/i},
  {id:1490, body:"9-1-1 Surcharge Advisory Committee", title:/\b9-?1-?1 Surcharge\b/i},
  {id:1500, body:"Parks and Recreation Commission", title:/\bParks (?:&|and) Recreation Commission\b/i},
  {id:9784, body:"Joint Meeting of the Open Space Advisory Committee and the Parks and Recreation Commission",
    title:/\bOpen Space Advisory Committee\b.*\bParks (?:&|and) Recreation Commission\b/i},
  {id:1830, body:"Carson City School District Board of Trustees", title:/\b(?:School Board|Board of (?:School )?Trustees)\b/i},
].map(f=>({...f,source:"https://notice.nv.gov/API/SelectNotices?id="+f.id}));
type Feed = (typeof feeds)[number];
export const nevadaNoticeSources:readonly string[] = feeds.map(f=>f.source);
export function validNevadaSource(url:string) {
  return url===tourismCalendar || nevadaNoticeSources.includes(url);
}
const listing=(feed:Feed)=>feed.body===tourism?tourismCalendar:feed.source;
export function validNevadaMeeting(m:WatchMeeting):boolean {
  if (!["listed","rescheduled","cancelled"].includes(m.status) || !Array.isArray(m.items) || m.items.length ||
      m.label!==undefined || m.agendaUrl!==undefined ||
      m.commentClose!==undefined || !/^20\d\d-\d\d-\d\d$/.test(m.day) || civicEventDay(m.day)!==m.day ||
      (m.time!==undefined && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(m.time))) return false;
  if (m.id==="carson-tourism-"+m.day) return m.body===tourism && m.url===tourismCalendar;
  const key=/^carson-nevada-(\d+)-[1-9]\d{0,11}$/.exec(m.id);
  return !!key && feeds.some(f=>String(f.id)===key[1] && f.body===m.body && listing(f)===m.url);
}

async function readSource(url:string):Promise<string> {
  if (!validNevadaSource(url)) throw Error("Unknown notice source");
  const mime=url===tourismCalendar?"text/html":"application/json";
  const response=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(12000),headers:{accept:mime}});
  if (response.status!==200 || !response.body || response.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!==mime) {
    await response.body?.cancel();
    throw Error("Notice response "+response.status);
  }
  const reader=response.body.getReader(), chunks:Uint8Array[]=[];
  let size=0;
  for (;;) {
    const {done,value}=await reader.read();
    if (done) break;
    if ((size+=value.length)>1_000_000) {await reader.cancel();throw Error("Oversized notice response");}
    chunks.push(value);
  }
  return new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks));
}

const localDay=(year:string,month:string,date:string)=>
  civicEventDay(year+"-"+month.padStart(2,"0")+"-"+date.padStart(2,"0"));
function localClock(value:string) {
  const m=/^([1-9]|0[1-9]|1[0-2]):([0-5]\d)\s*([ap])\.?m\.?$/i.exec(value);
  if (m) return String(Number(m[1])%12+(m[3].toLowerCase()==="p"?12:0)).padStart(2,"0")+":"+m[2];
}
function statusOf(status:string,title:string):WatchMeeting["status"] | undefined {
  if (/^(?:cancell?ed|postponed)$/i.test(status) || /\b(?:cancell?ed|postponed)\b/i.test(title)) return "cancelled";
  if (!/^(scheduled|rescheduled)$/i.test(status)) return;
  return /\brescheduled\b/i.test(status+" "+title)?"rescheduled":"listed";
}

function notices(feed:Feed,content:string):Observation {
  const rows:unknown=JSON.parse(content);
  if (!Array.isArray(rows) || rows.length>500) throw Error("Unexpected notice format");
  const meetings:WatchMeeting[]=[];
  let partial=false;
  for (const r of rows) {
    if (!r || typeof r.NoticeType!=="string" || typeof r.NoticeTitle!=="string") {partial=true;continue;}
    const title=r.NoticeTitle.trim().replace(/\s+/g," ");
    // The district can post unrelated hearings. A hearing can also explicitly
    // be a board meeting (for example, the Authority's public budget hearing).
    if (r.NoticeType!=="Meeting" && !(r.NoticeType==="Hearing" && /\bmeeting\b/i.test(title))) continue;
    if (!feed.title.test(title) || typeof r.Status!=="string" || typeof r.StartDate!=="string" ||
        typeof r.StartTime!=="string" || !Number.isSafeInteger(r.ID) || r.ID<1 || r.ID>999_999_999_999) {
      partial=true;continue;
    }
    const date=/^(\d{1,2})\/(\d{1,2})\/(20\d\d)$/.exec(r.StartDate.trim());
    const day=date && localDay(date[3],date[1],date[2]);
    const time=localClock(r.StartTime.trim()),status=statusOf(r.Status.trim(),title);
    if (!day || !status || (!time && !/^(?:TBD|TBA|)$/i.test(r.StartTime.trim()))) {partial=true;continue;}
    meetings.push({id:"carson-nevada-"+feed.id+"-"+r.ID,body:feed.body,day,time,status,url:listing(feed),items:[]});
  }
  return {meetings,partial,sources:rows.length && !meetings.length && partial?[]:[feed.source]};
}

const monthNames="January February March April May June July August September October November December".split(" ");
const plain=(html:string)=>html.replace(/<[^>]*>/g," ").replace(/&nbsp;/gi," ").replace(/&amp;/gi,"&").replace(/\s+/g," ").trim();
function tourismDates(html:string):Observation {
  const block=/<h1\b[^>]*>\s*Board Meetings\s*<\/h1>([\s\S]{0,2500}?)<ul\b[^>]*>([\s\S]{1,15000}?)<\/ul>/i.exec(html);
  const intro=plain(block?.[1]??"");
  if (!block || !/Carson City Culture (?:and|&) Tourism Authority/i.test(intro) ||
      !/meetings will be held on the following dates/i.test(intro)) throw Error("No Authority schedule");
  // A published meeting time may qualify explicit dates, never a recurrence.
  const clock=intro.match(/The meeting is held at (\d{1,2}:\d{2}\s*[ap]\.?m\.?)\s+at\b/i)?.[1];
  const time=clock?localClock(clock):undefined;
  let partial=false;
  const meetings:WatchMeeting[]=[];
  for (const [,item] of block[2].matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const title=plain(item);
    const parts=/^([A-Za-z]+) (\d{1,2}), (20\d\d)(.*)$/.exec(title);
    const day=parts && localDay(parts[3],String(monthNames.indexOf(parts[1])+1),parts[2]);
    if (!day || !parts || /<(?:del|strike|s)\b|line-through/i.test(item)) {partial=true;continue;}
    const note=parts[4].replace(/^[\s–—-]+/,"");
    const specific=localClock(note.replace(/^at\s+/i,""));
    const status=statusOf("Scheduled",title)!;
    if (note && !specific && status!=="cancelled" && !/^FY\d+ Budget Hearing & Regular Board Meeting$/i.test(note)) {
      partial=true;continue;
    }
    meetings.push({id:"carson-tourism-"+day,body:tourism,day,time:specific??time,status,url:tourismCalendar,items:[]});
  }
  if (!meetings.length) throw Error("Missing Authority dates");
  return {meetings,partial,sources:[tourismCalendar]};
}

export async function collectNevadaNotices(now:number=Date.now(),read=readSource):Promise<Observation> {
  const today=civicEventDay(new Date(now))!;
  const shift=(n:number)=>new Date(Date.parse(today)+n*86400_000).toISOString().slice(0,10);
  const start=shift(-7),end=shift(60);
  const sources:string[]=[],rows:WatchMeeting[]=[];
  let partial=false;
  const results=await Promise.allSettled([
    ...feeds.map(async f=>notices(f,await read(f.source))),
    (async()=>tourismDates(await read(tourismCalendar)))(),
  ]);
  for (const result of results) {
    if (result.status==="rejected") {partial=true;continue;}
    sources.push(...result.value.sources);
    rows.push(...result.value.meetings);
    partial ||= result.value.partial;
  }
  const unique:WatchMeeting[]=[];
  const disputed=new Set<string>();
  for (const copies of Map.groupBy(rows,m=>m.id).values()) {
    const first=copies[0];
    if (copies.some(m=>m.day!==first.day || m.time!==first.time || m.status!==first.status)) {
      partial=true;
      if (first.body===tourism) for (const row of copies) disputed.add(row.day);
      continue;
    }
    if (first.day>=start && first.day<=end) unique.push(first);
  }
  // Prefer a state notice's stable ID and event-specific time. A static
  // annual schedule must not revive a cancelled, moved or disputed listing.
  const meetings=unique.filter(m=>m.body!==tourism);
  const authority=unique.filter(m=>m.body===tourism);
  const moved=authority.some(m=>m.status==="rescheduled");
  for (const group of Map.groupBy(authority,m=>m.day).values()) {
    const board=group.find(m=>m.id.startsWith("carson-tourism-"));
    const state=group.filter(m=>m!==board);
    if (!state.length && board && (disputed.has(board.day) || moved)) {partial=true;continue;}
    if (board && state.some(m=>m.status!==board.status || (board.time && m.time && m.time!==board.time))) partial=true;
    const cancellations=group.filter(m=>m.status==="cancelled");
    if (cancellations.length && cancellations.length!==group.length) partial=true;
    if (cancellations.length) meetings.push(cancellations.find(m=>m!==board)??cancellations[0]);
    else meetings.push(...(state.length?state:group));
  }
  return {meetings,sources,partial};
}
