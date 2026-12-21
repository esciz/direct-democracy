import { cache } from "react";
import { publishedNews } from "./public";
import { get } from "@vercel/blob";
import { editionFor, validatedEdition, editionItems, type Edition } from "./coverage";
import { defaultRegion,requireRegion } from "./regions";

// No requests to publisher sites, private draft reads or model runs on page views.
export const readEdition = cache(async (communityId:string=defaultRegion.communityId) => {
  const region=requireRegion(communityId);
  let edition:Edition|null = null;
  try {
    if (process.env.VERCEL_ENV==="production" || process.env.BLOB_READ_WRITE_TOKEN) {
      const result=await get(editionFor(communityId),{access:"private",useCache:false,abortSignal:AbortSignal.timeout(2200)});
      if (result?.statusCode===200 && result.stream && result.blob.size<=180000) {
        edition=validatedEdition(await new Response(result.stream).json(),Date.now(),region);
      }
    }
  } catch {
    edition=null;
  }
  return edition;
});

export const readLocalNews=cache(async(communityId:string=defaultRegion.communityId)=>{
  const region=requireRegion(communityId);
  const [edition,{questions:prompts,summaries}]=await Promise.all([readEdition(communityId),publishedNews(communityId)]);
  const items=editionItems(edition,Date.now(),region);
  const live=new Map(items.map(row=>[row.sourceUrl,row]));
  // A publisher can correct an article in place. Do not associate editorial
  // material from the earlier headline with a different story at the same URL.
  const matches=(row:typeof items[number])=>{
    const source=live.get(row.sourceUrl);
    return !source || (source.title===row.title && source.category===row.category && source.publishedAt===row.publishedAt);
  };
  const questions=new Map(prompts.filter(matches).map(q=>[q.sourceUrl,q]));
  const interpretations=new Map(summaries.filter(row=>matches(row.item)).map(row=>[row.item.sourceUrl,row.interpretation]));
  for (const {title,category,sourceUrl,publishedAt} of [...prompts,...summaries.map(s=>s.item)]) {
    if (!items.some(row=>row.sourceUrl===sourceUrl)) items.push({title,category,sourceUrl,publishedAt});
  }
  items.sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt));
  // The view needs refresh metadata, never a second copy of the raw edition.
  return {region,liveUrls:new Set(live.keys()),edition:edition?{checkedAt:edition.checkedAt,sources:edition.sources}:null,items,questions,interpretations};
});
