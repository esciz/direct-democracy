import styles from "@/components/domain/profile.module.css";
import { Suspense } from "react";
import Link from "next/link";
import { Activity, ArrowRight, Eye } from "lucide-react";

import { AccountParticipationStatusCard } from "@/components/domain/account-participation-status-card";
import { CivicLeadershipRecord } from "@/components/domain/civic-leadership-record";
import { ParticipationReadinessPanel } from "@/components/domain/participation-readiness-panel";
import { SharePublicLink } from "@/components/domain/share-public-link";
import { getVoiceFollowState } from "@/lib/profile/local-voices";
import { ProfileCivicActivitySection } from "@/components/domain/profile-civic-activity-section";
import { ProfileDetailsForm } from "@/components/domain/profile-details-form";
import { ProfileImagePlaceholder } from "@/components/domain/profile-image-placeholder";
import { PublicVisibilityToggle } from "@/components/domain/public-visibility-toggle";
import { VerificationStatusCard } from "@/components/domain/verification-status-card";
import { hasAdminDashboardPermission } from "@/lib/admin/permissions";
import { signOutCurrentUser } from "@/lib/auth/actions";
import { DEV_ONLY_AUTH_ENABLED } from "@/lib/auth/constants";
import { getSeedUserById } from "@/lib/auth/mock-users";
import { getProfileUserId, isGuestUser } from "@/lib/auth/session";
import { getRoleLabel } from "@/lib/auth/roles";
import { getVerificationLabel } from "@/lib/auth/verification";
import { getCitizenActionDashboard } from "@/lib/citizen-actions/dashboard";
import { getAccountParticipationStatus } from "@/lib/civic-signals/account-participation-status";
import { getParticipationReadiness } from "@/lib/identity/participation-readiness";
import { getOwnerProfileContent } from "@/lib/profile/details";
import { getSafeUserProgressionSummary } from "@/lib/profile/progression";
import { getSafeReputationSummary } from "@/lib/profile/reputation";
import { getCurrentSessionUser, getCurrentUser } from "@/lib/server/auth-session";

type ProfilePageProps = {
  searchParams?: Promise<{
    visibility?: string;
    details?: string;
    externalLinks?: string;
    onboarding?: string;
  }>;
};

function normalizeMediaUrl(value: string | null | undefined) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (trimmed.startsWith("/") || trimmed.startsWith("http://") || trimmed.startsWith("https://")) return trimmed;
  return "";
}

function getPublicProfileHref(role: string, userId: string) {
  if (role === "candidate") return `/candidates/${userId}`;
  if (role === "official") return `/officials/${userId}`;
  return `/citizens/${userId}`;
}

function ProfileStatus({
  label,
  value,
  detail,
  tone = "default",
}: {
  label: string;
  value: string;
  detail: string;
  tone?: "default" | "civic" | "gold";
}) {
  const valueClass = tone === "civic" ? "text-[color:var(--dd-teal)]" : tone === "gold" ? "text-[color:var(--dd-amber)]" : "text-[color:var(--dd-text)]";
  return (
    <div className="min-w-0 py-3 sm:px-4 sm:py-2">
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">{label}</p>
      <p className={`mt-2 text-base font-semibold ${valueClass}`}>{value}</p>
      <p className="mt-1 text-xs leading-5 text-[color:var(--dd-muted)]">{detail}</p>
    </div>
  );
}

function ProfileAction({
  href,
  label,
  detail,
  primary = false,
}: {
  href: string;
  label: string;
  detail: string;
  primary?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`block rounded-xl border px-4 py-3 transition ${
        primary
          ? "dd-inverse hover:brightness-110"
          : "border-[color:var(--dd-border)] hover:border-[color:var(--dd-blue)] hover:bg-[var(--dd-blue-soft)]"
      }`}
    >
      <span className="text-sm font-semibold">{label}</span>
      <span className="mt-1 block text-xs leading-5 text-[color:var(--dd-muted)]">{detail}</span>
    </Link>
  );
}

