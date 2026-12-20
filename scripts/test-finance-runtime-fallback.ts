import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type { PrismaClient } from "@prisma/client";
import { applyFinanceSourceHealth, campaignFinanceCardFromCoverage, getCampaignFinanceSourceCard } from "../lib/civic-data/profile-source-cards";

async function main() {
  const emptyRecord = { entityType: "candidate", entityId: "fixture", campaignFinance: { primarySourceUrl: "https://www.fec.gov/data/", primarySourceName: "FEC", status: "source_registered", snapshot: null, cycleHistory: [], allReportedTotals: null }, personalFinancialDisclosure: { filings: [] } };
  const empty = campaignFinanceCardFromCoverage({ records: [emptyRecord] }, "candidate", "fixture");
  assert.equal(empty?.financialSnapshot, null);
  assert.equal(empty?.allReportedTotals, null);
  assert.equal(empty?.reviewStatus, "pending_review");
  assert.equal(campaignFinanceCardFromCoverage({ records: [emptyRecord] }, "official", "fixture"), null);
  assert.equal(campaignFinanceCardFromCoverage({ records: [emptyRecord] }, "candidate", "different-person"), null);
  const snapshot = { sourceKind: "fec", sourceName: "FEC", sourceUrl: "https://www.fec.gov/data/", cycleYear: 2026, totalRaised: 0, totalSpent: 0, cashOnHand: null, reportingPeriod: "2025–2026 cycle", sourceCheckedAt: "2026-08-01T00:00:00Z", periodEnd: null };
  const explicitZero = campaignFinanceCardFromCoverage({ records: [{ ...emptyRecord, campaignFinance: { ...emptyRecord.campaignFinance, status: "verified_totals", snapshot } }] }, "candidate", "fixture");
  assert.equal(explicitZero?.financialSnapshot?.totalRaised, 0);
  assert.equal(explicitZero?.lastCheckedAt, snapshot.sourceCheckedAt);
  assert.equal(explicitZero?.financeDocumentCount, 0);
  const derived = { ...explicitZero!, financialSnapshot: { ...snapshot, sourceKind: "transparency_usa" as const, periodStart: null, reportingPeriod: "2025–2026 cycle; source checked 2026-09-20" } };
  const stateUrl = "https://www.transparencyusa.org/nv/candidate/test?cycle=2026-election-cycle";
  const mixed = { ...emptyRecord, office: "Representative in Congress, District 2", campaignFinance: {
    ...emptyRecord.campaignFinance, primarySourceId: "fec-open-api-nevada", status: "derived_totals",
    aggregateSourceUrl: stateUrl, snapshot: { ...derived.financialSnapshot, sourceUrl: stateUrl, totalRaised: 123 },
    allReportedTotals: { ...derived.financialSnapshot, sourceUrl: stateUrl, totalRaised: 123, label: "State totals" },
    cycleHistory: [{ ...derived.financialSnapshot, sourceUrl: stateUrl, totalRaised: 123 }],
  } };
  const safe = campaignFinanceCardFromCoverage({ records: [mixed] }, "candidate", "fixture")!;
  assert.equal(safe.financialSnapshot, null);
  assert.equal(safe.allReportedTotals, null);
  assert.deepEqual(safe.cycleHistory, []);
  assert.equal(safe.reviewStatus, "pending_review");
  assert.doesNotMatch(JSON.stringify(safe), /transparencyusa\.org/);
  const federal = campaignFinanceCardFromCoverage({ records: [{ ...mixed, campaignFinance: {
    ...mixed.campaignFinance, status: "verified_totals", snapshot,
  } }] }, "candidate", "fixture")!;
  assert.equal(federal.financialSnapshot?.totalRaised, 0);
  assert.equal(federal.reviewStatus, "verified");
  assert.doesNotMatch(JSON.stringify(federal), /transparencyusa\.org/);
  const university = campaignFinanceCardFromCoverage({ records: [{ ...mixed,
    office: "President of the University of Nevada, Reno" }] }, "candidate", "fixture")!;
  assert.equal(university.financialSnapshot, null);
  assert.equal(university.sourceUrl, null);
  const observation = { url: snapshot.sourceUrl, status: "cached_after_error", attemptedAt: "2026-09-20T16:00:00Z", fetchedAt: "2026-09-20T15:00:00Z", timestampBasis: "legacy_file_mtime" };
  const stale = applyFinanceSourceHealth(derived, { sourceHealth: { attempts: [observation] } });
  assert.equal(stale.lastCheckedAt, null);
  assert.equal(stale.financialSnapshot?.sourceCheckedAt, null);
  assert.equal(stale.financialSnapshot?.totalRaised, 0);
  assert.match(stale.freshnessNote!, /refresh unavailable/i);
  assert.match(stale.financialSnapshot!.reportingPeriod, /retrieval date unknown/);
  assert.equal(derived.financialSnapshot.sourceCheckedAt, snapshot.sourceCheckedAt, "Runtime normalization must not mutate source data");
  const verifiedDate = applyFinanceSourceHealth(derived, { sourceHealth: { attempts: [{ ...observation, fetchedAt: "2026-09-07T00:00:00Z", timestampBasis: "retrieval_metadata" }] } });
  assert.equal(verifiedDate.lastCheckedAt, "2026-09-07T00:00:00Z");
  const newer = { ...derived, financialSnapshot: { ...derived.financialSnapshot, sourceCheckedAt: "2026-09-21T00:00:00Z" } };
  assert.equal(applyFinanceSourceHealth(newer, { sourceHealth: { attempts: [observation] } }), newer, "An old release must not override a newer independent retrieval");
  assert.equal(applyFinanceSourceHealth(derived, { sourceHealth: { attempts: [{ ...observation, url: "https://unrelated.example/" }] } }), derived);
  // A rotating source shard may omit this exact URL. The provider-wide check
  // date must not make that retained, undated snapshot look freshly retrieved.
  const unobserved = { ...derived, lastCheckedAt: "2026-09-23T01:33:15Z", financialSnapshot: { ...derived.financialSnapshot, sourceCheckedAt: null } };
  for (const coverage of [null, {}, { sourceHealth: { attempts: [] } }, { sourceHealth: { attempts: [{ ...observation, url: "https://unrelated.example/" }] } }]) {
    const normalized = applyFinanceSourceHealth(unobserved, coverage);
    assert.equal(normalized.lastCheckedAt, null, "A provider check cannot establish this record's retrieval date");
    assert.equal(normalized.financialSnapshot?.sourceCheckedAt, null);
    assert.equal(normalized.financialSnapshot?.totalRaised, unobserved.financialSnapshot.totalRaised);
    assert.match(normalized.freshnessNote!, /retrieval date unknown/i);
    assert.doesNotMatch(normalized.freshnessNote!, /refresh unavailable/i, "No matching attempt is not proof that this URL failed");
    assert.match(normalized.financialSnapshot!.reportingPeriod, /retrieval date unknown/);
  }
  assert.equal(unobserved.lastCheckedAt, "2026-09-23T01:33:15Z", "Normalization does not mutate database records");
  assert.equal(applyFinanceSourceHealth(derived, { sourceHealth: { attempts: [] } }), derived, "An omitted shard preserves a known per-record retrieval date");
  const missing = campaignFinanceCardFromCoverage({ records: [{ ...emptyRecord, campaignFinance: { ...emptyRecord.campaignFinance, snapshot: { ...snapshot, totalRaised: null } } }] }, "candidate", "fixture");
  assert.equal(missing?.financialSnapshot, null);

  const file = JSON.parse(await readFile("data/generated/nevada-financial-coverage.json", "utf8"));
  const candidate = file.records.find((record: { entityType: string; campaignFinance: { snapshot: unknown } }) => record.entityType === "candidate" && record.campaignFinance.snapshot);
  assert.ok(candidate);
  const previous = globalThis.prisma;
  const providerCheckedAt = new Date("2026-09-23T01:33:15Z");
  const databaseSnapshot = { ...snapshot, sourceUrl: "https://example.org/unobserved-finance", sourceCheckedAt: null };
  globalThis.prisma = {
    sourceAttribution: { findMany: async ({ where }: { where: { fieldName: string } }) => where.fieldName === "campaign_finance" ? [{ sourceName: "Fixture finance provider", sourceUrl: databaseSnapshot.sourceUrl, reviewStatus: "approved", metadata: { financialSnapshot: databaseSnapshot } }] : [] },
    campaignFinanceFiling: {
      count: async () => 0,
      findMany: async () => [],
      findFirst: async () => ({ filingType: "OTHER", source: { name: "Fixture finance provider", lastCheckedAt: providerCheckedAt } }),
    },
    campaignFinanceContribution: { findMany: async () => [] },
    campaignFinanceSummary: { findFirst: async () => null },
    civicDocument: { findMany: async () => [] },
  } as unknown as PrismaClient;
  try {
    const card = await getCampaignFinanceSourceCard("candidate", "fixture-unobserved");
    assert.equal(card.financialSnapshot?.totalRaised, 0);
    const federalCard = await getCampaignFinanceSourceCard("candidate", "fixture-unobserved", {
      id: "fixture-unobserved", name: "Fixture", officeTitle: "U.S. Representative for Nevada District 1", jurisdictionName: "Nevada",
    });
    assert.equal(federalCard.financialSnapshot, null, "Database-backed federal cards also require FEC attribution");
    assert.equal(card.lastCheckedAt, null, "Database-backed cards cannot use provider-level attempted timestamps");
    assert.match(card.freshnessNote!, /retrieval date unknown/i);
  } finally { globalThis.prisma = previous; }
  const failure = new Proxy({}, { get: () => async () => { throw new Error("fixture database unavailable"); } });
  globalThis.prisma = new Proxy({}, { get: () => failure }) as PrismaClient;
  try {
    const card = await getCampaignFinanceSourceCard("candidate", candidate.entityId);
    assert.equal(card.financialSnapshot?.totalRaised, candidate.campaignFinance.snapshot.totalRaised);
    assert.equal(card.financialSnapshot?.sourceUrl, candidate.campaignFinance.snapshot.sourceUrl);
    const expected = applyFinanceSourceHealth(campaignFinanceCardFromCoverage(file, "candidate", candidate.entityId)!, file);
    assert.equal(card.lastCheckedAt, expected.lastCheckedAt);
  } finally { globalThis.prisma = previous; }
  console.log("Finance runtime fallback passed: database failure loads exact-entity published data, missing money remains unknown, explicit zero remains valid, filing counts stay honest, and source retrieval dates are preserved.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
