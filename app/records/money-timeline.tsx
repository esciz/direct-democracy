import {topicForCase,topicHref} from "@/lib/issue-tracker/topics";
import styles from "./records.module.css";
import Link from "next/link";
import { ArrowUpRight, Banknote, FileSignature, HandCoins, ReceiptText, Search, Vote } from "lucide-react";
import { money, type Runtime } from "@/lib/financials/nevada-records";
import { areaForCommunity, findCases, reviewedCases, timelineAreas, timelineDigest, timelineUrl, timingNote, type TimelineArea } from "@/lib/financials/timelines";
import type { TimelineCase, TimelineEvent } from "@/lib/financials/timeline-types";
import { Freshness, Source } from "./trails";

const types = {
  contribution: { name: "Contribution", icon: HandCoins },
  vote: { name: "Vote", icon: Vote },
  contract: { name: "Contract", icon: FileSignature },
  invoice: { name: "Invoice", icon: ReceiptText },
  payment: { name: "Payment record", icon: Banknote },
};
const flags = { documented: "", possible: "Possible match", conflict: "Records differ", pending: "Needs review" };
const link = "font-semibold text-[color:var(--dd-blue)] hover:underline underline-offset-4";
const formatDay = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function Milestone({ event, events }: { event: TimelineEvent; events: TimelineEvent[] }) {
  const { icon: Icon, name } = types[event.kind];
  const interval = timingNote(event, events);
  return <li className={styles.entry} data-kind={event.kind} data-day={event.day ?? ""}>
    <span className={styles.marker}>
      <Icon size={17} aria-hidden />
    </span>
    <div className="dd-tile p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold">
        <span className={styles.category}>{name}</span>
        {event.day ? <time dateTime={event.day} className="text-[color:var(--dd-text)]">{formatDay.format(new Date(event.day))}</time>
          : <span className="text-[color:var(--dd-muted)]">Exact date unknown</span>}
        {flags[event.status] && <span className="dd-chip-warning rounded-md px-2 py-1">{flags[event.status]}</span>}
      </div>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <h4 className="min-w-0 flex-1 basis-52 font-bold text-[color:var(--dd-text)]">{event.label}</h4>
        {event.cents !== undefined && <span className="font-bold tabular-nums text-[color:var(--dd-teal)]">{money(event.cents)}</span>}
      </div>
      {event.reference && <p className="mt-1 text-xs font-medium text-[color:var(--dd-muted)]">{event.reference}</p>}
      {interval && <p className="mt-1 text-sm font-semibold text-[color:var(--dd-amber)]">{interval}</p>}
      <p className="mt-1 text-sm leading-6 text-[color:var(--dd-muted)]">{event.description}</p>
      <div className="mt-1 flex flex-wrap items-center gap-x-3">
        {event.sources.map(s => <Source key={s.url + s.label} {...s} />)}
      </div>
    </div>
  </li>;
}

function Chronology({ events, all, expand }: { events: TimelineEvent[]; all: TimelineEvent[]; expand?: boolean }) {
  // Keep long runs of postings from burying contributions and decisions.
  // Only adjacent, equally qualified payments collapse. No amounts are added.
  const blocks: TimelineEvent[][] = [];
  for (const e of events) {
    const last = blocks.at(-1);
    if (e.day && e.kind === "payment" && last?.[0].kind === e.kind && last[0].status === e.status)
      last.push(e);
    else blocks.push([e]);
  }
  return <ol className={styles.rail}>
    {blocks.map((group, i) => group.length < 3 || expand || all.length === group.length ?
      group.map((event, j) => <Milestone key={i + "-" + j} event={event} events={all} />) :
      <li key={i} className={styles.entry}>
        <span className={styles.marker}>
          <Banknote size={17} aria-hidden />
        </span>
        <details className="dd-panel-muted rounded-2xl">
          <summary className="cursor-pointer p-3 text-sm marker:text-[color:var(--dd-teal)] sm:p-4">
            <span className="font-bold text-[color:var(--dd-teal)]">{group.length} payment records</span>
            {group[0].status !== "documented" && <span className="ml-2 text-[color:var(--dd-amber)]">{flags[group[0].status]}</span>}
            <span className="mt-1 block text-xs text-[color:var(--dd-text)]">{formatDay.format(new Date(group[0].day!))} – {formatDay.format(new Date(group.at(-1)!.day!))}</span>
          </summary>
          <ol className="space-y-2 px-2 pb-2 sm:px-3 sm:pb-3">{group.map((event, j) => <Milestone key={j} event={event} events={all} />)}</ol>
        </details>
      </li>)}
  </ol>;
}

