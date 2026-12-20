import Link from "next/link";
import { ArrowLeft, ArrowRight, BadgeCheck, History, List, Vote } from "lucide-react";
import { isGuestUser } from "@/lib/auth/session";

import { ParticipationReadinessPanel } from "@/components/domain/participation-readiness-panel";
import { VoteCard } from "@/components/domain/vote-card";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { canUserVote } from "@/lib/auth/guards";
import { getParticipationActivationRuntime } from "@/lib/civic-signals/participation-activation";
import { getVerificationLabel } from "@/lib/auth/verification";
import { getVotingQuestionWindow } from "@/lib/feed/quick-votes";
import { getParticipationReadiness } from "@/lib/identity/participation-readiness";
import { getCurrentUser } from "@/lib/server/auth-session";
import type { VoteQuestionCardSummary } from "@/types/domain";

type VotingPageProps = {
  searchParams?: Promise<{
    filter?: string;
    index?: string;
    question?: string;
    voted?: string;
    voteError?: string;
  }>;
};

type VotingFilter = "all" | "people" | "issues" | "cases";

function normalizeFilter(value: string | undefined): VotingFilter {
  if (value === "people" || value === "issues" || value === "cases") {
    return value;
  }

  return "all";
}

function getQueueHref(filter: VotingFilter, index: number) {
  const params = new URLSearchParams();
  params.set("filter", filter);
  params.set("index", String(Math.max(0, index)));
  return `/voting?${params.toString()}`;
}

function parseActiveIndex(value: string | undefined, total: number) {
  const parsed = Number.parseInt(value ?? "0", 10);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.min(parsed, Math.max(total - 1, 0));
}

function EmptyState({ children }: { children?: string }) {
  return (
    <div className="dd-panel rounded-3xl p-5 text-sm leading-6 text-[var(--dd-muted)]">
      {children ?? "No verified real-data content available yet for this jurisdiction."}
    </div>
  );
}

function ParticipationSignalSummary({
  sourceBackedQuestions,
  verifiedResponses,
  publicSegments,
  suppressedSegments,
}: {
  sourceBackedQuestions: number;
  verifiedResponses: number;
  publicSegments: number;
  suppressedSegments: number;
}) {
  const metrics = [
    { label: "Source-backed questions", value: sourceBackedQuestions.toLocaleString(), detail: "Reviewed civic records only" },
    { label: "Verified responses", value: verifiedResponses.toLocaleString(), detail: "Eligible for aggregate signal" },
    { label: "Public cohorts", value: publicSegments.toLocaleString(), detail: "Large enough to publish" },
    { label: "Suppressed cohorts", value: suppressedSegments.toLocaleString(), detail: "Hidden by privacy threshold" },
  ];

  return (
    <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {metrics.map((metric) => (
        <article key={metric.label} className="dd-tile p-4">
          <p className="dd-kicker">{metric.label}</p>
          <p className="mt-2 text-2xl font-bold">{metric.value}</p>
          <p className="mt-1 text-xs leading-5 text-[var(--dd-muted)]">{metric.detail}</p>
        </article>
      ))}
    </section>
  );
}

function CivicQuestionsSection({
  activeQuestion,
  total,
  canVote,
  filter,
  activeIndex,
}: {
  activeQuestion: VoteQuestionCardSummary | null;
  total: number;
  canVote: boolean;
  filter: VotingFilter;
  activeIndex: number;
}) {
  const tabs = [
    { label: "All", href: getQueueHref("all", 0), active: filter === "all" },
    { label: "People", href: getQueueHref("people", 0), active: filter === "people" },
    { label: "Issues", href: getQueueHref("issues", 0), active: filter === "issues" },
    { label: "Cases / Elections", href: getQueueHref("cases", 0), active: filter === "cases" },
  ];
  const previousIndex = activeIndex <= 0 ? total - 1 : activeIndex - 1;
  const nextIndex = activeIndex >= total - 1 ? 0 : activeIndex + 1;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Civic Questions</h2>
          <p className="mt-1 text-sm leading-6 text-[var(--dd-muted)]">
            Each question comes from a reviewed Nevada public record.
          </p>
        </div>
        <Link href="/voting/history" className="dd-button-secondary inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold">
          <History size={16} aria-hidden /> Voting history
        </Link>
      </div>
      <FilterTabs tabs={tabs} />
      {total ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="dd-kicker">
                Question {activeIndex + 1} of {total}
              </p>
              <progress className="mt-2 block h-1.5 w-40 max-w-full accent-[var(--dd-blue)]" aria-label="Question position" value={activeIndex + 1} max={total} />
            </div>
            <Link
              href={`/voting/all?filter=${filter}`}
              className="dd-button-secondary inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold"
            >
              <List size={16} aria-hidden /> View all / {total}
            </Link>
          </div>
          {activeQuestion ? <VoteCard featured key={activeQuestion.id} question={activeQuestion} canAnswer={canVote} returnPath={getQueueHref(filter, activeIndex)} /> : null}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              href={getQueueHref(filter, previousIndex)}
              className="dd-button-secondary inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold"
            >
              <ArrowLeft size={16} aria-hidden /> Back
            </Link>
            <div className="flex flex-wrap gap-2">
              <Link
                href={getQueueHref(filter, nextIndex)}
                className="dd-button-secondary inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold"
              >
                Skip
              </Link>
              <Link href={getQueueHref(filter, nextIndex)} className="dd-button-primary inline-flex min-h-11 items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold">
                Next <ArrowRight size={16} aria-hidden />
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <EmptyState>No verified real-data questions available yet.</EmptyState>
      )}
    </section>
  );
}

