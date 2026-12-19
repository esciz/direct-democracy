import { CivicAvatar } from "@/components/domain/civic-avatar";
import { DirectoryChip, DirectoryFollow, DirectoryTile, directoryMeta } from "@/components/domain/directory-tile";
import { getRoleLabel } from "@/lib/auth/roles";
import type { PublicCitizenDirectorySummary } from "@/types/domain";

type PeopleDirectoryCardProps = {
  citizen: PublicCitizenDirectorySummary;
  returnPath?: string;
};

export function PeopleDirectoryCard({ citizen, returnPath = "/people" }: PeopleDirectoryCardProps) {
  return (
    <DirectoryTile
      title={citizen.name}
      subtitle={"@" + citizen.username + " · " + getRoleLabel(citizen.role)}
      icon={<CivicAvatar name={citizen.name} size="md" imageUrl={citizen.profileImageUrl} entityType="citizen" verified />}
      href={"/citizens/" + citizen.id}
      label="Open profile"
      favorite={{ targetType: "person", targetId: citizen.id }}
      actions={citizen.viewerCanFollow ? (
        <DirectoryFollow targetUserId={citizen.id} returnPath={returnPath} isFollowing={citizen.viewerIsFollowing} />
      ) : null}
    >
      <div className={directoryMeta}>
        <DirectoryChip>Civic credibility · {citizen.civicCredibility.label}</DirectoryChip>
        <DirectoryChip>Trust · {citizen.trustSignal.label}</DirectoryChip>
        <span className="font-medium">{citizen.followerCount.toLocaleString()} {citizen.followerCount === 1 ? "follower" : "followers"}</span>
      </div>
      {citizen.topIssuesPreview.length ? <p>{citizen.topIssuesPreview.slice(0, 2).join(" · ")}</p> : null}
    </DirectoryTile>
  );
}
