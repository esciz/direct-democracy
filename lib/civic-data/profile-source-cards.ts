import { readFile } from "node:fs/promises";
import path from "node:path";
import { CivicEntityType } from "@prisma/client";
import { cache } from "react";

import { getCandidateFundingBreakdown, type CandidateFundingBreakdown } from "@/lib/campaign-finance/breakdown";
import { resolveFinanceOfficialId, type OfficeIdentity } from "@/lib/officials/office-identity";
import { prisma } from "@/lib/prisma";
import { isFederalOffice, isUniversityPresident } from "@/lib/financials/authority";
import { financialSourceFreshness, withoutUnverifiedRetrievalDate } from "@/lib/financials/source-freshness";

export type CampaignFinanceCycleRecord = {
  cycleYear: number;
  displayLabel: string;
  label: string;
  reportingPeriod: string;
  periodEnd: string;
  totalRaised: number;
  totalSpent: number;
  cashOnHand: number | null;
  sourceName: string;
  sourceUrl: string | null;
  isCurrentCycle: boolean;
};

export type CampaignFinanceAllReportedTotals = {
  label: string;
  reportingPeriod: string;
  totalRaised: number;
  totalSpent: number;
  cycleCount: number;
  sourceName: string;
  sourceUrl: string | null;
  aggregationMethod: string | null;
};

export type CampaignFinancialSnapshot = {
  sourceCheckedAt?: string | null;
  sourceKind: "fec" | "transparency_usa";
  sourceName: string;
  sourceUrl: string;
  cycleYear: number;
  totalRaised: number;
  totalSpent: number;
  cashOnHand: number | null;
  reportingPeriod: string;
  periodStart: string | null;
  periodEnd: string | null;
};

export type PersonalFinancialDisclosureData = {
  sourceName: string | null;
  sourceUrl: string | null;
  status: string | null;
  applicability: string | null;
  reviewStatus: string | null;
  lastCheckedAt: string | null;
  filingSummaries: Array<{
    name: string;
    filedAt: string | null;
    url: string | null;
  }>;
  note: string | null;
};

export type CampaignFinanceContributorRelationship = {
  targetName: string;
  relationship: string;
  evidenceType: string;
  evidenceDate: string;
  confidence: "high" | "medium" | "low";
  sourceName: string;
  sourceUrl: string;
  note: string;
};

export type CampaignFinanceContributorAttribution = {
  contributorName: string;
  resolution: "verified" | "timeline" | "partial" | "reported" | "association";
  headline: string;
  summary: string;
  relationships: CampaignFinanceContributorRelationship[];
  caveat: string;
};

export type CampaignFinanceSourceCardData = {
  coverageSnapshot?: boolean;
  freshnessNote?: string | null;
  sourceName: string | null;
  sourceUrl: string | null;
  filingStatus: string | null;
  reviewStatus: string | null;
  lastCheckedAt: string | null;
  filingCount: number;
  filingSummaries: Array<{
    name: string;
    filedAt: string | null;
    url: string | null;
  }>;
  sourceLinks: Array<{
    label: string;
    url: string;
    note?: string | null;
  }>;
  financeSourceCount: number;
  financeFilingCount: number;
  financeDocumentCount: number;
  pendingCount: number;
  approvedCount: number;
  fundingBreakdown: CandidateFundingBreakdown | null;
  financialSnapshot: CampaignFinancialSnapshot | null;
  allReportedFundingBreakdown: CandidateFundingBreakdown | null;
  contributorAttributions: CampaignFinanceContributorAttribution[];
  cycleHistory: CampaignFinanceCycleRecord[];
  allReportedTotals: CampaignFinanceAllReportedTotals | null;
  personalFinancialDisclosure: PersonalFinancialDisclosureData;
  campaignReportedSummary: string | null;
  donorExtractionStatus: string;
};

type FinanceAttributionMetadata = {
  cycleTotalsAvailable?: boolean;
  campaignHistoryAvailable?: boolean;
  filingSummaries?: Array<{ name?: string; filedAt?: string | null; url?: string | null }>;
  sourceLinks?: Array<{ label?: string; url?: string; note?: string | null }>;
  campaignReportedSummary?: string | null;
  donorExtractionStatus?: string;
  contributorAttributions?: CampaignFinanceContributorAttribution[];
  financialSnapshot?: CampaignFinancialSnapshot | null;
  cycleHistory?: CampaignFinanceCycleRecord[];
  allReportedTotals?: CampaignFinanceAllReportedTotals | null;
};

type DisclosureAttributionMetadata = {
  coverageStatus?: string;
  applicability?: string;
  filingSummaries?: Array<{ name?: string; filedAt?: string | null; url?: string | null }>;
  note?: string | null;
};

