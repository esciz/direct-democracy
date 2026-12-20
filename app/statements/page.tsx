import Link from "next/link";
import { ArrowRight, ListChecks, PenLine } from "lucide-react";
import { PageIntro } from "@/components/ui/page-intro";
import { RatingBreakdown } from "@/components/domain/civic-resume";
import { getCommunityById, getGeographicCommunities } from "@/lib/community/communities";
import { participate } from "@/lib/participation/actions";
import { participationMember } from "@/lib/participation/member";
import { featuredFigures, figureDirectory, figureStatements } from "@/lib/statements/public-figures";
import { localStatements } from "@/lib/statements/resolve";
import { statementHref, statementId } from "@/lib/statements/subject";
import { statementRatingSummaries } from "@/lib/statements/summary";

export const dynamic = "force-dynamic";
export const metadata = { title: "Statement checks | Direct Democracy" };
const button = "dd-button-primary inline-flex min-h-11 items-center justify-center gap-2 px-4 py-2 text-sm";
const alt = "dd-button-secondary inline-flex min-h-11 items-center justify-center gap-2 px-4 py-2 text-sm";
const select = "dd-input mt-2 block w-full min-w-0 px-3 py-2.5 text-base";
const muted = "text-sm leading-6 text-[var(--dd-muted)]";
type Params = { status?: string; person?: string; communityId?: string; page?: string };

