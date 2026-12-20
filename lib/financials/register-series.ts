import type { Ledger, Register } from "./nevada-records";

const totals = [
  "count", "clearedCount", "clearedCents", "outstandingCount", "outstandingCents",
  "voidCount", "voidCents", "earlyClearCount", "earlyClearCents", "postdatedCount", "ledgerOverlapCount",
] as const;

export type RegisterSubset = Record<typeof totals[number], number>;
export type RegisterPeriod = Register & { staffUrl: string; afterLedger: RegisterSubset };
export type RegisterSeries = {
  ledgerThrough: string; through: string; checkedAt: string;
  periods: RegisterPeriod[]; gaps: { start: string; end: string }[]; afterLedger: RegisterSubset;
};
export type PaymentSeries = RegisterSeries & { held: boolean };

const day = 86_400_000;
const nonnegative = (n: number) => Number.isSafeInteger(n) && n >= 0;
const validDate = (d: string) => typeof d === "string" && /^\d{4}-\d\d-\d\d$/.test(d) &&
  Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
const timestamp = (s: string) => typeof s === "string" &&
  /^\d{4}-\d\d-\d\dT[0-2]\d:\d\d:\d\d(?:\.\d+)?(?:Z|\+00:00)$/.test(s) &&
  validDate(s.slice(0, 10)) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 19) === s.slice(0, 19);

function validDocument(p: RegisterPeriod) {
  return [p.start, p.end, p.generated, p.meeting].every(validDate) && timestamp(p.checkedAt) &&
    p.start <= p.end && p.end < p.meeting && p.start <= p.generated && p.generated <= p.meeting &&
    p.meeting <= p.checkedAt.slice(0, 10) &&
    typeof p.sourceUrl === "string" &&
    /^https:\/\/carsoncity\.granicus\.com\/services\/legistar\/download\/pdf\/\d+\/[\w.-]+\.pdf$/.test(p.sourceUrl) &&
    /ratify/i.test(p.sourceUrl) &&
    typeof p.staffUrl === "string" && /^https:\/\/d2kbkoa27fdvtw\.cloudfront\.net\/carsoncity\/[a-f0-9]{25,48}\.html$/.test(p.staffUrl) &&
    typeof p.sha256 === "string" && /^[0-9a-f]{64}$/.test(p.sha256) &&
    [p.page, p.count, p.voidCount, p.earlyClearCount, p.postdatedCount, p.clearedCents,
      p.outstandingCents, p.voidCents, p.statedCents].every(nonnegative) &&
    p.page >= 2 && p.page <= 50 && p.count > 0 && p.earlyClearCount + p.voidCount <= p.count &&
    p.postdatedCount <= p.count && (!p.postdatedCount || p.generated < p.end) &&
    (p.voidCount > 0 || !p.voidCents) && p.clearedCents + p.outstandingCents + p.voidCents === p.statedCents;
}

function validSubset(p: RegisterPeriod, cutoff: string) {
  const a = p.afterLedger;
  if (!a || !totals.every(k => nonnegative(a[k])) ||
      a.clearedCount + a.outstandingCount + a.voidCount !== a.count ||
      a.count + a.ledgerOverlapCount > p.count || a.earlyClearCount > a.clearedCount ||
      a.earlyClearCents > a.clearedCents || a.postdatedCount > a.count ||
      a.clearedCents > p.clearedCents || a.outstandingCents > p.outstandingCents ||
      (!a.clearedCount && a.clearedCents) || (!a.outstandingCount && a.outstandingCents) ||
      (!a.voidCount && a.voidCents) || (!a.earlyClearCount && a.earlyClearCents) ||
      (a.earlyClearCount === a.clearedCount && a.earlyClearCents !== a.clearedCents)) return false;

  const excluded = p.count - a.count;
  if (a.voidCents > p.voidCents || (a.voidCount === p.voidCount && a.voidCents !== p.voidCents) ||
      a.voidCount > p.voidCount || a.earlyClearCount > p.earlyClearCount || a.postdatedCount > p.postdatedCount ||
      p.voidCount - a.voidCount + p.earlyClearCount - a.earlyClearCount > excluded ||
      p.postdatedCount - a.postdatedCount > excluded) return false;

  if (p.end <= cutoff) return a.count === 0 && a.ledgerOverlapCount === 0;
  // Only the first active period may straddle the checkbook cutoff. Later
  // periods must account for every row, including excluded check numbers.
  if (p.start > cutoff && excluded !== a.ledgerOverlapCount) return false;
  return excluded > 0 || a.clearedCents + a.outstandingCents + a.voidCents === p.statedCents;
}

