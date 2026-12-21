import { createHash, randomUUID } from "node:crypto";
import { isFeature, validatedEdition, type Edition, type Headline } from "./coverage";
import { defaultRegion, regionQuery, sourceFor, type NewsRegion } from "./regions";
import type { PrivateDraft } from "./interpretation";
import { carsonCenter, type NewsQuestion } from "./featured";
import { headlineId } from "./screen";
import type { NewsEvidence } from "./evidence";

export type Research = { links:NewsEvidence[]; agendasAvailable:boolean; accountabilityAvailable:boolean };
type Copy = Pick<NewsQuestion,"question"|"context"|"sideA"|"sideB">;
type Decision = { status:"skipped"|"published"|"interpreted"|"withdrawn"; reviewer:string; at:string; draftKey?:string };
export type PublicInterpretation={summary:string;impact:string;approvedAt:string;assisted:boolean};
export type Review = {
  item:Headline;
  history:Decision[];
  interpretation?:PublicInterpretation;
  prompt?:Copy & {topicId:string};
};
export type Ledger = { reviews:Review[] };
export const emptyLedger=():Ledger=>({reviews:[]});
export const ledgerFor=(region:NewsRegion)=>"news-review-"+region.communityId;
export const ledgerKey=ledgerFor(defaultRegion);
export const lastDecision=(row?:Review)=>row?.history.at(-1);
export const isFresh=(edition:Edition|null,now=Date.now())=>
  !!edition && now-Date.parse(edition.checkedAt)<4*3600_000 && Date.parse(edition.checkedAt)<=now+120000;

// A refreshed timestamp alone should not invalidate an open form. Match the
// source, the evidence actually shown, and the most recent editorial decision.
export function version(item:Headline,research:Research,row?:Review,draft?:PrivateDraft,region=defaultRegion) {
  return createHash("sha256").update(JSON.stringify([region.communityId,item,research,lastDecision(row),draft])).digest("hex");
}

function check(ok:unknown):asserts ok {
  if (!ok) throw new Error("invalid_review");
}
function clean(value:unknown,min:number,max:number) {
  check(typeof value==="string" && !/[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/.test(value));
  const text=value.trim().replace(/\s+/gu," ");
  check(text.length>=min && text.length<=max && !/(?:https?:|www\.)/i.test(text));
  return text;
}
function promptText(input:Record<keyof Copy,unknown>):Copy {
  const question=clean(input.question,8,140);
  const context=clean(input.context,20,700);
  const sideA=clean(input.sideA,2,48),sideB=clean(input.sideB,2,48);
  check(question.endsWith("?") && sideA.toLowerCase()!==sideB.toLowerCase());
  return {question,context,sideA,sideB};
}

export function decide(ledger:Ledger,edition:Edition|null,research:Research,form:FormData,reviewer:string,now=Date.now(),region=defaultRegion,draft?:PrivateDraft) {
  const key=form.get("id"), action=form.get("decision");
  check(reviewer && typeof key==="string" && /^civic-news-[0-9a-f]{24}$/.test(key));
  const prior=ledger.reviews.find(r=>headlineId(r.item)===key);
  const status=lastDecision(prior)?.status;
  // Withdrawal must remain possible after the RSS entry expires or during an outage.
  const item=action==="withdrawn" ? prior?.item : edition?.stories.find(r=>headlineId(r)===key);
  check(item && !isFeature(item) && sourceFor(item,region));
  const active=action==="withdrawn"?undefined:draft;
  check(form.get("version")===version(item,research,prior,active,region));
  const decision={reviewer,at:new Date(now).toISOString(),...(active?{draftKey:active.key}:{})};
  if (action==="withdrawn") {
    check(prior && (status==="published"||status==="interpreted") && form.get("confirm")==="yes");
    prior.history.push({...decision,status:"withdrawn"});
    return;
  }
  check(isFresh(edition,now) && (!prior || status==="skipped" || (status==="interpreted" && action==="published")));
  const row:Review={item,history:prior?.history.slice()??[]};
  if (action==="skipped") {
    check(!prior);
    row.history.push({...decision,status:"skipped"});
  } else {
    check((action==="published"||action==="interpreted") && form.get("confirm")==="yes");
    if (action==="interpreted" || form.get("includeSummary")==="yes") {
      row.interpretation={summary:clean(form.get("summary"),20,460),impact:clean(form.get("impact"),12,360),
        approvedAt:decision.at,assisted:!!active};
    } else if (prior?.interpretation) {
      check(prior.item.title===item.title && prior.item.excerpt===item.excerpt);
      row.interpretation=prior.interpretation;
    }
    if (action==="published") {
    const copy=promptText({question:form.get("question"),context:form.get("context"),sideA:form.get("sideA"),sideB:form.get("sideB")});
    check(![carsonCenter,...publishedRows(ledger,region)].some(q=>q.question.toLowerCase()===copy.question.toLowerCase()));
    row.prompt={...copy,topicId:randomUUID()};
    }
    row.history.push({...decision,status:action});
  }
  if (prior) ledger.reviews[ledger.reviews.indexOf(prior)]=row;
  else ledger.reviews.push(row);
}

export type PublishedQuestion=NewsQuestion & {category:Headline["category"]; approvedAt:string};

// Explicit projection only. Never send draft fields, history or reviewer ids to a client.
export function publishedRows(ledger:Ledger,region=defaultRegion):PublishedQuestion[] {
  return ledger.reviews.flatMap(row=>{
    const d=lastDecision(row);
    if (d?.status!=="published" || !row.prompt || isFeature(row.item)) return [];
    const {item,prompt}=row;
    if (!sourceFor(item,region)) return [];
    checkStored(item,region);
    check(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(prompt.topicId));
    const slug=headlineId(item);
    const {communityId,name:jurisdictionName}=region;
    return [{
      ...promptText(prompt),slug,topicId:prompt.topicId,communityId,jurisdictionName,
      title:item.title,sourceUrl:item.sourceUrl,publishedAt:item.publishedAt,category:item.category,approvedAt:d.at,
      storyHref:"/news/"+slug+regionQuery(region),discussionHref:"/discussions?communityId="+communityId+"&topic="+prompt.topicId,
      debateHref:"/debates?communityId="+communityId+"&from="+slug,
    }];
  }).sort((a,b)=>b.approvedAt.localeCompare(a.approvedAt));
}

function checkStored(item:Headline,region:NewsRegion) {
  validatedEdition({checkedAt:item.publishedAt,sources:[region.sources[0].url],stories:[item]},Date.now(),region);
}

export function reviewedSummaries(ledger:Ledger,region=defaultRegion) {
  return ledger.reviews.flatMap(row=>{
    const {item,interpretation:copy}=row;
    const status=lastDecision(row)?.status;
    if(!copy || (status!=="interpreted" && status!=="published") || !sourceFor(item,region) || isFeature(item)) return [];
    checkStored(item,region);
    const {title,sourceUrl,publishedAt,category}=item;
    const interpretation:PublicInterpretation={
      summary:clean(copy.summary,20,460),impact:clean(copy.impact,12,360),approvedAt:copy.approvedAt,assisted:copy.assisted===true,
    };
    return [{item:{title,sourceUrl,publishedAt,category},interpretation}];
  });
}
