import { publicJson } from "@/lib/ai/http";
import { skillIndex } from "@/lib/ai/plugin";

export const dynamic = "force-static";
export function GET() {
  return publicJson(skillIndex());
}
