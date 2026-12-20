import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowUpRight, CalendarCheck, CircleHelp, FileText, Landmark, ListChecks } from "lucide-react";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { AccountabilityTabs } from "../records/accountability-tabs";
import { EvidenceHistory } from "@/components/domain/evidence-history";
import { SharePublicLink } from "@/components/domain/share-public-link";
import { directory, historyUrl, profileUrl, tracked, type HistoryPerson } from "@/lib/credibility/directory";
import { commitments } from "@/lib/credibility/commitments";
import { officeRecords } from "@/lib/credibility/records";
import { compare, asEvent, states, type Event, type Comparison } from "@/lib/credibility/compare";
import { figureStatements } from "@/lib/statements/public-figures";
import { civicEventDay } from "@/lib/events/lifecycle";

export const dynamic = "force-dynamic";
export const metadata = { title:"Credibility history | Direct Democracy" };
const muted = "text-sm leading-6 text-[var(--dd-muted)]";
const link = "text-sm font-bold text-[var(--dd-blue)] hover:underline";
const alt = "dd-button-secondary inline-flex min-h-11 items-center justify-center gap-2 px-4 py-2 text-sm";
const input = "dd-input mt-1.5 block w-full min-w-0 px-3 py-2.5 text-base";
const date = (value:string) => new Date(value + "T12:00Z").toLocaleDateString("en-US",{dateStyle:"medium",timeZone:"UTC"});

type Query = { person?: string; state?: string; communityId?: string; page?: string; claim?: string };
const areas = { "carson-city":"Carson City", "washoe-county":"Washoe County", "nevada":"Nevada" };
const compareUrl = (id:string) => "/credibility?claim=" + encodeURIComponent(id);

async function snapshotDay() {
  try {
    const marker = JSON.parse(await readFile(join(process.cwd(),"data/generated/civic-data-release.json"),"utf8"));
    return /^\d{4}-\d\d-\d\dT/.test(marker.createdAt) ? civicEventDay(marker.createdAt) : null;
  } catch { return null; }
}

function RecordLine({ event }: { event:Event }) {
  const row = event.record;
  const label = row ? [row.role, row.vote ? "Voted " + row.vote : "Individual vote unknown"].filter(Boolean).join(" · ") : event.kind;
  return <li className="relative min-w-0 space-y-1 pl-5">
    <span aria-hidden className="absolute -left-[6px] top-1.5 size-3 rounded-full border-2 border-[var(--dd-panel)] bg-[var(--dd-blue)]" />
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
      <time className="font-semibold tabular-nums text-[var(--dd-muted)]" dateTime={event.date}>{date(event.date)}</time>
      <strong className="text-[var(--dd-blue)]">{label}</strong>
      {event.automatic && <span className="dd-chip rounded-full px-2 py-1 text-xs">Topic match · unreviewed</span>}
    </div>
    <p className="font-semibold leading-6">{event.title}</p>
    <p className={muted}>{event.detail}</p>
    <div className="flex flex-wrap gap-x-5">
      <a className={link + " inline-flex min-h-8 items-center gap-1"} href={event.source} target="_blank" rel="noopener noreferrer">
        {row || event.kind === "Roll call" ? "Minutes" : "Source"} <ArrowUpRight aria-hidden size={14}/>
      </a>
      {row?.agendaUrl && <a className={link + " inline-flex min-h-8 items-center"} href={row.agendaUrl} target="_blank" rel="noopener noreferrer">Agenda ↗</a>}
    </div>
  </li>;
}

