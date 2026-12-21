import Link from "next/link";
import { laterVendorEvidence } from "@/lib/financials/carson-vendors";
import { type CityEvidence, reconcileCity } from "@/lib/financials/carson-reconciliation";
import { money, type Runtime } from "@/lib/financials/nevada-records";
import { Source } from "./trails";
import { LedgerChecks } from "./ledger-checks";

const link = "inline-flex min-h-10 items-center font-semibold text-[color:var(--dd-blue)] hover:underline";
const warning = "text-[color:var(--dd-amber)]";
export function cityComparison(runtime: Runtime | null) {
  return reconcileCity(runtime?.carson.reconciliation,runtime?.carson.data);
}

export function PaymentSummary({runtime,vendor}:{runtime:Runtime|null;vendor?:string}) {
  const evidence = cityComparison(runtime);
  if (!evidence) return <p className="dd-panel rounded-xl p-4 text-sm">
    The automated invoice comparison is unavailable for this release. The individual records below show the earlier review.</p>;
  const s = evidence.summary;
  const gap=evidence.sequence;
  const later=laterVendorEvidence(runtime?.carson);
  return <section className="dd-panel min-w-0 scroll-mt-24 space-y-4 rounded-3xl p-4 sm:p-6" id="invoice-evidence" data-invoice-digest={s.digest}>
    <div>
      <p className="dd-kicker">Carson City · Selected purchases and grants</p>
      <h2 className="mt-1 text-xl font-bold tracking-tight">Which checks cleared?</h2>
      <p className="mt-2 leading-6">The city ledger lists <strong>{money(s.reviewed.cents)}</strong> across {s.invoices} invoice references on {s.reviewed.count} checks.
        We looked for the full checks in city payment registers, then counted only the amounts tied to these projects.</p>
    </div>
    {(s.held || s.reviewNeeded) && <p className={warning+" text-sm font-semibold"}>{s.held ?
      "The latest check failed. These are saved results." : "The comparison needs review."} {s.unavailable>0 && <>{s.unavailable} sources were unavailable.</>}</p>}
    <dl className="grid gap-3 sm:grid-cols-3">
      {([["Marked cleared",s.cleared],["Issued, no clearing date",s.issued],["No register match",s.unconfirmed]] as const).map(([label,item]) =>
        <div key={label} className="dd-panel-muted rounded-xl p-4">
          <dt className="text-sm font-semibold">{label}</dt>
          <dd><strong className="mt-1 block text-lg tabular-nums">{money(item.cents)}</strong><span className="text-sm text-[color:var(--dd-muted)]">{item.count} {item.count===1?"check":"checks"}</span></dd>
        </div>)}
    </dl>
    <div className="space-y-2 text-sm leading-6">
      <p>Checked {s.checkedAt.slice(0,10)} against ledger postings through {evidence.ledgerThrough}. Register status reflects the report date. Checks without a match may still have cleared.</p>
      <p>{s.split.count} checks also paid other costs. An invoice ID in the ledger can cover several accounting lines. The supplier’s own invoice number may differ.</p>
      {gap && <details className="dd-panel-muted rounded-xl px-4 py-3" data-register-gap={gap.references}>
        <summary className={"cursor-pointer font-semibold "+warning}>Why check 911119037 is still unresolved</summary>
        <p className="mt-3">The ledger marks this $2,109.75 grant payment as paid. It falls in a range with 183 ledger check numbers missing from the reviewed registers.</p>
        <p className="my-2">Across {gap.registers} registers and {gap.entries.toLocaleString("en-US")} entries we found {gap.references} ledger check numbers in four gaps, including this one.
          The files cover different records. The gaps do not establish missing money or whether a payment cleared.</p>
        <ul className="divide-y divide-[var(--dd-border)]">
          {gap.ranges.map(r=><li key={r.before.number} className="py-2">
            <strong>{r.references} ledger check numbers</strong> between{" "}
            <a className={link} href={r.before.url+"#page="+r.before.page}>{r.before.number} ↗</a> and{" "}
            <a className={link} href={r.after.url+"#page="+r.after.page}>{r.after.number} ↗</a>
            <span className="block text-xs text-[color:var(--dd-muted)]">Register issue dates at either end · {r.before.issued} and {r.after.issued}</span>
          </li>)}
        </ul>
      </details>}
      {evidence.orderExplanation && <p className="border-l-2 border-[var(--dd-amber)] pl-3">
        <strong className={warning}>Solenis · {money(evidence.orderExplanation.staffCents-evidence.orderExplanation.approvedCents)} difference.</strong>
        {" "}The minutes list {money(evidence.orderExplanation.approvedCents)}. Two checks total {money(evidence.orderExplanation.staffCents)}, matching the staff explanation. The original purchase order is still needed.
        {" "}<Link className={link} href="/records?section=payments&q=Solenis#comparison-results">Compare the records →</Link></p>}
      {evidence.priceLetter && <p>The <a className={link} href={evidence.priceLetter.sourceUrl}>July 7 pricing letter ↗</a> quotes $1.78 per pound delivered. We still need the invoiced weight and any adjustments.</p>}
      <LedgerChecks city={runtime?.carson} evidence={evidence} vendor={vendor}/>
      {later && later.checks.length>0 && <details className="dd-panel-muted rounded-xl p-4" data-later-digest={later.summary.digest}>
        <summary className="cursor-pointer font-semibold">{later.summary.all.count} later checks to {later.summary.vendors} of these vendors · {money(later.summary.all.cents)}</summary>
        <p className="mt-3">After {later.summary.ledgerThrough} through {later.summary.through}, city registers show these whole checks.
          They’re included in the register totals. We haven’t added them to any project or grant because the invoice details are missing.</p>
        {later.summary.held && <p className={warning}>Showing an earlier register comparison from {later.summary.checkedAt.slice(0,10)}.</p>}
        <p className="my-2 font-semibold">{money(later.summary.cleared.cents)} marked cleared · {money(later.summary.issued.cents)} without clearing dates</p>
        <ul className="divide-y divide-[var(--dd-border)]">
          {later.checks.map(c=><li key={c.check} className="flex flex-wrap items-center justify-between gap-x-4 py-3" data-later-check={c.check}>
            <div className="min-w-0"><span className="font-semibold">{c.vendor}</span><p>Issued {c.issued} · {c.cleared?"Cleared "+c.cleared:"Clearing date unavailable"}</p></div>
            <div><strong className="tabular-nums">{money(c.wholeCheckCents)}</strong>{" "}
              <a className={link} href={c.sourceUrl+"#page="+c.registerPage}>Check {c.check} ↗</a></div>
          </li>)}
        </ul>
      </details>}
      <div className="flex flex-wrap gap-x-5">
        {evidence.supplierInvoice && <Link className={link} href="/records?section=payments&q=CI100-00252376#comparison-results">Trace the Tyler invoice →</Link>}
        <a className={link} href="/api/carson-payments">Check and invoice data (JSON) ↗</a>
        <Link className={link} href="/accountability?communityId=carson-city#payment-registers">Later payments beyond this ledger →</Link>
      </div>
    </div>
  </section>;
}

