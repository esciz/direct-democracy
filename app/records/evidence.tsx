import Link from "next/link";
import review from "@/data/seed/nevada-filing-review.json";
import summaries from "@/data/seed/washoe-county-summaries.json";
import { carsonOpenRecords, districtMinutes, IndexReview, registry, registryDetails, swdName, swdFacts, wireFacts, SwdSources } from "./reviewed-sources";
import city from "@/data/seed/carson-draft-minutes.json";
import notes from "@/data/seed/nevada-contributor-notes.json";
import businessRecords from "@/data/seed/nevada-business-evidence.json";
import coverage from "@/data/seed/nevada-records-coverage.json";
import references from "@/data/seed/nevada-meeting-references.json";
import { records, money, type Runtime } from "@/lib/financials/nevada-records";
import { Source } from "./trails";

const cityAgenda = (clip: number) => "https://carsoncity.granicus.com/AgendaViewer.php?view_id=2&clip_id=" + clip;
const countyCalendar = "https://washoe-nv.legistar.com/Calendar.aspx";
const stateCalendar = "https://nvsos.gov/index.aspx?page=1532";
const published = coverage.meetings.filter(m => m.published);
const statements = published.reduce((n, m) => n + (m.statements ?? 0), 0);
const confirmed = city.filter(d => d.final).flatMap(d => d.actions).length;
const provisional = city.filter(d => !d.final).flatMap(d => d.actions).length;
export const minutesIntro = "In the reviewed Carson City votes, signed minutes confirm " + confirmed + " votes. " +
  (provisional ? provisional + (provisional === 1 ? " vote remains" : " votes remain") + " provisional. " : "") + "The Washoe County Commission has " +
  published.length + " sets of published minutes with " + statements + " written vote statements. A single vote may cover several statements. County summaries support parts of seven December decisions. School board votes appear separately.";

function InvestmentCommitteeRecord() {
  const docs = references.washoe.documents;
  return <aside aria-label="Separate Investment Committee record" className="mt-3 space-y-2 border-l-2 border-[color:var(--dd-teal)] pl-3 text-sm leading-6">
    <h3 className="font-semibold text-[color:var(--dd-teal)]">Separate record · Washoe County Investment Committee</h3>
    <p>The committee met at 9 a.m. and adjourned at 9:51. Its records do not confirm that the county commission met. These actions stay outside the commission vote counts.</p>
    <p>Item 4 · Treasurer Justin Taylor moved to revise the investment plan. Chair Clara Andriola seconded. The motion passed with Comptroller Cathy Hill opposed. The minutes give no numeric tally.</p>
    <p>The adopted plan limits a single security’s effective maturity to 10 years. That measure accounts for when the county expects to receive the cash flows. The vote changed investment rules and gives no amount spent.</p>
    <p className="text-[color:var(--dd-muted)]">The posted April minutes still say pending approval. The July 29 draft records unanimous approval under item 3. Checked {references.reviewed}.</p>
    <div className="flex flex-wrap gap-x-3">
      <Source url={docs.agenda.url} label="Committee agenda · Word" />
      <Source url={docs.minutes.url} label="April minutes · Word" />
      <Source url={docs.july.url + "#page=1"} label="July draft · p. 1" />
      <Source url={docs.plan.url + "#page=9"} label="Adopted plan · PDF p. 9" />
      <Source url={docs.plan.url + "#page=25"} label="Definition · PDF p. 25" />
    </div>
  </aside>;
}

