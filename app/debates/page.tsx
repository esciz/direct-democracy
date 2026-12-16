import Link from "next/link";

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

export default async function DebatesPage({ searchParams }: { searchParams: Promise<{ round?: string; from?: string }> }) {
  const params = await searchParams;
  const user = await getCurrentUser();
  const [debates, recommendedDebates, feed] = await Promise.all([
    getPhaseOneDebates().catch(() => []),
    getRecommendedDebatesForUser(user.id, { limit: 3 }).catch(() => []),
    readVideoFeed(),
  ]);

  const from = debates.find(d => d.id === params.from);
  return (
    <div className="mx-auto max-w-[66rem] space-y-7 pb-10" data-video-debates>
      <VideoDebates feed={feed} initialRound={params.round} initialTopic={from && {
        question: from.title, a: from.sideAName, b: from.sideBName,
      }} />
      {(debates.length > 0 || recommendedDebates.length > 0 || canUserCreateDebate(user)) && <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold">Written debates</h2>
        {canUserCreateDebate(user) && <Link href="/debates/new" className="dd-button-secondary rounded-full px-4 py-3 text-sm font-semibold">Start written debate</Link>}
      </div>}
      <RecommendedDebatePanel
        title="Recommended for your civic record"
        description="These invitations reflect issues you follow."
        recommendations={recommendedDebates}
      />

      <section className="grid gap-4 lg:grid-cols-2">
        {debates.length ? (
          debates.map((debate) => (
            <article key={debate.id} className="rounded-[1.75rem] border border-white/70 bg-white/90 p-6 shadow-card backdrop-blur">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-violet-50 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-violet-700">
                  Debate
                </span>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                  {formatDateLabel(debate.createdAt)}
                </span>
              </div>
              <div className="mt-4 space-y-3">
                {debate.issueText ? <p className="text-sm font-medium text-slate-500">{debate.issueText}</p> : null}
                <h2 className="text-xl font-semibold text-ink">{debate.title}</h2>
                <p className="text-sm leading-7 text-slate-700">{debate.description}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl bg-slate-50 p-4">
                    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Side A</p>
                    <p className="mt-2 text-sm font-semibold text-ink">{debate.sideAName}</p>
                  </div>
                  <div className="rounded-2xl bg-slate-50 p-4">
                    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Side B</p>
                    <p className="mt-2 text-sm font-semibold text-ink">{debate.sideBName}</p>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-4">
                  <p className="text-sm text-slate-500">
                    {debate.statementCount} statement{debate.statementCount === 1 ? "" : "s"}
                  </p>
                  <Link href={`/debates/${debate.id}`} className="text-sm font-semibold text-civic-700 hover:text-civic-900">
                    View debate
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
