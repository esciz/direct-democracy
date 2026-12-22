"use client";

import { useRef, useState } from "react";
import { ArrowUpRight, Camera, Check, ClipboardList, Copy, Download, Files, Landmark, Mail, ReceiptText } from "lucide-react";
import { cameraLaw, choices, isIncident, levels, types, type Kind, type Level, type Office, type startingPoint } from "@/lib/records/request-routes";
import { blank, draftRequest, type Details } from "@/lib/records/request-draft";

const icons = { video: Camera, report: ClipboardList, spending: ReceiptText, meetings: Landmark, email: Mail, other: Files };
const examples: Record<Kind, string> = {
  video: "Traffic stop near the east entrance",
  report: "Type of incident and responding unit",
  spending: "Vendor, project and invoice or check number",
  meetings: "Board, meeting date and agenda item",
  email: "Sender, recipient, topic or search terms",
  other: "Document name, department and identifying details",
};
const muted = "text-sm leading-5 text-[color:var(--dd-muted)]";
const input = "dd-input mt-1 block w-full px-3 py-2 text-base";
const action = "inline-flex min-h-11 items-center gap-2 px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50";
const link = "inline-flex items-center gap-1 font-semibold text-[color:var(--dd-blue)] underline-offset-4 hover:underline";

function option(selected: boolean) {
  return "flex min-h-11 items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm font-semibold hover:border-[var(--dd-blue)] " +
    (selected ? "border-[var(--dd-blue)] bg-[var(--dd-blue-soft)] text-[color:var(--dd-blue)]" : "border-[var(--dd-border)]");
}

function OfficialLink({ url, label }: { url: string; label: string }) {
  return <a href={url} target="_blank" rel="noopener noreferrer" className={link}>
    {label}<ArrowUpRight size={15} aria-hidden /><span className="sr-only"> (opens in a new tab)</span>
  </a>;
}

function Handoff({ office }: { office: Office }) {
  const directory = office.scope === "directory";
  const label = directory ? (office.level === "Federal" ? "Find the agency on FOIA.gov" : "Find the government on USA.gov") : "Official instructions";
  return <section className="dd-panel space-y-3 p-5 text-sm leading-6">
    <p className="dd-kicker">{directory ? "Find the right office" : "Where to file"}</p>
    <h2 className="text-lg font-bold">{office.name}</h2>
    <p>{office.help}</p>
    {office.email && <p className="select-all rounded-lg bg-[var(--dd-blue-soft)] px-3 py-2 font-semibold text-[color:var(--dd-blue)]">{office.email}</p>}
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {office.portal && <a className={"dd-button-primary " + action} href={office.portal} target="_blank" rel="noopener noreferrer">
        Open records portal <ArrowUpRight size={16} aria-hidden /><span className="sr-only"> (opens in a new tab)</span>
      </a>}
      <OfficialLink url={office.source} label={label} />
    </div>
    <p className={muted}>Copy your draft into the agency’s form or your own email. Check fees, add your contact details there and keep the receipt.</p>
  </section>;
}

