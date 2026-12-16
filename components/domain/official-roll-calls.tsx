"use client";

import { useState } from "react";
import type { BoardAction } from "@/lib/officials/carson-board";

const pageSize = 4;
const dateLabel = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const date = (day: string) => dateLabel.format(new Date(day));
const control = "min-w-0 rounded-lg border border-white/15 bg-slate-950/60 px-3 py-2.5 text-sm text-slate-100";

export function OfficialRollCalls({ actions, surname, archiveUrl }: { actions: BoardAction[]; surname: string; archiveUrl: string }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const meetings = new Set(actions.map(row => row.date));
  const results = actions.filter(row =>
    (!filter || row.role === filter || row.choice === filter) &&
    [row.title, row.item, row.date, date(row.date)].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const options = ["Moved", "Seconded", "Yes", "No", "Abstained"].map(value => ({
    value, count: actions.filter(row => row.role === value || row.choice === value).length,
  }));
  return (
    <section id="official-actions" className="dd-panel-muted min-w-0 scroll-mt-28 rounded-2xl p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold text-slate-50">Public actions</h2>
        <a href={archiveUrl} target="_blank" rel="noreferrer" className="text-sm font-semibold text-cyan-200 hover:underline">City minutes ↗</a>
      </div>
      <p className="mt-2 text-sm leading-6 text-slate-300">
        {actions.length} selected votes from {meetings.size} meetings · {date(actions[actions.length - 1].date)} – {date(actions[0].date)}
      </p>
      <p className="mt-1 text-sm text-slate-400">{surname} made {options[0].count} motions and seconded {options[1].count} in this set.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <input type="search" value={query} placeholder="Find a topic, date or item" aria-label="Search public actions"
          onChange={event => { setQuery(event.target.value); setLimit(pageSize); }} className={control + " w-full flex-[2_1_12rem] placeholder:text-slate-400"} />
        <select value={filter} aria-label="Filter by motion or vote" className={control + " flex-[1_1_9rem]"}
          onChange={event => { setFilter(event.target.value); setLimit(pageSize); }}>
          <option value="">All votes</option>
          {options.filter(row => row.count).map(row => <option key={row.value} value={row.value}>{row.value} ({row.count})</option>)}
        </select>
      </div>
      <div className="mt-1 divide-y divide-white/10">
        {results.slice(0, limit).map(row => (
          <article key={row.id} className="py-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-400"><time dateTime={row.date}>{date(row.date)}</time> · Item {row.item}</span>
              <span className="flex items-center gap-2 font-semibold">
                {row.role && <span className="text-cyan-200">{row.role}</span>}
                <span className={"rounded-full px-2.5 py-1 " + (row.choice === "Yes" ? "bg-emerald-400/10 text-emerald-200" : row.choice === "No" ? "bg-rose-400/10 text-rose-200" : "bg-white/10 text-slate-200")}>
                  {row.choice === "Abstained" ? row.choice : "Voted " + row.choice.toLowerCase()}
                </span>
              </span>
            </div>
            <h3 className="mt-1.5 text-base font-semibold leading-6 text-slate-50">{row.title}</h3>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <span className="text-slate-300">Board · {row.tally}</span>
              <a href={row.source} target="_blank" rel="noreferrer" className="font-medium text-cyan-200 hover:underline">Minutes · p. {row.page} ↗</a>
              <a href={row.agendaUrl} target="_blank" rel="noreferrer" className="font-medium text-cyan-200 hover:underline">Agenda ↗</a>
            </div>
          </article>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3 text-sm">
        <span role="status" className="text-slate-400">{results.length ? Math.min(limit, results.length) + " of " + results.length + " votes" : "No matching votes"}</span>
        {(filter || query) && <button type="button" className="font-semibold text-cyan-200" onClick={() => { setFilter(""); setQuery(""); setLimit(pageSize); }}>Clear filters</button>}
        {results.length > limit && <button type="button" className="rounded-full border border-white/15 px-4 py-2 font-semibold text-slate-100 hover:bg-white/10" onClick={() => setLimit(limit + 10)}>Show more votes</button>}
      </div>
      <details className="mt-4 text-sm leading-6 text-slate-400">
        <summary className="cursor-pointer font-medium text-slate-300">Which votes are included?</summary>
        <p className="mt-2">These are selected motions with a named vote in Carson City Board of Supervisors minutes. Each motion counts once. We omit absences, routine approvals of minutes, bundled consent items and votes where names and totals disagree. This is a partial record.</p>
      </details>
    </section>
  );
}
