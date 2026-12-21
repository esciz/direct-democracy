import styles from "./records.module.css";
import Link from "next/link";
import { ChevronDown, Download } from "lucide-react";
import { SpendingPriorities } from "@/components/domain/spending-priorities";
import { getLocalCommunityBundle } from "@/lib/community/communities";
import { annualSpending, paymentRegister } from "@/lib/financials/annual-spending";
import { paymentSeries, type PaymentSeries } from "@/lib/financials/register-series";
import { checkbooks, money, type AnnualTotals, type Runtime } from "@/lib/financials/nevada-records";

const compact = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 });
const dollars = (cents: number) => compact.format(cents / 100);
const percent = (cents: number, total: number) => {
  const pct = 100 * cents / total;
  return pct > 0 && pct < 0.1 ? "<0.1%" : pct.toFixed(1) + "%";
};
const names = new Map([
  ["Rx Claims", "Prescription claims"], ["Construction Contrac", "Construction contracts"],
  ["Prof Services", "Professional services"],
  ["Senior Svcs Dept", "Senior services"], ["Equipment Svcs", "Equipment services"],
  ["Software Subscriptio", "Software subscriptions"], ["Repairs Maint", "Repairs and maintenance"],
]);
const title = (s: string) => names.get(s) ?? (s === s.toUpperCase() ? s[0] + s.slice(1).toLowerCase() : s);
const period = (year: number) => "July " + (year - 1) + " – June " + year;
const link = "font-semibold text-[color:var(--dd-blue)] hover:underline";

function ExpenseRow({ row, annual }: { row: AnnualTotals["groups"][number]; annual: AnnualTotals }) {
  const delta = row.prior === null ? null : row.cents - row.prior;
  return <details className="group border-t border-[color:var(--dd-border)]">
    <summary className="cursor-pointer list-none py-3 hover:text-[color:var(--dd-blue)] [&::-webkit-details-marker]:hidden">
      <span className="flex items-center gap-2 text-sm font-semibold sm:gap-4 sm:text-base">
        <span className="min-w-0 flex-1">{title(row.name)}</span>
        <span className="tabular-nums">{dollars(row.cents)}</span>
        <span className="w-14 text-right tabular-nums text-[color:var(--dd-teal)]">{percent(row.cents, annual.cents)}</span>
        <ChevronDown size={16} className="text-[color:var(--dd-muted)] group-open:rotate-180" aria-hidden />
      </span>
      <span aria-hidden className="mt-2 block h-2 overflow-hidden rounded-full bg-[var(--dd-border)]">
        <span className="block h-full rounded-full bg-[var(--dd-teal)]" style={{ width: Math.max(0, row.cents * 100 / annual.cents) + "%" }} />
      </span>
    </summary>
    <div className="dd-panel-muted mb-3 space-y-1 rounded-xl p-4 text-sm leading-6 text-[color:var(--dd-muted)]">
      <p><b className="text-[color:var(--dd-text)]">{money(row.cents)}</b> under “{row.name}”. The largest account was “{row.item}” at <b className="text-[color:var(--dd-text)]">{money(row.itemCents)}</b>.</p>
      {row.prior !== null && delta !== null ?
        <p>For {period(annual.year - 1)}, the same label totaled {money(row.prior)}. {delta === 0 ? "The total stayed the same." :
          "That’s " + (delta > 0 ? "an increase" : "a decrease") + " of " + money(Math.abs(delta)) + "."}</p>
        : <p>There’s no comparable total under that name for the previous year.</p>}
    </div>
  </details>;
}

const entries = (n: number) => n.toLocaleString("en-US") + (n === 1 ? " entry" : " entries");

