"use client";

import styles from "./civic-home.module.css";
import { Check, X, CircleHelp } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import type { ReactNode } from "react";

import { CivicAvatar } from "@/components/domain/civic-avatar";
import { IssueTag } from "@/components/domain/issue-tag";
import { getCivicJurisdictionContext } from "@/lib/civic/jurisdiction-context";
import { highLevelSummary, plainLanguageTitle } from "@/lib/civic/plain-language";
import { submitQuickVoteInline } from "@/lib/feed/vote-actions";
import { extractTaxCostContext, stripTaxCostContext, taxCostImpactBadge } from "@/lib/public-meetings/financial-impact";
import { getResultComparisonText, getVoteObjectLabel, getVoteParticipationPrompt, getVoteResponseLabels } from "@/lib/votes/presentation";
import type { VoteQuestionCardSummary } from "@/types/domain";

type VoteCardProps = {
  question: VoteQuestionCardSummary;
  compact?: boolean;
  featured?: boolean;
  home?: { guest: boolean; index: number; total: number };
  returnPath?: string;
  canAnswer?: boolean;
  onVoteRecorded?: (question: VoteQuestionCardSummary) => void;
  onAdvance?: () => void;
  autoAdvance?: boolean;
};

const optionStyles = {
  yes:
    "border-emerald-300/24 bg-emerald-500/12 text-emerald-50 hover:border-emerald-300/44 hover:bg-emerald-500/18 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300/40",
  no:
    "border-rose-300/20 bg-rose-500/10 text-rose-50 hover:border-rose-300/40 hover:bg-rose-500/16 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300/35",
  skip:
    "border-white/10 bg-white/[0.04] text-slate-200 hover:border-white/20 hover:bg-white/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300/30",
} as const;

const featuredChoice = "flex min-h-14 min-w-0 items-center justify-center gap-1.5 rounded-xl bg-[#fff] px-2 py-3 text-center text-sm font-bold text-[#112842] transition hover:enabled:bg-[#eaf4ff] disabled:cursor-not-allowed disabled:bg-[#e9eef7] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#86ecd1] sm:gap-2 sm:px-4 sm:text-base";

const resultBarStyles = {
  yes: "bg-emerald-500",
  no: "bg-rose-500",
  skip: "bg-slate-400",
} as const;

function getStatusLabel(status: VoteQuestionCardSummary["status"]) {
  if (!status) {
    return "Active";
  }

  return status.replace(/([A-Z])/g, " $1").replace(/^./, (value) => value.toUpperCase());
}

function getVoteAvatarType(question: VoteQuestionCardSummary) {
  if (question.referenceCaseId) {
    return "case";
  }

  if (question.objectType === "representative") {
    return "official";
  }

  if (question.objectType === "community") {
    return "community";
  }

  return "issue";
}

function getSubjectProfileHref(question: VoteQuestionCardSummary) {
  if (question.subjectHref) return question.subjectHref;
  if (!question.referenceProfileId) return null;
  if (question.questionType === "CANDIDATE_PERFORMANCE") return `/candidates/${question.referenceProfileId}`;
  if (question.objectType === "representative") return `/officials/${question.referenceProfileId}`;
  return null;
}

function pendingText(text = "Plain-English summary pending review.") {
  return <span className="text-slate-500">{text}</span>;
}

