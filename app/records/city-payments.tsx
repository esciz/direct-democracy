import Link from "next/link";
import { requestHref } from "@/lib/records/request-routes";
import { supplyHref } from "@/lib/records/source-topics";
import { laterVendorEvidence } from "@/lib/financials/carson-vendors";
import { type CityEvidence, reconcileCity } from "@/lib/financials/carson-reconciliation";
import { money, type Runtime } from "@/lib/financials/nevada-records";
import { Source } from "./trails";
import { earlierOpenChecks, LedgerChecks } from "./ledger-checks";

const link = "inline-flex min-h-10 items-center font-semibold text-[color:var(--dd-blue)] hover:underline";
const warning = "text-[color:var(--dd-amber)]";
export function cityComparison(runtime: Runtime | null) {
  return reconcileCity(runtime?.carson.reconciliation,runtime?.carson.data);
}

function Supply({reference,children}:{reference:string;children:string}) {
  return <Link className={link} prefetch={false} aria-label={children+" · "+reference}
    href={supplyHref("carson-payments",reference)}>{children} →</Link>;
}

type Later = NonNullable<ReturnType<typeof laterVendorEvidence>>;
function OpenChecks({later,checks,selected}:{later:Later;checks:Later["checks"];selected?:string}) {
  const earlierCount=checks.length-later.checks.length;
  const total=checks.reduce((n,c)=>n+c.wholeCheckCents,0);
  const cleared=checks.filter(c=>c.cleared);
  const clearedTotal=cleared.reduce((n,c)=>n+c.wholeCheckCents,0);
  return <details id="open-checks" open={!!selected} data-later-digest={later.summary.digest}
    className="dd-panel-muted scroll-mt-24 rounded-xl p-4">
    <summary className="cursor-pointer font-semibold">
      {checks.length} {checks.length===1?"check needs":"checks need"} invoice details · {money(total)}
    </summary>
    {later.summary.held && <p className={warning}>Showing an earlier register comparison from {later.summary.checkedAt.slice(0,10)}.</p>}
    <p className="mt-3">The city registers list whole checks to {new Set(checks.map(c=>c.vendorCode)).size} vendors.
      We need invoices or payment breakdowns to identify the purchases. We keep these checks out of project and grant totals.</p>
    <p className="mt-2">{later.checks.length} checks totaling {money(later.summary.all.cents)} are dated after the ledger cutoff
      of {later.summary.ledgerThrough}, through {later.summary.through}.
      {earlierCount>0 && <> The other {earlierCount} fall on or before that date and have no match in the reviewed ledger.</>}</p>
    <p className="my-2 font-semibold">{cleared.length} marked cleared · {money(clearedTotal)}<br/>
      {checks.length-cleared.length} without clearing dates · {money(total-clearedTotal)}</p>
    <ul className="divide-y divide-[var(--dd-border)]">
      {checks.map(c=><li key={c.check} id={"open-check-"+c.check} data-open-check={c.check}
        data-later-check={c.issued>later.summary.ledgerThrough?c.check:undefined}
        className="scroll-mt-24 py-3">
        <div className="flex flex-wrap justify-between gap-x-4 font-semibold">
          <span className="min-w-0 break-words">{c.vendor}</span>
          <strong className="tabular-nums">{money(c.wholeCheckCents)}</strong>
        </div>
        <p>Issued {c.issued} · {c.cleared?"Cleared "+c.cleared:"Clearing date unavailable"}</p>
        <div className="flex flex-wrap justify-between gap-x-4">
          <a className={link} href={c.sourceUrl+"#page="+c.registerPage}>Check {c.check} ↗</a>
          <Link className={link} prefetch={false} href={requestHref("carson-payments", c.check)}
            aria-label={"Request invoices for check "+c.check}>Request invoices →</Link>
          <Supply reference={"Check "+c.check}>Share a record</Supply>
        </div>
      </li>)}
    </ul>
  </details>;
}

