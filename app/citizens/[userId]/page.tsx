import styles from "@/components/domain/profile.module.css";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { MapPin, Users } from "lucide-react";

import { getProfileUserId, isGuestUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { getCommunityById } from "@/lib/community/communities";
import { voicesPath } from "@/lib/profile/voice-policy";
import { getCurrentUser } from "@/lib/server/auth-session";
import { getUserProfileContent } from "@/lib/profile/details";
import { getSafeUserProgressionSummary } from "@/lib/profile/progression";
import { getSafeReputationSummary } from "@/lib/profile/reputation";
import { getSafeCivicActivitySummary } from "@/lib/server/profile-activity";
import { getLightweightFollowState } from "@/lib/social/follows";
import { FollowButton } from "@/components/domain/follow-button";
import { CivicLeadershipRecord } from "@/components/domain/civic-leadership-record";
import { ExternalLinksRow } from "@/components/domain/external-links-row";
import { ProfileImagePlaceholder } from "@/components/domain/profile-image-placeholder";
import { RoleBadge } from "@/components/domain/role-badge";
import { PageIntro } from "@/components/ui/page-intro";
import type { AuthUser } from "@/types/domain";

type CitizenProfilePageProps = {
  searchParams?: Promise<{ from?: string; communityId?: string }>;
  params: Promise<{
    userId: string;
  }>;
};

function isOperatorOrSmokeEmail(email: string) {
  const normalized = email.trim().toLowerCase();
  return normalized.endsWith("@directdemocracy.local") || normalized.endsWith("@example.com") || normalized.includes("smoke");
}

function IssueChip({ issue }: { issue: string }) {
  return (
    <span className="rounded-full border border-[color:var(--dd-border)] bg-[var(--dd-panel-muted)] px-3 py-1 text-xs font-semibold text-[color:var(--dd-text)]">
      {issue}
    </span>
  );
}

async function PublicCitizenActivitySection({ userId }: { userId: string }) {
  const summary = await getSafeCivicActivitySummary(userId).catch(() => null);

  if (!summary) {
    return (
      <section className="dd-panel-muted rounded-[1.75rem] p-6">
        <p className="dd-kicker">Civic Activity</p>
        <h2 className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-text)]">Recent public activity</h2>
        <p className="mt-3 text-sm text-[color:var(--dd-muted)]">Public activity could not be loaded right now, but the main profile is still available.</p>
      </section>
    );
  }

  return (
    <section className="dd-panel-muted rounded-[1.75rem] p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="dd-kicker">Civic Activity</p>
          <h2 className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-text)]">Recent public activity</h2>
          <p className="mt-2 text-sm text-[color:var(--dd-muted)]">A lightweight summary of public work, kept preview-first so the route stays fast.</p>
        </div>
        <span className="rounded-full border border-[color:var(--dd-border)] bg-[var(--dd-panel-muted)] px-3 py-1 text-xs font-semibold text-[color:var(--dd-text)]">
          {summary.counts.post + summary.counts.debate + summary.counts.petition + summary.counts.event + summary.counts.interview} recent contributions
        </span>
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl bg-[var(--dd-panel-muted)] p-4">
          <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Posts</p>
          <p className="mt-2 text-lg font-semibold text-[color:var(--dd-text)]">{summary.counts.post}</p>
        </div>
        <div className="rounded-2xl bg-[var(--dd-panel-muted)] p-4">
          <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Debates</p>
          <p className="mt-2 text-lg font-semibold text-[color:var(--dd-text)]">{summary.counts.debate}</p>
        </div>
        <div className="rounded-2xl bg-[var(--dd-panel-muted)] p-4">
          <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Petitions</p>
          <p className="mt-2 text-lg font-semibold text-[color:var(--dd-text)]">{summary.counts.petition}</p>
        </div>
        <div className="rounded-2xl bg-[var(--dd-panel-muted)] p-4">
          <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Events & Interviews</p>
          <p className="mt-2 text-lg font-semibold text-[color:var(--dd-text)]">{summary.counts.event + summary.counts.interview}</p>
        </div>
      </div>

      <div className="mt-5 rounded-[1.5rem] border border-[color:var(--dd-border)] bg-[var(--dd-panel-muted)] p-5">
        <h3 className="text-sm font-semibold uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Recent preview</h3>
        {summary.recentItems.length ? (
          <div className="mt-4 space-y-3">
            {summary.recentItems.map((item) => (
              <Link key={`${item.kind}-${item.id}`} href={item.href} className="block rounded-3xl bg-white p-4 transition hover:bg-[var(--dd-blue-soft)]">
                <span className="rounded-full bg-[var(--dd-panel-muted)] px-3 py-1 text-xs font-semibold text-[color:var(--dd-secondary)]">{item.meta}</span>
                <p className="mt-3 text-sm font-semibold text-[color:var(--dd-text)]">{item.title}</p>
              </Link>
            ))}
          </div>
        ) : (
          <div className="mt-4 rounded-3xl bg-white px-4 py-3 text-sm text-[color:var(--dd-muted)]">No public activity to preview yet.</div>
        )}
      </div>
    </section>
  );
}