export function minutesRows(runtime: Runtime | null) {
  const carson = city.map(d => {
    const state = runtime?.probes.sources?.["carson-" + d.day];
    return {
      title: "Carson City · " + d.day, value: (d.final ? "Signed minutes · " : "Draft minutes · ") + d.actions.length + (d.actions.length === 1 ? " vote" : " votes"),
      meta: d.body + (d.final ? " · Approved " + d.final.approved : " · Attached to " + d.agendaDay + " item " + d.item),
      note: (d.final ? "The signed record confirms the tally and named votes in the draft." : "The draft was submitted for approval. Final minutes remain unverified.") +
        (state === "review" ? " The city archive has a change awaiting review." : ""),
      search: [d.ayes.join(" "), d.absent.join(" "), ...d.actions.flatMap(a => [a.title, ...a.items])].join(" "),
      content: <div className="space-y-3 text-sm leading-6">
        {d.actions.map(a => <div key={a.page} className="border-t border-[color:var(--dd-border)] pt-2">
          <p className="font-semibold">{a.title}</p>
          <p className="text-[color:var(--dd-muted)]">{a.items.join(", ")} · {d.ayes.length}–0 · Moved by {a.mover} · Seconded by {a.second}</p>
          <Source url={(d.final?.source || d.url) + "#page=" + a.page} label={(d.final ? "Official vote table" : "Draft vote table") + " · p. " + a.page} />
        </div>)}
        <p className="text-[color:var(--dd-muted)]">Voting yes on {d.actions.length === 1 ? "this motion" : "all three motions"} · {d.ayes.join(", ")}
          {d.absent.length > 0 && " · Absent " + d.absent.join(", ")}. No abstentions recorded.</p>
      </div>,
      sources: <>
        {d.final && <><Source url={d.final.source + "#page=" + d.final.lastPage} label="Signed approval" />
          <Source url={d.url} label="Earlier draft" /></>}
        <Source url={cityAgenda(d.clip)} label="Original agenda" />
        <Source url={cityAgenda(d.agendaClip)} label={"Approval item " + d.item} />
      </>,
    };
  });
  const calendar = coverage.meetings.map(m => {
    const sameDay = m.date === references.washoe.date && m.status === "No documents";
    const indexed = records.votes.filter(v => v.day === m.date);
    const pending = m.status === "Minutes pending";
    const checked = summaries.notes.filter(n => n.day === m.date);
    const unpaired = coverage.proceedings.filter(a => a.day === m.date).map(a => {
      const file = coverage.agenda.find(f => f.day === m.date && f.file === a.file)!;
      const next = coverage.agenda.find(f => f.event && f.event === a.later);
      return { ...a, file, next };
    });
    const count = m.date === "2026-10-27" ? records.motions.length : indexed.length;
    const note = pending ? "The county’s summary corroborates at least part of " + checked.length + " selected outcomes. On December 18 the meeting file said minutes were unfinished. Recording-based tallies remain provisional."
      : sameDay ? "The commission calendar lists 9–10 a.m. without a location, description or supporting documents. The commission meeting remains unverified."
      : m.statements === null ? "The calendar entry has no linked agenda, minutes or recording. Whether the meeting took place is unverified."
      : m.statements === 0 ? "Workshop minutes are available. The extractor found no standard tally statements."
      : m.date === "2026-11-10" ? "The Lemmon Drive item contains two written actions under one recorded result."
      : m.date === "2026-11-17" ? "One recorded vote covers four written actions, 26-0807 through 26-0810."
      : "The count reflects written tally statements. One statement may cover several agenda items.";
    return {
      title: "Washoe County · " + m.date,
      value: m.statements === null ? m.status : m.statements + (m.statements === 1 ? " written statement" : " written statements"),
      meta: "Board of County Commissioners · " + m.status + (count ? " · " + count + (count === 1 ? " selected vote" : " selected votes") : ""),
      note, search: [sameDay ? "Investment Committee investment plan effective maturity Cathy Hill 1409706" : "",
        ...indexed.map(v => v.subject), ...unpaired.flatMap(a => [a.file.file, a.bill, a.reference, a.subject, a.file.status])].join(" "),
      content: sameDay ? <InvestmentCommitteeRecord /> : unpaired.length > 0 && <details className="text-sm">
        <summary className="cursor-pointer text-[color:var(--dd-blue)]">Files without a separate result ({unpaired.length})</summary>
        <p className="mt-2 text-[color:var(--dd-muted)]">A presentation or first reading may have no vote. An unmatched file gives no evidence of rejection.</p>
        {unpaired.map(a => <div key={a.file.file} className="mt-2 border-t border-[color:var(--dd-border)] pt-1">
          <Source url={a.file.url} label={a.file.item + " · " + a.file.file} />
          {a.reference && <span className="text-[color:var(--dd-muted)]"> · {a.reference}</span>}
          <p>{a.bill && "Bill " + a.bill + " · "}{a.subject}</p>
          {a.next && <Link className="inline-flex min-h-9 items-center font-semibold text-[color:var(--dd-blue)] hover:underline"
            href={"/records?section=motions&q=" + a.next.file}>Later vote · {a.next.day} · item {a.next.item}</Link>}
        </div>)}
      </details>,
      sources: <>{checked.length > 0 && <Source url={summaries.dates[m.date as keyof typeof summaries.dates]} label="County summary" />}<Source url={m.published} label="Minutes" /><Source url={m.recording} label="Recording" />
        <Source url={m.detail || countyCalendar} label={m.detail ? "Meeting file" : "County calendar"} />
        {sameDay && <Source url={references.washoe.calendar} label="Commission calendar entry · ICS" />}
        {count > 0 && <Link className="inline-flex min-h-9 items-center text-sm font-semibold text-[color:var(--dd-blue)] hover:underline"
          href={"/records?section=motions&q=" + m.date}>See votes</Link>}</>,
    };
  });
  return [...carson, ...carsonOpenRecords(runtime), districtMinutes(runtime), ...calendar].sort((a, b) => b.title.slice(-10).localeCompare(a.title.slice(-10)));
}