export function PaymentSummary({runtime,vendor}:{runtime:Runtime|null;vendor?:string}) {
  const evidence = cityComparison(runtime);
  if (!evidence) return <p className="dd-panel rounded-xl p-4 text-sm">
    The automated invoice comparison is unavailable for this release. The individual records below show the earlier review.</p>;
  const s = evidence.summary;
  const gap=evidence.sequence;
  const later=laterVendorEvidence(runtime?.carson);
  const earlier=later && !later.summary.held ? earlierOpenChecks(runtime?.carson,evidence) : [];
  const openChecks=[...earlier,...(later?.checks??[])].sort((a,b)=>b.wholeCheckCents-a.wholeCheckCents);
  const selected=openChecks.find(c=>c.check===vendor?.trim())?.check;
  const invoice=evidence.supplierInvoice;
  const grant=evidence.checks.find(c=>c.check==="911119037" && c.status==="unconfirmed");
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
    </div>
    <div id="payment-questions" className="scroll-mt-24 space-y-3 text-sm leading-6">
      <h3 className="text-lg font-bold">Help fill the gaps</h3>
      <p>Missing documents leave questions about how payments were applied. They don’t show that money is missing.
        If you have a public record, share its source for review.</p>
      {later && openChecks.length>0 && <OpenChecks later={later} checks={openChecks} selected={selected}/>}
      {gap && <details className="dd-panel-muted rounded-xl p-4" data-register-gap={gap.references}>
        <summary className="cursor-pointer font-semibold">{gap.references} ledger check numbers need register pages</summary>
        <p className="mt-3">Here the ledger lists payments, but the {gap.registers} registers we checked skip {gap.ranges.length} ranges.
          We need supplemental pages or void records to verify what happened.</p>
        {grant && <p className="mt-2">For example, the ledger lists check {grant.check} for {money(grant.cents)} as paid.
          We haven’t confirmed when it cleared.</p>}
        <ul className="divide-y divide-[var(--dd-border)]">
          {gap.ranges.map(r=><li key={r.before.number} className="py-2">
            <strong>{r.references} ledger check numbers</strong> between{" "}
            <a className={link} href={r.before.url+"#page="+r.before.page}>{r.before.number} ↗</a> and{" "}
            <a className={link} href={r.after.url+"#page="+r.after.page}>{r.after.number} ↗</a>
            <span className="block text-xs text-[color:var(--dd-muted)]">Register issue dates at either end · {r.before.issued} and {r.after.issued}</span>
            <Supply reference={"Checks "+(Number(r.before.number)+1)+"–"+(Number(r.after.number)-1)}>Share a register</Supply>
          </li>)}
        </ul>
      </details>}
      {evidence.orderExplanation && <div className="border-l-2 border-[var(--dd-amber)] pl-3">
        <strong className={warning}>Solenis · {money(evidence.orderExplanation.staffCents-evidence.orderExplanation.approvedCents)} difference</strong>
        <p>The minutes list {money(evidence.orderExplanation.approvedCents)}. Two checks total {money(evidence.orderExplanation.staffCents)}, matching the staff explanation. The original purchase order could explain the difference.</p>
        <div className="flex flex-wrap gap-x-5">
          <Link className={link} href="/records?section=payments&q=Solenis#comparison-results">Compare the records →</Link>
          <Supply reference="Solenis purchase order">Share an order or invoice</Supply>
        </div>
      </div>}
      {evidence.priceLetter && <p>The <a className={link} href={evidence.priceLetter.sourceUrl}>July 7 Solenis pricing letter ↗</a> quotes $1.78 per pound delivered. We still need the invoiced weight and any adjustments.</p>}
      {invoice?.id==="CI100-00252376" && <div className="border-l-2 border-[var(--dd-amber)] pl-3">
        <strong className={warning}>Tyler Technologies · Service dates differ</strong>
        <p>The {money(invoice.cents)} invoice covers March 5, 2026 through March 4, 2027. The June staff report puts the same rounded cost in the prior year.
          The proposed cloud agreement provides a credit for overlapping prepaid support. A signed start date and any credit memo would help confirm whether a credit applied.</p>
        <div className="flex flex-wrap gap-x-5">
          <Source url={invoice.sourceUrl} label={"Invoice "+invoice.id}/>
          <Source url="https://d2kbkoa27fdvtw.cloudfront.net/carsoncity/d8717640209d8d4f524d0381505f5b080.pdf#page=1" label="June staff report"/>
          <Source url="https://carsoncity.granicus.com/services/legistar/download/pdf/4289933/Carson_City_NV_Tyler_EERP_SaaS_061626.pdf#page=22" label="Credit clause"/>
          <Supply reference={"Tyler service dates "+invoice.id}>Share a record</Supply>
        </div>
      </div>}
    </div>
    <div className="space-y-2 text-sm leading-6">
      <LedgerChecks city={runtime?.carson} evidence={evidence} vendor={vendor} openCheck={selected}/>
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
    <div className="flex flex-wrap gap-x-5">
      <Link className={link} prefetch={false} href={requestHref("carson-payments", item.check)}
        aria-label={"Request invoices for check "+item.check}>Request invoices →</Link>
      {item.status!=="cleared" && <Supply reference={"Check "+item.check}>Share a clearing or void record</Supply>}
    </div>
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
