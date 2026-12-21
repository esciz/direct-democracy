import { civicEventDay } from "../events/lifecycle";
import { legistarMeetingDocuments } from "../public-meetings/document-links";
import { nevadaMeetingDate, sourceLinks } from "../public-meetings/nevada-agency-sources";
import { api, body, calendar, cdbg, clock, county, detailBase, legistarId, noticeId, past, prefix, rss, speak, validWashoe } from "./washoe-policy";
import { extraLegistar } from "./washoe-legistar";
import { clean, postedAgenda, speakListings } from "./washoe-speakup";
import type { Observation, WatchMeeting } from "./types";

// Fixed county portals only. Agenda pages are constructed from a validated
// meeting slug and a bounded, consecutive page number. Never follow a URL
// supplied by a public comment, a notice, a redirect or an attachment.
async function get(url:string) {
  // Both the county announcements and the API have exceeded ten seconds.
  // Use a bounded timeout per publisher, including the HTML fallback.
  const json=url.startsWith(api);
  const budget=json||url===rss||url===county?30_000:10_000;
  const name=json?"Legistar API":url.startsWith(new URL(calendar).origin+"/Feed.ashx")?"department RSS":new URL(url).hostname;
  const response = await fetch(url,{redirect:"error",signal:AbortSignal.timeout(budget)})
    .catch((e:unknown)=>{
      console.warn("Washoe watch",name,e instanceof Error && e.name==="TimeoutError"?"timeout":"unavailable");
      throw e;
    });
  if (response.status!==200 || !response.body || !/^(?:text\/(?:html|calendar)|application\/json|(?:application|text)\/(?:rss\+)?xml)\b/i.test(response.headers.get("content-type")??""))
  {
    console.warn("Washoe watch",name,response.status);
    await response.body?.cancel();
    throw Error("Washoe source unavailable");
  }
  const chunks:Uint8Array[] = [];
  let bytes=0;
  const reader=response.body.getReader();
  try {
    while (true) {
      const {done,value}=await reader.read();
      if (done) break;
      if ((bytes+=value.length)>6_000_000) throw Error("Washoe source size limit");
      chunks.push(value);
    }
  } finally { await reader.cancel(); }
  const text = new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks));
  return json ? text : text
    .replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,"");
}

function notice(url:string,date:string,start:string,cancelled:boolean) {
  const day = nevadaMeetingDate(date), time = clock(start);
  if (!day || !time) return;
  const m:WatchMeeting = {id:noticeId(day,time),body,day,time,url,status:cancelled?"cancelled":"listed",items:[]};
  if (validWashoe(m)) return m;
}

// Exact official sentences only. Publication timestamps and ordinance reading
// dates never establish a meeting. Even an attached staff report is no agenda.
export function countyNotices(url:string,html:string) {
  const rows:WatchMeeting[] = [];
  if (url===cdbg) {
    for (const [,text] of html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
      const sentence = clean(text);
      const m = /^NOTICE IS HEREBY GIVEN that the Washoe County Board of County Commissioners will conduct a regularly scheduled public meeting on ([a-z]+ \d\d?, 20\d\d), at (\d\d?:\d\d\s*[ap]\.?m\.?) in the Washoe County Commission Chambers\b/i.exec(sentence);
      if (!m || /\b(?:cancell?ed|postponed|rescheduled)\b/i.test(sentence)) continue;
      const row=notice(cdbg,m[1],m[2],false);
      if (row) rows.push(row);
    }
    if (!rows.length) throw Error("No dated public hearing notice");
    return rows;
  }
  if (!html.includes("<title>Commission Agenda | Washoe Life</title>") ||
      url===rss&&!html.includes('<atom:link href="'+rss+'" rel="self"')) throw Error("Unrecognized county notice feed");
  const articles = url===rss ? html.matchAll(/<item>([\s\S]*?)<\/item>/gi) : html.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi);
  for (const [,block] of articles) {
    if (url===rss&&!block.includes("<category><![CDATA[Commission Agenda]]></category>")) continue;
    const link = url===rss ? block.match(/<link>([^<]+)<\/link>/i)?.[1] :
      block.match(/<h2 class="entry-title">\s*<a href="([^"]+)"/i)?.[1];
    const description = url===rss ? block.match(/<description>\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*<\/description>/i)?.[1] :
      block.match(/<div class="post-data">([\s\S]*?)<\/div>/i)?.[1];
    if (!link || !description) continue;
    const text=clean(description);
    const m = /\bWashoe County Board of (?:County )?Commissioners (?:(?:Special|Regular|Budget Workshop) )?(?:Meeting|Workshop) (will be|scheduled for) ([a-z]+ \d\d?, 20\d\d) at (\d\d?:\d\d\s*[ap]\.?m\.?)(?:\s|$)/i.exec(text);
    if (!m || /\bpostponed|rescheduled\b/i.test(text)) continue;
    const cancelled=/\bcancell?ed\b/i.test(text);
    if ((m[1].toLowerCase()==="scheduled for")!==cancelled || /\/cancell?ed-/.test(link)!==cancelled) continue;
    const row=notice(link,m[2],m[3],cancelled);
    if (row) rows.push(row);
  }
  if (!rows.length) throw Error("No recognized county notices");
  return rows;
}

