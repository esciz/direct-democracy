import {validatedEdition,type Edition,type Headline} from "../news/coverage";
import {type NewsRegion} from "../news/regions";
import {topicsFor} from "./topics";

type LinkOnly=Omit<Headline,"excerpt">;
export type History={communityId:string;stories:LinkOnly[]};
export const historyPath=(region:NewsRegion)=>"local-news/issue-links/v1/"+region.communityId+".json";
const limit=300;

// Retain only citation metadata after the 30-day news edition rolls off.
// Interpretations and board links always come from current editorial decisions.
export function validHistory(raw:unknown,region:NewsRegion,now:number):History {
  const file=raw as History;
  if(!file || file.communityId!==region.communityId || !Array.isArray(file.stories) ||
    file.stories.length>limit || Object.keys(file).sort().join()!=="communityId,stories") throw Error("invalid_history");
  const seen=new Set<string>();
  for(const item of file.stories){
    if(!item || "excerpt" in item || seen.has(item.sourceUrl) || Date.parse(item.publishedAt)>now) throw Error("invalid_link");
    validatedEdition({sources:[region.sources[0].url],checkedAt:item.publishedAt,stories:[item]},now,region);
    seen.add(item.sourceUrl);
  }
  return file;
}
export function mergeHistory(previous:History|null,edition:Edition,region:NewsRegion,now:number):History {
  const rows=new Map((previous?validHistory(previous,region,now).stories:[]).map(row=>[row.sourceUrl,row]));
  for(const {sourceUrl,title,publishedAt,category} of validatedEdition(edition,now,region).stories){
    if(topicsFor(region.communityId,title).length) rows.set(sourceUrl,{sourceUrl,title,publishedAt,category});
    else rows.delete(sourceUrl); // A headline correction can remove a match.
  }
  const stories=[...rows.values()].sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt)||a.sourceUrl.localeCompare(b.sourceUrl)).slice(0,limit);
  return validHistory({communityId:region.communityId,stories},region,now);
}