function EventFeed({ item, area, query, kind }: {
  item: TimelineCase; area: TimelineArea; query: string; kind?: string;
}) {
  const counts = (Object.keys(types) as Array<keyof typeof types>).map(key => ({
    key, count: item.events.filter(e => e.kind === key).length, name: types[key].name,
  })).filter(r => r.count);
  const topic = topicForCase(area.communityId,item.id);
  const active = counts.find(row => row.key === kind)?.key;
  const visible = item.events.filter(e => !active || e.kind === active);
  const dated = visible.filter(e => e.day);
  const years = [...new Set(item.events.flatMap(e => e.day ? [e.day.slice(0, 4)] : []))];
  const unknown = visible.filter(e => !e.day);
  return <article id="timeline-case" data-case={item.id} className="min-w-0 scroll-mt-5 space-y-4 [overflow-wrap:anywhere]">
    <header className={styles.caseSummary + " space-y-2 rounded-2xl p-4 sm:p-5"}>
      <p className="dd-kicker">{area.name} · {item.ref}</p>
      <h3 className="text-xl font-bold leading-tight tracking-tight sm:text-2xl">{item.company}</h3>
      <p className="font-semibold text-[color:var(--dd-text)]">{item.title}</p>
      <p className="text-sm leading-6 text-[color:var(--dd-text)]">{item.summary}</p>
      {item.gaps.length > 0 && <details className="rounded-xl bg-[var(--dd-amber-soft)] px-3 py-2 text-sm" open>
        <summary className="cursor-pointer py-1 font-semibold text-[color:var(--dd-amber)]">What’s still unclear</summary>
        <ul className="ml-4 list-disc space-y-1 leading-5">{item.gaps.map(g => <li key={g}>{g}</li>)}</ul>
      </details>}
      {topic&&<Link className={link+" block py-1 text-sm"} href={topicHref(topic)} prefetch={false}>Track this issue →</Link>}
      <Link href={item.archive} className={"inline-flex items-center gap-1 py-1 text-sm " + link}>Supporting records <ArrowUpRight size={15} aria-hidden /></Link>
    </header>
    <nav aria-label="Filter events" className="flex flex-wrap gap-1.5">
      {[{ key: "", count: item.events.length, name: "All" }, ...counts].map(row => {
        const current = (active ?? "") === row.key;
        return <Link key={row.key} prefetch={false} href={timelineUrl(area, item.id, query, row.key) + "#event-list"}
          aria-current={current ? "page" : undefined}
          className={styles.filter}>
          {row.name}<span className="tabular-nums opacity-80">{row.count}</span>
        </Link>;
      })}
    </nav>
    <div id="event-list" className="scroll-mt-4 space-y-3">
      {active && <Link href={timelineUrl(area, item.id, query) + "#event-list"} className={"inline-flex min-h-9 text-sm " + link}>← Show the full timeline</Link>}
      {unknown.length > 0 && <section className="space-y-2">
        <h4 className="text-sm font-semibold text-[color:var(--dd-muted)]">Outside the dated sequence</h4>
        <Chronology events={unknown} all={item.events} />
      </section>}
      {dated.length > 0 && <section className="space-y-2">
        <h4 className="text-sm font-semibold text-[color:var(--dd-muted)]">In date order · earliest first</h4>
        <Chronology events={dated} all={item.events} expand={!!active || !!query} />
      </section>}
    </div>
    <Link href="#timeline-start" className={"inline-block py-3 text-sm " + link}>↑ Back to cases</Link>
  </article>;
}

function Picker({ items, area, selected, query }: {
  items: TimelineCase[]; area: TimelineArea; selected?: string; query: string;
}) {
  return <nav aria-label={"Cases in " + area.name} className="flex flex-col gap-2">
    {items.map(row => <Link key={row.id} prefetch={false} href={timelineUrl(area, row.id, query) + "#timeline-case"}
      aria-current={row.id === selected ? "page" : undefined}
      className={styles.choice}>
      <span className="font-bold">{row.company}</span>
      <span className="mt-1 block text-xs leading-5 text-[color:var(--dd-muted)]">{row.title}</span>
      {row.events.some(e => e.kind === "contribution") &&
        <span className="dd-chip mt-2 inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs"><HandCoins size={14} aria-hidden />Campaign entry</span>}
    </Link>)}
  </nav>;
}

