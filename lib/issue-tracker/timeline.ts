import "server-only";
import {createHash} from "node:crypto";
import {cache} from "react";
import {get} from "@vercel/blob";
import {readLocalNews} from "../news/read-edition";
import {requireRegion,regionQuery,sourceFor} from "../news/regions";
import {headlineId} from "../news/screen";
import {isFeature} from "../news/coverage";
import {timelineAreas,timelineUrl} from "../financials/timelines";
import type {TimelineEvent,TimelineSource} from "../financials/timeline-types";
import {historyPath,validHistory,type History} from "./history";
import {type Topic,matchesTopic} from "./topics";
import {agendaToken} from "./agenda-token";
import {milestones} from "./milestones";
import {financialRecords,type FinancialRecords} from "./finance";
import {meetingRecords} from "./meetings";

export type Entry={
  day:string|null; kind:TimelineEvent["kind"]|"agenda"|"upcoming"|"decision"|"news"|"proposal"|"debate";
  title:string; detail:string; schedule?:string; sources:TimelineSource[]; reference?:string; status?:TimelineEvent["status"];
  cents?:number; recipient?:string; href?:string; action?:string; video?:string;
};
export type Event=Entry & {token:string};
type Edition=Awaited<ReturnType<typeof readLocalNews>>;
type Meetings=Awaited<ReturnType<typeof meetingRecords>>;
const digest=(o:unknown)=>createHash("sha256").update(JSON.stringify(o)).digest("hex");
const localDay=(iso:string)=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Los_Angeles"}).format(new Date(iso));
const history=cache(async(id:string)=>{
  try {
    const region=requireRegion(id);
    if(process.env.VERCEL_ENV!=="production"&&!process.env.BLOB_READ_WRITE_TOKEN)return null;
    const response=await get(historyPath(region),{access:"private",useCache:false,abortSignal:AbortSignal.timeout(3000)});
    if(response?.statusCode!==200 || !response.stream || response.blob.size>500000)return null;
    return validHistory(await new Response(response.stream).json(),region,Date.now());
  } catch { return null; }
});

// Never archive interpretations or prompts. Withdrawal must take effect even
// when the original citation remains in the historical index.
function reporting(topic:Topic,local:Edition|null,archive:History|null) {
  const region=requireRegion(topic.communityId);
  const edition=local?.region.communityId===region.communityId ? local : null;
  const stories=new Map((archive?.communityId===region.communityId?archive.stories:[]).map(item=>[item.sourceUrl,item]));
  const current=new Set<string>();
  for(const story of edition?.items??[]){
    const archived=stories.get(story.sourceUrl);
    if(archived && !edition?.liveUrls?.has(story.sourceUrl) && !isFeature(story) &&
        (story.publishedAt!==archived.publishedAt || story.title!==archived.title || story.category!==archived.category))continue;
    current.add(story.sourceUrl);
    stories.set(story.sourceUrl,story);
  }
  const rows:Entry[]=[];
  for(const item of stories.values()){
    const publisher=sourceFor(item,region);
    if(!publisher || !matchesTopic(topic,item.title))continue;
    const copy=current.has(item.sourceUrl)?edition?.interpretations.get(item.sourceUrl):undefined;
    const prompt=current.has(item.sourceUrl)?edition?.questions.get(item.sourceUrl):undefined;
    const link=current.has(item.sourceUrl)?{href:isFeature(item)?"/news/ebay-carson-city-data-center":"/news/"+headlineId(item)+regionQuery(region),action:"Read coverage"}:{};
    rows.push({kind:"news",day:localDay(item.publishedAt),title:item.title,
      detail:copy?copy.summary+" "+copy.impact:"",
      reference:[publisher.type==="official"?"Official release":"Local reporting",copy?(copy.assisted?"AI-assisted · Editor reviewed":"Editor reviewed"):""].filter(Boolean).join(" · "),
      sources:[{label:publisher.publisher,url:item.sourceUrl}],...link});
    if(prompt?.communityId===topic.communityId && prompt.sourceUrl===item.sourceUrl){
      rows.push({kind:"debate",day:localDay(prompt.approvedAt),title:prompt.question,detail:prompt.context,
        href:prompt.discussionHref,action:"Join the discussion",video:prompt.debateHref,sources:[]});
    }
  }
  return rows;
}

