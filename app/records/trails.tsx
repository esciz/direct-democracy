import { ExternalLink } from "lucide-react";
import { checkbooks, compare, money, records, sum, type Runtime } from "@/lib/financials/nevada-records";

export function Source({ url, label }: { url?: string; label: string }) {
  return url?.startsWith("https://") ? <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-9 max-w-full items-center gap-1 text-sm font-semibold text-[color:var(--dd-blue)] underline-offset-4 hover:underline">
    {label}<ExternalLink size={13} aria-hidden />
  </a> : null;
}

export function Freshness({ runtime, city = false }: { runtime: Runtime | null; city?: boolean }) {
  const ledger = runtime?.[city ? "carson" : "washoe"];
  const data = ledger?.data;
  const stale = data && (Date.now() - Date.parse(data.latest) > 15 * 86400000 ||
    Date.now() - Date.parse(data.checkedAt) > 2 * 86400000);
  return <div className="flex flex-wrap items-center gap-x-3 text-sm text-[color:var(--dd-muted)]">
    <Source url={city ? checkbooks.carson : checkbooks.washoe} label={city ? "City checkbook (CSV)" : "County checkbook (CSV)"} />
    {data ? <span>{ledger?.status === "replayed" ? "Saved copy from" : "Last verified"} {data.checkedAt.slice(0, 10)} · Latest posting in file {data.latest}</span>
      : <span>Showing the reviewed snapshot. No verified refresh available.</span>}
    {ledger?.status === "held" && <span className="text-[color:var(--dd-amber)]">Latest check failed. Prior figures retained.</span>}
    {stale && <span className="text-[color:var(--dd-amber)]">Coverage is stale. Later activity may be missing.</span>}
  </div>;
}

export function Watch({ runtime, category }: { runtime: Runtime | null; category: "roles" | "filing" | "minutes" | "carson" | "business" }) {
  const watch = runtime?.probes;
  const entries = Object.entries(watch?.sources ?? {}).filter(([id]) => category === "minutes"
    ? /^\d{4}-/.test(id) : category === "business" ? id.startsWith("business-") : category === "carson" ? id.startsWith("carson-") : category === "filing" ? id.startsWith("filing-") : /^(snc|lepori|plenium)-/.test(id));
  if (!entries.length) return null;
  const label = { business: "Company evidence PDFs", roles: "Business documents", filing: "Automated state index checks", minutes: "Washoe pending minutes", carson: "Carson City agendas, minutes and attachments" }[category];
  const pending = entries.filter(([,status]) => status === "review").length;
  const incomplete = entries.filter(([,status]) => status === "unavailable" || status === "deferred").length;
  return <p className="text-xs leading-5 text-[color:var(--dd-muted)]">{label} · Check attempted {watch?.attemptedAt?.slice(0,10)}
    {pending > 0 && <span className="text-[color:var(--dd-amber)]"> · {pending} awaiting review</span>}
    {incomplete > 0 && <span className="text-[color:var(--dd-amber)]"> · {incomplete} of {entries.length} unverified</span>}
    {!incomplete && !pending && " · " + entries.length + " unchanged"}</p>;
}

