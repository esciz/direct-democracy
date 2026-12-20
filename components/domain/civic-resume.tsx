import Link from "next/link";
import { EvidenceHistory } from "./evidence-history";
import { ArrowRight, BookOpen, Check, Circle, Clock, FileText, HandHeart, MessageCircle, MessagesSquare, Presentation, Video } from "lucide-react";
import { civicActivity, type CivicItem } from "@/lib/civic/activity";
import { getCommunityById } from "@/lib/community/communities";
import { statementHref, statementId } from "@/lib/statements/subject";
import { statementRatingSummaries, type RatingSummary } from "@/lib/statements/summary";

const icons = { Debate: MessagesSquare, Comment: MessageCircle, Post: FileText,
  Video, Petition: HandHeart, Announcement: Presentation, Statement: BookOpen };
const filters = {
  all: { title: "All work", accepts: (_row: CivicItem) => true },
  statements: { title: "Credibility history", accepts: (row: CivicItem) => Boolean(row.statement) },
  discussion: { title: "Discussions", accepts: (row: CivicItem) => ["Debate","Comment","Video"].includes(row.kind) },
  action: { title: "Public action", accepts: (row: CivicItem) => ["Petition","Announcement","Post"].includes(row.kind) },
};
const date = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Los_Angeles" });

export function RatingBreakdown({ data }: { data?: RatingSummary }) {
  if (!data) return null;
  if (!data.total) return <span className="text-sm text-[var(--dd-muted)]">No evidence ratings yet</span>;
  return <span className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-[var(--dd-secondary)]">
    <strong>{data.total} {data.total === 1 ? "rating" : "ratings"}</strong>
    <span>{data.supports} support</span><span>{data.contradicts} contradict</span>
    <span>{data.mixed} mixed</span><span>{data.insufficient} insufficient</span>
  </span>;
}