export function calendarRows(html:string) {
  const rows:WatchMeeting[]=[];
  for (const [,row] of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells=[...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(c=>clean(c[1]));
    if (cells.length<5 || cells[0]!==body) continue;
    const day=nevadaMeetingDate(cells[1]),time=clock(cells[3]);
    const links=sourceLinks(row,calendar);
    const ids=new Set(links.map(l=>legistarId(l.href,["IC"])).filter(Boolean));
    const [id]=ids;
    if (!day || !time || ids.size!==1 || !id || links.some(l=> {
      const u=new URL(l.href);
      return u.pathname==="/MeetingDetail.aspx" && (u.origin!==new URL(calendar).origin || u.searchParams.get("ID")!==id);
    })) continue;
    const status=/\bcancell?ed\b/i.test(clean(row))?"cancelled":/\brescheduled\b/i.test(clean(row))?"rescheduled":"listed";
    if (/\bpostponed\b/i.test(clean(row))) continue;
    const m:WatchMeeting={id:prefix+"legistar-"+id,body,day,time,url:calendar,status,items:[]};
    const {agendaUrl}=legistarMeetingDocuments(links,calendar,id);
    if (status!=="cancelled" && agendaUrl && legistarId(agendaUrl,["A","AADA"])===id) m.agendaUrl=agendaUrl;
    if (validWashoe(m)) rows.push(m);
  }
  if (!rows.length) throw Error("No verified BCC calendar rows");
  return rows;
}

export async function collectWashoe(now:number=Date.now(),read:(url:string)=>Promise<string>=get):Promise<Observation> {
  const today=civicEventDay(new Date(now))!;
  const shift=(n:number)=>new Date(Date.parse(today)+n*86_400_000).toISOString().slice(0,10);
  const start=shift(-7),end=shift(60);
  const inWindow=(m:WatchMeeting)=>m.day>=start && m.day<=end;
  let partial=false;
  const sources:string[]=[], rows:WatchMeeting[]=[];
  const listings=[speak,past,rss,cdbg,calendar];
  const results=await Promise.allSettled(listings.map(url=>read(url)));
  for (const [i,url] of listings.entries()) {
    const result=results[i];
    try {
      if (result.status==="rejected") throw Error("Unavailable");
      if (url===speak || url===past) {
        const listing=speakListings(result.value,start,end);
        partial ||= listing.partial;
        const records=listing.meetings.filter(m=>inWindow(m.row));
        if (records.length>8) partial=true;
        for (const record of records.slice(0,8)) {
          if (record.row.status!=="cancelled") {
            try {
              const agenda=await postedAgenda(record,read);
              partial ||= agenda.partial;
              rows.push(agenda.meeting);
              continue;
            } catch { partial=true; }
          }
          const {commentClose: _unused, ...bare} = record.row;
          rows.push(bare);
        }
      } else if (url===calendar) {
        const records=calendarRows(result.value);
        if (!records.some(m=>m.day>=start)) throw Error("Old calendar view");
        rows.push(...records.filter(inWindow));
      } else rows.push(...countyNotices(url,result.value).filter(inWindow));
      sources.push(url);
    } catch {
      if (url===rss) {
        try {
          rows.push(...countyNotices(county,await read(county)).filter(inWindow));
          sources.push(county);
          continue;
        } catch { /* Both county listings were unavailable. */ }
      }
      partial=true;
    }
  }

  const extra=await extraLegistar(start,end,rows,read);
  partial ||= extra.partial;
  sources.push(...extra.sources);
  rows.push(...extra.meetings);

  // The county can hold two distinct meetings on a day. Deduplicate only
  // exact local starts. A cancellation wins over a stale agenda or notice.
  const byStart=new Map<string,WatchMeeting[]>();
  for (const row of rows) {
    const stamp=row.day+"T"+row.time;
    byStart.set(stamp,[...byStart.get(stamp)??[],row]);
  }
  const meetings:WatchMeeting[]=[];
  for (const same of byStart.values()) {
    const cancelled=same.find(m=>m.status==="cancelled");
    if (cancelled) { meetings.push(cancelled); continue; }
    if (same.some(m=>rows.some(other=>m.id===other.id && (m.day!==other.day || m.time!==other.time))) ||
        new Set(same.filter(m=>m.agendaUrl&&m.items.length).map(m=>m.id)).size>1) { partial=true; continue; }
    const best=same.find(m=>m.items.length) ?? same.find(m=>m.agendaUrl) ?? same.find(m=>m.url.startsWith(detailBase+"?")) ?? same.find(m=>m.id.startsWith(prefix+"legistar-")) ?? same[0];
    meetings.push(best);
  }
  return {meetings,sources,partial};
}
