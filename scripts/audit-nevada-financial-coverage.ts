import "dotenv/config";
import { isDeepStrictEqual } from "node:util";
import { officialQuarterlyReports, officialReportCounts, type OfficialReport } from "../lib/financials/official-reports";
import { directFilingAudit, directFreshnessFailures, type DirectFilingChecks, type DirectReport } from "../lib/financials/direct-filings";
import type { FilingLead } from "../lib/financials/legislative-filings";
import { isFederalOffice, supportsNevadaAggregate } from "../lib/financials/authority";
import { createHash } from "node:crypto";

import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { PrismaClient } from "@prisma/client";
import { financeFreshnessFailures } from "../lib/financials/source-freshness";

const prisma = new PrismaClient();
const INPUT_PATH = path.join(process.cwd(), "data", "generated", "nevada-financial-coverage.json");
const AUDIT_PATH = path.join(process.cwd(), "data", "generated", "nevada-financial-coverage-audit.json");

type CoverageRecord = {
  entityType: "candidate" | "official";
  entityId: string;
  name: string;
  office: string;
  jurisdiction: string;
  electionYear: number;
  campaignFinance: {
    primarySourceId: string;
    primarySourceUrl: string;
    status: "verified_totals" | "derived_totals" | "source_matched_pending_extraction" | "source_registered";
    snapshot: { sourceKind?: string } | null;
    directReports?: DirectReport[];
    officialReports?: OfficialReport[];
    officialReportLeads?: FilingLead[];
    aggregateSourceUrl: string | null;
    topContributors: unknown[];
  };
  personalFinancialDisclosure: {
    sourceId: string;
    sourceUrl: string;
    status: "matched_filings" | "source_registered";
    filings: unknown[];
  };
};

type CoverageFile = {
  generatedAt: string;
  records: CoverageRecord[];
  entityInventory?: { source: string; checkedAt: string };
  directFilingChecks?: DirectFilingChecks;
  discoveryAttempts?: unknown[];
  sourceHealth?: { attempted: number; fetched: number; cachedAfterError: number; deferred?: number; unavailable: number };
  databaseSync?: { requested: boolean; succeeded: boolean; error: string | null };
};

function duplicateValues(values: string[]) {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()].filter(([, count]) => count > 1).map(([value]) => value);
}

