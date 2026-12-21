import { carsonCenter } from "./featured";
import { editionItems, isFeature, type Edition } from "./coverage";
import { lastDecision, version, type Ledger } from "./review";
import { researchNews } from "./research";
import { headlineId, screen } from "./screen";

export async function newsQueue(edition:Edition|null,ledger:Ledger,now=Date.now()) {
  const items=new Map(editionItems(edition,now).map(item=>[item.sourceUrl,item]));
  const prior=new Map(ledger.reviews.map(review=>[review.item.sourceUrl,review]));
  for (const row of ledger.reviews) {
    if (lastDecision(row)?.status!=="skipped") items.set(row.item.sourceUrl,row.item);
  }
  const results=await researchNews([...items.values()],now);
  return [...items.values()].map(item=>{
    const review=prior.get(item.sourceUrl);
    const last=lastDecision(review);
    const research=results.get(item.sourceUrl)!;
    const lead=screen(item,research.links);
    const existing=isFeature(item);
    const status=existing?"published":last?.status??(lead.suggested?"suggested":"other");
    const prompt=existing?carsonCenter:review?.prompt;
    return {item,id:headlineId(item),research,lead,prompt,status,existing,at:last?.at,version:version(item,research,review)};
  }).sort((a,b)=>b.lead.priority-a.lead.priority || b.item.publishedAt.localeCompare(a.item.publishedAt));
}
export type NewsEntry=Awaited<ReturnType<typeof newsQueue>>[number];