function Claim({ comparison, expanded }: { comparison:Comparison; expanded:boolean }) {
  const { claim:c, status, note, events } = comparison;
  const person = directory.find(p => p.id === c.official.id)!;
  const positive = status === "met" || status === "action";
  const tint = positive ? "bg-[var(--dd-teal-soft)] text-[var(--dd-teal)]" :
    ["mixed","review","opposed"].includes(status) ? "dd-chip-warning" : "dd-chip";
  const automatic = events.filter(e => e.automatic).length;
  return <article id={c.id} data-comparison={status} className="dd-panel scroll-mt-28 p-5 sm:p-7">
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <Link href={historyUrl(person)} className={link + " inline-flex items-center gap-2"}>
        <Landmark size={16} aria-hidden/>{person.name} <span className="font-normal text-[var(--dd-muted)]">· {c.official.jurisdictionName}</span>
      </Link>
      <span className={tint + " inline-flex rounded-full px-3 py-1.5 text-xs font-bold"}>{states[status]}</span>
    </div>
    <h3 className="mt-3 text-xl font-bold tracking-tight sm:text-2xl"><Link href={compareUrl(c.id)} className="hover:underline">{c.title}</Link></h3>
    <div className="mt-5 grid gap-4 md:grid-cols-2 md:gap-6">
      <div className="space-y-2">
        <p className="dd-kicker">Campaign {c.type.toLowerCase()} · <time dateTime={c.date}>{date(c.date)}</time></p>
        <p className="leading-7">{c.text}</p>
        <p className={muted}>{c.period}</p>
        <a className={link + " inline-flex min-h-8 items-center gap-1"} href={c.source} rel="noopener noreferrer" target="_blank">
          {c.publisher} <ArrowUpRight size={15} aria-hidden className="shrink-0" />
        </a>
      </div>
      <div className="dd-panel-muted space-y-2 p-4">
        <p className="dd-kicker">What followed</p>
        <p className="text-sm leading-6 text-[var(--dd-secondary)]">{note}</p>
        {c.id === "west-hills" && <Link className={link} href="/accountability?view=timeline&communityId=washoe-county&case=plenium">Trace the contract and payments →</Link>}
        {c.id === "tennis" && <a className={link} target="_blank" rel="noopener noreferrer" href="https://www.carsonnow.org/06/25/2023/great-news-all-eight-courts-centennial-park-be-reconstructed">Earlier project plans ↗</a>}
      </div>
    </div>
    {events.length > 0 ? <details open={expanded} className="mt-4 border-t border-[var(--dd-border)] pt-4">
      <summary className="cursor-pointer text-sm font-bold text-[var(--dd-blue)]">
        {events.length} {events.length === 1 ? "record" : "records"} · Latest {date(comparison.last)}{automatic > 0 && " · " + automatic + " awaiting review"}
      </summary>
      <ol className="ml-1.5 mt-5 space-y-5 border-l border-[var(--dd-control-border)]">
        {events.map((event,i) => <RecordLine event={event} key={i}/>)}
      </ol>
      {c.id === "west-hills" && <div className="flex flex-wrap gap-x-4"><a href="https://washoelife.washoecounty.gov/washoe-county/top-headlines-from-the-board-of-county-commissioners-meeting-20-22/" target="_blank" rel="noopener noreferrer" className={link + " ml-6 mt-3 inline-block"}>County summary of the construction agreement ↗</a>
        <a className={link + " ml-6 mt-3 inline-block"} target="_blank" rel="noopener noreferrer" href="https://washoe-nv.granicus.com/MediaPlayer.php?view_id=6&clip_id=4948&starttime=7177">Meeting video · item 12 ↗</a></div>}
    </details> : <p className={muted + " mt-4"}>No matching action in the records checked. Coverage is partial.</p>}
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
      {expanded ? <SharePublicLink path={compareUrl(c.id)} label="Copy comparison link" /> :
        <Link className={link} href={compareUrl(c.id)}>Open comparison →</Link>}
      <Link href={historyUrl(person)} className={link}>Full history →</Link>
    </div>
  </article>;
}