function ContextItem({
  label,
  children,
  tone = "default",
}: {
  label: string;
  children?: ReactNode;
  tone?: "default" | "yes" | "no" | "financial" | "neutral";
}) {
  const toneClasses =
    tone === "yes"
      ? "border-emerald-300/16 bg-emerald-500/10 text-emerald-100"
      : tone === "no"
        ? "border-rose-300/16 bg-rose-500/10 text-rose-100"
        : tone === "financial"
          ? "border-amber-300/18 bg-amber-500/10 text-amber-50"
          : tone === "neutral"
            ? "border-cyan-300/16 bg-cyan-500/10 text-cyan-50"
            : "border-white/10 bg-white/[0.04] text-slate-300";
  const labelClasses =
    tone === "yes"
      ? "text-emerald-200"
      : tone === "no"
        ? "text-rose-200"
        : tone === "financial"
          ? "text-amber-200"
          : tone === "neutral"
            ? "text-cyan-200"
            : "text-slate-500";

  return (
    <div className={`rounded-lg border px-4 py-4 ${toneClasses}`}>
      <p className={`text-xs font-semibold uppercase tracking-[0.16em] ${labelClasses}`}>{label}</p>
      <div className="mt-2 text-sm leading-6">{children ?? pendingText()}</div>
    </div>
  );
}