export function CheckEvidence({item}:{item:CityEvidence["checks"][number]}) {
  return <div data-city-check={item.check} className="space-y-1 border-t border-[var(--dd-border)] py-3 text-sm leading-6">
    <p className="font-semibold">Check {item.check} · {money(item.cents)}</p>
    {item.checkCents!==item.cents && <p>This project’s share of a {money(item.checkCents)} check.</p>}
    {item.invoices.map(i=><p key={i.id}>Ledger invoice {i.id} · {money(i.cents)}</p>)}
    {item.issued && <p>Issued {item.issued}{item.cleared ? " · Cleared "+item.cleared : " · No clearing date listed"}</p>}
    {item.sourceUrl ? <Source url={item.sourceUrl+"#page="+item.page} label={"City register · p. "+item.page}/> :
      <p className={warning}>No matching register entry verified.</p>}
  </div>;
}

export function ProjectEvidence({project,evidence,query}:{project:string; evidence:CityEvidence; query:string}) {
  const list = evidence.checks.filter(c=>c.project===project);
  const {supplierInvoice:invoice,orderExplanation:order}=evidence;
  const match = (item:CityEvidence["checks"][number]) => item.check===query || item.invoices.some(i=>i.id===query);
  list.sort((a,b)=>Number(match(b))-Number(match(a)));
  return <div className="space-y-2 text-sm leading-6">
    {invoice && list.some(c=>c.check===invoice.check) && <div className="dd-panel-muted rounded-xl p-3">
      <p><strong>Supplier invoice {invoice.id}</strong> has {invoice.lines} lines totaling {money(invoice.cents)}. That matches check {invoice.check}. The customer purchase order field is blank.</p>
      <Source url={invoice.sourceUrl} label="Original supplier invoice"/>
    </div>}
    {order && list.some(c=>order.checks.includes(c.check)) && <Source url={order.sourceUrl} label="Staff explanation of the order"/>}
    <details open={!!query && (list.some(match) || list.length<=2)}>
      <summary className={"cursor-pointer py-2 font-semibold text-[color:var(--dd-blue)]"}>Trace {list.length===1?"the check":list.length+" checks"} to ledger invoices</summary>
      {list.map(item=><CheckEvidence key={item.check} item={item}/>)}
    </details>
  </div>;
}
