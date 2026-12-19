import Link from "next/link";

import { RecommendedDebatePanel } from "@/components/domain/recommended-debate-panel";
import { PageIntro } from "@/components/ui/page-intro";
import { getCurrentUser } from "@/lib/server/auth-session";
import { getUserCivicActivityCollection } from "@/lib/server/profile-activity";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "post", label: "Posts" },
  { key: "debate", label: "Debates" },
  { key: "petition", label: "Petitions" },
  { key: "event", label: "Events" },
  { key: "interview", label: "Interviews" },
  { key: "endorsement", label: "Endorsements" },
  { key: "caseContribution", label: "Case Contributions" },
] as const;

type ProfileActivityPageProps = {
  searchParams?: Promise<{
    type?: string;
  }>;
};

export default async function ProfileActivityPage({ searchParams }: ProfileActivityPageProps) {
  const currentUser = await getCurrentUser();
  const params = searchParams ? await searchParams : undefined;
  const selectedType = FILTERS.some((entry) => entry.key === params?.type) ? (params?.type as (typeof FILTERS)[number]["key"]) : "all";
  const activity = await getUserCivicActivityCollection(currentUser.id).catch(() => null);
  const items = activity
    ? selectedType === "all"
      ? activity.allItems
      : activity.allItems.filter((item) => item.kind === selectedType)
    : [];

  return (
    <div className="space-y-5">
      <PageIntro
        eyebrow="Profile Activity"
        title="Your public civic activity"
        description="Filter your posts, debates, petitions, events, interviews, endorsements and case work."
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
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((filter) => {
            const href = filter.key === "all" ? "/profile/activity" : `/profile/activity?type=${encodeURIComponent(filter.key)}`;
            const active = selectedType === filter.key;

            return (
              <Link
                key={filter.key}
                href={href}
                scroll={false}
                aria-current={active ? "page" : undefined}
                className={`inline-flex items-center px-3 py-2 text-sm font-semibold transition ${
                  active ? "dd-button-primary" : "dd-button-secondary"
                }`}
              >
                {filter.label}
              </Link>
            );
          })}
        </div>
      </section>

      <section className="dd-panel p-4 sm:p-6">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {FILTERS.filter((entry) => entry.key !== "all").map((entry) => (
            <div key={entry.key} className="rounded-2xl bg-[var(--dd-panel-muted)] p-4">
              <p className="text-xs uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">{entry.label}</p>
              <p className="mt-2 text-lg font-semibold text-[color:var(--dd-text)]">{activity?.counts[entry.key] ?? 0}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="dd-panel p-4 sm:p-6">
        <div>
          <p className="dd-kicker">Activity Record</p>
          <h2 className="mt-2 text-xl font-bold tracking-tight text-[color:var(--dd-text)]">
            {selectedType === "all" ? "All public activity" : FILTERS.find((entry) => entry.key === selectedType)?.label}
          </h2>
          <p className="mt-2 text-sm text-[color:var(--dd-muted)]">
            This page keeps the full activity history separate from the main profile so the core profile route stays fast and readable.
          </p>
        </div>

        {items.length ? (
          <div className="mt-6 space-y-3">
            {items.map((item) => (
              <Link
                key={`${item.kind}-${item.id}`}
                href={item.href}
                className="block rounded-2xl bg-[var(--dd-panel-muted)] p-4 transition hover:bg-[var(--dd-blue-soft)]"
              >
                <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[color:var(--dd-secondary)] ring-1 ring-[color:var(--dd-border)]">{item.meta}</span>
                <p className="mt-3 text-base font-semibold text-[color:var(--dd-text)]">{item.title}</p>
              </Link>
            ))}
          </div>
        ) : (
          <div className="mt-6 rounded-2xl bg-[var(--dd-panel-muted)] p-4 text-sm text-[color:var(--dd-muted)]">
            No public activity is available for this filter yet.
          </div>
        )}
      </section>

      {selectedType === "all" || selectedType === "debate" ? (
        <RecommendedDebatePanel
          title="Recommended next debates"
          description="Explore debates related to your recent contributions."
          recommendations={activity?.recommendedDebates ?? []}
          compact
        />
      ) : null}
    </div>
  );
}
