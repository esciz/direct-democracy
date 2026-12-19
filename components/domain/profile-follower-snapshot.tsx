import type { FollowerSnapshotSummary } from "@/lib/social/follows";

type ProfileFollowerSnapshotProps = {
  snapshot: FollowerSnapshotSummary;
};

function SnapshotPill({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-full border border-[color:var(--dd-border)] bg-[var(--dd-panel-muted)] px-3 py-2 text-xs font-semibold text-[color:var(--dd-text)]">
      <span className="text-[color:var(--dd-muted)]">{label}</span>{" "}
      <span className="text-[color:var(--dd-teal)]">{value}</span>
    </div>
  );
}

export function ProfileFollowerSnapshot({ snapshot }: ProfileFollowerSnapshotProps) {
  return (
    <section className="dd-panel p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="dd-kicker">Follower Snapshot</p>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[color:var(--dd-muted)]">
            Based on {snapshot.visibleFollowerCount} visible in-app follower{snapshot.visibleFollowerCount === 1 ? "" : "s"}.
            This snapshot covers only visible followers.
          </p>
        </div>
      </div>
      <div className="mt-5 grid gap-4 xl:grid-cols-3">
        <div className="rounded-[1.25rem] border border-[color:var(--dd-border)] bg-[var(--dd-panel-muted)] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Ideological mix</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {snapshot.ideologicalMix.map((entry) => (
              <SnapshotPill
                key={entry.label}
                label={entry.label}
                value={`${entry.percentage}%`}
              />
            ))}
          </div>
        </div>
        <div className="rounded-[1.25rem] border border-[color:var(--dd-border)] bg-[var(--dd-panel-muted)] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Reach breakdown</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {snapshot.reachBreakdown.map((entry) => (
              <SnapshotPill
                key={entry.label}
                label={entry.label}
                value={`${entry.percentage}%`}
              />
            ))}
          </div>
        </div>
        <div className="rounded-[1.25rem] border border-[color:var(--dd-border)] bg-[var(--dd-panel-muted)] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--dd-muted)]">Strongest visible places</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {snapshot.topJurisdictions.map((entry) => (
              <SnapshotPill
                key={entry.label}
                label={entry.label}
                value={`${entry.count}`}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
