import Link from "next/link";
import { ArrowUpRight, Banknote, FileSignature, HandCoins, ReceiptText, Search, Vote } from "lucide-react";
import { money, type Runtime } from "@/lib/financials/nevada-records";
import { areaForCommunity, findCases, reviewedCases, timelineAreas, timelineDigest, timelineUrl, timingNote, type TimelineArea } from "@/lib/financials/timelines";
import type { TimelineCase, TimelineEvent } from "@/lib/financials/timeline-types";
import { Freshness, Source } from "./trails";

const types = {
  contribution: { name: "Contribution", icon: HandCoins, color: "text-amber-200" },
  vote: { name: "Vote", icon: Vote, color: "text-sky-200" },
  contract: { name: "Contract", icon: FileSignature, color: "text-violet-200" },
  invoice: { name: "Invoice", icon: ReceiptText, color: "text-orange-200" },
  payment: { name: "Payment record", icon: Banknote, color: "text-teal-200" },
};
const flags = { documented: "", possible: "Possible match", conflict: "Records differ", pending: "Needs review" };
const link = "font-semibold text-cyan-200 hover:underline underline-offset-4";
const formatDay = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function Milestone({ event, events }: { event: TimelineEvent; events: TimelineEvent[] }) {
  const { icon: Icon, name, color } = types[event.kind];
  const interval = timingNote(event, events);
  return <li className="relative pb-4 pl-9 last:pb-0 sm:pl-12" data-kind={event.kind} data-day={event.day ?? ""}>
    <span className={"absolute left-0 top-3 grid size-8 place-items-center rounded-full border border-slate-600 bg-[#102039] " + color}>
      <Icon size={17} aria-hidden />
    </span>
    <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold">
        <span className={"uppercase tracking-wider " + color}>{name}</span>
        {event.day ? <time dateTime={event.day} className="text-slate-200">{formatDay.format(new Date(event.day))}</time>
          : <span className="text-slate-300">Exact date unknown</span>}
        {flags[event.status] && <span className="rounded-md bg-amber-200/10 px-2 py-1 text-amber-200">{flags[event.status]}</span>}
      </div>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <h4 className="min-w-0 flex-1 basis-52 font-bold text-white">{event.label}</h4>
        {event.cents !== undefined && <span className="font-bold tabular-nums text-white">{money(event.cents)}</span>}
      </div>
      {event.reference && <p className="mt-1 text-xs font-medium text-slate-300">{event.reference}</p>}
      {interval && <p className="mt-1 text-sm font-semibold text-amber-100">{interval}</p>}
      <p className="mt-1 text-sm leading-6 text-slate-300">{event.description}</p>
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
  return <ol className="relative space-y-0 before:absolute before:bottom-6 before:left-4 before:top-5 before:border-l before:border-slate-600">
    {blocks.map((group, i) => group.length < 3 || expand || all.length === group.length ?
      group.map((event, j) => <Milestone key={i + "-" + j} event={event} events={all} />) :
      <li key={i} className="relative pb-4 pl-9 last:pb-0 sm:pl-12">
        <span className="absolute left-0 top-3 grid size-8 place-items-center rounded-full border border-slate-600 bg-[#102039] text-teal-200">
          <Banknote size={17} aria-hidden />
        </span>
        <details className="rounded-2xl border border-slate-700 bg-slate-950/40">
          <summary className="cursor-pointer p-3 text-sm marker:text-teal-200 sm:p-4">
            <span className="font-bold text-teal-200">{group.length} payment records</span>
            {group[0].status !== "documented" && <span className="ml-2 text-amber-200">{flags[group[0].status]}</span>}
            <span className="mt-1 block text-xs text-slate-200">{formatDay.format(new Date(group[0].day!))} – {formatDay.format(new Date(group.at(-1)!.day!))}</span>
          </summary>
          <ol className="pr-1 pb-2 sm:pr-3">{group.map((event, j) => <Milestone key={j} event={event} events={all} />)}</ol>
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
  const active = counts.find(row => row.key === kind)?.key;
  const visible = item.events.filter(e => !active || e.kind === active);
  const dated = visible.filter(e => e.day);
  const years = [...new Set(item.events.flatMap(e => e.day ? [e.day.slice(0, 4)] : []))];
  const unknown = visible.filter(e => !e.day);
  return <article id="timeline-case" data-case={item.id} className="min-w-0 scroll-mt-5 space-y-4 [overflow-wrap:anywhere]">
    <header className="space-y-2 rounded-2xl border border-teal-300/20 bg-teal-300/5 p-4">
      <p className="text-xs font-semibold uppercase tracking-wider text-teal-200">{area.name} · {item.ref}</p>
      <h3 className="text-xl font-bold leading-tight tracking-tight sm:text-2xl">{item.company}</h3>
      <p className="font-semibold text-slate-200">{item.title}</p>
      <p className="text-sm leading-6 text-slate-200">{item.summary}</p>
      {item.gaps.length > 0 && <details className="text-sm text-slate-200" open>
        <summary className="cursor-pointer py-1 font-semibold text-amber-200">What’s still unclear</summary>
        <ul className="ml-4 list-disc space-y-1 leading-5">{item.gaps.map(g => <li key={g}>{g}</li>)}</ul>
      </details>}
      <Link href={item.archive} className={"inline-flex items-center gap-1 py-1 text-sm " + link}>Supporting records <ArrowUpRight size={15} aria-hidden /></Link>
    </header>
    <nav aria-label="Filter events" className="flex flex-wrap gap-1.5">
      {[{ key: "", count: item.events.length, name: "All" }, ...counts].map(row => {
        const current = (active ?? "") === row.key;
        return <Link key={row.key} prefetch={false} href={timelineUrl(area, item.id, query, row.key) + "#event-list"}
          aria-current={current ? "page" : undefined}
          className={"inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold " +
            (current ? "border-teal-200 bg-teal-200 text-slate-950" : "border-slate-600 text-slate-200 hover:bg-white/10")}>
          {row.name}<span className="tabular-nums opacity-80">{row.count}</span>
        </Link>;
      })}
    </nav>
    <div id="event-list" className="scroll-mt-4 space-y-3">
      {active && <Link href={timelineUrl(area, item.id, query) + "#event-list"} className={"inline-flex min-h-9 text-sm " + link}>← Show the full timeline</Link>}
      {unknown.length > 0 && <section className="space-y-2">
        <h4 className="text-sm font-semibold text-slate-300">Outside the dated sequence</h4>
        <Chronology events={unknown} all={item.events} />
      </section>}
      {dated.length > 0 && <section className="space-y-2">
        <h4 className="text-sm font-semibold text-slate-300">In date order · earliest first</h4>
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
      className={"block min-w-0 rounded-xl border p-3 text-sm [overflow-wrap:anywhere] " +
        (row.id === selected ? "border-teal-300/60 bg-teal-300/10" : "border-slate-700 hover:bg-slate-800")}>
      <span className="font-bold">{row.company}</span>
      <span className="mt-1 block text-xs leading-5 text-slate-300">{row.title}</span>
      {row.events.some(e => e.kind === "contribution") &&
        <span className="mt-2 flex items-center gap-1.5 text-xs font-medium text-amber-200"><HandCoins size={14} aria-hidden />Campaign entry</span>}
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
    <p className="max-w-3xl text-sm leading-6 text-slate-300">Trace a contribution, board vote or contract to the payment records we found. A shared name or the order of events alone cannot establish influence.</p>
    {!area ? <p className="text-sm text-amber-200">We haven’t reviewed cases for this location. Choose one of the communities above.</p> : <>
      <form key={area.id + query} action="/accountability#timeline-start" method="get" className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="view" value="timeline" />
        <input type="hidden" name="communityId" value={area.communityId} />
        <input className="dd-input min-w-0 flex-1 basis-40 rounded-xl px-3 py-3 text-base" name="q" type="search"
          placeholder="Name or document" aria-label="Search cases by company, recipient or document" defaultValue={query} maxLength={100} />
        <button className="dd-button-primary inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-3 text-sm font-bold">
          <Search size={16} aria-hidden />Search
        </button>
        {query && <Link className={link + " text-sm"} href={timelineUrl(area)}>Reset</Link>}
      </form>
      {item ? <div className="grid items-start gap-4 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-6">
        <aside className="hidden min-w-0 space-y-3 lg:block">
          <h3 className="text-sm font-semibold text-slate-300">{area.name} · {label}</h3>
          {picker}
        </aside>
        <details key={area.id + item.id} className="lg:hidden">
          <summary className="cursor-pointer pb-2 text-sm font-semibold text-cyan-200">Choose a case · {label}</summary>
          {picker}
        </details>
        <EventFeed key={area.id + item.id} item={item} area={area} query={query} kind={kind} />
      </div> : <div className="space-y-2 rounded-2xl bg-slate-950/50 p-4 text-sm">
        <p>{cases.length ? "No reviewed case matches this request in " + area.name + "." : "No cases have been reviewed here yet."} Other payments and campaign activity may exist.</p>
        {(query || caseId) && <Link className={link} href={timelineUrl(area)}>See all cases in {area.name} →</Link>}
      </div>}
      <div className="space-y-2 border-t border-white/10 pt-4 text-sm leading-6 text-slate-300">
        <p className="font-semibold text-white">How to read these records</p>
        <p>Each case uses selected public sources. A vote may approve a limit or ratify bills already paid. A check can cover multiple invoices. Possible matches need another record to confirm which contract was paid.</p>
        <p>New checkbook entries are checked automatically. New links between donors and suppliers need review. A missing entry can mean the source is incomplete.</p>
        {(area.id === "carson" || area.id === "washoe") && <Freshness runtime={runtime} city={area.id === "carson"} />}
      </div>
    </>}
  </section>;
}
