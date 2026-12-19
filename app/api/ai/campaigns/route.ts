import { campaignFilters, searchRoute } from "@/lib/ai/http";
import { searchCampaigns } from "@/lib/ai/service";

export const GET = searchRoute(campaignFilters, searchCampaigns);
