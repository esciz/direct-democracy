import { pluginZip } from "@/lib/ai/plugin";

export const dynamic = "force-static";
export function GET() {
  return new Response(new Uint8Array(pluginZip()), {
    headers: { "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="direct-democracy.zip"', "Access-Control-Allow-Origin": "*" },
  });
}
