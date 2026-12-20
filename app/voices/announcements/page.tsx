import { announcementStatement, announcementPromises } from "@/lib/civic/project";
import { StatementLink } from "@/components/domain/statement-link";
import Link from "next/link";
import { PageIntro } from "@/components/ui/page-intro";
import { readAnnouncements } from "@/lib/candidates/announcement-store";
import { withdrawAnnouncement } from "@/lib/candidates/draft-actions";
import { publicNames } from "@/lib/participation/member";
import { getVoiceAccess } from "@/lib/voices/access";

export const metadata = { title: "Candidacy announcements" };

export default async function AnnouncementsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const [actor, rows, params] = await Promise.all([
    getVoiceAccess().catch(() => null), readAnnouncements().catch(() => null), searchParams,
  ]);
  // Resolve names at read time so private profiles and their statements disappear together.
  const names = await publicNames((rows ?? []).map(r => r.profileId));
  const visible = rows?.filter(row => names.has(row.profileId) || actor?.accountId === row.accountId);
  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-8">
      <PageIntro eyebrow="Local voices" title="Candidacy announcements"
        description="These statements describe a member’s intent to run. They do not confirm a filing, ballot position, endorsement or election result."
        actions={<Link href="/run-for-office" className="dd-button-primary inline-flex items-center px-4 py-2 text-sm">Explore running for office</Link>} />
      {params.error && <p role="alert" className="dd-chip-warning rounded-xl p-4 text-sm">The announcement changed or could not be removed. Check the latest version before trying again.</p>}
      {!visible?.length && <p className="dd-panel p-5 text-sm">{rows ? "No public announcements yet." : "Announcements are temporarily unavailable."}</p>}
      {visible?.map(row => {
        const mine = actor?.accountId === row.accountId;
        return <article key={row.id} id={row.id} className="dd-panel scroll-mt-24 space-y-3 p-4 sm:p-6">
          <p className="dd-kicker">{names.has(row.profileId) ? "Self-declared intent" : "Hidden · your profile is private"}</p>
          <h2 className="text-xl font-bold">{names.get(row.profileId) ?? "Your announcement"} · {row.office}</h2>
          <p className="text-sm text-[var(--dd-muted)]">{row.jurisdiction} · {row.electionDay ? "Election " + row.electionDay : "Future election, date unspecified"} · Updated {row.revision.slice(0, 10)}</p>
          <p className="whitespace-pre-wrap leading-7">{row.statement}</p>
          {row.promises.length > 0 && <ul className="dd-panel-muted space-y-3 p-4 text-sm leading-6">
            {row.promises.map((promise, i) => <li key={promise.id}>
              <strong>{promise.title}</strong>{promise.category && " · " + promise.category}
              {promise.description && <p>{promise.description}</p>}
              {names.has(row.profileId) && <StatementLink statement={announcementPromises(row, names.get(row.profileId)!)[i]} />}
            </li>)}
          </ul>}
          {names.has(row.profileId) && <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <StatementLink statement={announcementStatement(row, names.get(row.profileId)!)} />
            <Link className="text-sm font-bold text-[var(--dd-blue)]" href={"/citizens/" + encodeURIComponent(row.profileId) + "?work=statements#work"}>Credibility history</Link>
            <Link className="text-sm font-bold text-[var(--dd-blue)]" href={"/citizens/" + encodeURIComponent(row.profileId) + "#civic-resume"}>View civic résumé</Link>
          </div>}
          {(mine || actor?.moderator) && <form action={withdrawAnnouncement} className="flex flex-wrap gap-3">
            <input type="hidden" name="id" value={row.id} />
            <input type="hidden" name="revision" value={row.revision} />
            {mine && <Link className="dd-button-secondary inline-flex items-center px-4 py-2 text-sm" href={"/run-for-office/races/" + encodeURIComponent(row.electionId) + "?edit=public"}>Edit announcement</Link>}
            <button type="submit" className="dd-button-secondary px-4 py-2 text-sm">{mine ? "Withdraw announcement" : "Remove announcement"}</button>
          </form>}
        </article>;
      })}
      <Link href="/voices#service" className="inline-flex py-3 text-sm font-bold text-[var(--dd-blue)] hover:underline">How to become a trusted voice</Link>
    </div>
  );
}
