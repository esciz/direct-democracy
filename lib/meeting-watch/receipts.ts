import {get,put,BlobNotFoundError} from "@vercel/blob";
import {privateBlobForUpdate} from "../private-blob";
import {appendRun,historySchema,type Run} from "./reliability";

const path="meeting-watch/operations/receipts-v1.json";
const max=2_000_000;
const options=()=>({access:"private",useCache:false,abortSignal:AbortSignal.timeout(5000)} as const);
async function download(){
  try{
    const item=await get(path,options());
    if(!item)return null;
    if(item.statusCode!==200||item.blob.size>max||!item.stream)throw Error("calendar_receipt_read");
    return await new Response(item.stream).text();
  }catch(e){if(e instanceof BlobNotFoundError)return null;throw e;}
}
export async function readHistory(){
  const raw=await download();
  return raw===null?[]:historySchema.parse(JSON.parse(raw));
}

export async function record(entry:Run){
  // A GitHub and Vercel job may finish together. Refresh the ETag and
  // re-merge on a race, preserving both runners' observations.
  for(let i=0;i<3;i++){
    if(i)await new Promise(r=>setTimeout(r,1200*i));
    try{
      const prior=await privateBlobForUpdate(path);
      if(prior&&prior.size>max)throw Error("large_history");
      const history=prior?historySchema.parse(await new Response(prior.stream).json()):[];
      const rows=appendRun(history,entry,Date.now());
      while(Buffer.byteLength(JSON.stringify(rows))>max&&rows.length>4)rows.pop();
      const body=JSON.stringify(rows);
      if(Buffer.byteLength(body)>max)throw Error("receipt_size");
      await put(path,body,{access:"private",addRandomSuffix:false,contentType:"application/json",
        abortSignal:AbortSignal.timeout(8000),...(prior?{allowOverwrite:true,ifMatch:prior.etag}:{allowOverwrite:false})});
      if(await download()===body)return;
    }catch{ /* No blind overwrites, even on retry. */ }
  }
  throw Error("calendar_receipt_verification");
}
