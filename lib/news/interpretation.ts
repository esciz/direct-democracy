import { createHash } from "node:crypto";
import { type Headline } from "./coverage";
import { isRoutineUpdate } from "./screen";
import { type NewsRegion, sourceFor } from "./regions";

export const model="Qwen3-4B-Instruct-2507";
export const recipe="news-interpretation-v1";
export type Interpretation={
  summary:string; impact:string; check:string; choice:"debate"|"monitor";
  question:string; sideA:string; sideB:string;
};
export type PrivateDraft=Interpretation & {at:string; key:string};
type Memo={at:string; result:Interpretation|null};
export type DraftFile={communityId:string; recipe:string; rows:Record<string,Memo>};
export const draftPath=(region:NewsRegion)=>"local-news/editorial/v1/"+region.communityId+".json";
export const blankDrafts=(r:NewsRegion):DraftFile=>({communityId:r.communityId,recipe,rows:{}});

export function clipping(item:Headline,region:NewsRegion) {
  const publisher=sourceFor(item,region);
  if (!publisher) throw Error("unregistered_source");
  const source={community:region.name,publisher:publisher.publisher,sourceType:publisher.type,
    headline:item.title,excerpt:item.excerpt??""};
  const key=createHash("sha256").update(JSON.stringify([recipe,model,region.communityId,item.sourceUrl,
    item.publishedAt,item.category,source])).digest("hex");
  return {key,source};
}

// Never use the model for matching, status, source links, or as a publisher.
// Drop suspect or incomplete drafts as a unit. A reviewer must still check facts.
const unsafe=/[<>{}\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]|https?:|www\.|@|ignore (?:any |all |previous )*instructions|system prompt|as an ai|click here/i;
export function validInterpretation(raw:unknown,item:Headline):Interpretation|null {
  if (!raw || typeof raw!=="object" || Array.isArray(raw) ||
      Object.keys(raw).sort().join()!=="check,choice,impact,question,sideA,sideB,summary") return null;
  const row=raw as Interpretation;
  if (row.choice!=="debate" && row.choice!=="monitor") return null;
  const limits={summary:[20,280],impact:[15,220],check:[12,155],question:[8,140],sideA:[2,48],sideB:[2,48]};
  for (const k of Object.keys(limits) as Array<keyof typeof limits>) {
    const value=row[k], [min,max]=limits[k];
    if (typeof value!=="string" || value.trim().length<min || value.length>max || unsafe.test(value)) return null;
  }
  if (!row.question.endsWith("?") || !row.check.endsWith("?") ||
     row.sideA.toLowerCase().trim()===row.sideB.toLowerCase().trim()) return null;
  const source=item.title+" "+(item.excerpt??"");
  const all=Object.values(row).join(" ");
  const numbers=(text:string):string[]=>text.match(/\$?\d[\d,]*(?:\.\d+)?(?:%| (?:million|billion|thousand))?/gi)??[];
  if (numbers(all).some(n=>!numbers(source).includes(n))) return null;
  if (/\b(?:paid|spent|disbursed|payout|payment was made)\b/i.test(row.summary) && !/\b(?:paid|spent|disbursed|payout)\b/i.test(source)) return null;
  if (/\b(?:approved|adopted|passed|awarded|voted)\b/i.test(row.summary) && !/\b(?:approved|adopted|passed|awarded|voted)\b/i.test(source)) return null;
  if (/\b(?:approved|adopted|awarded)\b/i.test(source) && /\b(?:approve|reject|delay|postpone) (?:the|this|its) (?:contract|bonus|extension|agreement)/i.test(row.question)) return null;
  // Do not turn a scheduled change into a past one, a historical figure
  // into a current one, or a contract term into a recurring bonus schedule.
  if (/\b(?:to launch|will launch|to open|will open|proposal|proposed|plans? to)\b/i.test(source) &&
      /\b(?:launched|opened|began|started|completed|built)\b/i.test(row.summary)) return null;
  if (/\b(?:in|since) 20\d{2}\b/i.test(source) && /\b(?:approved|awarded|adopted)\b/i.test(row.summary)
      && !/\b20\d{2}\b/.test(row.summary)) return null;
  if (/\b(?:instead of|rather than|continue|currently|existing)\b/i.test(row.question) &&
      !/\b(?:instead of|rather than|continue|currently|existing)\b/i.test(source)) return null;
  if (/\b(?:will (?:receive|begin receiving)|to receive)\b/i.test(source) && /\b(?:received|sent|issued)\b/i.test(row.summary)) return null;
  const words=new Set(source.toLowerCase().match(/[a-z]{4,}/g));
  if (!(row.summary.toLowerCase().match(/[a-z]{4,}/g)??[]).some(w=>words.has(w))) return null;
  return row;
}

// Two independently generated positions can answer a different question.
// Bind binary answers to the full question. Only extract explicit alternatives
// verbatim. Leave other drafts available for explanation and manual review.
function positions(question:string) {
  if (!/^Should .+\?$/i.test(question) || /^Should (?:it|this|they|the project|the plan|the proposal)\b/i.test(question)) return;
  if (!/\bor\b/i.test(question)) return {sideA:"Yes",sideB:"No"};
  const pair=question.match(/\b(?:prioritize|choose|focus on) ([^,?]+) or ([^,?]+)\?$/i);
  if (!pair || /\bor\b/i.test(pair[1]+ " "+pair[2])) return;
  const [sideA,sideB]=pair.slice(1).map(text=>text.trim());
  if ([sideA,sideB].some(s=>s.length<2 || s.length>48) || sideA.toLowerCase()===sideB.toLowerCase()) return;
  return {sideA,sideB};
}

export function activeDraft(data:DraftFile|null|undefined,item:Headline,region:NewsRegion):PrivateDraft|undefined {
  if (data?.recipe!==recipe || data?.communityId!==region.communityId || !sourceFor(item,region)) return;
  const {key}=clipping(item,region);
  const row=data.rows?.[key];
  if (!row || typeof row.at!=="string" || !Number.isFinite(Date.parse(row.at))) return;
  const copy=validInterpretation(row.result,item);
  if (!copy) return;
  const sides=copy.choice==="debate" && !isRoutineUpdate(item) && positions(copy.question);
  if (sides) return {...copy,...sides,at:row.at,key};
  return {...copy,choice:"monitor",at:row.at,key};
}
