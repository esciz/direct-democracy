import { comparisonFilters, searchRoute } from "@/lib/ai/http";
import { compareCandidates } from "@/lib/ai/service";

export const GET = searchRoute(comparisonFilters, compareCandidates);