export function voteEvidence(event: string) {
  const summary = summaries.notes.find(note => note.event === event);
  const record = coverage.votes.find(v => v.event === event)!;
  const files = coverage.agenda.filter(a => a.event === event);
  const refs = [...new Set(record.references)];
  const earlier = coverage.proceedings.find(a => a.later === event);
  const origin = earlier && coverage.meetings.find(m => m.date === earlier.day);
  const filing = earlier && coverage.agenda.find(a => a.file === earlier.file && a.day === earlier.day);
  return {
    panel: record.panel,
    search: [summary?.text, ...refs, earlier?.reference, earlier?.bill, earlier?.file, ...files.flatMap(f => [f.item, f.file]), record.absent].join(" "),
    content: <div className="text-sm leading-6">
      {summary && <div className="my-2 border-l-2 border-[color:var(--dd-teal)] pl-3">
        <p>{summary.text}</p>
        <Source url={summaries.dates[summary.day as keyof typeof summaries.dates]} label="County summary" />
        <p className="text-xs text-[color:var(--dd-muted)]">The full vote record still awaits written minutes.</p>
      </div>}
      {earlier && <div className="border-t border-[color:var(--dd-border)] pt-2">
        <p>{earlier.bill && "Bill " + earlier.bill + " · "}{earlier.subject}</p>
        <div className="flex flex-wrap gap-x-3">
          <Source url={filing?.url} label={"Earlier agenda · " + earlier.day} />
          <Source url={origin?.published} label={"Minutes " + earlier.reference} />
        </div>
      </div>}
      {refs.length > 0 && <p className="text-[color:var(--dd-muted)]">Minutes · {refs.join(", ")}
        {record.references.length > 1 && " · " + record.references.length + " written actions under one result"}
        {record.absent && " · Absent " + record.absent}</p>}
      {files.length > 0 && <details>
        <summary className="cursor-pointer py-1 text-[color:var(--dd-blue)]">Agenda files ({files.length})</summary>
        <div className="flex flex-wrap gap-x-3">{files.map(f => <Source key={f.file} url={f.url} label={f.item + " · " + f.file} />)}</div>
      </details>}
    </div>,
  };
}

const locus = {
  facts: "The Reno-Tahoe Airport Authority identifies Joel Grace as CEO of Locus Development Group. Its biography gives no ownership share. Both spellings on the filings are shown separately.",
  url: "https://www.renoairport.com/airport-authority/board-of-trustees/", label: "Airport authority biography",
};
const companies: Record<string, { facts: string; url: string; label: string }> = {
  "Locus Development Group, LLC": locus,
  "Locus Development Group LLC": locus,
  "NevDex Properties LLC Holding Account": {
    facts: "NevDex Properties names Chad Clemetson as managing partner and Cory Clemetson as a partner. The company page leaves control of the holding account named in this filing unresolved.",
    url: "https://nevdexproperties.com/our-team/", label: "Company partners",
  },
  [swdName]: {
    facts: swdFacts,
    url: review.swd.contributor, label: "State contributor record",
  },
  "Q&D Construction LLC": {
    facts: "Q&D lists Lance Semenko, Jeff Bean, Duane Boreham, Kevin Linderman, Brett Amesbury, Chris Dianda and Mike Dianda as owners. Their shares and dates of ownership remain unclear.",
    url: "https://qdconstruction.com/leaders/", label: "Company leadership",
  },
  "Heinz Ranch Land Company LLC": {
    facts: "Donald A. Pattalock’s company biography identifies him as a member and general manager of Heinz Ranch Land Company. It gives no ownership percentage.",
    url: "https://www.giornicoholdings.com/who-we-are", label: "Member biography",
  },
  "Giornico Holdings and Advisory, LLC": {
    facts: "Giornico identifies Donald A. Pattalock as a managing member and general partner. The full membership remains unverified.",
    url: "https://www.giornicoholdings.com/who-we-are", label: "Company biography",
  },
  "AI Employee Agency, LLC": {
    facts: "The company identifies SimpliCX as its operating name. Its disclosure does not identify the members or their ownership shares.",
    url: "https://www.simplicx.com/legal/privacy/", label: "Company disclosure",
  },
};
const contributorNotes = new Map(notes.notes.map(note => [note.name, note]));
export const companyNoteCount = new Set(records.gifts.map(g => g.name).filter(name =>
  Object.hasOwn(companies, name) || registry.has(name) || contributorNotes.has(name) || businessRecords.some(doc => doc.name === name)
)).size;