function financeReviewRank(value: string | null | undefined) {
  if (value === "verified") return 5;
  if (value === "approved") return 4;
  if (value === "pending_review") return 3;
  if (value === "imported") return 2;
  if (value === "rejected") return 1;
  return 0;
}

function financeMetadataScore(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return 0;
  const metadata = value as FinanceAttributionMetadata;
  return (metadata.cycleTotalsAvailable ? 20 : 0) + (Array.isArray(metadata.filingSummaries) ? metadata.filingSummaries.length : 0) + (Array.isArray(metadata.sourceLinks) ? metadata.sourceLinks.length : 0) + (metadata.campaignReportedSummary ? 2 : 0);
}

function dedupeFilings<T extends { name: string; filedAt: string | null; url: string | null }>(filings: T[]) {
  return [...new Map(filings.map((filing) => [`${filing.name.toLowerCase()}|${filing.filedAt ?? ""}|${filing.url ?? ""}`, filing])).values()];
}

function asFiniteNumber(value: unknown) {
  if (value == null || typeof value === "boolean" || (typeof value === "string" && !value.trim()) || (typeof value !== "number" && typeof value !== "string")) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function asFinanceRawData(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function asFinancialSnapshot(value: unknown): CampaignFinancialSnapshot | null {
  const snapshot = asFinanceRawData(value);
  const cycleYear = asFiniteNumber(snapshot?.cycleYear);
  const totalRaised = asFiniteNumber(snapshot?.totalRaised);
  const totalSpent = asFiniteNumber(snapshot?.totalSpent);
  if (
    (snapshot?.sourceKind !== "fec" && snapshot?.sourceKind !== "transparency_usa") ||
    typeof snapshot.sourceName !== "string" ||
    typeof snapshot.sourceUrl !== "string" ||
    typeof snapshot.reportingPeriod !== "string" ||
    cycleYear == null ||
    totalRaised == null ||
    totalSpent == null
  ) {
    return null;
  }
  return {
    sourceCheckedAt: typeof snapshot.sourceCheckedAt === "string" ? snapshot.sourceCheckedAt : null,
    sourceKind: snapshot.sourceKind,
    sourceName: snapshot.sourceName,
    sourceUrl: snapshot.sourceUrl,
    cycleYear,
    totalRaised,
    totalSpent,
    cashOnHand: asFiniteNumber(snapshot.cashOnHand),
    reportingPeriod: snapshot.reportingPeriod,
    periodStart: typeof snapshot.periodStart === "string" ? snapshot.periodStart : null,
    periodEnd: typeof snapshot.periodEnd === "string" ? snapshot.periodEnd : null,
  };
}

function asCycleRecord(value: unknown): CampaignFinanceCycleRecord | null {
  const cycle = asFinanceRawData(value);
  const cycleYear = asFiniteNumber(cycle?.cycleYear);
  const totalRaised = asFiniteNumber(cycle?.totalRaised);
  const totalSpent = asFiniteNumber(cycle?.totalSpent);
  if (
    cycleYear == null ||
    totalRaised == null ||
    totalSpent == null ||
    typeof cycle?.displayLabel !== "string" ||
    typeof cycle.reportingPeriod !== "string"
  ) {
    return null;
  }
  return {
    cycleYear,
    displayLabel: cycle.displayLabel,
    label: typeof cycle.label === "string" ? cycle.label : `${cycle.displayLabel} totals`,
    reportingPeriod: cycle.reportingPeriod,
    periodEnd: typeof cycle.periodEnd === "string" ? cycle.periodEnd : "",
    totalRaised,
    totalSpent,
    cashOnHand: asFiniteNumber(cycle.cashOnHand),
    sourceName: typeof cycle.sourceName === "string" ? cycle.sourceName : "Campaign finance source",
    sourceUrl: typeof cycle.sourceUrl === "string" ? cycle.sourceUrl : null,
    isCurrentCycle: cycle.isCurrentCycle === true,
  };
}

function asAllReportedTotals(value: unknown): CampaignFinanceAllReportedTotals | null {
  const aggregate = asFinanceRawData(value);
  const totalRaised = asFiniteNumber(aggregate?.totalRaised);
  const totalSpent = asFiniteNumber(aggregate?.totalSpent);
  const cycleCount = asFiniteNumber(aggregate?.cycleCount);
  if (
    typeof aggregate?.label !== "string" ||
    typeof aggregate.reportingPeriod !== "string" ||
    typeof aggregate.sourceName !== "string" ||
    totalRaised == null ||
    totalSpent == null ||
    cycleCount == null
  ) {
    return null;
  }
  return {
    label: aggregate.label,
    reportingPeriod: aggregate.reportingPeriod,
    totalRaised,
    totalSpent,
    cycleCount,
    sourceName: aggregate.sourceName,
    sourceUrl: typeof aggregate.sourceUrl === "string" ? aggregate.sourceUrl : null,
    aggregationMethod: typeof aggregate.aggregationMethod === "string" ? aggregate.aggregationMethod : null,
  };
}

function isContributorAttribution(value: unknown): value is CampaignFinanceContributorAttribution {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const attribution = value as Partial<CampaignFinanceContributorAttribution>;
  return Boolean(
    attribution.contributorName &&
      attribution.headline &&
      attribution.summary &&
      attribution.caveat &&
      ["verified", "timeline", "partial", "reported", "association"].includes(attribution.resolution ?? "") &&
      Array.isArray(attribution.relationships) &&
      attribution.relationships.length,
  );
}

async function getLinkedFinanceCandidateId(entityType: "candidate" | "official", entityId: string) {
  if (entityType === "candidate") return entityId;
  const official = await prisma.official.findUnique({
    where: { id: entityId },
    select: { fullName: true },
  });
  if (!official) return null;
  const candidates = await prisma.candidate.findMany({
    where: {
      fullName: { equals: official.fullName, mode: "insensitive" },
      OR: [
        { campaignFinanceFilings: { some: {} } },
        { campaignFinanceSummaries: { some: {} } },
      ],
    },
    select: {
      id: true,
      _count: {
        select: {
          campaignFinanceFilings: true,
          campaignFinanceSummaries: true,
        },
      },
    },
    take: 3,
  });
  return candidates
    .slice()
    .sort(
      (left, right) =>
        right._count.campaignFinanceFilings +
        right._count.campaignFinanceSummaries -
        (left._count.campaignFinanceFilings + left._count.campaignFinanceSummaries),
    )
    .at(0)?.id ?? null;
}

async function getDatabaseCampaignFinanceSourceCard(entityType: "candidate" | "official", entityId: string): Promise<CampaignFinanceSourceCardData> {
  const civicEntityType = entityType === "candidate" ? CivicEntityType.CANDIDATE : CivicEntityType.OFFICIAL;
  const financeCandidateId = await getLinkedFinanceCandidateId(entityType, entityId);
  const [attributions, disclosureAttributions, filingCount, latestFiling, filings, documents, fundingBreakdown] = await Promise.all([
    prisma.sourceAttribution.findMany({
      where: {
        entityType: civicEntityType,
        entityId,
        fieldName: "campaign_finance",
      },
      orderBy: [{ lastImportedAt: "desc" }, { updatedAt: "desc" }],
      take: 10,
    }),
    prisma.sourceAttribution.findMany({
      where: {
        entityType: civicEntityType,
        entityId,
        fieldName: "financial_disclosure",
      },
      orderBy: [{ lastImportedAt: "desc" }, { updatedAt: "desc" }],
      take: 10,
    }),
    financeCandidateId ? prisma.campaignFinanceFiling.count({ where: { candidateId: financeCandidateId } }) : Promise.resolve(0),
    financeCandidateId
      ? prisma.campaignFinanceFiling.findFirst({
          where: { candidateId: financeCandidateId },
          orderBy: [{ filedAt: "desc" }, { updatedAt: "desc" }],
          include: { source: { select: { name: true, url: true, lastCheckedAt: true } } },
        })
      : Promise.resolve(null),
    financeCandidateId
      ? prisma.campaignFinanceFiling.findMany({
          where: { candidateId: financeCandidateId },
          orderBy: [{ filedAt: "desc" }, { updatedAt: "desc" }],
          take: 50,
          include: { source: { select: { name: true } } },
        })
      : Promise.resolve([]),
    financeCandidateId
      ? prisma.civicDocument.findMany({
          where: {
            documentType: "CAMPAIGN_FINANCE_FILING",
            relatedEntityType: "CANDIDATE",
            relatedEntityId: financeCandidateId,
          },
          orderBy: { createdAt: "desc" },
          take: 8,
          include: {
            extractionRuns: { orderBy: { startedAt: "desc" }, take: 1 },
          },
        })
      : Promise.resolve([]),
    financeCandidateId
      ? getCandidateFundingBreakdown(financeCandidateId, { reportIdPrefix: "reviewed-top-contributors:" })
      : Promise.resolve(null),
  ]);
  const attribution =
    attributions
      .slice()
      .sort((left, right) => {
        const totalsDelta = Number(Boolean((right.metadata as FinanceAttributionMetadata | null)?.cycleTotalsAvailable)) - Number(Boolean((left.metadata as FinanceAttributionMetadata | null)?.cycleTotalsAvailable));
        if (totalsDelta !== 0) return totalsDelta;
        const reviewDelta = financeReviewRank(right.reviewStatus) - financeReviewRank(left.reviewStatus);
        if (reviewDelta !== 0) return reviewDelta;
        const metadataDelta = financeMetadataScore(right.metadata) - financeMetadataScore(left.metadata);
        if (metadataDelta !== 0) return metadataDelta;
        return (right.lastImportedAt?.getTime() ?? 0) - (left.lastImportedAt?.getTime() ?? 0);
      })
      .at(0) ?? null;
  const metadata = (attribution?.metadata ?? {}) as FinanceAttributionMetadata;
  const allMetadata = attributions.map((row) => (row.metadata ?? {}) as FinanceAttributionMetadata);
  const financialSnapshot =
    asFinancialSnapshot(metadata.financialSnapshot) ??
    allMetadata.map((entry) => asFinancialSnapshot(entry.financialSnapshot)).find(Boolean) ??
    null;
  const metadataFilings = allMetadata
    .flatMap((entry) => (Array.isArray(entry.filingSummaries) ? entry.filingSummaries : []))
        .map((filing) => ({
          name: filing.name ?? "Campaign finance filing",
          filedAt: filing.filedAt ?? null,
          url: filing.url ?? attribution?.sourceUrl ?? null,
        }))
        .filter((filing) => filing.name);
  const parsedFilings = filings.map((filing) => {
    const rawData = asFinanceRawData(filing.rawData);
    return {
      name: typeof rawData?.filingName === "string" ? rawData.filingName : filing.filingType.replaceAll("_", " "),
      filedAt: filing.filedAt?.toISOString() ?? null,
      url: filing.filingUrl,
    };
  });
  const filingCycleHistory = filings
    .slice()
    .sort((left, right) => {
      const kindRank = (value: unknown) =>
        asFinanceRawData(value)?.recordKind === "reviewed_cycle_aggregate" ? 2 : 1;
      const kindDelta = kindRank(right.rawData) - kindRank(left.rawData);
      if (kindDelta !== 0) return kindDelta;
      return (right.periodEnd?.getTime() ?? 0) - (left.periodEnd?.getTime() ?? 0);
    })
    .flatMap((filing): CampaignFinanceCycleRecord[] => {
      const rawData = asFinanceRawData(filing.rawData);
      const cycleYear = asFiniteNumber(rawData?.cycleYear);
      const totalRaised = asFiniteNumber(filing.amountRaised);
      const totalSpent = asFiniteNumber(filing.amountSpent);
      if (
        !rawData ||
        !["reviewed_cycle_aggregate", "statewide_cycle_aggregate"].includes(String(rawData?.recordKind ?? "")) ||
        cycleYear == null ||
        totalRaised == null ||
        totalSpent == null ||
        !filing.periodEnd
      ) {
        return [];
      }
      return [{
        cycleYear,
        displayLabel:
          typeof rawData.cycleDisplayLabel === "string"
            ? rawData.cycleDisplayLabel
            : typeof rawData.filingName === "string"
              ? rawData.filingName.replace(/\s+totals.*$/i, "")
              : `${cycleYear} cycle`,
        label: typeof rawData.filingName === "string" ? rawData.filingName : `${cycleYear} cycle totals`,
        reportingPeriod: typeof rawData.reportingPeriod === "string" ? rawData.reportingPeriod : `${cycleYear - 1}-${cycleYear} election cycle`,
        periodEnd: filing.periodEnd.toISOString(),
        totalRaised,
        totalSpent,
        cashOnHand: asFiniteNumber(rawData.cashOnHand),
        sourceName: filing.source?.name ?? attribution?.sourceName ?? "Campaign finance source",
        sourceUrl: filing.filingUrl,
        isCurrentCycle: rawData.isCurrentCycle === true,
      }];
    })
    .sort((left, right) => right.cycleYear - left.cycleYear);
  const metadataCycleHistory = allMetadata
    .flatMap((entry) => (Array.isArray(entry.cycleHistory) ? entry.cycleHistory : []))
    .map(asCycleRecord)
    .filter((cycle): cycle is CampaignFinanceCycleRecord => Boolean(cycle));
  const cycleHistory = (() => {
    const cycles = new Map<number, CampaignFinanceCycleRecord>();
    for (const cycle of [...filingCycleHistory, ...metadataCycleHistory]) {
      if (!cycles.has(cycle.cycleYear)) cycles.set(cycle.cycleYear, cycle);
    }
    return [...cycles.values()].sort((left, right) => right.cycleYear - left.cycleYear);
  })();
  const allReportedFiling =
    filings.find((filing) => asFinanceRawData(filing.rawData)?.recordKind === "reviewed_all_reported_aggregate") ??
    filings.find((filing) => asFinanceRawData(filing.rawData)?.recordKind === "statewide_all_reported_aggregate");
  const allReportedRawData = asFinanceRawData(allReportedFiling?.rawData);
  const allReportedRaised = asFiniteNumber(allReportedFiling?.amountRaised);
  const allReportedSpent = asFiniteNumber(allReportedFiling?.amountSpent);
  const filingAllReportedTotals: CampaignFinanceAllReportedTotals | null =
    allReportedFiling && allReportedRaised != null && allReportedSpent != null
      ? {
          label: typeof allReportedRawData?.filingName === "string" ? allReportedRawData.filingName : "All reported campaign activity",
          reportingPeriod: typeof allReportedRawData?.reportingPeriod === "string" ? allReportedRawData.reportingPeriod : "All available reporting periods",
          totalRaised: allReportedRaised,
          totalSpent: allReportedSpent,
          cycleCount: asFiniteNumber(allReportedRawData?.cycleCount) ?? cycleHistory.length,
          sourceName: allReportedFiling.source?.name ?? attribution?.sourceName ?? "Campaign finance source",
          sourceUrl: allReportedFiling.filingUrl,
          aggregationMethod: typeof allReportedRawData?.aggregationMethod === "string" ? allReportedRawData.aggregationMethod : null,
        }
      : null;
  const allReportedTotals =
    filingAllReportedTotals ??
    asAllReportedTotals(metadata.allReportedTotals) ??
    allMetadata.map((entry) => asAllReportedTotals(entry.allReportedTotals)).find(Boolean) ??
    null;
  const allReportedFundingBreakdown =
    financeCandidateId && allReportedTotals
      ? await getCandidateFundingBreakdown(financeCandidateId, {
          reportIdPrefix: "reviewed-all-reported-top-contributors:",
          totalRaised: allReportedTotals.totalRaised,
          totalSpent: allReportedTotals.totalSpent,
          cashOnHand: null,
          reportingPeriod: allReportedTotals.reportingPeriod,
          coverageLabel: "all-reported contributions",
        })
      : null;
  const documentFilings = documents.map((document) => ({
    name: document.title,
    filedAt: null,
    url: document.sourceUrl,
  }));
  const metadataLinks = allMetadata
    .flatMap((entry) => (Array.isArray(entry.sourceLinks) ? entry.sourceLinks : []))
        .filter((link): link is { label: string; url: string; note?: string | null } => Boolean(link?.label && link?.url))
        .map((link) => ({ label: link.label, url: link.url, note: link.note ?? null }));
  const rawSourceLinks: Array<{ label: string; url: string; note: string | null } | null> = [
    attribution?.sourceUrl ? { label: attribution.sourceName, url: attribution.sourceUrl, note: "Official campaign finance source" } : null,
    latestFiling?.filingUrl ? { label: "Latest parsed filing", url: latestFiling.filingUrl, note: null } : null,
    ...metadataLinks,
  ];
  const sourceLinks = rawSourceLinks.filter((link): link is { label: string; url: string; note: string | null } => Boolean(link?.url));
  const dedupedLinks = [...new Map(sourceLinks.map((link) => [link.url, link])).values()];
  const latestFilingRawData =
    latestFiling?.rawData && typeof latestFiling.rawData === "object" && !Array.isArray(latestFiling.rawData)
      ? (latestFiling.rawData as Record<string, unknown>)
      : null;
  const currentCycleRecord = cycleHistory.find((cycle) => cycle.isCurrentCycle) ?? cycleHistory.at(0) ?? null;
  const publishedContributorBreakdown =
    allReportedFundingBreakdown?.hasDetailedContributions ? allReportedFundingBreakdown : fundingBreakdown;
  const contributorAttributions = [
    ...new Map(
      allMetadata
        .flatMap((entry) => (Array.isArray(entry.contributorAttributions) ? entry.contributorAttributions : []))
        .filter(isContributorAttribution)
        .map((entry) => [entry.contributorName.toLowerCase(), entry]),
    ).values(),
  ];
  const disclosureAttribution =
    disclosureAttributions
      .slice()
      .sort((left, right) => {
        const reviewDelta = financeReviewRank(right.reviewStatus) - financeReviewRank(left.reviewStatus);
        if (reviewDelta !== 0) return reviewDelta;
        return (right.lastImportedAt?.getTime() ?? 0) - (left.lastImportedAt?.getTime() ?? 0);
      })
      .at(0) ?? null;
  const disclosureMetadata = (disclosureAttribution?.metadata ?? {}) as DisclosureAttributionMetadata;
  const disclosureFilings = dedupeFilings(
    (Array.isArray(disclosureMetadata.filingSummaries) ? disclosureMetadata.filingSummaries : [])
      .map((filing) => ({
        name: filing.name ?? "Personal financial disclosure",
        filedAt: filing.filedAt ?? null,
        url: filing.url ?? disclosureAttribution?.sourceUrl ?? null,
      }))
      .filter((filing) => filing.name),
  );

  return {
    sourceName: attribution?.sourceName ?? latestFiling?.source?.name ?? null,
    sourceUrl: attribution?.sourceUrl ?? latestFiling?.filingUrl ?? latestFiling?.source?.url ?? null,
    filingStatus: currentCycleRecord?.label ?? (latestFiling
      ? typeof latestFilingRawData?.filingName === "string"
        ? latestFilingRawData.filingName
        : latestFiling.filingType.replaceAll("_", " ")
      : metadataFilings.length || documentFilings.length
        ? "Filing references stored"
        : attribution
          ? "Source link stored; filing extraction pending"
          : null),
    reviewStatus: attribution?.reviewStatus ?? null,
    // Provider checks include failed requests and other entities in a rotating
    // shard. Only this snapshot's retrieval metadata can date its totals.
    lastCheckedAt: financialSnapshot?.sourceCheckedAt ?? null,
    filingCount: dedupeFilings(parsedFilings).length,
    filingSummaries: metadataFilings.length ? dedupeFilings(metadataFilings) : parsedFilings.length ? dedupeFilings(parsedFilings) : dedupeFilings(documentFilings),
    sourceLinks: dedupedLinks,
    financeSourceCount: attributions.length,
    financeFilingCount: dedupeFilings(parsedFilings).length,
    financeDocumentCount: documents.length,
    pendingCount: attributions.filter((row) => row.reviewStatus === "pending_review").length,
    approvedCount: attributions.filter((row) => row.reviewStatus === "approved" || row.reviewStatus === "verified").length,
    fundingBreakdown,
    financialSnapshot,
    allReportedFundingBreakdown,
    contributorAttributions,
    cycleHistory,
    allReportedTotals,
    personalFinancialDisclosure: {
      sourceName: disclosureAttribution?.sourceName ?? null,
      sourceUrl: disclosureAttribution?.sourceUrl ?? null,
      status: disclosureMetadata.coverageStatus ?? (disclosureAttribution ? "source_registered" : null),
      applicability: disclosureMetadata.applicability ?? null,
      reviewStatus: disclosureAttribution?.reviewStatus ?? null,
      lastCheckedAt: disclosureAttribution?.lastImportedAt?.toISOString() ?? null,
      filingSummaries: disclosureFilings,
      note: disclosureMetadata.note ?? null,
    },
    campaignReportedSummary: metadata.campaignReportedSummary ?? allMetadata.find((entry) => entry.campaignReportedSummary)?.campaignReportedSummary ?? null,
    donorExtractionStatus: publishedContributorBreakdown?.hasDetailedContributions
      ? publishedContributorBreakdown.sourceCoverageNote
      : metadata.donorExtractionStatus ?? allMetadata.find((entry) => entry.donorExtractionStatus)?.donorExtractionStatus ?? publishedContributorBreakdown?.sourceCoverageNote ?? "Classification incomplete; source-backed filing summaries remain available.",
  };
}


// Older releases and database filings may contain a Nevada aggregate for a
// namesake in a federal race. Filter every presentation path, including old
// cycle totals, while preserving the separate disclosure records.
function fecUrl(url: string | null) {
  return Boolean(url && /^https:\/\/(?:www\.|api\.open\.)?fec\.gov\//i.test(url));
}

function restrictCampaignSources(data: CampaignFinanceSourceCardData, office: string): CampaignFinanceSourceCardData {
  if (isUniversityPresident(office)) return {
    ...data, sourceUrl: null, sourceName: null, sourceLinks: [], financeSourceCount: 0,
    financialSnapshot: null, lastCheckedAt: null, filingStatus: null, reviewStatus: null,
    filingSummaries: [], filingCount: 0, financeFilingCount: 0, financeDocumentCount: 0,
    pendingCount: 0, approvedCount: 0, cycleHistory: [], allReportedTotals: null,
    fundingBreakdown: null, allReportedFundingBreakdown: null, contributorAttributions: [],
    campaignReportedSummary: null, donorExtractionStatus: "No campaign has been established for this office.",
    personalFinancialDisclosure: { sourceName: null, sourceUrl: null, status: null, applicability: null,
      reviewStatus: null, lastCheckedAt: null, filingSummaries: [], note: null },
  };
  const snapshot = data.financialSnapshot?.sourceKind === "fec" && fecUrl(data.financialSnapshot.sourceUrl)
    ? data.financialSnapshot : null;
  const sourceLinks = data.sourceLinks.filter(link => fecUrl(link.url));
  const filingSummaries = data.filingSummaries.filter(filing => fecUrl(filing.url));
  return {
    ...data,
    sourceName: "Federal Election Commission",
    sourceUrl: fecUrl(data.sourceUrl) ? data.sourceUrl : snapshot?.sourceUrl ?? "https://www.fec.gov/data/candidates/",
    financialSnapshot: snapshot,
    lastCheckedAt: snapshot?.sourceCheckedAt ?? null,
    filingStatus: snapshot?.reportingPeriod ?? "Federal totals unavailable",
    reviewStatus: snapshot ? data.reviewStatus : "pending_review",
    sourceLinks, financeSourceCount: sourceLinks.length,
    filingSummaries, filingCount: filingSummaries.length, financeFilingCount: filingSummaries.length,
    pendingCount: snapshot ? 0 : 1, approvedCount: snapshot ? data.approvedCount : 0,
    cycleHistory: data.cycleHistory.filter(cycle => fecUrl(cycle.sourceUrl)),
    allReportedTotals: fecUrl(data.allReportedTotals?.sourceUrl ?? null) ? data.allReportedTotals : null,
    // Legacy contributor breakdowns carry no source URL or race identifier.
    fundingBreakdown: null, allReportedFundingBreakdown: null, contributorAttributions: [],
    campaignReportedSummary: snapshot ? "Federal campaign totals for " + snapshot.reportingPeriod + "."
      : "No matched FEC totals are available for this race.",
    donorExtractionStatus: "Contributor details require a verified federal campaign filing.",
  };
}

export function campaignFinanceCardFromCoverage(value: unknown, entityType: "candidate" | "official", entityId: string): CampaignFinanceSourceCardData | null {
  const file = asFinanceRawData(value);
  if (!Array.isArray(file?.records)) return null;
  const record = file.records.find((item: unknown) => {
    const row = asFinanceRawData(item);
    return row?.entityType === entityType && row?.entityId === entityId;
  });
  const row = asFinanceRawData(record);
  const campaign = asFinanceRawData(row?.campaignFinance);
  const disclosure = asFinanceRawData(row?.personalFinancialDisclosure);
  if (!campaign || typeof campaign.primarySourceUrl !== "string") return null;
  const snapshot = asFinancialSnapshot(campaign.snapshot);
  const sourceName = typeof campaign.primarySourceName === "string" ? campaign.primarySourceName : "Campaign finance source";
  const reviewStatus = snapshot?.sourceKind === "fec" && campaign.status === "verified_totals" ? "verified" : snapshot ? "imported" : "pending_review";
  const cycleHistory = Array.isArray(campaign.cycleHistory) ? campaign.cycleHistory.map(asCycleRecord).filter((cycle): cycle is CampaignFinanceCycleRecord => cycle !== null) : [];
  const sourceLinks = [{ label: sourceName, url: campaign.primarySourceUrl, note: "Official campaign-finance source" }];
  if (typeof campaign.aggregateSourceUrl === "string") sourceLinks.push({ label: "Transparency USA Nevada aggregate", url: campaign.aggregateSourceUrl, note: "Derived aggregate; official filings remain linked separately" });
  const filingSummaries = Array.isArray(disclosure?.filings) ? disclosure.filings.flatMap((value: unknown) => {
    const filing = asFinanceRawData(value);
    return typeof filing?.name === "string" && typeof filing.url === "string" ? [{ name: filing.name, url: filing.url, filedAt: typeof filing.filedAt === "string" ? filing.filedAt : null }] : [];
  }) : [];
  const data: CampaignFinanceSourceCardData = {
    coverageSnapshot: true,
    sourceName, sourceUrl: campaign.primarySourceUrl, filingStatus: snapshot ? snapshot.reportingPeriod : "Source registered; totals not yet available", reviewStatus,
    lastCheckedAt: snapshot?.sourceCheckedAt ?? null,
    // Aggregate snapshots are not individual filing documents or approved contributor records.
    filingCount: 0, filingSummaries: [], sourceLinks, financeSourceCount: sourceLinks.length, financeFilingCount: 0, financeDocumentCount: 0,
    pendingCount: snapshot ? 0 : 1, approvedCount: reviewStatus === "verified" ? 1 : 0,
    fundingBreakdown: null, financialSnapshot: snapshot, allReportedFundingBreakdown: null, contributorAttributions: [], cycleHistory,
    allReportedTotals: asAllReportedTotals(campaign.allReportedTotals),
    personalFinancialDisclosure: { sourceName: typeof disclosure?.sourceName === "string" ? disclosure.sourceName : null, sourceUrl: typeof disclosure?.sourceUrl === "string" ? disclosure.sourceUrl : null, status: typeof disclosure?.status === "string" ? disclosure.status : null, applicability: typeof disclosure?.applicability === "string" ? disclosure.applicability : null, reviewStatus: "pending_review", lastCheckedAt: null, filingSummaries, note: typeof disclosure?.note === "string" ? disclosure.note : null },
    campaignReportedSummary: snapshot ? `Cached source-backed campaign totals for ${snapshot.reportingPeriod}.` : "No monetary total is inferred from a registered source or an empty search result.",
    donorExtractionStatus: snapshot ? "Aggregate totals are available from the last published collection. Reviewed contributor details require the finance database." : "Source registration does not establish campaign totals or contributor details.",
  };
  const office = String(row?.office ?? "");
  return campaign.primarySourceId === "fec-open-api-nevada" || isFederalOffice(office) || isUniversityPresident(office)
    ? restrictCampaignSources(data, office) : data;
}

export function applyFinanceSourceHealth(data: CampaignFinanceSourceCardData, coverage: unknown): CampaignFinanceSourceCardData {
  const health = asFinanceRawData(coverage)?.sourceHealth;
  if (!data.financialSnapshot) return data;
  const snapshot = data.financialSnapshot;
  // Missing observations are normal for a rotating shard. They cannot upgrade
  // an undated retained record, nor prove that its particular URL was blocked.
  const status = financialSourceFreshness(health, snapshot.sourceUrl, snapshot.sourceCheckedAt)
    ?? (!snapshot.sourceCheckedAt ? {
      retrievedAt: null,
      note: "Source retrieval date unknown. Saved totals have not been verified current.",
    } : null);
  if (!status) return data;
  const safePeriod = status.retrievedAt ? (value: string) => value : withoutUnverifiedRetrievalDate;
  const cycleHistory = data.cycleHistory.map(cycle => {
    const observation = cycle.sourceUrl ? financialSourceFreshness(health, cycle.sourceUrl) : null;
    return observation && !observation.retrievedAt ? { ...cycle, reportingPeriod: withoutUnverifiedRetrievalDate(cycle.reportingPeriod) } : cycle;
  });
  const allObservation = data.allReportedTotals?.sourceUrl ? financialSourceFreshness(health, data.allReportedTotals.sourceUrl) : null;
  return {
    ...data, freshnessNote: status.note, lastCheckedAt: status.retrievedAt,
    financialSnapshot: { ...snapshot, sourceCheckedAt: status.retrievedAt, reportingPeriod: safePeriod(snapshot.reportingPeriod) },
    filingStatus: data.filingStatus && safePeriod(data.filingStatus),
    campaignReportedSummary: data.campaignReportedSummary && safePeriod(data.campaignReportedSummary),
    cycleHistory,
    allReportedTotals: data.allReportedTotals && allObservation && !allObservation.retrievedAt
      ? { ...data.allReportedTotals, reportingPeriod: withoutUnverifiedRetrievalDate(data.allReportedTotals.reportingPeriod) } : data.allReportedTotals,
  };
}

const readFinanceCoverage = cache(async (): Promise<unknown> => {
  try { return JSON.parse(await readFile(path.join(process.cwd(), "data", "generated", "nevada-financial-coverage.json"), "utf8")); }
  catch { return null; }
});

export async function getCampaignFinanceSourceCard(
  entityType: "candidate" | "official", entityId: string, official?: OfficeIdentity,
): Promise<CampaignFinanceSourceCardData> {
  const coveragePromise = readFinanceCoverage();
  async function fromDatabase() {
    const data = await getDatabaseCampaignFinanceSourceCard(entityType, entityId);
    const coverage = await coveragePromise;
    const records = asFinanceRawData(coverage)?.records;
    const profile = Array.isArray(records) && records.find(row => row?.entityType === entityType && row.entityId === entityId);
    const office = official?.officeTitle || profile?.office || "";
    const restrictSources = isUniversityPresident(office) || isFederalOffice(office) || isFederalOffice(profile?.office ?? "") ||
      profile?.campaignFinance?.primarySourceId === "fec-open-api-nevada" || fecUrl(data.sourceUrl);
    return applyFinanceSourceHealth(restrictSources ? restrictCampaignSources(data, office) : data, coverage);
  }
  // Generated directory IDs are not Prisma profile IDs. Resolve against the
  // published official inventory even when the database returns an empty card.
  if (entityType === "official" && official?.id === entityId && entityId.startsWith("current-official-")) {
    const coverage = await coveragePromise;
    const records = asFinanceRawData(coverage)?.records;
    const key = Array.isArray(records) && resolveFinanceOfficialId(records, official);
    const saved = key && campaignFinanceCardFromCoverage(coverage, entityType, key);
    if (saved) return applyFinanceSourceHealth(saved, coverage);
    return fromDatabase();
  }
  try { return await fromDatabase(); }
  catch (error) {
    let fallback: CampaignFinanceSourceCardData | null = null;
    try {
      const cached = await coveragePromise;
      fallback = campaignFinanceCardFromCoverage(cached, entityType, entityId);
    } catch { /* Missing or invalid cache cannot become a fabricated finance record. */ }
    if (fallback) return applyFinanceSourceHealth(fallback, await coveragePromise);
    throw error;
  }
}
