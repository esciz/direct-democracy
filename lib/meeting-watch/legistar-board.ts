import {z} from "zod";
import {legistarFeeds,legistarFeedRows,legistarIcal,type LegistarListing} from "./legistar-calendar";
import {localDay} from "./clock";
import {shift} from "./edition";
import type {Observation,WatchMeeting} from "./types";

const name=z.string().trim().min(1).max(140).regex(/^[^<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+$/u);
export const boardSchema=z.strictObject({
  id:z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(60),state:z.string().regex(/^[A-Z]{2}$/),name,body:name,
  timeZone:z.string().regex(/^(?:America|Pacific)\/[A-Za-z_/]+$/).refine(zone=>{
    try{new Intl.DateTimeFormat("en-US",{timeZone:zone});return true;}catch{return false;}
  }),
  calendar:z.string().regex(/^https:\/\/[a-z0-9][a-z0-9-]{0,62}\.legistar\.com\/Calendar\.aspx$/),
  departmentId:z.string().regex(/^[1-9]\d{0,11}$/),departmentGuid:z.string().uuid(),
});
export type CalendarBoard=z.infer<typeof boardSchema>;

// The reader is private. Destinations come exclusively from the tenant and
// numeric ID/GUID validated by legistarFeedRows. Never follow a redirect.
async function read(url:string,signal?:AbortSignal){
  const response=await fetch(url,{redirect:"error",cache:"no-store",signal:signal?AbortSignal.any([signal,AbortSignal.timeout(14000)]):AbortSignal.timeout(14000)});
  if(response.status!==200||!response.body){
    await response.body?.cancel();
    throw Error("Unavailable calendar");
  }
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];
  let bytes=0;
  for(;;){
    const next=await reader.read();
    if(next.done)break;
    if((bytes+=next.value.length)>3_000_000){await reader.cancel();throw Error("Large calendar");}
    chunks.push(next.value);
  }
  return new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks));
}

const plain=(html:string)=>html.replace(/<[^>]*>/g,"").replace(/&amp;/g,"&").replace(/&nbsp;/g," ").replace(/\s+/g," ").trim();
export function boardMeeting(b:CalendarBoard,key:LegistarListing,html:string,ics:string):WatchMeeting{
  const cal=legistarIcal(ics,b.body);
  const keys=[...html.matchAll(/<link\b[^>]*\bhref="Feed\.ashx\?M=CalendarDetail&amp;ID=(\d+)&amp;GUID=([0-9a-f-]+)&amp;/gi)];
  const spans=(field:string)=>[...html.matchAll(new RegExp('<span id="ctl00_ContentPlaceHolder1_lbl'+field+'">([\\s\\S]*?)</span>',"gi"))].map(m=>plain(m[1]));
  const date=spans("Date"),time=spans("Time");
  const headings=[...html.matchAll(/<title>([\s\S]*?)<\/title>/gi)];
  const [y,mo,d]=key.day.split("-"),[h,min]=key.time.split(":");
  const localDate=Number(mo)+"/"+Number(d)+"/"+y;
  const localTime=(+h%12||12)+":"+min+(+h<12?" AM":" PM");
  const title=b.name+" - Meeting of "+b.body+" on "+localDate;
  if(keys.length!==1||keys[0][1]!==key.id||keys[0][2].toUpperCase()!==key.guid.toUpperCase()||
    headings.length!==1||![title,title+" at "+localTime].includes(plain(headings[0][1]))||
    date.length!==1||date[0]!==localDate||time.length!==1||(time[0]&&time[0]!==localTime)||
    cal.day!==key.day||cal.time!==key.time)throw Error("Disputed calendar listing");
  const note=[...spans("Location"),...spans("MeetingLocation"),...spans("Comments")].join(" ");
  if(/\bpostponed\b/i.test(note))throw Error("Start pending");
  const status=/\bcancell?ed\b/i.test(note)?"cancelled":cal.status;
  return {id:b.id+"-legistar-"+key.id,body:b.body,day:cal.day,time:cal.time,status,url:key.detail,items:[]};
}

// Onboard by configuration. The collector also works as an Observation
// source in a live plan after the jurisdiction and its URL policy are reviewed.
export async function collectBoard(value:CalendarBoard,now:number,reader=read){
  const budget=AbortSignal.timeout(120_000);
  const board=boardSchema.parse(value),today=localDay(now,board.timeZone);
  const start=shift(today,-7),end=shift(today,60);
  const observation:Observation={meetings:[],sources:[],partial:false};
  const rejected={feeds:0,conflicts:0,unverified:0,overLimit:0};
  const unique=new Map<string,LegistarListing>(),duplicates=new Set<string>();
  const annual=legistarFeeds(board,start,end);
  for(const url of annual){
    try{
      const feed=legistarFeedRows(board,url,await reader(url,budget),start);
      observation.sources.push(url);
      if(feed.partial)rejected.feeds++;
      for(const listing of feed.rows){
        if(listing.day<start||listing.day>end)continue;
        if(unique.has(listing.id))duplicates.add(listing.id);
        unique.set(listing.id,listing);
      }
    }catch{rejected.feeds++;}
  }
  for(const id of duplicates){unique.delete(id);rejected.conflicts++;}
  const candidates=[...unique.values()].sort((a,b)=>
    Number(a.day<today)-Number(b.day<today)||(a.day+a.time).localeCompare(b.day+b.time));
  const window=candidates.slice(0,24);
  rejected.overLimit=candidates.length-window.length;
  for(let i=0;i<window.length;i+=2){
    const result=await Promise.allSettled(window.slice(i,i+2).map(async item=>{
      const detail=await reader(item.detail,budget);
      return boardMeeting(board,item,detail,await reader(item.ical,budget));
    }));
    for(const r of result){
      if(r.status==="rejected"){rejected.unverified++;continue;}
      observation.meetings.push(r.value);
      observation.sources.push(r.value.url);
    }
  }
  observation.partial=Object.values(rejected).some(n=>n>0);
  return {board,observation,rejected,annual,discovered:candidates.length};
}
