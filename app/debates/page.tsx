import { IssueDebateIntro, IssueUnavailable } from "@/components/domain/issue-debate";
import { matchesTopic } from "@/lib/issue-tracker/topics";
import { issueForumPath, issueMotion, localIssue } from "@/lib/participation/issue";
import { MoreNewsQuestions, NewsQuestion } from "@/components/domain/news-question";
import { publishedQuestions } from "@/lib/news/public";
import { isNewsPromptSlug, localQuestions } from "@/lib/participation/forum";
import { ForumNav, accent, secondary, muted } from "@/components/domain/participation";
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

export default async function DebatesPage({ searchParams }: { searchParams: Promise<{ issue?: string; group?: string; round?: string; from?: string; communityId?: string }> }) {
  const params = await searchParams;
  if (params.issue !== undefined) {
    const issue = localIssue(params.issue, params.communityId);
    if (!issue || params.from !== undefined || params.round !== undefined || params.group !== undefined) return <IssueUnavailable />;
    const [feed, published] = await Promise.all([readVideoFeed(), publishedQuestions(issue.communityId)]);
    const prompt = localQuestions(issue.communityId, published).find(q => matchesTopic(issue, q.title));
    const motion = prompt ? { question: prompt.question, a: prompt.sideA, b: prompt.sideB } : issueMotion(issue);
    const trusted = feed.viewer?.trusted;
    return <div className="mx-auto max-w-6xl space-y-6 pb-10 [overflow-wrap:anywhere]" data-video-debates>
      <ForumNav current="debates" place={issue.communityId} />
      <IssueDebateIntro issue={issue} video />
      <section className="dd-panel space-y-3 p-5">
        <p className="dd-kicker">Suggested video debate · Public</p>
        <h2 className="text-xl font-bold">{motion.question}</h2>
        {prompt && <Link className={accent} href={prompt.storyHref}>Read the story and sources</Link>}
        <p className={muted}>{trusted
          ? "Edit the question and both positions before recording. The round queue includes other topics."
          : "Trusted voices can open a video debate. Anyone can read the public text debate."}</p>
        <div className="flex flex-wrap gap-2">
          {!feed.viewer && <Link className={secondary} href={"/auth?next=" + encodeURIComponent(issueForumPath("debates", issue))}>Sign in to check video access</Link>}
          {!trusted && <Link className={secondary} href="/voices#service">How to post a video</Link>}
          <Link className={secondary} href={"/debates?communityId=" + issue.communityId}>Browse all video debates</Link>
        </div>
      </section>
      {trusted && <VideoDebates key={issue.id} feed={feed} initialTopic={motion} />}
    </div>;
  }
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
