import { readFileSync } from "node:fs";
import { join } from "node:path";
import Link from "next/link";
import { ArrowUpRight, Search } from "lucide-react";
import { compareFunding, stateReceipts, type Recipient } from "@/lib/financials/campaign-funding";
import { money, records, sum } from "@/lib/financials/nevada-records";

const link = "font-semibold text-cyan-200 underline-offset-4 hover:underline";
const summary = "cursor-pointer py-3 font-semibold text-slate-100 marker:text-teal-300";
const campaign = (name: string, communityId?: string) => "/accountability?view=campaigns" +
  (name ? "&q=" + encodeURIComponent(name) : "") +
  (communityId ? "&communityId=" + encodeURIComponent(communityId) : "") + "#campaign-funding";
const archive = (section: "campaigns" | "businesses", q: string) => "/records?section=" + section + "&q=" + encodeURIComponent(q);
const dollars = (n: number) => money(n).replace(/\.00$/, "");
const share = (cents: number, total: number) => (100 * cents / total).toFixed(1) + "%";
const source = "inline-flex items-center gap-1 " + link;

function loadLists() {
  try {
    const path = join(process.cwd(), "data/generated/nevada-financial-coverage.json");
    return compareFunding(JSON.parse(readFileSync(path, "utf8")).records);
  } catch { return compareFunding([]); }
}

function GroupFunding({ profiles, communityId }: { profiles: Recipient[]; communityId?: string }) {
  const withGroups = profiles.filter(p => p.groupCents > 0).sort((a, b) => b.groupCents - a.groupCents);
  if (!withGroups.length) return null;
  const [first] = withGroups;
  return <section className="rounded-2xl border border-teal-300/20 bg-teal-300/5 p-4">
    <h3 className="font-bold">Where do PACs, unions and associations show up?</h3>
    <p className="mt-1 text-sm leading-6 text-slate-200">
      {withGroups.length} of {profiles.length} lists include these groups. On <Link className={link} href={campaign(first.name, communityId)}>{first.name}’s list</Link>,
      they account for <strong>{dollars(first.groupCents)}</strong> of {dollars(first.total)} shown{first.entries.length > 1 && " (" + share(first.groupCents, first.total) + ")"}.
    </p>
    <details>
      <summary className={summary + " text-sm"}>See group names and amounts by recipient</summary>
      {withGroups.map(p => <div key={p.source} className="border-t border-slate-700 py-3 text-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-1">
          <Link href={campaign(p.name, communityId)} prefetch={false} className={link}>{p.name}</Link>
          <b className="text-teal-200">{dollars(p.groupCents)} · {p.entries.length > 1 ? share(p.groupCents, p.total) + " of listed dollars" : "Only name shown"}</b>
        </div>
        <p className="mb-1 text-xs text-slate-400">{p.office} · {p.jurisdiction}</p>
        {p.entries.filter(e => ["PAC", "Association", "Union"].includes(e.category)).map(e =>
          <p key={e.name} className="flex justify-between gap-2 py-0.5 text-slate-200">
            <span>{e.name}</span><span className="tabular-nums">{dollars(e.cents)}</span>
          </p>)}
      </div>)}
    </details>
    <p className="text-xs leading-5 text-slate-300">We count groups whose names explicitly say PAC, political action committee, union or association. Other groups may be missing.</p>
  </section>;
}

type Repeat = ReturnType<typeof compareFunding>["repeated"][number];
function Donor({ row, communityId }: { row: Repeat; communityId?: string }) {
  return <article className="min-w-0 rounded-2xl border border-slate-700 bg-slate-950/40 p-4">
    <p className="text-xs font-bold uppercase tracking-wider text-teal-200">{row.category} name</p>
    <h4 className="mt-1 break-words font-bold text-white">{row.name}</h4>
    <p className="mb-3 mt-1 text-sm text-slate-300"><b className="tabular-nums text-white">{dollars(row.total)}</b> across {row.recipients.length} lists</p>
    {row.recipients.map(({ profile, cents }) => (
      <Link key={profile.source} href={campaign(profile.name, communityId)} prefetch={false}
        className={"flex min-h-9 items-center justify-between gap-3 border-t border-slate-800 text-sm " + link}>
        <span>{profile.name}</span><span className="tabular-nums">{dollars(cents)}</span>
      </Link>
    ))}
  </article>;
}

