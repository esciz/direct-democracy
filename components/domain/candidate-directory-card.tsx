import { ArrowUpRight, Check, Minus } from "lucide-react";

import { CivicAvatar } from "@/components/domain/civic-avatar";
import { DirectoryChip, DirectoryFollow, DirectoryTile, directoryLink, directoryMeta } from "@/components/domain/directory-tile";
import { getCivicJurisdictionTag } from "@/lib/civic/jurisdiction-context";
import type { PublicProfileSummary } from "@/types/domain";

export type CandidateDataCoverage = {
  hasBio: boolean;
  hasFinance: boolean;
  hasIssues: boolean;
  hasNews: boolean;
  completenessScore: number;
};

type CandidateDirectoryCardProps = {
  candidate: PublicProfileSummary;
  dataCoverage?: CandidateDataCoverage;
  returnPath?: string;
};

function clipSummary(value: string, maxLength = 220) {
  const normalized = value.replace(/\s+/g, " ").trim();
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength - 1).trimEnd()}...` : normalized;
}

export function CandidateDirectoryCard({ candidate, dataCoverage, returnPath = "/candidates" }: CandidateDirectoryCardProps) {
  const imported = candidate.importedCandidate;
  const officeLabel = imported?.officeTitle ?? "Office needs review";
  const raceLabel = imported?.electionTitle ?? candidate.jurisdictionName;
  const reviewedKnowledgeBio = imported?.knowledgeEnrichments?.find((entry) => entry.aboutSummary)?.aboutSummary ?? null;
  const bioSummary = dataCoverage?.hasBio ? reviewedKnowledgeBio ?? imported?.websiteEnrichment?.shortBio ?? candidate.bio : null;
  const coverageItems = dataCoverage
    ? [
        { label: "Bio", available: dataCoverage.hasBio },
        { label: "Finance", available: dataCoverage.hasFinance },
        { label: "Positions", available: dataCoverage.hasIssues },
        { label: "News", available: dataCoverage.hasNews },
      ]
    : [];

  const jurisdiction = getCivicJurisdictionTag({ jurisdictionName: candidate.jurisdictionName });
  const source = candidate.sourceUrl ?? imported?.sourceUrl;
  return (
    <DirectoryTile
      title={candidate.name}
      subtitle={imported ? officeLabel + " · " + raceLabel : jurisdiction}
      icon={<CivicAvatar name={candidate.name} imageUrl={candidate.profileImageUrl} entityType="candidate" size="md" verified={Boolean(candidate.isClaimed)} />}
      href={"/candidates/" + candidate.id}
      label="Open profile"
      favorite={{ targetType: "candidate", targetId: candidate.id, visibleLabel: "Save" }}
      actions={
        <>
          {!candidate.isImported && candidate.viewerCanFollow && candidate.claimedByUserId ? (
            <DirectoryFollow targetUserId={candidate.claimedByUserId} returnPath={returnPath} isFollowing={Boolean(candidate.viewerIsFollowing)} />
          ) : null}
          {source ? (
            <a className={directoryLink} href={source} target="_blank" rel="noreferrer">
              Source <ArrowUpRight size={15} aria-hidden />
            </a>
          ) : null}
        </>
      }
    >
      <div className={directoryMeta}>
        <DirectoryChip>Candidate</DirectoryChip>
        {candidate.partyText ? <DirectoryChip>{candidate.partyText}</DirectoryChip> : null}
        {candidate.isImported ? <DirectoryChip>Filing source</DirectoryChip> : null}
        {imported ? (
          <span>{imported.districtName ?? "District not listed"} · {jurisdiction}</span>
        ) : typeof candidate.followerCount === "number" ? <span>{candidate.followerCount.toLocaleString()} followers</span> : null}
      </div>
      {imported ? (
        <p className="text-[var(--dd-muted)]">{bioSummary ? clipSummary(bioSummary) : "This filing has no reviewed biography yet."}</p>
      ) : null}
      {dataCoverage ? (
        <div className="dd-panel-muted space-y-2 rounded-xl p-3 text-xs leading-5">
          <div className="flex flex-wrap items-center justify-between gap-1 font-semibold">
            <span>Voter information</span>
            <span className="tabular-nums text-[var(--dd-blue)]">{dataCoverage.completenessScore}% sourced</span>
          </div>
          <ul className="flex flex-wrap gap-x-3 gap-y-1">
            {coverageItems.map(({ label, available }) => (
              <li key={label} className="inline-flex items-center gap-1">
                {available ? <Check size={14} aria-hidden className="text-[var(--dd-teal)]" /> : <Minus size={14} aria-hidden />}
                {label} <span className="text-[var(--dd-muted)]">{available ? "available" : "needed"}</span>
              </li>
            ))}
          </ul>
          <p className="text-[var(--dd-muted)]">
            Filing · {imported?.filingStatus ?? imported?.candidateStatus ?? "Status pending"}<br />
            Source · {imported?.sourceLabel ?? candidate.sourceLabel ?? "Source review needed"}
          </p>
        </div>
      ) : null}
    </DirectoryTile>
  );
}
