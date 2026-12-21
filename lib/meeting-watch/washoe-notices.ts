import {civicEventDay} from "../events/lifecycle";
import {nevadaMeetingDate} from "../public-meetings/nevada-agency-sources";
import {combineSources} from "./combine";
import {body,calendar,cdbg,clock,validWashoe,washoeGrantFeed,washoeNoticeFeed} from "./washoe-policy";
import type {Observation,WatchMeeting} from "./types";

// Reviewed via notice.nv.gov SelectEntities(3) and SelectBodies(228).
// The state calendar supplies a dated listing, never agenda text, a comment
// deadline or a URL for a subsequent network request.
const feeds=[washoeNoticeFeed,washoeGrantFeed];
async function readSource(url:string) {
  if (!feeds.includes(url)) throw Error("Unregistered Washoe notice source");
  const response=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(12_000),headers:{accept:"application/json"}});
  if (!response.body || response.status!==200 || !/^application\/json(?:;|$)/i.test(response.headers.get("content-type")??"")) {
    await response.body?.cancel();
    console.warn("Washoe state notices",url===washoeNoticeFeed?"commission":"grants",response.status);
    throw Error("Washoe notice response unavailable");
  }
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];
  let size=0;
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if (done) break;
      if ((size+=value.length)>1_000_000) throw Error("Oversized Washoe notice response");
      chunks.push(value);
    }
  } finally {await reader.cancel();}
  return new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks));
}

function notices(url:string,raw:string,start:string,end:string):Observation {
  const data:unknown=JSON.parse(raw);
  if (!Array.isArray(data) || data.length>500) throw Error("Unexpected Washoe notice format");
  const meetings:WatchMeeting[]=[];
  let partial=false;
  for (const row of data) {
    if (typeof row?.NoticeTitle!=="string" || typeof row.NoticeType!=="string") {partial=true;continue;}
    const title=row.NoticeTitle.trim().replace(/\s+/g," ");
    // The Commission's own notices can say only "Meeting Agenda".
    // A grant committee hearing is not a Commission meeting unless the
    // title names it and links to the reviewed Commission or grant page.
    const named=/\bWashoe County (?:Board of (?:County )?Commissioners|Commission)(?=$|\s*[,:–—-]|\s+(?:(?:public|regular|special) )?(?:meeting|hearing|agenda|workshop)\b)/i.test(title);
    if (row.NoticeType!=="Meeting" && !(row.NoticeType==="Hearing" && named && /\bmeeting\b/i.test(title))) continue;
    if (url===washoeGrantFeed && !named) continue;
    const generic=/^(?:(?:cancelled|canceled|rescheduled)[: -]+)?(?:(?:regular|special) )?meeting(?: agenda)?$/i.test(title);
    if ((!named && !generic) || (row.URL!==calendar && !(named && row.URL===cdbg)) ||
        !Number.isSafeInteger(row.ID) || row.ID<1 || row.ID>999_999_999_999 ||
        typeof row.StartDate!=="string" || !/^\d{1,2}\/\d{1,2}\/20\d\d$/.test(row.StartDate.trim()) ||
        typeof row.StartTime!=="string" || typeof row.Status!=="string" ||
        !/^(scheduled|rescheduled|cancell?ed|postponed)$/i.test(row.Status.trim())) {
      partial=true;continue;
    }
    const day=nevadaMeetingDate(row.StartDate);
    const time=clock(row.StartTime.trim().replace(/^0([1-9]):/,"$1:"));
    if (!day || !time) {partial=true;continue;}
    const signal=row.Status+" "+title;
    const status=/\b(?:cancell?ed|postponed)\b/i.test(signal)?"cancelled":/\brescheduled\b/i.test(signal)?"rescheduled":"listed";
    const meeting:WatchMeeting={id:"washoe-nevada-"+(url===washoeNoticeFeed?"1471":"4080")+"-"+row.ID,
      body,day,time,url,status,items:[]};
    if (!validWashoe(meeting)) {partial=true;continue;}
    meetings.push(meeting);
  }
  // Reject disputed event keys before date filtering. A move outside the
  // window cannot leave a conflicting earlier slot actionable.
  const single=combineSources([{meetings,partial,sources:partial&&!meetings.length?[]:[url]}]);
  single.meetings=single.meetings.filter(m=>m.day>=start && m.day<=end);
  return single;
}

export async function collectWashoeNotices(now:number=Date.now(),read=readSource):Promise<Observation> {
  const today=civicEventDay(new Date(now))!;
  const shift=(days:number)=>new Date(Date.parse(today)+days*86_400_000).toISOString().slice(0,10);
  const start=shift(-7),end=shift(60);
  const results=await Promise.all(feeds.map(async url=>{
    try {return notices(url,await read(url),start,end);}
    catch {return {partial:true,meetings:[],sources:[]};}
  }));
  return combineSources(results);
}
