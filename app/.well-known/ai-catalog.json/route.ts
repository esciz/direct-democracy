import { catalog } from "@/lib/ai/discovery";
import { publicJson } from "@/lib/ai/http";

export const dynamic = "force-static";
export function GET() {
  return publicJson(catalog, 200, "application/ai-catalog+json");
}