async function main() {
  if (!existsSync(INPUT_PATH)) {
    throw new Error("Run npm run financials:nevada:collect before the financial coverage audit.");
  }
  const coverageBytes = await readFile(INPUT_PATH);
  const coverage = JSON.parse(coverageBytes.toString("utf8")) as CoverageFile;
  let databaseAvailable = true;
  const [candidateIds, officialIds] = await Promise.all([
    prisma.candidate.findMany({ select: { id: true } }).then((records) => records.map((record) => record.id)),
    prisma.official.findMany({ where: { status: "CURRENT" }, select: { id: true } }).then((records) => records.map((record) => record.id)),
  ]).catch(() => {
    databaseAvailable = false;
    return [coverage.records.filter(record => record.entityType === "candidate").map(record => record.entityId), coverage.records.filter(record => record.entityType === "official").map(record => record.entityId)];
  });
  const expectedKeys = new Set([
    ...candidateIds.map((id) => `candidate:${id}`),
    ...officialIds.map((id) => `official:${id}`),
  ]);
  const actualKeys = coverage.records.map((record) => `${record.entityType}:${record.entityId}`);
  const actualKeySet = new Set(actualKeys);
  const missingEntities = [...expectedKeys].filter((key) => !actualKeySet.has(key));
  const unexpectedEntities = actualKeys.filter((key) => !expectedKeys.has(key));
  const duplicateEntities = duplicateValues(actualKeys);
  const missingCampaignSources = coverage.records
    .filter((record) => !record.campaignFinance.primarySourceId || !record.campaignFinance.primarySourceUrl)
    .map((record) => `${record.entityType}:${record.entityId}`);
  const missingDisclosureSources = coverage.records
    .filter((record) => !record.personalFinancialDisclosure.sourceId || !record.personalFinancialDisclosure.sourceUrl)
    .map((record) => `${record.entityType}:${record.entityId}`);
  const invalidZeroSubstitutions = coverage.records
    .filter(
      (record) =>
        !record.campaignFinance.snapshot &&
        (record.campaignFinance as unknown as { totalRaised?: unknown }).totalRaised === 0,
    )
    .map((record) => `${record.entityType}:${record.entityId}`);
  const invalidDirectReports = directFilingAudit(coverage.records, coverage.directFilingChecks);
  const invalidOfficialReports = coverage.records.filter(record =>
    !isDeepStrictEqual(record.campaignFinance.officialReports, officialQuarterlyReports(record))
  ).map(record => `${record.entityType}:${record.entityId}`);
  const conflictingAuthorities = coverage.records.filter(record => {
    const campaign = record.campaignFinance;
    const federal = isFederalOffice(record.office);
    return federal !== (campaign.primarySourceId === "fec-open-api-nevada") ||
      (!supportsNevadaAggregate(record.office) && campaign.aggregateSourceUrl) ||
      (campaign.snapshot && (federal ? campaign.snapshot.sourceKind !== "fec" :
        !supportsNevadaAggregate(record.office) || campaign.snapshot.sourceKind !== "transparency_usa"));
  }).map(record => `${record.entityType}:${record.entityId}`);
  const candidates = coverage.records.filter((record) => record.entityType === "candidate");
  const officials = coverage.records.filter((record) => record.entityType === "official");
  const aggregateReconciliationWarnings = coverage.records.flatMap((record) => {
    const campaign = record.campaignFinance as CoverageRecord["campaignFinance"] & {
      cycleHistory?: Array<{ totalRaised?: number; totalSpent?: number }>;
      allReportedTotals?: { totalRaised?: number; totalSpent?: number; aggregationMethod?: string } | null;
    };
    if (!campaign.allReportedTotals || !campaign.cycleHistory?.length) return [];
    // Transparency USA's all-cycle aggregate covers published activity since 2017,
    // while cycleHistory is intentionally bounded to the current/historical cycles
    // fetched for this run. It is therefore not comparable to the partial cycle sum.
    // FEC aggregates use the explicit non-overlapping-period method and remain checked.
    if (campaign.allReportedTotals.aggregationMethod?.startsWith("Published all-cycle aggregate")) return [];
    const cycleRaised = campaign.cycleHistory.reduce((sum, cycle) => sum + (Number(cycle.totalRaised) || 0), 0);
    const cycleSpent = campaign.cycleHistory.reduce((sum, cycle) => sum + (Number(cycle.totalSpent) || 0), 0);
    const allRaised = Number(campaign.allReportedTotals.totalRaised) || 0;
    const allSpent = Number(campaign.allReportedTotals.totalSpent) || 0;
    const raisedTolerance = Math.max(5, Math.abs(allRaised) * 0.001);
    const spentTolerance = Math.max(5, Math.abs(allSpent) * 0.001);
    if (Math.abs(allRaised - cycleRaised) <= raisedTolerance && Math.abs(allSpent - cycleSpent) <= spentTolerance) return [];
    return [{
      entityType: record.entityType,
      entityId: record.entityId,
      name: record.name,
      allReportedRaised: allRaised,
      itemizedCycleRaised: cycleRaised,
      allReportedSpent: allSpent,
      itemizedCycleSpent: cycleSpent,
    }];
  });
  const officialReportLeads = coverage.records.filter(r => r.campaignFinance.officialReportLeads?.length)
    .map(r => ({ entityType: r.entityType, entityId: r.entityId, name: r.name, office: r.office,
      hasSnapshot: Boolean(r.campaignFinance.snapshot), leads: r.campaignFinance.officialReportLeads! }));
  const totals = {
    officialReportLeadCount: officialReportLeads.reduce((sum, row) => sum + row.leads.length, 0),
    entitiesWithOfficialReportLeads: officialReportLeads.length,
    entitiesWithOfficialReportLeadsWithoutSnapshot: officialReportLeads.filter(row => !row.hasSnapshot).length,
    ...officialReportCounts(coverage.records),
    invalidDirectReports: invalidDirectReports.length,
    directReportsVerified: coverage.directFilingChecks?.verified ?? 0,
    directReportsRetained: coverage.directFilingChecks?.retained ?? 0,
    directReportsArchived: coverage.directFilingChecks?.archived ?? 0,
    invalidOfficialReports: invalidOfficialReports.length,
    conflictingAuthorities: conflictingAuthorities.length,
    databaseAvailable,
    expectedInventoryIsLive: databaseAvailable,
    sourceRequestsAttempted: coverage.sourceHealth?.attempted ?? 0,
    sourceRequestsSucceeded: coverage.sourceHealth?.fetched ?? 0,
    sourceRequestsUsingCacheAfterError: coverage.sourceHealth?.cachedAfterError ?? 0,
    sourceChecksDeferred: coverage.sourceHealth?.deferred ?? 0,
    sourcesUnavailable: coverage.sourceHealth?.unavailable ?? 0,
    databasePublicationSucceeded: coverage.databaseSync?.succeeded ?? null,
    expectedEntities: expectedKeys.size,
    expectedCandidates: candidateIds.length,
    expectedCurrentOfficials: officialIds.length,
    auditedEntities: coverage.records.length,
    auditedCandidates: candidates.length,
    auditedCurrentOfficials: officials.length,
    campaignSourcesRegistered: coverage.records.filter((record) => record.campaignFinance.primarySourceUrl).length,
    campaignTotalsAvailable: coverage.records.filter((record) => record.campaignFinance.snapshot).length,
    candidateTotalsAvailable: candidates.filter((record) => record.campaignFinance.snapshot).length,
    officialTotalsAvailable: officials.filter((record) => record.campaignFinance.snapshot).length,
    verifiedFecTotals: coverage.records.filter((record) => record.campaignFinance.status === "verified_totals").length,
    derivedNevadaTotals: coverage.records.filter((record) => record.campaignFinance.status === "derived_totals").length,
    aggregateMatchesPendingExtraction: coverage.records.filter((record) => record.campaignFinance.status === "source_matched_pending_extraction").length,
    sourceRoutesOnly: coverage.records.filter((record) => record.campaignFinance.status === "source_registered").length,
    disclosureSourcesRegistered: coverage.records.filter((record) => record.personalFinancialDisclosure.sourceUrl).length,
    disclosureFilingsMatched: coverage.records.filter((record) => record.personalFinancialDisclosure.filings.length).length,
    contributorSamplesAvailable: coverage.records.filter((record) => record.campaignFinance.topContributors.length).length,
    missingEntities: missingEntities.length,
    unexpectedEntities: unexpectedEntities.length,
    duplicateEntities: duplicateEntities.length,
    missingCampaignSources: missingCampaignSources.length,
    missingDisclosureSources: missingDisclosureSources.length,
    invalidZeroSubstitutions: invalidZeroSubstitutions.length,
    aggregateReconciliationWarnings: aggregateReconciliationWarnings.length,
  };
  const strictFailures =
    (databaseAvailable ? 0 : 1) +
    (coverage.databaseSync?.requested && !coverage.databaseSync.succeeded ? 1 : 0) +
    missingEntities.length +
    unexpectedEntities.length +
    duplicateEntities.length +
    missingCampaignSources.length +
    missingDisclosureSources.length +
    invalidDirectReports.length +
    invalidOfficialReports.length +
    conflictingAuthorities.length +
    invalidZeroSubstitutions.length +
    aggregateReconciliationWarnings.length;
  const freshnessFailures = [...financeFreshnessFailures(coverage.sourceHealth), ...directFreshnessFailures(coverage.directFilingChecks)];
  const output = {
    generatedAt: new Date().toISOString(),
    coverageGeneratedAt: coverage.generatedAt,
    coverageSha256: createHash("sha256").update(coverageBytes).digest("hex"),
    strictPassed: strictFailures === 0,
    freshnessPassed: freshnessFailures.length === 0,
    freshnessFailures,
    directFilingChecks: coverage.directFilingChecks,
    discoveryAttempts: coverage.discoveryAttempts ?? [],
    scope: "Entity/source registration integrity and aggregation checks. This does not certify complete finance extraction or source freshness.",
    databaseInventoryWarning: databaseAvailable ? null : "Database unavailable; expected entity inventory could not be independently verified.",
    totals,
    gaps: {
      missingEntities,
      unexpectedEntities,
      duplicateEntities,
      missingCampaignSources,
      missingDisclosureSources,
      officialReportLeads,
      invalidDirectReports,
      invalidOfficialReports,
      conflictingAuthorities,
      invalidZeroSubstitutions,
      aggregateReconciliationWarnings,
      extractionBacklog: coverage.records
        .filter((record) => !record.campaignFinance.snapshot)
        .map((record) => ({
          entityType: record.entityType,
          entityId: record.entityId,
          name: record.name,
          office: record.office,
          status: record.campaignFinance.status,
          aggregateSourceUrl: record.campaignFinance.aggregateSourceUrl,
          officialReportCount: record.campaignFinance.officialReports?.length ?? 0,
          primarySourceUrl: record.campaignFinance.primarySourceUrl,
        })),
    },
  };
  await writeFile(AUDIT_PATH, `${JSON.stringify(output, null, 2)}\n`);
  console.log(JSON.stringify(totals, null, 2));
  console.log(`Strict coverage: ${output.strictPassed ? "passed" : "failed"}`);
  console.log(`Source freshness: ${output.freshnessPassed ? "passed" : "incomplete"}`);
  if (process.argv.includes("--strict") && (!output.strictPassed || !output.freshnessPassed)) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
