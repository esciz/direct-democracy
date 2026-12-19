import Link from "next/link";
import { ArrowRight, Mic2, UsersRound } from "lucide-react";

import { changeVoiceFollow, setVoiceCommunity } from "@/app/voices/actions";
import { CivicAvatar } from "@/components/domain/civic-avatar";
import { ContentReportControlServer } from "@/components/domain/content-report-control-server";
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
};

const dateLabel = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" });

export async function LocalVoices({ communityId, communityName, compact = false, followingOnly = false }: VoiceProps) {
  const data = process.env.DATABASE_URL
    ? await withBoundedFallback(readLocalVoices(communityId, followingOnly, compact).catch(() => null), null, {
        label: "Public resident profiles", timeoutMs: compact ? 1100 : 3000,
      })
    : null;
  const voices = data?.voices ?? [];
  const tag = data?.self?.userTags[0]?.value;
  const canList = data?.self && !data.self.isAnonymousPublic && ["citizen", "trustedCitizen"].includes(data.self.role);
  const directory = voicesPath(communityId);
  const join = data?.viewer ? "/profile" : "/auth";
  const muted = "text-[#c6d6e8]";
  const mint = "text-[#82efd0]";
  const link = "inline-flex items-center gap-1.5 text-sm font-semibold hover:underline focus-visible:outline-offset-4";
  const empty = !data ? "Public profiles are temporarily unavailable."
    : followingOnly ? (data.enabled ? "You haven’t followed a public voice in this area yet." : "Sign in to view the voices you follow.")
    : "No public resident profiles to show here yet.";

  return (
    <section
      aria-label={`Local voices in ${communityName}`}
      className={`min-w-0 rounded-[1.35rem] bg-[#0c203d] text-[#fff] ${compact ? "p-5 sm:p-6" : "p-5 sm:p-7"}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="flex min-w-0 items-center gap-2.5 text-lg font-semibold tracking-tight">
          <UsersRound aria-hidden className={`h-5 w-5 shrink-0 ${mint}`} />
          {compact ? "Local voices" : followingOnly ? "Voices you follow" : "Public resident profiles"}
        </h2>
        {compact ? (
          <Link href={directory} className={`${link} ${mint}`}>Explore voices <ArrowRight aria-hidden size={15} /></Link>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Link href={directory} aria-current={!followingOnly ? "page" : undefined} className="rounded-full px-3 py-2 text-sm font-semibold aria-[current=page]:bg-white/15">Everyone</Link>
            {data?.enabled ? (
              <Link href={voicesPath(communityId, true)} aria-current={followingOnly ? "page" : undefined} className="rounded-full px-3 py-2 text-sm font-semibold aria-[current=page]:bg-white/15">Following</Link>
            ) : null}
          </div>
        )}
      </div>
      {voices.length ? (
        <div className={compact ? "mt-3 divide-y divide-white/15" : "mt-5 grid gap-4 lg:grid-cols-2"}>
          {voices.map((person) => {
            const profile = `/citizens/${encodeURIComponent(person.id)}?from=voices&communityId=${encodeURIComponent(communityId)}`;
            return (
              <article id={`voice-${person.id}`} key={person.id} className={compact ? "min-w-0 py-3" : "min-w-0 rounded-2xl border border-white/15 bg-white/[.04] p-4 sm:p-5"}>
                <div className="flex flex-wrap items-center gap-3">
                  <Link href={profile} className="flex min-w-0 flex-1 basis-36 items-center gap-3 hover:underline">
                    <CivicAvatar name={person.name} entityType="citizen" size={compact ? "sm" : "md"} />
                    <span className="min-w-0">
                      <span className="block break-words text-[15px] font-semibold">{person.name}</span>
                      <span className={`block text-xs leading-5 ${muted}`}>
                        {person.jurisdiction}{person.followers !== null ? ` · ${person.followers.toLocaleString("en-US")} ${person.followers === 1 ? "follower" : "followers"}` : ""}
                      </span>
                    </span>
                  </Link>
                  {person.own ? (
                    <Link href="/profile" className={`${link} ${mint}`}>Your profile</Link>
                  ) : data?.enabled ? (
                    <form action={changeVoiceFollow} aria-label={`Following options for ${person.name}`}>
                      <input type="hidden" name="target" value={person.id} />
                      <input type="hidden" name="community" value={communityId} />
                      <input type="hidden" name="view" value={followingOnly ? "following" : "all"} />
                      <input type="hidden" name="intent" value={person.following ? "unfollow" : "follow"} />
                      <FormSubmitButton
                        idleLabel={<>{person.following ? "Unfollow" : "Follow"}<span className="sr-only"> {person.name}</span></>}
                        pendingLabel="Saving…"
                        className={`rounded-full px-4 py-2 text-sm font-semibold disabled:opacity-60 ${person.following ? "border border-white/30 hover:bg-white/10" : "bg-[#82efd0] text-[#0c203d] hover:bg-[#aaf6e1]"}`}
                      />
                    </form>
                  ) : null}
                </div>
                {person.issues.length && (!compact || !person.activity.length) ? (
                  <p className={`mt-3 line-clamp-2 break-words text-sm ${mint}`}>{person.issues.join(" · ")}</p>
                ) : null}
                {person.activity.slice(0, compact ? 1 : 3).map((entry) => (
                  <div key={entry.kind + entry.id} className="mt-3">
                    <div className={`flex flex-wrap items-center gap-2 text-xs ${muted}`}>
                      {entry.kind} · {dateLabel.format(entry.date)}
                      {!compact && entry.kind === "Post" && data?.viewer ? (
                        <ContentReportControlServer targetType="post" userId={data.viewer.accountId} targetId={entry.id} compact />
                      ) : null}
                    </div>
                    <p className={`mt-1 break-words text-sm leading-6 ${compact ? "line-clamp-1" : "line-clamp-3"}`}>{entry.text}</p>
                  </div>
                ))}
                {!compact ? (
                  <Link className={`mt-4 ${link} ${mint}`} href={profile}>View profile <ArrowRight aria-hidden size={14} /></Link>
                ) : null}
              </article>
            );
          })}
        </div>
      ) : (
        <div className="mt-4 border-t border-white/15 pt-4">
          <p className={`text-sm ${muted}`}>{empty}</p>
          {followingOnly ? (
            <Link href={directory} className={`mt-3 ${link} ${mint}`}>Browse local voices <ArrowRight aria-hidden size={14} /></Link>
          ) : (
            <>
              <h3 className="mt-3 text-xl font-semibold tracking-tight">What should {communityName} do next?</h3>
              <p className={`mt-2 max-w-xl text-sm leading-6 ${muted}`}>
                Pick a meeting item. Explain your position, show the evidence and come back after the vote to share what changed.
              </p>
            </>
          )}
        </div>
      )}
      {!compact && !followingOnly && !canList && !tag ? (
        <div className="mt-5 rounded-2xl border border-white/15 p-4">
          <h3 className="font-semibold">Join local voices</h3>
          <p className={`mt-1 text-sm leading-6 ${muted}`}>Open Profile and privacy to choose public visibility for your resident profile. Then return here and add a community tag to appear in Voices. Browsing stays private.</p>
        </div>
      ) : null}
      {!compact && !followingOnly && (canList || tag) ? (
        <div className="mt-5 flex flex-wrap items-center gap-4 rounded-2xl border border-white/15 p-4">
          <div className="min-w-0 flex-1 basis-56">
            <h3 className="font-semibold">Your public community tag</h3>
            <p className={`mt-1 text-sm leading-6 ${muted}`}>
              {tag ? `Current tag · ${getCommunityById(tag.replace("public-voice-community:", ""))?.name ?? "Other community"}. ` : ""}
              Your tag lists your profile, public priorities and recent local posts and petitions in one community. Remove it to leave this directory. It has no effect on voter eligibility.
            </p>
          </div>
          <form action={setVoiceCommunity} className="flex flex-wrap gap-2">
            <input type="hidden" name="community" value={communityId} />
            {canList && tag !== voiceTag(communityId) ? (
              <FormSubmitButton name="intent" value="list" className="rounded-full bg-[#82efd0] px-4 py-2 text-sm font-semibold text-[#0c203d]" idleLabel={`${tag ? "Move tag to" : "Add tag for"} ${communityName}`} pendingLabel="Saving…" />
            ) : null}
            {tag ? <FormSubmitButton name="intent" value="remove" className="rounded-full border border-white/30 px-4 py-2 text-sm font-semibold" idleLabel="Remove tag" pendingLabel="Saving…" /> : null}
          </form>
        </div>
      ) : null}
      {!followingOnly ? (
        <div className={`mt-4 flex flex-wrap items-center gap-x-5 gap-y-3 ${!compact || voices.length ? "border-t border-white/15 pt-4" : ""}`}>
          <Link href={join} className={`${link} ${mint}`}><Mic2 aria-hidden size={16} />{data?.viewer ? "Edit your public profile" : "Sign in to participate"}</Link>
          <Link className={link} href={compact ? directory + "#service" : `/events?communityId=${encodeURIComponent(communityId)}`}>
            {compact ? "Path to public service" : "Find a meeting"} <ArrowRight aria-hidden size={14} />
          </Link>
        </div>
      ) : null}
      {!compact ? (
        <p className={`mt-4 max-w-3xl text-xs leading-5 ${muted}`}>
          Public profiles appear with recent published local posts and petitions first, then by name. Following saves a profile to your Voices list. Only counts are shown publicly. Votes stay out of this view.
        </p>
      ) : null}
    </section>
  );
}