export function MoneyTimeline({ runtime, communityId, caseId, query, kind }: {
  runtime: Runtime | null; communityId?: string; caseId?: string; query: string; kind?: string;
}) {
  const area = areaForCommunity(communityId);
  const cases = area ? reviewedCases(area, runtime) : [];
  const matches = findCases(cases, query);
  const item = caseId ? matches.find(c => c.id === caseId) : matches[0];
  const label = matches.length + (matches.length === 1 ? " case" : " cases");
  const picker = area && <Picker items={matches} area={area} selected={item?.id} query={query} />;
  return <section id="timeline-start" data-timeline-digest={timelineDigest(cases)} aria-labelledby="timeline-title" className="dd-panel min-w-0 space-y-4 rounded-3xl p-3.5 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="timeline-title" className="text-2xl font-bold tracking-tight">Follow the money</h2>
      <nav aria-label="Timeline locations" className="flex flex-wrap gap-2">
        {timelineAreas.map(a => <Link key={a.id} href={timelineUrl(a)}
          aria-current={a.id === area?.id ? "page" : undefined}
          className={(a.id === area?.id ? "dd-button-primary" : "dd-button-secondary") + " inline-flex min-h-10 items-center rounded-full px-3 text-xs font-semibold sm:text-sm"}>{a.name}</Link>)}
      </nav>
    </div>
    <p className="max-w-3xl text-sm leading-6 text-[color:var(--dd-muted)]">Trace a contribution, board vote or contract to the payment records we found. A shared name or the order of events alone cannot establish influence.</p>
    {!area ? <p className="text-sm text-[color:var(--dd-amber)]">We haven’t reviewed cases for this location. Choose one of the communities above.</p> : <>
      <form key={area.id + query} action="/accountability#timeline-start" method="get" className={styles.search}>
        <input type="hidden" name="view" value="timeline" />
        <input type="hidden" name="communityId" value={area.communityId} />
        <input className="dd-input" name="q" type="search"
          placeholder="Name or document" aria-label="Search cases by company, recipient or document" defaultValue={query} maxLength={100} />
        <button className="dd-button-primary">
          <Search size={16} aria-hidden />Search
        </button>
        {query && <Link className={link + " text-sm"} href={timelineUrl(area)}>Reset</Link>}
      </form>
      {item ? <div className="grid items-start gap-4 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-6">
        <aside className="hidden min-w-0 space-y-3 lg:block">
          <h3 className="text-sm font-semibold text-[color:var(--dd-muted)]">{area.name} · {label}</h3>
          {picker}
        </aside>
        <details key={area.id + item.id} className="space-y-2 lg:hidden">
          <summary className="cursor-pointer rounded-xl bg-[var(--dd-blue-soft)] px-3 py-3 text-sm font-semibold text-[color:var(--dd-blue)]">Choose a case · {label}</summary>
          {picker}
        </details>
        <EventFeed key={area.id + item.id} item={item} area={area} query={query} kind={kind} />
      </div> : <div className="dd-panel-muted space-y-2 rounded-2xl p-4 text-sm">
        <p>{cases.length ? "No reviewed case matches this request in " + area.name + "." : "No cases have been reviewed here yet."} Other payments and campaign activity may exist.</p>
        {(query || caseId) && <Link className={link} href={timelineUrl(area)}>See all cases in {area.name} →</Link>}
      </div>}
      <div className="space-y-2 border-t border-[color:var(--dd-border)] pt-4 text-sm leading-6 text-[color:var(--dd-muted)]">
        <p className="font-semibold text-[color:var(--dd-text)]">How to read these records</p>
        <p>Each case uses selected public sources. A vote may approve a limit or ratify bills already paid. A check can cover multiple invoices. Possible matches need another record to confirm which contract was paid.</p>
        <p>New checkbook entries are checked automatically. New links between donors and suppliers need review. A missing entry can mean the source is incomplete.</p>
        {(area.id === "carson" || area.id === "washoe") && <Freshness runtime={runtime} city={area.id === "carson"} />}
      </div>
    </>}
  </section>;
}