export function companyEvidence(name: string, runtime: Runtime | null, receiptDate: string) {
  const details = registryDetails(name, receiptDate);
  const documents = businessRecords.find(r => r.name === name);
  const datedNote = contributorNotes.get(name);
  const source = documents ?? companies[name];
  const status = documents && runtime?.probes.sources?.["business-" + documents.key];
  if (!source && !details && !datedNote) return {};
  return { search: [source?.facts, details?.search, datedNote?.facts, datedNote?.members?.join(" "), name === swdName ? wireFacts : ""].join(" "),
    content: <div className="space-y-2 border-t border-[color:var(--dd-border)] pt-2 text-sm leading-6 text-[color:var(--dd-text)]">
    {source && <p>{source.facts}</p>}
    {details?.content}
    {datedNote && <>
      <p className="text-xs font-semibold uppercase tracking-wide text-[color:var(--dd-teal)]">Possible company match · reviewed {notes.checkedOn}</p>
      <p>{datedNote.facts}</p>
      {datedNote.members && <details>
        <summary className="cursor-pointer text-[color:var(--dd-blue)]">See all {datedNote.members.length} registered managing members</summary>
        <p className="mt-1">{datedNote.members.join(", ")}</p>
      </details>}
    </>}
    {name === swdName && <SwdSources />}
    <p className="text-[color:var(--dd-muted)]">Who authorized this contribution remains unverified.</p>
    {documents && !status && <p className="text-[color:var(--dd-muted)]">This PDF is awaiting its first automated check in a public release.</p>}
    {status === "review" && <p className="text-[color:var(--dd-amber)]">The source document has changed. Review is pending.</p>}
    {status === "unavailable" && <p className="text-[color:var(--dd-amber)]">The latest check could not verify the source document.</p>}
    <div className="flex flex-wrap gap-x-3">
      {source && <Source url={source.url} label={source.label} />}
      {datedNote?.sources.map(s => <Source key={s.url} url={s.url} label={s.label} />)}
      {documents?.sources.map(s => <Source key={s.url} url={s.url} label={s.label} />)}
    </div>
  </div> };
}

const histories = [...new Set(records.reports.map(r => r.candidate))].map(name => {
  const forms = records.reports.filter(r => r.candidate === name);
  const index = coverage.versions.findIndex(v => v.candidate === name);
  const periods = [1, 2, 3].map(n => forms.find(r => r.period.endsWith("(Report " + n + ")")));
  const profile = coverage.profiles.find(p => p.candidate === name);
  return { name, periods, index, profile };
});
const missing = histories.filter(c => c.periods.some(p => !p));
const overlaps = (expenses: boolean) => coverage.schedules.map((s, i) => expenses
  ? s.scheduledExpense + s.smallExpense - records.reports[i].spent
  : s.scheduled + s.small - records.reports[i].raised).filter(v => v > 0);
const total = (values: number[]) => money(values.reduce((a,b) => a + b, 0));

