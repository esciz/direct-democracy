import { join } from "node:path";
import Link from "next/link";
import type { ReactNode } from "react";
import { records as snapshot, difference, money, readRuntime, runtimeDigest, sum, type Runtime } from "@/lib/financials/nevada-records";
import { carsonGrants } from "./carson-grants";
import { Freshness, Source, Watch, trails } from "./trails";

import { companyEvidence, companyNoteCount, FilingCoverage, minutesIntro, minutesRows, scheduleEvidence, voteEvidence } from "./evidence";

const wash = snapshot.gifts.filter(g => snapshot.reports[g.report].scope === "Washoe");
const minutesPending = snapshot.votes.filter(v => v.minutesStatus === "Minutes pending").length;
const sections = {
  trails: {
    label: "Funding & contracts", heading: "From campaign filings to county contracts",
    intro: "Follow three Washoe contractors through campaign reports, dated business records, board votes and the checkbook. A shared name or a sequence of events cannot establish influence or identify the person behind a contribution.",
  },
  invoices: {
    label: "County invoices", heading: "What the invoices show",
    intro: "These Washoe invoices illustrate why the amount billed can differ from the amount paid. A reversal, a recurring charge or an amended agreement can change the comparison.",
  },
  campaigns: {
    label: "Campaign reports", heading: "Washoe County campaign filings",
    intro: snapshot.reports.length + " reports for " + new Set(snapshot.reports.map(r => r.candidate)).size + " candidates through " + snapshot.through + ". Each row uses the reporting period on the state form. Check the office before comparing amounts.",
  },
  businesses: {
    label: "LLC contributions", heading: "Who contributed under an LLC name?",
    intro: new Set(snapshot.gifts.map(g => g.name)).size + " distinct LLC and PLLC names appear on " + snapshot.gifts.length + " entries. " + wash.length + " entries totaling " + money(sum(wash)) + " relate to Washoe offices, including " + money(sum(wash.filter(g => g.type === "In-kind"))) + " in kind. Source notes cover " + companyNoteCount + " names, including unresolved matches. Spelling variants stay separate. A manager listed in a registry may have no ownership interest.",
  },
  grants: {
    label: "County grants", heading: "Washoe County grant payments",
    intro: snapshot.grants.length + " reviewed postings total " + money(sum(snapshot.grants)) + ". We also track " + snapshot.followups.length + " December allocations separately. The ledger lacks award IDs. Search the download by document number.",
  },
  minutes: { label: "Meeting minutes", heading: "Carson City and Washoe minutes", intro: minutesIntro },
  motions: {
    label: "Commission votes", heading: "What the Washoe commission decided",
    intro: (snapshot.motions.length + snapshot.votes.length) + " selected votes. " + minutesPending + " still rely on recordings. Items voted on together share a tally. The figures include limits, transfers and overlapping amounts. Adding them would overstate spending.",
  },
  payments: {
    label: "City payments", heading: "Carson City approvals and payments",
    intro: "Five purchases and a community grant program traced through the city ledger. A difference between an approval and the payments found so far can reflect timing, changes or incomplete records.",
  },
};
type Section = keyof typeof sections;
const scope = (value: string) => value === "Washoe" ? "Washoe office" : value === "Other office" ? "Sparks office" : "Office unspecified";