function Chooser({ person, state, area }: { person?:HistoryPerson; state:string; area:string }) {
  const groups = ["Tracked commitments","Other local officials","Candidate statements"];
  return <form action="/credibility#history" className="mt-3 grid min-w-0 items-end gap-3 pb-1 text-sm font-semibold sm:grid-cols-2 md:grid-cols-[1fr_1.6fr_1.2fr_auto]">
    <label className="min-w-0">Jurisdiction
      <select name="communityId" className={input} defaultValue={area}>
        <option value="">All jurisdictions</option>
        {Object.entries(areas).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
    <label className="min-w-0">Person
      <select name="person" className={input} defaultValue={person?.id ?? ""}>
        <option value="">All people</option>
        {groups.map((group,i) => <optgroup label={group} key={group}>
          {directory.filter(p => i === (tracked(p.id).length ? 0 : p.office ? 1 : 2)).map(p =>
            <option key={p.id} value={p.id}>{p.name}</option>)}
        </optgroup>)}
      </select>
    </label>
    <label className="min-w-0">Evidence
      <select name="state" className={input} defaultValue={state}>
        <option value="">All comparisons</option>
        {Object.entries(states).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
      </select>
    </label>
    <button className="dd-button-primary min-h-11 px-5 py-2 text-sm">View history</button>
  </form>;
}

function MoreActions({ person, page }: { person:HistoryPerson; page?:string }) {
  if (!person.office) return null;
  const records = officeRecords(person.office);
  if (!records.length) return null;
  const pages = Math.ceil(records.length / 8);
  const current = Math.max(1, Math.min(pages,Math.floor(Number(page)) || 1));
  const url = (n:number) => historyUrl(person) + "&page=" + n + "#actions";
  return <section id="actions" className="dd-panel scroll-mt-28 p-5 sm:p-7">
    <h2 className="text-xl font-bold">Votes and motions on record · {records.length}</h2>
    <p className={muted + " mt-2"}>These are the individual records we can attribute to {person.name}. Many address other issues. A motion or a second alone leaves the vote unknown.</p>
    <ol className="ml-1.5 mt-6 space-y-5 border-l border-[var(--dd-control-border)]">
      {records.slice((current-1)*8,current*8).map(r => <RecordLine key={r.id} event={asEvent(r)}/>)}
    </ol>
    {pages > 1 && <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
      {current > 1 && <Link className={alt} href={url(current-1)}>Newer records</Link>}
      <p className={muted}>Page {current} of {pages}</p>
      {current < pages && <Link className={alt} href={url(current+1)}>Older records</Link>}
    </div>}
  </section>;
}

export default async function HistoryPage({searchParams}:{searchParams:Promise<Query>}) {
  const q = await searchParams;
  const selected = q.claim && commitments.find(c => c.id === q.claim);
  const id = selected ? selected.official.id : q.person;
  const person = directory.find(p => p.id === id);
  if ((q.claim && !selected) || (id && !person)) notFound();
  const state = typeof q.state === "string" && Object.hasOwn(states,q.state) && !selected ? q.state : "";
  const area = !selected && typeof q.communityId === "string" && Object.hasOwn(areas,q.communityId) ? q.communityId : "";
  const jurisdiction = areas[area as keyof typeof areas];
  const today = civicEventDay(new Date())!;
  const [day, statements] = await Promise.all([snapshotDay(),
    person && !selected ? figureStatements(person.kind,person.id) : Promise.resolve([])]);
  const available = commitments.filter(c => (!selected || selected.id === c.id) &&
    (!person || person.id === c.official.id) && (!jurisdiction || c.official.jurisdictionName === jurisdiction))
    .map(c => {
      const p = directory.find(d => d.id === c.official.id)?.office;
      return compare(c,p,p ? officeRecords(p) : [],today);
    });
  const histories = available.filter(c => !state || c.status === state);
  const filterPath = (next:string) => "/credibility?" + new URLSearchParams({
    ...(person ? {person:person.id}:{}), ...(area ? {communityId:area}:{}), ...(next ? {state:next}:{}),
  }) + "#history";
  const reset = <Link href="/credibility" className={link}>All comparisons →</Link>;
  const hasRecords = person?.office && officeRecords(person.office).length > 0;
  return <div className="mx-auto max-w-5xl space-y-5 pb-12 [overflow-wrap:anywhere]">
    <AccountabilityTabs view="promises" communityId={area === "nevada" ? undefined : area} />
    <section id="history" className="scroll-mt-28 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {person && <p className="dd-kicker">{person.role}</p>}
          <h2 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">{person ? person.name : "Credibility history"}</h2>
        </div>
        {person ? <div className="flex flex-wrap items-center gap-4">
          <Link href={profileUrl(person)} className={link}>View profile →</Link>
          {person.other && <Link href={"/candidates/" + person.other} className={link}>Candidate profile →</Link>}
          {reset}
        </div> : <Link href="/statements" className={alt}><ListChecks size={17} aria-hidden /> Statement checks</Link>}
      </div>
      {!selected && <>
        <p className="max-w-3xl leading-7 text-[var(--dd-secondary)]">{person ? "Credibility history · " : ""}Compare campaign promises with votes, actions and results. Open each record to see the source.</p>
        <details className="dd-panel px-4 py-3">
          <summary className={link + " cursor-pointer leading-6"}>Filter by person, jurisdiction or evidence{jurisdiction && " · " + jurisdiction}{state && " · " + states[state as keyof typeof states]}</summary>
          <Chooser person={person} area={area} state={state} />
        </details>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <strong className="inline-flex items-center gap-2"><CalendarCheck size={18} aria-hidden/>{histories.length} {histories.length === 1 ? "comparison" : "comparisons"}</strong>
          {!person && Object.entries(states).map(([id,label]) => {
            const count = available.filter(c => c.status === id).length;
            return count ? <Link key={id} href={filterPath(state === id ? "" : id)} aria-current={state===id ? "page" : undefined}
              className={"rounded-full px-3 py-2 text-xs font-semibold hover:underline " + (state===id ? "dd-button-primary" : "dd-chip")}>{count} · {label}</Link> : null;
          })}
          {statements.length > 0 && <Link className={link} href="#evidence">{statements.length} statements ↓</Link>}
          {hasRecords && <Link className={link} href="#actions">Votes and motions ↓</Link>}
          {!person && (area || state) && reset}
          {person && <SharePublicLink path={historyUrl(person)} label="Copy history link" />}
        </div>
      </>}
      <details className="dd-panel-muted px-4 py-3 text-sm leading-6">
        <summary className="cursor-pointer font-semibold"><CircleHelp size={16} className="mr-2 inline" aria-hidden/>How we compare the records{day && <span className="font-normal text-[var(--dd-muted)]"> · Data release {date(day)}</span>}</summary>
        <div className="mt-3 max-w-3xl space-y-2 text-[var(--dd-secondary)]">
          <p>We summarize dated sources and distinguish specific promises from broad priorities. The campaign date is the source date. Reviews cover selected records and can span more than one term when labeled.</p>
          <p>New public meeting records update automatically. We match the person, seat, dates and topic. A topic match provides context only. A reviewer checks the actual motion before we describe support or opposition.</p>
          <p>“Promised step taken” requires documentation of that step. An approved budget alone cannot prove a payment or result. Missing records and conflicting sources leave questions open. Member ratings are separate from the official record.</p>
        </div>
      </details>
    </section>
    {!histories.length && <div className="dd-panel space-y-3 p-5">
      <h3 className="text-lg font-semibold">{area || state ? "No comparisons match these filters." : "No reviewed promise and action pair yet."}</h3>
      <p className={muted}>A general position or a vote from another office is insufficient to assess a campaign promise. Gaps in coverage carry no penalty.</p>
      {person && (area || state) && <Link className={link} href={historyUrl(person)}>Clear filters for {person.name}</Link>}
    </div>}
    {histories.map((c,i) => <Claim key={c.claim.id} comparison={c} expanded={!!selected || i===0} />)}
    {person && !selected && statements.length > 0 && <section className="scroll-mt-28 space-y-3" id="evidence">
      <h2 className="flex items-center gap-2 text-xl font-bold"><FileText size={20} aria-hidden /> Statement history</h2>
      <p className={muted}>These are sourced summaries. Member ratings assess the wording of each one. The totals reflect current evidence, including revisions and withdrawals.</p>
      <EvidenceHistory items={statements.sort((a,b)=>(b.date ?? "").localeCompare(a.date ?? "")).map(s=>({statement:s,date:s.date}))} />
    </section>}
    {person && !selected && <MoreActions person={person} page={q.page}/>}
  </div>;
}
