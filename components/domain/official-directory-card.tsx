import { ArrowUpRight } from "lucide-react";

import { CivicAvatar } from "@/components/domain/civic-avatar";
import { DirectoryChip, DirectoryFollow, DirectoryTile, directoryLink, directoryMeta } from "@/components/domain/directory-tile";
import { getCivicJurisdictionTag } from "@/lib/civic/jurisdiction-context";
import type { OfficialProfileSummary } from "@/types/domain";

type OfficialDirectoryCardProps = {
  official: OfficialProfileSummary;
  returnPath?: string;
};

export function OfficialDirectoryCard({ official, returnPath = "/officials" }: OfficialDirectoryCardProps) {
  const isImported = Boolean(official.sourceLabel);
  const bio = official.bio?.replace(/\s+/g, " ").trim();
  const jurisdiction = getCivicJurisdictionTag({ jurisdictionName: official.jurisdictionName });

  return (
    <DirectoryTile
      title={official.name}
      subtitle={[official.officeTitle, jurisdiction].filter(Boolean).join(" · ")}
      icon={<CivicAvatar name={official.name} imageUrl={official.profileImageUrl} entityType="official" size="md" verified />}
      href={"/officials/" + official.id}
      label="Open profile"
      favorite={{ targetType: "official", targetId: official.id, visibleLabel: "Save" }}
      actions={
        <>
          {official.viewerCanFollow && official.claimedByUserId ? (
            <DirectoryFollow targetUserId={official.claimedByUserId} returnPath={returnPath} isFollowing={Boolean(official.viewerIsFollowing)} />
          ) : null}
          {official.websiteUrl ? (
            <a className={directoryLink} href={official.websiteUrl} target="_blank" rel="noreferrer">
              Official site <ArrowUpRight size={15} aria-hidden />
            </a>
          ) : null}
        </>
      }
    >
      <div className={directoryMeta}>
        <DirectoryChip>Official</DirectoryChip>
        {official.party ? <DirectoryChip>{official.party}</DirectoryChip> : null}
        {!isImported && official.truthScore?.media ? <DirectoryChip>Truth {official.truthScore.media}</DirectoryChip> : null}
        {!isImported && official.followThroughScore ? <DirectoryChip>Follow-through {official.followThroughScore}</DirectoryChip> : null}
        {!isImported ? <span>{official.followerCount.toLocaleString()} followers</span> : null}
      </div>
      <p className="text-[var(--dd-muted)]">
        {bio ? (bio.length > 220 ? bio.slice(0, 219).trimEnd() + "…" : bio) : "A reviewed biography is pending."}
      </p>
      {official.sourceLabel ? <p className="text-xs font-semibold text-[var(--dd-teal)]">Official source · {official.sourceLabel}</p> : null}
    </DirectoryTile>
  );
}
