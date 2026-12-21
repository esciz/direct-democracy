import type {Observation,WatchMeeting} from "./types";

type Collector=(now:number)=>Promise<Observation>;
export type CollectionPlan={name:string;collect:Collector}[];
export type CollectionReport={source:string;status:"partial"|"unavailable"|"read";links:number;listings:number};

// Reconcile independent listings without fabricating an ID or mixing
// documents. Only compare records for one authority at one local start.
// Multiple events published by one source at that start remain distinct.
export function combineSources(results:Observation[]):Observation{
  const sources=[...new Set(results.flatMap(r=>r.sources))];
  let partial=results.some(r=>r.partial||!r.sources.length);
  const rows=results.flatMap((r,source)=>r.sources.length?r.meetings.map(meeting=>({source,meeting})):[]);
  const live:typeof rows=[];
  for(const group of Map.groupBy(rows,r=>r.meeting.id).values()){
    const same=new Set(group.map(({meeting:m})=>JSON.stringify([m.body,m.day,m.time,m.status,m.agendaUrl,m.items])));
    const cancellation=group.find(r=>r.meeting.status==="cancelled");
    if(same.size>1){
      partial=true;
      if(cancellation)live.push(cancellation);
    }else live.push(group[0]);
  }
  const meetings:WatchMeeting[]=[];
  for(const list of Map.groupBy(live,r=>JSON.stringify([r.meeting.body,r.meeting.day])).values()){
    const providers=new Set(list.map(x=>x.source));
    // Two providers offering different starts for one meeting could be a
    // reschedule. Do not pass along competing actionable listings.
    if(providers.size>1 && providers.size===list.length && new Set(list.map(x=>x.meeting.time)).size>1){
      partial=true;
      meetings.push(...list.map(x=>x.meeting).filter(m=>m.status==="cancelled"));
      continue;
    }
    for(const slot of Map.groupBy(list,r=>r.meeting.time).values()){
      const items=slot.map(x=>x.meeting);
      if(slot.length===1 || new Set(slot.map(r=>r.source)).size===1){meetings.push(...items);continue;}
      const cancel=items.find(m=>m.status==="cancelled");
      if(cancel){
        if(items.some(m=>m.status!=="cancelled"))partial=true;
        meetings.push(cancel);
        continue;
      }
      if(!slot[0].meeting.time || new Set(slot.map(r=>r.source)).size!==slot.length ||
          new Set(items.filter(m=>m.agendaUrl).map(m=>m.agendaUrl)).size>1){
        partial=true;
        continue;
      }
      meetings.push(items.find(m=>m.items.length)??items.find(m=>m.agendaUrl)??items.find(m=>m.status==="rescheduled")??items[0]);
    }
  }
  return {meetings,sources,partial};
}

// Always try independent authorities. The primary can be HTTP 200 with
// an empty or incomplete month. Run a bounded batch per community.
export async function collectPlan(plan:CollectionPlan,now:number){
  const report:CollectionReport[]=[];
  const results=await Promise.all(plan.map(async ({collect})=>{
    try{return await collect(now);}
    catch{return {sources:[],partial:true,meetings:[]};}
  }));
  results.forEach((r,i)=>report.push({source:plan[i].name,status:!r.sources.length?"unavailable":r.partial?"partial":"read",
    links:r.sources.length,listings:r.meetings.length}));
  return {observation:combineSources(results),report};
}
