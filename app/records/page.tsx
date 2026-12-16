import Link from "next/link";
import { ExternalLink } from "lucide-react";
import snapshot from "@/data/seed/nevada-records-dec-2026.json";

const sections = {
  campaigns: {
    label: "Campaign reports", heading: "Washoe County campaign filings",
    intro: "58 reports for 17 candidates, covering available 2025 annual filings and the first three quarters of 2026. Each row uses the reporting period on the state form. Check the office before comparing amounts.",
  },
  businesses: {
    label: "LLC contributions", heading: "Who contributed under an LLC name?",
    intro: "48 distinct LLC and PLLC names appear on 64 entries. Of those, 43 entries totaling $99,278 relate to Washoe offices, including $5,828 in kind. Spelling variants stay separate. A manager listed in a registry may have no ownership interest.",
  },
  grants: {
    label: "County grants", heading: "Washoe County grant payments",
    intro: "29 entries in the county checkbook total $142,300. We found possible authorizations for 28. The ledger lacks award IDs, so the links below are leads to check. Search the county download by document number.",
  },
  motions: {
    label: "Commission votes", heading: "What the Washoe commission decided",
    intro: "These 14 motions come from the October 27, 2026 meeting. Items approved together share a single tally. The person who made a motion and the person who seconded it are identified separately.",
  },
  payments: {
    label: "City payments", heading: "Carson City approvals and payments",
    intro: "Five purchases traced through the city ledger. The latest paid line in this snapshot is September 14, 2026. A difference between an approval and the payments found so far can reflect timing, changes or incomplete records.",
  },
};
type Section = keyof typeof sections;
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const money = (cents: number) => usd.format(cents / 100);
const scope = (value: string) => value === "Washoe" ? "Washoe office" : value === "Other office" ? "Sparks office" : "Office unspecified";

function Source({ url, label }: { url?: string; label: string }) {
  return url?.startsWith("https://") ? <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-cyan-200 hover:underline">
    {label}<ExternalLink size={13} aria-hidden />
  </a> : null;
}

function rows(section: Section) {
  if (section === "payments") return snapshot.payments.map(p => ({
    title: p.project, value: money(p.paid) + " identified",
    meta: (p.project.startsWith("Solenis") ? "Minutes" : "Approved limit") + " · " + money(p.limit) + " · " + p.lines + " accounting lines",
    note: p.note, sources: <>
      <Source url={p.approval} label="Minutes" /><Source url={p.detail} label={p.project.startsWith("Tyler") ? "Invoice" : "Staff explanation"} />
      {p.checks.map((url, i) => <Source key={url} url={url} label={"Register " + (i + 1)} />)}
    </>,
  }));
  if (section === "grants") return snapshot.grants.map(g => ({
    title: g.supplier, value: money(g.cents), meta: "Posted " + g.posted + " · District " + g.district + " · Document " + g.doc,
    note: [g.cleared && "Cleared " + g.cleared + ".", g.day && "Possible match on " + g.day + " (" + g.item + ").", g.note].filter(Boolean).join(" "),
    sources: <><Source url={g.minutes} label="Minutes" /><Source url={g.original} label="Agenda" /><Source url={g.source} label="County summary" /></>,
  })).reverse();
  if (section === "motions") return snapshot.motions.map(m => ({
    title: m.subject, value: "Passed " + m.tally, meta: "Moved by " + m.mover + " · Seconded by " + m.seconder,
    note: [m.action, m.detail].filter(Boolean).join(" · "), sources: <Source url={m.source} label="Commission minutes" />,
  }));
  if (section === "businesses") return [...snapshot.gifts].sort((a, b) => b.cents - a.cents).map(g => {
    const r = snapshot.reports[g.report];
    const registry: string[] = (snapshot.filings as Record<string, string[]>)[g.name] ?? [];
    return {
      title: g.name, value: money(g.cents) + " · " + g.type,
      meta: r.candidate + " · " + scope(r.scope) + " · " + g.date,
      note: r.office + " · Contributions, row " + g.row + ", entry " + g.entry + ".",
      sources: <><Source url={r.url} label="State filing" />{registry.map((url, i) =>
        <Source key={url} url={url} label={registry.length === 1 ? "Related registry record" : "Registry record " + (i + 1)} />)}</>,
    };
  });
  return snapshot.reports.map(r => ({
    title: r.candidate, value: money(r.raised) + " receipts", meta: r.office + " · " + r.period + (r.amended ? " · Amended" : ""),
    note: [money(r.spent) + " in expenses.", "Filed " + r.filed + ".", r.refund ? "Receipts include a " + money(r.refund) + " vendor refund." : ""].join(" "),
    sources: <Source url={r.url} label="State filing" />,
  }));
}

export default async function RecordsPage({ searchParams }: { searchParams: Promise<{ section?: string; q?: string }> }) {
  const params = await searchParams;
  const section = (Object.keys(sections) as Section[]).find(k => k === params.section) ?? "campaigns";
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const list = rows(section).filter(r => [r.title, r.meta, r.note].join(" ").toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-12">
      <div className="flex flex-wrap gap-2">
        {Object.entries(sections).map(([key, tab]) => <Link key={key} href={"/records?section=" + key} aria-current={section === key ? "page" : undefined}
          className={(section === key ? "dd-button-primary" : "dd-button-secondary") + " rounded-full px-4 py-2.5 text-sm font-semibold"}>{tab.label}</Link>)}
      </div>
      <header className="max-w-3xl space-y-3">
        <p className="text-xs font-bold uppercase tracking-widest text-teal-200">Nevada records · December 14, 2026 snapshot</p>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{sections[section].heading}</h1>
        <p className="text-sm leading-6 text-slate-300 sm:text-base">{sections[section].intro}</p>
        {section === "grants" && <Source url="https://washoecounty.spending.socrata.com/api/ledger.csv" label="County checkbook (CSV)" />}
        {section === "payments" && <Source url="https://carsoncity.spending.socrata.com/#!/view-data" label="City checkbook" />}
      </header>
      <form action="/records" className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="section" value={section}/>
        <input className="dd-input min-w-0 flex-1 rounded-xl px-4 py-3" aria-label="Search this collection" name="q" maxLength={100} defaultValue={query} placeholder="Search this collection" />
        <button className="dd-button-primary rounded-xl px-5 py-3 text-sm font-bold">Search</button>
        {query && <Link href={"/records?section=" + section} className="px-2 text-sm text-cyan-200">Clear</Link>}
      </form>
      <p className="text-sm text-slate-400">{list.length} matching {list.length === 1 ? "record" : "records"}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {list.map((row, i) => <article key={i} className="dd-panel flex min-w-0 flex-col gap-2 rounded-3xl p-5">
          <h2 className="break-words text-lg font-bold">{row.title}</h2>
          <p className="text-base font-semibold tabular-nums text-teal-200">{row.value}</p>
          <p className="text-sm leading-6 text-slate-200">{row.meta}</p>
          <p className="text-sm leading-6 text-slate-400">{row.note}</p>
          <div className="mt-auto flex flex-wrap gap-x-4 pt-2">{row.sources}</div>
        </article>)}
      </div>
      <Link href="/events?source=official" className="inline-flex text-sm font-semibold text-cyan-200">Browse official meetings →</Link>
    </div>
  );
}
