import { RecordsAndDebates } from "@/components/domain/records-and-debates";
import Link from "next/link";

import { BallotBoxIcon, EventArcIcon } from "@/components/ui/action-icons";
import { PageIntro } from "@/components/ui/page-intro";
import { SectionHeading } from "@/components/ui/section-heading";
import { getGeographicCommunities } from "@/lib/community/communities";

const meetingCategories = [
  { id: "schools", title: "School boards", description: "School budgets, district policies, and decisions that shape the classroom." },
  { id: "planning", title: "Planning and zoning", description: "Land use, new development, and changes to your neighborhood." },
  { id: "committees", title: "Committees and advisory boards", description: "Subcommittees, working groups, and recommendations before a final decision." },
  { id: "council", title: "City councils and county boards", description: "Local budgets, public services, ordinances, and community priorities." },
];

const participationSteps = [
  { title: "Read the agenda", description: "Find the board, the meeting, and the item you care about. Open the official agenda to understand what is being considered." },
  { title: "Take part through the official channel", description: "Check the meeting notice for where to attend or watch, how to submit a comment, and any deadlines or speaking rules." },
  { title: "Come back for the outcome", description: "Look for posted minutes, recordings, and official actions. See what was decided and what still needs follow-up." },
];

export function MeetingFirstLanding() {
  const communities = getGeographicCommunities()
    .filter((community) => community.scope === "local")
    .sort((left, right) => left.name.localeCompare(right.name));

  return (
    <div className="space-y-8 pb-10">
      <PageIntro
        eyebrow="Your local government"
        title="Know what is being decided. Know how to take part."
        description="The meetings closest to home matter. Find school boards, zoning hearings, and small committees—then use official agendas and notices to make your voice heard."
        meta={<span className="text-sm text-cyan-100">Start with Nevada · No account needed to browse</span>}
        visual={
          <form action="/events" method="get" className="dd-panel-muted space-y-4 rounded-3xl p-5 sm:p-6">
            <div className="flex items-center gap-3 text-cyan-200">
              <EventArcIcon className="h-6 w-6" />
              <h2 className="text-lg font-semibold text-slate-50">Start close to home</h2>
            </div>
            <input type="hidden" name="source" value="official" />
            <div className="space-y-2">
              <label htmlFor="landing-community" className="block text-sm font-medium text-slate-200">Your Nevada city or county</label>
              <select id="landing-community" name="communityId" defaultValue="" required aria-describedby="landing-coverage-note" className="dd-input min-h-12 w-full rounded-xl px-3 py-3 text-base">
                <option value="" disabled>Choose a community</option>
                {communities.map((community) => <option key={community.id} value={community.id}>{community.name}</option>)}
              </select>
            </div>
            <button type="submit" className="dd-button-primary inline-flex min-h-12 w-full items-center justify-center rounded-full px-5 py-3 text-sm font-semibold transition hover:-translate-y-0.5">Find local meetings</button>
            <p id="landing-coverage-note" className="text-xs leading-5 text-slate-400">Coverage varies by community. Official sources are linked so you can confirm the latest details.</p>
            <Link href="/events?source=official" className="inline-flex min-h-11 items-center text-sm font-semibold text-cyan-200 underline decoration-cyan-300/40 underline-offset-4 hover:text-cyan-100">Browse official meetings</Link>
          </form>
        }
      />

      <RecordsAndDebates />
      <section className="space-y-5">
        <SectionHeading eyebrow="Local decisions" title="Small meetings. Real consequences." description="You do not need to follow every level of government. Start with the room where your issue is being discussed." />
        <div className="grid gap-4 sm:grid-cols-2">
          {meetingCategories.map((category) => (
            <Link key={category.id} href={`/events?source=official&meetingCategory=${category.id}`} className="dd-panel group rounded-3xl p-5 transition hover:border-cyan-300/40 sm:p-6">
              <h3 className="text-lg font-semibold text-slate-50">{category.title}</h3>
              <p className="mt-2 text-sm leading-6 text-slate-400">{category.description}</p>
              <span className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-cyan-200">Find meetings <span aria-hidden="true" className="transition group-hover:translate-x-1">→</span></span>
            </Link>
          ))}
        </div>
      </section>

      <section className="dd-panel space-y-6 rounded-[1.9rem] p-6 sm:p-8" aria-labelledby="participation-heading">
        <div>
          <h2 id="participation-heading" className="text-2xl font-semibold tracking-tight text-slate-50">From an agenda to a voice in the room</h2>
          <p className="mt-2 text-sm leading-6 text-slate-400">A practical path for your first meeting and the ones after it.</p>
        </div>
        <ol className="grid gap-6 md:grid-cols-3">
          {participationSteps.map((step, index) => (
            <li key={step.title} className="space-y-3">
              <span aria-hidden="true" className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-cyan-300/20 bg-cyan-400/10 text-sm font-semibold text-cyan-200">{index + 1}</span>
              <h3 className="text-base font-semibold text-slate-100">{step.title}</h3>
              <p className="text-sm leading-6 text-slate-400">{step.description}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="dd-panel-muted flex flex-col gap-5 rounded-3xl p-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-4">
          <span className="mt-1 text-emerald-200"><BallotBoxIcon className="h-6 w-6" /></span>
          <div>
            <h2 className="text-xl font-semibold text-slate-50">Make voting a regular habit</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">Vote on civic questions in Direct Democracy and see the community signal. In-app votes express public opinion; they do not cast an official government ballot or submit public comment.</p>
          </div>
        </div>
        <Link href="/voting" className="dd-button-primary inline-flex min-h-12 shrink-0 items-center justify-center rounded-full px-6 py-3 text-sm font-semibold transition hover:-translate-y-0.5">Vote</Link>
      </section>
    </div>
  );
}
