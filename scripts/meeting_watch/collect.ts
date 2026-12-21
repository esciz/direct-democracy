import {mkdir,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {watches} from "../../lib/meeting-watch/registry";
import {prepare,maxBytes} from "../../lib/meeting-watch/edition";
import {collectCarson} from "../../lib/meeting-watch/carson";
import {collectWashoe} from "../../lib/meeting-watch/washoe";
import type {Observation} from "../../lib/meeting-watch/types";

const collectors={"carson-city":collectCarson,"washoe-county":collectWashoe};
async function main(){
  const root=process.argv[2];
  if(!root||process.env.BLOB_READ_WRITE_TOKEN)throw Error("collection_requires_isolation");
  await mkdir(root,{recursive:true,mode:0o700});
  await Promise.all(watches.map(async region=>{
    const now=Date.now();
    const observed:Observation=await collectors[region.id](now).catch(()=>({meetings:[],partial:true,sources:[]}));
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
  }));
}
main().catch(()=>{console.error("Meeting collection failed.");process.exitCode=1;});
