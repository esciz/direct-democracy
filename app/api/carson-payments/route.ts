import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { readPublicHealth } from "@/lib/dataops/public-health";
import { laterVendorEvidence } from "@/lib/financials/carson-vendors";
import { reconcileCity } from "@/lib/financials/carson-reconciliation";
import { readRuntime, checkbooks } from "@/lib/financials/nevada-records";

export const dynamic = "force-dynamic";
export async function GET() {
  const headers = { "Cache-Control":"no-store" };
  const unavailable = () => Response.json({ error:"city_invoice_comparison_unavailable" },{status:503,headers});
  try {
    const release = await readPublicHealth();
    const expected = release?.health.ledgers.find(l=>l.area==="carson")?.invoices;
    if (!expected || !release) return unavailable();
    const path = join(process.cwd(),"data/generated/nevada-financial-records-runtime.json");
    const bytes = await readFile(path);
    if (createHash("sha256").update(bytes).digest("hex")!==release.health.evidence["nevada-financial-records-runtime"]) return unavailable();
    const city = readRuntime(path)?.carson;
    const evidence = reconcileCity(city?.reconciliation,city?.data);
    if (!evidence || evidence.summary.digest!==expected.digest) return unavailable();
    const laterVendors = laterVendorEvidence(city);
    const expectedLater = release.health.ledgers.find(l=>l.area==="carson")?.laterVendors;
    if (laterVendors?.summary.digest!==expectedLater?.digest) return unavailable();
    return Response.json({release:release.id, ledger:checkbooks.carson, evidence, laterVendors},{headers});
  } catch { return unavailable(); }
}
