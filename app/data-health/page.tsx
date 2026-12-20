import Link from "next/link";
import { CalendarDays, FileCheck2, ReceiptText, ScrollText } from "lucide-react";
import { PageIntro } from "@/components/ui/page-intro";
import { trackedBoards } from "@/lib/dataops/calendar-evidence";
import { readPublicHealth } from "@/lib/dataops/public-health";
import sources from "@/data/seed/public-meeting-sources.json";
import { checkbooks } from "@/lib/financials/nevada-records";

export const dynamic = "force-dynamic";
export const metadata = { title: "Data health | Direct Your Democracy" };
const link = "inline-flex items-center py-2 font-semibold text-[color:var(--dd-blue)] underline-offset-4 hover:underline";
const muted = "text-sm leading-6 text-[color:var(--dd-muted)]";
const card = "dd-panel min-w-0 space-y-3 rounded-2xl p-5 sm:p-6";
const title = "flex items-center gap-2 text-xl font-bold tracking-tight";
const line = "border-t border-[var(--dd-border)] pt-3";
const number = (n?: number | null) => n == null ? "Unknown" : n.toLocaleString("en-US");
function when(s?: string | null, time = false) {
  if (!s) return "Unknown";
  const plain = s.length === 10;
  return new Date(s).toLocaleString("en-US", {
    timeZone: plain ? "UTC" : "America/Los_Angeles", month: "short", day: "numeric", year: "numeric",
    ...(!plain && time ? { hour: "numeric", minute: "2-digit", timeZoneName: "short" } as const : {}),
  });
}

function Flag({ ok, text }: { ok: boolean; text: string }) {
  return <span className={"inline-flex rounded-full px-3 py-1 text-xs font-bold " + (ok ?
    "bg-[var(--dd-teal-soft)] text-[color:var(--dd-teal)]" : "bg-[var(--dd-amber-soft)] text-[color:var(--dd-amber)]")}>{text}</span>;
}

const reasons: Record<string, string> = {
  retained: "Saved dates need confirmation", access_denied: "Host restricted access", retrieval_failed: "Refresh failed", no_board_date: "No board date confirmed",
  review_expired: "Saved dates need review", unreadable: "No dates could be read", needs_review: "Calendar needs review",
};

