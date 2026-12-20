import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowUpRight, FileText } from "lucide-react";
import { StatementRatings } from "@/components/domain/statement-ratings";
import { SharePublicLink } from "@/components/domain/share-public-link";
import { statementHistory } from "@/lib/credibility/directory";
import { resolveStatement } from "@/lib/statements/resolve";

export const dynamic = "force-dynamic";
export const metadata = { title: "Statement and evidence | Direct Democracy" };

type Page = {
  params: Promise<{ kind: string; key: string; digest: string }>;
  searchParams: Promise<{ status?: string }>;
};
export default async function StatementPage({ params, searchParams }: Page) {
  const { kind, key, digest } = await params;
  const path = "/statements/" + kind + "/" + encodeURIComponent(key) + "/" + digest;
  let statement;
  try { statement = await resolveStatement(path); }
  catch { return <div className="dd-panel mx-auto max-w-3xl space-y-4 p-6"><p role="alert">We couldn’t check the original record. Try again later.</p>
    <Link className="font-bold text-[var(--dd-blue)]" href="/statements">All statements</Link></div>; }
  if (!statement) notFound();
  const person = statement.authorId && ["discussion", "resident", "announcement", "video"].includes(kind)
    ? "/citizens/" + encodeURIComponent(statement.authorId) + "#civic-resume" : statement.href;
  const history = statementHistory(statement.kind, statement.authorId);
  const type = statement.form === "summary" ? "Sourced summary" : statement.form === "quote" ? "Direct quotation" : "In their own words";
  return <div className="mx-auto max-w-3xl space-y-5 pb-8 [overflow-wrap:anywhere]">
    <Link href="/statements" className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-[var(--dd-blue)]"><ArrowLeft size={16} aria-hidden /> Statement checks</Link>
    <article className="dd-panel space-y-5 p-5 sm:p-7">
      <div>
        <p className="dd-kicker">{type}</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight"><Link href={person} className="hover:underline">{statement.author}</Link></h1>
        <p className="mt-1 text-sm leading-6 text-[var(--dd-muted)]">{statement.context}{statement.date && " · " + (statement.date.length > 10 ? new Date(statement.date).toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "America/Los_Angeles" }) : statement.date)}</p>
      </div>
      <div className="border-l-4 border-[var(--dd-blue)] pl-4 text-xl font-medium leading-relaxed whitespace-pre-line">
        {statement.form === "quote" ? "“" + statement.text + "”" : statement.text}
      </div>
      {statement.form === "summary" && <p className="text-sm text-[var(--dd-muted)]">This summarizes a public source in our words. Check how faithfully it describes the speaker’s position.</p>}
      <div className="flex flex-wrap items-center gap-3">
        {statement.source && <a href={statement.source} rel="noopener noreferrer" target="_blank" className="dd-button-primary inline-flex min-h-11 items-center gap-2 px-4 py-2 text-sm"><FileText size={16} aria-hidden /> Open source <ArrowUpRight size={15} aria-hidden /></a>}
        {history && <Link href={history} className="text-sm font-bold text-[var(--dd-blue)] hover:underline">Credibility history →</Link>}
        <SharePublicLink path={path} label="Copy statement link" />
        <Link className="text-sm font-bold text-[var(--dd-blue)] hover:underline" href={statement.href}>
          {kind === "official" || kind === "candidate" ? "View profile" : kind === "announcement" ? "View announcement" : kind === "video" ? "Watch debate" : "View discussion"}
        </Link>
      </div>
    </article>
    <StatementRatings statement={statement} status={(await searchParams).status} />
  </div>;
}
