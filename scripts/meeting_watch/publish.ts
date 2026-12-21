import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {get,put} from "@vercel/blob";
import {privateBlobForUpdate} from "../../lib/private-blob";
import {watches,watchPath,type WatchRegion} from "../../lib/meeting-watch/registry";
import {readAttempt,mergeEdition,readEdition,maxBytes,beforeStart} from "../../lib/meeting-watch/edition";

const directory=process.argv[2];
const verifyOnly=process.argv[3]==="--check";
async function verify(path:string,body:string,region:WatchRegion){
  for(let attempt=0;attempt<4;attempt++){
    if(attempt)await new Promise(r=>setTimeout(r,attempt*1200));
    const result=await get(path,{access:"private",useCache:false,abortSignal:AbortSignal.timeout(15000)});
    if(result?.statusCode===200&&result.stream&&result.blob.size<=maxBytes){
      const bytes=await new Response(result.stream).text();
      if(bytes===body){
        readEdition(JSON.parse(bytes),region,Date.now());
        return;
      }
    }
  }
  throw Error("readback_failed");
}
async function publish(region:WatchRegion){
  const path=watchPath(region);
  const bytes=await readFile(join(directory,region.id+".json"));
  if(bytes.length>maxBytes)throw Error("size");
  const input=readAttempt(JSON.parse(bytes.toString("utf8")),region,Date.now());
  const prior=verifyOnly?null:await privateBlobForUpdate(path,15000);
  // On first publication only, retain valid history from v1. Its ETag
  // must never be used for the conditional creation of the new object.
  const history=prior??(verifyOnly?null:await privateBlobForUpdate(watchPath(region,"v1"),15000));
  if(history&&history.size>maxBytes)throw Error("prior_size");
  const baseline=history?readEdition(await new Response(history.stream).json(),region,Date.now()):null;
  const data=mergeEdition(baseline,input,region,Date.now());
  const body=JSON.stringify(data);
  if(Buffer.byteLength(body)>maxBytes)throw Error("output_size");
  if(!verifyOnly){
    await put(path,body,{access:"private",addRandomSuffix:false,contentType:"application/json",abortSignal:AbortSignal.timeout(15000),
      ...(prior?{allowOverwrite:true,ifMatch:prior.etag}:{allowOverwrite:false})});
    await verify(path,body,region);
  }
  const current=data.meetings.filter(m=>m.observedAt===data.checkedAt);
  console.log(verifyOnly?"Checked":"Verified readback",region.id,data.checkedAt,
    "sources",data.sources.length,"new or changed",data.meetings.filter(m=>m.changedAt===data.checkedAt).length,
    "observed",current.length,"upcoming",current.filter(m=>m.status!=="cancelled"&&beforeStart(m,Date.now(),region.timeZone)).length,
    "agendas",current.filter(m=>m.agendaUrl).length,"indexed items",current.reduce((n,m)=>n+m.items.length,0));
  if(data.partial)console.warn("::warning::Incomplete calendar coverage for "+region.id+". Older observations cannot trigger alerts.");
  if(!input.sources.length)throw Error("sources_unavailable");
}

async function main(){
  if(!directory||!verifyOnly&&(process.argv[3]!=="--store"||process.env.GITHUB_REPOSITORY!=="esciz/direct-democracy"||
      process.env.GITHUB_REF!=="refs/heads/main"||!process.env.BLOB_READ_WRITE_TOKEN))throw Error("environment");
  for(const region of watches){
    try{await publish(region);}
    catch(e){
      const reason=e instanceof Error&&["size","prior_size","readback_failed","sources_unavailable","output_size","invalid_watch"].includes(e.message)?e.message:"validation or storage";
      console.error("Meeting verification incomplete for",region.id,reason);
      process.exitCode=1;
    }
  }
}
main().catch(()=>{console.error("Meeting watch requires a verified publishing context.");process.exitCode=1;});
