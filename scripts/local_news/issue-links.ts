import {get,put} from "@vercel/blob";
import {editionFor,validatedEdition} from "../../lib/news/coverage";
import {requireRegion} from "../../lib/news/regions";
import {privateBlobForUpdate} from "../../lib/private-blob";
import {historyPath,mergeHistory,validHistory} from "../../lib/issue-tracker/history";

async function read(path:string){
  const result=await get(path,{access:"private",useCache:false,abortSignal:AbortSignal.timeout(15000)});
  if(!result?.stream || result.statusCode!==200 || result.blob.size>500000) throw Error("read");
  return new Response(result.stream).json();
}
async function main(){
  if(process.env.GITHUB_REPOSITORY!=="esciz/direct-democracy" || process.env.GITHUB_REF!=="refs/heads/main" ||
    !process.env.BLOB_READ_WRITE_TOKEN) throw Error("environment");
  const region=requireRegion(process.argv[2]);
  const path=historyPath(region);
  const prior=await privateBlobForUpdate(path,15000);
  if(prior && prior.size>500000) throw Error("size");
  const now=Date.now();
  const previous=prior?validHistory(await new Response(prior.stream).json(),region,now):null;
  const edition=validatedEdition(await read(editionFor(region.communityId)),now,region);
  if(Math.abs(now-Date.parse(edition.checkedAt))>30*60_000) throw Error("stale");
  const next=mergeHistory(previous,edition,region,now);
  const body=JSON.stringify(next);
  if(Buffer.byteLength(body)>500000) throw Error("size");
  const changed=JSON.stringify(previous)!==body;
  if(changed) await put(path,body,{access:"private",contentType:"application/json",addRandomSuffix:false,
    ...(prior?{allowOverwrite:true,ifMatch:prior.etag}:{allowOverwrite:false}),abortSignal:AbortSignal.timeout(15000)});
  if(JSON.stringify(validHistory(await read(path),region,now))!==body) throw Error("readback");
  console.log("Verified issue links",region.communityId,next.stories.length,changed?"updated":"unchanged");
}
main().catch(()=>{console.error("Issue link history could not be verified. Current news is maintained separately.");process.exitCode=1;});
