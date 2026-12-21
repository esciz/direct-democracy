import Link from "next/link";

import { PetitionList } from "@/components/domain/petition-list";
import { PageIntro } from "@/components/ui/page-intro";
import { communityName, topics, trackerHref } from "@/lib/issue-tracker/topics";
import { petitionsHref } from "@/lib/petitions/issue-petitions";
import { getAllPetitions } from "@/lib/petitions/store";

type PetitionsPageProps = {
  searchParams?: Promise<{
    error?: string;
    communityId?: string;
  }>;
};

export default async function PetitionsPage({ searchParams }: PetitionsPageProps) {
  const params = searchParams ? await searchParams : undefined;
  const allowDemoData = process.env.NEXT_PUBLIC_ENABLE_DEMO_MODE === "true";
  const shown = topics.filter(t => params?.communityId === undefined || t.communityId === params.communityId);
  const communities = [...new Set(shown.map(t => t.communityId))];
  const petitions = allowDemoData ? await getAllPetitions() : [];

  return (
    <div className="space-y-6 py-8">
      <PageIntro
        eyebrow="Petitions"
        title="Jurisdiction petitions"
        description="Anyone can read these petitions. We check local voter verification for each issue when you publish or sign. These requests stay on the site."
        meta={
          <>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
              {shown.length} tracked {shown.length === 1 ? "issue" : "issues"}
            </span>
            {allowDemoData && <span className="rounded-full bg-civic-50 px-3 py-1 text-xs font-semibold text-civic-700">
              {petitions.length} demo petitions
            </span>}
          </>
        }
        actions={
          allowDemoData ? (
          <Link
            href="/petitions/create"
            className="inline-flex rounded-full bg-civic-500 px-4 py-3 text-sm font-semibold text-white transition hover:bg-civic-700"
          >
            Create petition
          </Link>
          ) : null
        }
      />
      {params?.error === "verification" ? (
        <section className="rounded-[1.75rem] border border-orange-200 bg-orange-50 p-5 text-sm text-orange-900 shadow-card">
          Choose an issue to check your local voter verification before publishing or signing.
        </section>
      ) : null}
      <div className="grid gap-5 md:grid-cols-2">
        {communities.map(id => {
          const local = shown.filter(t => t.communityId === id);
          return <section className="dd-panel space-y-3 p-5" key={id}>
            <h2 className="text-xl font-bold">{communityName(local[0])}</h2>
            <ul className="divide-y divide-[var(--dd-border)]">{local.map(t =>
              <li key={t.id}>
                <Link className="flex min-h-11 items-center justify-between gap-3 py-3 font-semibold text-[var(--dd-blue)]" href={petitionsHref(t)}>
                  {t.title}<span aria-hidden>→</span>
                </Link>
              </li>)}</ul>
            <Link href={trackerHref(id)} className="text-sm underline">Read the issue records</Link>
          </section>;
        })}
      </div>
      {!shown.length && <p>No tracked issues are available here yet.</p>}
      {params?.communityId !== undefined && <Link className="inline-block font-semibold text-[var(--dd-blue)]" href="/petitions">Browse all communities</Link>}
      {allowDemoData && <PetitionList petitions={petitions} />}
    </div>
  );
}
