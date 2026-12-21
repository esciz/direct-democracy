import { join } from "node:path";
import { cache } from "react";
import { readRuntime } from "../financials/nevada-records";
import { reviewedCases, timelineAreas, type TimelineArea } from "../financials/timelines";
import type { TimelineCase } from "../financials/timeline-types";
import type { Topic } from "./topics";

export type FinancialRecords = { cases: TimelineCase[]; available: boolean };

// Reuse the release within one server render. The next request can pick up
// a new release. Mirror /accountability's reviewed fallback for older releases.
const runtimeForRequest = cache(() =>
  readRuntime() ?? readRuntime(join(process.cwd(), "data/seed/nevada-checkbook-review.json")));
const areaCases = cache((area: TimelineArea) => reviewedCases(area, runtimeForRequest()));

// Only a reviewed link from this topic to an exact local case can introduce
// money or a vote. A county fallback, name match or timing overlap cannot.
export function financialRecords(topic: Pick<Topic, "communityId" | "caseIds">): FinancialRecords {
  const areas = timelineAreas.filter(area => area.communityId === topic.communityId);
  if (areas.length !== 1) return { cases: [], available: false };
  const ids = new Set(topic.caseIds);
  if (!ids.size) return { cases: [], available: true };

  try {
    const reviewed = areaCases(areas[0]);
    const cases: TimelineCase[] = [];
    for (const id of ids) {
      const matches = reviewed.filter(item => item.id === id);
      if (matches.length === 1 && matches[0].events.length) cases.push(matches[0]);
    }
    // Keep valid cases intact, including undated gifts, offsets, citations,
    // uncertain matches and unresolved gaps. Never sum across event types.
    return { cases, available: cases.length === ids.size };
  } catch {
    return { cases: [], available: false };
  }
}