export function trails(runtime: Runtime | null) {
  return records.trails.map(t => {
    const receipts = t.receipts.filter(g => g.exact);
    const rows = t.actions.map(action => ({ action, ...compare(action, runtime) }));
    return {
      title: t.company,
      value: money(sum(receipts)) + " reported under this name",
      meta: receipts.length + " exact-name " + (receipts.length === 1 ? "entry" : "entries") + " · " +
        rows.length + (rows.length === 1 ? " board action" : " board actions"),
      note: t.roles.map(role => role.text).join(" "),
      search: [t.po, ...t.receipts.flatMap(g => [g.name, records.reports[g.report].candidate, g.date]),
        ...rows.flatMap(({action:a, docs}) => [a.ref, a.title, a.day, a.vendor, a.mover, a.seconder, ...a.codes, ...docs])].join(" "),
      content: <div className="space-y-5 text-sm leading-6">
        <section>
          <h3 className="font-bold text-[color:var(--dd-text)]">Campaign filings</h3>
          {t.receipts.map(g => {
            const report = records.reports[g.report];
            return <div key={[g.report, g.row, g.entry].join("-")} className="flex flex-wrap items-center justify-between gap-x-3 border-b border-[color:var(--dd-border)] py-1">
              <div><span className="font-semibold text-[color:var(--dd-text)]">{report.candidate} · {money(g.cents)}</span>
                <span className="text-[color:var(--dd-muted)]"> · {g.type} · {g.date}</span>
                {!g.exact && <p className="text-[color:var(--dd-amber)]">Filed as “{g.name}”. Excluded from the exact-name total.</p>}</div>
              <Source url={report.url} label={"State filing · row " + g.row + ", entry " + g.entry} />
            </div>;
          })}
        </section>
        <section>
          <h3 className="font-bold text-[color:var(--dd-text)]">What the business records establish</h3>
          {t.roles.map(r => <div className="mt-2" key={r.id}>
            <p className="text-[color:var(--dd-muted)]">{r.text}</p>
            <Source url={r.url} label={r.date + " · page " + r.page} />
            {runtime?.probes.sources?.[r.id] === "review" && <span className="text-[color:var(--dd-amber)]"> · Source changed since review</span>}
          </div>)}
        </section>
        <section>
          <h3 className="font-bold text-[color:var(--dd-text)]">Board decisions and possible spending</h3>
          {rows.map(({ action:a, total, docs, detail, additional, lines }) => <div key={a.ref} className="dd-panel-muted mt-3 space-y-3 rounded-2xl p-3 sm:p-4">
            <div><h4 className="font-semibold text-[color:var(--dd-text)]">{a.title}</h4>
              <p className="text-[color:var(--dd-muted)]">{a.day} · {a.ref} · Passed {a.tally}{a.mover && " · Moved by " + a.mover + " · Seconded by " + a.seconder}</p></div>
            <dl className="grid gap-3 sm:grid-cols-2">
              <div><dt className="text-[color:var(--dd-muted)]">{a.kind}</dt><dd className="text-lg font-bold tabular-nums">{money(a.amount)}</dd></div>
              <div><dt className="text-[color:var(--dd-muted)]">Later checkbook postings</dt><dd className="text-lg font-bold tabular-nums">{money(total)}</dd></div>
            </dl>
            <p className="text-[color:var(--dd-amber)]">{detail}</p>
            <p className="text-[color:var(--dd-muted)]">{a.note}</p>
            <p className="text-[color:var(--dd-muted)]">Payment against this specific approval remains unconfirmed.</p>
            <details>
              <summary className="cursor-pointer font-semibold text-[color:var(--dd-blue)]">{docs.length} documents · {lines.length} accounting lines{additional ? " · " + additional + " new" : ""}</summary>
              <p className="mt-2 break-words text-xs text-[color:var(--dd-muted)]">Vendor {a.vendor} · Account {a.account} · {a.codes.join(", ")}</p>
              <ol className="mt-2 divide-y divide-[color:var(--dd-border)] tabular-nums">
                {lines.map((l, i) => <li className="flex flex-wrap justify-between gap-x-2 py-1" key={i}>
                  <span>{l.day} · {l.doc}</span><span>{money(l.cents)}</span></li>)}
              </ol>
              <Source url={checkbooks.washoe} label="County checkbook (CSV)" />
            </details>
            <div className="flex flex-wrap gap-x-4"><Source url={a.minutes} label="Minutes" />
              {a.sources.map(s => <Source key={s.url} {...s} />)}</div>
          </div>)}
          <Source url={t.contract} label={t.contractTitle + (t.po ? " · PO " + t.po : " · Contract")} />
        </section>
      </div>,
      sources: null,
    };
  });
}
