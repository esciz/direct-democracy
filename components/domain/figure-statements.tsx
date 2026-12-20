import Link from "next/link";
import { historyPerson, historyUrl, tracked } from "@/lib/credibility/directory";
import { ExternalLink } from "lucide-react";
import { StatementLink } from "@/components/domain/statement-link";
import { figureStatements } from "@/lib/statements/public-figures";
import { statementHref, type CivicStatement } from "@/lib/statements/subject";

type Props = { kind: "official" | "candidate"; id: string };

function Entry({ statement }: { statement: CivicStatement }) {
  return <article className="space-y-2 py-4">
    <p className="text-xs font-semibold leading-5 text-[var(--dd-muted)]">
      {statement.date && <time dateTime={statement.date}>{statement.date} · </time>}
      {statement.context}
    </p>
    {statement.form === "quote" ? <blockquote className="text-base leading-7">“{statement.text}”</blockquote> :
      <p className="text-base leading-7">{statement.text}</p>}
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
      <StatementLink statement={statement} />
      {statement.source && <a className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-[var(--dd-blue)] hover:underline"
        href={statement.source} target="_blank" rel="noopener noreferrer">
        {new URL(statement.source).hostname.replace(/^www\./, "")} <ExternalLink size={14} aria-hidden />
      </a>}
    </div>
  </article>;
}

function StatementList({ rows }: { rows: CivicStatement[] }) {
  if (!rows.length) return null;
  return <section id="statements" className="dd-panel scroll-mt-24 p-5 sm:p-6" aria-labelledby="figure-statements-heading">
    <p className="dd-kicker">Public statements</p>
    <h2 id="figure-statements-heading" className="mt-2 text-xl font-bold">Check the evidence</h2>
    <p className="mt-2 text-sm leading-6 text-[var(--dd-muted)]">
      These summaries paraphrase the cited records. Rate how well the evidence supports each summary. A stated goal leaves the outcome open.
    </p>
    <Entry statement={rows[0]} />
    {rows.length > 1 && <details className="border-t border-[var(--dd-border)]">
      <summary className="cursor-pointer pt-3 text-sm font-semibold text-[var(--dd-blue)]">
        {rows.length - 1} more {rows.length === 2 ? "summary" : "summaries"}
      </summary>
      <div className="divide-y divide-[var(--dd-border)]">
        {rows.slice(1).map(s => <Entry key={statementHref(s)} statement={s} />)}
      </div>
    </details>}
  </section>;
}

function HistoryLink({kind,id}:Props) {
  const person = historyPerson(kind,id);
  if (!person) return null;
  const count = tracked(person.id).length;
  return <Link href={historyUrl(person)} className="dd-tile flex flex-wrap items-center justify-between gap-3 p-5 sm:p-6">
    <div>
      <h2 className="text-xl font-bold">Credibility history</h2>
      <p className="mt-1 text-sm leading-6 text-[var(--dd-muted)]">{count
        ? count + (count === 1 ? " campaign comparison" : " campaign comparisons") + " · See what followed in office."
        : person.office ? "Review named votes and motions. Commitments appear as we verify campaign sources." : "Read the campaign positions and see how members assessed the evidence."}</p>
    </div>
    <span className="text-sm font-bold text-[var(--dd-blue)]">View history →</span>
  </Link>;
}

export async function FigureStatements({ kind, id }: Props) {
  return <><HistoryLink kind={kind} id={id} /><StatementList rows={await figureStatements(kind, id)} /></>;
}

// A short, source-only page for a reviewed public ID when the full imported
// profile is missing. Do not substitute another person's profile or biography.
export async function reviewedFigurePage({ kind, id }: Props) {
  const rows = await figureStatements(kind, id);
  if (!rows.length) return null;
  return <div className="space-y-5 py-8">
    <header className="dd-panel p-5 sm:p-6">
      <p className="dd-kicker">{kind === "official" ? "Official" : "Candidate"} · Reviewed sources</p>
      <h1 className="dd-title mt-2">{rows[0].author}</h1>
      <p className="mt-2 text-sm text-[var(--dd-muted)]">The full profile is unavailable. The reviewed statements and their sources are available below.</p>
      <Link className="mt-3 inline-block text-sm font-semibold text-[var(--dd-blue)] underline" href="/statements">Browse statements</Link>
    </header>
    <HistoryLink kind={kind} id={id} />
    <StatementList rows={rows} />
  </div>;
}
