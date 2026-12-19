import { CivicAvatar } from "@/components/domain/civic-avatar";
import { DirectoryChip, DirectoryTile, directoryButton, directoryMeta } from "@/components/domain/directory-tile";
import { ShareActionMenu } from "@/components/domain/share-action-menu";
import { getOrganizationScopeLabel, getOrganizationTypeLabel } from "@/lib/organizations/presentation";
import type { OrganizationSummary } from "@/types/domain";

type OrganizationCardProps = {
  organization: OrganizationSummary;
  compact?: boolean;
  guestMode?: boolean;
};

export function OrganizationCard({ organization, compact = false, guestMode = false }: OrganizationCardProps) {
  const href = "/organizations/" + organization.id;
  const member = organization.viewerMembershipState === "approved";
  const activity = [
    ["Votes", organization.activeVoteCount ?? 0],
    ["Debates", organization.activeDebateCount ?? 0],
    ["Endorsements", organization.endorsementCount],
    ["Statements", organization.statementCount ?? organization.announcementCount],
  ] as const;

  return (
    <DirectoryTile
      title={organization.name}
      subtitle={getOrganizationTypeLabel(organization.organizationType) + " · " + organization.jurisdictionName}
      icon={<CivicAvatar name={organization.name} entityType="organization" size="md" verified={member || organization.canManage} />}
      href={href}
      label="View organization"
      compact={compact}
      favorite={{ targetType: "organization", targetId: organization.id }}
      actions={
        <div className="ml-auto [&_.dd-panel]:max-w-[calc(100vw-6rem)]">
          <ShareActionMenu
            target={{
              entityType: "organization",
              entityId: organization.id,
              title: organization.name,
              href,
              summary: organization.description,
              issueTag: organization.issueTags[0] ?? null,
            }}
            className={"dd-button-secondary " + directoryButton}
            returnPath={href}
            guestMode={guestMode}
          />
        </div>
      }
    >
      <div className={directoryMeta}>
        <DirectoryChip>{getOrganizationScopeLabel(organization)}</DirectoryChip>
        <span>{organization.memberCount.toLocaleString()} member{organization.memberCount === 1 ? "" : "s"}</span>
        {member ? <DirectoryChip>Member</DirectoryChip> : null}
        {organization.canManage ? <DirectoryChip>Admin access</DirectoryChip> : null}
      </div>
      <p className={"text-[var(--dd-muted)] " + (compact ? "line-clamp-3" : "")}>{organization.description}</p>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(6rem,1fr))] gap-2">
        {activity.map(([label, count]) => (
          <div key={label} className="flex flex-col-reverse">
            <dt className="text-xs text-[var(--dd-muted)]">{label}</dt>
            <dd className="text-base font-bold tabular-nums">{count}</dd>
          </div>
        ))}
      </dl>
      {organization.issueTags.length ? (
        <div className={directoryMeta}>
          {organization.issueTags.slice(0, compact ? 2 : 4).map((tag) => <DirectoryChip key={tag}>{tag}</DirectoryChip>)}
        </div>
      ) : null}
    </DirectoryTile>
  );
}
