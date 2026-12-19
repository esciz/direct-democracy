import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, ChevronLeft, Download, FileText, Plug, ShieldCheck } from "lucide-react";

import { getRecord, coverage } from "@/lib/ai/records";
import { paths, site } from "@/lib/ai/site";
import { CopyEndpoint } from "./copy-endpoint";

export const metadata: Metadata = {
  title: "Research with AI | Direct Democracy",
  description: "Connect an assistant to public civic records. Compare decisions with payments and open the evidence behind each timeline.",
  alternates: { canonical: site + paths.guide },
  robots: { index: true, follow: true },
};

const resources = [
  ["Site overview", "llms.txt", paths.overview],
  ["Live coverage", "JSON guide", paths.siteGuide],
  ["Agentic Resource Discovery", "ARD", paths.ard],
  ["Agent skills", "Skill index", paths.skills],
  ["Public records API", "OpenAPI", paths.schema],
  ["Server details", "MCP card", paths.serverCard],
];
const examples = [
  ["carson:lumos", "What did Carson City approve for Carmine Street, and how much did it pay?"],
  ["washoe:plenium", "What do the Washoe records show about Plenium Builders and campaign funding?"],
];
const detail = "text-sm leading-6 text-[var(--dd-muted)]";

export default function AiGuidePage() {
  const areas = coverage();
  return (
    <div className="mx-auto max-w-5xl space-y-6 py-6 sm:space-y-8 sm:py-9">
      <div>
        <Link href="/explore" className="mb-5 inline-flex items-center gap-1 text-sm font-semibold text-[var(--dd-blue)]">
          <ChevronLeft size={16} aria-hidden /> Explore
        </Link>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Research with AI</h1>
        <p className="mt-3 max-w-3xl leading-7 text-[var(--dd-secondary)]">
          Ask your assistant to trace a public decision from the board vote to the checkbook.
          Open the sources yourself and see which questions are still unanswered.
        </p>
      </div>
      <section className="dd-panel overflow-hidden" aria-labelledby="connect">
        <div className="grid items-start gap-6 p-5 sm:p-7 md:grid-cols-[1.45fr_1fr]">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-lg font-bold" id="connect">
              <Plug size={20} aria-hidden className="text-[var(--dd-blue)]" /> Connect with MCP
            </h2>
            <p className={detail + " mt-2"}>In an assistant that supports remote MCP servers, add this URL and select Streamable HTTP. No API key is needed.</p>
            <CopyEndpoint url={site + paths.mcp} />
          </div>
          <div className="border-t border-[var(--dd-border)] pt-5 md:border-l md:border-t-0 md:pl-6 md:pt-0">
            <h2 className="text-lg font-bold">Use the research plugin</h2>
            <p className={detail + " mt-2"}>Import the ZIP in a compatible client to add the server and a guide to reading the evidence.</p>
            <div className="mt-4 flex flex-wrap items-center gap-3 text-sm font-semibold">
              <a href={paths.plugin} download className="dd-button-secondary inline-flex items-center gap-2 px-3"><Download size={16} aria-hidden /> Download ZIP</a>
              <a className="text-[var(--dd-blue)] hover:underline" href={paths.skill}>Read the skill</a>
            </div>
          </div>
        </div>
        <p className="flex items-start gap-2 bg-[var(--dd-teal-soft)] px-5 py-3 text-sm leading-6 text-[var(--dd-teal)] sm:px-7">
          <ShieldCheck className="mt-0.5 shrink-0" size={19} aria-hidden />
          Read-only access to public records. The tools can’t see your account, cast votes or send messages. Use public search terms only.
        </p>
      </section>
      <section aria-labelledby="examples">
        <h2 className="text-xl font-bold" id="examples">Try a question</h2>
        <p className={detail + " mt-1"}>Search covers reviewed timelines. {areas.map(area => area.name + " (" + area.count + ")").join(" · ")}. A filing or a shared name alone cannot establish influence.</p>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {examples.map(([id, question]) => {
            const record = getRecord(id);
            if (!record) return null;
            return (
              <article key={id} className="dd-panel flex flex-col p-5 sm:p-6">
                <p className="dd-kicker">{record.jurisdictionName}</p>
                <h3 className="mt-2 text-lg font-bold leading-snug">{question}</h3>
                <p className="mt-3 text-sm leading-6 text-[var(--dd-secondary)]">{record.summary}</p>
                {record.gaps[0] && <p className={detail + " mb-5 mt-3"}><strong>Still open</strong> · {record.gaps[0]}</p>}
                <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-[var(--dd-border)] pt-4 text-sm font-semibold text-[var(--dd-blue)]">
                  <Link href={record.url.slice(site.length)} className="inline-flex items-center gap-1 hover:underline">See {record.eventCount} events <ArrowRight size={16} aria-hidden /></Link>
                  <a href={paths.records + "/" + encodeURIComponent(record.id)} className="inline-flex items-center gap-1 hover:underline"><FileText size={15} aria-hidden /> View JSON</a>
                </div>
              </article>
            );
          })}
        </div>
      </section>
      <section aria-labelledby="interfaces">
        <h2 className="text-xl font-bold" id="interfaces">For developers</h2>
        <p className={detail + " mt-1"}>Start with <code>get_site_guide</code>, find a case with <code>search_records</code>, then pass its ID to <code>get_record</code> for events and citations.</p>
        <div className="dd-panel mt-4 grid gap-x-6 divide-y divide-[var(--dd-border)] px-5 sm:grid-cols-2 sm:divide-y-0">
          {resources.map(([name, type, href]) => (
            <a className="flex items-center justify-between gap-3 py-4 text-sm font-semibold hover:underline" href={href} key={href}>
              {name}<span className="inline-flex shrink-0 items-center gap-1 text-[var(--dd-blue)]">{type}<ArrowUpRight size={15} aria-hidden /></span>
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
