import assert from "node:assert/strict";
import seed from "@/data/seed/nevada-sos-observations-2026.json";
import { buildStateEvidence, validateObservations } from "@/lib/financials/state-evidence";
import type { DirectFilingChecks, DirectProfile, DirectReport } from "@/lib/financials/direct-filings";

const base = buildStateEvidence();
assert.equal(base.summary.published,122);
assert.equal(base.summary.standalone,18);
assert.equal(base.summary.profiles,49);
assert.equal(base.summary.verified,0);
assert.equal(base.reports.filter(r => /Washoe/.test(r.office)).length,47);
assert(base.reports.every(r => r.retrievedAt === null && r.sha256 === null));
const fanning = base.reports.filter(r => r.candidate === "Denise Daniels Fanning").sort((a,b) => a.periodStart.localeCompare(b.periodStart));
assert.deepEqual(fanning.map(r => [r.raisedCents, r.spentCents]), [[1953104,42488],[1485705,1323556],[1945155,2647056]]);
const invalid = structuredClone(seed);
invalid.reports[0].linesCents[1]++;
assert.throws(() => validateObservations(invalid), /invalid_state/);
assert.throws(() => validateObservations({ ...seed, reports: [...seed.reports, seed.reports[1]] }), /invalid_state/);

const isolated = base.reports.find(f => f.standalone)!;
const unlinked: DirectProfile = {
  name: "Directory Person", entityId: "unmatched", entityType: "candidate", office: isolated.office, jurisdiction: "Nevada", electionYear: 2026,
  campaignFinance: { snapshot:null, officialReportLeads:[{
    status:"needs_official_review", directoryUrl:"https://example.org", directoryRetrievedAt:null, sourceUrl:isolated.sourceUrl,
    listedFiledOn: isolated.filedOn, listedReport:isolated.reportingPeriod.split("(")[1].slice(0,-1),
  }] },
};
const standaloneData = () => buildStateEvidence({records:[unlinked]});
assert.equal(standaloneData().summary.standalone,18);
assert.equal(standaloneData().summary.digest,base.summary.digest);
assert.equal(unlinked.campaignFinance.directReports,undefined);
unlinked.office = "State Assembly, District 99";
assert.equal(standaloneData().summary.standalone,17);
assert.equal(standaloneData().summary.unmatchedLinks,1);
const r = fanning[2];
const stamp = "2026-10-28T12:00:00.000Z";
const direct: DirectReport = {
  candidate: r.candidate, office: r.office, periodStart: r.periodStart, periodEnd: r.periodEnd, amended: r.amended,
  reportingPeriod: r.reportingPeriod, filedOn: r.filedOn, sourceUrl: r.sourceUrl, raisedCents: r.raisedCents, spentCents: r.spentCents,
  sourceKind: "nevada_sos", status: "verified", sha256: "a".repeat(64), retrievedAt: stamp, extractedAt: null,
};
const profile: DirectProfile = {
  name: r.candidate, entityId: "test", entityType: "candidate", office: "Nevada Assembly District 23", jurisdiction: "Nevada", electionYear: 2026,
  campaignFinance: { snapshot: null, officialReportLeads: [{
    sourceUrl: r.sourceUrl.replaceAll("%25","%"), listedFiledOn: r.filedOn, listedReport: "Report 3" + (r.amended ? " (Amended)" : ""),
    status: "needs_official_review", directoryUrl: "https://example.org", directoryRetrievedAt: null,
  }] },
};
const dup = structuredClone(profile);
dup.entityType = "official";
const records = [profile,dup];
assert.equal(buildStateEvidence({ records }).summary.uniqueLinks,1);
assert.equal(buildStateEvidence({ records }).summary.digest,base.summary.digest);
const checks: DirectFilingChecks = {
  eligible: 1, attempted: 1, verified: 1, retained: 0, archived: 0, unavailable: 0, deferred: 0, needsReview: 0, blocked: false,
  blockedUntil: null, pendingReview: [], attempts: [{ attemptedAt: stamp, sourceUrl: r.sourceUrl, sha256: direct.sha256, outcome:"verified", reason:null }],
};
profile.campaignFinance.directReports = [direct];
const merged = () => buildStateEvidence({ records, directFilingChecks: checks });
assert.equal(merged().summary.verified, 1);
assert.equal(merged().summary.published,122);
assert.equal(merged().summary.unmatchedLinks,0);
assert.notEqual(merged().summary.digest,base.summary.digest);
direct.raisedCents++;
assert.equal(merged().summary.published,121);
assert.equal(merged().summary.needsReview,1);
assert.equal(merged().summary.unmatchedLinks,1);
direct.raisedCents--;
checks.attempts[0].sha256 = "b".repeat(64);
assert.throws(merged,/invalid_state_filing_checks/);
console.log("State observation arithmetic, duplicate profiles, mismatches and verified document checks passed.");
