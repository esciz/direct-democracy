import { ArrowUpRight, FileText } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { CivicAvatar } from "@/components/domain/civic-avatar";
import { DirectoryFollow, DirectoryTile, directoryLink, directoryMeta } from "@/components/domain/directory-tile";
import { CivicDetails } from "@/components/ui/civic-details";
import { highLevelSummary } from "@/lib/civic/plain-language";
import type { FavoriteTargetType } from "@/lib/favorites/types";

type ExploreResultCardProps = {
  title: string;
  subtitle?: string | null;
  description?: string | null;
  href: string;
  ctaLabel?: string;
  sourceUrl?: string | null;
  badges?: ReactNode;
  chart?: ReactNode;
  avatar?: {
    name?: string | null;
    imageUrl?: string | null;
    entityType?:
      | "citizen"
      | "trustedCitizen"
      | "candidate"
      | "official"
      | "organization"
      | "media"
      | "community"
      | "agency"
      | "case"
      | "publicAccountability"
      | "petition"
      | "issue";
    verified?: boolean;
  };
  favorite?: {
    targetType: FavoriteTargetType;
    targetId: string;
  };
  follow?: {
    targetUserId: string;
    returnPath: string;
    isFollowing: boolean;
    canFollow: boolean;
  };
};

export function ExploreResultCard({
  title,
  subtitle,
  description,
  href,
  ctaLabel = "Open",
  sourceUrl,
  badges,
  chart,
  avatar,
  favorite,
  follow,
}: ExploreResultCardProps) {
  const showSource = sourceUrl && sourceUrl !== href;
  return (
    <DirectoryTile
      title={title}
      subtitle={subtitle}
      icon={avatar ? (
        <CivicAvatar
          name={avatar.name ?? title}
          imageUrl={avatar.imageUrl}
          entityType={avatar.entityType}
          verified={avatar.verified}
          size="md"
        />
      ) : <span className="dd-icon" aria-hidden><FileText size={19} /></span>}
      href={href}
      label={ctaLabel}
      favorite={favorite}
      actions={
        <>
          {follow?.canFollow ? (
            <DirectoryFollow targetUserId={follow.targetUserId} returnPath={follow.returnPath} isFollowing={follow.isFollowing} />
          ) : null}
          {showSource ? (
            <Link href={sourceUrl} prefetch={false} className={directoryLink}>
              Open source<span className="sr-only"> for {title}</span> <ArrowUpRight size={15} aria-hidden />
            </Link>
          ) : null}
        </>
      }
      details={chart ? <CivicDetails label="View chart">{chart}</CivicDetails> : null}
    >
      {description ? <p className="text-[var(--dd-muted)]">{highLevelSummary(description, description)}</p> : null}
      {badges ? <div className={directoryMeta}>{badges}</div> : null}
    </DirectoryTile>
  );
}
