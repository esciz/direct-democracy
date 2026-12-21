import {z} from "zod";
import {wallMinute,localDay} from "./clock";
import {civicEventDay,CIVIC_EVENT_TIME_ZONE} from "../events/lifecycle";
import type {WatchRegion} from "./registry";
import type {Observation, WatchMeeting} from "./types";

export const maxBytes=1_800_000;
export const staleAfter=6*3600_000;
const day=z.string().regex(/^\d{4}-\d\d-\d\d$/).refine(v=>civicEventDay(v)===v);
const clock=z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const iso=z.string().datetime().refine(s=>Number.isFinite(Date.parse(s)) && new Date(s).toISOString()===s);
const text=(limit:number)=>z.string().min(1).max(limit).refine(v=>v.trim()===v&&!/[<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(v));
const url=text(750).refine(v=>{
  if(!/^https:\/\/[a-z0-9.-]+\//.test(v)||/[\s\\@]|%(?:0[da]|25|2e|2f|3f|40|5c)|\/\.\.?\//i.test(v)||!URL.canParse(v))return false;
  const parsed=new URL(v);
  return !parsed.username&&!parsed.password&&!parsed.port&&!parsed.hash;
});
const meeting=z.strictObject({
  id:z.string().regex(/^[a-z0-9][a-z0-9-]{1,159}$/),body:text(140),day,time:clock.optional(),url,
  status:z.enum(["listed","rescheduled","cancelled"]),label:text(200).optional(),
  agendaUrl:url.optional(),commentClose:z.string().length(16).refine(s=>s[10]==="T"&&
    day.safeParse(s.slice(0,10)).success&&clock.safeParse(s.slice(11)).success).optional(),
  items:z.array(z.strictObject({title:text(3500),item:text(80).optional(),page:z.number().int().positive().max(10000).optional(),
    href:url.optional()})).max(160),
});
const sourceList=z.array(url).max(40);
const attempt=z.strictObject({region:text(80),checkedAt:iso,sources:sourceList,partial:z.boolean(),meetings:z.array(meeting).max(120)});
const change=z.enum(["new","posted","revised","moved","cancelled","restored"]);
const saved=meeting.extend({observedAt:iso,firstSeen:iso,changedAt:iso,change,previousDay:day.optional(),previousTime:clock.optional()});
const edition=attempt.extend({meetings:z.array(saved).max(240),lastSuccess:iso.optional()});
export type Edition=z.infer<typeof edition>;
export type Notice=z.infer<typeof saved>;
export type Attempt=z.infer<typeof attempt>;
const check=(value:unknown)=>{if(!value)throw Error("invalid_watch")};
export const shift=(date:string,days:number)=>new Date(Date.parse(date)+days*86400_000).toISOString().slice(0,10);
export const localMinute=(now:number,timeZone:string=CIVIC_EVENT_TIME_ZONE)=>wallMinute(now,timeZone);
export function beforeStart(row:WatchMeeting,now:number,timeZone:string=CIVIC_EVENT_TIME_ZONE){
  const local=localMinute(now,timeZone);
  return row.time?row.day+"T"+row.time>local:row.day>=local.slice(0,10);
}
function validate(data:Attempt,region:WatchRegion,now:number){
  check(data.region===region.id && Date.parse(data.checkedAt)<=now+60_000);
  check(new Set(data.sources).size===data.sources.length&&data.sources.every(s=>region.source(s)));
  check(data.partial || data.sources.length>0);
  check(new Set(data.meetings.map(m=>m.id)).size===data.meetings.length);
  for(const m of data.meetings){
    check(region.valid(m));
    check(!m.items.length||m.agendaUrl);
    check(!m.commentClose||(m.agendaUrl&&m.commentClose.slice(0,10)<=m.day));
    check(new Set(m.items.map(i=>JSON.stringify([i.item,i.title]))).size===m.items.length);
  }
}
export function prepare(region:WatchRegion,observation:Observation,now:number):Attempt{
  const today=localDay(now,region.timeZone);
  check(observation.meetings.every(m=>day.safeParse(m.day).success));
  const meetings=observation.meetings.filter(m=>m.day>=shift(today,-7)&&m.day<=shift(today,60));
  return readAttempt({...observation,region:region.id,checkedAt:new Date(now).toISOString(),meetings},region,now);
}
export function readAttempt(value:unknown,region:WatchRegion,now:number){
  const data=attempt.parse(value);
  validate(data,region,now);
  const today=localDay(data.checkedAt,region.timeZone);
  check(now-Date.parse(data.checkedAt)<30*60_000);
  check(data.sources.length>0||!data.meetings.length);
  for(const row of data.meetings){
    const state=row.id.match(/^(?:carson|washoe)-nevada-(\d+)-/);
    if(state)check(data.sources.includes("https://notice.nv.gov/API/SelectNotices?id="+state[1]));
    if(row.id.startsWith("carson-school-packet-"))check(data.sources.includes(row.url));
    if(row.id.startsWith("carson-tourism-"))check(data.sources.includes(row.url));
  }
  check(data.meetings.every(m=>m.day>=shift(today,-7)&&m.day<=shift(today,60)));
  return data;
}
export function readEdition(value:unknown,region:WatchRegion,now:number){
  const data=edition.parse(value);
  validate(data,region,now);
  check(!data.lastSuccess||data.lastSuccess<=data.checkedAt);
  check(data.sources.length===0 ? data.partial : data.lastSuccess===data.checkedAt);
  for(const m of data.meetings){
    check(data.lastSuccess&&m.firstSeen<=m.changedAt&&m.changedAt<=m.observedAt&&m.observedAt<=data.lastSuccess);
    const day=localDay(m.observedAt,region.timeZone);
    check(m.day>=shift(day,-7)&&m.day<=shift(day,60));
  }
  return data;
}
function content(m:WatchMeeting){
  return JSON.stringify([m.label,m.agendaUrl,m.commentClose,
    m.items.map(i=>JSON.stringify([i.item,i.title,i.page,i.href])).sort()]);
}
function difference(m:WatchMeeting,prior?:Notice):Notice["change"]|null{
  if(m.status==="cancelled")return prior?.status==="cancelled"?null:"cancelled";
  if(!prior)return m.status==="rescheduled"?"moved":m.agendaUrl?"posted":"new";
  if(prior.status==="cancelled")return "restored";
  if(m.day!==prior.day||m.time!==prior.time||m.status==="rescheduled"&&prior.status!=="rescheduled")return "moved";
  if(m.agendaUrl&&!prior.agendaUrl)return "posted";
  return content(m)!==content(prior)?"revised":null;
}
// A missing listing is never a cancellation. Keep older evidence visibly
// separate until it expires. Only explicit new observations can drive alerts.
export function mergeEdition(prior:Edition|null,input:Attempt,region:WatchRegion,now:number):Edition{
  const data=readAttempt(input,region,now);
  check(!prior||prior.region===region.id&&prior.checkedAt<data.checkedAt);
  const {checkedAt,sources}=data;
  let partial=data.partial;
  const today=localDay(checkedAt,region.timeZone);
  const rows=new Map(prior?.meetings.filter(m=>m.day>=shift(today,-7)&&
    (m.status==="cancelled"||Date.parse(m.observedAt)>=now-14*86400_000)).map(m=>[m.id,m]));
  // A static annual calendar can remain up after an event-specific
  // cancellation. A different provider reprinting the same slot during
  // an outage cannot establish that the cancellation was reversed.
  const cancelled=[...rows.values()].filter(m=>m.status==="cancelled"&&m.time);
  for(const row of data.meetings){
    if(row.status==="listed"&&cancelled.some(m=>m.id!==row.id&&m.body===row.body&&m.day===row.day&&m.time===row.time)){
      partial=true;
      continue;
    }
    // The public agenda portal can assign a new key after a calendar-only
    // notice. Carry forward discovery time only for an unambiguous slot,
    // never any previous content, status or vote association.
    const earlier=!rows.has(row.id)&&row.agendaUrl&&row.time?prior?.meetings.filter(m=>
      m.body===row.body&&m.day===row.day&&m.time===row.time&&!m.agendaUrl&&m.status==="listed"
      &&!data.meetings.some(other=>other.id===m.id)):[];
    const prev=rows.get(row.id)??(earlier?.length===1?earlier[0]:undefined);
    if(prev&&prev.id!==row.id)rows.delete(prev.id);
    check(!prev||prev.body===row.body);
    const reason=difference(row,prev);
    rows.set(row.id,{...row,observedAt:checkedAt,firstSeen:prev?.firstSeen??checkedAt,
      changedAt:reason?checkedAt:prev!.changedAt,change:reason??prev!.change,
      previousDay:reason==="moved"?prev?.day:prev?.previousDay,previousTime:reason==="moved"?prev?.time:prev?.previousTime});
  }
  const meetings=[...rows.values()].sort((a,b)=>a.day.localeCompare(b.day)||(a.time??"99").localeCompare(b.time??"99")||a.id.localeCompare(b.id));
  return readEdition({region:region.id,checkedAt,partial,sources,meetings,
    lastSuccess:sources.length?checkedAt:prior?.lastSuccess},region,now);
}
export function isCurrent(m:Notice,data:Edition,now:number){
  return m.observedAt===data.checkedAt&&now-Date.parse(m.observedAt)<staleAfter;
}