// A fixed projection for the public health download. Exclude per-check data
// even if the internal collector starts saving additional fields.
export function registerEvidence(series: PaymentSeries) {
  const subset = (s: RegisterSubset) => Object.fromEntries(totals.map(k => [k,s[k]]));
  return {
    ledgerThrough: series.ledgerThrough,
    gaps: series.gaps.map(({start,end}) => ({start,end})),
    afterLedger: subset(series.afterLedger),
    periods: series.periods.map(p => ({
      start: p.start, end: p.end, generated: p.generated, meeting: p.meeting,
      sha256: p.sha256, page: p.page, count: p.count, statedCents: p.statedCents,
      afterLedger: subset(p.afterLedger),
    })),
  };
}

// Both the public page and release checks use this same revalidation. A held
// snapshot remains useful only against the cutoff it was actually checked on.
export function paymentSeries(register: Ledger["register"] | undefined, latest: string): PaymentSeries | null {
  const series = register?.series, alias = register?.data;
  if (!register || !series || !alias || !["verified", "held"].includes(register.status) ||
      !validDate(latest) || series.ledgerThrough !== latest || !timestamp(series.checkedAt) ||
      !Array.isArray(series.periods) || !series.periods.length || !Array.isArray(series.gaps) || !series.afterLedger) return null;
  if (register.attemptedAt !== undefined && (!timestamp(register.attemptedAt) ||
      Date.parse(register.attemptedAt) < Date.parse(series.checkedAt) ||
      (register.status === "verified" && register.attemptedAt !== series.checkedAt))) return null;

  const documents = new Set<string>();
  let cursor = Date.parse(latest) + day, gapIndex = 0, priorEnd = "";
  for (const p of series.periods) {
    if (!p || !validDocument(p) || !validSubset(p, latest) || priorEnd >= p.start ||
        Date.parse(p.checkedAt) > Date.parse(series.checkedAt) ||
        (p.end > latest && p.checkedAt !== series.checkedAt)) return null;
    for (const key of [p.sha256, p.sourceUrl, p.staffUrl]) {
      if (documents.has(key)) return null;
      documents.add(key);
    }
    if (Date.parse(p.start) > cursor) {
      const gap = series.gaps[gapIndex++];
      if (!gap || !validDate(gap.start) || !validDate(gap.end) ||
          Date.parse(gap.start) !== cursor || Date.parse(gap.end) !== Date.parse(p.start) - day) return null;
    }
    cursor = Math.max(cursor, Date.parse(p.end) + day);
    priorEnd = p.end;
  }
  if (gapIndex !== series.gaps.length || series.through !== priorEnd ||
      !totals.every(k => nonnegative(series.afterLedger[k]) &&
        series.afterLedger[k] === series.periods.reduce((sum, p) => sum + p.afterLedger[k], 0))) return null;

  // Older tools read the single-document alias. It must be the exact latest
  // register, never a different reporting period or the after-ledger subset.
  const last = series.periods[series.periods.length - 1];
  if (last.checkedAt !== series.checkedAt || Object.keys(alias).length !== Object.keys(last).length - 1 ||
      !Object.entries(last).every(([k, value]) => k === "afterLedger" || alias[k as keyof Register] === value)) return null;
  return { ...series, held: register.status === "held" };
}
