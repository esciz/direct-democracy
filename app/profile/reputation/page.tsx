import Link from "next/link";

import { PageIntro } from "@/components/ui/page-intro";
import { getCurrentUser } from "@/lib/server/auth-session";
import { getSafeReputationSummary, getUserReputationSignals } from "@/lib/profile/reputation";
import { getInterviewRequestsForPublicProfile } from "@/lib/server/interviews";
import { getAllPublicProfiles } from "@/lib/server/elections-context";
import { withBoundedFallback } from "@/lib/server/async-fallback";

const TIER_EXPLANATIONS = [
  {
    tier: "Highly Trusted",
    description: "A strong civic record with consistently constructive signals and relatively few negative patterns.",
  },
  {
    tier: "Trusted",
    description: "A generally credible civic record with more positive signals than negative ones.",
  },
  {
    tier: "Mixed Reliability",
    description: "Some signals are positive, but truth, debate quality, or consistency indicators are still mixed.",
  },
  {
    tier: "Low Reliability",
    description: "Negative truth or integrity patterns are outweighing the positive signals right now.",
  },
] as const;

export default async function ProfileReputationPage() {
  const currentUser = await getCurrentUser();
  const safeSummary = getSafeReputationSummary(currentUser);
  const [signals, profiles] = await Promise.all([
    withBoundedFallback(
      getUserReputationSignals(currentUser.id, { baseFollowerCount: currentUser.followerCount }),
      null,
      { label: "profile reputation signals", timeoutMs: 1500 },
    ),
    withBoundedFallback(getAllPublicProfiles(), [], {
      label: "profile reputation public profiles",
      timeoutMs: 1200,
    }),
  ]);
  const linkedProfile = profiles.find((profile) => profile.claimedByUserId === currentUser.id);
  const interviews = linkedProfile
    ? await withBoundedFallback(getInterviewRequestsForPublicProfile(linkedProfile.id), null, {
        label: "profile reputation interviews",
        timeoutMs: 1200,
      })
    : null;

  const trustedBreakdown = signals?.trustedCitizenReputation?.breakdown ?? null;
  const contributionCards = [
    {
      title: "Truth signals",
      value: signals?.trustLevel ?? safeSummary.label,
      description: signals?.trustSummary ?? safeSummary.summary,
    },
    {
      title: "Public reach",
      value: signals?.influenceLevel ?? "Emerging",
      description: signals?.influenceSummary ?? "Audience and engagement remain a secondary signal, not the whole score.",
    },
    {
      title: "Interview responsiveness",
      value: interviews?.responsiveness.signalLabel ?? "Not yet established",
      description: interviews?.responsiveness.signalDescription ?? "Interview participation becomes visible here when it exists.",
    },
  ];

  const plainLanguageBreakdown = trustedBreakdown
    ? [
        {
          title: "Truth and statement quality",
          value: `${trustedBreakdown.truth}/100`,
          description: "This reflects how public statements and claims have been rated when the platform has enough truth-review data.",
        },
        {
          title: "Debate quality and integrity",
          value: `${trustedBreakdown.debate}/100`,
          description: "This reflects debate participation, constructive outcomes, citations, and integrity-related penalties such as supported fallacy tags.",
        },
        {
          title: "Community trust baseline",
          value: `${trustedBreakdown.communityTrust}/100`,
          description: "This reflects verification status and broader community trust patterns, without exposing the heavier follower qualification math here.",
        },
      ]
    : [];

  return (
    <div className="space-y-5">
      <PageIntro
        eyebrow="Reputation Details"
        title="Your civic reputation"
        description="See what your current tier means and which public activities affect it."
        actions={
          <Link
            href="/profile"
            className="dd-button-secondary inline-flex items-center px-4 py-2 text-sm"
          >
            Back to Profile
          </Link>
        }
      />

      <section className="dd-panel p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="dd-kicker">Current Tier</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[color:var(--dd-text)]">{safeSummary.tier}</h2>
            <p className="mt-2 text-sm text-[color:var(--dd-muted)]">{safeSummary.summary}</p>
          </div>
          <span className="rounded-full bg-civic-50 px-3 py-1 text-xs font-semibold text-[color:var(--dd-blue)]">{safeSummary.label}</span>
        </div>
      </section>

      <section className="dd-panel p-4 sm:p-6">
        <p className="dd-kicker">Tier Guide</p>
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          {TIER_EXPLANATIONS.map((entry) => (
            <article key={entry.tier} className={`rounded-3xl p-5 ${entry.tier === safeSummary.tier ? "dd-inverse" : "bg-[var(--dd-panel-muted)] text-[color:var(--dd-secondary)]"}`}>
              <h3 className="text-lg font-semibold">{entry.tier}</h3>
              <p className="mt-2 text-sm leading-7">{entry.description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="dd-panel p-4 sm:p-6">
        <p className="dd-kicker">Main Contributing Signals</p>
        <div className="mt-5 grid gap-4 lg:grid-cols-3">
          {contributionCards.map((card) => (
            <article key={card.title} className="rounded-2xl bg-[var(--dd-panel-muted)] p-5">
              <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">{card.title}</p>
              <p className="mt-2 text-lg font-semibold text-[color:var(--dd-text)]">{card.value}</p>
              <p className="mt-3 text-sm leading-7 text-[color:var(--dd-muted)]">{card.description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="dd-panel p-4 sm:p-6">
        <p className="dd-kicker">What Helped or Hurt</p>
        {plainLanguageBreakdown.length ? (
          <div className="mt-5 grid gap-4 lg:grid-cols-3">
            {plainLanguageBreakdown.map((entry) => (
              <article key={entry.title} className="rounded-2xl bg-[var(--dd-panel-muted)] p-5">
                <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">{entry.title}</p>
                <p className="mt-2 text-lg font-semibold text-[color:var(--dd-text)]">{entry.value}</p>
                <p className="mt-3 text-sm leading-7 text-[color:var(--dd-muted)]">{entry.description}</p>
              </article>
            ))}
          </div>
        ) : (
          <div className="mt-5 rounded-2xl bg-[var(--dd-panel-muted)] p-5 text-sm leading-7 text-[color:var(--dd-muted)]">
            A deeper quantitative breakdown is not available for this account yet, but the platform still shows the main signals that shape the current tier: public statement quality, debate integrity, community trust context, and interview responsiveness where applicable.
          </div>
        )}
      </section>
    </div>
  );
}
