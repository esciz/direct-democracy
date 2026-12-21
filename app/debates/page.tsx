import { MoreNewsQuestions, NewsQuestion } from "@/components/domain/news-question";
import { publishedQuestions } from "@/lib/news/public";
import { isNewsPromptSlug, localQuestions } from "@/lib/participation/forum";
import { ForumNav } from "@/components/domain/participation";
import Link from "next/link";
import { ArrowRight, MessagesSquare } from "lucide-react";

import { RecommendedDebatePanel } from "@/components/domain/recommended-debate-panel";
import { VideoDebates } from "@/components/domain/video-debates";
import { readVideoFeed } from "@/lib/debates/video/store";
import { canUserCreateDebate } from "@/lib/auth/guards";
import { getRecommendedDebatesForUser } from "@/lib/debates/recommendations";
import { getCurrentUser } from "@/lib/server/auth-session";
import { getPhaseOneDebates } from "@/lib/debates/store";

function formatDateLabel(value: string) {
  return new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default async function DebatesPage({ searchParams }: { searchParams: Promise<{ round?: string; from?: string; communityId?: string }> }) {
  const params = await searchParams;
  const user = await getCurrentUser();
  const place = params.communityId ?? user.primaryCommunityId ?? "carson-city";
  const [debates, recommendedDebates, feed, published] = await Promise.all([
    getPhaseOneDebates().catch(() => []),
    getRecommendedDebatesForUser(user.id, { limit: 3 }).catch(() => []),
    readVideoFeed(),
    params.round ? [] : publishedQuestions(place),
  ]);

  const newsLink = isNewsPromptSlug(params.from);
  const from = newsLink ? undefined : debates.find(d => d.id === params.from);
  const questions = localQuestions(place, published);
  const featured = from ? undefined : params.from ? questions.find(q => q.slug === params.from) : questions[0];
  const drafting = featured && params.from === featured.slug && feed.viewer?.trusted;
  const initialTopic = drafting ? { question: featured.question, a: featured.sideA, b: featured.sideB } :
    from && { question: from.title, a: from.sideAName, b: from.sideBName };
  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-10" data-video-debates>
      <ForumNav current="debates" place={place} />
      {newsLink && !params.round && !featured && <div role="status" className="dd-panel space-y-2 p-5">
        <p>This question is unavailable in this community.</p>
        <Link className="font-semibold text-[var(--dd-blue)]" href={"/debates?communityId=" + encodeURIComponent(place)}>Browse video debates →</Link>
      </div>}
      {featured && <>
        <section className="dd-panel p-5 sm:p-6">
          <NewsQuestion story={featured} surface="video" canRecord={feed.viewer?.trusted && !drafting} guest={!feed.viewer} />
        </section>
        <MoreNewsQuestions stories={questions.filter(q => q !== featured)} surface="video" />
      </>}
      <VideoDebates key={drafting ? featured.slug : "rounds"} feed={feed} initialRound={params.round} initialTopic={initialTopic} />
      {(debates.length > 0 || recommendedDebates.length > 0 || canUserCreateDebate(user)) && <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-3 text-2xl font-bold tracking-tight"><span className="dd-icon"><MessagesSquare size={21} aria-hidden /></span> Structured debates</h2>
        {canUserCreateDebate(user) && <Link href="/debates/new" className="dd-button-secondary inline-flex min-h-11 items-center rounded-xl px-4 py-2.5 text-sm font-semibold">Set up a structured debate</Link>}
      </div>}
      <RecommendedDebatePanel
        title="Recommended for your civic record"
        description="These invitations reflect issues you follow."
        recommendations={recommendedDebates}
      />

      <section className="grid gap-4 lg:grid-cols-2">
        {debates.length ? (
          debates.map((debate) => (
            <article key={debate.id} className="dd-tile flex flex-col p-5 sm:p-6">
              <div className="flex flex-wrap items-center gap-2">
                <span className="dd-kicker">
                  Debate
                </span>
                <span className="ml-auto text-sm font-medium text-[var(--dd-muted)]">
                  {formatDateLabel(debate.createdAt)}
                </span>
              </div>
              <div className="mt-4 flex flex-1 flex-col gap-3">
                {debate.issueText ? <p className="text-sm font-medium text-[var(--dd-muted)]">{debate.issueText}</p> : null}
                <h3 className="text-xl font-bold tracking-tight">{debate.title}</h3>
                <p className="text-sm leading-6 text-[var(--dd-secondary)]">{debate.description}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="dd-panel-muted p-4">
                    <p className="text-xs font-bold uppercase tracking-wider text-[var(--dd-teal)]">Side A</p>
                    <p className="mt-2 text-sm font-semibold text-[var(--dd-text)]">{debate.sideAName}</p>
                  </div>
                  <div className="dd-panel-muted p-4">
                    <p className="text-xs font-bold uppercase tracking-wider text-[var(--dd-amber)]">Side B</p>
                    <p className="mt-2 text-sm font-semibold text-[var(--dd-text)]">{debate.sideBName}</p>
                  </div>
                </div>
                <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-[var(--dd-border)] pt-3">
                  <p className="text-sm text-[var(--dd-muted)]">
                    {debate.statementCount} statement{debate.statementCount === 1 ? "" : "s"}
                  </p>
                  <Link href={`/debates/${debate.id}`} className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-[var(--dd-blue)] hover:underline">
                    View debate <ArrowRight size={16} aria-hidden />
                  </Link>
                </div>
              </div>
            </article>
          ))
        ) : null}
      </section>
    </div>
  );
}
