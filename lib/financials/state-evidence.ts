import { createHash } from "node:crypto";
import review from "@/data/seed/nevada-sos-observations-2026.json";
import {
  type DirectFilingChecks, type DirectIdentity, type DirectProfile, type DirectReport,
  directFilingAudit, districtMatchesOffice, reportingQuarter, sosReportKey, validDirectIdentity,
} from "./direct-filings";

export type StateCoverage = { generatedAt?: string; records?: DirectProfile[]; directFilingChecks?: DirectFilingChecks };
type Form = DirectIdentity & {
  status: DirectReport["status"] | "reviewed";
  observedOn: string | null; linesCents: number[] | null;
  retrievedAt: string | null; sha256: string | null;
};

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const samePeriod = (r: Form) => JSON.stringify([r.candidate, r.office, r.periodStart]);
const matches = (a: DirectIdentity, b: DirectIdentity) =>
  a.candidate === b.candidate && a.office === b.office && a.periodStart === b.periodStart &&
  a.periodEnd === b.periodEnd && a.amended === b.amended && a.filedOn === b.filedOn &&
  a.raisedCents === b.raisedCents && a.spentCents === b.spentCents;

export function validateObservations(seed: typeof review) {
  const keys = new Set<string>(), periods = new Set<string>();
  return seed.reports.map((row): Form => {
    const { sourceUrl, candidate, office, filedOn, amended, linesCents: amounts, district, quarter } = row;
    const key = sosReportKey(sourceUrl);
    const dates = reportingQuarter(seed.year, quarter);
    const sum = (start: number, end: number) => amounts.slice(start, end).reduce((s,n) => s+n, 0);
    if (!dates || !key || keys.has(key) || !candidate.trim() || !office.trim() || /not specified/i.test(office) ||
        !districtMatchesOffice(office, district) || typeof amended !== "boolean" ||
        ![filedOn, seed.observedOn].every(d => Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10) === d) ||
        filedOn < dates.periodEnd || filedOn > seed.observedOn || amounts.length !== 12 ||
        !amounts.every(n => Number.isSafeInteger(n) && n >= 0) || sum(0,7) !== amounts[7] || sum(8,11) !== amounts[11]) {
      throw new Error("invalid_state_observation");
    }
    const report: Form = { candidate, office, sourceUrl, ...dates, filedOn, amended, raisedCents: amounts[7], spentCents: amounts[11],
      observedOn: seed.observedOn, linesCents: amounts, status: "reviewed", retrievedAt: null, sha256: null };
    if (periods.has(samePeriod(report))) throw new Error("ambiguous_state_observation");
    periods.add(samePeriod(report));
    keys.add(key);
    return report;
  });
}

// Keep the dated public transcription independent of the worker's actual
// downloads. Each source ID contributes at most one version, across profiles.
export function buildStateEvidence(coverage?: StateCoverage) {
  const records = coverage?.records ?? [], checks = coverage?.directFilingChecks;
  if (directFilingAudit(records, checks).length) throw new Error("invalid_state_filing_checks");
  const forms = new Map<string, Form>(), links = new Map<string, DirectProfile[]>();
  const disputed = new Set<string>();
  for (const profile of records) {
    const f = profile.campaignFinance;
    for (const item of [...(f.officialReportLeads ?? []), ...(f.officialReports ?? [])]) {
      const key = sosReportKey(item.sourceUrl);
      if (key) links.set(key, [...(links.get(key) ?? []), profile]);
    }
  }
  for (const form of validateObservations(review)) {
    const key = sosReportKey(form.sourceUrl)!;
    const profiles = links.get(key);
    if (profiles?.some(p => {
      const lead = p.campaignFinance.officialReportLeads?.find(l => sosReportKey(l.sourceUrl) === key);
      const quarter = 1 + (Number(form.periodStart.slice(5,7)) - 1) / 3;
      return !validDirectIdentity(form, p) || (lead && (lead.listedFiledOn !== form.filedOn ||
        lead.listedReport !== "Report " + quarter + (form.amended ? " (Amended)" : "")));
    })) disputed.add(key);
    forms.set(key, form);
  }
  for (const attempt of [...(checks?.attempts ?? []), ...(checks?.pendingReview ?? [])]) {
    if (attempt.outcome === "needs_review") disputed.add(sosReportKey(attempt.sourceUrl)!);
  }
  for (const p of records) for (const r of p.campaignFinance.directReports ?? []) {
    const key = sosReportKey(r.sourceUrl)!;
    const saved = forms.get(key);
    if (r.status === "review" || (saved && !matches(saved, r))) {
      disputed.add(key);
      continue;
    }
    const { candidate, office, sourceUrl, reportingPeriod, periodStart, periodEnd, filedOn, amended,
      raisedCents, spentCents, status, retrievedAt, sha256 } = r;
    forms.set(key, { candidate, office, sourceUrl, reportingPeriod, periodStart, periodEnd, filedOn, amended,
      raisedCents, spentCents, status, retrievedAt, sha256, observedOn: saved?.observedOn ?? null, linesCents: saved?.linesCents ?? null });
  }
  const periods = new Map<string,string>();
  for (const [key, form] of forms) {
    const other = periods.get(samePeriod(form));
    if (other) { disputed.add(key); disputed.add(other); }
    periods.set(samePeriod(form), key);
  }
  for (const key of disputed) forms.delete(key);
  const reports = [...forms.values()].sort((a,b) => a.sourceUrl < b.sourceUrl ? -1 : 1);
  const summary = {
    published: reports.length, profiles: new Set(reports.map(r => JSON.stringify([r.candidate,r.office]))).size,
    observedOn: review.observedOn, browserReviewed: reports.filter(r => r.observedOn).length,
    uniqueLinks: links.size, unmatchedLinks: [...links.keys()].filter(k => !forms.has(k)).length,
    scheduled: !!checks, checkedAt: checks && coverage?.generatedAt && Number.isFinite(Date.parse(coverage.generatedAt)) ?
      new Date(coverage.generatedAt).toISOString() : null, attempted: checks?.attempted ?? 0, blocked: checks?.blocked ?? false,
    deferred: checks?.deferred ?? 0, unavailable: checks?.unavailable ?? 0,
    verified: reports.filter(r => r.status === "verified").length,
    retained: reports.filter(r => r.status === "retained").length,
    archived: reports.filter(r => r.status === "archived").length,
    needsReview: Math.max(checks?.needsReview ?? 0, disputed.size),
    digest: hash(reports),
  };
  return { summary, reports };
}