export default async function DataHealthPage() {
  const release = await readPublicHealth();
  const intro = <PageIntro eyebrow="Accountability" title="Data health"
    description="See when we checked each source, how far the records go and where information may be missing."
    actions={<Link className="dd-button-secondary inline-flex rounded-xl px-4 py-2.5 text-sm font-semibold" href="/accountability">View accountability</Link>} />;
  if (!release) return <div className="mx-auto max-w-5xl space-y-5 pb-12">{intro}
    <section className={card}><h2 className={title}>Source checks unavailable</h2>
      <p>We could not verify the reports for this release. Check official sources before relying on saved records.</p>
      <Link href="/events?status=sources&source=official" className={link}>Official calendars →</Link></section></div>;
  const { status, createdAt, health } = release;
  const { finance, calendars, ledgers } = health;
  return <div className="mx-auto max-w-5xl space-y-5 pb-12 text-[color:var(--dd-text)]">
    {intro}
    <section className="dd-panel flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-4">
      <div>
        <h2 className="text-lg font-bold">{status === "overdue" ? "Daily update overdue" : status === "passed" ? "Source checks passed" : "Some sources need review"}</h2>
        <p className={muted}>Data release · {when(createdAt, true)}</p>
      </div>
      {status === "overdue" ? <p className={muted}>The last release is over 36 hours old. All counts below reflect that release.</p> :
        !!health.failures?.length && <p className={muted}>Failed checks · {Array.from(new Set(health.failures)).join(" and ")}</p>}
    </section>
    <div className="grid items-start gap-5 md:grid-cols-2">
      <section className={card} id="meetings">
        <h2 className={title}><CalendarDays aria-hidden size={21} />Meeting calendars</h2>
        <p className={muted}>Checked {when(calendars.auditedAt, true)}. Confirm dates with the host before attending.</p>
        {calendars.boards.map(b => {
          const board = trackedBoards.find(item => item.id === b.id);
          const url = sources.find(source => source.id === b.id)?.sourceUrl;
          const ok = b.status === "listed" && status !== "overdue";
          return <article key={b.id} className={line}>
            <h3 className="mb-1 font-semibold">{board?.name}</h3>
            <Flag ok={ok} text={b.status === "no_board_date" ? "No board date confirmed" : b.status === "unverified" ? "Unverified" :
              b.status === "partial" ? "Needs review" : ok ? "Dates listed" : "Saved schedule"} />
            <p className={muted + " mt-2"}>{b.status === "no_board_date" ?
              (b.providerDates ? "The calendar lists dates for other public bodies. We could not confirm the next board meeting." : "We could not confirm the next meeting.") :
              b.status !== "unverified" && <>{number(b.count)} upcoming entries at release. First date · {when(b.nextAt)}. </>}
              {b.reviewedOn && <> Schedule reviewed {when(b.reviewedOn)}.</>}
              {b.denied ? " The host restricted the latest check." : b.status === "saved" && " The latest check could not confirm the schedule."}</p>
            {url && <a className={link + " text-sm"} href={url}>Official calendar ↗</a>}
          </article>;
        })}
        <Link className={link + " text-sm"} href="/events?source=official">Browse meetings →</Link>
      </section>
      <section className={card} id="payments">
        <h2 className={title}><ReceiptText aria-hidden size={21} />Public payments</h2>
        <p className={muted}>A download can succeed even when the ledger is months behind. We flag gaps over 14 days.</p>
        {ledgers.map(l => <article key={l.area} className={line}>
          <h3 className="mb-1 font-semibold">{l.area === "carson" ? "Carson City" : "Washoe County"}</h3>
          <Flag ok={l.status === "recent" && status !== "overdue"} text={l.status === "unverified" ? "Unverified" :
            l.status === "held" ? "Last saved copy" : l.status === "lagging" ? "Reporting gap" : status === "overdue" ? "Saved ledger" : "Recent entries"} />
          <p className="mt-2 font-semibold">Latest posting · {when(l.latest)}</p>
          <p className={muted}>Checked {when(l.checkedAt)} · {number(l.rows)} rows</p>
          {l.recheck && <p className={muted}>The first download failed validation. {l.recheck === "matched_previous" ?
            "A second download matched the previous ledger." : "A second check could not resolve the difference."}</p>}
          {l.invoices && <div className={muted}>
            <p>{l.invoices.invoices} ledger invoice references on {l.invoices.reviewed.count} selected checks · {l.invoices.cleared.count} marked cleared · {l.invoices.issued.count} issued without a clearing date · {l.invoices.unconfirmed.count} without a matched register.</p>
            <p>Checked {when(l.invoices.checkedAt)}. {l.invoices.held ? "The latest verification failed. Showing saved results." : l.invoices.reviewNeeded ? "Some sources need review." : ""}</p>
            {!!l.invoices.ledgerReferencesWithoutRegister && <p>Across four gaps in register numbering we found {number(l.invoices.ledgerReferencesWithoutRegister)} check numbers in the ledger. This includes the unresolved grant check.</p>}
            <Link href="/records?section=payments#invoice-evidence" className={link}>Compare invoices and checks →</Link>
          </div>}
          {l.laterVendors && <p className={muted}>{l.laterVendors.held ? "Saved comparison · " : ""}{l.laterVendors.all.count} later checks match reviewed vendor IDs and names. Their invoices are still needed to identify the purchases.</p>}
          {l.series && <div className={muted}>
            <p>{l.series.held ? "Saved copies of " : ""}{l.series.documents} city registers show {number(l.series.count)} entries issued after this cutoff through {when(l.series.through)}. We keep these separate from the checkbook.</p>
            <p>{l.series.missingRanges} gaps between covered dates · {l.series.earlyClearCount} clearing dates before issue</p>
            <Link href="/accountability?communityId=carson-city#payment-registers" className={link}>Inspect the city registers →</Link>
          </div>}
          {l.register && <p className={muted}>A separate payment register covers {when(l.register.start)} to {when(l.register.end)}. These entries stay separate from ledger totals.</p>}
          <a href={checkbooks[l.area]} className={link + " text-sm"}>Official ledger (large CSV) ↓</a>
        </article>)}
        <Link href="/accountability?view=timeline" className={link + " text-sm"}>Compare approvals and payments →</Link>
      </section>
    </div>
    <section className={card} id="finance">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={title}><ScrollText aria-hidden size={21} />Campaign finance</h2>
        <Flag ok={!!finance?.fresh && status !== "overdue"} text={!finance ? "Unverified" : finance.fresh && status !== "overdue" ? "Refresh passed" : "Partial coverage"} />
      </div>
      {finance ? <>
        <p className={muted}>Checked {when(finance.auditedAt, true)} across {number(finance.profiles)} profiles. One source can cover many people. Counts below refer to source checks.</p>
        <dl className="grid grid-cols-2 gap-4 rounded-xl bg-[var(--dd-panel-muted)] p-4 sm:grid-cols-4">
          {([["Successful", finance.succeeded], ["Saved after error", finance.cachedAfterError], ["Deferred", finance.deferred], ["Unavailable", finance.unavailable]] as const)
            .map(([label,value]) => <div key={label} className="flex flex-col-reverse"><dt className={muted}>{label}</dt>
              <dd className="text-2xl font-bold tabular-nums">{number(value)}</dd></div>)}
        </dl>
        {finance.sources.map(source => <p key={source.host} className={muted}>
          <strong>{source.host === "api.open.fec.gov" ? "Federal Election Commission" : "Transparency USA"}</strong> · {number(source.succeeded)} successful requests.
          {source.restricted && " The host restricted access."}
          {!!source.reused && <> We used {number(source.reused)} saved copies.{!!source.unknownRetrieval && <> The original download date is unknown for {number(source.unknownRetrieval)}.</>}</>}
        </p>)}
        {finance.state ? <div className={line}>
          <h3 className="font-semibold">Nevada Secretary of State · {finance.state.published} distinct filings</h3>
          <p className={muted}>{finance.state.browserReviewed} forms reviewed on {when(finance.state.observedOn)}. {finance.state.archived} from archived documents. {finance.state.unmatchedLinks} of {finance.state.uniqueLinks} distinct links have no matched amount.</p>
          <p className={muted}>{finance.state.scheduled ? <>The {when(finance.state.checkedAt)} automated check confirmed {finance.state.verified} filings and deferred {finance.state.deferred}. {finance.state.blocked && "The state restricted automated access. "} {finance.state.needsReview > 0 && <>{finance.state.needsReview} need review.</>}</> : "This release predates automatic state form checks."}</p>
          {finance.state.standalone > 0 && <p className={muted}>{finance.state.standalone} forms are filed under the printed names only. Profile matches are still pending.</p>}
          {finance.state.cumulative && <p className={muted}>{finance.state.cumulative.checked} quarterly reports agree with year-to-date figures. {finance.state.cumulative.priorUnavailable} lacked the previous quarter for comparison.</p>}
          {finance.state.blockedUntil && <p className={muted}>The worker pauses direct requests until at least {when(finance.state.blockedUntil,true)}. Saved checks keep their original dates.</p>}
          {finance.state.bulk?.status === "checked" && <p className={muted}>Separate comparison with a saved export · {finance.state.bulk.balanced} itemized totals agree, {finance.state.bulk.different} differ and {finance.state.bulk.ambiguous + finance.state.bulk.unmatched} could not be matched uniquely. This does not establish freshness.</p>}
          {finance.state.bulk?.status === "unavailable" && <p className={muted}>We couldn’t verify the saved bulk export in this collection.</p>}
        </div> : <p className={muted}>{finance.reports != null && finance.matches != null && <>{number(finance.reports)} official quarterly reports matched {number(finance.matches)} profiles by candidate and office. </>}
          {!!finance.unverifiedLinks && <>{number(finance.unverifiedLinks)} potential filing links await verification and contribute no amounts. </>}
          Deferred checks can overlap with unavailable sources. Missing amounts remain unknown. Compare filings for the same office and reporting period.</p>}
      </> : <p className={muted}>The finance audit could not be matched to this release.</p>}
      <div className="flex flex-wrap gap-x-6 text-sm"><Link href="/accountability?view=campaigns" className={link}>Explore funding →</Link><Link href="/records/state-filings" className={link}>Search state filings →</Link></div>
    </section>
    <section className={card}>
      <h2 className={title}><FileCheck2 aria-hidden size={21} />Calendar checks across Nevada</h2>
      <p className={muted}>{calendars.verified ? number(calendars.blocking) + " sources failed the daily coverage rules. We also flag restricted access and missing board dates separately." : "We could not verify the latest calendar audit."}</p>
      {!!calendars.gaps.length && <details>
        <summary className={link.replace("inline-flex", "cursor-pointer")}>Review {calendars.gaps.length} calendars</summary>
        <ul className="divide-y divide-[var(--dd-border)]">{calendars.gaps.map(g => {
          const source = sources.find(item => item.id === g.id);
          return <li key={g.id} className="flex flex-wrap items-center justify-between gap-x-4 py-2 text-sm">
            {source?.sourceUrl ? <a href={source.sourceUrl} className={link}>{source.name} ↗</a> : <span>{g.id}</span>}
            <span className={muted}>{reasons[g.reason] ?? "Needs review"}{g.blocking && " · Failed daily check"}</span></li>;
        })}</ul>
      </details>}
    </section>
    <footer className={muted + " px-2"}>
      <p>These checks run with the daily collection. They measure source access and recency. An individual record can still be incomplete.</p>
      <div className="flex flex-wrap gap-x-5"><Link href="/api/data-health" prefetch={false} className={link}>Report and file hashes (JSON) ↗</Link>
        <a className={link} href="/api/data-release">Release {release.id.slice(0,12)} ↗</a></div>
    </footer>
  </div>;
}