export function FilingCoverage({ runtime }: { runtime: Runtime | null }) {
  const receipts = overlaps(false), expenses = overlaps(true);
  return <div className="dd-tile space-y-2 p-4 text-sm leading-6 text-[color:var(--dd-muted)]">
    <h2 className="font-bold text-[color:var(--dd-text)]">Which filings are covered?</h2>
    <p>{histories.length - missing.length} of {histories.length} histories include all three 2026 quarters through September.
      {missing.map(c => <span key={c.name}> {c.name} has no verified {c.periods.map((r,i) => r ? "" : "Q" + (i + 1)).filter(Boolean).join(", ")} form in this review.</span>)}
      {" "}A gap here does not establish a missed filing.</p>
    <IndexReview runtime={runtime} />
    <p>Nevada lists January 15, 2027 for the fourth-quarter report. <Source url={stateCalendar} label="Filing calendar" /></p>
    <p>{records.reports.filter(r => r.scope === "Washoe").length} forms identify a Washoe office, 14 leave it unspecified and one identifies a Sparks office. Only the selected versions appear below.</p>
    <details>
      <summary className="cursor-pointer py-1 text-[color:var(--dd-blue)]">Quarterly links, amendments and earlier versions</summary>
      <p className="py-2">The links use the latest reviewed form per period. The 2025 annual reports appear separately below. Five earlier versions from the 11 commission indexes are excluded.</p>
      {histories.map((c, i) => {
        const comparison = runtime?.probes.sources?.["secondary-" + i];
        const index = records.indexes[c.index];
        const state = runtime?.probes.sources?.["filing-" + c.index];
        return <div className="border-t border-[color:var(--dd-border)] py-2" key={c.name}>
          <p className="font-semibold text-[color:var(--dd-text)]">{c.name}</p>
          <div className="flex flex-wrap items-center gap-x-4">
            {c.periods.map((r,i) => r ? <Source key={i} label={"Q" + (i+1) + (r.amended ? " amended" : "")} url={r.url} />
              : <span key={i} className="text-[color:var(--dd-amber)]">Q{i+1} unverified</span>)}
            {index && <Source url={index.url} label="State index" />}
            {c.profile && <Link href={"/candidates/" + c.profile.id} prefetch={false}
              className="inline-flex min-h-9 items-center text-sm font-semibold text-[color:var(--dd-blue)] hover:underline">Candidate profile</Link>}
            {index && coverage.versions[c.index].excluded.map((n,i) =>
              <Source key={n} url={index.forms[n]} label={"Earlier version " + (i+1)} />)}
          </div>
          {comparison === "review" && <p className="text-[color:var(--dd-amber)]">The comparison directory has a different report list. Review pending.</p>}
          {comparison === "unavailable" && <p className="text-[color:var(--dd-muted)]">No independent link check available.</p>}
          {state === "review" && <p className="text-[color:var(--dd-amber)]">The index changed. Review pending.</p>}
        </div>;
      })}
    </details>
    <details>
      <summary className="cursor-pointer py-1 text-[color:var(--dd-blue)]">How the schedules compare with the totals</summary>
      <p>On {receipts.length} forms the listed receipts already equal line 8. Adding the nonzero small amounts again would overstate them by {total(receipts)}. The same pattern affects {expenses.length} expense schedules and {total(expenses)}. Elsewhere the small amounts explain the remaining difference. These comparisons span all offices and periods shown.</p>
    </details>
  </div>;
}

export function scheduleEvidence(i: number) {
  const r = records.reports[i], s = coverage.schedules[i];
  function line(label: string, filed: number, listed: number, small: number, n: number) {
    return <div className="pt-2">
      <p className="font-semibold">{label} · {money(filed)} on line {n}</p>
      <p>{money(listed)} itemized · {money(small)} on line {n - 1} for small amounts</p>
      <p className="text-[color:var(--dd-muted)]">{filed !== listed ? "Small amounts explain the " + money(filed - listed) + " difference."
        : small > 0 ? "The schedule already equals the total. Adding the small amounts again would double count them."
        : "The schedule equals the total."}</p>
    </div>;
  }
  const overlap = (s.scheduled === r.raised && s.small > 0) || (s.scheduledExpense === r.spent && s.smallExpense > 0);
  return { search: (overlap ? "overlap " : "") + r.scope, content: <details className="text-sm leading-6 text-[color:var(--dd-muted)]">
    <summary className="cursor-pointer py-1 text-[color:var(--dd-blue)]">Check the schedules{overlap && " · totals already match"}</summary>
    {line("Receipts", r.raised, s.scheduled, s.small, 8)}
    {line("Expenses", r.spent, s.scheduledExpense, s.smallExpense, 12)}
  </details> };
}
