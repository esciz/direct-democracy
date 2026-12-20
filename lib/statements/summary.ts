import "server-only";

import { readCollection } from "@/lib/participation/storage";
import { emptyRatings, ratingKey, ratingSummary, type RatingSummary } from "./ratings";

export type { RatingSummary };

// Keep snippets small. Missing data and a confirmed empty result are distinct.
export async function statementRatingSummaries(ids: readonly string[]): Promise<Map<string, RatingSummary>> {
  const summaries = new Map<string, RatingSummary>();
  const unique = [...new Set(ids)].filter(id => /^[0-9a-f]{64}$/.test(id)).slice(0, 5);
  await Promise.all(unique.map(async id => {
    const summary = await readCollection(ratingKey(id), emptyRatings).then(ratingSummary).catch(() => null);
    if (summary) summaries.set(id, summary);
  }));
  return summaries;
}
