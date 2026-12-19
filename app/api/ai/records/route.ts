import { filters, searchRoute } from "@/lib/ai/http";
import { searchRecords } from "@/lib/ai/service";

export const GET = searchRoute(filters, searchRecords);
