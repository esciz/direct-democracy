import Link from "next/link";
import { ArrowRight, Mic2, UsersRound } from "lucide-react";

import { setVoiceCommunity } from "@/app/voices/actions";
import { FollowingFeed, VoiceCard } from "@/components/domain/voice-activity";
import { FormSubmitButton } from "@/components/ui/form-submit-button";
import { getCommunityById } from "@/lib/community/communities";
import { readLocalVoices } from "@/lib/profile/local-voices";
import { voicesPath, voiceTag } from "@/lib/profile/voice-policy";
import { withBoundedFallback } from "@/lib/server/async-fallback";

type VoiceProps = {
  communityId: string;
  communityName: string;
  compact?: boolean;
  followingOnly?: boolean;
  page?: number;
};

export async function LocalVoices({ communityId, communityName, compact = false, followingOnly = false, page = 1 }: VoiceProps) {
  const data = process.env.DATABASE_URL
    ? await withBoundedFallback(readLocalVoices(communityId, followingOnly, compact).catch(() => null), null, {
        label: "Public resident profiles", timeoutMs: compact ? 1400 : followingOnly ? 8000 : 4500,
      })
    : null;
  const voices = data?.voices ?? [];
  const tag = data?.self?.userTags[0]?.value;
  const canList = data?.self && !data.self.isAnonymousPublic && ["citizen", "trustedCitizen", "verified_resident"].includes(data.self.role);
  const directory = voicesPath(communityId);
  const muted = "text-[var(--dd-muted)]";
  const link = "inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-[var(--dd-blue)] hover:underline";
  const tab = "rounded-lg px-3 py-2 text-sm font-semibold text-[var(--dd-muted)] hover:text-[var(--dd-blue)] aria-[current=page]:bg-[var(--dd-blue-soft)] aria-[current=page]:text-[var(--dd-blue)]";
  const empty = !data ? "Public profiles are temporarily unavailable."
    : !followingOnly ? "No residents have listed a public profile here yet."
    : !data.viewer ? "Sign in to see public contributions from people you follow."
    : !data.enabled ? "Your following list couldn’t be loaded. Please try again later."
    : "No public profiles in your following list yet.";

  return (
    <section
      aria-label={followingOnly ? "Following across communities" : "Local voices in " + communityName}
      className={compact ? "dd-inverse min-w-0 rounded-[var(--dd-radius)] p-5 sm:p-6" : "min-w-0"}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="flex min-w-0 items-center gap-2.5 text-lg font-semibold tracking-tight">
          <UsersRound aria-hidden className="h-5 w-5 shrink-0 text-[var(--dd-teal)]" />
          {compact ? "Local voices" : followingOnly ? "Recent public activity" : "Public resident profiles"}
        </h2>
        {compact ? (
          <Link href={directory} className={link}>Explore voices <ArrowRight aria-hidden size={15} /></Link>
        ) : (
          <nav aria-label="Voice views" className="dd-panel flex flex-wrap gap-1 rounded-xl p-1">
            <Link href={directory} aria-current={!followingOnly ? "page" : undefined} className={tab}>Local voices</Link>
            <Link href={voicesPath(communityId, true)} aria-current={followingOnly ? "page" : undefined} className={tab}>Following</Link>
          </nav>
        )}
      </div>
      {!compact && data?.partial && (!followingOnly || data.feed.length > 0) &&
        <p role="status" className="dd-panel-muted mt-3 p-3 text-sm">Some activity is temporarily unavailable. Profiles may be missing recent contributions.</p>}
      {voices.length && data ? (
        followingOnly ? (
          <FollowingFeed voices={voices} items={data.feed} accountId={data.viewer?.accountId} communityId={communityId} page={page} partial={data.partial} />
        ) : (
          <div className={compact ? "mt-3 divide-y divide-white/15" : "mt-4 grid items-stretch gap-4 lg:grid-cols-2"}>
            {voices.map(person => <VoiceCard key={person.id} person={person} accountId={data.viewer?.accountId}
              compact={compact} enabled={data.enabled} communityId={communityId} />)}
          </div>
        )
      ) : (
        <div className={compact ? "mt-4 border-t border-white/15 pt-4" : "dd-panel mt-4 p-5"}>
          <p className={"text-sm " + muted}>{empty}</p>
          {followingOnly ? (
            <div className="mt-3 flex flex-wrap items-center gap-4">
              {data && !data.viewer && <Link href="/auth?next=%2Fvoices%3Fview%3Dfollowing" className="dd-button-primary px-4 py-2.5 text-sm">Sign in</Link>}
              <Link href={directory} className={link}>Browse local voices <ArrowRight aria-hidden size={14} /></Link>
            </div>
          ) : (
            <>
              <h3 className="mt-3 text-xl font-semibold tracking-tight">What should {communityName} do next?</h3>
              <p className={"mt-2 max-w-xl text-sm leading-6 " + muted}>Pick a meeting item, share your perspective and follow up after the vote.</p>
              {!compact && <Link href={"/discussions?communityId=" + encodeURIComponent(communityId)} className={"mt-2 " + link}>Browse discussions <ArrowRight aria-hidden size={14} /></Link>}
            </>
          )}
        </div>
      )}
      {!compact && !followingOnly && !canList && !tag && data ? (
        <div className="dd-panel-muted mt-5 p-4">
          <h3 className="font-semibold">Join local voices</h3>
          <p className={"mt-1 text-sm leading-6 " + muted}>Choose public visibility in Profile and privacy. Then add a community tag here to join the directory.</p>
        </div>
      ) : null}
      {!compact && !followingOnly && (canList || tag) ? (
        <div className="dd-panel-muted mt-5 flex flex-wrap items-center gap-4 p-4">
          <div className="min-w-0 flex-1 basis-56">
            <h3 className="font-semibold">Your public community tag</h3>
            <p className={"mt-1 text-sm leading-6 " + muted}>
              {tag ? "Current tag · " + (getCommunityById(tag.replace("public-voice-community:", ""))?.name ?? "Other community") + ". " : ""}
              Your tag lists your profile, priorities and recent public activity in one community. Remove the tag to leave this directory.
              Your profile visibility, followers and voter eligibility stay the same.
            </p>
          </div>
          <form action={setVoiceCommunity} className="flex max-w-full flex-wrap gap-2">
            <input type="hidden" name="community" value={communityId} />
            {canList && tag !== voiceTag(communityId) ? (
              <FormSubmitButton name="intent" value="list" className="dd-button-primary px-4 py-2 text-sm" idleLabel={(tag ? "Move tag to " : "Add tag for ") + communityName} pendingLabel="Saving…" />
            ) : null}
            {tag ? <FormSubmitButton name="intent" value="remove" className="dd-button-secondary px-4 py-2 text-sm" idleLabel="Remove tag" pendingLabel="Saving…" /> : null}
          </form>
        </div>
      ) : null}
      {!followingOnly ? (
        <div className={"mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 " + (compact && voices.length ? "border-t border-white/15 pt-3" : "")}>
          <Link href={data?.viewer ? "/profile" : "/auth"} className={link}><Mic2 aria-hidden size={16} />{data?.viewer ? "Edit your public profile" : "Sign in to participate"}</Link>
          <Link className={link} href={compact ? directory + "#service" : "/events?communityId=" + encodeURIComponent(communityId)}>
            {compact ? "Path to public service" : "Find a meeting"} <ArrowRight aria-hidden size={14} />
          </Link>
        </div>
      ) : null}
      {!compact ? (
        <p className={"mt-4 max-w-3xl text-xs leading-5 " + muted}>
          {followingOnly ? "Following shows recent contributions across communities, newest first." : "Profiles with recent public contributions appear first, then other profiles by name."}
          {" "}Only follower counts are public. Private discussions and votes stay out of this view.
        </p>
      ) : null}
    </section>
  );
}
