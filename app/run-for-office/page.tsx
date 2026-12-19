import Link from "next/link";

import { PageIntro } from "@/components/ui/page-intro";
import { getVoiceAccess } from "@/lib/voices/access";
import { getCurrentUser } from "@/lib/server/auth-session";
import { getLatestCandidateDraftForUser, getRunForOfficeOpportunities } from "@/lib/candidates/drafts";

export default async function RunForOfficePage() {
  const [currentUser, actor] = await Promise.all([getCurrentUser(), getVoiceAccess().catch(() => null)]);
  const [draft, opportunities] = await Promise.all([
    actor ? getLatestCandidateDraftForUser(actor.accountId) : null,
    getRunForOfficeOpportunities(currentUser),
  ]);
  const electionId = draft?.electionId ?? opportunities[0]?.electionId;
  const startPath = electionId ? "/run-for-office/races/" + encodeURIComponent(electionId) : "/run-for-office/races";

  return (
    <div className="space-y-6 pb-8">
      <PageIntro
        eyebrow="Run for Office"
        title="Explore what running for office could look like"
        description="This is a low-pressure planning space. You can learn how it works, browse races tied to your community, and build a draft candidate profile before anything becomes public."
        meta={
          <>
            <span className="rounded-full bg-civic-50 px-3 py-1 text-xs font-semibold text-civic-700">
              Platform exploration only
            </span>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
              Official filing still happens elsewhere
            </span>
          </>
        }
      />

      <section className="grid gap-4 lg:grid-cols-3">
        <article className="dd-panel p-4 sm:p-6">
          <p className="text-sm font-semibold uppercase tracking-[0.16em] text-civic-700">Learn</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink">Learn how it works</h2>
          <p className="mt-3 text-sm leading-6 text-slate-600">
            Start with general guidance on office types, basic requirements, filing resources, and how to build support.
          </p>
          <Link
            href="/run-for-office/guide"
            className="mt-6 inline-flex rounded-full border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
          >
            Learn how it works
          </Link>
        </article>

        <article className="dd-panel p-4 sm:p-6">
          <p className="text-sm font-semibold uppercase tracking-[0.16em] text-civic-700">Races</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink">Explore available races</h2>
          <p className="mt-3 text-sm leading-6 text-slate-600">
            Review upcoming races connected to your community and see what each office would involve at a high level.
          </p>
          <Link
            href="/run-for-office/races"
            className="mt-6 inline-flex rounded-full border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
          >
            Explore available races
          </Link>
        </article>

        <article className="dd-panel dd-inverse p-4 sm:p-6">
          <p className="text-sm font-semibold uppercase tracking-[0.16em] text-civic-700">Draft</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink">Start candidate profile</h2>
          <p className="mt-3 text-sm leading-6 text-slate-700">
            Build a draft with your bio and campaign promises. Nothing becomes public until you choose to publish.
          </p>
          <Link
            href={startPath}
            className="mt-6 inline-flex rounded-full bg-slate-950 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800"
          >
            {draft ? "Continue draft candidate profile" : "Start candidate profile"}
          </Link>
        </article>
      </section>

      <section className="dd-panel space-y-3 p-4 sm:p-6">
        <h2 className="text-xl font-bold">Public announcements</h2>
        <p className="max-w-3xl text-sm leading-6 text-[var(--dd-secondary)]">
          Anyone can read the guidance. Sign in to prepare a draft. Public announcements require a visible profile and current trusted voice access. Announcing here does not file election paperwork.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link className="dd-button-secondary inline-flex items-center px-4 py-2 text-sm" href="/voices/review">Check trusted voice access</Link>
          <Link className="dd-button-secondary inline-flex items-center px-4 py-2 text-sm" href="/voices/announcements">View announcements</Link>
        </div>
      </section>
    </div>
  );
}
