import Link from "next/link";
import { ArrowLeft, ArrowRight, BookOpen } from "lucide-react";

import { changeVoiceFollow } from "@/app/voices/actions";
import { CivicAvatar } from "@/components/domain/civic-avatar";
import { ContentReportControlServer } from "@/components/domain/content-report-control-server";
import { FormSubmitButton } from "@/components/ui/form-submit-button";
import type { CivicItem } from "@/lib/civic/activity";
import { getCommunityById } from "@/lib/community/communities";
import type { Voice } from "@/lib/profile/local-voices";
import { voiceProfilePath, voicesPath } from "@/lib/profile/voice-policy";

const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" });
const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles", timeZoneName: "short" });
const link = "inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-[var(--dd-blue)] hover:underline";
const muted = "text-[var(--dd-muted)]";

type PersonProps = { person: Voice; communityId: string; compact?: boolean; followingOnly?: boolean; enabled?: boolean };

function Identity({ person, communityId, compact }: PersonProps) {
  return (
    <Link href={voiceProfilePath(person.id, communityId)} className="flex min-w-0 flex-1 basis-40 items-center gap-2.5 hover:underline">
      <CivicAvatar name={person.name} entityType="citizen" size={compact ? "sm" : "md"} />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className="block font-semibold">{person.name}</span>
        <span className={"block text-xs leading-5 " + muted}>
          @{person.username}
          {person.followers !== null && !compact ? " · " + person.followers.toLocaleString("en-US") +
            (person.followers === 1 ? " follower" : " followers") : ""}
        </span>
      </span>
    </Link>
  );
}

function Resume({ person }: { person: Voice }) {
  return (
    <Link href={voiceProfilePath(person.id) + "#civic-resume"} className={link}>
      <BookOpen size={15} aria-hidden /> Civic résumé<span className="sr-only"> for {person.name}</span>
    </Link>
  );
}

function Follow({ person, enabled, communityId, followingOnly }: PersonProps) {
  if (person.own) return <Link href="/profile" className={link}>Your profile</Link>;
  if (!enabled) return null;
  return (
    <form action={changeVoiceFollow} aria-label={"Following options for " + person.name}>
      <input type="hidden" name="target" value={person.id} />
      <input type="hidden" name="community" value={communityId} />
      <input type="hidden" name="view" value={followingOnly ? "following" : "all"} />
      <input type="hidden" name="intent" value={person.following ? "unfollow" : "follow"} />
      <FormSubmitButton
        idleLabel={<>{person.following ? "Unfollow" : "Follow"}<span className="sr-only"> {person.name}</span></>}
        pendingLabel="Saving…"
        className={"px-4 py-2 text-sm disabled:opacity-60 " + (person.following ? "dd-button-secondary" : "dd-button-primary")}
      />
    </form>
  );
}

type ContributionProps = { entry: CivicItem; accountId?: string; compact?: boolean; full?: boolean };

function Contribution({ entry, accountId, compact, full }: ContributionProps) {
  const date = new Date(entry.date);
  const place = full && entry.communityId ? getCommunityById(entry.communityId)?.name : undefined;
  const title = entry.title.trim();
  const text = entry.text.trim();
  return (
    <div className="min-w-0 [overflow-wrap:anywhere]">
      <div className={"flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-5 " + muted}>
        <span className="font-semibold text-[var(--dd-teal)]">{entry.kind}</span>
        {place && <span>{place}</span>}
        <time dateTime={entry.date}>{day.format(date)}{full && " · " + time.format(date)}</time>
        {!compact && entry.kind === "Post" && entry.postId && accountId ? (
          <ContentReportControlServer targetType="post" userId={accountId} targetId={entry.postId} compact />
        ) : null}
      </div>
      <Link href={entry.href} className="group mt-1 block">
        <span className={"font-semibold group-hover:underline " + (compact ? "line-clamp-1 text-sm" :
          full ? "line-clamp-3 text-lg leading-6" : "line-clamp-2 text-sm leading-5")}>
          {title || text || "View contribution"}
        </span>
        {!compact && title && text && title !== text ? (
          <span className={"mt-1 text-sm leading-6 " + muted + (full ? " line-clamp-5" : " line-clamp-2")}>{text}</span>
        ) : null}
      </Link>
    </div>
  );
}

