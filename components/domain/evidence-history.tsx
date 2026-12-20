import Link from "next/link";
import { verifiedPromise } from "@/lib/credibility/directory";
import { readCollection } from "@/lib/participation/storage";
import { emptyRatings, historySnapshot, ratingKey } from "@/lib/statements/ratings";
import { statementHref, statementId, type CivicStatement } from "@/lib/statements/subject";

const muted = "text-sm leading-6 text-[var(--dd-muted)]";
const link = "text-sm font-bold text-[var(--dd-blue)] hover:underline";
const day = (date: string) => new Date(date.length === 10 ? date + "T12:00Z" : date)
  .toLocaleDateString("en-US", { dateStyle:"medium", timeZone:"America/Los_Angeles" });

// Callers re-resolve current public statements first. Bound each view to five
// entries and read live assessments rather than caching a profile score.
export async function EvidenceHistory({ items }: { items: { statement:CivicStatement; date?: string; promise?: boolean }[] }) {
  const rows = await Promise.all(items.slice(0,5).map(async item => {
    const key = ratingKey(statementId(item.statement));
    return { ...item, data:await readCollection(key, emptyRatings).then(historySnapshot).catch(() => null) };
  }));
  return <div className="space-y-3">
    {rows.map(({statement:s, date, promise, data}) => {
      const counts = data?.summary;
      const paired = promise && verifiedPromise(s);
      return <article key={statementId(s)} className="dd-panel space-y-3 p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          {date && <time className="dd-kicker" dateTime={date}>{day(date)}</time>}
          {promise && <span className="dd-chip rounded-full px-3 py-1 text-xs font-semibold">Self-declared promise</span>}
          {data?.disputed && <span className="dd-chip-warning rounded-full px-3 py-1 text-xs font-semibold">Members disagree</span>}
        </div>
        <p className={muted}>{s.context}</p>
        <h3 className="whitespace-pre-line text-base font-semibold leading-7"><Link href={statementHref(s)} className="hover:underline">{s.text}</Link></h3>
        {paired ? <Link className={link} href={"/credibility?claim=" + paired.id}>Follow this promise in office →</Link> :
          promise && <p className={muted}>Awaiting a verified match to an office and term. A candidacy announcement alone cannot establish either.</p>}
        {counts?.total ? <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
          <strong>{counts.total} {counts.total === 1 ? "rating" : "ratings"}</strong>
          <span>{counts.supports} support</span><span>{counts.contradicts} contradict</span>
          <span>{counts.mixed} mixed</span><span>{counts.insufficient} insufficient</span>
          {data?.last && <span className={muted}>Latest update · {day(data.last)}</span>}
        </div> : <p className={muted}>{data ? "No public evidence ratings yet" : "Ratings temporarily unavailable"}</p>}
        {data?.correction && <div className="dd-panel-muted space-y-2 p-4 text-sm leading-6">
          <strong>Author’s correction · {day(data.correction.updated)}</strong>
          <p>{data.correction.text}</p>
          <a className={link} href={data.correction.citation} rel="noopener noreferrer nofollow ugc" target="_blank">Correction source ↗</a>
        </div>}
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <Link href={statementHref(s)} className={link}>Check the evidence →</Link>
          {s.source ? <a className={link} href={s.source} rel="noopener noreferrer" target="_blank">Original source ↗</a> :
            <Link className={link} href={s.href}>View original</Link>}
        </div>
      </article>;
    })}
  </div>;
}
