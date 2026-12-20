import { ArrowUpRight, Users } from "lucide-react";
import Link from "next/link";
import { DirectoryChip, DirectoryTile, directoryLink, directoryMeta } from "@/components/domain/directory-tile";

import { CivicAvatar } from "@/components/domain/civic-avatar";
import { getOrganizationTypeLabel, getPublicOrganizationCategoryLabel, getPublicOrganizationScopeLabel } from "@/lib/organizations/presentation";
import { organizationGroupTarget, type PublicOrganizationDetail } from "@/lib/organizations/store";

export function PublicOrganizationCard({ organization, communityId }: { organization: PublicOrganizationDetail; communityId: string }) {
  const group = organizationGroupTarget(organization, communityId);
  const partyProfile = organization.partyProfile;
  const registryLabel = partyProfile
    ? organization.websiteHealth?.ok
      ? "Party source checked"
      : "Party source registered"
    : organization.registry.irsMatched
      ? "IRS cross-check attached"
      : organization.websiteHealth?.ok
        ? "Official site checked"
        : "Source routes registered";
  const typeLabel = partyProfile ? "Political party organization" : getOrganizationTypeLabel(organization.organizationType);

  return (
    <DirectoryTile
      title={organization.name}
      subtitle={[typeLabel, organization.headquarters].filter(Boolean).join(" · ")}
      icon={<CivicAvatar name={organization.name} entityType="organization" size="md" verified={organization.websiteHealth?.ok ?? false} />}
      href={"/organizations/" + encodeURIComponent(organization.id) + "?communityId=" + encodeURIComponent(communityId)}
      label="View source profile"
      actions={
        <>
          {group && <Link href={group.href} prefetch={false} className={directoryLink}>
            <Users size={16} aria-hidden /> Community group
            <span className="sr-only"> for {organization.name} in {group.community.name}</span>
          </Link>}
          <Link href={organization.affiliationUrl} prefetch={false} className={directoryLink}>
            {partyProfile ? "Party source or involvement" : "Membership or involvement"} <ArrowUpRight size={15} aria-hidden />
          </Link>
        </>
      }
    >
      <div className={directoryMeta}>
        <DirectoryChip>{getPublicOrganizationCategoryLabel(organization.category)}</DirectoryChip>
        <DirectoryChip>{getPublicOrganizationScopeLabel(organization.scope)}</DirectoryChip>
        {partyProfile ? (
          <DirectoryChip>
            {partyProfile.relationship === "directory_listing_no_affiliation" ? "Unaffiliated directory listing" : partyProfile.party + " network"}
          </DirectoryChip>
        ) : null}
      </div>
      <p className="line-clamp-3 text-[var(--dd-muted)]">{organization.description}</p>
      {organization.issueTags.length ? (
        <div className={directoryMeta}>
          {organization.issueTags.slice(0, 3).map((tag) => <DirectoryChip key={tag}>{tag}</DirectoryChip>)}
        </div>
      ) : null}
      <p className="text-xs font-semibold text-[var(--dd-teal)]">{registryLabel}</p>
    </DirectoryTile>
  );
}