type Row = { title: string; value: string; meta: string; note: string; sources: ReactNode; search?: string; content?: ReactNode };
function rows(section: Section, runtime: Runtime | null): Row[] {
  if (section === "trails") return trails(runtime);
  if (section === "minutes") return minutesRows(runtime);
  if (section === "invoices") return snapshot.invoices.map(p => ({
    title: p.title, value: money(p.invoiceCents) + " invoiced",
    meta: p.company + " · Invoice " + p.invoice + " · " + p.status,
    note: (p.invoice === "INUS418084" ? "The invoice is $13,678 above the $172,260 staff estimate. " : "") +
      p.reading + " Settlement remains unconfirmed.",
    search: p.lines.map(l => l.doc).join(" "),
    content: p.lines.length > 0 && <details className="text-sm">
      <summary className="cursor-pointer text-cyan-200">Checkbook evidence</summary>
      {[...new Set(p.lines.map(l => l.doc))].map(doc => {
        const group = p.lines.filter(l => l.doc === doc);
        return <p key={doc} className="py-1">{group[0].posted} · {doc} · {money(sum(group))}</p>;
      })}
    </details>,
    sources: <><Source url={p.portal} label="Contract" />{p.sources.map(s => <Source key={s.url} {...s}/>)}</>,
  }));
  if (section === "payments") return [carsonGrants(runtime), ...snapshot.payments.map(p => {
    const more = runtime?.carson.data?.added[p.project] ?? [];
    const total = p.paid + sum(more);
    const target = p.project.startsWith("Solenis") ? "minutes figure" : "approved limit";
    const lines = [...p.evidence, ...more];
    return {
      title: p.project, value: money(total) + " identified",
      meta: difference(total, p.limit) + " the " + target + " of " + money(p.limit) + ".",
      note: p.note + (more.length ? " Includes " + money(sum(more)) + " in additional contract-number matches awaiting review." : ""),
      search: [p.supplier, p.vendor, ...lines.map(l => l.doc), ...p.evidence.map(l => l.invoice)].join(" "),
      content: <details className="text-sm"><summary className="cursor-pointer text-cyan-200">{p.supplier} · {lines.length} accounting lines</summary>
        {lines.map((line, i) => <p className="break-words py-1" key={i}>{line.day} · Check {line.doc} · {money(line.cents)}
          {"invoice" in line && " · Ledger invoice " + line.invoice}</p>)}</details>,
      sources: <>
        <Source url={p.approval} label="Minutes" /><Source url={p.detail} label={p.project.startsWith("Tyler") ? "Invoice" : "Staff explanation"} />
        {p.checks.map((url, i) => <Source key={url} url={url} label={"Register " + (i + 1)} />)}
      </>,
    };
  })];
  if (section === "grants") return [
    ...snapshot.followups.map((g, i) => {
      const match = runtime?.washoe.data?.grantLinks[i];
      const vote = snapshot.votes.find(v => v.event === g.event);
      return {
        title: g.title, value: money(g.approved) + " allocated",
        meta: g.day + " · District " + g.district + " · " + g.item,
        note: match ? "Possible match on " + match.posted + " · Document " + match.doc + " · Cleared " + match.cleared + ". Vendor, district and amount agree. Award ID unavailable."
          : "Payment link unresolved. A transfer or later payment may require separate evidence.",
        sources: <><Source url={g.agenda} label="Board file" /><Source url={vote?.recording} label="Recording" /><Source url={g.source} label="County summary" /></>,
      };
    }),
    ...snapshot.grants.map(g => ({
      title: g.supplier, value: money(g.cents) + " posted", meta: "Posted " + g.posted + " · District " + g.district + " · Document " + g.doc,
      note: [g.cleared && "Cleared " + g.cleared + ".", g.day && "Possible match on " + g.day + " (" + g.item + ").", g.note].filter(Boolean).join(" "),
      sources: <><Source url={g.minutes} label="Minutes" /><Source url={g.original} label="Agenda" /><Source url={g.source} label="County summary" /></>,
    })).reverse(),
  ];
  if (section === "motions") return [
    ...snapshot.votes.map(v => {
      const evidence = voteEvidence(v.event);
      const impacts = snapshot.impacts.filter(i => i.event === v.event && i.day === v.day);
      const status = v.minutesTally ? "Written minutes" : "Recording · Minutes pending";
      return {
        title: v.subject, value: v.result + " · " + (v.minutesTally || v.tally),
        meta: v.day + " · " + (v.block ? "Items " + v.block : "Item " + v.item) + " · " + status,
        note: "Moved by " + v.mover + " · Seconded by " + v.seconder + (v.namedOpposition ? " · Opposed by " + v.namedOpposition : "") +
          (v.event === "303853" ? ". The chair estimated the 10% bonus at $35,590. The listed base yields $35,085.40, a $504.60 difference. Payroll remains unverified." : ""),
        search: [evidence.search, ...impacts.map(i => i.purpose + " " + i.item)].join(" "),
        content: <>{evidence.content}{impacts.length > 0 && <ul className="space-y-2 border-t border-white/10 pt-2 text-sm">
          {impacts.map((i, n) => <li key={n}>{i.purpose} · {money(i.cents)} <Source url={i.source} label={"Item " + i.item} /></li>)}
        </ul>}</>,
        sources: <><Source url={evidence.panel} label="Vote panel" /><Source url={v.recording} label="Recording" /><Source url={v.minutes} label="Minutes" /><Source url={v.agenda} label="Agenda" /></>,
      };
    }).reverse(),
    ...snapshot.motions.map(m => ({
      title: m.subject, value: "Passed " + m.tally, meta: "2026-10-27 · Moved by " + m.mover + " · Seconded by " + m.seconder,
      note: [m.action, m.detail].filter(Boolean).join(" · "), sources: <Source url={m.source} label="Commission minutes" />,
    })),
  ];

  if (section === "businesses") return [...snapshot.gifts].sort((a, b) => b.cents - a.cents).map(g => {
    const r = snapshot.reports[g.report];
    const registry: string[] = (snapshot.filings as Record<string, string[]>)[g.name] ?? [];
    return {
      ...companyEvidence(g.name, runtime, g.date),
      title: g.name, value: money(g.cents) + " · " + g.type,
      meta: r.candidate + " · " + scope(r.scope) + " · " + g.date,
      note: r.office + " · Contributions, row " + g.row + ", entry " + g.entry + ".",
      sources: <><Source url={r.url} label={g.name === "SWD INVESTMENTS LLC" ? "Amended state filing" : "State filing"} />{registry.map((url, i) =>
        <Source key={url} url={url} label={g.name === "SWD INVESTMENTS LLC" ? "Unverified name match" :
            registry.length === 1 ? "Related registry record" : "Registry record " + (i + 1)} />)}</>,
    };
  });
  return snapshot.reports.map((r,i) => ({
    ...scheduleEvidence(i),
    title: r.candidate, value: money(r.raised) + " receipts", meta: r.office + " · " + r.period + (r.amended ? " · Amended" : ""),
    note: [money(r.spent) + " in expenses.", "Filed " + r.filed + ".", r.refund ? "Receipts include a " + money(r.refund) + " vendor refund." : ""].join(" "),
    sources: <Source url={r.url} label="State filing" />,
  }));
}