export function assembleTimeline(topic:Topic,local:Edition|null,archive:History|null,finance:FinancialRecords,meetings:Meetings|null,now:number) {
  const highlights=milestones[topic.id];
  const entries:Entry[]=[...reporting(topic,local,archive),...(highlights?.entries??[])];
  const area=timelineAreas.find(r=>r.communityId===topic.communityId);
  if(area)for(const c of finance.cases){
    if(!topic.caseIds.includes(c.id))continue;
    for(const e of c.events){
      entries.push({day:e.day,kind:e.kind,title:e.label,detail:e.description,status:e.status,
        reference:[c.company,e.reference].filter(Boolean).join(" · "),recipient:e.recipient,cents:e.cents,
        href:timelineUrl(area,c.id,undefined,e.kind),action:"Financial record",sources:e.sources});
    }
  }
  for(const item of meetings?.items??[]){
    entries.push({kind:item.kind,day:item.day,title:item.title,detail:item.detail,reference:item.reference,schedule:item.schedule,
      href:item.href,action:item.kind==="vote"?"Vote record":"Meeting record",
      sources:[{label:item.kind==="vote"?"Official record":"Agenda source",url:item.sourceUrl}]});
  }
  const unique=new Map<string,Event>();
  for(const entry of entries){
    // A corrected amount, changed qualification or revised motion is a new
    // update. Refresh times and changing internal navigation are not.
    const listing=entry.kind==="agenda" || entry.kind==="upcoming";
    const token=listing && entry.day && entry.sources[0] ? agendaToken(topic.id,{
      day:entry.day,title:entry.title,reference:entry.reference,sourceUrl:entry.sources[0].url,schedule:entry.schedule,
    }):digest([topic.id,entry.kind,entry.day,entry.title,entry.detail,entry.cents,
      entry.status,entry.reference,entry.recipient,entry.sources,entry.kind==="debate"?entry.href:null]);
    unique.set(token,{...entry,token});
  }
  const ordered=[...unique.values()].sort((a,b)=>{
    if(a.kind==="upcoming" && b.kind==="upcoming")return (a.day??"").localeCompare(b.day??"");
    if(a.kind==="upcoming" || b.kind==="upcoming")return a.kind==="upcoming"?-1:1;
    return (b.day??"").localeCompare(a.day??"");
  });
  const events=ordered.slice(0,250);
  const warnings:string[]=[];
  if(!local?.edition)warnings.push("Current headlines are unavailable.");
  else {
    if(now-Date.parse(local.edition.checkedAt)>4*3600_000)warnings.push("The news refresh is overdue.");
    if(local.edition.sources.length<local.region.sources.length)warnings.push("Some news feeds did not respond.");
  }
  if(!archive)warnings.push("Older news links are unavailable.");

  if(meetings?.watchPartial)warnings.push("Some meeting calendars could not be rechecked.");
  if(!meetings?.votesAvailable)warnings.push("The local roll call index is unavailable.");
  if(!finance.available)warnings.push("Some financial records are unavailable.");
  if(ordered.length>events.length)warnings.push("Showing the latest 250 entries.");
  return {topic,events,version:digest(events.map(event=>event.token)),warnings,agendasAvailable:!!meetings?.agendasAvailable,watchPartial:!!meetings?.watchPartial,
    context:highlights?.context, cases:finance.cases,
    gaps:[...(highlights?.open??[]),...finance.cases.flatMap(c=>c.gaps)],
    checkedAt:local?.edition?.checkedAt};
}
export const getTimeline=cache(async(topic:Topic)=>{
  const now=Date.now();
  const [news,archive,meetings]=await Promise.all([
    readLocalNews(topic.communityId).catch(()=>null),
    history(topic.communityId),meetingRecords(topic,now).catch(()=>null),
  ]);
  return assembleTimeline(topic,news,archive,financialRecords(topic),meetings,now);
});
export type Timeline=Awaited<ReturnType<typeof getTimeline>>;
export const unreadEvents=(timeline:Timeline,seen?:string[])=>seen===undefined?[]:timeline.events.filter(e=>!seen.includes(e.token));
