import Link from "next/link";

import { getSafeCivicActivitySummary } from "@/lib/server/profile-activity";

type ProfileCivicActivitySectionProps = {
  userId: string;
};

const COUNT_LABELS = [
  { key: "post", label: "Posts" },
  { key: "debate", label: "Debates" },
  { key: "petition", label: "Petitions" },
  { key: "event", label: "Events" },
  { key: "interview", label: "Interviews" },
  { key: "endorsement", label: "Endorsements" },
  { key: "caseContribution", label: "Case Contributions" },
] as const;

export async function ProfileCivicActivitySection({ userId }: ProfileCivicActivitySectionProps) {
  const summary = await getSafeCivicActivitySummary(userId).catch(() => null);

  if (!summary) {
    return (
      <section className="dd-panel p-4 sm:p-6">
        <p className="dd-kicker">Activity</p>
        <h2 className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-text)]">Recent contributions</h2>
        <p className="mt-2 text-sm text-[color:var(--dd-muted)]">Activity could not be loaded right now. The rest of your profile is still available.</p>
      </section>
    );
  }

  const totalCount = COUNT_LABELS.reduce((total, entry) => total + summary.counts[entry.key], 0);

  return (
    <section className="dd-panel p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="dd-kicker">Activity</p>
          <h2 className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-text)]">Recent contributions</h2>
          <p className="mt-2 text-sm text-[color:var(--dd-muted)]">{totalCount} public contribution{totalCount === 1 ? "" : "s"} across your civic activity.</p>
        </div>
        <Link
          href="/profile/activity"
          className="text-sm font-semibold text-[color:var(--dd-blue)] hover:underline"
        >
          View all activity
        </Link>
      </div>

      <div className="mt-5 border-y border-[color:var(--dd-border)]">
        {summary.recentItems.length ? (
          <div className="divide-y divide-[color:var(--dd-border)]">
            {summary.recentItems.map((item) => (
              <Link
                key={`${item.kind}-${item.id}`}
                href={item.href}
                className="block py-4 transition hover:bg-[var(--dd-panel-muted)]"
              >
                <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[color:var(--dd-muted)]">{item.meta}</span>
                <p className="mt-2 text-sm font-semibold text-[color:var(--dd-text)]">{item.title}</p>
              </Link>
            ))}
          </div>
        ) : (
          <div className="py-5 text-sm text-[color:var(--dd-muted)]">No public activity yet.</div>
        )}
      </div>

      <details className="mt-4 text-sm">
        <summary className="cursor-pointer font-semibold text-[color:var(--dd-secondary)] hover:text-[color:var(--dd-blue)]">Contribution counts</summary>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {COUNT_LABELS.map((entry) => (
            <div key={entry.key} className="flex items-center justify-between rounded-lg border border-[color:var(--dd-border)] bg-[var(--dd-panel-muted)] px-3 py-2">
              <span className="text-[color:var(--dd-muted)]">{entry.label}</span>
              <span className="font-semibold text-[color:var(--dd-text)]">{summary.counts[entry.key]}</span>
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}
