import {authorized,due} from "@/lib/meeting-watch/scheduler";
import {readHistory,record} from "@/lib/meeting-watch/receipts";
import {watches} from "@/lib/meeting-watch/registry";
import {plans} from "@/lib/meeting-watch/plans";
import {collectPlan} from "@/lib/meeting-watch/combine";
import {prepare} from "@/lib/meeting-watch/edition";
import {publish} from "@/lib/meeting-watch/store";
import {collectTrials} from "@/lib/meeting-watch/trial-run";
import type {Run} from "@/lib/meeting-watch/reliability";

export const dynamic="force-dynamic";
export const runtime="nodejs";
export const maxDuration=300;
const reply=(status:number,state:string)=>Response.json({state},{status,headers:{"Cache-Control":"no-store"}});
export async function GET(request:Request){
  if(!authorized(request.headers.get("authorization"),process.env.CRON_SECRET,process.env.VERCEL_ENV))return reply(401,"unauthorized");
  if(process.env.MEETING_WATCH_PAUSED==="true")return reply(200,"paused");
  try{
    const history=await readHistory();
    if(!due(history,watches.map(w=>w.id),Date.now()))return reply(200,"current");
    const run:Run={at:new Date().toISOString(),trigger:"vercel-cron",verified:[],trials:[]};
    const queue=[...watches];
    async function refresh(){
      for(let region=queue.shift();region;region=queue.shift()){
        try{
          const now=Date.now();
          const {observation}=await collectPlan(plans[region.id],now);
          if(region.channels.some(c=>!c.seen(observation.sources)))observation.partial=true;
          run.verified.push(await publish(region,prepare(region,observation,now)));
        }catch{console.error("Calendar readback failed",region.id);}
      }
    }
    // No public request parameters, PDF workers or account data participate.
    // Trials cannot delay the individual calendar writes.
    const trials=collectTrials();
    await Promise.all(Array.from({length:Math.min(3,watches.length)},refresh));
    run.trials=await trials;
    await record(run);
    return run.verified.length===watches.length?reply(200,"verified"):reply(503,"incomplete");
  }catch{return reply(503,"verification unavailable");}
}
