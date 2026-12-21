import { cache } from "react";
import { carsonCenter } from "./featured";
import { publishedQuestions } from "./public";
import { get } from "@vercel/blob";
import { editionPath, validatedEdition, editionItems, type Edition } from "./coverage";

// No live publisher requests or writes on a page view. The feed can still show
// the reviewed story if the independent publisher refresh is unavailable.
export const readEdition = cache(async () => {
  let edition:Edition|null = null;
  try {
    if (process.env.VERCEL_ENV==="production" || process.env.BLOB_READ_WRITE_TOKEN) {
      const result=await get(editionPath,{access:"private",useCache:false,abortSignal:AbortSignal.timeout(1400)});
      if (result?.statusCode===200 && result.stream && result.blob.size<=180000) {
        edition=validatedEdition(await new Response(result.stream).json());
      }
    }
  } catch {
    edition=null;
  }
  return edition;
});

export const readLocalNews=cache(async()=>{
  const [edition,prompts]=await Promise.all([readEdition(),publishedQuestions(carsonCenter.communityId)]);
  const questions=new Map(prompts.map(q=>[q.sourceUrl,q]));
  const items=editionItems(edition);
  for (const {title,category,sourceUrl,publishedAt} of prompts) {
    if (!items.some(row=>row.sourceUrl===sourceUrl)) items.push({title,category,sourceUrl,publishedAt});
  }
  items.sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt));
  return {edition,items,questions};
});
