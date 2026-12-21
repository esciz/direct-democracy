import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {watches} from "../../lib/meeting-watch/registry";
import {maxBytes} from "../../lib/meeting-watch/edition";
import {publish} from "../../lib/meeting-watch/store";
import {record} from "../../lib/meeting-watch/receipts";
import {samples,unattended,type Run} from "../../lib/meeting-watch/reliability";

const directory=process.argv[2];
const verifyOnly=process.argv[3]==="--check";
async function load(id:string){
  const bytes=await readFile(join(directory,id+".json"));
  if(bytes.length>maxBytes)throw Error("size");
  return JSON.parse(bytes.toString("utf8"));
}
async function main(){
  const event=process.env.GITHUB_EVENT_NAME;
  if(!directory||!verifyOnly&&(process.argv[3]!=="--store"||process.env.GITHUB_REPOSITORY!=="esciz/direct-democracy"||
      process.env.GITHUB_REF!=="refs/heads/main"||!process.env.BLOB_READ_WRITE_TOKEN||
      !["schedule","push","workflow_dispatch","workflow_run"].includes(event??"")))throw Error("environment");
  const run:Run={at:verifyOnly?new Date().toISOString():await load("started"),verified:[],trials:[],
    trigger:event==="schedule"?"github-schedule":event==="workflow_run"?"github-catchup":event==="push"?"push":"manual"};
  for(const region of watches){
    try{
      const input=await load(region.id);
      run.verified.push(await publish(region,input,verifyOnly));
    }catch(e){
      const reason=e instanceof Error&&["size","prior_size","readback_failed","sources_unavailable","output_size","invalid_watch"].includes(e.message)?e.message:"validation or storage";
      console.error("Meeting verification incomplete for",region.id,reason);
      process.exitCode=1;
    }
  }
  if(verifyOnly)return;
  if(unattended(run.trigger)){
    try{run.trials=samples.parse(await load("trials"));}
    catch{console.error("Missing trial results.");process.exitCode=1;}
  }
  await record(run);
  console.log("Verified calendar receipt",run.trigger,run.at,run.verified.length,"live readbacks",run.trials.length,"trial boards");
}
main().catch(()=>{console.error("Meeting watch requires a verified publishing context and readback.");process.exitCode=1;});
