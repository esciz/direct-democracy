import Link from "next/link";

import { ProfileImagePlaceholder } from "@/components/domain/profile-image-placeholder";
import { ReputationBadges } from "@/components/domain/reputation-badges";
import { RevealIconChip } from "@/components/domain/reveal-icon-chip";
import { RoleBadge } from "@/components/domain/role-badge";
import { getVerificationLabel } from "@/lib/auth/verification";
import { getDefaultCommunityForUser } from "@/lib/community/communities";
import { getFavoriteSpotCategoryLabel, getProfileTagCategoryLabel } from "@/lib/profile/options";
import { getIssueVisualToken, getPlaceVisualToken, getTagVisualToken } from "@/lib/ui/visual-tokens";
import type { PublicCitizenProfileSummary, UserReputationSummary, UserSocialSummary, UserSummary } from "@/types/domain";

type ProfileSummaryProps = {
  user: UserSummary;
  social: UserSocialSummary;
  reputation: UserReputationSummary;
  profile?: PublicCitizenProfileSummary | null;
};

export function ProfileSummary({ user, social, reputation, profile }: ProfileSummaryProps) {
  const defaultCommunityId = getDefaultCommunityForUser(user)?.id ?? "carson-city";

  return (
    <section className="dd-panel p-4 sm:p-6">
      <div className="dd-inverse relative mb-5 grid min-h-52 items-end overflow-hidden rounded-2xl">
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: `linear-gradient(180deg, rgba(12,32,61,0.58), rgba(12,32,61,0.94)), url(${profile?.bannerImageUrl || "/community/cc.webp"})` }}
        />
        <div className="relative p-4 sm:p-6">
          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-end">
            <ProfileImagePlaceholder name={user.name} size="lg" imageUrl={profile?.profileImageUrl} />
            <div className="pb-1">
              <div className="flex flex-wrap items-center gap-2">
                <RoleBadge role={user.role} />
                <ReputationBadges trustLevel={reputation.trustLevel} influenceLevel={reputation.influenceLevel} compact />
              </div>
              <h2 className="dd-title mt-3">{user.name}</h2>
              <p className="mt-1 text-sm text-[color:var(--dd-text)]">
                @{user.username} · {user.jurisdictionName}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-3">
          <p className="dd-kicker">Profile overview</p>
          <p className="max-w-2xl text-sm leading-7 text-[color:var(--dd-muted)]">{user.bio}</p>
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          <div className="rounded-2xl bg-civic-50 p-4">
            <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-blue)]">Verification</p>
            <p className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-blue)]">
              {getVerificationLabel(user.verificationState)}
            </p>
          </div>
          <div className="dd-inverse rounded-2xl p-4">
            <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Followers</p>
            <p className="mt-2 text-xl font-bold tracking-tight">{social.followerCount.toLocaleString()}</p>
          </div>
          <div className="rounded-2xl bg-white p-4 ring-1 ring-[color:var(--dd-border)]">
            <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Following</p>
            <p className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-text)]">{social.followingCount.toLocaleString()}</p>
          </div>
          <div className="rounded-2xl bg-orange-50 p-4">
            <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-amber)]">Public mode</p>
            <p className="mt-2 text-xl font-bold tracking-tight text-orange-900">
              {user.isAnonymousPublic ? "Anonymous" : "Named"}
            </p>
          </div>
        </div>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl bg-[var(--dd-panel-muted)] p-5">
          <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Trust level</p>
          <p className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-text)]">{reputation.trustLevel}</p>
          <p className="mt-3 text-sm leading-6 text-[color:var(--dd-muted)]">{reputation.trustSummary}</p>
        </div>
        <div className="rounded-2xl bg-[var(--dd-panel-muted)] p-5">
          <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Influence level</p>
          <p className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-text)]">{reputation.influenceLevel}</p>
          <p className="mt-3 text-sm leading-6 text-[color:var(--dd-muted)]">{reputation.influenceSummary}</p>
        </div>
      </div>

      {reputation.trustedCitizenReputation ? (
        <div className="mt-6 rounded-2xl bg-[var(--dd-panel-muted)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Trusted Citizen reputation</p>
              <p className="mt-2 text-2xl font-semibold text-[color:var(--dd-text)]">
                {reputation.trustedCitizenReputation.score} · {reputation.trustedCitizenReputation.tier}
              </p>
            </div>
            <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[color:var(--dd-secondary)] ring-1 ring-[color:var(--dd-border)]">
              0-100 score
            </span>
          </div>
          <p className="mt-3 text-sm leading-6 text-[color:var(--dd-muted)]">{reputation.trustedCitizenReputation.summary}</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl bg-white p-4 ring-1 ring-[color:var(--dd-border)]">
              <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Truth</p>
              <p className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-text)]">{reputation.trustedCitizenReputation.breakdown.truth}</p>
            </div>
            <div className="rounded-2xl bg-white p-4 ring-1 ring-[color:var(--dd-border)]">
              <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Debate</p>
              <p className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-text)]">{reputation.trustedCitizenReputation.breakdown.debate}</p>
            </div>
            <div className="rounded-2xl bg-white p-4 ring-1 ring-[color:var(--dd-border)]">
              <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Community trust</p>
              <p className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-text)]">{reputation.trustedCitizenReputation.breakdown.communityTrust}</p>
            </div>
          </div>
        </div>
      ) : null}

      {social.trustedProgressByCommunity.length ? (
        <div className="mt-6 rounded-2xl bg-[var(--dd-panel-muted)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-[color:var(--dd-text)]">Trusted status by community</p>
              <p className="mt-1 text-sm text-[color:var(--dd-muted)]">
                Trusted Citizen status now depends on voter verification, follower support, and real engagement in each community.
              </p>
            </div>
            <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[color:var(--dd-secondary)] ring-1 ring-[color:var(--dd-border)]">
              Community-scoped
            </span>
          </div>
          <div className="mt-5 grid gap-4 xl:grid-cols-2">
            {social.trustedProgressByCommunity.map((scope) => (
              <div key={scope.communityId} className="rounded-3xl bg-white p-5 ring-1 ring-[color:var(--dd-border)]">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">{scope.communityScope}</p>
                    <p className="mt-2 text-lg font-semibold text-[color:var(--dd-text)]">{scope.communityName}</p>
                  </div>
                  <span
                    className={
                      scope.alreadyTrusted
                        ? "rounded-full bg-civic-50 px-3 py-1 text-xs font-semibold text-[color:var(--dd-blue)]"
                        : scope.eligible
                          ? "rounded-full bg-civic-50 px-3 py-1 text-xs font-semibold text-[color:var(--dd-blue)]"
                          : "rounded-full bg-[var(--dd-panel-muted)] px-3 py-1 text-xs font-semibold text-[color:var(--dd-secondary)]"
                    }
                  >
                    {scope.alreadyTrusted ? "Trusted here" : scope.eligible ? "Eligible now" : "In progress"}
                  </span>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  <div className="rounded-2xl bg-[var(--dd-panel-muted)] p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Verification</p>
                    <p className="mt-2 text-sm font-semibold text-[color:var(--dd-text)]">{scope.voterVerified ? "Complete" : "Needed"}</p>
                  </div>
                  <div className="rounded-2xl bg-[var(--dd-panel-muted)] p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Followers</p>
                    <p className="mt-2 text-sm font-semibold text-[color:var(--dd-text)]">
                      {scope.currentFollowers.toLocaleString()} / {scope.followerTarget.toLocaleString()}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-[var(--dd-panel-muted)] p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Engaged supporters</p>
                    <p className="mt-2 text-sm font-semibold text-[color:var(--dd-text)]">
                      {scope.engagedFollowerCount.toLocaleString()} / {scope.engagementTarget.toLocaleString()}
                    </p>
                  </div>
                </div>
                <div className="mt-4 space-y-3">
                  <div>
                    <div className="flex items-center justify-between gap-3 text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">
                      <span>Follower threshold</span>
                      <span>{scope.followerProgressPercent}%</span>
                    </div>
                    <div className="mt-2 h-2.5 rounded-full bg-slate-200">
                      <div className="h-2.5 rounded-full bg-civic-500" style={{ width: `${scope.followerProgressPercent}%` }} />
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-3 text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">
                      <span>Engagement validation</span>
                      <span>{scope.engagementProgressPercent}%</span>
                    </div>
                    <div className="mt-2 h-2.5 rounded-full bg-slate-200">
                      <div className="h-2.5 rounded-full bg-orange-500" style={{ width: `${scope.engagementProgressPercent}%` }} />
                    </div>
                    <p className="mt-2 text-xs text-[color:var(--dd-muted)]">
                      Requires about {scope.engagementThresholdPercent}% of followers engaging, with a minimum floor for real activity.
                    </p>
                  </div>
                </div>
                <p className="mt-4 text-sm leading-6 text-[color:var(--dd-muted)]">{scope.explanation}</p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {profile ? (
        <div className="mt-6 grid gap-4 xl:grid-cols-4">
          <div className="rounded-2xl bg-[var(--dd-panel-muted)] p-5">
            <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Top local issues</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {profile.topIssuesByScope.local.length ? (
                profile.topIssuesByScope.local.map((issue) => (
                  <RevealIconChip
                    key={issue}
                    {...getIssueVisualToken(issue)}
                    href={`/voting?search=${encodeURIComponent(issue)}`}
                    tone="civic"
                  />
                ))
              ) : (
                <span className="text-sm text-[color:var(--dd-muted)]">No local issues saved yet.</span>
              )}
            </div>
          </div>
          <div className="rounded-2xl bg-[var(--dd-panel-muted)] p-5">
            <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Favorite spots</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {profile.favoriteSpots.length ? (
                profile.favoriteSpots.map((spot) => (
                  <span
                    key={`${spot.name}-${spot.category}`}
                    className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-xs font-semibold text-[color:var(--dd-secondary)] ring-1 ring-[color:var(--dd-border)]"
                    title={`${spot.name} · ${getFavoriteSpotCategoryLabel(spot.category)}`}
                    aria-label={`${spot.name} · ${getFavoriteSpotCategoryLabel(spot.category)}`}
                  >
                    <span aria-hidden="true">{getPlaceVisualToken(spot.category, getFavoriteSpotCategoryLabel(spot.category)).icon}</span>
                    <span>{spot.name}</span>
                  </span>
                ))
              ) : (
                <span className="text-sm text-[color:var(--dd-muted)]">No favorite spots saved yet.</span>
              )}
            </div>
          </div>
          <div className="rounded-2xl bg-[var(--dd-panel-muted)] p-5">
            <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Groups and tags</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {profile.groupAffiliations.length
                ? profile.groupAffiliations.map((group) => (
                    <Link
                      key={group.id}
                      href={`/my-community?communityId=${defaultCommunityId}&groupTag=${encodeURIComponent(group.name)}`}
                      className="rounded-full border border-civic-200 bg-civic-50 px-3 py-1 text-xs font-semibold text-[color:var(--dd-blue)]"
                    >
                      {group.name}
                    </Link>
                  ))
                : null}
              {profile.groupTags.length ? (
                profile.groupTags.map((tag) => (
                  <RevealIconChip
                    key={tag}
                    {...getTagVisualToken(tag)}
                    href={`/my-community?communityId=${defaultCommunityId}&groupTag=${encodeURIComponent(tag)}`}
                    tone="orange"
                  />
                ))
              ) : !profile.groupAffiliations.length ? (
                <span className="text-sm text-[color:var(--dd-muted)]">No group tags added yet.</span>
              ) : null}
              {!profile.groupTags.length && profile.groupAffiliations.length ? (
                <span className="text-sm text-[color:var(--dd-muted)]">Formal affiliations are shown above.</span>
              ) : null}
            </div>
            {profile.groupAffiliations.length ? (
              <p className="mt-3 text-xs leading-6 text-[color:var(--dd-muted)]">
                Formal civic affiliations are separate from personal profile tags so community issue views can show who is engaged.
              </p>
            ) : null}
          </div>
          <div className="rounded-2xl bg-[var(--dd-panel-muted)] p-5">
            <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Background and identity</p>
            <p className="mt-2 text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--dd-amber)]">Self-reported</p>
            {profile.background.politicalAffiliation || profile.background.profession || profile.background.experience ? (
                <div className="mt-3 space-y-3 text-sm text-[color:var(--dd-secondary)]">
                  {profile.background.politicalAffiliation ? (
                    <div>
                      <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Political affiliation</p>
                      <p className="mt-1 font-medium text-[color:var(--dd-text)]">{profile.background.politicalAffiliation}</p>
                    </div>
                  ) : null}
                  {profile.background.profession ? (
                    <div>
                      <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Profession</p>
                    <p className="mt-1 font-medium text-[color:var(--dd-text)]">{profile.background.profession}</p>
                  </div>
                ) : null}
                {profile.background.experience ? (
                  <div>
                    <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Experience</p>
                    <p className="mt-1 leading-6 text-[color:var(--dd-muted)]">{profile.background.experience}</p>
                  </div>
                ) : null}
              </div>
              ) : (
                <p className="mt-3 text-sm text-[color:var(--dd-muted)]">No public self-reported background shared yet.</p>
              )}
            {profile.publicIdentityTags.length ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {profile.publicIdentityTags.map((tag) => (
                  <span
                    key={`${tag.category}-${tag.value}`}
                    className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[color:var(--dd-secondary)] ring-1 ring-[color:var(--dd-border)]"
                  >
                    {getProfileTagCategoryLabel(tag.category)} · {tag.value}
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-sm text-[color:var(--dd-muted)]">No public identity or community tags shared yet.</p>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
