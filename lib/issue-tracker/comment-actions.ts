"use server";

import {revalidatePath} from "next/cache";
import {topicById} from "./topics";
import {writeDraft,type DraftResult} from "./comment-draft";

export async function saveCommentDraft(id:string,version:string,intent:string,text:string,meeting:string):Promise<DraftResult>{
  if([id,version,intent,text,meeting].some(s=>typeof s!=="string"))return {status:"invalid"};
  const topic=topicById(id);
  if(!topic||topic.id!==id)return {status:"invalid"};
  const result=await writeDraft(topic,version,intent,text,meeting);
  if("version" in result)revalidatePath("/issues/tracker/"+topic.id+"/organize");
  return result;
}
