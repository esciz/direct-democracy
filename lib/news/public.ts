import "server-only";
import { cache } from "react";
import { readCollection } from "../participation/storage";
import { carsonCenter } from "./featured";
import { emptyLedger, ledgerKey, publishedRows, type PublishedQuestion } from "./review";

export const publishedQuestions=cache(async (communityId:string):Promise<PublishedQuestion[]>=>{
  if (communityId!==carsonCenter.communityId) return [];
  const reviewed:PublishedQuestion={...carsonCenter,category:"Development",approvedAt:carsonCenter.publishedAt};
  try {
    const rows=publishedRows(await readCollection(ledgerKey,emptyLedger));
    return [...rows,reviewed];
  } catch {
    return [reviewed];
  }
});
