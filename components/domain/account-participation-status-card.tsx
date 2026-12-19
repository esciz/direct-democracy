import { ArrowRight, Vote } from "lucide-react";
import Link from "next/link";

import type { AccountParticipationStatus } from "@/lib/civic-signals/account-participation-status";

type AccountParticipationStatusCardProps = {
  status: AccountParticipationStatus;
};

function yesNo(value: boolean) {
  return value ? "Yes" : "No";
}

export function AccountParticipationStatusCard({ status }: AccountParticipationStatusCardProps) {
  const metrics = [
    ["Can vote", yesNo(status.canCastSourceBackedVotes)],
    ["Verified analytics", yesNo(status.countsAsVerifiedStakeholderSignal)],
    ["Vote weight", status.voteWeight],
    ["Hidden weighting", status.hiddenWeighting ? "Enabled" : "Never"],
    ["Source-backed questions", status.sourceBackedQuestionsAvailable.toLocaleString()],
    ["Your real responses", status.existingRealResponses.toLocaleString()],
    ["Verified responses", status.existingVerifiedAnalyticsResponses.toLocaleString()],
  ] as const;

  return (
    <section className="dd-panel p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="dd-icon" aria-hidden><Vote size={19} /></span>
          <h2 className="text-xl font-bold tracking-tight">How your votes count</h2>
        </div>
        <span className={(status.countsAsVerifiedStakeholderSignal ? "dd-chip-accent " : "dd-chip-warning ") + "rounded-full px-3 py-1 text-xs"}>
          {status.countsAsVerifiedStakeholderSignal ? "Verified signal ready" : "Verification needed"}
        </span>
      </div>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-[var(--dd-muted)]">{status.explanation}</p>
      <dl className="dd-panel-muted mt-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-4 p-4">
        {metrics.map(([label, value]) => (
          <div key={label} className="flex flex-col-reverse justify-end gap-1">
            <dt className="text-xs font-medium leading-4 text-[var(--dd-muted)]">{label}</dt>
            <dd className="text-lg font-bold tabular-nums leading-6">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm leading-6">
        <p className="max-w-3xl text-[var(--dd-secondary)]">{status.nextStep}</p>
        {!status.countsAsVerifiedStakeholderSignal && status.signedIn ? (
          <Link href="/account/verification#residency-review" className="dd-button-secondary inline-flex items-center gap-2 px-4 py-2 text-sm">
            Verify residency <ArrowRight size={15} aria-hidden />
          </Link>
        ) : null}
      </div>
    </section>
  );
}
