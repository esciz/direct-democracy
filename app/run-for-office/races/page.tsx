import Link from "next/link";

import { RunForOfficeOpportunityCard } from "@/components/domain/run-for-office-opportunity-card";
import { PageIntro } from "@/components/ui/page-intro";
import { getCurrentUser } from "@/lib/server/auth-session";
import { getRunForOfficeOpportunities } from "@/lib/candidates/drafts";

export default async function RunForOfficeRacesPage() {
  const currentUser = await getCurrentUser();

  const opportunities = await getRunForOfficeOpportunities(currentUser);

  return (
    <div className="space-y-6 pb-8">
      <PageIntro
        eyebrow="Available races"
        title="Explore races connected to your community"
        description="Review offices in your community, including past races. Sign in to draft a statement. Check with the election office for the next filing period."
        meta={
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
            {currentUser.jurisdictionName}
          </span>
        }
      />
      <div className="flex flex-wrap gap-3">
        <Link className="dd-button-secondary inline-flex items-center px-4 py-2 text-sm" href="/run-for-office/guide">How to run for office</Link>
        <Link className="dd-button-secondary inline-flex items-center px-4 py-2 text-sm" href="/voices/announcements">View announcements</Link>
      </div>
      {!opportunities.length && <p className="dd-panel p-4">No races are listed for this area yet.</p>}
      <div className="grid gap-4 xl:grid-cols-2">
        {opportunities.map((opportunity) => (
          <RunForOfficeOpportunityCard key={opportunity.electionId} opportunity={opportunity} />
        ))}
      </div>
    </div>
  );
}
