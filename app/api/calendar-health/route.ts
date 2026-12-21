import {watches} from "@/lib/meeting-watch/registry";
import {readHistory} from "@/lib/meeting-watch/receipts";
import {trialSummaries} from "@/lib/meeting-watch/onboarding";
import {coverage,unattended} from "@/lib/meeting-watch/reliability";

export const dynamic="force-dynamic";
export const runtime="nodejs";
const headers={"Cache-Control":"no-store"};
export async function GET(){
  try{
    const history=await readHistory(),now=Date.now();
    return Response.json({asOf:new Date(now).toISOString(),
      calendars:watches.map(w=>coverage(w.id,history,now)),
      checks:history.filter(r=>unattended(r.trigger)).slice(0,24).map(r=>({at:r.at,trigger:r.trigger,verified:r.verified.map(x=>x.id)})),
      trials:trialSummaries(watches,history,now)},{headers});
  }catch{return Response.json({error:"Calendar verification unavailable"},{status:503,headers});}
}
