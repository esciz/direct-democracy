import { voteFilters, searchRoute } from "@/lib/ai/http";
import { searchVotes } from "@/lib/ai/service";

export const GET = searchRoute(voteFilters, searchVotes);
