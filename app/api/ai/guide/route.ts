import { publicJson } from "@/lib/ai/http";
import { getSiteGuide } from "@/lib/ai/service";

export async function GET() {
  return publicJson(await getSiteGuide());
}
