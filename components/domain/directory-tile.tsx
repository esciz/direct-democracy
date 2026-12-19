import { ArrowRight, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { FavoriteToggleControl } from "@/components/domain/favorite-toggle-control";
import { FollowButton } from "@/components/domain/follow-button";
import type { FavoriteTargetType } from "@/lib/favorites/types";

type DirectoryTileProps = {
  title: string;
  subtitle?: ReactNode;
  icon?: ReactNode;
  href: string;
  label: string;
  external?: boolean;
  compact?: boolean;
  favorite?: { targetType: FavoriteTargetType; targetId: string; visibleLabel?: string };
  children?: ReactNode;
  actions?: ReactNode;
  details?: ReactNode;
};

export const directoryButton = "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60";
export const directoryLink = "inline-flex min-h-10 items-center gap-1.5 rounded-lg text-sm font-semibold text-[var(--dd-blue)] underline-offset-4 hover:underline focus-visible:underline";
export const directoryMeta = "flex flex-wrap items-center gap-1.5 text-xs leading-5 text-[var(--dd-muted)]";

export function DirectoryChip({ children }: { children: ReactNode }) {
  return <span className="dd-chip max-w-full rounded-full px-2.5 py-1 text-xs font-semibold leading-4">{children}</span>;
}

export function DirectoryFollow({ targetUserId, returnPath, isFollowing }: {
  targetUserId: string; returnPath: string; isFollowing: boolean;
}) {
  return (
    <FollowButton
      targetUserId={targetUserId}
      returnPath={returnPath}
      isFollowing={isFollowing}
      className={(isFollowing ? "dd-button-secondary " : "dd-button-primary ") + directoryButton}
    />
  );
}

// Keep the navigation link, saved state and other controls separate, including
// when an individual action renders a form or opens its own menu.
export function DirectoryTile({
  title, subtitle, icon, href, label, external, compact, favorite, children, actions, details,
}: DirectoryTileProps) {
  const primaryLink = (
    <>
      {label}<span className="sr-only"> for {title}{external ? " (opens in a new tab)" : ""}</span>
      {external ? <ArrowUpRight size={16} aria-hidden /> : <ArrowRight size={16} aria-hidden />}
    </>
  );

  return (
    <article className={"dd-tile flex min-w-0 flex-col gap-3 text-sm leading-6 text-[var(--dd-text)] [overflow-wrap:anywhere] " + (compact ? "p-4" : "p-4 sm:p-5")}>
      <header className="flex min-w-0 items-start gap-3">
        {icon}
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-bold leading-snug tracking-tight">{title}</h3>
          {subtitle ? <p className="mt-0.5 text-sm leading-5 text-[var(--dd-muted)]">{subtitle}</p> : null}
        </div>
        {favorite ? (
          <div className="max-w-[40%] shrink-0">
            <FavoriteToggleControl
              {...favorite}
              className={"dd-button-secondary inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl text-sm font-semibold transition-colors aria-pressed:text-[var(--dd-blue)] [&_svg]:size-[18px] " + (favorite.visibleLabel ? "px-2.5" : "")}
            />
          </div>
        ) : null}
      </header>
      {children}
      <footer className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--dd-border)] pt-2">
        {external ? (
          <a className={directoryLink} href={href} target="_blank" rel="noreferrer">{primaryLink}</a>
        ) : (
          <Link className={directoryLink} href={href} prefetch={false}>{primaryLink}</Link>
        )}
        {actions}
      </footer>
      {details}
    </article>
  );
}
