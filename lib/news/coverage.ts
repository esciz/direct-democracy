import { carsonCenter } from "./featured";
import { defaultRegion,requireRegion,sourceFor,type NewsRegion } from "./regions";

// The collector supplies headlines and links only. Additional publishers need
// a separate allowlist, geography and parser before their data can enter here.
export const feeds=defaultRegion.sources.map(s=>s.url);
export const categories = ["Labor","Development","Infrastructure","Government","Public health","Business"] as const;
export const editionFor=(id:string)=>"local-news/v1/"+requireRegion(id).communityId+".json";
export const editionPath=editionFor(defaultRegion.communityId);
export type Headline = {
  sourceUrl:string; publishedAt:string; title:string; category:typeof categories[number]; excerpt?:string;
};
export type Edition = {checkedAt:string; sources:string[]; stories:Headline[]};
const day = 86_400_000;
const stamp = (s:unknown):s is string => typeof s==="string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(s)
  && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().replace(".000Z","Z")===s;
const shape = (o:unknown,keys:string) => !!o && typeof o==="object" && !Array.isArray(o) && Object.keys(o).sort().join()===keys;

function validSource(item:Headline,region:NewsRegion) {
  const source=sourceFor(item,region);
  if (!source) return false;
  const [m,d,y]=new Date(item.publishedAt).toLocaleDateString("en-US",{timeZone:"America/Los_Angeles",month:"2-digit",day:"2-digit",year:"numeric"}).split("/");
  const part=source.datePath==="mdy"?[m,d,y]:source.datePath==="ymd"?[y,m,d]:source.datePath==="ym"?[y,m]:[];
  return !part.length || new URL(item.sourceUrl).pathname.startsWith("/"+part.join("/")+"/");
}

export function validatedEdition(value:unknown, now=Date.now(),region=defaultRegion):Edition {
  const row = value as Edition;
  if (!shape(row,"checkedAt,sources,stories") || !stamp(row.checkedAt) ||
      Date.parse(row.checkedAt)>now+120_000 || !Array.isArray(row.sources) || !row.sources.length ||
      new Set(row.sources).size!==row.sources.length || !row.sources.every(url=>region.sources.some(known=>url===known.url)) ||
      !Array.isArray(row.stories) || row.stories.length>80) throw Error("news_inventory");
  const seen = new Set<string>();
  for (const story of row.stories) {
    if (!shape(story,story?.excerpt===undefined?"category,publishedAt,sourceUrl,title":"category,excerpt,publishedAt,sourceUrl,title") ||
        typeof story.sourceUrl!=="string" ||
        story.sourceUrl.length>550 || (story.excerpt!==undefined &&
          (typeof story.excerpt!=="string" || !story.excerpt.trim() || story.excerpt.length>480 ||
          /[<>\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]|https?:|www\.|@/i.test(story.excerpt))) ||
        seen.has(story.sourceUrl) || !stamp(story.publishedAt) || story.publishedAt>row.checkedAt ||
        !validSource(story,region) ||
        Date.parse(row.checkedAt)-Date.parse(story.publishedAt)>30*day ||
        typeof story.title!=="string" || story.title.length>225 || story.title.trim().length<8 ||
        /[<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(story.title) ||
        !categories.includes(story.category)) throw Error("news_item");
    seen.add(story.sourceUrl);
  }
  return row;
}

export function mergeEdition(previous:Edition|null, incoming:unknown, now=Date.now(),region=defaultRegion):Edition {
  const next = validatedEdition(incoming,now,region);
  if (Math.abs(now-Date.parse(next.checkedAt))>30*60_000 ||
      (previous && previous.checkedAt>=next.checkedAt)) throw Error("stale_news_check");
  const items = new Map<string,Headline>();
  for (const item of [...(previous?.stories ?? []),...next.stories]) {
    if (Date.parse(next.checkedAt)-Date.parse(item.publishedAt)<=30*day) items.set(item.sourceUrl,item);
  }
  return validatedEdition({...next,stories:[...items.values()].sort(newest).slice(0,80)},now,region);
}
const newest=(a:Headline,b:Headline)=>b.publishedAt.localeCompare(a.publishedAt)||a.sourceUrl.localeCompare(b.sourceUrl);

export const reviewedStory:Headline = {
  title:carsonCenter.title, category:"Development", publishedAt:carsonCenter.publishedAt, sourceUrl:carsonCenter.sourceUrl,
};
export const isFeature = (row:Headline) => row.sourceUrl===carsonCenter.sourceUrl;
export const isCarson = (name?:string) =>
  /^(?:carson city(?: county|, nv|, nevada)?|carson-city(?:-county)?)$/i.test(name?.trim() ?? "");
export function editionItems(edition: Edition|null, now=Date.now(), region=defaultRegion) {
  const items = (edition?.stories??[]).filter(r=>!isFeature(r) && Date.parse(r.publishedAt)<=now &&
    Date.parse(r.publishedAt)>=now-30*day);
  // Keep the independently reviewed explainer accessible after RSS rolls off.
  if (region.communityId===carsonCenter.communityId && now>=Date.parse(reviewedStory.publishedAt)) items.push(reviewedStory);
  return items.sort(newest);
}

export function feedStories(items:Headline[], now=Date.now()) {
  const recent = items.filter(r=>Date.parse(r.publishedAt)<=now && Date.parse(r.publishedAt)>=now-7*day);
  const feature = recent.find(isFeature);
  return feature ? [feature,...recent.filter(r=>!isFeature(r)).slice(0,3)] : recent.slice(0,4);
}

export function newsDate(iso:string) {
  return new Date(iso).toLocaleString("en-US",{month:"short", day:"numeric",year:"numeric",
    hour:"numeric",minute:"2-digit",timeZone:"America/Los_Angeles",timeZoneName:"short"});
}