type Props = { profileId: string; accountId: string; own: boolean; trusted: boolean; filter?: string; page?: string };
export async function CivicResume({ profileId, accountId, own, trusted, filter, page }: Props) {
  const { items, partial } = await civicActivity([{ id: profileId, accountId }]).catch(() => ({ items: [] as CivicItem[], partial: true }));
  const selected = filter && Object.hasOwn(filters, filter) ? filter as keyof typeof filters : "all";
  const entries = items.flatMap(i => i.statement ? [{ statement:i.statement, date:i.date, promise:false },
    ...(i.promises ?? []).map(statement => ({statement, date:i.date, promise:true}))] : []);
  const history = selected === "statements";
  const work = items.filter(filters[selected].accepts);
  const filtered = history ? entries : work;
  const pages = Math.max(1, Math.ceil(filtered.length / 5));
  const index = Math.min(pages, Math.max(1, Math.floor(Number(page)) || 1));
  const rows = history ? [] : work.slice((index - 1) * 5, index * 5);
  const summaries = await statementRatingSummaries(rows.flatMap(r => r.statement ? [statementId(r.statement)] : []));
  const href = (key: string, n = 1) => "/citizens/" + encodeURIComponent(profileId) + "?work=" + key + "&page=" + n + "#work";
  const steps = [
    { label: "Contribute publicly", active: items.length > 0, href: "/discussions", next: "Join the town square" },
    { label: "Start a debate", active: items.some(i => i.kind === "Debate"), href: "/discussions?new=1", next: "Start a discussion" },
    { label: "Become a trusted voice", active: trusted, href: "/voices/review", next: "See review requirements" },
    { label: "Announce a run", active: items.some(i => i.kind === "Announcement"), href: "/run-for-office/races", next: "Explore races" },
  ];
  const next = steps.find(s => !s.active);
  return <div className="space-y-5">
    <section className="dd-panel p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Path to public service</h2>
        <Link className="inline-flex items-center gap-2 text-sm font-bold text-[var(--dd-blue)] hover:underline"
          href={own && next ? next.href : "/voices#service"}>{own && next ? next.next : "How it works"} <ArrowRight size={16} aria-hidden /></Link>
      </div>
      <ol className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {steps.map(({ label, active }) => <li className="flex items-center gap-3" key={label}>
          <span className={active ? "rounded-full bg-[var(--dd-teal-soft)] p-2 text-[var(--dd-teal)]" : "rounded-full bg-[var(--dd-panel-muted)] p-2 text-[var(--dd-muted)]"}>
            {active ? <Check size={17} aria-label="On record" /> : <Circle size={17} aria-label="No public record" />}
          </span>
          <span className="text-sm font-semibold">{label}</span>
        </li>)}
      </ol>
      <p className="mt-4 text-sm leading-6 text-[var(--dd-muted)]">Checkmarks reflect current public activity. Trusted access requires independent review. An announcement records intent to run. Filing and election results must be checked separately.</p>
    </section>
    <section id="work" className="space-y-4 scroll-mt-28">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 className="text-2xl font-bold tracking-tight">Public record of work</h2>
        {items[0] && <p className="inline-flex items-center gap-2 text-sm text-[var(--dd-muted)]"><Clock size={16} aria-hidden /> Last active {date.format(new Date(items[0].date))}</p>}
      </div>
      <nav className="flex flex-wrap gap-2" aria-label="Filter public contributions">
        {Object.entries(filters).map(([key,f]) => <Link key={key} href={href(key)} aria-current={selected === key ? "page" : undefined}
          className={(selected === key ? "dd-button-primary" : "dd-button-secondary") + " inline-flex min-h-10 items-center gap-2 px-3 py-2 text-sm"}>
          {f.title} <span className="font-normal tabular-nums">{key === "statements" ? entries.length : items.filter(f.accepts).length}</span>
        </Link>)}
      </nav>
      {partial && <p role="status" className="dd-chip-warning rounded-xl p-3 text-sm">Part of this record is unavailable. Counts reflect the entries we could confirm.</p>}
      {history && <>
        <h3 className="mt-5 text-xl font-bold">Credibility history</h3>
        <p className="text-sm leading-6 text-[var(--dd-muted)]">Named public statements, campaign commitments and corrections appear here automatically. Each entry shows current evidence ratings for that wording. <Link className="font-bold text-[var(--dd-blue)]" href="/credibility">Track promises in office →</Link></p>
        <EvidenceHistory items={entries.slice((index-1)*5,index*5)} />
      </>}
      {!filtered.length && <div className="dd-panel p-6">
        <p className="font-semibold">{items.length ? "No public work in this section yet." : "No public contributions to show yet."}</p>
        {own && <p className="mt-2 text-sm text-[var(--dd-secondary)]">Start with a local issue. <Link className="font-bold text-[var(--dd-blue)]" href="/statements#contribute">Share a statement</Link> or <Link className="font-bold text-[var(--dd-blue)]" href="/discussions">join a discussion</Link>.</p>}
      </div>}
      {rows.map(item => {
        const Icon = icons[item.kind];
        const statement = item.statement;
        const target = statement && statementHref(statement);
        return <article key={item.kind + item.href} className="dd-tile flex items-start gap-3 p-4 sm:gap-5 sm:p-6">
          <span className="dd-icon hidden shrink-0 sm:inline-flex"><Icon size={20} aria-hidden /></span>
          <div className="w-full min-w-0 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="dd-kicker">{item.kind}{item.communityId && " · " + getCommunityById(item.communityId)?.name}</span>
              <time className="text-sm text-[var(--dd-muted)]" dateTime={item.date}>{date.format(new Date(item.date))}</time>
            </div>
            <h3 className="text-lg font-bold"><Link className="hover:underline" href={statement?.href ?? item.href}>{item.title}</Link></h3>
            {item.text && <p className="line-clamp-4 whitespace-pre-wrap text-[var(--dd-secondary)] leading-7">{item.text}</p>}
            {statement && <RatingBreakdown data={summaries.get(statementId(statement))} />}
            <div className="flex flex-wrap gap-x-6 gap-y-2 pt-1 text-sm font-bold text-[var(--dd-blue)]">
              <Link className="inline-flex items-center gap-1 hover:underline" href={statement?.href ?? item.href}>View original <ArrowRight size={15} aria-hidden /></Link>
              {target && <Link className="hover:underline" href={target}>Check this statement</Link>}
            </div>
          </div>
        </article>;
      })}
      {pages > 1 && <nav className="flex items-center justify-center gap-5 text-sm" aria-label="Contribution pages">
        {index > 1 && <Link className="dd-button-secondary p-3" href={href(selected, index - 1)}>Newer</Link>}
        <span>{index} of {pages}</span>
        {index < pages && <Link className="dd-button-secondary p-3" href={href(selected, index + 1)}>Older</Link>}
      </nav>}
      <p className="text-sm leading-6 text-[var(--dd-muted)]">Updated from public contributions as people participate. Personal votes, private drafts and group-only conversations stay off this page. Ratings describe evidence for individual statements.</p>
    </section>
  </div>;
}