function PaymentRegisters({ series }: { series: PaymentSeries }) {
  const totals = series.afterLedger;
  const statuses = [
    { name: "Marked cleared", count: totals.clearedCount, cents: totals.clearedCents },
    { name: "Outstanding", count: totals.outstandingCount, cents: totals.outstandingCents },
    { name: "Voided", count: totals.voidCount, cents: totals.voidCents },
  ];
  return <section id="payment-registers" aria-labelledby="registers-title"
    data-register-through={series.through} data-register-count={series.afterLedger.count}
    className="dd-panel min-w-0 scroll-mt-24 space-y-4 rounded-3xl p-4 sm:p-6">
    <div>
      <h2 id="registers-title" className="text-2xl font-bold tracking-tight">Carson City payment registers</h2>
      <p className="mt-1 text-sm text-[color:var(--dd-muted)]">Through {series.through} · Checked {series.checkedAt.slice(0, 10)}</p>
    </div>
    {series.held && <p className="font-semibold text-[color:var(--dd-amber)]">The latest check failed. These are the last verified reports.</p>}
    <p className="leading-6">The city lists <strong>{entries(totals.count)}</strong> issued after the checkbook’s last posting on {series.ledgerThrough}.
      {" "}Each status reflects the day the city generated that report. Outstanding checks may have cleared since then. Payments after {series.through} remain unverified here.</p>
    <dl className="grid gap-3 sm:grid-cols-3">
      {statuses.map(s => <div key={s.name} className="dd-panel-muted rounded-xl p-4">
        <dt className="text-sm font-semibold">{s.name}</dt>
        <dd className="mt-1">
          <strong className="block text-lg tabular-nums">{money(s.cents)}</strong>
          <span className="text-sm text-[color:var(--dd-muted)]">{entries(s.count)}</span>
        </dd>
      </div>)}
    </dl>
    <div className="space-y-2 text-sm leading-6">
      {totals.earlyClearCount > 0 && <p><strong className="text-[color:var(--dd-amber)]">Dates to check.</strong>
        {" "}Of the entries marked cleared, {entries(totals.earlyClearCount)} totaling {money(totals.earlyClearCents)} show a clearing date before the issue date.</p>}
      {totals.postdatedCount > 0 && <p>The reports include {entries(totals.postdatedCount)} dated after the report was generated.</p>}
      {series.gaps.length > 0 && <p><strong className="text-[color:var(--dd-amber)]">Gaps in coverage.</strong>
        {" "}The registers leave these dates uncovered — {series.gaps.map(g => g.start === g.end ? g.start : g.start + " to " + g.end).join(", ")}.
        {" "}Payments on those days remain unknown.</p>}
      <p className="text-[color:var(--dd-muted)]">We excluded check numbers already in the checkbook ({entries(totals.ledgerOverlapCount)}).
        {" "}The registers don’t identify which invoices or contracts each payment covered. We keep these amounts separate from annual spending.</p>
    </div>
    <details className="border-t border-[color:var(--dd-border)] text-sm leading-6">
      <summary className={"cursor-pointer pt-3 " + link}>Check the city’s reports ({series.periods.length})</summary>
      <ul className="mt-3 space-y-3">
        {series.periods.map(p => <li key={p.sha256} className="dd-panel-muted space-y-1 rounded-xl p-4">
          <h3 className="font-semibold">{p.start} to {p.end}</h3>
          <p>As of {p.generated}, the full register listed {entries(p.count)} totaling {money(p.statedCents)}, including {money(p.voidCents)} voided.</p>
          <p>Included above — {entries(p.afterLedger.count)} with {money(p.afterLedger.clearedCents)} marked cleared, {money(p.afterLedger.outstandingCents)} outstanding and {money(p.afterLedger.voidCents)} voided.</p>
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            <a className={link} href={p.sourceUrl + "#page=" + p.page}>Register through {p.end} (PDF, page {p.page})</a>
            <a className={link} href={p.staffUrl}>Staff report for {p.meeting}</a>
          </div>
        </li>)}
      </ul>
      <a href="/api/data-health" className={link + " mt-3 inline-flex min-h-10 items-center"}>Download register totals and document hashes (JSON) ↗</a>
    </details>
  </section>;
}

