import snapshots from "@/data/seed/checkbook-spending.json";
import type { AnnualTotals, Runtime } from "./nevada-records";

type Area = keyof typeof snapshots;

function validReport(annual: AnnualTotals, area: Area, latest: string, maxRows: number) {
  const { groups, year, rows, cents, noClearance } = annual;
  const last = new Date(latest);
  return year === last.getUTCFullYear() - Number(last.getUTCMonth() < 6) &&
    Number.isSafeInteger(rows) && rows >= 12 && rows <= maxRows &&
    Number.isSafeInteger(cents) && cents > 0 &&
    (area === "carson" ? noClearance === null : Number.isSafeInteger(noClearance)) &&
    Array.isArray(groups) && groups.length >= 1 && groups.length <= 150 &&
    groups.every((g, i) => g && [g.name, g.item].every(s => typeof s === "string" && s.length > 0 && s.length <= 100) &&
      Number.isSafeInteger(g.cents) && Number.isSafeInteger(g.itemCents) &&
      (g.prior === null || Number.isSafeInteger(g.prior)) && (!i || groups[i - 1].cents >= g.cents)) &&
    new Set(groups.map(g => g.name)).size === groups.length &&
    groups.reduce((total, g) => total + g.cents, 0) === cents;
}

// Older releases and held sources can still serve a dated, reproducible snapshot.
export function annualSpending(area: Area, runtime: Runtime | null) {
  const saved = snapshots[area];
  const ledger = runtime?.[area];
  const data = ledger?.data;
  if (ledger?.status === "verified" && data?.annual && data.latest >= saved.latest &&
      validReport(data.annual, area, data.latest, data.rows)) {
    return { latest: data.latest, annual: data.annual };
  }
  return { latest: saved.latest, annual: saved.annual as AnnualTotals };
}
