import Link from "next/link";
import { Search } from "lucide-react";
import { NewsTile } from "@/components/domain/local-news";
import { isFeature, newsDate } from "@/lib/news/coverage";
import { readLocalNews } from "@/lib/news/read-edition";
import { carsonCenter } from "@/lib/news/featured";

export const dynamic="force-dynamic";
export const metadata={title:"Carson City local news | Direct Your Democracy"};

export default async function LocalNewsPage({searchParams}:{searchParams:Promise<{q?:string}>}) {
  const [params,{edition,items,questions}]=await Promise.all([searchParams,readLocalNews()]);
  const q=typeof params.q==="string" ? params.q.trim().slice(0,100) : "";
  const matches=items.filter(row=>{
    const text=[row.title,row.category,"Carson City",questions.get(row.sourceUrl)?.question,isFeature(row)?carsonCenter.context+" waterless cooling US-50":""].join(" ").toLowerCase();
    return q.toLowerCase().split(/\s+/).every(word=>text.includes(word));
  });
  const fresh=edition && Date.now()-Date.parse(edition.checkedAt)<4*3600_000;
  const featured=matches.find(r=>isFeature(r) && Date.now()-Date.parse(r.publishedAt)<7*86400_000);
  return <div className="mx-auto max-w-4xl space-y-5 pb-10 text-[var(--dd-text)]">
    <header className="space-y-2">
      <p className="dd-kicker">Carson City · Nevada</p>
      <h1 className="dd-title">Local news</h1>
      <p className="max-w-2xl leading-6">Local reporting on development, public services and the economy. Read the original coverage and join a community discussion.</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[var(--dd-muted)]">
        <p>{edition ? <>Carson Now · Checked {newsDate(edition.checkedAt)}{!fresh?" · Refresh overdue":edition.sources.length<2?" · Partial coverage":""}</> :
          "Live headlines are unavailable. Showing saved coverage."}</p>
        <Link href="/feed?type=media&community=Carson%20City" className="inline-flex min-h-10 items-center font-semibold text-[var(--dd-blue)]">News in the civic feed →</Link>
      </div>
    </header>
    <form role="search" action="/news" className="flex flex-wrap gap-2">
      <input className="dd-input min-w-0 flex-1 basis-52 px-3 py-2" name="q" defaultValue={q} maxLength={100} aria-label="Search local news" placeholder="Search headlines and topics"/>
      <button className="dd-button-primary inline-flex items-center gap-2 px-4 py-2"><Search size={16} aria-hidden/>Search</button>
      {q && <Link className="inline-flex min-h-10 items-center px-2 text-[var(--dd-blue)]" href="/news">Clear</Link>}
    </form>
    {featured && <NewsTile item={featured}/>}
    {matches.some(row=>row!==featured) && <h2 className="text-xl font-bold">{q?"Search results":"Recent coverage"}</h2>}
    {matches.filter(row=>row!==featured).map(item=><NewsTile key={item.sourceUrl} item={item} question={questions.get(item.sourceUrl)}/>)}
    {!matches.length && <p className="dd-panel rounded-xl p-5">No matching local headlines. Try a different search.</p>}
  </div>;
}