function Breakdown({ row, open }: { row: Recipient; open: boolean }) {
  const count = row.entries.length;
  const amount = row.top[0].cents;
  return <details open={open} className="border-t border-slate-700 py-1">
    <summary className={summary}>
      <span className="mr-2">{row.name}</span>
      <span className="text-sm font-normal text-slate-300">{row.office} · {row.jurisdiction}</span>
      <span className="mt-1 block text-sm font-medium text-teal-200">
        {row.top.length === 1 ? row.top[0].name : row.top.length + " tied for first"} · {dollars(amount)}
        {row.top.length > 1 && " each"} · {count > 1 ? share(amount, row.total) + " of the listed dollars" : "Only one name shown"}
      </span>
    </summary>
    <div className="mb-4 rounded-2xl bg-slate-950/50 p-4 text-sm text-slate-300">
      <p>{count} {count === 1 ? "entry totals" : "entries total"} <strong className="text-white">{dollars(row.total)}</strong>.
        {row.groupCents > 0 && <> Names containing PAC, association or union account for <strong className="text-white">{dollars(row.groupCents)}</strong> of that list.</>}
      </p>
      <ul className="my-3 space-y-3">
        {row.entries.map(entry => <li key={entry.name}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 break-words">{entry.name} <span className="text-xs text-slate-400">· {entry.category}</span></span>
            <span className="shrink-0 font-semibold tabular-nums text-white">{dollars(entry.cents)}</span>
          </div>
          {count > 1 && <div aria-hidden className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-800">
            <div className="h-full rounded-full bg-teal-300" style={{ width: share(entry.cents, row.total) }} />
          </div>}
        </li>)}
      </ul>
      <a href={row.source} className={source} target="_blank" rel="noopener noreferrer">Transparency USA contributor list<ArrowUpRight size={15} aria-hidden /></a>
      <p className="mt-1 text-xs text-slate-400">{row.checked ? "Page retrieved " + row.checked : "Retrieval date unavailable"} · Filing cutoff unknown.</p>
    </div>
  </details>;
}

