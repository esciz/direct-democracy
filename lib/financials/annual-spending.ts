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
    return { latest: data.latest, annual: data.annual, snapshot: false };
  }
  return { latest: saved.latest, annual: saved.annual as AnnualTotals, snapshot: true };
}

// Check registers do not carry the invoice or accounting distributions in
// the CSV. Show a dated supplement separately, never as a ledger advancement.
export function paymentRegister(runtime: Runtime | null, latest: string) {
  const register = runtime?.carson.register;
  // An invalid or stale multi-period comparison must never silently become
  // a single-register claim using the unfiltered latest-period alias.
  if (register?.series !== undefined) return null;
  const r = register?.data;
  if (!r || !["verified", "held"].includes(register.status) ||
      typeof r.sourceUrl !== "string" || typeof r.checkedAt !== "string" ||
      !/^https:\/\/carsoncity\.granicus\.com\/services\/legistar\/download\/pdf\/\d+\/[\w.-]+\.pdf$/.test(r.sourceUrl) ||
      !/^[0-9a-f]{64}$/.test(r.sha256) || !Number.isFinite(Date.parse(r.checkedAt)) ||
      ![r.start, r.end, r.generated, r.meeting].every(d => /^\d{4}-\d\d-\d\d$/.test(d) &&
        Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d) ||
      r.start > r.end || r.end <= latest || r.end >= r.meeting || r.generated < r.start || r.generated > r.meeting ||
      r.meeting > r.checkedAt.slice(0, 10) ||
      ![r.page, r.count, r.voidCount, r.earlyClearCount, r.postdatedCount, r.clearedCents, r.outstandingCents,
        r.voidCents, r.statedCents].every(Number.isSafeInteger) ||
      r.clearedCents + r.outstandingCents + r.voidCents !== r.statedCents || r.page < 2 || r.page > 50 || r.count < 1 ||
      [r.voidCount, r.earlyClearCount, r.postdatedCount].some(n => n < 0 || n > r.count)) return null;
  return { ...r, held: register.status === "held" };
}
