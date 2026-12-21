import "server-only";
import { cache } from "react";
import { readCollection } from "../participation/storage";
import { carsonCenter } from "./featured";
import { regions } from "./regions";
import { emptyLedger, ledgerFor, publishedRows, reviewedSummaries, type PublishedQuestion } from "./review";

export const publishedNews=cache(async(communityId:string)=>{
  const region=regions.find(r=>r.communityId===communityId);
  const questions:PublishedQuestion[]=communityId===carsonCenter.communityId
    ? [{...carsonCenter,category:"Development",approvedAt:carsonCenter.publishedAt}] : [];
  if (region) try {
    const ledger=await readCollection(ledgerFor(region),emptyLedger);
    return {questions:[...publishedRows(ledger,region),...questions],summaries:reviewedSummaries(ledger,region)};
  } catch {
    // Withhold all dynamic questions if the current publication state is unknown.
  }
  return {questions,summaries:[]};
});
export async function publishedQuestions(communityId:string) {
  return (await publishedNews(communityId)).questions;
}