function StateForms({ query }: { query: string }) {
  const { year, through, forms, receipts } = stateReceipts(records);
  const end = new Date(through + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  const selected = receipts.filter(g => [g.filing.candidate, g.filing.office, g.name, g.date].some(v => v.toLowerCase().includes(query)));
  const cash = selected.filter(g => g.type === "Monetary");
  const inKind = selected.filter(g => g.type === "In-kind");
  const companies = [...new Set(cash.map(g => g.name))].map(name => {
    const items = cash.filter(g => g.name === name);
    return { name, total: sum(items), people: new Set(items.map(g => g.filing.candidate)).size };
  }).sort((a, b) => b.total - a.total);
  const lead = companies[0];
  return <div className="space-y-2 border-t border-slate-700 pt-5">
    <h3 className="text-lg font-bold tracking-tight">What can we check in the state filings?</h3>
    <p className="text-sm leading-6 text-slate-300">This separate review covers LLC and PLLC entries on {forms} selected quarterly reports identifying a Washoe office, January {year} through {end}. Some quarters are missing. These receipts can overlap the directory above, so the two sources stay separate.</p>
    {selected.length ? <>
      <p className="text-sm leading-6 text-slate-200">{query ? "Matching entries" : "Reviewed entries"} include <b className="text-teal-200">{dollars(sum(cash))}</b> in monetary contributions and <b className="text-teal-200">{dollars(sum(inKind))}</b> in goods or services.
        {lead && <> The largest amount listed under a single name is for <Link prefetch={false} className={link} href={archive("businesses", lead.name)}>{lead.name}</Link> at {dollars(lead.total)} for {lead.people} {lead.people === 1 ? "recipient" : "recipients"}.</>}
      </p>
      <details open={!!query}>
        <summary className={summary}>Trace {selected.length} {selected.length === 1 ? "receipt" : "receipts"} to state forms</summary>
        {selected.map(g => <div key={g.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-slate-700 py-3 text-sm">
          <div className="min-w-0">
            <Link prefetch={false} className={link} href={archive("businesses", g.name)}>{g.name}</Link> →{" "}
            <Link prefetch={false} className={link} href={archive("campaigns", g.filing.candidate)}>{g.filing.candidate}</Link>
            <p className="mt-1 text-slate-300">{g.date} · {g.type} · <b>{money(g.cents)}</b></p>
          </div>
          <a href={g.filing.url} className={source} target="_blank" rel="noopener noreferrer">
            {g.filing.amended ? "Amendment" : "State report"} · row {g.row}, entry {g.entry}<ArrowUpRight size={14} aria-hidden />
          </a>
        </div>)}
      </details>
    </> : <p className="text-sm text-slate-300">No matching LLC entries in these selected reports.</p>}
    <Link className={link + " text-sm"} href={archive("campaigns", "")}>Check filing periods and gaps →</Link>
  </div>;
}

export function CampaignFunding({ query = "", communityId }: { query?: string; communityId?: string } = {}) {
  const { cycle, profiles, repeated } = loadLists();
  const q = query.trim().toLowerCase();
  const matches = profiles.filter(r => [r.name, r.office, r.jurisdiction, ...r.entries.flatMap(e => [e.name, e.category])]
    .some(value => value.toLowerCase().includes(q)));
  const featured = ["Individual", "Business", "PAC"].flatMap(category => repeated.filter(r => r.category === category).slice(0, 1));
  const others = repeated.filter(r => !featured.includes(r));
  const candidates = profiles.filter(r => !r.official).length;
  const example = !q && featured[0]?.recipients.find(({ profile }) => profile.entries.length > 1 && profile.top.length === 1 &&
    profile.top[0].name === featured[0].name);
  const held = profiles.length - candidates;
  return <section id="campaign-funding" aria-labelledby="funding-title" className="dd-panel min-w-0 scroll-mt-24 space-y-5 rounded-3xl p-5 sm:p-6">
    <header className="space-y-2">
      <h2 id="funding-title" className="text-2xl font-bold tracking-tight">Who funds local campaigns?</h2>
      {profiles.length ? <p className="text-sm leading-6 text-slate-300">
        We compared {candidates} candidate {candidates === 1 ? "profile" : "profiles"} and {held} officeholder {held === 1 ? "profile" : "profiles"} in Washoe County, Reno, Sparks and Carson City. Transparency USA shows up to ten names per list for {cycle - 1}–{cycle}. Filing cutoffs are unknown, so recent donations may be missing.
        Shares below use <strong className="text-white">only the dollars shown on each list</strong>. A full campaign’s funding mix can differ.
      </p> : <p className="text-sm text-amber-200">Contributor lists are unavailable. The state filing review appears below.</p>}
    </header>
    <form method="get" action="/accountability#campaign-funding" className="flex flex-wrap items-center gap-2">
      {communityId && <input type="hidden" name="communityId" value={communityId} />}
      <input type="hidden" name="view" value="campaigns" />
      <input type="search" name="q" className="dd-input min-w-0 flex-1 basis-48 rounded-xl px-4 py-3" maxLength={100} defaultValue={query}
        aria-label="Find a candidate, contributor or office" placeholder="Candidate, contributor or office" />
      <button className="dd-button-primary inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-3 text-sm font-bold"><Search size={16} aria-hidden />Search</button>
      {q && <Link className={link + " px-2 text-sm"} href={campaign("", communityId)}>Reset</Link>}
    </form>
    {!q && featured.length > 0 && <div className="space-y-3">
      <h3 className="font-semibold">Recurring names with the largest totals by type</h3>
      <div className="grid gap-3 md:grid-cols-3">{featured.map(r => <Donor communityId={communityId} key={r.name} row={r} />)}</div>
      {others.length > 0 && <details>
        <summary className={summary + " text-sm"}>See {others.length} more recurring names</summary>
        <div className="grid gap-3 md:grid-cols-3">{others.map(r => <Donor communityId={communityId} key={r.name} row={r} />)}</div>
      </details>}
    </div>}
    {!q && <GroupFunding communityId={communityId} profiles={profiles} />}
    {profiles.length > 0 && <div>
      {example && <p className="mb-3 border-l-2 border-teal-300 pl-3 text-sm leading-6 text-slate-200">
        On <a className={link} href={example.profile.source} target="_blank" rel="noopener noreferrer">{example.profile.name}’s list</a>, {featured[0].name} accounts for <b>{share(example.cents, example.profile.total)}</b> of the {dollars(example.profile.total)} shown. Smaller contributions may change that share across the whole campaign.
      </p>}
      <p className="mb-2 text-sm leading-6 text-slate-300">We match exact names across lists. Profiles with duplicate entries are excluded. The directory identifies individuals and entities. We use business suffixes to label companies. Names alone cannot establish identity, ownership, affiliation or influence.</p>
      {matches.length ? <details open={!!q}>
        <summary className={summary + " text-teal-200"}>Compare contributors for {matches.length} {matches.length === 1 ? "recipient" : "recipients"}</summary>
        {matches.map(row => <Breakdown key={row.source} row={row} open={!!q && matches.length <= 3} />)}
      </details> : <p className="text-sm text-slate-300">No matching directory lists. This leaves other donors and campaigns unexamined.</p>}
    </div>}
    <Link className={link + " inline-flex min-h-10 items-center text-sm"} href={"/accountability?view=timeline" +
      (communityId ? "&communityId=" + encodeURIComponent(communityId) : "")}>
      Trace contributions, votes and payments on the timeline →
    </Link>
    <StateForms query={q} />
  </section>;
}
