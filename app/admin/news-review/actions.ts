"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { newsReviewer } from "./access";
import { readEdition } from "@/lib/news/read-edition";
import { changeCollection } from "@/lib/participation/storage";
import { decide, emptyLedger, ledgerFor } from "@/lib/news/review";
import { researchNews } from "@/lib/news/research";
import { defaultRegion, regions } from "@/lib/news/regions";
import { activeDraft } from "@/lib/news/interpretation";
import { readDrafts } from "@/lib/news/read-drafts";
import { headlineId } from "@/lib/news/screen";

export async function reviewNews(form:FormData) {
  const reviewer=await newsReviewer(true);
  const path="/admin/news-review";
  const action=form.get("decision");
  const community=form.get("communityId")??defaultRegion.communityId;
  const region=regions.find(r=>r.communityId===community);
  if(!region) redirect(path+"?result=error");
  const destination=path+"?communityId="+region.communityId;
  try {
    await changeCollection(ledgerFor(region),emptyLedger,async ledger=>{
      const [edition,drafts]=await Promise.all([readEdition(region.communityId),action==="withdrawn"?null:readDrafts(region)]);
      const id=form.get("id");
      const item=action==="withdrawn" ? ledger.reviews.find(r=>headlineId(r.item)===id)?.item :
        edition?.stories.find(s=>headlineId(s)===id);
      if (!item) throw new Error("missing");
      const results=await researchNews([item],Date.now(),region.communityId);
      decide(ledger,edition,results.get(item.sourceUrl)!,form,reviewer.id,Date.now(),region,activeDraft(drafts,item,region));
    });
  } catch {
    redirect(destination+"&result=error");
  }
  for (const target of [path,"/","/feed","/news","/discussions","/debates","/voices","/statements"]) revalidatePath(target);
  revalidatePath("/news/[storyId]","page");
  revalidatePath("/citizens/[userId]","page");
  redirect(destination+"&view="+action+"&result=saved");
}
