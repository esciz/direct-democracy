import Link from "next/link";
import type { CityEvidence } from "@/lib/financials/carson-reconciliation";
import { CheckEvidence } from "./city-payments";
import review from "@/data/seed/carson-grant-review.json";
import { checkbooks, money, sum, type Runtime } from "@/lib/financials/nevada-records";
import { Source } from "./trails";

export function carsonGrants(runtime: Runtime | null, evidence:CityEvidence|null = null, query="") {
  const { checks, documents, resolution, ledgerThrough } = review;
  const annual = review.competitiveCents + review.qualityOfLifeCents;
  const paid = sum(checks.flatMap(c => c.invoices));
  const cleared = evidence ? sum(evidence.checks.filter(c=>c.basis==="grant" && c.status==="cleared")) : sum(checks.filter(c => c.cleared).flatMap(c => c.invoices));
  const current = runtime?.carson.data;
  const newer = current && current.latest > ledgerThrough;
  return {
    title: "Community grants · FY 2027",
    value: money(paid) + " marked paid",
    meta: money(cleared) + " confirmed cleared · " + money(paid - cleared) + " awaiting clearance evidence",
    note: "Resolution " + resolution + " authorized up to " + money(annual) + " for FY 2027. The review on " + review.reviewed + " covers ledger postings through " + ledgerThrough + ". Later activity may change this total.",
    search: ["CSSG", "Community Support Services Grants", ...checks.flatMap(c =>
      [c.name, c.vendor, c.check, c.account, money(sum(c.invoices)), ...c.invoices.map(i => i.invoice)])].join(" "),
    content: <>
      {newer && <p className="text-sm text-[color:var(--dd-amber)]">The city ledger has newer postings. This grant comparison needs another review.</p>}
      <details className="space-y-3 text-sm" open={!!query && checks.some(c=>c.check===query || c.invoices.some(i=>i.invoice===query))}>
        <summary className="cursor-pointer text-[color:var(--dd-blue)]">Trace five checks to six ledger entries</summary>
        <p>The annual limit includes {money(review.competitiveCents)} in competitive grants and {money(review.qualityOfLifeCents)} from the Quality of Life Fund. Across three years the combined ceiling is {money(annual * 3)}.</p>
        <p>We matched the fiscal year, program, payee and account to the award schedule. Check registers independently confirm clearance where linked. The ledger gives invoice IDs. The link to this resolution is based on those matches.</p>
        {checks.map(c => {
          const item = evidence?.checks.find(row=>row.check===c.check);
          const register = c.register === "september" ? documents.september : c.register === "october" ? documents.october : null;
          return <div key={c.check} className="space-y-1 border-l-2 border-[color:var(--dd-teal)] pl-3">
            <h3 className="font-semibold">{c.name}</h3>
            <p className="tabular-nums">{money(sum(c.invoices))} marked paid · {money(c.annualCents)} annual award</p>
            {item ? <><p>Account {c.account} · Posted {c.posted}</p><CheckEvidence item={item}/></> : <><p>Check {c.check} · Account {c.account}</p>
            <p>Posted {c.posted}{c.issued && " · Issued " + c.issued}</p>
            {c.invoices.map(i => <p key={i.invoice}>Ledger invoice {i.invoice} · {money(i.cents)}</p>)}</>}
            {c.invoices.length > 1 && <p>The award memo identifies this center as the provider for the sheriff’s interview program. Both invoices share one check.</p>}
            {!item && (register && c.cleared
              ? <Source url={register.url + "#page=" + c.page} label={"Cleared " + c.cleared + " · register p. " + c.page} />
              : <p className="text-[color:var(--dd-amber)]">No clearance date found in either register.</p>)}
          </div>;
        })}
        <p>We excluded a separate $8,000 Meals on Wheels entry. It uses another account, shows approval only and has no check number in this ledger.</p>
        <div className="flex flex-wrap gap-x-3">
          <Source url={documents.staff.url + "#page=3"} label="Funding accounts" />
          <Source url={documents.memo.url + "#page=4"} label="Service provider" />
          <Source url={checkbooks.carson} label="City ledger (CSV)" />
        </div>
      </details>
    </>,
    sources: <>
      <Source url={documents.minutes.url + "#page=12"} label="June 18 vote" />
      <Source url={documents.schedule.url} label="Proposed award schedule" />
      <Link className="inline-flex min-h-9 items-center text-sm font-semibold text-[color:var(--dd-blue)] hover:underline" href="/records?section=minutes&q=2026-R-17">Workshop follow-up</Link>
    </>,
  };
}
