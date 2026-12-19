import Link from "next/link";

import { getCommunityById } from "@/lib/community/communities";
import {
  getLockedFeatureLabels,
  getUnlockedFeatureLabels,
  getVerificationDescription,
  getVerificationLabel,
} from "@/lib/auth/verification";
import type { AuthUser, UserProfileContentSummary } from "@/types/domain";

type VerificationStatusCardProps = {
  user: AuthUser;
  content: UserProfileContentSummary;
};

export function VerificationStatusCard({ user, content }: VerificationStatusCardProps) {
  const primaryCommunity = getCommunityById(content.primaryCommunityId);
  const unlockedFeatures = getUnlockedFeatureLabels(user.verificationState);
  const lockedFeatures = getLockedFeatureLabels(user.verificationState);

  return (
    <section className="dd-panel p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="dd-kicker">Verification and onboarding</p>
          <h2 className="mt-2 text-xl font-bold tracking-tight">{getVerificationLabel(user.verificationState)}</h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--dd-muted)]">{getVerificationDescription(user.verificationState)}</p>
        </div>
        {user.verificationState !== "voterVerified" ? (
          <Link
            href="/account/verification#voter-review"
            className="dd-button-primary inline-flex items-center px-4 py-2 text-sm"
          >
            Complete Nevada voter verification
          </Link>
        ) : null}
      </div>

      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        <div className="dd-panel-muted p-4">
          <p className="dd-kicker">Your communities</p>
          <div className="mt-3 space-y-2 text-sm text-[var(--dd-secondary)]">
            <p>
              <span className="font-semibold text-[var(--dd-text)]">Geographic area ·</span> {primaryCommunity?.name ?? user.jurisdictionName}
            </p>
            <p>
              <span className="font-semibold text-[var(--dd-text)]">Jurisdiction ·</span> {primaryCommunity?.primaryJurisdictionName ?? user.jurisdictionName}
            </p>
          </div>
        </div>
        <div className="dd-panel-muted p-4">
          <p className="dd-kicker">Civic onboarding</p>
          <p className="mt-3 text-sm leading-6 text-[var(--dd-muted)]">
            Choose your primary Nevada community, follow local issues, and complete Nevada voter verification when you are ready to vote, sign petitions, or message officials.
          </p>
        </div>
      </div>

      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        <div className="rounded-2xl border border-[var(--dd-border)] p-4">
          <p className="text-sm font-bold">Unlocked now</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {unlockedFeatures.map((feature) => (
              <span key={feature} className="dd-chip-accent rounded-full px-3 py-1 text-xs">
                {feature}
              </span>
            ))}
          </div>
        </div>
        <div className="rounded-2xl border border-[var(--dd-border)] p-4">
          <p className="text-sm font-bold">Locked until voter verification</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {lockedFeatures.length ? (
              lockedFeatures.map((feature) => (
                <span key={feature} className="dd-chip-warning rounded-full px-3 py-1 text-xs">
                  {feature}
                </span>
              ))
            ) : (
              <span className="dd-chip-accent rounded-full px-3 py-1 text-xs">
                All civic features unlocked
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
