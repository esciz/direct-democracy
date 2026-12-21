import Link from "next/link";
import { SourceNotes } from "../source-notes";
import { readStateEvidence } from "@/lib/financials/read-state-evidence";
import { AccountabilityTabs } from "../accountability-tabs";

export const dynamic = "force-dynamic";
export const metadata = { title: "Nevada campaign filings | Direct Your Democracy" };
const link = "inline-flex min-h-10 items-center font-semibold text-[color:var(--dd-blue)] underline-offset-4 hover:underline";
const card = "dd-panel min-w-0 space-y-3 rounded-2xl p-4 sm:p-6";
const muted = "text-sm leading-6 text-[color:var(--dd-muted)]";
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const money = (n: number) => usd.format(n/100);
const date = (s: string) => new Date(s).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });

export default async function StateFilings({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0,100) : "";
  const data = await readStateEvidence();
  const search = <a className={link} href="https://nvsos.gov/SOSCandidateServices/AnonymousAccess/CEFDSearchUU/Search.aspx">Search Nevada’s filing portal ↗</a>;
  if (!data) return <section className={card}><h1 className="dd-title">Nevada campaign filings</h1>
    <p>We couldn’t match the filings to this release. We’ve withheld the amounts until we can verify them.</p>{search}</section>;
  const { summary: s, reports, release } = data;
  const quarters = new Map(data.quarters.map(r=>[r.sourceUrl,r]));
  const groups = new Map<string, typeof reports>();
  for (const row of reports) {
    const key = row.candidate + " · " + row.office;
    if (q && !q.toLowerCase().split(/\s+/).every(term => key.toLowerCase().includes(term))) continue;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  return <div className="mx-auto max-w-5xl space-y-5 pb-12 text-[color:var(--dd-text)]" data-state-digest={s.digest}>
    <AccountabilityTabs view="campaigns" />
    <section className={card}>
      <p className="dd-kicker">Nevada Secretary of State</p>
      <h2 className="text-2xl font-bold tracking-tight">Quarterly campaign filings</h2>
      <p><strong>{s.published} reports for {s.profiles} name and office combinations.</strong> Compare what each candidate reported receiving and spending during a single quarter. Missing reports leave gaps in the campaign’s history.</p>
      <div className={"dd-panel-muted space-y-1 rounded-xl p-4 " + muted}>
        <p>We reviewed {s.browserReviewed} forms in the state viewer on {date(s.observedOn)}.{s.archived > 0 && <> We also have {s.archived} archived {s.archived===1?"form":"forms"} with unknown download dates.</>}</p>
        <p>{!s.scheduled ? "Automatic checks are unavailable for this release." :
          <>The {s.checkedAt && date(s.checkedAt)} check confirmed {s.verified} forms and deferred {s.deferred}. {s.blocked ? "Nevada restricted automated access. " : s.unavailable ? "Some requests failed. " : ""}</>}
          {release?.status === "overdue" && " The daily update is overdue."}
          {!!s.unmatchedLinks && <> We left out amounts for {s.unmatchedLinks} links that still need verification.</>}</p>
        {s.standalone > 0 && <p>{s.standalone} reports use the name printed on the filing only. We haven’t connected them to a directory profile.</p>}
      </div>
      <details className={muted} data-quarter-digest={s.cumulative.digest}>
        <summary className="cursor-pointer py-1 font-semibold text-[color:var(--dd-text)]">Quarterly totals checked against year-to-date figures</summary>
        <p>For {s.cumulative.checked} forms, both contributions and expenses match the change in year-to-date totals.
          The first quarter starts at zero. We couldn’t do this check for {s.cumulative.priorUnavailable} other reviewed forms because the previous quarter was unavailable.</p>
        <p>These comparisons use the state forms reviewed on {date(s.observedOn)}. A match confirms the arithmetic and leaves the source of funds for separate review.</p>
      </details>
      <details className={muted}>
        <summary className="cursor-pointer py-1 font-semibold text-[color:var(--dd-text)]">How to check a number</summary>
        <p>Open the state form and confirm the name, office, selected period and amendment. In the “This Period” column, lines 1–7 add up to contributions on line 8. Lines 9–11 add up to expenses on line 12. Cumulative figures include earlier periods. We leave conflicting versions out of this list.</p>
        <p className="mt-2">The download includes the transcribed lines in cents when available. A document hash identifies the original bytes of an automated download or archived copy.</p>
        <div className="flex flex-wrap gap-x-5">{search}<a className={link} href="/api/state-filings">View filing data (JSON) ↗</a><Link href="/data-health#finance" className={link}>Source checks →</Link></div>
      </details>
    </section>
    <SourceNotes topic="nevada-campaigns"/>
    <form method="get" action="/records/state-filings" role="search" className="flex flex-wrap items-center gap-3">
      <label className="sr-only" htmlFor="state-search">Candidate or office</label>
      <input id="state-search" name="q" type="search" className="dd-input min-w-0 flex-1 basis-56" maxLength={100} defaultValue={q} placeholder="Candidate or office" />
      <button className="dd-button-primary min-h-11 rounded-xl px-5 font-semibold">Search</button>
      {q && <Link className={link} href="/records/state-filings">Clear</Link>}
    </form>
    <p className={muted}>{groups.size} {groups.size === 1 ? "campaign" : "campaigns"} shown · Most recent quarter first for each campaign</p>
    {!groups.size && <div className={card}><p>No matched reports for this search. Other forms may be available from the state.</p>{search}</div>}
    {Array.from(groups).sort(([a],[b]) => a.localeCompare(b)).map(([key, list]) =>
      <article key={key} className={card}>
        <header><h3 className="text-xl font-bold">{list[0].candidate}</h3><p className={muted}>{list[0].office}</p>{list.every(r => r.standalone) && <p className="text-sm font-semibold text-[color:var(--dd-amber)]">Name from state filing · Profile match pending</p>}</header>
        {list.sort((a,b) => b.periodStart.localeCompare(a.periodStart)).map(r =>
          <div key={r.sourceUrl} className="grid grid-cols-2 items-center gap-x-3 gap-y-2 border-t border-[var(--dd-border)] pt-3 text-sm md:grid-cols-[2fr_1fr_1fr_auto]">
            <div className="col-span-2 md:col-span-1">
              <p className="font-semibold">{r.reportingPeriod}{r.standalone && !list.every(item => item.standalone) && " · Profile match pending"}{r.amended && <span className="text-[color:var(--dd-amber)]"> · Amended</span>}</p>
              <p className={muted}>Filed {date(r.filedOn)} · {r.status === "archived" ? "Archived copy" : r.retrievedAt ?
                (r.status === "retained" ? "Saved " : "Retrieved ") + date(r.retrievedAt) : "Reviewed " + date(r.observedOn!)}</p>
              {quarters.get(r.sourceUrl)?.result==="prior_unavailable" && <p className="text-xs text-[color:var(--dd-amber)]">Previous quarter unavailable for comparison</p>}
            </div>
            {([["Contributions", r.raisedCents], ["Expenses", r.spentCents]] as const).map(([label, n]) =>
              <div key={label}><p className={muted}>{label}</p><strong className="tabular-nums">{money(n)}</strong></div>)}
            <a className={link + " col-span-2 md:col-span-1"} href={r.sourceUrl} aria-label={"State form for " + r.candidate + ", " + r.reportingPeriod}>State form ↗</a>
          </div>)}
      </article>)}
    <nav className="flex flex-wrap gap-x-5 text-sm"><Link className={link} href="/records?section=campaigns">Local campaign records →</Link>
      <Link className={link} href="/accountability?view=campaigns">Explore contributor lists →</Link>{search}</nav>
  </div>;
}
