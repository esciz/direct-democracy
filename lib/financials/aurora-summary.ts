import { createHash } from "node:crypto";
import original from "@/data/seed/nevada-sos-observations-2026.json";
import standalone from "@/data/seed/nevada-sos-standalone-2026.json";

export const auroraReview = { year: original.year, observedOn: original.observedOn, reports: [...original.reports, ...standalone.reports] };
export const auroraBytes = JSON.stringify(auroraReview);
const receipt = createHash("sha256").update(auroraBytes).digest("hex");
const statuses = ["balanced","different","unmatched","ambiguous"] as const;
type Result = typeof statuses[number];
export type AuroraCheck = { status: "not_configured" | "unavailable" } | {
  status: "checked"; archiveSha256: string; formsSha256: string; checked: number; format: "fixed" | "csv";
  balanced: number; different: number; ambiguous: number; unmatched: number;
};
export function bulkSummary(value: unknown): AuroraCheck {
  if (!value) return {status:"not_configured"};
  const c = value as AuroraCheck;
  if (c.status === "not_configured" || c.status === "unavailable") return {status:c.status};
  if (c.status !== "checked" || !/^[a-f0-9]{64}$/.test(c.archiveSha256) || c.formsSha256 !== receipt ||
      !["fixed","csv"].includes(c.format) || c.checked !== auroraReview.reports.length ||
      !statuses.every(k => Number.isSafeInteger(c[k]) && c[k]>=0) || statuses.reduce((sum,k)=>sum+c[k],0) !== c.checked)
    throw new Error("invalid_aurora_summary");
  const { status, archiveSha256, formsSha256, checked, format, balanced, different, unmatched, ambiguous } = c;
  return { status, archiveSha256, formsSha256, checked, format, balanced, different, unmatched, ambiguous };
}

// A bulk comparison cannot refresh a viewer timestamp or overwrite a form.
// Only counts and the two input fingerprints are eligible for release.
export function projectBulk(value: unknown, expected: string) {
  const c = value as { schema: number; year: number; status: string; results: Record<string,{status:Result}>;
    archiveSha256: string; formsSha256: string; format: string; summary: Record<Result | "checked", number> };
  if (c.schema !== 1 || c.status !== "checked" || c.year !== auroraReview.year || c.archiveSha256 !== expected ||
      Object.keys(c.results).length !== auroraReview.reports.length) throw new Error("unbound_aurora_comparison");
  const counts = { balanced:0, different:0, unmatched:0, ambiguous:0 };
  for (const form of auroraReview.reports) {
    const status = c.results[form.sourceUrl]?.status;
    if (!statuses.includes(status)) throw new Error("unknown_aurora_comparison");
    counts[status]++;
  }
  if (!statuses.every(k=>c.summary[k]===counts[k])) throw new Error("aurora_totals_changed");
  return bulkSummary({ ...counts, status: c.status, archiveSha256: c.archiveSha256, formsSha256:c.formsSha256,
    format:c.format, checked:c.summary.checked });
}
