import {z} from "zod";
import {boardKey,boards,minutes,overdue,trialResult,type Run} from "./reliability";
import {collectBoard} from "./legistar-board";
import type {CollectionPlan} from "./combine";

const existing=new Set(["carson-city","washoe-county"]);
type Scope={id:string;state:string;calendar:string;timeZone:string;channels:readonly unknown[]};
const approvedCollectors=new WeakMap<CollectionPlan[number]["collect"],string>();
// Use this factory for the primary source of a promoted trial so the live
// collector is bound to the exact board, tenant and department under test.
export function boardSource(id:string){
  const b=boards.find(board=>board.id===id);
  if(!b)throw Error("Unregistered board");
  const collect=async(now:number)=>(await collectBoard(b,now)).observation;
  approvedCollectors.set(collect,boardKey(b));
  return {name:b.body,collect};
}
export function launchCandidates(ids:string[],scopes:readonly Scope[],plans:Record<string,CollectionPlan>){
  if(new Set(scopes.map(w=>w.id)).size!==scopes.length)throw Error("Duplicate live calendar");
  return [...new Set([...ids,...scopes.map(w=>w.id)])].filter(id=>!existing.has(id)).map(id=>{
    const b=boards.find(b=>b.id===id),w=scopes.find(w=>w.id===id);
    if(!w||!b||!w.channels.length||b.state!==w.state||b.timeZone!==w.timeZone||b.calendar!==w.calendar||
        !plans[id]?.some(p=>approvedCollectors.get(p.collect)===boardKey(b)))throw Error("Missing matching live calendar and trial for "+id);
    return b;
  });
}
export function trialSummaries(active:readonly Scope[],history:Run[],now:number){
  return boards.map(b=>({...trialResult(b,history,now),active:active.some(w=>w.id===b.id&&w.calendar===b.calendar&&w.timeZone===b.timeZone&&w.state===b.state)}));
}
const proof=z.object({asOf:z.string().datetime(),trials:z.array(z.object({
  id:z.string(),key:z.string(),active:z.boolean(),ready:z.boolean(),times:z.array(z.string().datetime()).max(3)
})).max(40)});
export function requireProof(candidates:typeof boards,report:unknown,now:number,liveOnly=false){
  const {asOf,trials}=proof.parse(report);
  const age=now-Date.parse(asOf);
  if(age< -minutes||age>5*minutes)throw Error("Stale launch report");
  for(const board of candidates){
    const rows=trials.filter(t=>t.id===board.id&&t.key===boardKey(board));
    const row=rows[0];
    if(rows.length===1&&row.active)continue;
    if(liveOnly||rows.length!==1||!row.ready||row.times.length!==3||row.times.some((t,i)=>{
      const gap=(i?Date.parse(row.times[i-1]):now)-Date.parse(t);
      return !Number.isFinite(gap)||gap<(i?40*minutes:0)||gap>=overdue;
    }))throw Error("Calendar launch blocked for "+board.id);
  }
}
export async function verifyLaunch(ids:string[],scopes:readonly Scope[],plans:Record<string,CollectionPlan>,liveOnly=false){
  const candidates=launchCandidates(ids,scopes,plans);
  if(!candidates.length)return;
  const res=await fetch("https://www.directyourdemocracy.com/api/calendar-health",{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000)});
  if(!res.ok||!res.headers.get("content-type")?.includes("application/json"))throw Error("Unavailable calendar launch report");
  requireProof(candidates,await res.json(),Date.now(),liveOnly);
}
