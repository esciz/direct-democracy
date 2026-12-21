import config from "./jurisdictions.json";

export type NewsSource={
  url:string; publisher:string; type:"reporting"|"official"; origin:string; pathPattern:string; datePath?:"mdy"|"ymd"|"ym";
};
export type NewsRegion={communityId:string; name:string; aliases:string[]; sources:NewsSource[]};
export const regions=config as NewsRegion[];
export const defaultRegion=regions.find(r=>r.communityId==="carson-city")!;
export function regionFor(input?:string|null) {
  if (typeof input!=="string" || !input.trim()) return;
  return regions.find(r=>[r.communityId,r.name,...r.aliases].some(a=>a.toLowerCase()===input.trim().toLowerCase()));
}
export function requireRegion(id:string) {
  const region=regions.find(r=>r.communityId===id);
  if (!region) throw Error("unknown_news_region");
  return region;
}
export function sourceFor(item:{sourceUrl:string},region?:NewsRegion) {
  let url:URL;
  try { url=new URL(item.sourceUrl); } catch { return; }
  if (url.protocol!=="https:" || item.sourceUrl!==url.origin+url.pathname || /[\\%]/.test(url.pathname)) return;
  return (region?[region]:regions).flatMap(r=>r.sources).find(s=>
    s.origin===url.origin && new RegExp(s.pathPattern).test(url.pathname));
}
export const regionQuery=(region:NewsRegion)=>region.communityId===defaultRegion.communityId?"":"?communityId="+region.communityId;
