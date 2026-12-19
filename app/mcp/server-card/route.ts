import { serverCard } from "@/lib/ai/discovery";
import { publicJson } from "@/lib/ai/http";

export const dynamic = "force-static";
export function GET() {
  return publicJson(serverCard, 200, "application/mcp-server-card+json");
}
