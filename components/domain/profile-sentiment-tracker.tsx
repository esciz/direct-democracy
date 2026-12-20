import Link from "next/link";

import { SentimentHistoryChart } from "@/components/domain/sentiment-history-chart";
import { VoteCard } from "@/components/domain/vote-card";
import type { ProfileSentimentSummary } from "@/lib/votes/profile-sentiment";

type ProfileSentimentTrackerProps = {
  title: string;
  summary: ProfileSentimentSummary;
  returnPath: string;
  canVote?: boolean;
};

function trendTone(direction: ProfileSentimentSummary["trendDirection"]) {
  if (direction === "up") return "bg-emerald-50 text-[color:var(--dd-teal)]";
  if (direction === "down") return "bg-rose-50 text-[color:var(--dd-danger)]";
  return "bg-[var(--dd-panel-muted)] text-[color:var(--dd-secondary)]";
}

function SentimentHistoryGraph({ summary }: { summary: ProfileSentimentSummary }) {
  const safeHistory = summary.history.filter(
    (point) =>
      typeof point.label === "string" &&
      Number.isFinite(point.supportPercent) &&
      Number.isFinite(point.mixedPercent) &&
      Number.isFinite(point.opposePercent),
  );

  if (safeHistory.length < 2) {
    return null;
  }

  const highest = safeHistory.reduce((best, point) => (point.supportPercent > best.supportPercent ? point : best), safeHistory[0]);
  const lowest = safeHistory.reduce((best, point) => (point.supportPercent < best.supportPercent ? point : best), safeHistory[0]);
  const latest = safeHistory.at(-1) ?? safeHistory[safeHistory.length - 1];

  return (
    <div className="mt-5 rounded-[1.4rem] border border-[color:var(--dd-border)] bg-[var(--dd-panel-muted)] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="dd-kicker">{summary.historyWindowLabel}</p>
          <h3 className="mt-1 text-base font-semibold tracking-tight text-[color:var(--dd-text)]">Approval over time</h3>
        </div>
        <div className="flex flex-wrap gap-2 text-[11px] font-semibold uppercase tracking-[0.16em]">
          <span className="rounded-full bg-emerald-50 px-3 py-1 text-[color:var(--dd-teal)]">Approve</span>
          <span className="rounded-full bg-[var(--dd-panel-muted)] px-3 py-1 text-[color:var(--dd-secondary)]">Mixed</span>
          <span className="rounded-full bg-rose-50 px-3 py-1 text-[color:var(--dd-danger)]">Disapprove</span>
        </div>
      </div>

      <div className="mt-4">
        <SentimentHistoryChart
          data={safeHistory.map((point) => ({
            label: point.label,
            date: point.label,
            supportPercent: point.supportPercent,
            opposePercent: point.opposePercent,
            undecidedPercent: point.mixedPercent,
          }))}
          title="Sentiment over time"
          currentValue={latest.supportPercent}
        />
      </div>

      {summary.historyTakeaway ? <p className="mt-4 text-sm leading-6 text-[color:var(--dd-muted)]">{summary.historyTakeaway}</p> : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-[color:var(--dd-border)] bg-white px-3 py-3">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Current</p>
          <p className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-text)]">{latest.supportPercent}%</p>
          <p className="mt-1 text-xs text-[color:var(--dd-muted)]">{latest.label}</p>
        </div>
        <div className="rounded-2xl border border-[color:var(--dd-border)] bg-white px-3 py-3">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">High</p>
          <p className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-text)]">{highest.supportPercent}%</p>
          <p className="mt-1 text-xs text-[color:var(--dd-muted)]">{highest.label}</p>
        </div>
        <div className="rounded-2xl border border-[color:var(--dd-border)] bg-white px-3 py-3">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Low</p>
          <p className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-text)]">{lowest.supportPercent}%</p>
          <p className="mt-1 text-xs text-[color:var(--dd-muted)]">{lowest.label}</p>
        </div>
      </div>
    </div>
  );
}

export function ProfileSentimentTracker({ title, summary, returnPath, canVote = true }: ProfileSentimentTrackerProps) {
  const total = Math.max(summary.totalResponses, 1);
  const segments = [
    {
      label: "Approve",
      count: summary.supportCount,
      percent: summary.supportPercent,
      barClass: "bg-emerald-500",
      chipClass: "bg-emerald-50 text-[color:var(--dd-teal)]",
    },
    {
      label: "Mixed",
      count: summary.mixedCount,
      percent: summary.mixedPercent,
      barClass: "bg-slate-400",
      chipClass: "bg-[var(--dd-panel-muted)] text-[color:var(--dd-secondary)]",
    },
    {
      label: "Disapprove",
      count: summary.opposeCount,
      percent: summary.opposePercent,
      barClass: "bg-rose-500",
      chipClass: "bg-rose-50 text-[color:var(--dd-danger)]",
    },
  ];

  return (
    <section className="dd-panel p-4 sm:p-6">
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(340px,0.95fr)]">
        <div>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[color:var(--dd-blue)]">Community approval poll</p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[color:var(--dd-text)]">{title}</h2>
            </div>
            <span className="rounded-full bg-[var(--dd-panel-muted)] px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--dd-secondary)]">
              {summary.totalResponses} community vote{summary.totalResponses === 1 ? "" : "s"}
            </span>
          </div>

          <p className="mt-4 text-sm font-medium leading-6 text-[color:var(--dd-secondary)]">{summary.summary}</p>
          <p className="mt-2 text-sm leading-6 text-[color:var(--dd-muted)]">{summary.description}</p>

          <div className="mt-4 overflow-hidden rounded-full bg-[var(--dd-panel-muted)] shadow-inner">
            <div className="flex h-3.5 w-full min-w-0">
              {segments.map((segment) =>
                segment.count ? <div key={segment.label} className={segment.barClass} style={{ width: `${(segment.count / total) * 100}%` }} /> : null,
              )}
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {segments.map((segment) => (
              <div key={segment.label} className="rounded-2xl border border-[color:var(--dd-border)] bg-[var(--dd-panel)] px-3 py-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">{segment.label}</p>
                  <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${segment.chipClass}`}>{segment.count}</span>
                </div>
                <p className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-text)]">{summary.totalResponses ? segment.percent + "%" : "—"}</p>
              </div>
            ))}
          </div>

          {summary.trendLabel ? (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <span className={`rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] ${trendTone(summary.trendDirection)}`}>
                Trend
              </span>
              <p className="text-sm text-[color:var(--dd-muted)]">{summary.trendLabel}</p>
            </div>
          ) : null}

          <SentimentHistoryGraph summary={summary} />
        </div>

        <div className="rounded-[1.45rem] border border-[color:var(--dd-border)] bg-[var(--dd-panel-muted)] p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="dd-kicker">Cast your weekly vote</p>
              <h3 className="mt-2 text-lg font-semibold tracking-tight text-[color:var(--dd-text)]">{summary.currentQuestion.subjectName ?? "Representative sentiment vote"}</h3>
            </div>
            {summary.currentQuestion.subjectHref ? (
              <Link
                href={summary.currentQuestion.subjectHref}
                className="rounded-full border border-[color:var(--dd-border)] bg-white px-3 py-1 text-xs font-semibold text-[color:var(--dd-secondary)] transition hover:border-civic-500 hover:text-[color:var(--dd-blue)]"
              >
                Open profile
              </Link>
            ) : null}
          </div>

          <div className="mt-4">
            <VoteCard question={summary.currentQuestion} compact returnPath={returnPath} canAnswer={canVote} />
          </div>
        </div>
      </div>
    </section>
  );
}
