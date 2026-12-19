import { handleMcp } from "@/lib/ai/mcp";
import { getRecord, getSiteGuide, searchRecords } from "@/lib/ai/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function handle(request: Request) {
  return handleMcp(request, { getSiteGuide, searchRecords, getRecord });
}

export { handle as POST, handle as GET, handle as HEAD, handle as DELETE, handle as OPTIONS, handle as PATCH, handle as PUT };