function PublicCitizenActivityFallback() {
  return (
    <section className="dd-panel-muted rounded-[1.75rem] p-6">
      <p className="dd-kicker">Civic Activity</p>
      <h2 className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-text)]">Recent public activity</h2>
      <p className="mt-3 text-sm text-[color:var(--dd-muted)]">Loading public activity…</p>
    </section>
  );
}

export default async function CitizenProfilePage({ params, searchParams }: CitizenProfilePageProps) {
  const query = await searchParams;
  const voiceCommunity = query?.from === "voices" ? getCommunityById(query.communityId) : undefined;
  const { userId } = await params;
  const viewer = await getCurrentUser();
  const durableUser = await prisma.user.findUnique({
    where: { id: userId },
    include: { jurisdiction: { select: { name: true } } },
  });

  if (!durableUser || (durableUser.role !== "citizen" && durableUser.role !== "trustedCitizen") || durableUser.isAnonymousPublic) {
    notFound();
  }

  const account = await prisma.identityAccount.findFirst({
    where: {
      userId: durableUser.id,
      status: "active",
      disabledAt: null,
    },
    select: { email: true },
  });

  if (!account || isOperatorOrSmokeEmail(account.email)) {
    notFound();
  }

  const user = {
    id: durableUser.id,
    email: durableUser.email,
    name: durableUser.name,
    username: durableUser.username,
    bio: durableUser.bio ?? "Direct Democracy public citizen profile.",
    role: durableUser.role,
    verificationState: durableUser.isVerifiedVoter ? "voterVerified" : "unverified",
    jurisdictionName: durableUser.jurisdiction?.name ?? "Nevada",
    followerCount: durableUser.followerCount,
    isVerifiedVoter: durableUser.isVerifiedVoter,
    isAnonymousPublic: durableUser.isAnonymousPublic,
  } satisfies AuthUser;

  const [content, followState] = await Promise.all([
    getUserProfileContent(user.id),
    voiceCommunity ? null : getLightweightFollowState(viewer.id, user.id, user.followerCount),
  ]);
  const reputation = getSafeReputationSummary(user);
  const progression = getSafeUserProgressionSummary(user.role);
  const topIssues = [...content.localIssues, ...content.stateIssues, ...content.nationalIssues]
    .map((entry) => entry.value)
    .filter(Boolean)
    .filter((issue, index, values) => values.indexOf(issue) === index)
    .slice(0, 6);
  const externalLinks = Array.isArray(content.externalLinks) ? content.externalLinks : [];
  const isBrightProfile = content.profileTheme === "bright";
  const isDaylightProfile = content.profileTheme === "daylight";

  return (
    <div className={styles.profile + " space-y-5"}>
      <PageIntro
        eyebrow="Community"
        title="Citizen profile"
        description=""
      />

      <section
        className={`dd-tile overflow-hidden ${
          isBrightProfile
            ? "dd-night-palette border-[#ff8a70]/35 bg-[#101522]"
            : isDaylightProfile
              ? "dd-day-palette border-[#1f5ea8]/20 bg-white"
              : "bg-[var(--dd-panel)]"
        }`}
      >
        {isBrightProfile || isDaylightProfile ? (
          <div className="flex h-1.5" aria-hidden="true">
            <span className={`flex-1 ${isDaylightProfile ? "bg-[#c72f45]" : "bg-[#ff8a70]"}`} />
            <span className={`flex-1 ${isDaylightProfile ? "bg-white" : "bg-[#54d6d0]"}`} />
            <span className={`flex-1 ${isDaylightProfile ? "bg-[#1f5ea8]" : "bg-[#b9f66b]"}`} />
            <span className={`flex-1 ${isDaylightProfile ? "bg-[#e66b24]" : "bg-[#ffd166]"}`} />
            {isDaylightProfile ? <span className="flex-1 bg-[#0f766e]" /> : null}
          </div>
        ) : null}
        <div className="dd-inverse relative flex min-h-56 items-end overflow-hidden sm:min-h-64">
          <div
            className="absolute inset-0 bg-cover bg-center"
            style={{
              backgroundImage: `url("${content.bannerImageUrl || "/community/cc.webp"}")`,
            }}
          />
          <div className={styles.shade} />
          <div className="relative w-full px-4 pb-20 pt-6 sm:px-6 sm:pb-24">
            <div className="flex flex-wrap items-center gap-2">
              <RoleBadge role={user.role} />
              <span
                className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                  isBrightProfile
                    ? "border-[#54d6d0]/30 bg-[#54d6d0]/10 text-[#baf7f4]"
                    : "border-white/15 bg-white/10 text-white"
                }`}
              >
                @{user.username}
              </span>
            </div>
            <h2 className="dd-title mt-3">{user.name}</h2>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-[color:var(--dd-text)]">
              {followState ? <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                <Users size={15} aria-hidden="true" />
                {followState.followerCount.toLocaleString()} followers
              </span> : null}
              <span className="inline-flex items-center gap-1.5">
                <MapPin size={15} aria-hidden="true" />
                {user.jurisdictionName}
              </span>
            </div>
          </div>
        </div>

        <div className={`relative flow-root px-4 pb-4 sm:px-6 ${isBrightProfile ? "bg-[#101522]" : isDaylightProfile ? "bg-white" : ""}`}>
          <div
            className={`relative -mt-14 w-fit rounded-full p-1 shadow-md sm:-mt-16 ${
              isBrightProfile ? "bg-[#ffd166]" : isDaylightProfile ? "bg-white ring-2 ring-[#1f5ea8]/20" : "bg-white"
            }`}
          >
            <ProfileImagePlaceholder name={user.name} size="lg" imageUrl={content.profileImageUrl || undefined} />
          </div>
        </div>
      </section>

      <section className="dd-panel p-4 sm:p-6">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-4">
            <div>
              <p className="dd-kicker">Public summary</p>
              <p className="mt-2 max-w-3xl text-sm leading-7 text-[color:var(--dd-secondary)]">{user.bio}</p>
            </div>

            {topIssues.length ? (
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Top issues</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {topIssues.map((issue) => (
                    <IssueChip key={issue} issue={issue} />
                  ))}
                </div>
              </div>
            ) : (
              <div className="rounded-2xl bg-[var(--dd-panel-muted)] px-4 py-3 text-sm text-[color:var(--dd-muted)]">No public top issues shared yet.</div>
            )}

            {externalLinks.length ? (
              <ExternalLinksRow
                links={externalLinks}
                title="Public Presence"
                description="Optional public links for credibility and discovery."
              />
            ) : null}
          </div>

          <div className="flex flex-wrap gap-3">
            {voiceCommunity ? (
              <Link href={voicesPath(voiceCommunity.id) + "#voice-" + encodeURIComponent(user.id)} className="dd-button-primary rounded-full px-4 py-3 text-sm font-semibold">
                Back to {voiceCommunity.name} voices
              </Link>
            ) : !isGuestUser(viewer) && getProfileUserId(viewer) !== user.id && followState?.viewerCanFollow ? (
              <FollowButton targetUserId={user.id} returnPath={`/citizens/${user.id}`} isFollowing={followState.viewerIsFollowing} />
            ) : null}
            <Link
              href={`/people?q=${encodeURIComponent(user.name)}`}
              className="dd-button-secondary inline-flex items-center px-4 py-2 text-sm"
            >
              Find similar profiles
            </Link>
          </div>
        </div>
      </section>

      {voiceCommunity ? null : <>
      <section className="grid gap-4 md:grid-cols-2">
        <section className="dd-panel p-4 sm:p-6">
          <p className="dd-kicker">Reputation</p>
          <h2 className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-text)]">{reputation.tier}</h2>
          <p className="mt-3 text-sm leading-6 text-[color:var(--dd-muted)]">{reputation.summary}</p>
          <div className="mt-4 flex flex-wrap gap-2 text-xs font-semibold">
            <span className="rounded-full bg-[var(--dd-panel-muted)] px-3 py-1 text-[color:var(--dd-secondary)]">Trust label · {reputation.label}</span>
            <span className="rounded-full bg-[var(--dd-panel-muted)] px-3 py-1 text-[color:var(--dd-secondary)]">
              Following · {followState?.followingCount.toLocaleString()}
            </span>
          </div>
        </section>

        <section className="dd-panel p-4 sm:p-6">
          <p className="dd-kicker">Progression</p>
          <h2 className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-text)]">{progression.steps.find((step) => step.state === "current")?.label ?? "Citizen"}</h2>
          <p className="mt-3 text-sm leading-6 text-[color:var(--dd-muted)]">{progression.nextStepRequirement}</p>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {progression.steps.map((step) => (
              <div
                key={step.role}
                className={
                  step.state === "current"
                    ? "dd-inverse rounded-xl p-4"
                    : step.state === "complete"
                      ? "rounded-xl bg-[var(--dd-teal-soft)] p-4 text-[color:var(--dd-teal)]"
                      : "rounded-2xl bg-[var(--dd-panel-muted)] p-4 text-[color:var(--dd-muted)]"
                }
              >
                <p className="text-xs font-semibold uppercase tracking-[0.12em]">{step.label}</p>
                <p className="mt-2 text-sm">
                  {step.state === "current" ? "Current role" : step.state === "complete" ? "Completed" : "Possible next role"}
                </p>
              </div>
            ))}
          </div>
        </section>
      </section>

      <Suspense
        fallback={
          <section className="dd-panel p-4 sm:p-6">
            <p className="text-sm text-[color:var(--dd-muted)]">Loading civic leadership record...</p>
          </section>
        }
      >
        <CivicLeadershipRecord userId={user.id} variant="light" />
      </Suspense>

      <Suspense fallback={<PublicCitizenActivityFallback />}>
        <PublicCitizenActivitySection userId={user.id} />
      </Suspense>
      </>}
    </div>
  );
}
