import { readStateEvidence } from "@/lib/financials/read-state-evidence";

export const dynamic = "force-dynamic";
export async function GET() {
  const result = await readStateEvidence();
  return Response.json(result ?? { error: "state_filing_evidence_unavailable" }, {
    status: result ? 200 : 503, headers: { "Cache-Control": "no-store" },
  });
}