export default async function StatementIndex({ searchParams }: { searchParams: Promise<Params> }) {
  const query = await searchParams;
  const member = await participationMember().catch(() => null);
  const place = getCommunityById(query.communityId) ?? getCommunityById(member?.community ?? undefined) ?? getCommunityById("carson-city")!;
  const person = figureDirectory.find(p => p.id === query.person);
  const [figures, local] = await Promise.all([
    (person ? figureStatements(person.kind, person.id) : featuredFigures()).catch(() => null),
    localStatements(place).catch(() => null),
  ]);
  const max = Math.max(1, Math.ceil((local?.length ?? 0) / 6));
  const page = Math.min(max, Math.max(1, Math.floor(Number(query.page)) || 1));
  const residents = local?.slice((page - 1) * 6, page * 6);
  const summaries = await statementRatingSummaries((figures ?? []).map(statementId));
  const link = (n: number) => "/statements?communityId=" + place.id + "&page=" + n + "#residents";
  return <div className="mx-auto max-w-5xl space-y-6 pb-10 [overflow-wrap:anywhere]">
    <PageIntro eyebrow="Public evidence" title="Statement checks"
      description="What does the evidence support? Read the source, compare interpretations and add a citation of your own. Each rating applies to one statement."
      actions={<><Link className={alt} href="/credibility">Credibility history</Link><Link href="#contribute" className={button}><PenLine size={16} aria-hidden /> Share a statement</Link></>} />
    {query.status && <p role="status" className="dd-panel-muted p-4">{query.status === "changed" ? "That statement changed or is no longer public. Check the latest version before rating." : "That record couldn’t be checked. Please try again."}</p>}
    <section id="figures" className="scroll-mt-28 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><h2 className="text-xl font-bold sm:text-2xl">Officials and candidates</h2>
          <p className={muted + " mt-1"}>Sourced summaries from meeting minutes and campaign materials.</p></div>
        <form action="/statements#figures" className="flex w-full min-w-0 flex-wrap items-end gap-2 sm:w-auto">
          <input name="communityId" type="hidden" value={place.id} />
          <label className="min-w-0 flex-1 text-sm font-semibold">View statements by
            <select className={select} name="person" defaultValue={person?.id ?? ""}>
              <option value="">Featured speakers</option>
              {(["official","candidate"] as const).map(kind => <optgroup key={kind} label={kind === "official" ? "Officials" : "Candidates"}>
                {figureDirectory.filter(f => f.kind === kind).map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
              </optgroup>)}
            </select>
          </label>
          <button className={alt}>View</button>
        </form>
      </div>
      {!figures?.length && <p className="dd-panel p-5">{figures ? "No reviewed statements are available for this profile." : "We couldn’t check the public records right now."}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {figures?.map(s => <Link key={statementId(s)} href={statementHref(s)} className="dd-tile flex min-w-0 flex-col gap-3 p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <span className="dd-kicker">{s.kind === "candidate" ? "Candidate" : "Official"} · {s.form === "quote" ? "Quotation" : "Summary"}</span>
            <ListChecks size={20} className="shrink-0 text-[var(--dd-teal)]" aria-hidden />
          </div>
          <h3 className="text-xl font-bold">{s.author}</h3>
          <p className="flex-1 leading-7">{s.text}</p>
          <p className={muted}>{s.context}{s.date && " · " + s.date.slice(0, 10)}</p>
          <RatingBreakdown data={summaries.get(statementId(s))} />
          <span className="inline-flex items-center gap-1 text-sm font-bold text-[var(--dd-blue)]">Check the evidence <ArrowRight size={16} aria-hidden /></span>
        </Link>)}
      </div>
      <p className={muted}>A summary is a reading of the linked source. Check what the source says, even if you disagree with the policy. Community ratings do not establish a verdict about a person.</p>
    </section>
    <section id="residents" className="scroll-mt-28 space-y-4 border-t border-[var(--dd-border)] pt-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-xl font-bold sm:text-2xl">Resident statements</h2>
        <form action="/statements#residents" className="flex w-full min-w-0 flex-wrap items-end gap-2 sm:w-auto">
          {person && <input type="hidden" name="person" value={person.id} />}
          <label className="min-w-0 flex-1 text-sm font-semibold">Community
            <select className={select} defaultValue={place.id} name="communityId">
              {getGeographicCommunities().map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <button className={alt}>View</button>
        </form>
      </div>
      {!residents?.length && <p className="dd-panel p-5">{residents ? "No statements have been shared here yet." : "Resident statements are temporarily unavailable."}{" "}
        <Link className="font-semibold text-[var(--dd-blue)]" href={"/discussions?communityId=" + place.id}>Browse {place.name} discussions</Link>
      </p>}
      {residents?.map(s => <Link key={statementId(s)} href={statementHref(s)} className="dd-tile block space-y-2 p-5">
        <p className="font-bold">{s.author} <span className={muted + " font-normal"}>· {s.date && new Date(s.date).toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "America/Los_Angeles" })}</span></p>
        <p className="leading-7">{s.text}</p>
        <span className="inline-flex items-center gap-2 text-sm font-bold text-[var(--dd-blue)]">Check the evidence <ArrowRight size={15} aria-hidden /></span>
      </Link>)}
      {max > 1 && <div className="flex items-center gap-4">{page > 1 && <Link href={link(page - 1)} className={alt}>Newer</Link>}
        <span>{page} of {max}</span>{page < max && <Link className={alt} href={link(page + 1)}>Older</Link>}</div>}
    </section>
    <section id="contribute" className="dd-panel scroll-mt-28 space-y-3 p-5 sm:p-6">
      <h2 className="text-xl font-bold">Share a statement in {place.name}</h2>
      {member?.publicName && local ? <form action={participate} className="space-y-3">
        <input type="hidden" name="communityId" value={place.id} />
        <input type="hidden" name="topic" value="square" />
        <input type="hidden" name="statement" value="yes" />
        <label className="block text-sm font-semibold">One checkable claim
          <textarea name="text" className={select} required minLength={12} maxLength={600} rows={4}
            placeholder="Include a specific decision, amount or date and where others can check it." />
        </label>
        <p className={muted}>This will appear under {member.publicName} in the public town square. Members can reply and rate it with evidence. Remove it from the original discussion at any time.</p>
        <button className={button} name="action" value="comment">Publish statement</button>
      </form> : <div className="flex flex-wrap items-center justify-between gap-3">
        <p className={muted}>A public profile and a confirmed email are required to share a named statement.</p>
        {member ? <Link className={alt} href="/profile#profile-visibility">Profile settings</Link> : <Link className={button} href="/auth?next=%2Fstatements">Sign in to participate</Link>}
      </div>}
    </section>
  </div>;
}
