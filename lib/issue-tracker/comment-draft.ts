import "server-only";
import {createHash,randomUUID} from "node:crypto";
import {participationMember} from "@/lib/participation/member";
import {readCollection,changeCollection} from "@/lib/participation/storage";
import {type Topic} from "./topics";
import {agendaToken} from "./agenda-token";
import {meetingRecords} from "./meetings";

type Draft={text:string;meeting:string;revision:string};
export type Worksheet={text:string;meeting:string;version:string};
export type DraftResult={status:"saved"|"deleted";version:string}|{status:"changed"|"agenda"|"invalid"|"unavailable"};
const blank=():Draft=>({text:"",meeting:"",revision:""});
const hash=(values:string[])=>createHash("sha256").update(JSON.stringify(values)).digest("hex");
const digest=/^[a-f0-9]{64}$/;
const safe=(s:string)=>typeof s==="string" && s.length<=4000 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(s);
function version(key:string,draft:Draft){
  if(!safe(draft.text)||typeof draft.meeting!=="string"||(draft.meeting&&!digest.test(draft.meeting))||
      typeof draft.revision!=="string"||(draft.revision&&!/^[a-f0-9-]{36}$/.test(draft.revision)))throw Error("invalid_draft");
  return hash([key,draft.revision]);
}

async function privateKey(topic:Topic){
  const viewer=await participationMember();
  return viewer?.accountId?"comment-draft-v1-"+hash([viewer.accountId,topic.id]):null;
}
export async function commentDraft(topic:Topic):Promise<Worksheet|"guest"|"unavailable">{
  try{
    const key=await privateKey(topic);
    if(!key)return "guest";
    const draft=await readCollection(key,blank);
    return {text:draft.text,meeting:draft.meeting,version:version(key,draft)};
  }catch{return "unavailable";}
}

class Changed extends Error {}
export async function writeDraft(topic:Topic,expected:string,intent:string,text:string,meeting:string):Promise<DraftResult>{
  if(!digest.test(expected)||(intent!=="save"&&intent!=="delete")||!safe(text)||
    (intent==="save"&&!text.trim())||(meeting&&!digest.test(meeting)))return {status:"invalid"};
  try{
    const key=await privateKey(topic);
    if(!key)return {status:"changed"};
    if(intent==="save"&&meeting){
      const records=await meetingRecords(topic);
      if(!records.agendasAvailable||!records.items.some(item=>item.kind==="upcoming"&&agendaToken(topic.id,item)===meeting))
        return {status:"agenda"};
    }
    return await changeCollection(key,blank,(draft):DraftResult=>{
      // Check the account and revision again under the storage write lock.
      if(version(key,draft)!==expected)throw new Changed();
      draft.text=intent==="save"?text:"";
      draft.meeting=intent==="save"?meeting:"";
      draft.revision=randomUUID();
      return {status:intent==="save"?"saved":"deleted",version:version(key,draft)};
    });
  }catch(error){return {status:error instanceof Changed?"changed":"unavailable"};}
}