function saveText(text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.download = "public-records-request.txt";
  a.href = url;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function RequestBuilder({ initial, community }: { initial: ReturnType<typeof startingPoint>; community: string }) {
  const [kind, setKind] = useState<Kind>(initial.kind);
  const [level, setLevel] = useState<Level>(choices("State", initial.kind).some(o => o.id === initial.officeId) ? "State" : "Local");
  const [officeId, setOffice] = useState(initial.officeId);
  const [details, setDetails] = useState<Details>({ ...blank, description: initial.description });
  const [feedback, setFeedback] = useState("");
  const preview = useRef<HTMLDivElement>(null);
  const incident = isIncident(kind);
  const list = choices(level, kind);
  const { office, problems, body } = draftRequest(kind, level, officeId, details);
  const preferred = community === "washoe-county" ? "washoe" : community === "carson-city" ? "carson" : "";
  const ready = !problems.length;
  const example = initial.example && kind === initial.kind && officeId === initial.officeId ? initial.example : examples[kind];

  function update(patch: Partial<Details>) {
    setDetails(current => ({ ...current, ...patch }));
    setFeedback("");
  }
  function changeKind(next: Kind) {
    if (kind === next) return;
    const keepOffice = choices(level, next).some(o => o.id === officeId);
    if (!keepOffice) setOffice("");
    update(isIncident(next) && incident ? { report: false } : { ...blank, agency: keepOffice ? details.agency : "" });
    setKind(next);
  }
  function changeLevel(next: Level) {
    if (level === next) return;
    setLevel(next);
    setOffice(next === "Federal" ? "federal" : "");
    update({ agency: "" });
  }
  async function copy() {
    if (!ready) return;
    try {
      await navigator.clipboard.writeText(body);
      setFeedback("Draft copied. Review it before filing with the agency.");
    } catch {
      const selection = window.getSelection();
      if (preview.current && selection) {
        const range = document.createRange();
        range.selectNodeContents(preview.current);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      setFeedback("Use your device’s Copy command on the draft or download the text file.");
    }
  }
  function field(key: "agency" | "date" | "through" | "time" | "reference" | "location" | "officer", label: string, hint?: string) {
    return <label className="block text-sm font-semibold">{label}
      <input autoComplete="off" className={input} type={key === "date" || key === "through" ? "date" : "text"}
        maxLength={180} value={details[key]} placeholder={hint} onChange={e => update({ [key]: e.target.value })} />
    </label>;
  }

  return <div className="grid items-start gap-5 lg:grid-cols-[1.1fr_1fr]">
    <div className="dd-panel space-y-6 p-5 sm:p-6">
      <fieldset>
        <legend className="mb-3 text-lg font-bold">1. What do you need?</legend>
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(types) as Kind[]).map(id => {
            const Icon = icons[id];
            return <button type="button" key={id} aria-pressed={kind === id} className={option(kind === id)} onClick={() => changeKind(id)}>
              <Icon size={18} aria-hidden className="shrink-0" />{types[id]}
            </button>;
          })}
        </div>
      </fieldset>
      <fieldset className="space-y-3">
        <legend className="text-lg font-bold">2. Who holds the records?</legend>
        <p className={muted}>{incident ? "Choose the agency that responded. If several were involved, prepare a request for each." : "Choose the office that created or keeps the records."}</p>
        <div className="grid grid-cols-3 gap-2">
          {levels.map(l => <button key={l} type="button" className={option(level === l) + " justify-center"} aria-pressed={level === l} onClick={() => changeLevel(l)}>{l}</button>)}
        </div>
        {level !== "Federal" && <label className="block text-sm font-semibold">Agency
          <select className={input} value={officeId} onChange={e => { setOffice(e.target.value); update({ agency: "" }); }}>
            <option value="">Choose an agency</option>
            <optgroup label="Nevada">
              {list.filter(o => o.scope !== "directory").sort((a,b) => Number(b.id.startsWith(preferred)) - Number(a.id.startsWith(preferred)))
                .map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
            </optgroup>
            {list.filter(o => o.scope === "directory").map(o => <option key={o.id} value={o.id}>{o.name} · Any state</option>)}
          </select>
        </label>}
        {office?.scope === "directory" && <>
          {field("agency", level === "Federal" ? "Federal agency or component" : "Agency name and state",
            level === "Federal" ? "e.g. National Park Service" : level === "Local" ? "e.g. Boise Police Department, Idaho" : "e.g. Oregon State Police")}
          <div className="text-sm"><OfficialLink url={office.source} label={level === "Federal" ? "Look up the agency on FOIA.gov" : "Find the official website on USA.gov"} /></div>
        </>}
        {kind === "video" && <div className="rounded-xl bg-[var(--dd-blue-soft)] p-3 text-sm leading-5">
          {office?.state === "NV" && office.scope === "police" ? <>
            {office.id === "nv-dps" ? "For Highway Patrol footage, request" : "Request"} one incident at a time. Ask promptly. Nevada requires at least 15 days of retention. If confidential details can’t be redacted, you may need to view footage on site.{" "}
            <OfficialLink url={cameraLaw} label="Nevada law" />
          </> : "Ask promptly about one incident. Retention, fees and access rules vary by agency."}
        </div>}
      </fieldset>
      <fieldset className="space-y-3">
        <legend className="text-lg font-bold">3. {incident ? "Identify one incident" : "Describe the records"}</legend>
        <p className={muted}>{incident && "Use a case number or give the date, place and approximate time or description. "}Leave out unnecessary personal details. Your request could become public.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {field("date", incident ? "Incident date" : "From (optional)")}
          {incident ? field("time", "Local time window", "Around 3–3:30 pm") : field("through", "Through (optional)")}
        </div>
        {incident && <>
          {field("location", "Location", "Intersection or landmark and city")}
          <div className="grid gap-3 sm:grid-cols-2">
            {field("reference", "Case number, if known")}
            {field("officer", "Officer or unit, if known")}
          </div>
        </>}
        <label className="block text-sm font-semibold">{incident ? "Brief description" : "Which records?"}
          <textarea autoComplete="off" spellCheck={false} className={input} rows={3} maxLength={2500} placeholder={example}
            value={details.description} onChange={e => update({ description: e.target.value })} />
        </label>
        {incident && <div>
          {kind === "video" && <label className="flex min-h-10 items-center gap-2 text-sm">
            <input type="checkbox" className="size-4" checked={details.report} onChange={e => update({ report: e.target.checked })} />Include the incident report
          </label>}
          <label className="flex min-h-10 items-center gap-2 text-sm">
            <input type="checkbox" className="size-4" checked={details.dashcam} onChange={e => update({ dashcam: e.target.checked })} />Include dash camera footage
          </label>
        </div>}
      </fieldset>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className={"dd-button-secondary " + action} onClick={() => update(blank)}>Clear details</button>
        <a className={link + " min-h-11 text-sm lg:hidden"} href="#draft">Review draft ↓</a>
      </div>
    </div>
    <aside className="space-y-4">
      <section className="dd-panel scroll-mt-24 space-y-4 p-5 sm:p-6" id="draft" tabIndex={-1}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-bold tracking-tight">Your draft</h2>
          <span className={(ready ? "dd-chip-accent" : "dd-chip") + " inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs"}>
            {ready && <Check size={14} aria-hidden />}{ready ? "Ready to review" : "In progress"}
          </span>
        </div>
        <div aria-live="polite" className={muted}>{problems.map(problem => <p key={problem}>{problem}</p>)}</div>
        <div ref={preview} className="dd-panel-muted whitespace-pre-wrap p-4 text-sm leading-[1.55]" dir="auto">{body}</div>
        <div className="flex flex-wrap gap-2">
          <button className={"dd-button-primary " + action} disabled={!ready} type="button" onClick={copy}><Copy size={16} aria-hidden />Copy draft</button>
          <button className={"dd-button-secondary " + action} disabled={!ready} type="button" onClick={() => saveText(body)}><Download size={16} aria-hidden />Download .txt</button>
        </div>
        <p role="status" className={muted}>{feedback || "We don’t save or send your request. Save a copy before leaving."}</p>
      </section>
      {office && <Handoff office={office} />}
    </aside>
  </div>;
}
