import { readPublicHealth } from "@/lib/dataops/public-health";

export const dynamic = "force-dynamic";
export async function GET() {
  const report = await readPublicHealth();
  return Response.json(report ?? { status: "unverified", id: null, coverageComplete: false }, {
    status: report ? 200 : 503, headers: { "Cache-Control": "no-store" },
  });
}