export default async function RecordsPage({ searchParams }: { searchParams: Promise<{ section?: string; q?: string }> }) {
  const params = await searchParams;
  const section = (Object.keys(sections) as Section[]).find(k => k === params.section) ?? "trails";
  const release = readRuntime();
  // Older releases predate this collection. Only a separately reviewed, matching
  // baseline may fill that gap. Keep its dates and distinguish it in the header.
  const runtime = release ?? readRuntime(join(process.cwd(), "data/seed/nevada-checkbook-review.json"));
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const list = rows(section, runtime).filter(r => [r.title, r.meta, r.note, r.search, r.value].join(" ").toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-12" data-records-digest={runtimeDigest(runtime)} data-records-mode={release ? "release" : "review"}>
      <div className="flex flex-wrap gap-2">
        {Object.entries(sections).map(([key, tab]) => <Link key={key} href={"/records?section=" + key} aria-current={section === key ? "page" : undefined}
          className={(section === key ? "dd-button-primary" : "dd-button-secondary") + " rounded-full px-4 py-2.5 text-sm font-semibold"}>{tab.label}</Link>)}
      </div>
      <header className="max-w-3xl space-y-3">
        <p className="text-xs font-bold uppercase tracking-widest text-teal-200">Nevada records · Baseline reviewed {snapshot.asOf}</p>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{sections[section].heading}</h1>
        <p className="text-sm leading-6 text-slate-300 sm:text-base">{sections[section].intro}</p>
        {!release && runtime && <p className="text-sm text-amber-200">Showing the {snapshot.asOf} review. A newer automated release hasn’t been verified.</p>}
        {["trails", "payments", "invoices", "grants"].includes(section) && <Freshness runtime={runtime} city={section === "payments"} />}
        {section === "trails" && <Watch runtime={runtime} category="roles" />}
        {section === "businesses" && <Watch runtime={runtime} category="business" />}
        {["minutes","motions"].includes(section) && <Watch runtime={runtime} category="minutes" />}
        {section === "minutes" && <Watch runtime={runtime} category="carson" />}
        {["campaigns", "businesses", "trails"].includes(section) && <Watch runtime={runtime} category="filing" />}
      </header>
      {section === "campaigns" && <FilingCoverage runtime={runtime} />}
      <form action="/records" className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="section" value={section}/>
        <input className="dd-input min-w-0 flex-1 rounded-xl px-4 py-3" aria-label="Search this collection" name="q" maxLength={100} defaultValue={query} placeholder="Search this collection" />
        <button className="dd-button-primary rounded-xl px-5 py-3 text-sm font-bold">Search</button>
        {query && <Link href={"/records?section=" + section} className="px-2 text-sm text-cyan-200">Clear</Link>}
      </form>
      <p className="text-sm text-slate-400">{list.length} matching {list.length === 1 ? "record" : "records"}</p>
      <div className={section === "trails" ? "grid gap-6" : "grid gap-4 sm:grid-cols-2"}>
        {list.map((row, i) => <article key={section + "-" + i + "-" + row.title} className="dd-panel flex min-w-0 flex-col gap-2 rounded-3xl p-5">
          <h2 className="break-words text-lg font-bold">{row.title}</h2>
          <p className="text-base font-semibold tabular-nums text-teal-200">{row.value}</p>
          <p className="text-sm leading-6 text-slate-200">{row.meta}</p>
          {section !== "trails" && <p className="text-sm leading-6 text-slate-400">{row.note}</p>}
          {row.content}
          <div className="mt-auto flex flex-wrap gap-x-4 pt-2">{row.sources}</div>
        </article>)}
      </div>
      <Link href="/events?source=official" className="inline-flex text-sm font-semibold text-cyan-200">Browse official meetings →</Link>
    </div>
  );
}