export default async function VotingPage({ searchParams }: VotingPageProps) {
  const params = searchParams ? await searchParams : undefined;
  const user = await getCurrentUser();
  const verified = canUserVote(user);
  const filter = normalizeFilter(params?.filter);
  const requestedIndex = Number.parseInt(params?.index ?? "0", 10);
  const safeRequestedIndex = Number.isFinite(requestedIndex) && requestedIndex > 0 ? requestedIndex : 0;
  const votingWindow = await getVotingQuestionWindow(user, { filter, index: safeRequestedIndex, question: params?.question });
  const activeIndex = parseActiveIndex(params?.index, votingWindow.total);
  const focusedPath = params?.question && votingWindow.activeQuestion
    ? "/voting?question=" + encodeURIComponent(votingWindow.activeQuestion.id) : null;
  const signIn = focusedPath ? "/auth?next=" + encodeURIComponent(focusedPath) : "/auth?next=/voting";
  const participationReadiness = getParticipationReadiness(user);
  const participationActivation = await getParticipationActivationRuntime();

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-10">

      {params?.voted === "success" ? (
        <section role="status" className="rounded-2xl bg-[var(--dd-teal-soft)] p-4 text-sm text-[var(--dd-teal)]">
          Your vote was recorded.
        </section>
      ) : null}
      {params?.voteError ? (
        <section role="alert" className="rounded-2xl bg-[var(--dd-amber-soft)] p-4 text-sm text-[var(--dd-amber)]">
          {params.voteError === "verification"
            ? "Voter verification is required before platform votes count toward civic outcomes."
            : params.voteError === "profile"
              ? "Your account needs a linked profile before you can record a vote."
              : "That vote could not be recorded. Please try again."}
        </section>
      ) : null}

      <header className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="dd-icon shrink-0"><Vote aria-hidden size={23} /></span>
            <div>
              <p className="dd-kicker">Nevada real-data beta</p>
              <h1 className="dd-title">Vote on civic questions</h1>
            </div>
          </div>
          <span className="dd-chip inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold">
            {verified && <BadgeCheck size={15} aria-hidden />}{getVerificationLabel(user.verificationState)}
          </span>
        </div>
        <div className="dd-panel flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-2xl px-4 py-3 text-sm leading-6">
          <p className="text-[var(--dd-muted)]">
            {verified ? "You’re verified to vote. Your answers show community opinion and stay separate from official election results."
              : "Browse the questions freely. Verify your voter status to have your answer count toward community opinion."}
          </p>
          {!verified && <Link className="inline-flex min-h-9 items-center gap-2 font-semibold text-[var(--dd-blue)] hover:underline"
            href={isGuestUser(user) ? signIn : "/account/verification"}>
            {isGuestUser(user) ? "Sign in to vote" : "Verify your account"} <ArrowRight size={15} aria-hidden />
          </Link>}
        </div>
      </header>

      {params?.question !== undefined ? (
        <section className="space-y-4">
          <Link className="font-semibold text-[var(--dd-blue)] hover:underline" href="/voting">All civic questions</Link>
          {votingWindow.activeQuestion ? (
            <VoteCard featured key={votingWindow.activeQuestion.id} question={votingWindow.activeQuestion} canAnswer={verified}
              returnPath={focusedPath ?? "/voting"} />
          ) : <EmptyState>This question is closed or unavailable in your current community.</EmptyState>}
        </section>
      ) : (
        <CivicQuestionsSection activeQuestion={votingWindow.activeQuestion} total={votingWindow.total} canVote={verified} filter={filter} activeIndex={activeIndex} />
      )}

      <nav aria-label="More ways to participate" className="flex flex-wrap gap-2">
        <Link href="/actions" className="dd-button-secondary inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold">
            Browse action cards
        </Link>
        <Link href="/who-represents-me" className="dd-button-secondary inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold">
            Match my districts
        </Link>
        <Link href="/who-represents-me#district-summary" className="dd-button-secondary inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold">
            Filter by matched districts
        </Link>
      </nav>

      <details className="group dd-panel rounded-2xl">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-5 sm:px-6">
          <span>
            <span className="block text-base font-semibold text-[var(--dd-text)]">How voting access, privacy, and aggregate results work</span>
            <span className="mt-1 block text-sm text-[var(--dd-muted)]">Verification rules, equal vote weight, publication thresholds, and system totals.</span>
          </span>
          <span className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--dd-blue)] group-open:hidden">Open</span>
          <span className="hidden text-xs font-semibold uppercase tracking-[0.16em] text-[var(--dd-blue)] group-open:inline">Close</span>
        </summary>
        <div className="space-y-5 border-t border-[var(--dd-border)] p-4 sm:p-6">
          <ParticipationReadinessPanel summary={participationReadiness} compact />
          <ParticipationSignalSummary
            sourceBackedQuestions={participationActivation.totals.sourceBackedQuestions}
            verifiedResponses={participationActivation.totals.verifiedResponses}
            publicSegments={participationActivation.totals.stakeholderPublicSegments}
            suppressedSegments={participationActivation.totals.stakeholderSuppressedSegments}
          />
        </div>
      </details>
    </div>
  );
}
