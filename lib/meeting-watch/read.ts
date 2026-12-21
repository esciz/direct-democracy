import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {get,BlobNotFoundError} from "@vercel/blob";
import {cache} from "react";
import {localDay} from "./clock";
import {watchRegion,watchPath,type WatchRegion} from "./registry";
import {savedCarson,savedCityCalendar} from "./carson-saved";
import {savedWashoe} from "./washoe-saved";
import {isCurrent,maxBytes,mergeEdition,readAttempt,readEdition,shift,staleAfter,type Edition,type Notice} from "./edition";
import type {WatchMeeting} from "./types";

export type WatchView={
  region:WatchRegion;checkedAt?:string;lastSuccess?:string;partial:boolean;stale:boolean;overdue?:boolean;
  sources:string[];current:Notice[];retained?:Notice[];
  saved:{meeting:WatchMeeting;observedOn:string}[];
};
const fallback:Partial<Record<string,(typeof savedCarson)[]>>={"carson-city":[savedCityCalendar,savedCarson],"washoe-county":[savedWashoe]};
export function watchView(region:WatchRegion,data:Edition|null,now:number):WatchView{
  const today=localDay(now,region.timeZone);
  const earliest=shift(today,-7),latest=shift(today,60);
  const ok=data?.region===region.id?data:null;
  const all=ok?.meetings.filter(m=>m.day>=earliest&&m.day<=latest)??[];
  const current=ok?all.filter(m=>isCurrent(m,ok,now)):[];
  const retained=all.filter(m=>!current.includes(m));
  const saved=retained.filter(m=>m.day>=today)
    .map(meeting=>({meeting:meeting as WatchMeeting,observedOn:localDay(meeting.observedAt,region.timeZone)}));
  for(const source of fallback[region.id]??[]){
    const snapshot=source();
    if(snapshot.observedOn<=today)for(const m of snapshot.meetings){
      if(region.valid(m)&&m.day>=today&&m.day<=latest)saved.push({meeting:m,observedOn:snapshot.observedOn});
    }
  }
  // A less recent date is for reference only. Never attach items or revive
  // a cancelled meeting by matching on a similar title or calendar day.
  const listed:WatchMeeting[]=[...current];
  const older=saved.sort((a,b)=>b.observedOn.localeCompare(a.observedOn)).filter(({meeting:m,observedOn})=>{
    if(observedOn<shift(today,-45)||listed.some(r=>r.id===m.id||
        (r.body===m.body&&r.day===m.day&&r.time===m.time)))return false;
    listed.push(m);
    return true;
  }).sort((a,b)=>a.meeting.day.localeCompare(b.meeting.day));
  return {region,checkedAt:ok?.checkedAt,lastSuccess:ok?.lastSuccess,partial:ok?.partial??true,
    overdue:!ok||now-Date.parse(ok.checkedAt)>=90*60_000,
    stale:!ok||now-Date.parse(ok.checkedAt)>=staleAfter,sources:ok?.sources??[],current,retained,saved:older};
}

// Requests never fetch a jurisdiction website. The small validated snapshot
// is shared by all topics and campaign records in the request.
const snapshot=cache(async(region:WatchRegion)=>{
  if(!process.env.VERCEL&&!process.env.VERCEL_ENV&&process.env.MEETING_WATCH_LOCAL==="true"){
    try{
      const bytes=await readFile(join(process.cwd(),".local","meeting-watch",region.id+".json"));
      if(bytes.length>maxBytes)return null;
      const now=Date.now();
      return mergeEdition(null,readAttempt(JSON.parse(bytes.toString("utf8")),region,now),region,now);
    }catch{return null;}
  }
  if(process.env.VERCEL_ENV!=="production"&&!process.env.BLOB_READ_WRITE_TOKEN)return null;
  try{
    const options={access:"private",useCache:false,abortSignal:AbortSignal.timeout(2600)} as const;
    const current=await get(watchPath(region),options).catch((e:unknown)=>{
      if(e instanceof BlobNotFoundError)return null;
      throw e;
    });
    // Only a missing edition permits reading the previous version. A bad
    // current edition cannot silently roll back an official cancellation.
    const result=current??await get(watchPath(region,"v2"),options);
    if(result?.statusCode!==200||!result.stream||result.blob.size>maxBytes)return null;
    return readEdition(await new Response(result.stream).json(),region,Date.now());
  }catch{return null;}
});
export async function readWatch(id:string,now=Date.now()){
  const region=watchRegion(id);
  if(!region)return null;
  return watchView(region,await snapshot(region),now);
}
