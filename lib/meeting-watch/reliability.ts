import {createHash} from "node:crypto";
import {z} from "zod";
import manifest from "../../data/seed/meeting-watch-trials.json";
import {boardSchema,collectBoard,type CalendarBoard} from "./legistar-board";
import {wallMinute} from "./clock";

const fingerprint=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
export const boardKey=(b:CalendarBoard)=>fingerprint(["legistar-v1",boardSchema.parse(b)]);
export const boards=z.array(boardSchema).max(40).refine(rows=>new Set(rows.map(r=>r.id)).size===rows.length).parse(manifest);
const id=z.string().max(60).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const stamp=z.string().datetime().refine(s=>Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s);
const count=z.number().int().min(0).max(10000);
const trigger=z.enum(["vercel-cron","github-schedule","github-catchup","manual","push"]);
export type Trigger=z.infer<typeof trigger>;
export const unattended=(source:Trigger)=>source!=="manual"&&source!=="push";
const trial=z.strictObject({id,key:digest,checkedAt:stamp,complete:z.boolean(),
  future:z.array(z.strictObject({slot:digest,local:z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/)})).max(24)});
export const samples=z.array(trial).max(40);
export type Sample=z.infer<typeof trial>;
const readback=z.strictObject({id,checkedAt:stamp,sources:count,upcoming:count,partial:z.boolean()});
export type Readback=z.infer<typeof readback>;
const run=z.strictObject({at:stamp,trigger,verified:z.array(readback).max(100),trials:samples});
export type Run=z.infer<typeof run>;
export const historySchema=z.array(run).max(36);
export const minutes=60_000;
export const overdue=90*minutes;
export function appendRun(history:Run[],entry:Run,now:number){
  const row=run.parse(entry);
  const at=Date.parse(row.at);
  if(at>now+minutes||now-at>30*minutes)throw Error("invalid run time");
  for(const items of [row.trials,row.verified]){
    if(new Set(items.map(x=>x.id)).size!==items.length||
      items.some(x=>Date.parse(x.checkedAt)<at-minutes||Date.parse(x.checkedAt)>now+minutes))throw Error("invalid receipt");
  }
  for(const s of row.trials)if(!boards.some(b=>b.id===s.id&&boardKey(b)===s.key))throw Error("invalid board");
  if(row.trials.length&&!unattended(row.trigger))throw Error("unscheduled trial");
  return historySchema.parse([row,...history.filter(r=>r.at!==row.at||r.trigger!==row.trigger)]
    .sort((a,b)=>b.at.localeCompare(a.at)).slice(0,36));
}

export async function sampleBoard(board:CalendarBoard,now:number,read=collectBoard):Promise<Sample>{
  const base={id:board.id,key:boardKey(board),checkedAt:new Date(now).toISOString()};
  try{
    const {annual,observation:o,discovered,rejected}=await read(board,now);
    const local=wallMinute(now,board.timeZone);
    const complete=!o.partial&&Object.values(rejected).every(n=>n===0)&&discovered===o.meetings.length&&
      o.sources.length===annual.length+discovered&&annual.every(u=>o.sources.includes(u))&&o.meetings.every(m=>o.sources.includes(m.url));
    const future=o.meetings.filter(m=>m.status!=="cancelled"&&m.time&&m.day+"T"+m.time>local)
      .map(m=>({slot:fingerprint([m.id,m.url,m.day,m.time]),local:m.day+"T"+m.time}));
    return {...base,complete,future};
  }catch{return {...base,complete:false,future:[]};}
}

export function trialResult(b:CalendarBoard,history:Run[],now:number){
  const key=boardKey(b),times:string[]=[];
  let common:string[]|undefined;
  let reason="awaiting checks";
  const local=wallMinute(now,b.timeZone);
  for(const run of history){
    if(!unattended(run.trigger))continue;
    const s=run.trials.find(row=>row.id===b.id);
    if(!s||s.key!==key||!s.complete){reason="incomplete or changed source";break;}
    const gap=(times.length?Date.parse(times.at(-1)!):now)-Date.parse(s.checkedAt);
    if(gap<0||gap>=overdue){reason="missed check";break;}
    const slots=s.future.filter(row=>row.local>local).map(r=>r.slot);
    common=common===undefined?slots:common.filter(x=>slots.includes(x));
    if(!common.length){reason="no consistent upcoming meeting";break;}
    if(times.length&&gap<40*minutes)continue;
    times.push(s.checkedAt);
    if(times.length===3){reason="ready";break;}
  }
  return {id:b.id,key,times,reason,ready:times.length===3};
}

export function coverage(id:string,history:Run[],now:number){
  const automated=history.filter(r=>unattended(r.trigger));
  const successes=automated.flatMap(r=>r.verified.filter(v=>v.id===id&&v.sources>0).map(v=>({trigger:r.trigger,...v})));
  const last=successes[0];
  let consecutive=0,prev=now;
  for(const sample of successes){
    const interval=prev-Date.parse(sample.checkedAt);
    if(interval<0||interval>=overdue)break;
    if(consecutive&&interval<40*minutes)continue;
    consecutive++;prev=Date.parse(sample.checkedAt);
  }
  const latest=history.find(r=>r.verified.some(v=>v.id===id));
  const status=!last?"unverified":!consecutive?"overdue":!automated[0]?.verified.some(v=>v.id===id)?"failed":consecutive<3?"observing":"on time";
  return {id,status,consecutive,lastAutomatic:last??null,latest:latest?{trigger:latest.trigger,...latest.verified.find(v=>v.id===id)}:null};
}