export function AnnualSpending({ communityId, runtime }: { communityId?: string; runtime: Runtime | null }) {
  const countyId = getLocalCommunityBundle(communityId || "carson-city").county?.id;
  const county = countyId === "washoe-county";
  const area = county ? "washoe" : "carson";
  const place = county ? "Washoe County" : "Carson City";
  const { annual, latest, snapshot } = annualSpending(area, runtime);
  const ledger = runtime?.[area];
  const checked = ledger?.data?.checkedAt.slice(0, 10);
  const posted = ledger?.data?.latest ?? latest;
  const stale = Date.now() - Date.parse(posted) >= 15 * 86_400_000;
  const register = county ? null : paymentRegister(runtime, posted);
  const series = !county && ledger?.data ? paymentSeries(ledger.register, posted) : null;
  const supplement = series && series.through > posted ? series : null;
  const { groups, year, cents, noClearance } = annual;
  const top = groups[0];
  const name = county ? "department" : "function";
  const row = (g: typeof top) => <ExpenseRow key={g.name} row={g} annual={annual} />;
  return <>
    <section key={area} className="dd-panel min-w-0 space-y-4 rounded-3xl p-4 sm:p-6" aria-labelledby="spending-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="spending-title" className="text-2xl font-bold tracking-tight">Where did the money go?</h2>
        <nav aria-label="Select a checkbook" className="flex flex-wrap gap-2">
          {([["carson-city", "Carson City"], ["washoe-county", "Washoe County"]] as const).map(([id, label]) =>
            <Link key={id} aria-current={label === place ? "page" : undefined} href={"/accountability?communityId=" + id}
              className={(label === place ? "dd-button-primary" : "dd-button-secondary") + " inline-flex min-h-10 items-center rounded-full px-3 text-xs font-semibold sm:text-sm"}>{label}</Link>)}
        </nav>
      </div>
      {communityId && !county && countyId !== "carson-city-county" && <p className="text-sm text-[color:var(--dd-amber)]">We only have checkbooks for Carson City and Washoe County so far.</p>}
      <div className="dd-panel-muted space-y-2 rounded-xl p-4 text-sm leading-6">
        <p><strong>Latest checkbook posting {posted}</strong>
          {checked && <> · {ledger?.status === "replayed" ? "Saved file dated" : "File checked"} {checked}</>}
          {stale && <span className="font-semibold text-[color:var(--dd-amber)]"> · More than two weeks behind</span>}
        </p>
        {snapshot && <p>{ledger?.status === "held" ? "The last checkbook update failed validation. " : ""}
          The annual figures below use a saved checkbook with postings through {latest}.</p>}
        {supplement && <p><a className={link} href="#payment-registers">See separate city payment registers through {supplement.through} ↓</a></p>}
        {!county && ledger?.register?.series && !series && <p>We couldn’t verify the payment registers against this checkbook. We’ve withheld the comparison.</p>}
        {register && <p>
          <a className={link} href={register.sourceUrl + "#page=" + register.page}>Separate city payment register</a>
          {" "}for {register.start} to {register.end} lists <strong>{money(register.clearedCents)} marked cleared</strong> and {money(register.outstandingCents)} outstanding as of {register.generated}.
          {register.voidCount > 0 && <> We excluded {register.voidCount} voided {register.voidCount === 1 ? "entry" : "entries"} ({money(register.voidCents)}) from outstanding payments.</>}
          {register.earlyClearCount > 0 && <> The city lists {register.earlyClearCount} clearing dates before issue dates.</>}
          {register.postdatedCount > 0 && <> The register includes {register.postdatedCount} future issue dates.</>}
          {register.held && <> We could not verify the latest update to this register.</>}
          {" "}These figures cover only this period and can’t establish which invoices were paid. We keep them separate from the checkbook.
        </p>}
      </div>
      <div className={styles.total + " dd-inverse"}>
        <div>
          <p className={styles.period}>{place} · {period(year)}</p>
          <p className={styles.figure}>{dollars(cents)}</p>
          <p className="text-sm">{county ? "Net expenses posted" : "Net expenses marked paid"}</p>
        </div>
        <p className="leading-6"><strong>{title(top.name)}</strong> took the largest share at <strong>{percent(top.cents, cents)}</strong> ({dollars(top.cents)}). {title(top.item)} accounted for {dollars(top.itemCents)} of that amount.</p>
      </div>
      <p className="text-sm leading-6 text-[color:var(--dd-muted)]">These are expenses in the public checkbook. They show part of the budget and can differ from what officials approved.
        {county && noClearance !== null && <> Entries totaling <strong className="text-[color:var(--dd-amber)]">{dollars(noClearance)}</strong> lack clearing details, so we can’t confirm all payments.</>}</p>
      <div>
        <h3 className="text-lg font-bold tracking-tight">Largest spending categories</h3>
        <p className="mb-2 mt-1 text-sm text-[color:var(--dd-muted)]">Open a row for the largest account and last year’s comparison.</p>
        {groups.slice(0, 5).map(row)}
        {groups.length > 5 && <details className="border-t border-[color:var(--dd-border)]">
          <summary className={"cursor-pointer py-3 text-sm " + link}>See the other {groups.length - 5} {name}s</summary>
          {groups.slice(5).map(row)}
        </details>}
        <details className="border-t border-[color:var(--dd-border)] text-sm leading-6 text-[color:var(--dd-muted)]">
          <summary className="cursor-pointer py-3 font-semibold text-[color:var(--dd-text)]">How we counted · {annual.rows.toLocaleString("en-US")} entries</summary>
          <p>We used posting dates from July 1, {year - 1} through June 30, {year}. The checkbook used here runs through {latest}. Credits reduce the total of {money(cents)}. Shares use that total. Changes in accounting labels can affect year-to-year comparisons.</p>
          <p className="mt-2">{county ? <>We grouped “Expenses” by Department and added the signed Payment Budget amounts. Entries missing a clearing date or document total {money(noClearance ?? 0)}. This county ledger excludes separate city checkbooks.</> :
            <>We grouped City expense rows marked Paid by function (segment2) and summed the signed actual amounts. A paid invoice may still be waiting for the check to clear.</>} We excluded other account types. Each government groups expenses differently.</p>
          <a className={"mt-3 inline-flex items-center gap-2 " + link} href={checkbooks[area]}><Download size={16} aria-hidden />Download the {place} checkbook (large CSV)</a>
        </details>
      </div>
    </section>
    {supplement && <PaymentRegisters series={supplement} />}
    {!county && <Link href="/records?section=payments#payment-questions"
      className="dd-panel flex flex-wrap items-center justify-between gap-2 rounded-2xl px-5 py-4">
      <span><strong className="block">Which payments still need documents?</strong>
        <span className="text-sm text-[color:var(--dd-muted)]">Compare missing invoices, register gaps and conflicting records.</span></span>
      <span className="font-semibold text-[color:var(--dd-blue)]">Review gaps or share a record →</span>
    </Link>}
    <SpendingPriorities area={area} runtime={runtime} />
    <nav aria-label="Check approvals against payments" className="flex flex-wrap gap-x-5 gap-y-3 text-sm">
      <Link className={link} href={"/accountability?view=timeline&communityId=" + (county ? "washoe-county" : "carson-city")}>Follow a payment through time →</Link>
      <Link className={link} href={county ? "/records?section=invoices" : "/records?section=payments#invoice-evidence"}>{county ? "Compare county invoices" : "Compare city approvals and payments"} →</Link>
      <Link className={link} href="/actions?fiscal=1">Look up spending decisions →</Link>
    </nav>
  </>;
}
