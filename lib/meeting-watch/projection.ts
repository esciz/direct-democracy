import {cache} from "react";
import {meetingIndex} from "../ai/meetings";
import {localDay} from "./clock";
import {cityBodies,granicusKey} from "./carson-policy";
import {beforeStart} from "./edition";
import {readWatch,type WatchView} from "./read";
import type {WatchMeeting} from "./types";
import {watchHref} from "./registry";

type Projection=Pick<ReturnType<typeof meetingIndex>,"calendar"|"votes"|"aliases">;
type Row=Projection["calendar"][number];
export type WatchExtras={watch?:{href:string;time?:string;commentClose?:string;started:boolean}};
export type ItemExtras={watchUrl?:string};
function publicId(m:WatchMeeting){
  if(m.id.startsWith("meeting-"))return m.id;
  if(m.id.startsWith("carson-calendar-"))return "meeting-carson-city-board-of-supervisors-city-calendar-"+m.id.slice("carson-calendar-".length);
  return "meeting-watch-"+m.id;
}

// A single approved Carson viewer identifies a unique public event even
// after the schedule has rolled off the watch. Keep links saved by a group
// before the daily import. Never merge shared documents or duplicate IDs.
function withViewerIds(index:Projection):Projection{
  const viewers=new Map<string,string[]>(),ids=new Map<string,number>();
  for(const row of index.calendar){
    ids.set(row.meetingId,(ids.get(row.meetingId)??0)+1);
    if(!row.agendaUrl)continue;
    const key=granicusKey(row.agendaUrl);
    if(!key)continue;
    const name="meeting-watch-"+key;
    const valid=cityBodies.includes(row.body)&&["Carson City","Carson City, NV","Carson City, Nevada"].includes(row.jurisdiction);
    viewers.set(name,[...viewers.get(name)??[],valid?row.meetingId:""]);
  }
  let aliases=index.aliases;
  for(const [key,rows] of viewers){
    if(rows.length!==1||!rows[0]||ids.has(key)||ids.get(rows[0])!==1||aliases.has(key)||aliases.has(rows[0]))continue;
    if(aliases===index.aliases)aliases=new Map(aliases);
    aliases.set(key,rows[0]);
  }
  return aliases===index.aliases?index:{...index,aliases};
}

// Do not alter the released index or bind an official's roll call by topic,
// date, title or body alone. Only a unique ID or exact agenda establishes
// identity. Never infer a cancellation from an inaccessible meeting.
export function overlay(index:Projection,view:WatchView|null,now:number):Projection{
  if(view?.region.id==="carson-city")index=withViewerIds(index);
  if(!view||(!view.current.length&&!view.retained?.length))return index;
  const region=view.region;
  const today=localDay(now,region.timeZone);
  const add:(Row&WatchExtras)[]=[];
  const replace=new Set<Row>();
  const known=new Set(index.calendar.map(m=>m.meetingId));
  let aliases=index.aliases;
  // A failed poll cannot undo a cancellation or a date change. An earlier
  // observation can suppress an obsolete release but never create a listing.
  for(const m of view.retained??[]){
    const id=publicId(m);
    const key=index.aliases.get(id)??id;
    if(view.current.some(fresh=>publicId(fresh)===key||publicId(fresh)===id))continue;
    for(const old of index.calendar){
      if(old.meetingId!==key||old.body!==m.body||old.date<today||
         ![region.name,region.name+", "+region.state,region.name+", "+region.stateName].includes(old.jurisdiction))continue;
      if(m.status==="cancelled"||old.date!==m.day)replace.add(old);
      else if(m.time&&!beforeStart(m,now,region.timeZone)){
        replace.add(old);
        add.push({...old,watch:{href:"/events/"+old.meetingId+"?communityId="+region.id,time:m.time,started:true}});
      }
    }
  }
  for(const m of view.current){
    const id=publicId(m);
    const key=index.aliases.get(id)??id;
    const matches=index.calendar.filter(row=>row.meetingId===key || Boolean(m.agendaUrl&&m.agendaUrl===row.agendaUrl&&
      row.date===m.day&&row.body===m.body));
    if(matches.length>1 || !matches.length&&index.aliases.has(id))continue;
    const old=matches[0];
    const started=!beforeStart(m,now,region.timeZone);
    if(old){
      if(replace.has(old)||old.body!==m.body || ![region.name,region.name+", "+region.state,region.name+", "+region.stateName].includes(old.jurisdiction))continue;
      if(m.status==="cancelled"){
        if(old.date>=today)replace.add(old);
        continue;
      }
      if(!["listed","rescheduled"].includes(old.status)||old.date<today&&old.date!==m.day)continue;
      // A group may already have chosen this record before the full daily
      // release supplied a permanent ID. Preserve that exact selection.
      if(id!==old.meetingId&&!known.has(id)&&!aliases.has(id)&&!aliases.has(old.meetingId)&&
         m.agendaUrl===old.agendaUrl&&m.day===old.date&&!!m.agendaUrl){
        if(aliases===index.aliases)aliases=new Map(aliases);
        aliases.set(id,old.meetingId);
      }
      // Never replace a release agenda with a bare calendar notice. Never
      // assume that an item absent from incomplete excerpts was withdrawn.
      if(old.date===m.day&&old.agendaUrl&&(!m.agendaUrl||(!m.items.length&&old.items.length))){
        if(m.time){
          replace.add(old);
          add.push({...old,watch:{href:"/events/"+old.meetingId+"?communityId="+region.id,time:m.time,started}});
        }
        continue;
      }
      replace.add(old);
    }else if(known.has(id)||m.status==="cancelled")continue;
    const items=(m.items.map(i=>({title:i.title,item:i.item??null,page:i.page??null,watchUrl:i.href})));
    const row:Row&WatchExtras={
      meetingId:old?.meetingId??id,body:m.body,date:m.day,jurisdiction:old?.jurisdiction??region.name+", "+region.state,
      title:[m.body,m.label].filter(Boolean).join(" · "),status:m.status,url:m.url,agendaUrl:m.agendaUrl??null,items,
      watch:{href:watchHref(region.id,m.id),time:m.time,commentClose:m.commentClose,started},
    };
    add.push(row);
  }
  return {...index,aliases,calendar:[...index.calendar.filter(row=>!replace.has(row)),...add]};
}
const release=cache(meetingIndex);
export async function watchedIndex(communityId:string,now=Date.now()):Promise<Projection>{
  const view=await readWatch(communityId,now).catch(()=>null);
  return overlay(release(),view,now);
}
