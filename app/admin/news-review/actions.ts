"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { newsReviewer } from "./access";
import { readEdition } from "@/lib/news/read-edition";
import { changeCollection } from "@/lib/participation/storage";
import { decide, emptyLedger, ledgerKey } from "@/lib/news/review";
import { researchNews } from "@/lib/news/research";
import { headlineId } from "@/lib/news/screen";

export async function reviewNews(form:FormData) {
  const reviewer=await newsReviewer(true);
  const path="/admin/news-review";
  const action=form.get("decision");
  try {
    await changeCollection(ledgerKey,emptyLedger,async ledger=>{
      const edition=await readEdition();
      const id=form.get("id");
      const item=action==="withdrawn" ? ledger.reviews.find(r=>headlineId(r.item)===id)?.item :
        edition?.stories.find(s=>headlineId(s)===id);
      if (!item) throw new Error("missing");
      const results=await researchNews([item]);
      decide(ledger,edition,results.get(item.sourceUrl)!,form,reviewer.id);
    });
  } catch {
    redirect(path+"?result=error");
  }
  for (const target of [path,"/","/feed","/news","/discussions","/debates","/voices","/statements"]) revalidatePath(target);
  revalidatePath("/news/[storyId]","page");
  revalidatePath("/citizens/[userId]","page");
  redirect(path+"?view="+action+"&result=saved");
}