export function VoiceCard(props: PersonProps & { accountId?: string }) {
  const { person, compact } = props;
  return (
    <article id={"voice-" + person.id} className={compact ? "min-w-0 py-3" : "dd-tile flex min-w-0 flex-col p-4 sm:p-5"}>
      <div className="flex flex-wrap items-center gap-3">
        <Identity {...props} />
        <Follow {...props} />
      </div>
      {person.issues.length && (!compact || !person.activity.length) ? (
        <p className="mt-3 line-clamp-2 break-words text-sm text-[var(--dd-teal)]">{person.issues.join(" · ")}</p>
      ) : null}
      {person.activity.length ? (
        <div className={compact ? "mt-2" : "mt-2 divide-y divide-[var(--dd-border)]"}>
          {person.activity.slice(0, compact ? 1 : 3).map((entry, index) => (
            <div key={entry.href + index} className={compact ? undefined : "py-3"}>
              <Contribution entry={entry} compact={compact} accountId={props.accountId} />
            </div>
          ))}
        </div>
      ) : null}
      {!compact && (
        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-4 border-t border-[var(--dd-border)] pt-2">
          <Resume person={person} />
          <Link href={voiceProfilePath(person.id, props.communityId)} className={link}>View profile <ArrowRight aria-hidden size={14} /></Link>
        </div>
      )}
    </article>
  );
}

type FeedProps = { voices: Voice[]; items: CivicItem[]; accountId?: string; communityId: string; page: number; partial: boolean };

export function FollowingFeed({ voices, items, accountId, communityId, page, partial }: FeedProps) {
  const byProfile = new Map(voices.map(person => [person.id, person]));
  const pageSize = 16;
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.max(1, Math.min(pages, Number.isSafeInteger(page) ? page : 1));
  const href = (index: number) => voicesPath(communityId, true) + "&page=" + index + "#following-feed";
  return (
    <div className="mt-4 grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(19rem,0.48fr)]">
      <div id="following-feed" className="min-w-0 scroll-mt-32">
        {items.length ? (
          <ol aria-label="Latest public activity" className="grid min-w-0 gap-3">
            {items.slice((current - 1) * pageSize, current * pageSize).map((entry, index) => {
              const person = byProfile.get(entry.profileId);
              return person && (
                <li key={entry.href + index} className="dd-tile space-y-3 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <Identity person={person} communityId={communityId} compact />
                    <Resume person={person} />
                  </div>
                  <Contribution entry={entry} accountId={accountId} full />
                  <Link className={link} href={entry.href}>
                    {entry.kind === "Comment" || entry.kind === "Debate" ? "Read discussion" : "View contribution"}
                    <ArrowRight aria-hidden size={14} />
                  </Link>
                </li>
              );
            })}
          </ol>
        ) : (
          <div className="dd-panel p-5">
            <h3 className="font-semibold">{partial ? "Activity couldn’t be loaded" : "No public activity to show yet"}</h3>
            <p className={"mt-2 text-sm leading-6 " + muted}>
              {partial ? "Try again later. You can still open a public profile." : "New public contributions from people you follow will appear here."}
            </p>
            <Link href={voicesPath(communityId)} className={link}>Find more voices <ArrowRight size={14} aria-hidden /></Link>
          </div>
        )}
        {pages > 1 && (
          <nav aria-label="Activity pages" className="mt-4 flex flex-wrap items-center justify-between gap-3">
            {current > 1 && <Link className={link} href={href(current - 1)}><ArrowLeft size={14} aria-hidden /> Newer</Link>}
            <span className={"text-sm " + muted}>Page {current} of {pages}</span>
            {current < pages && <Link className={link} href={href(current + 1)}>Older <ArrowRight size={14} aria-hidden /></Link>}
          </nav>
        )}
      </div>
      <aside className="dd-panel order-first p-4 lg:order-none">
        <h3 className="font-semibold">People you follow <span className="text-[var(--dd-teal)]">({voices.length})</span></h3>
        <ul className="mt-2 max-h-52 divide-y divide-[var(--dd-border)] overflow-y-auto pr-1 lg:max-h-[32rem]">
          {voices.map(person => (
            <li key={person.id} className="min-w-0 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Identity person={person} communityId={communityId} compact />
                <Follow person={person} communityId={communityId} followingOnly enabled />
              </div>
              {!person.activity.length && <Resume person={person} />}
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