function ProfileDisclosure({
  title,
  detail,
  children,
}: {
  title: string;
  detail: string;
  children: React.ReactNode;
}) {
  return (
    <details className={styles.disclosure + " group/profile dd-tile"}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-5 sm:px-6">
        <span>
          <span className="block text-base font-semibold text-[color:var(--dd-text)]">{title}</span>
          <span className="mt-1 block text-sm text-[color:var(--dd-muted)]">{detail}</span>
        </span>
        <span className="shrink-0 dd-kicker group-open/profile:hidden">Open</span>
        <span className="hidden shrink-0 dd-kicker group-open/profile:inline">Close</span>
      </summary>
      <div className="space-y-5 border-t border-[color:var(--dd-border)] p-3 sm:p-6">{children}</div>
    </details>
  );
}

export default async function ProfilePage({ searchParams }: ProfilePageProps) {
  const [currentUser, sessionUser] = await Promise.all([getCurrentUser(), getCurrentSessionUser()]);
  const params = searchParams ? await searchParams : undefined;
  const profileContent = await getOwnerProfileContent(currentUser);
  const safeName = currentUser.name ?? "Demo User";
  const safeUsername = currentUser.username ?? "demo-user";
  const safeJurisdiction = currentUser.jurisdictionName ?? "Your jurisdiction";
  const safeBio = currentUser.bio ?? "Add a short bio so neighbors understand the perspective you bring.";
  const safeProfileImageUrl = normalizeMediaUrl(profileContent.profileImageUrl);
  const safeBannerImageUrl = normalizeMediaUrl(profileContent.bannerImageUrl);
  const isBrightProfile = profileContent.profileTheme === "bright";
  const isDaylightProfile = profileContent.profileTheme === "daylight";
  const progression = getSafeUserProgressionSummary(currentUser.role);
  const reputation = getSafeReputationSummary(currentUser);
  const participationReadiness = getParticipationReadiness(currentUser);
  const accountParticipationStatus = await getAccountParticipationStatus(currentUser, { signedIn: Boolean(sessionUser) });
  const actionDashboard = await getCitizenActionDashboard(currentUser);
  const publicProfileHref = getPublicProfileHref(currentUser.role, getProfileUserId(currentUser));
  const verificationLabel = getVerificationLabel(currentUser.verificationState);
  const roleLabel = getRoleLabel(currentUser.role);
  const signedIn = Boolean(sessionUser) && !isGuestUser(currentUser);
  const demoProfile = signedIn && DEV_ONLY_AUTH_ENABLED && currentUser.profileUserId === undefined && Boolean(getSeedUserById(currentUser.id));
  const linkedProfile = signedIn && Boolean(currentUser.profileUserId);
  const canEdit = linkedProfile || demoProfile;
  const isPublicProfile = linkedProfile && !currentUser.isAnonymousPublic;
  const citizen = linkedProfile && ["citizen", "trustedCitizen", "verified_resident"].includes(currentUser.role);
  const audience = citizen && isPublicProfile ? await getVoiceFollowState(getProfileUserId(currentUser)) : null;
  const canChangeVisibility = canEdit && ["citizen", "trustedCitizen", "verified_resident"].includes(currentUser.role);
  const nextProgressionStep = progression.steps.find((step) => step.state === "upcoming")?.label ?? "Complete";
  const canAccessAdminDashboard = hasAdminDashboardPermission(sessionUser, "dataops.view");
  const primaryAction =
    currentUser.verificationState === "voterVerified"
      ? {
          href: "/voting",
          label: "Review your voting cards",
          detail: "Answer the decisions that are ready for you now.",
        }
      : {
          href: "/account/verification#voter-review",
          label: "Complete voter verification",
          detail: "Unlock verified voting, petitions, and messages to officials.",
        };
  const unlinked = "This account has no linked civic profile. Profile changes can’t be saved yet.";
  const errorNotice =
    params?.visibility === "failed" ? "We couldn’t confirm your visibility change. Your profile may still be public. Please try again." :
    params?.visibility === "unlinked" || params?.details === "unlinked" ? unlinked :
    params?.details === "media-format" ? "That file is not a supported image. Choose a JPEG, PNG, or WebP." :
    params?.details === "media-size" ? "That image is too large. Choose a file that is 5 MB or smaller." :
    params?.details === "media-storage" ? "The image could not be saved right now. Your existing profile photo was not changed." :
    params?.externalLinks === "invalid" ? "One or more links were skipped. Use a full web address starting with https:// or http://." :
    null;
  const notice = errorNotice ?? (
    params?.visibility === "updated" && canChangeVisibility && linkedProfile ? "Your public profile visibility was updated." :
    params?.visibility === "demo" && demoProfile ? "Demo visibility changed only in this browser." :
    params?.details === "updated" && canEdit ? "Your profile details were updated." :
    params?.onboarding === "started" ? "Welcome. Start with the action below, then fill in profile details when you are ready." :
    null
  );

  return (
    <div className={styles.profile + " space-y-5"}>
      {notice ? (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            errorNotice
              ? "border-rose-300/20 bg-[var(--dd-danger-soft)] text-[color:var(--dd-danger)]"
              : "border-cyan-300/20 bg-[var(--dd-blue-soft)] text-[color:var(--dd-blue)]"
          }`}
          role={errorNotice ? "alert" : "status"}
        >
          {notice}
        </div>
      ) : null}

      <section
        className={`dd-panel overflow-hidden ${isBrightProfile ? "dd-night-palette" : isDaylightProfile ? "dd-day-palette" : "dd-inverse"}`}
        style={
          isBrightProfile
            ? {
                background: "#101522",
                borderColor: "rgba(255, 138, 112, 0.34)",
                boxShadow: "0 28px 70px -44px rgba(255, 138, 112, 0.72)",
              }
            : isDaylightProfile
              ? {
                  background: "#ffffff",
                  borderColor: "rgba(31, 94, 168, 0.2)",
                  boxShadow: "0 28px 70px -48px rgba(31, 94, 168, 0.48)",
                }
              : undefined
        }
      >
        {safeBannerImageUrl ? (
          <div
            className="relative h-28 border-b border-[color:var(--dd-border)] bg-slate-950 bg-cover bg-center sm:h-36"
            style={{ backgroundImage: `url("${safeBannerImageUrl}")` }}
            role="img"
            aria-label={`${safeName}'s cover photo`}
          >
            <div className={`dd-media-overlay absolute inset-0 ${isBrightProfile ? "bg-[#17101e]/20" : "bg-slate-950/35"}`} />
          </div>
        ) : null}
        {isBrightProfile || isDaylightProfile ? (
          <div className="flex h-1.5" aria-hidden="true">
            <span className={`flex-1 ${isDaylightProfile ? "bg-[#c72f45]" : "bg-[#ff8a70]"}`} />
            <span className={`flex-1 ${isDaylightProfile ? "bg-white" : "bg-[#54d6d0]"}`} />
            <span className={`flex-1 ${isDaylightProfile ? "bg-[#1f5ea8]" : "bg-[#b9f66b]"}`} />
            <span className={`flex-1 ${isDaylightProfile ? "bg-[#e66b24]" : "bg-[#ffd166]"}`} />
            {isDaylightProfile ? <span className="flex-1 bg-[#0f766e]" /> : null}
          </div>
        ) : null}
        <div className="grid gap-5 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(15rem,0.44fr)]">
          <div className="flex min-w-0 flex-col gap-5 sm:flex-row sm:items-start">
            <div
              className={
                safeBannerImageUrl
                  ? `relative -mt-14 w-fit shrink-0 rounded-full p-1 shadow-md ${
                      isBrightProfile ? "bg-[#ffd166]" : isDaylightProfile ? "bg-[#fff] ring-2 ring-[#1f5ea8]/20" : "bg-[#08101e]"
                    }`
                  : ""
              }
            >
              <ProfileImagePlaceholder name={safeName} size="lg" imageUrl={safeProfileImageUrl || undefined} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                    isBrightProfile
                      ? "border-[#b9f66b]/30 bg-[#b9f66b]/10 text-[#d8ffa8]"
                      : "dd-chip-accent"
                  }`}
                >
                  {verificationLabel}
                </span>
                <span
                  className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                    isBrightProfile
                      ? "border-[#54d6d0]/30 bg-[#54d6d0]/10 text-[#8ceae6]"
                      : "dd-chip"
                  }`}
                >
                  {roleLabel}
                </span>
              </div>
              <h1 className="dd-title mt-3">{safeName}</h1>
              <p className="mt-2 text-sm text-[color:var(--dd-muted)]">
                @{safeUsername} · {safeJurisdiction}
              </p>
              <p className="mt-3 max-w-3xl text-sm leading-6 text-[color:var(--dd-secondary)]">{safeBio}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {isPublicProfile ? (
                  <Link href={publicProfileHref} className="dd-button-secondary inline-flex items-center gap-2 px-4 py-2.5 text-sm">
                    <Eye size={16} aria-hidden="true" />
                    View public profile
                  </Link>
                ) : (
                  <a href="#profile-visibility" className="dd-button-secondary inline-flex items-center gap-2 px-4 py-2.5 text-sm">
                    <Eye size={16} aria-hidden="true" />
                    Profile privacy
                  </a>
                )}
                <Link
                  href="/profile/activity"
                  className={`inline-flex items-center gap-2 rounded-lg border bg-[var(--dd-panel-muted)] px-4 py-2.5 text-sm font-semibold text-[color:var(--dd-text)] ${
                    isBrightProfile ? "border-[#ffd166]/25 hover:border-[#ffd166]/55" : "border-[color:var(--dd-border)] hover:border-cyan-300/24"
                  }`}
                >
                  <Activity size={16} aria-hidden="true" />
                  All activity
                </Link>
              </div>
            </div>
          </div>

          <aside className={styles.next + " hidden lg:block"}>
            <p
              className={`text-xs font-semibold uppercase tracking-[0.16em] ${
                isBrightProfile ? "text-[#ffd166]" : "text-[color:var(--dd-teal)]"
              }`}
            >
              Next step
            </p>
            <h2 className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-text)]">{primaryAction.label}</h2>
            <p className="mt-2 text-sm leading-6 text-[color:var(--dd-muted)]">{primaryAction.detail}</p>
            <Link
              href={primaryAction.href}
              className={`mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-semibold ${
                isBrightProfile ? "bg-[#ff8a70] text-[#1d1010] hover:bg-[#ff9c86]" : "dd-button-primary"
              }`}
            >
              Continue
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </aside>
        </div>

        <div className="grid divide-y divide-[color:var(--dd-border)] border-t border-[color:var(--dd-border)] px-4 py-1 sm:grid-cols-3 sm:divide-x sm:divide-y-0 sm:py-3">
          <ProfileStatus
            label="Voting access"
            value={currentUser.verificationState === "voterVerified" ? "Ready" : "Verification needed"}
            detail={currentUser.verificationState === "voterVerified" ? "Verified participation is available." : "Finish verification before voter-only actions."}
            tone="civic"
          />
          <ProfileStatus
            label="Public profile"
            value={demoProfile ? "Demo only" : !linkedProfile ? "Unavailable" : isPublicProfile ? "Visible" : "Private"}
            detail={demoProfile ? "Visibility applies only in this browser." : !signedIn ? "Sign in to manage your profile." :
              !linkedProfile ? "No civic profile is linked." : isPublicProfile ? "People can find your profile." : "Your profile is hidden from public browsing."}
          />
          <ProfileStatus
            label="Watchlist"
            value={`${actionDashboard.totals.followedItems} followed`}
            detail={`${actionDashboard.totals.updateEligibleItems} item${actionDashboard.totals.updateEligibleItems === 1 ? "" : "s"} may have an update.`}
            tone="gold"
          />
        </div>
      </section>

      {citizen && <section className="dd-panel space-y-4 p-5 sm:p-6" id="civic-resume">
        <h2 className="text-xl font-bold">Your civic résumé</h2>
        <p className="text-sm leading-6 text-[var(--dd-secondary)]">{isPublicProfile ?
          "Your public contributions appear here automatically. Share your résumé so people can follow your work across communities." :
          "Your résumé is private. Make your profile public to let others follow your work, then choose a community on Voices to appear in its directory."}</p>
        <div className="flex flex-wrap items-center gap-3">
          {isPublicProfile ? <>
            <Link className="dd-button-primary inline-flex min-h-11 items-center px-4 py-2 text-sm" href={publicProfileHref + "#civic-resume"}>View civic résumé</Link>
            <SharePublicLink path={publicProfileHref} label="Copy résumé link" />
            {audience?.followers != null && <span className="text-sm font-semibold">{audience.followers} {audience.followers === 1 ? "follower" : "followers"}</span>}
          </> : <Link href="#profile-visibility" className="dd-button-secondary inline-flex min-h-11 items-center px-4 py-2 text-sm">Profile visibility</Link>}
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-3 text-sm font-bold text-[var(--dd-blue)]">
          <Link href="/voices">Local directory</Link><Link href="/voices?view=following">Following</Link>
          <Link href="/statements">Statement checks</Link>
        </div>
      </section>}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(18rem,0.75fr)]">
        <section className="dd-panel p-4 sm:p-6 lg:col-start-1 lg:row-start-1">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="dd-kicker">Watchlist</p>
              <h2 className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-text)]">What you follow</h2>
            </div>
            <Link href="/profile/updates" className="text-sm font-semibold text-[color:var(--dd-blue)] hover:underline">
              View all updates
            </Link>
          </div>

          {actionDashboard.items.length ? (
            <div className="mt-5 divide-y divide-[color:var(--dd-border)] border-y border-[color:var(--dd-border)]">
              {actionDashboard.items.slice(0, 5).map((item) => (
                <article key={item.id} className="py-4">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold uppercase tracking-[0.14em] text-[color:var(--dd-muted)]">{item.label}</span>
                    <span className={item.sourceBacked ? "text-[color:var(--dd-teal)]" : "text-[color:var(--dd-amber)]"}>
                      {item.sourceBacked ? "Verified source" : "Limited source"}
                    </span>
                  </div>
                  <div className="mt-2 flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-sm font-semibold text-[color:var(--dd-text)]">{item.title}</h3>
                      <p className="mt-1 line-clamp-2 text-sm leading-6 text-[color:var(--dd-muted)]">{item.summary}</p>
                    </div>
                    <Link href={item.href} className="shrink-0 text-sm font-semibold text-[color:var(--dd-blue)] hover:underline">
                      Open
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="mt-5 border-y border-dashed border-[color:var(--dd-border)] py-5 text-sm leading-6 text-[color:var(--dd-muted)]">
              Your watchlist is empty. Follow an issue, meeting, community, or public decision to see updates here.
            </div>
          )}
        </section>

        <section className="dd-panel p-4 sm:p-6 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <p className="dd-kicker">Quick links</p>
          <h2 className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-text)]">Next steps</h2>
          <div className="mt-5 grid gap-3">
            <ProfileAction href={primaryAction.href} label={primaryAction.label} detail={primaryAction.detail} primary />
            <ProfileAction href="/profile/updates" label="Check your updates" detail="See what changed on your watchlist." />
            <ProfileAction href="/discussions" label="Join a discussion" detail="Debate a question or add a public comment." />
            <ProfileAction href="/groups" label="My groups" detail="Manage local affiliations and group debates." />
            <ProfileAction href="/voices" label="Path to public service" detail="See trusted voice requirements and next steps." />
            <ProfileAction href="/explore" label="Explore civic records" detail="Find issues, people, elections, meetings, and groups." />
            <ProfileAction href="/feedback" label="Send feedback" detail="Tell us what is confusing or missing." />
          </div>
        </section>
        <div className="lg:col-start-1 lg:row-start-2">
          <Suspense
            fallback={
              <section className="dd-panel p-4 sm:p-6">
                <p className="text-sm text-[color:var(--dd-muted)]">Loading recent activity...</p>
              </section>
            }
          >
            <ProfileCivicActivitySection userId={currentUser.id} />
          </Suspense>
        </div>
      </div>

      <Suspense
        fallback={
          <section className="dd-panel p-4 sm:p-6">
            <p className="text-sm text-[color:var(--dd-muted)]">Loading your civic leadership record...</p>
          </section>
        }
      >
        <CivicLeadershipRecord userId={currentUser.id} isOwner />
      </Suspense>

      <div className="space-y-3">
        <ProfileDisclosure title="Profile and privacy" detail="Edit your photos, priorities, public details, links, and visibility.">
          <div id="profile-visibility" className="scroll-mt-24 space-y-5" tabIndex={-1}>
            {canChangeVisibility ? (
              <PublicVisibilityToggle isPublic={!currentUser.isAnonymousPublic} />
            ) : null}
            {canEdit ? <>
              <div className="dd-panel-muted space-y-2 p-4 text-sm leading-6">
                <p>{demoProfile ? "Demo edits last only for this browser session." :
                  "Favorite spots, identity tags, political affiliation and external links stay in this browser session. They may disappear when it ends."}</p>
                <p>Hiding your profile does not revoke previously shared photo links or cached copies.</p>
              </div>
              <ProfileDetailsForm user={currentUser} content={profileContent} />
            </> : signedIn ? <p className="text-sm">{unlinked}</p> :
              <Link href="/auth" className="dd-button-primary inline-flex items-center px-4 py-2 text-sm">Sign in to edit your profile</Link>}
          </div>
        </ProfileDisclosure>

        <ProfileDisclosure title="Voting access" detail="Review verification, account status, and anything blocking participation.">
          <VerificationStatusCard user={currentUser} content={profileContent} />
          <AccountParticipationStatusCard status={accountParticipationStatus} />
          <ParticipationReadinessPanel summary={participationReadiness} />
        </ProfileDisclosure>

        <ProfileDisclosure title="Progress and reputation" detail="See milestones and how your public participation is summarized.">
          <div className="grid gap-4 sm:grid-cols-3">
            <ProfileStatus label="Current role" value={getRoleLabel(progression.currentRole)} detail="Your current participation level." />
            <ProfileStatus label="Milestones" value={`${progression.completedStepCount} of ${progression.steps.length}`} detail="Completed participation milestones." tone="civic" />
            <ProfileStatus label="Next milestone" value={nextProgressionStep} detail={progression.nextStepRequirement} tone="gold" />
          </div>
          <div className="border-t border-[color:var(--dd-border)] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Reputation</p>
                <p className="mt-2 text-lg font-semibold text-[color:var(--dd-text)]">{reputation.label}</p>
              </div>
              <Link href="/profile/reputation" className="dd-button-secondary rounded-lg px-4 py-2.5 text-sm font-semibold">
                View details
              </Link>
            </div>
            <p className="mt-3 text-sm leading-6 text-[color:var(--dd-muted)]">{reputation.summary}</p>
          </div>
        </ProfileDisclosure>

        <ProfileDisclosure title="Account" detail="Manage account access or sign out.">
          <div className="flex flex-wrap gap-3">
            {canAccessAdminDashboard ? (
              <Link href="/admin" className="dd-button-secondary rounded-lg px-4 py-2.5 text-sm font-semibold">
                Admin dashboard
              </Link>
            ) : null}
            <form action={signOutCurrentUser}>
              <button type="submit" className="min-h-11 rounded-xl bg-[var(--dd-danger-soft)] px-4 py-2.5 text-sm font-semibold text-[color:var(--dd-danger)] hover:underline">
                Sign out
              </button>
            </form>
          </div>
        </ProfileDisclosure>
      </div>
    </div>
  );
}
