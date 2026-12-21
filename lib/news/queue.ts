import { carsonCenter } from "./featured";
import { editionItems, isFeature, type Edition } from "./coverage";
import { lastDecision, version, type Ledger } from "./review";
import { researchNews } from "./research";
import { headlineId, screen } from "./screen";
import { defaultRegion,sourceFor } from "./regions";
import { activeDraft, type DraftFile } from "./interpretation";

export async function newsQueue(edition:Edition|null,ledger:Ledger,now=Date.now(),region=defaultRegion,drafts?:DraftFile|null) {
  const items=new Map(editionItems(edition,now,region).map(item=>[item.sourceUrl,item]));
  const prior=new Map(ledger.reviews.map(review=>[review.item.sourceUrl,review]));
  for (const row of ledger.reviews) {
    if (lastDecision(row)?.status!=="skipped" && sourceFor(row.item,region)) items.set(row.item.sourceUrl,row.item);
  }
  const results=await researchNews([...items.values()],now,region.communityId);
  return [...items.values()].map(item=>{
    const review=prior.get(item.sourceUrl);
    const last=lastDecision(review);
    const research=results.get(item.sourceUrl)!;
    const lead=screen(item,research.links,region);
    const existing=isFeature(item);
    const clip=edition?.stories.find(x=>x.sourceUrl===item.sourceUrl);
    const ai=clip?activeDraft(drafts,clip,region):undefined;
    const suggested=ai?.choice==="debate";
    if (ai && !existing) {
      if (suggested) {
        lead.priority+=2;
        lead.reasons=lead.suggested?[...lead.reasons,"AI suggests a policy debate"]:["AI suggests a policy debate"];
        lead.suggested=true;
      }
      lead.draft={question:ai.question,sideA:ai.sideA,sideB:ai.sideB,context:ai.summary+" "+ai.impact};
    }
    const status=existing?"published":last?.status??(lead.suggested?"suggested":"other");
    const prompt=existing?carsonCenter:review?.prompt;
    const closing=status==="published"||status==="interpreted";
    const ready=!!clip && clip.title===item.title && clip.excerpt===item.excerpt;
    return {item,region,id:headlineId(item),research,lead,prompt,status,existing,at:last?.at,ai,ready,
      interpretation:review?.interpretation,excerpt:clip?.excerpt,
      version:version(item,research,review,closing?undefined:ai,region),
      promotionVersion:version(item,research,review,ai,region)};
  }).sort((a,b)=>b.lead.priority-a.lead.priority || b.item.publishedAt.localeCompare(a.item.publishedAt));
}
export type NewsEntry=Awaited<ReturnType<typeof newsQueue>>[number];