function TextList({ items, fallback }: { items?: string[]; fallback: string }) {
  const cleanItems = items?.filter(Boolean) ?? [];

  if (!cleanItems.length) {
    return pendingText(fallback);
  }

  return (
    <ul className="space-y-2">
      {cleanItems.map((item) => (
        <li key={item} className="flex gap-2">
          <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-60" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

function SourceLinks({ question }: { question: VoteQuestionCardSummary }) {
  const sourceLinks = question.sourceLinks?.length
    ? question.sourceLinks
    : question.sourceUrl
      ? [{ label: question.sourceName ?? "Imported public civic data", url: question.sourceUrl }]
      : [];

  if (!sourceLinks.length) {
    return pendingText("Source URL pending review.");
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {sourceLinks.map((source) => (
          <a
            key={`${source.label}-${source.url}`}
            href={source.url}
            className="rounded-full border border-cyan-300/20 bg-cyan-300/10 px-3 py-1.5 text-xs font-semibold text-cyan-100 hover:text-cyan-50"
            rel="noreferrer"
            target="_blank"
          >
            {source.label}
          </a>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 text-xs text-slate-400">
        {question.sourceLastUpdated ? <span>Updated {new Date(question.sourceLastUpdated).toLocaleDateString()}</span> : null}
        {typeof question.confidenceScore === "number" ? <span>Confidence {(question.confidenceScore * 100).toFixed(0)}%</span> : null}
      </div>
    </div>
  );
}

function TaxCostImpactBlock({ summary, compact = false }: { summary: string; compact?: boolean }) {
  const badge = taxCostImpactBadge(summary);
  const badgeClasses =
    badge?.tone === "stated"
      ? "border-emerald-300/24 bg-emerald-300/10 text-emerald-100"
      : badge?.tone === "review"
        ? "border-rose-300/24 bg-rose-500/10 text-rose-100"
        : "border-amber-300/24 bg-amber-300/10 text-amber-100";

  return (
    <div className={`rounded-lg border border-amber-300/20 bg-amber-500/10 ${compact ? "px-4 py-3" : "px-4 py-4"}`}>
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-200">{compact ? "Cost to voters" : "Tax / cost impact"}</p>
        {badge ? <span className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${badgeClasses}`}>{badge.label}</span> : null}
      </div>
      <p className={`mt-2 leading-6 text-amber-50 ${compact ? "text-sm" : "text-sm"}`}>{summary}</p>
    </div>
  );
}

function getContextKind(question: VoteQuestionCardSummary) {
  if (question.questionType === "BALLOT_MEASURE_DECISION") return "ballotMeasure";
  if (question.questionType === "LEGISLATION_DECISION") return "legislation";
  if (question.questionType === "CANDIDATE_PERFORMANCE" || question.questionType === "ELECTED_OFFICIAL_PERFORMANCE") return "person";
  if (question.questionType === "COMMUNITY_PRIORITY_POLL") return "priority";
  if (question.voteType === "ballotMeasure") return "ballotMeasure";
  if (question.voteType === "legislation") return "legislation";
  if (question.objectType === "representative" && question.voteType !== "publicVote") return "person";
  return "issue";
}

function formatAnswerMeaning(label: string, fallback?: string | null) {
  return fallback ?? pendingText(`${label} effect summary pending review.`);
}

function ContextDetails({
  question,
  responseLabels,
}: {
  question: VoteQuestionCardSummary;
  responseLabels: ReturnType<typeof getVoteResponseLabels>;
}) {
  const contextKind = getContextKind(question);
  const affectedGroups = question.affectedGroups?.length ? question.affectedGroups.join(", ") : question.whoIsAffected;
  const taxCostImpact = extractTaxCostContext(question.contextSummary) ?? question.fiscalImpactSummary;
  const plainContextSummary = stripTaxCostContext(question.contextSummary);

  if (contextKind === "person") {
    return (
      <>
        <div className="grid gap-3 sm:grid-cols-2">
          <ContextItem label="Current office / race">{question.officialBody ?? question.shortTitle ?? pendingText("Office or race not found in source data yet.")}</ContextItem>
          <ContextItem label="Jurisdiction">{question.jurisdictionName}</ContextItem>
          <ContextItem label="Plain English bio">
            {question.contextSummary ?? question.plainLanguageSummary ?? question.subjectName ?? pendingText("Source-backed bio not found yet.")}
          </ContextItem>
          <ContextItem label="Key responsibilities">
            {question.officialBody
              ? `${question.officialBody} responsibilities affect ${question.jurisdictionName} residents through public decisions, budgets, services, and oversight.`
              : pendingText("Office responsibilities pending source review.")}
          </ContextItem>
          <ContextItem label="Voting record / public actions">
            {question.officialPositionSummary ?? question.officialVoteSummary ?? pendingText("No source-backed voting record or public action summary found yet.")}
          </ContextItem>
          <ContextItem label="Campaign finance / donor context">
            {pendingText("No source-backed campaign finance summary is attached to this vote question yet.")}
          </ContextItem>
          <ContextItem label="News, accomplishments, and criticism">
            {pendingText("No cited news sentiment, public controversy, or accomplishment summary is attached yet.")}
          </ContextItem>
          <ContextItem label="Neutral performance summary" tone="neutral">
            {question.neutralDecisionSummary ??
              "Use this vote to record your current performance signal. The card shows only source-backed context when available and does not rely on unexplained raw sentiment scores."}
          </ContextItem>
        </div>
      </>
    );
  }

  if (contextKind === "priority") {
    return (
      <>
        <ContextItem label="Plain English summary">{question.contextSummary ?? question.plainLanguageSummary ?? pendingText()}</ContextItem>
        <ContextItem label="Priority choices" tone="neutral">
          <TextList items={question.priorityOptions ?? [responseLabels.yes, responseLabels.no, responseLabels.skip]} fallback="Priority options pending review." />
        </ContextItem>
        <ContextItem label="How to use this question">
          This is a priority poll, not a support-or-oppose vote. Pick the issue area that best reflects what you want officials, candidates, media, and community groups to pay attention to.
        </ContextItem>
      </>
    );
  }

  if (contextKind === "ballotMeasure") {
    return (
      <>
        <ContextItem label="Plain English summary">{question.plainLanguageSummary ?? question.contextSummary ?? pendingText()}</ContextItem>
        <div className="grid gap-3 sm:grid-cols-2">
          <ContextItem label="What voting YES would do" tone="yes">
            {formatAnswerMeaning("YES", question.yesEffectSummary ?? question.whatYesMeans)}
          </ContextItem>
          <ContextItem label="What voting NO would do" tone="no">
            {formatAnswerMeaning("NO", question.noEffectSummary ?? question.whatNoMeans)}
          </ContextItem>
        </div>
        <ContextItem label="Nonpartisan financial impact" tone="financial">
          {question.fiscalImpactSummary ?? "No official fiscal note found yet."}
        </ContextItem>
        <ContextItem label="Who / what is affected">{affectedGroups ?? pendingText("Affected entities pending source review.")}</ContextItem>
        <div className="grid gap-3 sm:grid-cols-2">
          <ContextItem label="Arguments from supporters" tone="yes">
            <TextList items={question.supporterArguments} fallback="No source-backed supporter arguments are attached yet." />
          </ContextItem>
          <ContextItem label="Arguments from opponents" tone="no">
            <TextList items={question.opponentArguments} fallback="No source-backed opponent arguments are attached yet." />
          </ContextItem>
        </div>
        <ContextItem label="Historical context">{question.historicalContext ?? pendingText("Historical context pending source review.")}</ContextItem>
        <ContextItem label="Neutral decision summary" tone="neutral">
          {question.neutralDecisionSummary ??
            "Compare what changes under YES with what remains under NO, then weigh fiscal uncertainty, governance tradeoffs, and source-backed arguments."}
        </ContextItem>
      </>
    );
  }

  if (contextKind === "legislation") {
    return (
      <>
        <ContextItem label="Plain English summary">{question.contextSummary ?? question.plainLanguageSummary ?? pendingText("Bill summary pending source review.")}</ContextItem>
        <div className="grid gap-3 sm:grid-cols-2">
          <ContextItem label="Sponsor">{question.introducedBy ?? pendingText("Sponsor not found in source data yet.")}</ContextItem>
          <ContextItem label="Chamber / body">{question.officialBody ?? pendingText("Legislative body pending source review.")}</ContextItem>
          <ContextItem label="Voting record / public action">
            {question.officialVoteSummary ?? pendingText("Official vote summary not found in source data yet.")}
          </ContextItem>
          <ContextItem label="Who / what is affected">{affectedGroups ?? pendingText("Affected groups pending source review.")}</ContextItem>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <ContextItem label={`${responseLabels.yes} means`} tone="yes">
            {question.yesEffectSummary ?? `A ${responseLabels.yes.toLowerCase()} answer records your platform sentiment in favor of this bill or legislative vote.`}
          </ContextItem>
          <ContextItem label={`${responseLabels.no} means`} tone="no">
            {question.noEffectSummary ?? `A ${responseLabels.no.toLowerCase()} answer records your platform sentiment against this bill or legislative vote.`}
          </ContextItem>
        </div>
        {question.fiscalImpactSummary ? (
          <ContextItem label="Nonpartisan financial impact" tone="financial">
            {question.fiscalImpactSummary}
          </ContextItem>
        ) : null}
        <ContextItem label="Neutral decision summary" tone="neutral">
          {question.neutralDecisionSummary ?? "Review what the bill does, who sponsored it, the vote record if available, affected groups, and source links before recording your signal."}
        </ContextItem>
      </>
    );
  }

  return (
    <>
      {taxCostImpact ? <TaxCostImpactBlock summary={taxCostImpact} /> : null}
      <ContextItem label="Plain English summary">{plainContextSummary ?? question.plainLanguageSummary ?? pendingText()}</ContextItem>
      <ContextItem label="Why it matters locally">{question.whyItMatters ?? pendingText("Local impact summary pending review.")}</ContextItem>
      <ContextItem label="Related officials / candidates / elections">
        {[question.subjectName, question.relatedIssueLabel, affectedGroups].filter(Boolean).join(" · ") || pendingText("Related civic records pending review.")}
      </ContextItem>
      <div className="grid gap-3 sm:grid-cols-2">
        <ContextItem label={`${responseLabels.yes} means`} tone="yes">
          {formatAnswerMeaning(responseLabels.yes, question.yesEffectSummary ?? question.whatYesMeans)}
        </ContextItem>
        <ContextItem label={`${responseLabels.no} means`} tone="no">
          {formatAnswerMeaning(responseLabels.no, question.noEffectSummary ?? question.whatNoMeans)}
        </ContextItem>
      </div>
    </>
  );
}

export function VoteCard({
  question,
  compact = false,
  featured = false,
  home,
  returnPath = "/my-community",
  canAnswer = true,
  onVoteRecorded,
  onAdvance,
  autoAdvance = false,
}: VoteCardProps) {
  const [currentQuestion, setCurrentQuestion] = useState(question);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showContext, setShowContext] = useState(false);
  const [isEditingVote, setIsEditingVote] = useState(false);
  const [isPending, startTransition] = useTransition();
  const responseLabels = getVoteResponseLabels(currentQuestion);
  const longChoices = featured && (currentQuestion.priorityOptions?.length || Object.values(responseLabels).some(label => label.length > 7));
  const comparisonText = getResultComparisonText(currentQuestion);
  const extractedTaxCostImpact = extractTaxCostContext(currentQuestion.contextSummary);
  const fallbackTaxCostImpact = currentQuestion.fiscalImpactSummary && !/^no official fiscal note found yet\.?$/i.test(currentQuestion.fiscalImpactSummary)
    ? currentQuestion.fiscalImpactSummary
    : null;
  const taxCostImpact = extractedTaxCostImpact ?? fallbackTaxCostImpact;
  const contextPreview =
    stripTaxCostContext(currentQuestion.contextSummary) ??
    currentQuestion.plainLanguageSummary ??
    currentQuestion.officialPositionSummary ??
    currentQuestion.officialVoteSummary ??
    null;
  const displayQuestion = plainLanguageTitle(currentQuestion.questionText, 170);
  const jurisdictionContext = getCivicJurisdictionContext({
    jurisdictionName: currentQuestion.jurisdictionName,
    officialBody: currentQuestion.officialBody,
  });
  const relatedIssueLabel = currentQuestion.relatedIssueLabel ?? currentQuestion.issueTag ?? null;
  const subjectProfileHref = getSubjectProfileHref(currentQuestion);

  useEffect(() => {
    setCurrentQuestion(question);
    setMessage(null);
    setError(null);
    setShowContext(false);
    setIsEditingVote(false);
  }, [question]);

  const showResults = Boolean(currentQuestion.userAnswer);
  const canShowChangeVote = Boolean(currentQuestion.userAnswer && currentQuestion.canChangeVote && currentQuestion.votingPeriodStatus === "open");
  const isVotingClosed = currentQuestion.votingPeriodStatus === "closed";

  function handleVote(answer: "yes" | "no" | "skip") {
    if (!canAnswer || isPending || (showResults && !isEditingVote)) {
      return;
    }

    setError(null);
    setMessage(null);

    startTransition(async () => {
      const result = await submitQuickVoteInline({
        questionId: currentQuestion.id,
        answer,
      });

      if (!result.ok || !result.question) {
        setError(result.message ?? "That vote could not be recorded. Please try again.");
        return;
      }

      setCurrentQuestion(result.question);
      setMessage(result.message ?? "Vote recorded.");
      setIsEditingVote(false);
      onVoteRecorded?.(result.question);
    });
  }

  const metadata = (
    <>
      <div className="relative flex flex-wrap items-center gap-2">
        <span className={featured ? "text-xs font-bold uppercase tracking-[0.16em] text-[var(--dd-mint)]" : "rounded-full border border-cyan-300/18 bg-cyan-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-cyan-200"}>
          {getVoteObjectLabel(currentQuestion)}
        </span>
        {relatedIssueLabel ? (
          <IssueTag label={relatedIssueLabel} href={currentQuestion.relatedIssueHref} tone="dark" />
        ) : null}
        {currentQuestion.onboardingPosition && currentQuestion.onboardingTotal ? (
          <span className="rounded-full border border-white/10 bg-white/6 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-slate-200">
            Vote {currentQuestion.onboardingPosition} of {currentQuestion.onboardingTotal}
          </span>
        ) : null}
        {currentQuestion.status && getStatusLabel(currentQuestion.status) !== "Active" ? (
          <span className="rounded-full border border-amber-300/18 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-100">
            {getStatusLabel(currentQuestion.status)}
          </span>
        ) : null}
      </div>

      {currentQuestion.subjectName ? (
        <div className="relative mt-4 flex items-center gap-3">
          {subjectProfileHref ? (
            <Link
              href={subjectProfileHref}
              aria-label={`View ${currentQuestion.subjectName}'s profile`}
              className="group inline-flex items-center gap-3 rounded-lg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/50"
            >
              <CivicAvatar
                name={currentQuestion.subjectName}
                entityType={getVoteAvatarType(currentQuestion)}
                size="sm"
                verified={currentQuestion.objectType === "representative"}
              />
              <div>
                <p className="text-sm font-semibold text-slate-100 transition group-hover:text-cyan-100">{currentQuestion.subjectName}</p>
                <p className="mt-1 text-xs text-slate-400">
                  {currentQuestion.relatedIssueLabel ?? jurisdictionContext.issueBadge}
                  <span className="ml-2 font-semibold text-cyan-300 transition group-hover:text-cyan-200">View profile →</span>
                </p>
              </div>
            </Link>
          ) : (
            <>
              <CivicAvatar
                name={currentQuestion.subjectName}
                entityType={getVoteAvatarType(currentQuestion)}
                size="sm"
                verified={currentQuestion.objectType === "representative"}
              />
              <div>
                <p className="text-sm font-semibold text-slate-100">{currentQuestion.subjectName}</p>
                <p className="mt-1 text-xs text-slate-400">
                  {currentQuestion.relatedIssueLabel ?? jurisdictionContext.issueBadge}
                </p>
              </div>
            </>
          )}
        </div>
      ) : null}
    </>
  );

  const panel = featured
    ? "dd-inverse relative overflow-hidden rounded-3xl p-5 [overflow-wrap:anywhere] sm:p-8"
    : "dd-inverse relative overflow-hidden rounded-2xl border p-5 sm:p-6";
  const choices = featured
    ? longChoices ? "grid gap-3 sm:grid-cols-3" : "grid grid-cols-3 gap-2 sm:gap-3"
    : "flex flex-wrap gap-3";
  return (
    <article className={home ? styles.question : panel}>
      {home ? (
        <div className={styles.questionMeta}>
          <b>{getVoteObjectLabel(currentQuestion)} · {currentQuestion.jurisdictionName}</b>
          <span>{home.index} of {home.total}</span>
        </div>
      ) : <>
        {featured ? (
          <div aria-hidden className="pointer-events-none absolute -right-44 -top-36 h-96 w-96 rounded-full border border-[#88dadc24] shadow-[0_0_0_26px_#88dadc07,0_0_0_55px_#88dadc07,0_0_0_87px_#88dadc07]" />
        ) : <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-[linear-gradient(90deg,#34d399,#22d3ee,#fbbf24)]" />}
        {metadata}
      </>}
      <h2 className={featured ? "relative mt-4 max-w-4xl text-balance font-serif text-3xl font-bold leading-tight tracking-tight text-[#fff] sm:text-4xl" : `relative mt-3 font-semibold tracking-tight text-slate-50 ${compact ? "text-xl" : "text-2xl leading-8 sm:text-[1.75rem]"}`}>
        {displayQuestion}
      </h2>
      {home ? (
        <p className={styles.summary}>{contextPreview ? highLevelSummary(contextPreview, contextPreview) : "Review the evidence before you decide."}</p>
      ) : contextPreview ? (
        <div className={featured ? "relative mt-4" : "relative mt-5 border-l-2 border-cyan-300/50 pl-4"}>
          <p className={featured ? "text-xs font-bold uppercase tracking-[0.12em] text-[#85ecd4]" : "text-xs font-semibold uppercase tracking-[0.16em] text-cyan-200"}>Why this matters</p>
          <p className="mt-2 text-sm leading-6 text-slate-300">{highLevelSummary(contextPreview, contextPreview)}</p>
        </div>
      ) : null}
      {taxCostImpact && !home ? (
        <div className="relative mt-4">
          <TaxCostImpactBlock summary={taxCostImpact} compact />
        </div>
      ) : null}
      {showResults && !isEditingVote ? (
        <div className="relative mt-5 space-y-3">
          {comparisonText ? <p className="text-sm text-slate-400">{comparisonText}</p> : null}
          <div className="rounded-lg border border-emerald-300/16 bg-emerald-500/10 p-4 text-sm text-slate-200">
            <span className="font-semibold text-emerald-200">Vote recorded:</span>{" "}
            {currentQuestion.userAnswer === "yes"
              ? responseLabels.yes
              : currentQuestion.userAnswer === "no"
                ? responseLabels.no
                : responseLabels.skip}
            {currentQuestion.voteUpdatedAt ? (
              <span className="text-slate-400"> · Updated {new Date(currentQuestion.voteUpdatedAt).toLocaleDateString()}</span>
            ) : null}
          </div>
          {(["yes", "no", "skip"] as const).map((answer) => (
            <div key={answer} className="rounded-lg border border-white/8 bg-white/[0.03] px-4 py-3">
              <div className="flex items-center justify-between text-sm font-medium text-slate-300">
                <span>{answer === "yes" ? responseLabels.yes : answer === "no" ? responseLabels.no : responseLabels.skip}</span>
                <span>
                  {currentQuestion.results[answer]} votes · {currentQuestion.percentages[answer]}%
                </span>
              </div>
              <div className="mt-3 h-1.5 rounded-full bg-white/8">
                <div className={`h-1.5 rounded-full ${resultBarStyles[answer]}`} style={{ width: `${currentQuestion.percentages[answer]}%` }} />
              </div>
            </div>
          ))}
          <p className="text-xs uppercase tracking-[0.16em] text-slate-500">{currentQuestion.totalResponses} total responses</p>
          {isVotingClosed ? (
            <p className="text-sm text-slate-400">This voting period is closed.</p>
          ) : null}
          {canShowChangeVote ? (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => {
                  setMessage(null);
                  setError(null);
                  setIsEditingVote(true);
                }}
                className="rounded-full border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-semibold text-slate-200 transition hover:border-emerald-300/24 hover:text-emerald-100"
              >
                Change vote
              </button>
            </div>
          ) : null}
          {onAdvance ? (
            <div className="pt-2">
              <button
                type="button"
                onClick={onAdvance}
                className="rounded-full border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-semibold text-slate-200 transition hover:bg-white/10"
              >
                {autoAdvance ? "Next question" : "Continue"}
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="relative mt-5 space-y-3">
          {isEditingVote ? (
            <div className="rounded-lg border border-cyan-300/16 bg-cyan-500/10 p-4 text-sm text-cyan-100">
              Update your vote for this current voting period. Your earlier vote will be replaced, not duplicated.
            </div>
          ) : null}
          <div className={home ? styles.choices : choices}>
            <button
              type="button"
              disabled={!canAnswer || isPending}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                handleVote("yes");
              }}
              className={featured ? featuredChoice : `flex min-h-14 min-w-[12rem] flex-1 items-center justify-between gap-3 rounded-lg border px-4 py-3.5 text-left text-sm font-semibold transition ${!canAnswer || isPending ? "cursor-not-allowed opacity-55" : ""} ${optionStyles.yes}`}
            >
              {(home || featured) && !currentQuestion.priorityOptions?.length && <Check size={18} aria-hidden />}<span>{responseLabels.yes}</span>
            </button>
            <button
              type="button"
              disabled={!canAnswer || isPending}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                handleVote("no");
              }}
              className={featured ? featuredChoice : `flex min-h-14 min-w-[12rem] flex-1 items-center justify-between gap-3 rounded-lg border px-4 py-3.5 text-left text-sm font-semibold transition ${!canAnswer || isPending ? "cursor-not-allowed opacity-55" : ""} ${optionStyles.no}`}
            >
              {(home || featured) && !currentQuestion.priorityOptions?.length && <X size={18} aria-hidden />}<span>{responseLabels.no}</span>
            </button>
            <button
              type="button"
              disabled={!canAnswer || isPending}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                handleVote("skip");
              }}
              className={featured ? featuredChoice : `flex min-h-14 min-w-[12rem] flex-1 items-center justify-between gap-3 rounded-lg border px-4 py-3.5 text-left text-sm font-semibold transition ${!canAnswer || isPending ? "cursor-not-allowed opacity-55" : ""} ${optionStyles.skip}`}
            >
              {(home || featured) && !currentQuestion.priorityOptions?.length && <CircleHelp size={18} aria-hidden />}<span>{responseLabels.skip}</span>
            </button>
          </div>
          {home ? (
            <p className={styles.eligibility}>
              {canAnswer ? "Your civic opinion is separate from an official ballot." :
              home.guest ? <><Link href="/auth?next=/voting">Sign in</Link> and verify to vote. Browse questions freely.</> :
              <><Link href="/account/verification">Verify your account</Link> to vote.</>}
            </p>
          ) : !canAnswer && !featured ? (
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-sm text-slate-400">
              Browse this question now. Voting unlocks after voter verification is complete.
            </div>
          ) : null}
          {isEditingVote ? (
            <div>
              <button
                type="button"
                onClick={() => setIsEditingVote(false)}
                className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-slate-200 transition hover:border-white/16"
              >
                Cancel
              </button>
            </div>
          ) : null}
        </div>
      )}

      <div className={home ? styles.evidence : featured ? "relative mt-5 border-t border-[#ffffff33] [&>button]:px-0 [&>button]:pb-0 [&>button]:text-[#85ecd4] [&>button>span:last-child]:text-[#c1d8ee] [&>div]:mt-4 [&>div]:px-0" : "relative mt-5 rounded-lg border border-white/10 bg-white/[0.03]"}>
        <button
          type="button"
          onClick={() => setShowContext((value) => !value)}
          aria-expanded={showContext}
          className="flex w-full items-center justify-between gap-4 px-4 py-4 text-left text-sm font-semibold text-slate-200 transition hover:text-cyan-100"
        >
          <span>{home ? "Why it matters · Evidence" : "Evidence and details"}</span>
          <span className="text-xs uppercase tracking-[0.16em] text-slate-500">{showContext ? "Hide" : "Open"}</span>
        </button>
        {showContext ? (
          <div className="space-y-4 border-t border-white/10 px-4 pb-4 pt-4">
            {home && metadata}
            {home && contextPreview && <p>{contextPreview}</p>}
            {home && taxCostImpact && <TaxCostImpactBlock summary={taxCostImpact} compact />}
            <p className="text-sm leading-6 text-slate-400">{getVoteParticipationPrompt(currentQuestion)} Your individual answer stays private. Dashboards show only qualifying groups.</p>
            <p className="text-xs text-slate-500">{jurisdictionContext.primaryLabel}{currentQuestion.shortTitle ? ` · ${currentQuestion.shortTitle}` : ""}</p>
            {displayQuestion !== currentQuestion.questionText ? <p className="text-xs leading-5 text-slate-500"><span className="font-semibold text-slate-300">Official wording:</span> {currentQuestion.questionText}</p> : null}
            <ContextDetails question={currentQuestion} responseLabels={responseLabels} />
            <ContextItem label="Source links">
              <SourceLinks question={currentQuestion} />
            </ContextItem>
          </div>
        ) : null}
      </div>

      {message ? <p className="mt-3 rounded-2xl border border-emerald-300/16 bg-emerald-500/10 px-4 py-3 text-sm font-medium text-emerald-100">✓ {message}</p> : null}
      {error ? <p className="mt-3 text-sm text-orange-200">{error}</p> : null}
    </article>
  );
}
