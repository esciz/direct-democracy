import {mkdir,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {watches} from "../../lib/meeting-watch/registry";
import {prepare,maxBytes} from "../../lib/meeting-watch/edition";
import {collectSchoolPackets} from "./carson-school-packets";
import {verifyLaunch} from "../../lib/meeting-watch/onboarding";
import {collectTrials} from "../../lib/meeting-watch/trial-run";
import {plans} from "../../lib/meeting-watch/plans";
import {collectPlan} from "../../lib/meeting-watch/combine";
async function main(){
  const root=process.argv[2];
  if(!root||process.env.BLOB_READ_WRITE_TOKEN)throw Error("collection_requires_isolation");
  await mkdir(root,{recursive:true,mode:0o700});
  await writeFile(join(root,"started.json"),JSON.stringify(new Date().toISOString()),{mode:0o600});
  const auto=["schedule","workflow_run"].includes(process.env.GITHUB_EVENT_NAME??"");
  const trials=auto?collectTrials():Promise.resolve([]);
  // Keep the number of active communities bounded as the registry grows.
  const queue=[...watches];
  async function worker(){
   for(let region=queue.shift();region;region=queue.shift()){
    try{await verifyLaunch([region.id],[region],plans,true);}
    catch{console.error("Live calendar pending launch verification",region.id);process.exitCode=1;continue;}
    const now=Date.now();
    const {observation:observed,report}=await collectPlan(region.id==="carson-city"?
      [...plans[region.id],{name:"School board packet archive",collect:collectSchoolPackets}]:plans[region.id],now);
    for(const result of report)console.log(region.id,result.source,result.status,result.links,"links",result.listings,"listings");
    for(const c of region.channels)if(!c.seen(observed.sources)){
      observed.partial=true;
      console.warn(region.id,c.name,"not confirmed");
    }
    try{
      const data=prepare(region,observed,now);
      const body=JSON.stringify(data);
      if(Buffer.byteLength(body)>maxBytes)throw Error("too_large");
      await writeFile(join(root,region.id+".json"),body,{mode:0o600});
      console.log(region.id,"sources",data.sources.length,"listings",data.meetings.length,"agendas",data.meetings.filter(m=>m.agendaUrl).length,
        "items",data.meetings.reduce((n,m)=>n+m.items.length,0),"partial",data.partial);
    }catch{
      console.error("Invalid observation for",region.id);
      process.exitCode=1;
    }
   }
  }
  await Promise.all(Array.from({length:Math.min(3,watches.length)},worker));
  if(auto)await writeFile(join(root,"trials.json"),JSON.stringify(await trials),{mode:0o600});
}
main().catch(()=>{console.error("Meeting collection failed.");process.exitCode=1;});
